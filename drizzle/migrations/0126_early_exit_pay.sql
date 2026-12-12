-- Leaving before the end (after the gate let the person in). The company picks one of three:
--   liberado_sem_pagamento   the person had to go and did not complete the day: no pay
--   dispensado_sem_pagamento sent away (something went wrong), reason required: no pay
--   dispensado_pago          sent away but paid the day
-- No pay means no payment line, so GiraJob charges no fee. When the company pays, GiraJob's fee follows the usual rule,
-- and the admin may waive it case by case (admin_set_exit_fee). Normal end of shift keeps exit_outcome NULL ('turno').
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_outcome text
  CHECK (exit_outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento', 'dispensado_pago'));
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_note text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_set_by uuid;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_set_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_fee_waived boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.end_work_early(_booking uuid, _outcome text, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; n timestamptz := now(); note text := nullif(left(btrim(coalesce(_note, '')), 300), '');
        pay public.payments; msg text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT (public.company_can(b.company_id, 'vagas') OR public.company_can(b.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _outcome NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento', 'dispensado_pago') THEN RAISE EXCEPTION 'Escolha como foi a saída'; END IF;
  IF _outcome = 'dispensado_sem_pagamento' AND note IS NULL THEN RAISE EXCEPTION 'Escreva o motivo de dispensar sem pagamento'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'A pessoa ainda não entrou: use Dispensar na lista da equipe'; END IF;
  IF b.status = 'cancelled' THEN RAISE EXCEPTION 'Contratação cancelada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT * INTO pay FROM public.payments WHERE booking_id = b.id AND kind = 'service' AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1;
  IF _outcome <> 'dispensado_pago' AND pay.id IS NOT NULL AND pay.status <> 'pending' THEN
    RAISE EXCEPTION 'O pagamento desta pessoa já foi feito: não dá mais para tirar o pagamento';
  END IF;
  IF b.checked_out_at IS NULL THEN
    INSERT INTO public.checkins (booking_id, kind, at, method, reason, validated_by)
      VALUES (b.id, 'saida', n, 'portaria', CASE _outcome WHEN 'liberado_sem_pagamento' THEN 'Liberado sem pagamento' WHEN 'dispensado_sem_pagamento' THEN 'Dispensado sem pagamento' ELSE 'Dispensado com pagamento' END || coalesce(': ' || note, ''), auth.uid());
    UPDATE public.bookings SET checked_out_at = n WHERE id = b.id;
  END IF;
  UPDATE public.bookings SET exit_outcome = _outcome, exit_note = note, exit_set_by = auth.uid(), exit_set_at = n WHERE id = b.id;
  IF _outcome <> 'dispensado_pago' AND pay.id IS NOT NULL THEN
    UPDATE public.payments SET status = 'cancelled' WHERE id = pay.id;  -- pending line removed: no pay, no GiraJob fee
  END IF;
  msg := CASE _outcome
    WHEN 'liberado_sem_pagamento' THEN 'Você foi liberado antes do fim e, como não completou o dia, não há diária a receber.'
    WHEN 'dispensado_sem_pagamento' THEN 'Você foi dispensado do evento sem pagamento.'
    ELSE 'Você foi dispensado do evento e vai receber a diária normalmente.' END;
  PERFORM public.notify(b.professional_id, 'Saída registrada: ' || j.title, msg || coalesce(' Motivo: ' || note, '') || ' Se discordar, fale com a GiraJob pela Ajuda.',
    '/profissional/agenda', 'evento_alterado', true, '{}'::jsonb);
  PERFORM public.write_audit('end_work_early', 'booking', b.id, jsonb_build_object('outcome', _outcome, 'note', note, 'job_id', b.job_id));
  RETURN jsonb_build_object('outcome', _outcome, 'checked_out_at', coalesce(b.checked_out_at, n));
END $$;
REVOKE ALL ON FUNCTION public.end_work_early(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_work_early(uuid, text, text) TO authenticated;

-- What the company/gate screens need to know about each person's exit (within the manager's area).
CREATE OR REPLACE FUNCTION public.job_exit_outcomes(_job uuid)
RETURNS TABLE(booking_id uuid, exit_outcome text, exit_note text, exit_set_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'financeiro')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY SELECT b.id, b.exit_outcome, b.exit_note, b.exit_set_at FROM public.bookings b
    WHERE b.job_id = _job AND b.exit_outcome IS NOT NULL AND public.scope_role_ok(j.company_id, b.job_role_id);
END $$;
REVOKE ALL ON FUNCTION public.job_exit_outcomes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_exit_outcomes(uuid) TO authenticated;

-- Admin: early exits of the last days, and charging or not GiraJob's fee when the company paid.
CREATE OR REPLACE FUNCTION public.admin_early_exits(_days integer DEFAULT 30)
RETURNS TABLE(booking_id uuid, job_title text, company_name text, worker_name text, exit_outcome text, exit_note text, exit_set_at timestamptz,
              pay numeric, payment_id uuid, payment_status text, pro_fee numeric, fee_waived boolean, fee_settled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT b.id, j.title, c.name, coalesce(p.full_name, 'Profissional'), b.exit_outcome, b.exit_note, b.exit_set_at,
      coalesce(b.pay_amount, j.pay_amount), pay.id, pay.status, pay.pro_fee_amount, b.exit_fee_waived, pay.pro_fee_settled_at IS NOT NULL
    FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id JOIN public.companies c ON c.id = b.company_id
    LEFT JOIN public.profiles p ON p.id = b.professional_id
    LEFT JOIN LATERAL (SELECT * FROM public.payments x WHERE x.booking_id = b.id AND x.kind = 'service' AND x.status <> 'cancelled' ORDER BY x.created_at DESC LIMIT 1) pay ON true
    WHERE b.exit_outcome IS NOT NULL AND b.exit_set_at > now() - make_interval(days => greatest(1, least(coalesce(_days, 30), 365)))
    ORDER BY b.exit_set_at DESC LIMIT 300;
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_exit_fee(_booking uuid, _charge boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; pay public.payments; fee numeric;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR b.exit_outcome IS DISTINCT FROM 'dispensado_pago' THEN RAISE EXCEPTION 'Só vale para quem foi dispensado com pagamento'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT * INTO pay FROM public.payments WHERE booking_id = b.id AND kind = 'service' AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  UPDATE public.bookings SET exit_fee_waived = NOT _charge WHERE id = b.id;
  IF pay.id IS NULL THEN RETURN; END IF;  -- the list is generated later and reads exit_fee_waived
  IF pay.pro_fee_settled_at IS NOT NULL OR pay.paid_method = 'girajob' AND pay.status = 'paid' THEN
    RAISE EXCEPTION 'A taxa deste pagamento já foi acertada';
  END IF;
  fee := CASE WHEN _charge THEN public.pro_fee_for_company(j.company_id, j.starts_at, pay.gross_amount) ELSE 0 END;
  UPDATE public.payments SET pro_fee_amount = fee, fee_amount = fee + coalesce(contractor_fee_amount, 0), net_amount = gross_amount - fee WHERE id = pay.id;
  PERFORM public.write_audit('admin_set_exit_fee', 'booking', b.id, jsonb_build_object('charge', _charge, 'fee', fee));
END $$;
REVOKE ALL ON FUNCTION public.admin_early_exits(integer), public.admin_set_exit_fee(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_early_exits(integer), public.admin_set_exit_fee(uuid, boolean) TO authenticated;

-- Payment list and every total skip people who left without pay.
CREATE OR REPLACE FUNCTION public.generate_payment_list(_job uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs; n integer; pro_pct numeric; con_pct numeric;
begin
  select * into j from public.jobs where id=_job;
  if not found or not public.company_can(j.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  pro_pct := public.service_fee_pct();
  con_pct := public.contractor_fee_pct();
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  select 'service', j.company_id, b.id, coalesce(b.pay_amount,j.pay_amount),
    CASE WHEN b.exit_fee_waived THEN 0 ELSE public.pro_fee_for_company(j.company_id, j.starts_at, coalesce(b.pay_amount,j.pay_amount)) END + round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2),
    coalesce(b.pay_amount,j.pay_amount) - CASE WHEN b.exit_fee_waived THEN 0 ELSE public.pro_fee_for_company(j.company_id, j.starts_at, coalesce(b.pay_amount,j.pay_amount)) END,
    'pending', 'job:' || j.id::text || ':' || b.id::text,
    CASE WHEN b.exit_fee_waived THEN 0 ELSE public.pro_fee_for_company(j.company_id, j.starts_at, coalesce(b.pay_amount,j.pay_amount)) END,
    round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2),
    coalesce(b.pay_amount,j.pay_amount) + round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2)
  from public.bookings b
  where b.job_id=j.id and b.status in ('confirmed','completed') and b.checked_in_at is not null and coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
  on conflict (idempotency_key) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.write_audit('payment_list_generated','job',j.id,jsonb_build_object('created',n));
  end if;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.payment_for_booking(_booking uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; j public.jobs; v_id uuid; pro_pct numeric; con_pct numeric; g numeric;
begin
  select * into b from public.bookings where id=_booking;
  if not found or not public.company_can(b.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  if b.status not in ('confirmed','completed') then raise exception 'Contratação cancelada'; end if;
  if b.exit_outcome in ('liberado_sem_pagamento', 'dispensado_sem_pagamento') then raise exception 'Esta pessoa saiu sem pagamento: mude a saída para Dispensar e pagar se quiser pagar'; end if;
  select * into j from public.jobs where id=b.job_id;
  pro_pct := public.service_fee_pct();
  con_pct := public.contractor_fee_pct();
  g := coalesce(b.pay_amount, j.pay_amount);
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  values ('service', j.company_id, b.id, g, public.pro_fee_for_company(j.company_id, j.starts_at, g) + round(g*con_pct/100,2), g - public.pro_fee_for_company(j.company_id, j.starts_at, g), 'pending',
    'job:' || j.id::text || ':' || b.id::text, public.pro_fee_for_company(j.company_id, j.starts_at, g), round(g*con_pct/100,2), g + round(g*con_pct/100,2))
  on conflict (idempotency_key) do nothing;
  select id into v_id from public.payments where idempotency_key = 'job:' || j.id::text || ':' || b.id::text;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.company_payment_overview(_company uuid)
 RETURNS TABLE(job_id uuid, title text, starts_at timestamp with time zone, ends_at timestamp with time zone, payer text, hired integer, entered integer, paid integer, to_pay integer, to_pay_amount numeric, open_disputes integer, deposit_open boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.company_can(_company, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, j.title, j.starts_at, j.ends_at, j.payer::text,
    count(b.id)::integer,
    count(b.id) FILTER (WHERE b.checked_in_at IS NOT NULL)::integer,
    count(b.id) FILTER (WHERE p.status = 'paid')::integer,
    -- open: a pending payment, or someone who entered and has no payment line yet
    count(b.id) FILTER (WHERE p.status = 'pending' OR (p.id IS NULL AND b.checked_in_at IS NOT NULL AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')))::integer,
    coalesce(sum(coalesce(p.gross_amount, b.pay_amount, j.pay_amount)) FILTER (WHERE p.status = 'pending' OR (p.id IS NULL AND b.checked_in_at IS NOT NULL AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento'))), 0),
    count(b.id) FILTER (WHERE p.dispute_status IN ('aberta', 'respondida', 'com_girajob'))::integer,
    j.payer = 'girajob' AND EXISTS (SELECT 1 FROM public.payments d WHERE d.idempotency_key = 'payout:' || j.id::text AND d.status <> 'paid')
  FROM public.jobs j
  JOIN public.bookings b ON b.job_id = j.id AND b.status IN ('confirmed', 'completed')
  LEFT JOIN public.payments p ON p.booking_id = b.id AND p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded')
  WHERE j.company_id = _company
  GROUP BY j.id
  ORDER BY j.starts_at DESC;
END $function$;

CREATE OR REPLACE FUNCTION public.company_finance(_company uuid, _month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m0 timestamptz; m1 timestamptz; events jsonb; charges jsonb; plans jsonb;
BEGIN
  IF NOT (public.company_can(_company, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  m0 := (date_trunc('month', _month)::timestamp) AT TIME ZONE 'America/Sao_Paulo';
  m1 := ((date_trunc('month', _month) + interval '1 month')::timestamp) AT TIME ZONE 'America/Sao_Paulo';

  WITH people AS (
    SELECT b.job_id, b.id,
      coalesce(b.pay_amount, j.pay_amount) + coalesce((SELECT sum(x.amount) FROM public.booking_bonuses x WHERE x.booking_id = b.id), 0) AS cost,
      EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid') AS paid,
      coalesce((SELECT sum(p.contractor_fee_amount) FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service'), 0) AS fee
    FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
    WHERE j.company_id = _company AND j.starts_at >= m0 AND j.starts_at < m1
      AND b.status <> 'cancelled' AND (b.checked_in_at IS NOT NULL OR j.ends_at > now()) AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
  ), ev AS (
    SELECT j.id, j.title, j.starts_at, j.ends_at, j.payer::text AS payer, j.ends_at < now() AS finished,
      count(p.id) AS people, coalesce(sum(p.cost), 0) AS cost,
      coalesce(sum(p.cost) FILTER (WHERE p.paid), 0) AS paid,
      coalesce(sum(p.fee), 0) AS fee,
      d.id AS deposit_id, d.status AS deposit_status, coalesce(nullif(d.total_charge, 0), d.gross_amount) AS deposit_total
    FROM public.jobs j
    LEFT JOIN people p ON p.job_id = j.id
    LEFT JOIN public.payments d ON d.idempotency_key = 'payout:' || j.id::text AND d.kind = 'payout_deposit'
    WHERE j.company_id = _company AND j.status <> 'draft' AND j.starts_at >= m0 AND j.starts_at < m1
    GROUP BY j.id, d.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'job_id', id, 'title', title, 'starts_at', starts_at, 'payer', payer, 'finished', finished, 'people', people,
      'cost', cost, 'paid', CASE WHEN payer = 'girajob' THEN CASE WHEN deposit_status = 'paid' THEN cost ELSE 0 END ELSE paid END,
      'fee', fee, 'deposit_id', deposit_id, 'deposit_status', deposit_status, 'deposit_total', deposit_total)
      ORDER BY starts_at), '[]'::jsonb)
    INTO events FROM ev;

  -- Everything owed to GiraJob, open first, plus what was paid this month.
  SELECT coalesce(jsonb_agg(c ORDER BY (c->>'status') = 'paid', c->>'date'), '[]'::jsonb) INTO charges FROM (
    SELECT jsonb_build_object('id', d.id, 'kind', 'deposito', 'job_id', j.id, 'title', j.title, 'date', j.starts_at,
        'amount', coalesce(nullif(d.total_charge, 0), d.gross_amount), 'status', d.status, 'paid_at', d.paid_at) AS c
      FROM public.payments d LEFT JOIN public.jobs j ON 'payout:' || j.id::text = d.idempotency_key
     WHERE d.company_id = _company AND d.kind = 'payout_deposit'
       AND (d.status <> 'paid' OR (d.paid_at >= m0 AND d.paid_at < m1) OR (j.starts_at >= m0 AND j.starts_at < m1))
    UNION ALL
    SELECT jsonb_build_object('id', x.id, 'kind', x.kind, 'job_id', x.job_id, 'title', x.description, 'date', x.due_date,
        'amount', coalesce(nullif(x.total_charge, 0), x.gross_amount), 'status', x.status, 'paid_at', x.paid_at)
      FROM public.payments x
     WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') AND x.status IN ('pending', 'paid')
       AND (x.status = 'pending' OR (x.paid_at >= m0 AND x.paid_at < m1))
    UNION ALL
    SELECT jsonb_build_object('id', j.id, 'kind', 'taxa', 'job_id', j.id, 'title', j.title, 'date', j.starts_at,
        'amount', sum(p.contractor_fee_amount), 'status', 'pending', 'paid_at', NULL)
      FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id JOIN public.jobs j ON j.id = b.job_id
     WHERE p.company_id = _company AND p.kind = 'service' AND p.contractor_fee_amount > 0 AND j.payer = 'company'
       AND j.starts_at >= m0 AND j.starts_at < m1
     GROUP BY j.id
  ) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'plan', s.plan, 'status', s.status, 'amount', s.amount,
      'current_period_end', s.current_period_end) ORDER BY s.created_at DESC), '[]'::jsonb)
    INTO plans FROM public.subscriptions s WHERE s.company_id = _company;

  RETURN jsonb_build_object('events', events, 'charges', charges, 'plans', plans);
END $function$;

CREATE OR REPLACE FUNCTION public.company_attention(_company uuid)
 RETURNS TABLE(key text, total bigint, jobs bigint, job_id uuid, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE vagas boolean; gate boolean; money boolean; occ boolean;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  vagas := public.company_can(_company, 'vagas');
  gate := vagas OR public.company_can(_company, 'portaria');
  money := public.company_can(_company, 'financeiro');
  occ := public.company_can(_company, 'ocorrencias');

  IF gate THEN
    -- Confirmed people who have not entered 15 minutes after their start, while the event is on.
    RETURN QUERY SELECT 'atrasados'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.checked_in_at IS NULL AND b.arrived_at IS NULL
        AND b.starts_at + interval '15 minutes' < now() AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF vagas THEN
    RETURN QUERY SELECT 'sem_confirmar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.checked_in_at IS NULL AND b.arrived_at IS NULL
        AND b.starts_at > now() AND b.starts_at < now() + interval '48 hours'
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'candidatos_novos'::text, count(*), count(DISTINCT a.job_id), (array_agg(a.job_id ORDER BY j.starts_at))[1], NULL::numeric
      FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
      WHERE j.company_id = _company AND a.status = 'applied' AND j.status IN ('published', 'filled') AND j.starts_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'vagas_sobrando'::text, count(*), count(*), (array_agg(x.id ORDER BY x.starts_at))[1], sum(x.missing)::numeric
      FROM (SELECT j.id, j.starts_at, j.positions - (SELECT count(*) FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled') AS missing
              FROM public.jobs j
             WHERE j.company_id = _company AND j.status = 'published' AND j.starts_at > now() AND j.starts_at < now() + interval '72 hours') x
      WHERE x.missing > 0
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'recusadas'::text, count(*), count(*), (array_agg(j.id ORDER BY j.reviewed_at DESC))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'recusada' AND j.ends_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'em_analise'::text, count(*), count(*), (array_agg(j.id ORDER BY j.submitted_at))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF money THEN
    RETURN QUERY SELECT 'nao_recebi'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY p.not_received_at))[1], sum(p.gross_amount)
      FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
      WHERE p.company_id = _company AND p.kind = 'service' AND p.dispute_status = 'aberta'
      HAVING count(*) > 0;
    -- People who worked at a finished event the company pays itself and who are not marked as paid yet.
    RETURN QUERY SELECT 'a_pagar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY j.ends_at))[1],
        sum(coalesce(b.pay_amount, j.pay_amount))
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND j.payer = 'company' AND j.ends_at < now()
        AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL AND coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
        AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid')
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'cobranca_girajob'::text, count(*), count(*), NULL::uuid, sum(coalesce(nullif(x.total_charge, 0), x.gross_amount))
      FROM public.payments x
      WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'excedente', 'vaga_avulsa') AND x.status = 'pending' AND x.reported_at IS NULL
        AND (x.kind = 'vaga_avulsa' OR x.due_date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date + 5)
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'deposito_girajob'::text, count(*), count(*), NULL::uuid, sum(coalesce(nullif(p.total_charge, 0), p.gross_amount))
      FROM public.payments p
      WHERE p.company_id = _company AND p.kind = 'payout_deposit' AND p.status = 'pending'
      HAVING count(*) > 0;
  END IF;

  IF occ THEN
    RETURN QUERY SELECT 'ocorrencias'::text, count(*), count(DISTINCT i.job_id), (array_agg(i.job_id ORDER BY i.created_at))[1], NULL::numeric
      FROM public.incidents i
      WHERE i.company_id = _company AND i.against = 'empresa' AND i.kind = 'ocorrencia' AND i.status = 'aguarda_resposta' AND i.replied_at IS NULL
      HAVING count(*) > 0;
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.my_earnings(_month date)
 RETURNS TABLE(booking_id uuid, job_id uuid, job_title text, company_name text, role_label text, starts_at timestamp with time zone, ends_at timestamp with time zone, entry_at timestamp with time zone, exit_at timestamp with time zone, gross numeric, pro_fee numeric, net numeric, payment_id uuid, status text, paid_method text, paid_at timestamp with time zone, payer text, not_received_at timestamp with time zone, bonus numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT b.id, j.id, j.title, c.name, b.role_label, b.starts_at, b.ends_at, b.checked_in_at, b.checked_out_at,
         CASE WHEN pay.id IS NULL AND b.exit_outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento') THEN 0 ELSE coalesce(pay.gross_amount, b.pay_amount, j.pay_amount) END, pay.pro_fee_amount, pay.net_amount,
         pay.id, coalesce(pay.status, 'pending'), pay.paid_method, pay.paid_at, j.payer, pay.not_received_at, bb.amount
  FROM public.bookings b
  JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = j.company_id
  LEFT JOIN public.payments pay ON pay.booking_id = b.id AND pay.kind = 'service'
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  WHERE b.professional_id = auth.uid()
    AND b.status IN ('confirmed', 'completed')
    AND date_trunc('month', b.starts_at AT TIME ZONE 'America/Sao_Paulo') = date_trunc('month', _month::timestamp)
  ORDER BY b.starts_at
$function$;
