-- When the company changes the date/time of an event (or the entry time of a role), the hired people follow:
--   * bookings.starts_at/ends_at are recomputed (role entry time on the event date; people already inside keep their entry);
--   * when the day changes, presence must be confirmed again (confirmation fields reset);
--   * hired people and open applicants get "Evento alterado" with the new and the old time;
--   * whoever now clashes with another job is listed to the company (job_time_conflicts + one notice);
--   * every change is kept in job_time_changes and shown to both sides (job_time_history).
-- Role name, pay and function stay locked once there are applications; the entry time may now change.

CREATE TABLE IF NOT EXISTS public.job_time_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  role_label text,
  old_starts timestamptz NOT NULL,
  old_ends timestamptz,
  new_starts timestamptz NOT NULL,
  new_ends timestamptz,
  changed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_time_changes_job_idx ON public.job_time_changes (job_id, created_at DESC);
ALTER TABLE public.job_time_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_time_changes FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_linked_job_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM 1 FROM public.jobs WHERE id=OLD.job_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.applications WHERE job_role_id=OLD.id AND status<>'withdrawn') THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Este cargo tem candidaturas e não pode ser removido'; END IF;
  -- the entry time may change (event moved earlier or later); name, pay and function may not
  IF (NEW.label,NEW.pay_amount,NEW.category_id,NEW.job_id) IS DISTINCT FROM (OLD.label,OLD.pay_amount,OLD.category_id,OLD.job_id) THEN
    RAISE EXCEPTION 'Este cargo tem candidaturas; mantenha nome, função e valor (o horário pode mudar)';
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.positions<(SELECT count(*) FROM public.bookings WHERE job_role_id=OLD.id AND status<>'cancelled') THEN RAISE EXCEPTION 'Quantidade menor que os contratados'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

-- Hired people whose new hours clash with another job of theirs.
CREATE OR REPLACE FUNCTION public.job_time_conflicts_internal(_job uuid)
RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT b.id, b.professional_id, coalesce(p.full_name, 'Profissional'),
    to_char((c->>'starts_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' às '
      || to_char((c->>'ends_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI')
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  CROSS JOIN LATERAL (SELECT public.application_day_conflict(b.professional_id, b.job_id, b.application_id) AS c) x
  WHERE b.job_id = _job AND b.status = 'confirmed' AND b.checked_in_at IS NULL AND x.c IS NOT NULL
$function$;
REVOKE EXECUTE ON FUNCTION public.job_time_conflicts_internal(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.job_time_conflicts(_job uuid)
RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cid uuid;
BEGIN
  SELECT x.company_id INTO cid FROM public.jobs x WHERE x.id = _job;
  IF cid IS NULL OR NOT public.company_can(cid, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT * FROM public.job_time_conflicts_internal(_job);
END $function$;
REVOKE EXECUTE ON FUNCTION public.job_time_conflicts(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_time_conflicts(uuid) TO authenticated;

-- Recomputes the hired people's hours and tells everyone involved. _role limits it to one role (entry time change).
CREATE OR REPLACE FUNCTION public.resync_job_times(_job uuid, _role uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; b record; ns timestamptz; n integer := 0; day_changed boolean; names text; u uuid; a record;
  fmt text := 'DD/MM "às" HH24:MI';
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND THEN RETURN 0; END IF;
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.ends_at, k.checked_in_at, k.checked_out_at, k.role_label, r.entry_time
             FROM public.bookings k LEFT JOIN public.job_roles r ON r.id = k.job_role_id
            WHERE k.job_id = _job AND k.status = 'confirmed' AND k.checked_out_at IS NULL
              AND (_role IS NULL OR k.job_role_id = _role)
            FOR UPDATE OF k LOOP
    ns := CASE WHEN b.checked_in_at IS NULL THEN public.role_starts_at(j.starts_at, b.entry_time) ELSE b.starts_at END;
    CONTINUE WHEN ns = b.starts_at AND j.ends_at = b.ends_at;
    day_changed := (ns AT TIME ZONE 'America/Sao_Paulo')::date <> (b.starts_at AT TIME ZONE 'America/Sao_Paulo')::date;
    UPDATE public.bookings SET starts_at = ns, ends_at = j.ends_at,
      confirmed_at = CASE WHEN day_changed AND checked_in_at IS NULL THEN NULL ELSE confirmed_at END,
      confirm_deadline = CASE WHEN checked_in_at IS NULL THEN NULL ELSE confirm_deadline END,
      confirm_reminded_at = CASE WHEN checked_in_at IS NULL THEN NULL ELSE confirm_reminded_at END,
      fee_warned_at = NULL
    WHERE id = b.id;
    -- saving the event and then its roles makes two changes in a row: keep only the newest notice
    DELETE FROM public.notifications x WHERE x.user_id = b.professional_id AND x.title = 'Evento alterado: ' || j.title AND x.created_at > now() - interval '5 minutes';
    PERFORM public.notify(b.professional_id, 'Evento alterado: ' || j.title,
      'Novo horário' || coalesce(' (' || b.role_label || ')', '') || ': ' || to_char(ns AT TIME ZONE 'America/Sao_Paulo', fmt)
        || ' até ' || to_char(j.ends_at AT TIME ZONE 'America/Sao_Paulo', fmt) || '. Antes: ' || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', fmt) || '.'
        || CASE WHEN day_changed AND b.checked_in_at IS NULL THEN ' Confirme a sua presença de novo quando pedirmos.' ELSE '' END,
      '/profissional/agenda', 'evento_alterado', ns - now() < interval '48 hours',
      jsonb_build_object('evento', j.title, 'data', to_char(ns AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
    n := n + 1;
  END LOOP;
  -- open applicants of the event (or of that role) also learn about it
  FOR a IN SELECT DISTINCT ap.professional_id FROM public.applications ap
            WHERE ap.job_id = _job AND ap.status IN ('applied','in_review','approved') AND (_role IS NULL OR ap.job_role_id = _role) LOOP
    DELETE FROM public.notifications x WHERE x.user_id = a.professional_id AND x.title = 'Vaga com novo horário: ' || j.title AND x.created_at > now() - interval '5 minutes';
    PERFORM public.notify(a.professional_id, 'Vaga com novo horário: ' || j.title,
      'A vaga em que você se candidatou agora é ' || to_char(j.starts_at AT TIME ZONE 'America/Sao_Paulo', fmt) || ' até '
        || to_char(j.ends_at AT TIME ZONE 'America/Sao_Paulo', fmt) || '. Se não puder mais, retire a candidatura.',
      '/profissional/vagas/' || _job, NULL, false, '{}'::jsonb);
  END LOOP;
  -- the company: who now clashes with another job
  SELECT string_agg(split_part(c.full_name, ' ', 1), ', ') INTO names FROM public.job_time_conflicts_internal(_job) c;
  IF names IS NOT NULL THEN
    FOR u IN SELECT c.owner_id FROM public.companies c WHERE c.id = j.company_id AND c.owner_id IS NOT NULL
             UNION SELECT m.user_id FROM public.company_members m WHERE m.company_id = j.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND 'vagas' = ANY (m.perms) LOOP
      DELETE FROM public.notifications x WHERE x.user_id = u AND x.title = 'Horário novo bate com outro trabalho' AND x.link = '/contratante/vagas/' || _job AND x.created_at > now() - interval '5 minutes';
      PERFORM public.notify(u, 'Horário novo bate com outro trabalho', names || ' tem outro trabalho perto do novo horário de ' || j.title || '. Veja na vaga e decida se mantém ou dispensa.',
        '/contratante/vagas/' || _job, NULL, true, '{}'::jsonb);
    END LOOP;
  END IF;
  RETURN n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.resync_job_times(uuid, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jobs_time_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = NEW.id AND a.status <> 'withdrawn') THEN
    INSERT INTO public.job_time_changes (job_id, old_starts, old_ends, new_starts, new_ends, changed_by)
    VALUES (NEW.id, OLD.starts_at, OLD.ends_at, NEW.starts_at, NEW.ends_at, auth.uid());
    PERFORM public.resync_job_times(NEW.id, NULL);
    PERFORM public.write_audit('job_time_changed', 'job', NEW.id,
      jsonb_build_object('old_starts', OLD.starts_at, 'old_ends', OLD.ends_at, 'new_starts', NEW.starts_at, 'new_ends', NEW.ends_at));
  END IF;
  RETURN NULL;
END $function$;
DROP TRIGGER IF EXISTS jobs_time_changed ON public.jobs;
CREATE TRIGGER jobs_time_changed AFTER UPDATE OF starts_at, ends_at ON public.jobs
  FOR EACH ROW WHEN ((OLD.starts_at, OLD.ends_at) IS DISTINCT FROM (NEW.starts_at, NEW.ends_at))
  EXECUTE FUNCTION public.jobs_time_changed();

CREATE OR REPLACE FUNCTION public.job_roles_entry_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.job_role_id = NEW.id AND a.status <> 'withdrawn') THEN
    SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
    INSERT INTO public.job_time_changes (job_id, role_label, old_starts, new_starts, changed_by)
    VALUES (NEW.job_id, NEW.label, public.role_starts_at(j.starts_at, OLD.entry_time), public.role_starts_at(j.starts_at, NEW.entry_time), auth.uid());
    PERFORM public.resync_job_times(NEW.job_id, NEW.id);
  END IF;
  RETURN NULL;
END $function$;
DROP TRIGGER IF EXISTS job_roles_entry_changed ON public.job_roles;
CREATE TRIGGER job_roles_entry_changed AFTER UPDATE OF entry_time ON public.job_roles
  FOR EACH ROW WHEN (OLD.entry_time IS DISTINCT FROM NEW.entry_time)
  EXECUTE FUNCTION public.job_roles_entry_changed();

-- Changes shown to the company and to whoever applied to the event.
CREATE OR REPLACE FUNCTION public.job_time_history(_job uuid)
RETURNS TABLE(role_label text, old_starts timestamptz, old_ends timestamptz, new_starts timestamptz, new_ends timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cid uuid;
BEGIN
  SELECT x.company_id INTO cid FROM public.jobs x WHERE x.id = _job;
  IF cid IS NULL OR NOT (public.company_member_any(cid) OR public.has_role(auth.uid(), 'admin')
      OR EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = _job AND a.professional_id = auth.uid())) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY SELECT c.role_label, c.old_starts, c.old_ends, c.new_starts, c.new_ends, c.created_at
    FROM public.job_time_changes c WHERE c.job_id = _job ORDER BY c.created_at DESC LIMIT 20;
END $function$;
REVOKE EXECUTE ON FUNCTION public.job_time_history(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_time_history(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
