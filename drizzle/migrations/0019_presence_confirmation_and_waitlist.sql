CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirm_deadline timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_reason text;
CREATE INDEX IF NOT EXISTS bookings_awaiting_confirmation_idx ON public.bookings (starts_at) WHERE status = 'confirmed' AND confirmed_at IS NULL;

CREATE TABLE public.waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  job_role_id uuid REFERENCES public.job_roles(id) ON DELETE CASCADE,
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL,
  position integer NOT NULL,
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','chamado','aceitou','expirou','saiu')),
  called_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX waitlist_one_open_per_application ON public.waitlist (application_id) WHERE status IN ('aguardando','chamado');
CREATE INDEX waitlist_queue_idx ON public.waitlist (job_id, job_role_id, status, position);
CREATE INDEX waitlist_professional_idx ON public.waitlist (professional_id, status);
CREATE INDEX waitlist_job_role_idx ON public.waitlist (job_role_id);
CREATE INDEX waitlist_calls_idx ON public.waitlist (expires_at) WHERE status = 'chamado';
GRANT SELECT ON public.waitlist TO authenticated;
GRANT ALL ON public.waitlist TO service_role;
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
CREATE POLICY "professional company and admin read waitlist" ON public.waitlist FOR SELECT TO authenticated
USING (
  professional_id = (SELECT auth.uid())
  OR job_id IN (SELECT j.id FROM public.jobs j JOIN public.companies c ON c.id = j.company_id WHERE c.owner_id = (SELECT auth.uid()))
  OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
);
CREATE TRIGGER waitlist_touch BEFORE UPDATE ON public.waitlist FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Numeric platform setting with a default (deadlines live in platform_settings, admin-only).
CREATE OR REPLACE FUNCTION public.setting_number(_key text, _default numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT CASE WHEN value #>> '{}' ~ '^[0-9]+(\.[0-9]+)?$' AND (value #>> '{}')::numeric > 0 THEN (value #>> '{}')::numeric END
                   FROM public.platform_settings WHERE key = _key), _default)
$$;
REVOKE EXECUTE ON FUNCTION public.setting_number(text, numeric) FROM public, anon, authenticated;

-- Being on the reserve list does not hold the professional's day.
CREATE OR REPLACE FUNCTION public.application_day_conflict(_pro uuid, _job uuid, _exclude uuid DEFAULT NULL::uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 SELECT jsonb_build_object('application_id',a.id,'job_id',j.id,'job_title',j.title,'company_name',c.name,'role_label',r.label,
   'starts_at',public.role_starts_at(j.starts_at,r.entry_time),'ends_at',j.ends_at,'status',a.status)
 FROM public.applications a JOIN public.jobs j ON j.id=a.job_id JOIN public.companies c ON c.id=j.company_id LEFT JOIN public.job_roles r ON r.id=a.job_role_id
 WHERE a.professional_id=_pro AND a.status IN ('applied','in_review','approved','hired') AND a.id IS DISTINCT FROM _exclude
  AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id=a.id AND w.status IN ('aguardando','chamado'))
  AND (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date=(SELECT (t.starts_at AT TIME ZONE 'America/Sao_Paulo')::date FROM public.jobs t WHERE t.id=_job)
 ORDER BY (a.status='hired') DESC, a.created_at LIMIT 1 $function$;

-- Hiring is re-checked too, because a reserve application may coexist with another one that day.
CREATE OR REPLACE FUNCTION public.guard_one_application_per_day()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
 IF NEW.status IN ('applied','in_review','approved','hired')
    AND (TG_OP='INSERT' OR OLD.status NOT IN ('applied','in_review','approved','hired') OR (NEW.status='hired' AND OLD.status<>'hired'))
    AND public.application_day_conflict(NEW.professional_id,NEW.job_id,NEW.id) IS NOT NULL THEN
  RAISE EXCEPTION 'Este profissional já está em outra vaga neste dia';
 END IF;
 RETURN NEW;
END $function$;

-- Calls the next people in the queue of one role (or of a job without roles).
CREATE OR REPLACE FUNCTION public.call_waitlist_internal(_job uuid, _role uuid, _now timestamptz)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; r public.job_roles; w public.waitlist; a public.applications;
  s timestamptz; free int; job_free int; active_calls int; to_call int; minutes numeric; called int := 0; until_at timestamptz;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job FOR UPDATE;
  IF NOT FOUND OR j.status NOT IN ('published','paused','filled') THEN RETURN 0; END IF;
  s := j.starts_at;
  SELECT j.positions - count(*) INTO job_free FROM public.bookings WHERE job_id = j.id AND status <> 'cancelled';
  free := job_free;
  IF _role IS NOT NULL THEN
    SELECT * INTO r FROM public.job_roles WHERE id = _role AND job_id = j.id;
    IF NOT FOUND THEN RETURN 0; END IF;
    s := public.role_starts_at(j.starts_at, r.entry_time);
    SELECT least(job_free, r.positions - count(*)) INTO free FROM public.bookings WHERE job_role_id = r.id AND status <> 'cancelled';
  END IF;
  IF s <= _now OR free <= 0 THEN RETURN 0; END IF;
  SELECT count(*) INTO active_calls FROM public.waitlist
   WHERE job_id = j.id AND job_role_id IS NOT DISTINCT FROM _role AND status = 'chamado' AND expires_at > _now;
  -- Less than 2 hours to go: call the first three at once; whoever accepts first keeps the spot.
  to_call := CASE WHEN s - _now < interval '2 hours' THEN free * 3 ELSE free END - active_calls;
  minutes := public.setting_number('reserva_minutos', 30);
  until_at := least(_now + make_interval(secs => (minutes * 60)::double precision), s);
  FOR w IN SELECT * FROM public.waitlist WHERE job_id = j.id AND job_role_id IS NOT DISTINCT FROM _role AND status = 'aguardando' ORDER BY position, created_at FOR UPDATE LOOP
    EXIT WHEN to_call <= 0;
    SELECT * INTO a FROM public.applications WHERE id = w.application_id;
    IF a.status NOT IN ('applied','in_review','approved') THEN
      UPDATE public.waitlist SET status = 'saiu' WHERE id = w.id;
      CONTINUE;
    END IF;
    -- One job per day: whoever already has another job that day is skipped and keeps the place in the queue.
    CONTINUE WHEN public.application_day_conflict(w.professional_id, j.id, a.id) IS NOT NULL;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.professional_id AND b.status = 'confirmed'
                           AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(s, j.ends_at, '[)'));
    UPDATE public.waitlist SET status = 'chamado', called_at = _now, expires_at = until_at WHERE id = w.id;
    PERFORM public.notify(w.professional_id, 'Abriu uma vaga para você',
      j.title || coalesce(' · ' || r.label, '') || '. Aceite até ' || to_char(until_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || ' (' || round(minutes)::text || ' minutos).',
      '/profissional/reserva/' || w.id, 'chamado_reserva', true,
      jsonb_build_object('cargo', coalesce(r.label, j.title), 'evento', j.title, 'data', to_char(s AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
    to_call := to_call - 1; called := called + 1;
  END LOOP;
  RETURN called;
END $$;
REVOKE EXECUTE ON FUNCTION public.call_waitlist_internal(uuid, uuid, timestamptz) FROM public, anon, authenticated;

-- Frees a hired spot (declined or deadline missed), tells the company and lets the reserve be called.
CREATE OR REPLACE FUNCTION public.release_booking_internal(_booking uuid, _reason text, _now timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; j public.jobs; late boolean; pro_name text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR b.status <> 'confirmed' THEN RETURN; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id FOR UPDATE;
  late := b.starts_at - _now < interval '24 hours';
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = _now, late_cancellation = late, cancel_reason = _reason WHERE id = b.id;
  DELETE FROM public.service_qr_tokens WHERE booking_id = b.id;
  UPDATE public.applications SET status = 'withdrawn' WHERE id = b.application_id AND status = 'hired';
  IF j.status = 'filled' AND NOT EXISTS (SELECT 1 FROM public.companies WHERE id = j.company_id AND blocked) THEN
    UPDATE public.jobs SET status = 'published' WHERE id = j.id;
  END IF;
  SELECT coalesce(full_name, 'Um profissional') INTO pro_name FROM public.profiles WHERE id = b.professional_id;
  PERFORM public.write_audit('presence_' || _reason, 'booking', b.id, jsonb_build_object('late_cancellation', late));
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = j.company_id),
    coalesce(pro_name, 'Um profissional') || CASE WHEN _reason = 'sem_resposta' THEN ' não confirmou presença em ' ELSE ' avisou que não vai em ' END
      || coalesce(b.role_label, j.title) || '. A vaga voltou a ficar aberta.',
    j.title, '/contratante/vagas/' || j.id, 'empresa_desistencia', late,
    jsonb_build_object('cargo', coalesce(b.role_label, j.title), 'evento', j.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
END $$;
REVOKE EXECUTE ON FUNCTION public.release_booking_internal(uuid, text, timestamptz) FROM public, anon, authenticated;

-- Any cancelled hire (decline, missed deadline, withdrawal, job switch) calls the reserve of that role.
CREATE OR REPLACE FUNCTION public.booking_cancelled_calls_waitlist()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.call_waitlist_internal(NEW.job_id, NEW.job_role_id, now());
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.booking_cancelled_calls_waitlist() FROM public, anon, authenticated;
CREATE TRIGGER bookings_cancelled_calls_waitlist AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
  EXECUTE FUNCTION public.booking_cancelled_calls_waitlist();

-- An application that stops being a candidate leaves the queue.
CREATE OR REPLACE FUNCTION public.application_leaves_waitlist()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.waitlist SET status = 'saiu' WHERE application_id = NEW.id AND status IN ('aguardando','chamado');
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.application_leaves_waitlist() FROM public, anon, authenticated;
CREATE TRIGGER applications_leave_waitlist AFTER UPDATE OF status ON public.applications
  FOR EACH ROW WHEN (NEW.status IN ('withdrawn','rejected','hired') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.application_leaves_waitlist();

CREATE OR REPLACE FUNCTION public.confirm_presence(_booking uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Este trabalho não está mais ativo'; END IF;
  IF b.confirmed_at IS NOT NULL THEN RETURN; END IF;
  IF b.confirm_deadline IS NOT NULL AND b.confirm_deadline <= now() THEN RAISE EXCEPTION 'O prazo para confirmar acabou'; END IF;
  UPDATE public.bookings SET confirmed_at = now() WHERE id = b.id;
  PERFORM public.write_audit('presence_confirmed', 'booking', b.id, '{}'::jsonb);
END $$;
REVOKE EXECUTE ON FUNCTION public.confirm_presence(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.confirm_presence(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.decline_presence(_booking uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Este trabalho não está mais ativo'; END IF;
  IF b.checked_in_at IS NOT NULL OR b.starts_at <= now() THEN RAISE EXCEPTION 'Este trabalho já começou e não pode ser cancelado'; END IF;
  PERFORM public.release_booking_internal(b.id, 'recusou', now());
END $$;
REVOKE EXECUTE ON FUNCTION public.decline_presence(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.decline_presence(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_to_waitlist(_application uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.applications; j public.jobs; pos int; new_id uuid; label text;
BEGIN
  SELECT * INTO a FROM public.applications WHERE id = _application;
  IF NOT FOUND THEN RAISE EXCEPTION 'Candidatura não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = a.job_id FOR UPDATE;
  IF NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF a.status NOT IN ('applied','in_review','approved') THEN RAISE EXCEPTION 'Esta candidatura não pode ir para a reserva'; END IF;
  IF j.starts_at <= now() THEN RAISE EXCEPTION 'Este evento já começou'; END IF;
  IF EXISTS (SELECT 1 FROM public.waitlist WHERE application_id = a.id AND status IN ('aguardando','chamado')) THEN
    RAISE EXCEPTION 'Esta pessoa já está na reserva';
  END IF;
  SELECT coalesce(max(position), 0) + 1 INTO pos FROM public.waitlist
   WHERE job_id = j.id AND job_role_id IS NOT DISTINCT FROM a.job_role_id AND status IN ('aguardando','chamado');
  INSERT INTO public.waitlist (job_id, job_role_id, application_id, professional_id, position)
  VALUES (j.id, a.job_role_id, a.id, a.professional_id, pos) RETURNING id INTO new_id;
  SELECT r.label INTO label FROM public.job_roles r WHERE r.id = a.job_role_id;
  PERFORM public.write_audit('waitlist_added', 'application', a.id, jsonb_build_object('position', pos));
  PERFORM public.notify(a.professional_id, 'Você está na lista de reserva',
    j.title || coalesce(' · ' || label, '') || '. Posição ' || pos || ' na fila. Avisaremos se abrir uma vaga.', '/profissional/candidaturas');
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.add_to_waitlist(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_from_waitlist(_waitlist uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.waitlist; j public.jobs;
BEGIN
  SELECT * INTO w FROM public.waitlist WHERE id = _waitlist FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reserva não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = w.job_id;
  IF NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF w.status NOT IN ('aguardando','chamado') THEN RETURN; END IF;
  UPDATE public.waitlist SET status = 'saiu' WHERE id = w.id;
  IF w.status = 'chamado' THEN PERFORM public.call_waitlist_internal(w.job_id, w.job_role_id, now()); END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.remove_from_waitlist(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_from_waitlist(uuid) TO authenticated;

-- Company (or admin) calls the reserve of a role by hand; returns how many were called.
CREATE OR REPLACE FUNCTION public.call_from_waitlist(_job_role uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.job_roles; j public.jobs;
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id;
  IF NOT (public.owns_company(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.call_waitlist_internal(j.id, r.id, now());
END $$;
REVOKE EXECUTE ON FUNCTION public.call_from_waitlist(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.call_from_waitlist(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_waitlist_call(_waitlist uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.waitlist; a public.applications; j public.jobs; r public.job_roles; hired int; b_id uuid; s timestamptz; amount numeric; pro_name text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre para continuar'; END IF;
  SELECT * INTO w FROM public.waitlist WHERE id = _waitlist AND professional_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Chamado não encontrado'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = w.job_id FOR UPDATE;
  SELECT * INTO w FROM public.waitlist WHERE id = _waitlist FOR UPDATE;
  IF w.status <> 'chamado' THEN RAISE EXCEPTION 'Este chamado não está mais disponível'; END IF;
  IF w.expires_at <= now() THEN RAISE EXCEPTION 'O prazo para aceitar acabou'; END IF;
  SELECT * INTO a FROM public.applications WHERE id = w.application_id FOR UPDATE;
  IF a.status NOT IN ('applied','in_review','approved') THEN RAISE EXCEPTION 'Esta candidatura não está mais ativa'; END IF;
  IF j.status NOT IN ('published','paused','filled') OR j.starts_at <= now() THEN RAISE EXCEPTION 'Vaga não está ativa'; END IF;
  IF public.application_day_conflict(auth.uid(), j.id, a.id) IS NOT NULL THEN RAISE EXCEPTION 'Você já está em outra vaga neste dia'; END IF;
  s := j.starts_at; amount := j.pay_amount;
  IF w.job_role_id IS NOT NULL THEN
    SELECT * INTO r FROM public.job_roles WHERE id = w.job_role_id AND job_id = j.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
    IF (SELECT count(*) FROM public.bookings WHERE job_role_id = r.id AND status <> 'cancelled') >= r.positions THEN RAISE EXCEPTION 'Outra pessoa aceitou esta vaga primeiro'; END IF;
    s := public.role_starts_at(j.starts_at, r.entry_time); amount := r.pay_amount;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(a.professional_id::text));
  SELECT count(*) INTO hired FROM public.bookings WHERE job_id = j.id AND status <> 'cancelled';
  IF hired >= j.positions THEN RAISE EXCEPTION 'Outra pessoa aceitou esta vaga primeiro'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = a.professional_id AND b.status = 'confirmed' AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(s, j.ends_at, '[)')) THEN
    RAISE EXCEPTION 'Você já tem um trabalho confirmado nesse horário';
  END IF;
  -- Accepting the call already counts as confirming presence.
  INSERT INTO public.bookings (application_id, job_id, professional_id, company_id, starts_at, ends_at, job_role_id, role_label, pay_amount, confirmed_at)
  VALUES (a.id, j.id, a.professional_id, j.company_id, s, j.ends_at, a.job_role_id, r.label, amount, now()) RETURNING id INTO b_id;
  UPDATE public.waitlist SET status = 'aceitou' WHERE id = w.id;
  UPDATE public.applications SET status = 'hired' WHERE id = a.id;
  INSERT INTO public.service_qr_tokens (booking_id, expires_at) VALUES (b_id, j.ends_at + interval '6 hours');
  INSERT INTO public.job_analytics_events (job_id, actor_id, event_type) VALUES (j.id, a.professional_id, 'hire_confirmed') ON CONFLICT DO NOTHING;
  IF hired + 1 >= j.positions THEN UPDATE public.jobs SET status = 'filled' WHERE id = j.id AND status = 'published'; END IF;
  -- Others called for the same spot go back to waiting when nothing is left for them.
  IF (w.job_role_id IS NOT NULL AND (SELECT count(*) FROM public.bookings WHERE job_role_id = w.job_role_id AND status <> 'cancelled') >= r.positions) OR hired + 1 >= j.positions THEN
    UPDATE public.waitlist SET status = 'aguardando', called_at = NULL, expires_at = NULL
     WHERE job_id = j.id AND job_role_id IS NOT DISTINCT FROM w.job_role_id AND status = 'chamado' AND id <> w.id;
  END IF;
  SELECT coalesce(full_name, 'Um profissional') INTO pro_name FROM public.profiles WHERE id = a.professional_id;
  PERFORM public.write_audit('waitlist_accepted', 'booking', b_id, jsonb_build_object('waitlist', w.id));
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = j.company_id),
    coalesce(pro_name, 'Um profissional') || ' aceitou a vaga de ' || coalesce(r.label, j.title) || ' pela lista de reserva.', j.title, '/contratante/vagas/' || j.id);
  RETURN b_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.accept_waitlist_call(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accept_waitlist_call(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.decline_waitlist_call(_waitlist uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.waitlist; was text;
BEGIN
  SELECT * INTO w FROM public.waitlist WHERE id = _waitlist AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chamado não encontrado'; END IF;
  IF w.status NOT IN ('aguardando','chamado') THEN RETURN; END IF;
  was := w.status;
  UPDATE public.waitlist SET status = 'saiu' WHERE id = w.id;
  UPDATE public.applications SET status = 'withdrawn' WHERE id = w.application_id AND status IN ('applied','in_review','approved');
  IF was = 'chamado' THEN PERFORM public.call_waitlist_internal(w.job_id, w.job_role_id, now()); END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.decline_waitlist_call(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.decline_waitlist_call(uuid) TO authenticated;

-- Runs on a schedule: opens confirmations 24 h before, expires deadlines and calls the reserve.
CREATE OR REPLACE FUNCTION public.process_presence_and_waitlist(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; w record; hours numeric; deadline timestamptz; opened int := 0; released int := 0; expired int := 0; called int := 0;
BEGIN
  hours := public.setting_number('confirmacao_horas_antes', 12);
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.role_label, j.title
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    deadline := b.starts_at - make_interval(secs => (hours * 3600)::double precision);
    IF deadline <= _now THEN
      -- Hired after the deadline window had already started: the hire itself is the confirmation.
      UPDATE public.bookings SET confirmed_at = _now WHERE id = b.id;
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
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now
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
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $$;
REVOKE EXECUTE ON FUNCTION public.process_presence_and_waitlist(timestamptz, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_presence_and_waitlist(timestamptz, uuid) TO service_role;

-- Company board: confirmations per role.
CREATE OR REPLACE FUNCTION public.job_confirmations(_job uuid)
RETURNS TABLE (job_role_id uuid, role_label text, confirmed bigint, awaiting bigint, not_asked bigint, declined bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND (public.owns_company(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT b.job_role_id, max(b.role_label),
    count(*) FILTER (WHERE b.status <> 'cancelled' AND b.confirmed_at IS NOT NULL),
    count(*) FILTER (WHERE b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.confirm_deadline IS NOT NULL),
    count(*) FILTER (WHERE b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.confirm_deadline IS NULL),
    count(*) FILTER (WHERE b.status = 'cancelled' AND b.cancel_reason IN ('recusou','sem_resposta'))
  FROM public.bookings b WHERE b.job_id = _job GROUP BY b.job_role_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_confirmations(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_confirmations(uuid) TO authenticated;