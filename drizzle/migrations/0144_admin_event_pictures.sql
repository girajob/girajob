-- Admin events: event picture (or company logo) in the list and on the event page.
DROP FUNCTION IF EXISTS public.admin_jobs_list(text, text, integer);
CREATE OR REPLACE FUNCTION public.admin_jobs_list(_q text DEFAULT NULL, _when text DEFAULT 'proximos', _limit integer DEFAULT 100)
RETURNS TABLE(id uuid, title text, company_name text, city text, state text, starts_at timestamptz, ends_at timestamptz, status text,
              approval text, banner_url text, logo_url text, positions integer, hired integer, entered integer, no_shows integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE k text := nullif(public.category_key(coalesce(_q, '')), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, j.title, c.name, j.city, j.state, j.starts_at, j.ends_at, j.status::text, j.approval, j.banner_url, c.logo_url, j.positions,
    (SELECT count(*)::integer FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled'),
    (SELECT count(*)::integer FROM public.bookings b WHERE b.job_id = j.id AND b.checked_in_at IS NOT NULL),
    (SELECT count(*)::integer FROM public.bookings b WHERE b.job_id = j.id AND b.no_show_at IS NOT NULL)
  FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
  WHERE (k IS NULL OR public.category_key(j.title) LIKE '%' || k || '%' OR public.category_key(c.name) LIKE '%' || k || '%'
         OR public.category_key(coalesce(j.city, '')) LIKE '%' || k || '%')
    AND CASE coalesce(_when, 'proximos')
          WHEN 'agora' THEN j.starts_at - interval '3 hours' <= now() AND j.ends_at > now()
          WHEN 'passados' THEN j.ends_at <= now()
          WHEN 'todos' THEN true
          ELSE j.ends_at > now() END
  ORDER BY CASE WHEN coalesce(_when, 'proximos') = 'passados' THEN -extract(epoch FROM j.starts_at) ELSE extract(epoch FROM j.starts_at) END
  LIMIT greatest(1, least(coalesce(_limit, 100), 300));
END $$;

CREATE OR REPLACE FUNCTION public.admin_job_detail(_job uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; c public.companies; roles jsonb; team jsonb; apps integer; applicants jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vaga não encontrada'; END IF;
  SELECT * INTO c FROM public.companies WHERE id = j.company_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'positions', r.positions, 'pay', r.pay_amount,
      'category', pc.name,
      'hired', (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = r.id AND b.status <> 'cancelled')) ORDER BY r.label), '[]'::jsonb)
    INTO roles FROM public.job_roles r LEFT JOIN public.professional_categories pc ON pc.id = r.category_id WHERE r.job_id = _job;
  SELECT count(*) INTO apps FROM public.applications a WHERE a.job_id = _job AND a.status <> 'withdrawn';
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'name'), '[]'::jsonb) INTO team FROM (
    SELECT jsonb_build_object(
      'booking_id', b.id, 'professional_id', p.id, 'name', coalesce(p.full_name, 'Profissional'), 'avatar_url', p.avatar_url,
      'city', p.city, 'state', p.state, 'role', b.role_label, 'pay', b.pay_amount, 'status', b.status,
      'confirmed', b.confirmed_at IS NOT NULL, 'arrived_at', b.arrived_at, 'checked_in_at', b.checked_in_at, 'checked_out_at', b.checked_out_at,
      'late_min', CASE WHEN coalesce(b.arrived_at, b.checked_in_at) > b.starts_at + interval '15 minutes'
                    THEN round(extract(epoch FROM coalesce(b.arrived_at, b.checked_in_at) - b.starts_at) / 60)::integer END,
      'starts_at', b.starts_at,
      'lates', (SELECT count(*) FROM public.bookings o WHERE o.professional_id = p.id AND o.id <> b.id
                AND coalesce(o.arrived_at, o.checked_in_at) > o.starts_at + interval '15 minutes'),
      'no_show', b.no_show_at IS NOT NULL, 'cancel_reason', b.cancel_reason, 'exit_outcome', b.exit_outcome, 'exit_note', b.exit_note,
      'distance_km', a.distance_km, 'travel_city', a.travel_city, 'here_km', a.here_km,
      'rating', (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = p.id),
      'reviews', (SELECT count(*) FROM public.reviews r WHERE r.reviewee_id = p.id),
      'rating_here', (SELECT r.rating FROM public.reviews r WHERE r.booking_id = b.id AND r.reviewee_id = p.id LIMIT 1),
      'events', (SELECT count(*) FROM public.bookings o WHERE o.professional_id = p.id AND o.checked_in_at IS NOT NULL AND o.ends_at < now()),
      'no_shows', (SELECT count(*) FROM public.bookings o WHERE o.professional_id = p.id AND o.no_show_at IS NOT NULL),
      'late_cancels', (SELECT count(*) FROM public.bookings o WHERE o.professional_id = p.id AND o.late_cancellation AND coalesce(o.cancel_reason, '') <> 'dispensado'),
      'has_function', rc.id IS NULL OR EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = p.id AND m.category_id = rc.id),
      'function_name', rc.name,
      'times_in_function', (SELECT count(*) FROM public.bookings o LEFT JOIN public.job_roles orr ON orr.id = o.job_role_id
                             JOIN public.jobs oj ON oj.id = o.job_id
                             WHERE o.professional_id = p.id AND o.id <> b.id AND o.checked_in_at IS NOT NULL
                               AND coalesce(orr.category_id, oj.category_id) = rc.id),
      'first_time_company', NOT EXISTS (SELECT 1 FROM public.bookings o WHERE o.professional_id = p.id AND o.company_id = j.company_id
                                        AND o.id <> b.id AND o.checked_in_at IS NOT NULL),
      'training_total', (SELECT count(*) FROM public.booking_training(b.id)),
      'training_ack', (SELECT count(*) FROM public.training_progress tp WHERE tp.booking_id = b.id AND tp.acknowledged_at IS NOT NULL)
    ) AS x
    FROM public.bookings b
    JOIN public.profiles p ON p.id = b.professional_id
    LEFT JOIN public.applications a ON a.id = b.application_id
    LEFT JOIN public.job_roles jr ON jr.id = b.job_role_id
    LEFT JOIN public.professional_categories rc ON rc.id = coalesce(jr.category_id, j.category_id)
    WHERE b.job_id = _job
  ) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', coalesce(p.full_name, 'Profissional'), 'avatar_url', p.avatar_url,
      'status', a.status, 'applied_at', a.created_at, 'role', r.label,
      'reserve', EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = a.id AND w.status IN ('aguardando', 'chamado')),
      'hired', EXISTS (SELECT 1 FROM public.bookings b WHERE b.application_id = a.id AND b.status <> 'cancelled'),
      'profile_status', p.status, 'distance_km', a.distance_km, 'travel_city', a.travel_city,
      'rating', (SELECT round(avg(rv.rating)::numeric, 1) FROM public.reviews rv WHERE rv.reviewee_id = p.id),
      'has_function', rc.id IS NULL OR EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = p.id AND m.category_id = rc.id))
      ORDER BY a.created_at), '[]'::jsonb)
    INTO applicants
    FROM public.applications a JOIN public.profiles p ON p.id = a.professional_id
    LEFT JOIN public.job_roles r ON r.id = a.job_role_id
    LEFT JOIN public.professional_categories rc ON rc.id = coalesce(r.category_id, j.category_id)
    WHERE a.job_id = _job;
  RETURN jsonb_build_object(
    'applicants', applicants,
    'job', jsonb_build_object('id', j.id, 'title', j.title, 'description', j.description, 'address', j.address, 'published_at', j.published_at, 'status', j.status, 'approval', j.approval, 'city', j.city, 'state', j.state,
      'venue', j.venue_name, 'banner_url', j.banner_url, 'starts_at', j.starts_at, 'ends_at', j.ends_at, 'positions', j.positions, 'pay', j.pay_amount, 'payer', j.payer,
      'applications', apps),
    'company', jsonb_build_object('id', c.id, 'name', c.name, 'logo_url', c.logo_url, 'city', c.city, 'state', c.state),
    'roles', roles, 'team', team);
END $$;


REVOKE ALL ON FUNCTION public.admin_jobs_list(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_jobs_list(text, text, integer) TO authenticated;
