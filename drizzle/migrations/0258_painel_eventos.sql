-- Painel do admin: eventos separados por momento (próximos, agora, realizados, cancelados), com contadores.
CREATE OR REPLACE FUNCTION public.admin_events_board()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE today_start timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN (
    WITH base AS (
      SELECT j.id, j.title, j.city, j.venue_name AS venue, j.starts_at, j.ends_at, j.status::text AS status, j.cancelled_at,
             coalesce(j.positions, 0) AS positions, c.name AS company, c.logo_url,
             CASE WHEN j.cancelled_at IS NOT NULL OR j.status = 'closed' AND j.ends_at > now() AND j.starts_at > now() THEN 'cancelado'
                  WHEN j.ends_at < now() THEN 'realizado'
                  WHEN j.starts_at <= now() THEN 'agora'
                  ELSE 'proximo' END AS phase,
             s.hired, s.confirmed, s.worked, s.no_show, s.pay_open
      FROM public.jobs j
      JOIN public.companies c ON c.id = j.company_id
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE b.status IN ('confirmed', 'completed'))::int AS hired,
               count(*) FILTER (WHERE b.status IN ('confirmed', 'completed') AND b.confirmed_at IS NOT NULL)::int AS confirmed,
               count(*) FILTER (WHERE b.checked_in_at IS NOT NULL)::int AS worked,
               count(*) FILTER (WHERE b.status = 'no_show')::int AS no_show,
               (SELECT count(*) FROM public.payments p JOIN public.bookings b2 ON b2.id = p.booking_id
                 WHERE b2.job_id = j.id AND p.kind = 'service' AND p.paid_at IS NULL AND coalesce(p.gross_amount, 0) > 0)::int AS pay_open
        FROM public.bookings b WHERE b.job_id = j.id) s
      WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
        AND j.ends_at > now() - interval '60 days' AND j.starts_at < now() + interval '120 days'
    ), item AS (
      SELECT phase, starts_at, ends_at, jsonb_build_object('id', id, 'title', title, 'city', city, 'venue', venue, 'starts_at', starts_at, 'ends_at', ends_at,
               'status', status, 'company', company, 'logo_url', logo_url, 'positions', positions, 'hired', hired, 'confirmed', confirmed,
               'worked', worked, 'no_show', no_show, 'pay_open', pay_open) AS j
      FROM base
    )
    SELECT jsonb_build_object(
      'counts', jsonb_build_object(
        'today', (SELECT count(*) FROM base WHERE phase <> 'cancelado' AND starts_at < today_start + interval '1 day' AND ends_at >= today_start),
        'live', (SELECT count(*) FROM base WHERE phase = 'agora'),
        'next7', (SELECT count(*) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '7 days'),
        'next7_positions', (SELECT coalesce(sum(positions), 0) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '7 days'),
        'next7_hired', (SELECT coalesce(sum(least(hired, positions)), 0) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '7 days'),
        'next30', (SELECT count(*) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '30 days'),
        'next30_companies', (SELECT count(DISTINCT company) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '30 days'),
        'upcoming', (SELECT count(*) FROM base WHERE phase = 'proximo'),
        'done30', (SELECT count(*) FROM base WHERE phase = 'realizado' AND ends_at > now() - interval '30 days'),
        'done30_worked', (SELECT coalesce(sum(worked), 0) FROM base WHERE phase = 'realizado' AND ends_at > now() - interval '30 days'),
        'done', (SELECT count(*) FROM base WHERE phase = 'realizado'),
        'cancelled', (SELECT count(*) FROM base WHERE phase = 'cancelado'),
        'at_risk', (SELECT count(*) FROM base WHERE phase = 'proximo' AND starts_at < now() + interval '48 hours' AND hired < positions)),
      'upcoming', coalesce((SELECT jsonb_agg(j ORDER BY starts_at) FROM (SELECT * FROM item WHERE phase = 'proximo' ORDER BY starts_at LIMIT 60) x), '[]'),
      'live', coalesce((SELECT jsonb_agg(j ORDER BY starts_at) FROM item WHERE phase = 'agora'), '[]'),
      'done', coalesce((SELECT jsonb_agg(j ORDER BY ends_at DESC) FROM (SELECT * FROM item WHERE phase = 'realizado' ORDER BY ends_at DESC LIMIT 40) x), '[]'),
      'cancelled', coalesce((SELECT jsonb_agg(j ORDER BY starts_at DESC) FROM (SELECT * FROM item WHERE phase = 'cancelado' ORDER BY starts_at DESC LIMIT 20) x), '[]'))
  );
END $$;
REVOKE ALL ON FUNCTION public.admin_events_board() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_events_board() TO authenticated;
