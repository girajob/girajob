-- Company Financeiro screen: one month of events (team cost, what is paid and open, per event) and what the company owes
-- GiraJob (deposits for GiraJob-paid events, GiraJob fee on direct payments, plan). Owner or member with 'financeiro'.
CREATE OR REPLACE FUNCTION public.company_finance(_company uuid, _month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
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
      AND b.status <> 'cancelled' AND (b.checked_in_at IS NOT NULL OR j.ends_at > now())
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
REVOKE EXECUTE ON FUNCTION public.company_finance(uuid, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_finance(uuid, date) TO authenticated;
