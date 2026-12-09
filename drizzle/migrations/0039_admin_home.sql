-- Admin home ("Painel"): everything the first admin screen shows, in one read.
CREATE FUNCTION public.admin_home(_from timestamptz, _to timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_prev timestamptz := _from - (_to - _from);
  v_week0 timestamptz := date_trunc('week', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' - interval '7 weeks';
  v jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;

  WITH cur AS (SELECT m.*, j.company_id FROM public.market_jobs(_from, _to) m JOIN public.jobs j ON j.id = m.job_id),
       prev AS (SELECT m.*, j.company_id FROM public.market_jobs(v_prev, _from) m JOIN public.jobs j ON j.id = m.job_id),
       fees AS (
         SELECT coalesce(sum(CASE WHEN p.paid_at >= _from AND p.paid_at < _to THEN coalesce(p.fee_amount, p.pro_fee_amount + p.contractor_fee_amount, 0) END), 0) AS cur,
                coalesce(sum(CASE WHEN p.paid_at >= v_prev AND p.paid_at < _from THEN coalesce(p.fee_amount, p.pro_fee_amount + p.contractor_fee_amount, 0) END), 0) AS prev
         FROM public.payments p WHERE p.kind = 'service' AND p.paid_at >= v_prev AND p.paid_at < _to
       )
  SELECT jsonb_build_object(
    'kpis', jsonb_build_object(
      'events', (SELECT count(*) FROM cur), 'events_prev', (SELECT count(*) FROM prev),
      'positions', (SELECT coalesce(sum(positions), 0) FROM cur),
      'hired', (SELECT coalesce(sum(hired), 0) FROM cur), 'hired_prev', (SELECT coalesce(sum(hired), 0) FROM prev),
      'filled_pct', (SELECT CASE WHEN sum(positions) > 0 THEN round(100.0 * sum(least(hired, positions)) / sum(positions)) END FROM cur),
      'clients', (SELECT count(DISTINCT company_id) FROM cur), 'clients_prev', (SELECT count(DISTINCT company_id) FROM prev),
      'new_clients', (SELECT count(DISTINCT c.company_id) FROM cur c WHERE NOT EXISTS (
          SELECT 1 FROM public.jobs o WHERE o.company_id = c.company_id AND o.status <> 'draft' AND NOT coalesce(o.is_demo, false)
            AND coalesce(o.published_at, o.created_at) < _from)),
      'companies', (SELECT count(*) FROM public.companies),
      'fees', (SELECT cur FROM fees), 'fees_prev', (SELECT prev FROM fees),
      'fees_open', (SELECT coalesce(sum(p.pro_fee_amount), 0) FROM public.payments p WHERE p.kind = 'service' AND p.pro_fee_amount > 0
          AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro') AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL)
    ),
    'weeks', (
      SELECT jsonb_agg(jsonb_build_object('week', w.d::date, 'events', (
        SELECT count(*) FROM public.jobs j WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
          AND coalesce(j.published_at, j.created_at) >= w.d AND coalesce(j.published_at, j.created_at) < w.d + interval '7 days')) ORDER BY w.d)
      FROM generate_series(v_week0, v_week0 + interval '7 weeks', interval '1 week') w(d)
    ),
    'todo', jsonb_build_object(
      'professionals', (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'professional' WHERE p.status = 'pending_verification'),
      'incidents', (SELECT count(*) FROM public.incidents i WHERE i.kind = 'ocorrencia' AND (i.status = 'aberta' OR (i.status = 'aguarda_resposta' AND i.reply_deadline < now()))),
      'fee_people', (SELECT count(DISTINCT b.professional_id) FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
          WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro')
            AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL),
      'live', (SELECT count(*) FROM public.jobs j WHERE j.status IN ('published','filled','closed') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now())
    ),
    'recent', (
      SELECT coalesce(jsonb_agg(x ORDER BY x.published DESC), '[]'::jsonb) FROM (
        SELECT j.id, j.title, j.banner_url, j.city, j.venue_name AS venue, j.starts_at, coalesce(j.published_at, j.created_at) AS published,
          j.positions, c.name AS company, c.logo_url,
          (SELECT count(*) FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled') AS hired
        FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
        WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
        ORDER BY coalesce(j.published_at, j.created_at) DESC LIMIT 8
      ) x
    ),
    'clients', (
      SELECT coalesce(jsonb_agg(x ORDER BY x.events DESC, x.hired DESC), '[]'::jsonb) FROM (
        SELECT c.id, c.name, c.logo_url, c.city,
          count(*) AS events, sum(cur.hired) AS hired,
          CASE WHEN sum(cur.positions) > 0 THEN round(100.0 * sum(least(cur.hired, cur.positions)) / sum(cur.positions)) END AS filled_pct,
          (SELECT max(coalesce(o.published_at, o.created_at)) FROM public.jobs o WHERE o.company_id = c.id AND o.status <> 'draft') AS last_event,
          (SELECT s.plan FROM public.subscriptions s WHERE s.company_id = c.id AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1) AS plan,
          (SELECT jsonb_agg((SELECT count(*) FROM public.jobs o WHERE o.company_id = c.id AND o.status <> 'draft' AND NOT coalesce(o.is_demo, false)
              AND coalesce(o.published_at, o.created_at) >= w.d AND coalesce(o.published_at, o.created_at) < w.d + interval '7 days') ORDER BY w.d)
           FROM generate_series(v_week0, v_week0 + interval '7 weeks', interval '1 week') w(d)) AS spark
        FROM cur JOIN public.companies c ON c.id = cur.company_id
        GROUP BY c.id ORDER BY count(*) DESC, sum(cur.hired) DESC LIMIT 8
      ) x
    ),
    'clients_share', (SELECT CASE WHEN count(*) > 0 THEN round(100.0 * sum(n) FILTER (WHERE rk <= 6) / sum(n)) END
                      FROM (SELECT count(*) AS n, row_number() OVER (ORDER BY count(*) DESC) AS rk FROM cur GROUP BY company_id) t),
    'idle', (
      SELECT jsonb_build_object('count', count(*), 'list', coalesce(jsonb_agg(x ORDER BY x.events DESC) FILTER (WHERE x.rk <= 5), '[]'::jsonb)) FROM (
        SELECT c.id, c.name, c.logo_url, count(*) AS events, max(coalesce(j.published_at, j.created_at)) AS last_event,
          row_number() OVER (ORDER BY count(*) DESC) AS rk
        FROM public.companies c JOIN public.jobs j ON j.company_id = c.id AND j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
        WHERE NOT c.blocked
        GROUP BY c.id
        HAVING count(*) >= 2 AND max(coalesce(j.published_at, j.created_at)) < now() - interval '30 days'
      ) x
    )
  ) INTO v;
  RETURN v;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_home(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_home(timestamptz, timestamptz) TO authenticated;

-- Small counts beside the admin menu items (read on every admin page, so kept cheap).
CREATE FUNCTION public.admin_nav_counts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'live', (SELECT count(*) FROM public.jobs j WHERE j.status IN ('published','filled','closed') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()),
    'incidents', (SELECT count(*) FROM public.incidents i WHERE i.kind = 'ocorrencia' AND (i.status = 'aberta' OR (i.status = 'aguarda_resposta' AND i.reply_deadline < now()))),
    'professionals', (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'professional' WHERE p.status = 'pending_verification'),
    'fee_people', (SELECT count(DISTINCT b.professional_id) FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
        WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro')
          AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL));
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_nav_counts() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_nav_counts() TO authenticated;
