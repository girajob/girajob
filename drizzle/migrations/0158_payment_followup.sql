-- Pagamento das equipes: GiraJob follows, per finished event the company pays itself, who was paid (and how), who is still
-- open and who said "Não recebi". The robot reminds the owner 1, 3 and 7 days after the event while people are open;
-- at 7 days the admins are alerted. Admins can also send the reminder by hand ("Cobrar empresa").
CREATE TABLE IF NOT EXISTS public.payment_followups (
  job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  company_stage integer NOT NULL DEFAULT 0,
  company_reminded_at timestamptz,
  admin_alerted_at timestamptz,
  nudges integer NOT NULL DEFAULT 0,
  last_nudge_at timestamptz,
  last_nudge_by uuid
);
ALTER TABLE public.payment_followups ENABLE ROW LEVEL SECURITY;

-- One line per finished event paid by the company, with someone who worked (entered and not released without pay).
CREATE OR REPLACE FUNCTION public.payment_followup_rows(_now timestamptz DEFAULT now())
RETURNS TABLE(job_id uuid, company_id uuid, company_name text, owner_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  days_after integer, worked integer, paid integer, to_pay integer, to_pay_amount numeric, not_received integer, methods jsonb, last_paid_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH people AS (
    SELECT b.job_id, b.id,
      coalesce(p.gross_amount, b.pay_amount, j.pay_amount) AS amount,
      p.status = 'paid' AS is_paid, p.paid_method, p.paid_at,
      p.dispute_status IN ('aberta', 'respondida', 'com_girajob') AS disputed
    FROM public.jobs j
    JOIN public.bookings b ON b.job_id = j.id
    LEFT JOIN public.payments p ON p.booking_id = b.id AND p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded')
    WHERE j.payer = 'company' AND j.ends_at < _now AND j.cancelled_at IS NULL AND NOT coalesce(j.is_demo, false)
      AND j.ends_at > _now - interval '120 days'
      AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
      AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
  )
  SELECT j.id, c.id, c.name, c.owner_id, j.title, j.starts_at, j.ends_at,
    floor(extract(epoch FROM _now - j.ends_at) / 86400)::integer,
    count(*)::integer,
    count(*) FILTER (WHERE x.is_paid)::integer,
    count(*) FILTER (WHERE NOT coalesce(x.is_paid, false))::integer,
    coalesce(sum(x.amount) FILTER (WHERE NOT coalesce(x.is_paid, false)), 0),
    count(*) FILTER (WHERE x.disputed)::integer,
    coalesce((SELECT jsonb_object_agg(m.k, m.n) FROM (SELECT coalesce(y.paid_method, 'outro') AS k, count(*) AS n FROM people y
                WHERE y.job_id = j.id AND y.is_paid GROUP BY 1) m), '{}'::jsonb),
    max(x.paid_at)
  FROM people x
  JOIN public.jobs j ON j.id = x.job_id
  JOIN public.companies c ON c.id = j.company_id
  GROUP BY j.id, c.id;
$$;
REVOKE EXECUTE ON FUNCTION public.payment_followup_rows(timestamptz) FROM public, anon, authenticated;

-- Admin list. _filter: 'abertos' (someone still to be paid or "Não recebi"), 'atrasados' (7+ days open), 'todos'.
CREATE OR REPLACE FUNCTION public.admin_payment_followup(_filter text DEFAULT 'abertos')
RETURNS TABLE(job_id uuid, company_id uuid, company_name text, owner_name text, owner_phone text, title text, starts_at timestamptz,
  ends_at timestamptz, days_after integer, worked integer, paid integer, to_pay integer, to_pay_amount numeric, not_received integer,
  methods jsonb, last_paid_at timestamptz, company_reminded_at timestamptz, nudges integer, last_nudge_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT r.job_id, r.company_id, r.company_name, pr.full_name, coalesce(pr.phone, co.phone), r.title, r.starts_at, r.ends_at,
    r.days_after, r.worked, r.paid, r.to_pay, r.to_pay_amount, r.not_received, r.methods, r.last_paid_at,
    f.company_reminded_at, coalesce(f.nudges, 0), f.last_nudge_at
  FROM public.payment_followup_rows(now()) r
  JOIN public.companies co ON co.id = r.company_id
  LEFT JOIN public.profiles pr ON pr.id = r.owner_id
  LEFT JOIN public.payment_followups f ON f.job_id = r.job_id
  WHERE CASE coalesce(_filter, 'abertos')
          WHEN 'todos' THEN true
          WHEN 'atrasados' THEN (r.to_pay > 0 AND r.days_after >= 7) OR r.not_received > 0
          ELSE r.to_pay > 0 OR r.not_received > 0 END
  ORDER BY (r.not_received > 0) DESC, (r.to_pay > 0 AND r.days_after >= 7) DESC, r.to_pay > 0 DESC, r.ends_at DESC;
END $$;

-- The people of one event, for the admin: paid or not, how, when, and "Não recebi".
CREATE OR REPLACE FUNCTION public.admin_job_payment_people(_job uuid)
RETURNS TABLE(booking_id uuid, name text, role_label text, entry_at timestamptz, amount numeric, status text, paid_method text,
  paid_at timestamptz, paid_note text, not_received_at timestamptz, dispute_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, pr.full_name, b.role_label, b.checked_in_at, coalesce(p.gross_amount, b.pay_amount, j.pay_amount),
    CASE WHEN p.status = 'paid' THEN 'pago' ELSE 'a_pagar' END, p.paid_method, p.paid_at, p.paid_note, p.not_received_at, p.dispute_status
  FROM public.bookings b
  JOIN public.jobs j ON j.id = b.job_id
  LEFT JOIN public.profiles pr ON pr.id = b.professional_id
  LEFT JOIN public.payments p ON p.booking_id = b.id AND p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded')
  WHERE b.job_id = _job AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
    AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
  ORDER BY (p.status = 'paid'), pr.full_name;
END $$;

CREATE OR REPLACE FUNCTION public.payment_reminder_text(_title text, _to_pay integer, _days integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _days >= 7 THEN 'Já são ' || _days || ' dias' ELSE 'O evento ' || _title || ' terminou' END
    || ' e ' || _to_pay || CASE WHEN _to_pay = 1 THEN ' pessoa ainda está' ELSE ' pessoas ainda estão' END
    || ' sem pagamento marcado. Se já pagou, marque como pago. Se não, pague para a equipe não ficar esperando.';
$$;

-- "Cobrar empresa": the admin sends the reminder now.
CREATE OR REPLACE FUNCTION public.admin_nudge_company_payment(_job uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO r FROM public.payment_followup_rows(now()) x WHERE x.job_id = _job;
  IF r.job_id IS NULL OR r.to_pay = 0 THEN RAISE EXCEPTION 'Este evento não tem ninguém sem pagamento'; END IF;
  IF r.owner_id IS NULL THEN RAISE EXCEPTION 'A empresa não tem responsável cadastrado'; END IF;
  PERFORM public.notify(r.owner_id, 'Pagamento da equipe: ' || r.title,
    public.payment_reminder_text(r.title, r.to_pay, r.days_after), '/contratante/pagamentos', 'pagamento', true,
    jsonb_build_object('job', r.job_id, 'from', 'girajob'));
  INSERT INTO public.payment_followups (job_id, nudges, last_nudge_at, last_nudge_by) VALUES (_job, 1, now(), auth.uid())
  ON CONFLICT (job_id) DO UPDATE SET nudges = payment_followups.nudges + 1, last_nudge_at = now(), last_nudge_by = auth.uid();
  PERFORM public.write_audit('payment_nudge', 'job', _job, jsonb_build_object('to_pay', r.to_pay, 'days', r.days_after));
  RETURN r.to_pay;
END $$;

-- Robot: reminders to the owner at 1, 3 and 7 days (once each, only the latest due stage); admins alerted at 7 days.
CREATE OR REPLACE FUNCTION public.process_payment_followup(_now timestamptz DEFAULT now())
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; stage integer; done integer; a record; n integer := 0;
BEGIN
  FOR r IN SELECT * FROM public.payment_followup_rows(_now) x WHERE x.to_pay > 0 AND x.days_after >= 1 AND x.days_after <= 30 LOOP
  BEGIN -- one event failing never stops the others, nor the robot
    stage := CASE WHEN r.days_after >= 7 THEN 3 WHEN r.days_after >= 3 THEN 2 ELSE 1 END;
    SELECT company_stage INTO done FROM public.payment_followups WHERE job_id = r.job_id;
    IF coalesce(done, 0) < stage THEN
      IF r.owner_id IS NOT NULL THEN
        PERFORM public.notify(r.owner_id, 'Pagamento da equipe: ' || r.title,
          public.payment_reminder_text(r.title, r.to_pay, r.days_after), '/contratante/pagamentos', 'pagamento', stage = 3,
          jsonb_build_object('job', r.job_id));
      END IF;
      INSERT INTO public.payment_followups (job_id, company_stage, company_reminded_at) VALUES (r.job_id, stage, _now)
      ON CONFLICT (job_id) DO UPDATE SET company_stage = stage, company_reminded_at = _now;
      n := n + 1;
    END IF;
    IF stage = 3 AND NOT EXISTS (SELECT 1 FROM public.payment_followups f WHERE f.job_id = r.job_id AND f.admin_alerted_at IS NOT NULL) THEN
      FOR a IN SELECT DISTINCT r2.user_id FROM public.user_roles r2 JOIN public.profiles pf ON pf.id = r2.user_id WHERE r2.role = 'admin' LOOP
        PERFORM public.notify(a.user_id, r.company_name || ': ' || r.days_after || ' dias sem baixa de pagamento',
          r.title || ' · ' || r.to_pay || CASE WHEN r.to_pay = 1 THEN ' pessoa' ELSE ' pessoas' END || ' sem pagamento marcado ('
            || 'R$ ' || replace(to_char(r.to_pay_amount, 'FM999999990.00'), '.', ',') || ').',
          '/admin/pagamentos-equipes', 'pagamento', true, jsonb_build_object('job', r.job_id));
      END LOOP;
      UPDATE public.payment_followups SET admin_alerted_at = _now WHERE job_id = r.job_id;
    END IF;
  EXCEPTION WHEN others THEN RAISE WARNING 'payment followup % failed: %', r.job_id, SQLERRM;
  END;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_payment_followup(timestamptz) FROM public, anon, authenticated;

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
  IF _job IS NULL THEN PERFORM public.process_payment_followup(_now); END IF;
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;

CREATE OR REPLACE FUNCTION public.admin_nav_counts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'live', (SELECT count(*) FROM public.jobs j WHERE j.status IN ('published','filled','closed') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()),
    'incidents', (SELECT count(*) FROM public.incidents i WHERE i.kind = 'ocorrencia' AND (i.status = 'aberta' OR (i.status = 'aguarda_resposta' AND i.reply_deadline < now()))),
    'professionals', (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'professional' WHERE p.status = 'pending_verification'),
    'fee_people', (SELECT count(DISTINCT b.professional_id) FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
        WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro')
          AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL),
    'jobs_review', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()),
    'jobs_review_late', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()
        AND (j.submitted_at < now() - interval '12 hours' OR j.starts_at < now() + interval '24 hours')),
    'companies_review', (SELECT count(*) FROM public.companies c WHERE c.approval = 'pendente'),
    'support_open', (SELECT count(*) FROM public.support_requests s WHERE s.status = 'aberto'),
    'seller_withdrawals', (SELECT count(*) FROM public.seller_withdrawals w WHERE w.status = 'pedido'),
    'pay_late', (SELECT count(*) FROM public.payment_followup_rows(now()) r WHERE (r.to_pay > 0 AND r.days_after >= 7) OR r.not_received > 0));
END $function$;

GRANT EXECUTE ON FUNCTION public.admin_payment_followup(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_job_payment_people(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_nudge_company_payment(uuid) TO authenticated;
