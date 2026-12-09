-- Texto 9: market reading for the admin and the suggested daily pay for companies.
-- No tables: aggregate-only SECURITY DEFINER reads over jobs, job_roles, applications, bookings and profiles.

CREATE INDEX IF NOT EXISTS jobs_published_market_idx ON public.jobs (coalesce(published_at, created_at)) WHERE status <> 'draft';

-- One row per real (non-draft, non-demo) job with what the market screens need. Internal.
CREATE FUNCTION public.market_jobs(_from timestamptz, _to timestamptz)
RETURNS TABLE(job_id uuid, city text, state text, published timestamptz, positions integer, hired integer, applicants integer, filled boolean, hours_to_fill numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT j.id, initcap(lower(btrim(j.city))), upper(btrim(j.state)), coalesce(j.published_at, j.created_at), j.positions,
    coalesce(h.hired, 0)::integer, coalesce(a.n, 0)::integer,
    coalesce(h.hired, 0) >= greatest(j.positions, 1),
    CASE WHEN coalesce(h.hired, 0) >= greatest(j.positions, 1)
         THEN greatest(extract(epoch FROM h.last_hire - coalesce(j.published_at, j.created_at)) / 3600, 0) END
  FROM public.jobs j
  LEFT JOIN LATERAL (SELECT count(*) AS hired, max(b.created_at) AS last_hire FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled') h ON true
  LEFT JOIN LATERAL (SELECT count(*) AS n FROM public.applications ap WHERE ap.job_id = j.id) a ON true
  WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
    AND coalesce(j.published_at, j.created_at) >= _from AND coalesce(j.published_at, j.created_at) < _to
$$;
REVOKE EXECUTE ON FUNCTION public.market_jobs(timestamptz, timestamptz) FROM public, anon, authenticated;

CREATE FUNCTION public.admin_market_kpis(_from timestamptz, _to timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_prev_from timestamptz := _from - (_to - _from);
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN (
    SELECT jsonb_object_agg(k, v) FROM (
      SELECT CASE WHEN p THEN 'previous' ELSE 'current' END AS k, jsonb_build_object(
        'jobs', count(*),
        'hired', coalesce(sum(hired), 0),
        'filled_pct', CASE WHEN count(*) > 0 THEN round(100.0 * count(*) FILTER (WHERE filled) / count(*), 1) END,
        'hours_to_fill', round(avg(hours_to_fill), 1),
        'applicants_per_job', CASE WHEN count(*) > 0 THEN round(sum(applicants)::numeric / count(*), 1) END) AS v
      FROM (
        SELECT false AS p, * FROM public.market_jobs(_from, _to)
        UNION ALL SELECT true, * FROM public.market_jobs(v_prev_from, _from)
      ) x GROUP BY p
      UNION ALL SELECT 'current', jsonb_build_object('jobs', 0, 'hired', 0) WHERE NOT EXISTS (SELECT 1 FROM public.market_jobs(_from, _to))
      UNION ALL SELECT 'previous', jsonb_build_object('jobs', 0, 'hired', 0) WHERE NOT EXISTS (SELECT 1 FROM public.market_jobs(v_prev_from, _from))
    ) t
  );
END $$;

CREATE FUNCTION public.admin_market_by_state(_from timestamptz, _to timestamptz) RETURNS TABLE(state text, jobs integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.state, count(*)::integer FROM public.market_jobs(_from, _to) m WHERE m.state ~ '^[A-Z]{2}$' GROUP BY m.state ORDER BY 2 DESC;
END $$;

CREATE FUNCTION public.admin_market_top_cities(_from timestamptz, _to timestamptz, _limit integer DEFAULT 6) RETURNS TABLE(city text, state text, jobs integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.city, m.state, count(*)::integer FROM public.market_jobs(_from, _to) m
    GROUP BY m.city, m.state ORDER BY 3 DESC, 1 LIMIT least(greatest(_limit, 1), 50);
END $$;

CREATE FUNCTION public.admin_market_monthly(_months integer DEFAULT 8) RETURNS TABLE(month date, published integer, filled integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_start date := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - make_interval(months => least(greatest(_months, 1), 36) - 1))::date;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT g.m::date, count(m.job_id)::integer, count(m.job_id) FILTER (WHERE m.filled)::integer
  FROM generate_series(v_start, (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo'))::date, interval '1 month') g(m)
  LEFT JOIN public.market_jobs((v_start::timestamp AT TIME ZONE 'America/Sao_Paulo'), now() + interval '1 day') m
    ON date_trunc('month', m.published AT TIME ZONE 'America/Sao_Paulo') = g.m
  GROUP BY g.m ORDER BY g.m;
END $$;

CREATE FUNCTION public.admin_market_by_city(_from timestamptz, _to timestamptz)
RETURNS TABLE(city text, state text, jobs integer, applicants_per_job numeric, filled_pct numeric, hours_to_fill numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT m.city, m.state, count(*)::integer, round(sum(m.applicants)::numeric / count(*), 1),
    round(100.0 * count(*) FILTER (WHERE m.filled) / count(*), 1), round(avg(m.hours_to_fill), 1)
  FROM public.market_jobs(_from, _to) m GROUP BY m.city, m.state ORDER BY 3 DESC, 1 LIMIT 200;
END $$;

-- By function (job_roles.category_id); legacy jobs without roles are left out.
CREATE FUNCTION public.admin_market_by_role(_from timestamptz, _to timestamptz)
RETURNS TABLE(category_id uuid, name text, jobs integer, positions integer, applicants_per_job numeric, filled_pct numeric, no_show_pct numeric, mid_pay numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH r AS (
    SELECT jr.id, jr.category_id, jr.positions, jr.pay_amount,
      (SELECT count(*) FROM public.applications ap WHERE ap.job_role_id = jr.id) AS apps,
      (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = jr.id AND b.status <> 'cancelled') AS hired,
      (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = jr.id AND b.status <> 'cancelled' AND b.ends_at < now()) AS past,
      (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = jr.id AND b.ends_at < now()
         AND (b.status = 'no_show' OR (b.status IN ('confirmed','completed') AND b.checked_in_at IS NULL))) AS missed
    FROM public.job_roles jr JOIN public.market_jobs(_from, _to) m ON m.job_id = jr.job_id
    WHERE jr.category_id IS NOT NULL
  )
  SELECT r.category_id, coalesce(c.name, 'Sem nome'), count(*)::integer, sum(r.positions)::integer,
    round(sum(r.apps)::numeric / count(*), 1),
    round(100.0 * count(*) FILTER (WHERE r.hired >= r.positions) / count(*), 1),
    CASE WHEN sum(r.past) > 0 THEN round(100.0 * sum(r.missed) / sum(r.past), 1) END,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY r.pay_amount)::numeric, 2)
  FROM r LEFT JOIN public.professional_categories c ON c.id = r.category_id
  GROUP BY r.category_id, c.name ORDER BY 3 DESC LIMIT 200;
END $$;

-- Up to 3 suggestions. Numbers only; the screen writes the sentence.
CREATE FUNCTION public.admin_market_campaigns(_from timestamptz, _to timestamptz)
RETURNS TABLE(kind text, city text, state text, jobs integer, applicants_per_job numeric, professionals integer, growth_pct numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_prev_from timestamptz := _from - (_to - _from);
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH cur AS (
    SELECT m.city, m.state, count(*) AS n, sum(m.applicants)::numeric / count(*) AS apj FROM public.market_jobs(_from, _to) m GROUP BY 1, 2
  ), prev AS (
    SELECT m.city, m.state, count(*) AS n FROM public.market_jobs(v_prev_from, _from) m GROUP BY 1, 2
  ), pros AS (
    SELECT initcap(lower(btrim(p.city))) AS city, upper(btrim(p.state)) AS state, count(*) AS n
    FROM public.profiles p JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'professional'
    WHERE p.status = 'approved' AND p.city IS NOT NULL GROUP BY 1, 2
  )
  (SELECT 'falta_gente'::text, cur.city, cur.state, cur.n::integer, round(cur.apj, 1), coalesce(pros.n, 0)::integer, NULL::numeric
     FROM cur LEFT JOIN pros USING (city, state) WHERE cur.n >= 5 AND cur.apj < 2 ORDER BY cur.n DESC LIMIT 1)
  UNION ALL
  (SELECT 'falta_vaga', pros.city, pros.state, coalesce(cur.n, 0)::integer, round(cur.apj, 1), pros.n::integer, NULL
     FROM pros LEFT JOIN cur USING (city, state) WHERE pros.n >= 10 AND pros.n >= 5 * greatest(coalesce(cur.n, 0), 1)
     ORDER BY pros.n::numeric / greatest(coalesce(cur.n, 0), 1) DESC LIMIT 1)
  UNION ALL
  (SELECT 'crescendo', cur.city, cur.state, cur.n::integer, round(cur.apj, 1), NULL::integer, round(100.0 * (cur.n - prev.n) / prev.n, 0)
     FROM cur JOIN prev USING (city, state) WHERE cur.n >= 5 AND prev.n >= 2 AND cur.n > prev.n
     ORDER BY (cur.n - prev.n)::numeric / prev.n DESC LIMIT 1);
END $$;

-- For companies: what each function pays in the region (filled roles, last 90 days). City first, then state.
-- Returns nothing for a function with fewer than 5 jobs, so no single company's pay can be read.
CREATE FUNCTION public.market_pay(_city text, _state text)
RETURNS TABLE(category_id uuid, scope text, low numeric, mid numeric, high numeric, sample integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  WITH base AS (
    SELECT jr.category_id, jr.pay_amount, jr.job_id,
      lower(btrim(j.city)) = lower(btrim(_city)) AS same_city
    FROM public.job_roles jr
    JOIN public.jobs j ON j.id = jr.job_id
    WHERE auth.uid() IS NOT NULL AND jr.category_id IS NOT NULL AND jr.pay_amount > 0
      AND j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
      AND upper(btrim(j.state)) = upper(btrim(_state))
      AND coalesce(j.published_at, j.created_at) >= now() - interval '90 days'
      AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_role_id = jr.id AND b.status <> 'cancelled')
  ), agg AS (
    SELECT b.category_id, 'cidade'::text AS scope, 1 AS pref, b.pay_amount, b.job_id FROM base b WHERE b.same_city
    UNION ALL SELECT b.category_id, 'estado', 2, b.pay_amount, b.job_id FROM base b
  ), stats AS (
    SELECT a.category_id, a.scope, a.pref,
      round(percentile_cont(0.25) WITHIN GROUP (ORDER BY a.pay_amount)::numeric, 2) AS low,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY a.pay_amount)::numeric, 2) AS mid,
      round(percentile_cont(0.75) WITHIN GROUP (ORDER BY a.pay_amount)::numeric, 2) AS high,
      count(DISTINCT a.job_id)::integer AS sample
    FROM agg a GROUP BY a.category_id, a.scope, a.pref
  )
  SELECT DISTINCT ON (s.category_id) s.category_id, s.scope, s.low, s.mid, s.high, s.sample
  FROM stats s WHERE s.sample >= 5
  ORDER BY s.category_id, s.pref
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'admin_market_kpis(timestamptz, timestamptz)', 'admin_market_by_state(timestamptz, timestamptz)',
    'admin_market_top_cities(timestamptz, timestamptz, integer)', 'admin_market_monthly(integer)',
    'admin_market_by_city(timestamptz, timestamptz)', 'admin_market_by_role(timestamptz, timestamptz)',
    'admin_market_campaigns(timestamptz, timestamptz)', 'market_pay(text, text)']
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
