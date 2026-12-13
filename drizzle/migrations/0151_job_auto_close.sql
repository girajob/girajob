-- The job closes by itself 3 hours after its end (same moment the team closes: process_booking_closure), so it leaves the
-- active lists and stops taking applications. Reviews, payments, sales and "Quem trabalhou" messages keep working on
-- closed jobs. The owner is told, with how many people are still to be paid. "Encerrar" still closes earlier.
CREATE OR REPLACE FUNCTION public.process_job_closure(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; n integer := 0; due integer;
BEGIN
  FOR j IN SELECT t.id, t.title, c.owner_id
             FROM public.jobs t JOIN public.companies c ON c.id = t.company_id
            WHERE t.status IN ('published', 'filled', 'paused') AND t.ends_at <= _now - interval '3 hours'
              AND (_job IS NULL OR t.id = _job)
            FOR UPDATE OF t SKIP LOCKED LOOP
    UPDATE public.jobs SET status = 'closed' WHERE id = j.id;
    n := n + 1;
    SELECT count(*) INTO due FROM public.bookings b
     WHERE b.job_id = j.id AND b.status = 'confirmed' AND b.checked_in_at IS NOT NULL
       AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
       AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid');
    IF j.owner_id IS NOT NULL THEN
      PERFORM public.notify(j.owner_id, 'Evento encerrado: ' || j.title,
        CASE WHEN due > 0 THEN 'Falta pagar ' || due || CASE WHEN due = 1 THEN ' pessoa' ELSE ' pessoas' END || '. Pagamentos e avaliações continuam abertos.'
             ELSE 'A vaga saiu das ativas. Avalie a equipe enquanto está fresco.' END,
        CASE WHEN due > 0 THEN '/contratante/pagamentos' ELSE '/contratante/vagas/' || j.id END, NULL, false, jsonb_build_object('job', j.id));
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_job_closure(timestamptz, uuid) FROM public, anon, authenticated;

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
  PERFORM public.process_job_closure(_now, _job);
  PERFORM public.process_fee_warnings(_now, _job);
  PERFORM public.process_open_applications(_now, _job);
  PERFORM public.process_training_reminders(_now, _job);
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;
