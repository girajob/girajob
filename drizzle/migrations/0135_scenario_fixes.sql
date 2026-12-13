-- Fixes from the full scenario test (2026-12-12):
-- 1. A time change no longer confirms people who never confirmed: the robot asks again with a short deadline.
-- 3. Publishing needs a daily pay above zero (job and every role).
-- 4. The company sees when an applicant's sign-up is still under GiraJob review (applicant_profile_status).
-- 5. Applicants left over are told: when the job fills, and when the event starts without them (applications closed).
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS filled_notified_at timestamptz;

CREATE OR REPLACE FUNCTION public.jobs_filled_tell_applicants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a record;
BEGIN
  IF NEW.status = 'filled' AND OLD.status IS DISTINCT FROM 'filled' THEN
    FOR a IN SELECT x.id, x.professional_id FROM public.applications x
              WHERE x.job_id = NEW.id AND x.status IN ('applied', 'in_review', 'approved') AND x.filled_notified_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = x.id AND w.status IN ('aguardando', 'chamado')) LOOP
      UPDATE public.applications SET filled_notified_at = now() WHERE id = a.id;
      PERFORM public.notify(a.professional_id, 'Vaga preenchida', NEW.title || ': as vagas foram preenchidas. Sua candidatura continua ativa caso alguém desista.',
        '/profissional/candidaturas', 'vagas_novas', false, '{}'::jsonb);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_filled_tell_applicants ON public.jobs;
CREATE TRIGGER jobs_filled_tell_applicants AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_filled_tell_applicants();

-- When the event starts, applications that were never picked are closed, with a notice; the reserve's at the end.
CREATE OR REPLACE FUNCTION public.process_open_applications(_now timestamptz, _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a record; n integer := 0;
BEGIN
  FOR a IN SELECT x.id, x.professional_id, j.title FROM public.applications x JOIN public.jobs j ON j.id = x.job_id
            WHERE x.status IN ('applied', 'in_review', 'approved') AND j.starts_at <= _now AND j.starts_at > _now - interval '3 days'
              AND (_job IS NULL OR x.job_id = _job)
              -- the reserve stays available after the start (direct hire, substitute call) until the event ends
              AND (j.ends_at <= _now OR NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = x.id AND w.status IN ('aguardando', 'chamado', 'expirou')))
              AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.application_id = x.id AND b.status <> 'cancelled')
            FOR UPDATE OF x LIMIT 2000 LOOP
    UPDATE public.applications SET status = 'rejected' WHERE id = a.id;
    UPDATE public.waitlist SET status = 'saiu' WHERE application_id = a.id AND status IN ('aguardando', 'expirou');
    PERFORM public.notify(a.professional_id, 'Candidatura encerrada', a.title || ': o evento começou e a equipe já estava completa. Obrigado pelo interesse, novas vagas aparecem em Explorar.',
      '/profissional/explorar', 'vagas_novas', false, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.process_open_applications(timestamptz, uuid) FROM PUBLIC, anon, authenticated;

-- 4: sign-up still under review, for the applicant cards (no other profile data).
CREATE OR REPLACE FUNCTION public.applicant_profile_status(_job uuid)
RETURNS TABLE(professional_id uuid, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT p.id, p.status::text FROM public.applications a JOIN public.profiles p ON p.id = a.professional_id
    WHERE a.job_id = _job AND p.status <> 'approved';
END $$;
REVOKE ALL ON FUNCTION public.applicant_profile_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.applicant_profile_status(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if new.starts_at <= now() then raise exception 'A data de início deve estar no futuro'; end if;
    if coalesce(new.pay_amount, 0) <= 0 then raise exception 'Informe o valor da diária'; end if;
    if tg_op = 'UPDATE' and exists (select 1 from public.job_roles r where r.job_id = new.id and coalesce(r.pay_amount, 0) <= 0) then
      raise exception 'Informe o valor da diária de todas as funções'; end if;
    if new.application_deadline is not null and new.application_deadline > new.starts_at then
      raise exception 'O prazo de candidatura deve ser antes do início'; end if;
    if new.published_at is null then new.published_at := now(); end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'closed' and new.status <> 'closed' then
    raise exception 'Vaga encerrada não pode ser reaberta';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.process_presence_and_waitlist(_now timestamp with time zone DEFAULT now(), _job uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b record; w record; hours numeric; deadline timestamptz; opened int := 0; released int := 0; expired int := 0; called int := 0;
BEGIN
  hours := public.setting_number('confirmacao_horas_antes', 12);
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.role_label, j.title, k.created_at
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL AND k.checked_in_at IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    deadline := b.starts_at - make_interval(secs => (hours * 3600)::double precision);
    IF deadline <= _now AND b.created_at >= deadline THEN
      -- Hired after the deadline window had already started: the hire itself is the confirmation.
      UPDATE public.bookings SET confirmed_at = _now WHERE id = b.id;
    ELSIF deadline <= _now THEN
      -- Hired earlier but the request was reset (the event time changed): ask again with a short deadline,
      -- never confirm by itself. Too close to the start to ask: leave it unconfirmed for the company to see.
      deadline := least(_now + interval '2 hours', b.starts_at - interval '1 hour');
      IF deadline > _now + interval '15 minutes' THEN
        UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
        PERFORM public.notify(b.professional_id, 'O horário mudou: confirme sua presença',
          b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
          '/profissional/confirmar/' || b.id, 'confirmar_presenca', true, '{}'::jsonb);
        opened := opened + 1;
      END IF;
    ELSE
      UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Confirme sua presença',
        b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
        '/profissional/confirmar/' || b.id, 'confirmar_presenca', false,
        jsonb_build_object('cargo', coalesce(b.role_label, b.title), 'evento', b.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
      opened := opened + 1;
    END IF;
  END LOOP;

  FOR b IN SELECT k.id FROM public.bookings k
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now AND k.checked_in_at IS NULL
              AND (_job IS NULL OR k.job_id = _job) LOOP
    PERFORM public.release_booking_internal(b.id, 'sem_resposta', _now);
    released := released + 1;
  END LOOP;

  FOR w IN SELECT x.id, x.job_id, x.job_role_id, x.professional_id, x.application_id FROM public.waitlist x
            WHERE x.status = 'chamado' AND x.expires_at <= _now AND (_job IS NULL OR x.job_id = _job)
            ORDER BY x.position FOR UPDATE LOOP
    UPDATE public.waitlist SET status = 'expirou' WHERE id = w.id;
    -- Off the queue, the application counts for the day again: it cannot coexist with another job that day.
    IF public.application_day_conflict(w.professional_id, w.job_id, w.application_id) IS NOT NULL THEN
      UPDATE public.applications SET status = 'withdrawn' WHERE id = w.application_id AND status IN ('applied','in_review','approved');
    END IF;
    expired := expired + 1;
  END LOOP;
  FOR w IN SELECT DISTINCT x.job_id, x.job_role_id FROM public.waitlist x
            WHERE x.status = 'expirou' AND x.updated_at >= now() - interval '1 minute' AND (_job IS NULL OR x.job_id = _job) LOOP
    called := called + public.call_waitlist_internal(w.job_id, w.job_role_id, _now);
  END LOOP;
  PERFORM public.process_late_checkins(_now, _job);
  PERFORM public.process_review_prompts(_now, _job);
  IF _job IS NULL THEN PERFORM public.process_billing(); END IF;
  PERFORM public.process_booking_closure(_now, _job);
  PERFORM public.process_fee_warnings(_now, _job);
  PERFORM public.process_open_applications(_now, _job);
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;
