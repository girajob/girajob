-- Several-day events with different hours: each day already has its own window (job_days, now editable day by day in the
-- form); each role can also have its own hours on a given day (job_role_days), always inside that day's window.
-- The hire follows the role's hours of the current day (start, end, lateness, entry window, automatic exit).
-- public_job also returns the days, so the public page shows every day and the total.

CREATE TABLE IF NOT EXISTS public.job_role_days (
  job_role_id uuid NOT NULL REFERENCES public.job_roles(id) ON DELETE CASCADE,
  day_no integer NOT NULL CHECK (day_no BETWEEN 1 AND 31),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  PRIMARY KEY (job_role_id, day_no),
  CHECK (ends_at > starts_at AND ends_at <= starts_at + interval '24 hours')
);
ALTER TABLE public.job_role_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_role_days FROM anon;
GRANT SELECT ON public.job_role_days TO authenticated;
DROP POLICY IF EXISTS job_role_days_read ON public.job_role_days;
CREATE POLICY job_role_days_read ON public.job_role_days FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.job_roles r JOIN public.jobs j ON j.id = r.job_id WHERE r.id = job_role_days.job_role_id));

-- Company ('vagas'): the hours of one role, day by day. _days = [{day_no, starts_at, ends_at}]; days left out follow the event.
CREATE OR REPLACE FUNCTION public.set_job_role_days(_role uuid, _days jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.job_roles; j public.jobs; d jsonb; jd public.job_days; s timestamptz; e timestamptz; n int := 0; changed text := '';
        old public.job_role_days; tz text := 'America/Sao_Paulo';
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id FOR UPDATE;
  IF NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role))
     OR NOT public.scope_role_ok(j.company_id, _role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'Este evento já foi encerrado'; END IF;
  IF NOT public.job_is_multiday(j.id) THEN RAISE EXCEPTION 'Horário por dia é só para eventos de vários dias'; END IF;
  IF jsonb_typeof(coalesce(_days, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Dias inválidos'; END IF;
  FOR d IN SELECT x FROM jsonb_array_elements(coalesce(_days, '[]'::jsonb)) x LOOP
    SELECT * INTO jd FROM public.job_days WHERE job_id = j.id AND day_no = (d->>'day_no')::int;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dia % não existe neste evento', d->>'day_no'; END IF;
    s := (d->>'starts_at')::timestamptz; e := (d->>'ends_at')::timestamptz;
    IF s IS NULL OR e IS NULL OR e <= s THEN RAISE EXCEPTION 'Horário inválido no dia %', jd.day_no; END IF;
    IF s < jd.starts_at OR e > jd.ends_at THEN
      RAISE EXCEPTION 'No dia %, o horário precisa ficar dentro do horário do evento (% às %). Para mudar o dia, edite a vaga.', jd.day_no,
        to_char(jd.starts_at AT TIME ZONE tz, 'HH24:MI'), to_char(jd.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;
    SELECT * INTO old FROM public.job_role_days WHERE job_role_id = _role AND day_no = jd.day_no;
    IF (old.starts_at IS DISTINCT FROM s OR old.ends_at IS DISTINCT FROM e) AND jd.starts_at <= now() THEN
      RAISE EXCEPTION 'O dia % já começou: o horário dele não muda mais', jd.day_no;
    END IF;
    IF old.starts_at IS DISTINCT FROM s OR old.ends_at IS DISTINCT FROM e THEN
      changed := changed || CASE WHEN changed = '' THEN '' ELSE ' · ' END || 'dia ' || jd.day_no || ': '
        || to_char(s AT TIME ZONE tz, 'DD/MM HH24:MI') || '–' || to_char(e AT TIME ZONE tz, 'HH24:MI');
    END IF;
    n := n + 1;
  END LOOP;
  -- Days not sent go back to the event's hours (only days not started yet).
  IF EXISTS (SELECT 1 FROM public.job_role_days o JOIN public.job_days jd2 ON jd2.job_id = j.id AND jd2.day_no = o.day_no
              WHERE o.job_role_id = _role AND jd2.starts_at <= now()
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_days, '[]'::jsonb)) x WHERE (x->>'day_no')::int = o.day_no)) THEN
    RAISE EXCEPTION 'Um dia que já começou não pode voltar ao horário do evento';
  END IF;
  DELETE FROM public.job_role_days o USING public.job_days jd3
   WHERE o.job_role_id = _role AND jd3.job_id = j.id AND jd3.day_no = o.day_no AND jd3.starts_at > now();
  INSERT INTO public.job_role_days (job_role_id, day_no, starts_at, ends_at)
  SELECT _role, (x->>'day_no')::int, (x->>'starts_at')::timestamptz, (x->>'ends_at')::timestamptz
    FROM jsonb_array_elements(coalesce(_days, '[]'::jsonb)) x
  ON CONFLICT (job_role_id, day_no) DO UPDATE SET starts_at = excluded.starts_at, ends_at = excluded.ends_at;
  -- Hired people of this role who have not entered yet follow the hours of their current day.
  UPDATE public.bookings b SET starts_at = coalesce(o.starts_at, b.starts_at), day_ends_at = coalesce(o.ends_at, jd4.ends_at), updated_at = now()
    FROM public.job_days jd4 LEFT JOIN public.job_role_days o ON o.job_role_id = _role AND o.day_no = jd4.day_no
   WHERE b.job_role_id = _role AND b.status = 'confirmed' AND b.closed_at IS NULL AND b.checked_in_at IS NULL
     AND jd4.job_id = j.id AND jd4.day_no = b.day_no AND jd4.starts_at > now();
  IF changed <> '' THEN
    PERFORM public.notify(b.professional_id, 'Horário mudou: ' || j.title,
      r.label || ' — ' || changed || '. Confira na sua agenda.', '/profissional/agenda', 'evento_alterado', false, '{}'::jsonb)
      FROM public.bookings b WHERE b.job_role_id = _role AND b.status = 'confirmed' AND b.closed_at IS NULL;
  END IF;
  PERFORM public.write_audit('role_days_set', 'job_role', _role, jsonb_build_object('days', n, 'changed', changed));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.set_job_role_days(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_job_role_days(uuid, jsonb) TO authenticated;

DO $do$
DECLARE def text; patched text;
BEGIN
  -- Hiring: the hire starts with the role's hours of the current day.
  def := pg_get_functiondef('public.bookings_multiday_start()'::regprocedure);
  patched := replace(def, 'DECLARE d1 public.job_days; d public.job_days; last_e timestamptz;',
                          'DECLARE d1 public.job_days; d public.job_days; last_e timestamptz; od public.job_role_days;');
  patched := replace(patched, '  NEW.ends_at := last_e;
  RETURN NEW;',
'  NEW.ends_at := last_e;
  SELECT * INTO od FROM public.job_role_days o WHERE o.job_role_id = NEW.job_role_id AND o.day_no = d.day_no;
  IF FOUND THEN NEW.starts_at := od.starts_at; NEW.day_ends_at := od.ends_at; END IF;
  RETURN NEW;');
  IF position('od public.job_role_days' IN patched) = 0 THEN RAISE EXCEPTION 'bookings_multiday_start: declare not found'; END IF;
  IF patched = def THEN RAISE EXCEPTION 'bookings_multiday_start: statement not found'; END IF;
  EXECUTE patched;

  -- Next day: the role's hours of that day, if set.
  def := pg_get_functiondef('public.process_multiday(timestamptz, uuid)'::regprocedure);
  patched := replace(def, '    WHERE id = b.id;
    n := n + 1;',
'    WHERE id = b.id;
    UPDATE public.bookings k SET starts_at = o.starts_at, day_ends_at = o.ends_at
      FROM public.job_role_days o WHERE k.id = b.id AND o.job_role_id = k.job_role_id AND o.day_no = nx.day_no;
    n := n + 1;');
  IF patched = def THEN RAISE EXCEPTION 'process_multiday: statement not found'; END IF;
  EXECUTE patched;

  -- Changing the event's days drops role hours that no longer fit their day.
  def := pg_get_functiondef('public.set_job_days(uuid, jsonb)'::regprocedure);
  patched := replace(def, '  PERFORM public.write_audit(''job_days_set'', ''job'', _job, jsonb_build_object(''days'', i));',
'  DELETE FROM public.job_role_days o USING public.job_roles r
   WHERE r.id = o.job_role_id AND r.job_id = _job
     AND NOT EXISTS (SELECT 1 FROM public.job_days d2 WHERE d2.job_id = _job AND d2.day_no = o.day_no
                       AND o.starts_at >= d2.starts_at AND o.ends_at <= d2.ends_at);
  UPDATE public.bookings b SET starts_at = o.starts_at, day_ends_at = o.ends_at
    FROM public.job_role_days o WHERE b.job_id = _job AND b.status = ''confirmed'' AND b.closed_at IS NULL
     AND o.job_role_id = b.job_role_id AND o.day_no = b.day_no;
  PERFORM public.write_audit(''job_days_set'', ''job'', _job, jsonb_build_object(''days'', i));');
  IF patched = def THEN RAISE EXCEPTION 'set_job_days: statement not found'; END IF;
  EXECUTE patched;

  -- Public page: every day, so a several-day event no longer looks like one day.
  def := pg_get_functiondef('public.public_job(uuid)'::regprocedure);
  patched := replace(def, '''description'', j.description,',
    '''days'', coalesce((SELECT jsonb_agg(jsonb_build_object(''day_no'', d.day_no, ''starts_at'', d.starts_at, ''ends_at'', d.ends_at) ORDER BY d.day_no)
       FROM public.job_days d WHERE d.job_id = j.id), ''[]''::jsonb),
    ''description'', j.description,');
  IF patched = def THEN RAISE EXCEPTION 'public_job: statement not found'; END IF;
  EXECUTE patched;
END $do$;
