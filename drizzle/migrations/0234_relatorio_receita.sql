-- Admin "Receita": what GiraJob earned, from whom and from which source, plus companies per plan.
-- Revenue = company charges paid to GiraJob (mensalidade, pessoas além do plano, avulsa, pacotes, pessoas além do saldo)
-- + workers' usage fees GiraJob received (settled, or kept when GiraJob paid the team). Deposits to pay teams are not revenue.
-- Seller commissions are shown as a cost. Read only; admin only.

CREATE OR REPLACE FUNCTION public.revenue_rows_internal(_from timestamptz, _to timestamptz)
RETURNS TABLE(company_id uuid, source text, amount numeric, at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.company_id,
         CASE p.kind WHEN 'plano_mensal' THEN 'mensalidades' WHEN 'subscription' THEN 'mensalidades'
                     WHEN 'excedente' THEN 'excedentes' WHEN 'pessoas_extras' THEN 'excedentes'
                     WHEN 'vaga_avulsa' THEN 'avulsas' WHEN 'pacote_pessoas' THEN 'pacotes' END,
         coalesce(nullif(p.total_charge, 0), p.gross_amount), p.paid_at
    FROM public.payments p
   WHERE p.status = 'paid' AND p.kind IN ('plano_mensal', 'subscription', 'excedente', 'pessoas_extras', 'vaga_avulsa', 'pacote_pessoas')
     AND p.paid_at >= _from AND p.paid_at < _to
  UNION ALL
  SELECT p.company_id, 'taxas_profissionais', p.pro_fee_amount,
         coalesce(p.pro_fee_settled_at, CASE WHEN p.paid_method = 'girajob' THEN p.paid_at END)
    FROM public.payments p
   WHERE p.kind = 'service' AND coalesce(p.pro_fee_amount, 0) > 0 AND p.status = 'paid'
     AND coalesce(p.pro_fee_settled_at, CASE WHEN p.paid_method = 'girajob' THEN p.paid_at END) >= _from
     AND coalesce(p.pro_fee_settled_at, CASE WHEN p.paid_method = 'girajob' THEN p.paid_at END) < _to;
$$;
REVOKE ALL ON FUNCTION public.revenue_rows_internal(timestamptz, timestamptz) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_revenue(_from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  tz text := 'America/Sao_Paulo';
  f timestamptz; t timestamptz; pf timestamptz; len interval; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'Período inválido'; END IF;
  f := (_from::timestamp) AT TIME ZONE tz;
  t := ((_to + 1)::timestamp) AT TIME ZONE tz;
  len := t - f;
  pf := f - len;

  WITH cur AS (SELECT * FROM public.revenue_rows_internal(f, t)),
       prev AS (SELECT * FROM public.revenue_rows_internal(pf, f)),
       terms AS (
         SELECT c.id AS company_id, c.name, c.seller_id, b.started_at, bt.*
           FROM public.companies c
           LEFT JOIN public.company_billing b ON b.company_id = c.id
           LEFT JOIN LATERAL public.billing_terms(c.id) bt ON true
       ),
       plan_of AS (
         SELECT tm.company_id, tm.name, tm.seller_id, tm.started_at,
                CASE WHEN tm.kind = 'mensal' THEN coalesce(tm.plan_name, 'Plano')
                     WHEN tm.kind = 'cortesia' THEN 'Cortesia'
                     WHEN tm.kind = 'avulsa' THEN 'Avulso'
                     WHEN EXISTS (SELECT 1 FROM public.company_credit_lots l WHERE l.company_id = tm.company_id) THEN 'Pacotes de pessoas'
                     ELSE 'Sem plano' END AS plan_name,
                coalesce(tm.kind, 'nenhum') AS kind,
                CASE WHEN tm.kind = 'mensal' THEN coalesce(tm.price, 0) ELSE 0 END AS mrr
           FROM terms tm
       ),
       open_c AS (
         SELECT p.company_id, sum(coalesce(nullif(p.total_charge, 0), p.gross_amount)) AS open_amount,
                sum(coalesce(nullif(p.total_charge, 0), p.gross_amount)) FILTER (WHERE p.due_date < today) AS overdue_amount
           FROM public.payments p
          WHERE p.status = 'pending' AND p.kind IN ('plano_mensal', 'subscription', 'excedente', 'pessoas_extras', 'vaga_avulsa', 'pacote_pessoas')
          GROUP BY p.company_id
       ),
       usage AS (
         SELECT j.company_id, count(DISTINCT j.id) AS events,
                count(DISTINCT b.id) FILTER (WHERE b.checked_in_at IS NOT NULL) AS people
           FROM public.jobs j LEFT JOIN public.bookings b ON b.job_id = j.id
          WHERE j.status <> 'draft' AND j.cancelled_at IS NULL AND j.starts_at >= f AND j.starts_at < t
          GROUP BY j.company_id
       ),
       last_use AS (
         SELECT j.company_id, max(j.starts_at) AS last_event FROM public.jobs j
          WHERE j.status <> 'draft' AND j.cancelled_at IS NULL AND j.starts_at < now() GROUP BY j.company_id
       ),
       extra_months AS (
         SELECT p.company_id, count(DISTINCT date_trunc('month', p.created_at AT TIME ZONE tz)) AS months
           FROM public.payments p
          WHERE p.kind IN ('excedente', 'pessoas_extras') AND p.status <> 'cancelled' AND p.created_at >= now() - interval '90 days'
          GROUP BY p.company_id
       ),
       per_company AS (
         SELECT po.company_id, po.name, po.plan_name, po.kind, po.mrr, po.started_at,
                (SELECT full_name FROM public.profiles s WHERE s.id = po.seller_id) AS seller,
                coalesce((SELECT sum(c.amount) FROM cur c WHERE c.company_id = po.company_id AND c.source <> 'taxas_profissionais'), 0) AS paid_company,
                coalesce((SELECT sum(c.amount) FROM cur c WHERE c.company_id = po.company_id AND c.source = 'taxas_profissionais'), 0) AS pro_fees,
                coalesce((SELECT sum(c.amount) FROM prev c WHERE c.company_id = po.company_id), 0) AS prev_total,
                coalesce(o.open_amount, 0) AS open_amount, coalesce(o.overdue_amount, 0) AS overdue_amount,
                coalesce(u.events, 0) AS events, coalesce(u.people, 0) AS people, lu.last_event,
                coalesce(em.months, 0) >= 2 AS upgrade_hint,
                (po.mrr > 0 AND po.started_at < now() - interval '60 days' AND (lu.last_event IS NULL OR lu.last_event < now() - interval '60 days')) AS churn_risk
           FROM plan_of po
           LEFT JOIN open_c o ON o.company_id = po.company_id
           LEFT JOIN usage u ON u.company_id = po.company_id
           LEFT JOIN last_use lu ON lu.company_id = po.company_id
           LEFT JOIN extra_months em ON em.company_id = po.company_id
       )
  SELECT jsonb_build_object(
    'from', _from, 'to', _to,
    'by_source', coalesce((SELECT jsonb_object_agg(source, total) FROM (SELECT source, sum(amount) AS total FROM cur GROUP BY source) x), '{}'::jsonb),
    'prev_by_source', coalesce((SELECT jsonb_object_agg(source, total) FROM (SELECT source, sum(amount) AS total FROM prev GROUP BY source) x), '{}'::jsonb),
    'seller_commissions', coalesce((SELECT sum(sc.amount) FROM public.seller_commissions sc WHERE sc.earned_at >= f AND sc.earned_at < t), 0),
    'mrr', coalesce((SELECT sum(mrr) FROM per_company), 0),
    'open', coalesce((SELECT sum(open_amount) FROM per_company), 0),
    'overdue', coalesce((SELECT sum(overdue_amount) FROM per_company), 0),
    'months', (SELECT jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
                 'companies', coalesce((SELECT sum(x.amount) FROM public.revenue_rows_internal(m AT TIME ZONE tz, (m + interval '1 month') AT TIME ZONE tz) x WHERE x.source <> 'taxas_profissionais'), 0),
                 'pro_fees', coalesce((SELECT sum(x.amount) FROM public.revenue_rows_internal(m AT TIME ZONE tz, (m + interval '1 month') AT TIME ZONE tz) x WHERE x.source = 'taxas_profissionais'), 0)) ORDER BY m)
               FROM generate_series(date_trunc('month', (_to::timestamp)) - interval '5 months', date_trunc('month', (_to::timestamp)), interval '1 month') m),
    'plans', coalesce((SELECT jsonb_agg(jsonb_build_object('plan', plan_name, 'kind', kind, 'companies', n, 'mrr', mrr, 'paid', paid) ORDER BY mrr DESC, n DESC)
               FROM (SELECT plan_name, kind, count(*) AS n, sum(mrr) AS mrr, sum(paid_company + pro_fees) AS paid FROM per_company GROUP BY plan_name, kind) g), '[]'::jsonb),
    'companies', coalesce((SELECT jsonb_agg(to_jsonb(pc) ORDER BY (pc.paid_company + pc.pro_fees) DESC, pc.mrr DESC, pc.name) FROM per_company pc), '[]'::jsonb)
  ) INTO r;
  RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_revenue(date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue(date, date) TO authenticated;
