-- Closing each hire after the event (3 hours after it ends), inside the 5-minute routine:
--   entered and never left  -> automatic exit at the event end (checkins method 'automatica', bookings.auto_checkout);
--   never entered            -> bookings.no_show_at (a missed job), worker and company are told.
-- The booking status stays 'confirmed' so payments, reviews, incidents and bonuses keep working as before.
-- A later entry by the gate (company found out the person did come) clears no_show_at.
-- Readers that looked for status 'no_show'/'completed' (never set by anything) now read these fields.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS no_show_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_checkout boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS bookings_open_after_event_idx ON public.bookings (ends_at) WHERE closed_at IS NULL AND status = 'confirmed';
CREATE INDEX IF NOT EXISTS bookings_no_show_idx ON public.bookings (professional_id, starts_at) WHERE no_show_at IS NOT NULL;

ALTER TABLE public.checkins DROP CONSTRAINT IF EXISTS checkins_method_check;
ALTER TABLE public.checkins ADD CONSTRAINT checkins_method_check CHECK (method IN ('celular', 'qr', 'portaria', 'automatica'));

-- An entry recorded after the closing undoes the missed job.
CREATE OR REPLACE FUNCTION public.bookings_clear_no_show()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.checked_in_at IS NOT NULL AND OLD.checked_in_at IS NULL AND NEW.no_show_at IS NOT NULL THEN
    NEW.no_show_at := NULL;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS bookings_clear_no_show ON public.bookings;
CREATE TRIGGER bookings_clear_no_show BEFORE UPDATE OF checked_in_at ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_clear_no_show();

CREATE OR REPLACE FUNCTION public.process_booking_closure(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b record; j record; n integer := 0; out_at timestamptz;
BEGIN
  FOR b IN SELECT k.id, k.job_id, k.professional_id, k.checked_in_at, k.checked_out_at, k.ends_at, k.role_label, t.title
             FROM public.bookings k JOIN public.jobs t ON t.id = k.job_id
            WHERE k.status = 'confirmed' AND k.closed_at IS NULL AND k.ends_at + interval '3 hours' <= _now
              AND NOT coalesce(t.is_demo, false)
              AND (_job IS NULL OR k.job_id = _job)
            ORDER BY k.ends_at LIMIT 500
            FOR UPDATE OF k SKIP LOCKED LOOP
    IF b.checked_in_at IS NOT NULL THEN
      IF b.checked_out_at IS NULL THEN
        out_at := greatest(b.ends_at, b.checked_in_at);
        INSERT INTO public.checkins (booking_id, kind, at, method, reason)
        VALUES (b.id, 'saida', out_at, 'automatica', 'Saída não registrada: fechada no horário de término')
        ON CONFLICT (booking_id, kind) DO NOTHING;
        UPDATE public.bookings SET checked_out_at = out_at, auto_checkout = true, closed_at = _now WHERE id = b.id;
      ELSE
        UPDATE public.bookings SET closed_at = _now WHERE id = b.id;
      END IF;
    ELSE
      UPDATE public.bookings SET no_show_at = _now, closed_at = _now WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Falta registrada',
        'Você não registrou entrada em ' || b.title || coalesce(' (' || b.role_label || ')', '') || ' e ficou com falta. Se você foi, peça para a empresa registrar a sua entrada pela portaria.',
        '/profissional/agenda', NULL, false, jsonb_build_object('job', b.job_id));
    END IF;
    n := n + 1;
  END LOOP;
  -- One message per event to the company about who missed it.
  FOR j IN SELECT k.job_id, t.title, c.owner_id, count(*) AS missed
             FROM public.bookings k JOIN public.jobs t ON t.id = k.job_id JOIN public.companies c ON c.id = k.company_id
            WHERE k.no_show_at = _now AND (_job IS NULL OR k.job_id = _job) AND c.owner_id IS NOT NULL
            GROUP BY k.job_id, t.title, c.owner_id LOOP
    PERFORM public.notify(j.owner_id, 'Faltas no evento',
      j.missed || CASE WHEN j.missed = 1 THEN ' pessoa ficou' ELSE ' pessoas ficaram' END || ' com falta em ' || j.title || '. Se alguém foi e não registrou a entrada, registre pela portaria no check-in.',
      '/contratante/vagas/' || j.job_id || '/checkin', NULL, false, jsonb_build_object('job', j.job_id));
  END LOOP;
  RETURN n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.process_booking_closure(timestamptz, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_booking_closure(timestamptz, uuid) TO service_role;

-- The 5-minute routine also closes hires.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position('process_booking_closure' IN def) = 0 THEN
    patched := replace(def, 'RETURN jsonb_build_object(''opened''', E'PERFORM public.process_booking_closure(_now, _job);\n  RETURN jsonb_build_object(''opened''');
    IF patched = def THEN RAISE EXCEPTION 'process_presence_and_waitlist: return statement not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;

-- Readers of missed and finished jobs.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.job_pipeline(uuid)'::regprocedure);
  patched := replace(def, 'WHEN b.status = ''no_show'' THEN ''faltou''', 'WHEN b.status = ''no_show'' OR b.no_show_at IS NOT NULL THEN ''faltou''');
  IF patched = def AND position('no_show_at' IN def) = 0 THEN RAISE EXCEPTION 'job_pipeline: faltou branch not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.admin_pro_ranking(integer, text)'::regprocedure);
  patched := replace(def, 'b.status = ''no_show'' AND b.starts_at >= since', '(b.status = ''no_show'' OR b.no_show_at IS NOT NULL) AND b.starts_at >= since');
  IF patched = def AND position('no_show_at' IN def) = 0 THEN RAISE EXCEPTION 'admin_pro_ranking: no_show count not found'; END IF;
  EXECUTE patched;
END $do$;

-- Candidate track record: finished jobs = entered and the event is over; a miss in the last 90 days flags the person.
CREATE OR REPLACE FUNCTION public.job_applicant_track_record(_job uuid)
 RETURNS TABLE(professional_id uuid, completed_jobs bigint, recent_no_show boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=_job AND (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 RETURN QUERY SELECT a.professional_id,
   (SELECT count(*) FROM public.bookings b WHERE b.professional_id = a.professional_id
      AND (b.status = 'completed' OR (b.status = 'confirmed' AND b.checked_in_at IS NOT NULL AND b.ends_at < now()))),
   EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id = a.professional_id
      AND (b.status = 'no_show' OR b.no_show_at IS NOT NULL) AND b.starts_at >= now() - interval '90 days' AND b.starts_at <= now())
 FROM public.applications a WHERE a.job_id = _job GROUP BY a.professional_id;
END $function$;

NOTIFY pgrst, 'reload schema';
