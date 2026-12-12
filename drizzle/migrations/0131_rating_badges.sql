-- Ratings of workers: by default companies see only a badge ("Bem avaliado" from 4, "Avaliações mistas" below 4,
-- "Novo" under 3 reviews); the exact average and count only for companies the admin allows (company_rating_access).
-- Admin always sees everything. Workers never see the ratings they got: the reviewee clause leaves the reviews policy.
CREATE TABLE IF NOT EXISTS public.company_rating_access (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_rating_access ENABLE ROW LEVEL SECURITY;  -- no policies: functions only

CREATE OR REPLACE FUNCTION public.company_sees_ratings(_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.has_role(auth.uid(), 'admin') OR EXISTS (SELECT 1 FROM public.company_rating_access a WHERE a.company_id = _company);
$$;

-- Exact average for whoever may see it (null otherwise).
CREATE OR REPLACE FUNCTION public.pro_rating_for(_pro uuid, _company uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.company_sees_ratings(_company)
    THEN (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = _pro) END;
$$;
REVOKE ALL ON FUNCTION public.company_sees_ratings(uuid), public.pro_rating_for(uuid, uuid) FROM PUBLIC, anon;

-- Badge for a list of workers, for anyone acting for a company; exact numbers only when allowed.
CREATE OR REPLACE FUNCTION public.rating_badges(_company uuid, _pros uuid[])
RETURNS TABLE(professional_id uuid, badge text, rating numeric, reviews integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE exact boolean;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(array_length(_pros, 1), 0) > 300 THEN RAISE EXCEPTION 'Máximo de 300 por vez'; END IF;
  exact := public.company_sees_ratings(_company);
  RETURN QUERY
  SELECT x.pid,
    CASE WHEN s.n < 3 THEN 'novo' WHEN s.avg_r >= 4 THEN 'bem_avaliado' ELSE 'misto' END,
    CASE WHEN exact THEN round(s.avg_r, 1) END,
    CASE WHEN exact THEN s.n END
  FROM unnest(coalesce(_pros, '{}'::uuid[])) AS x(pid)
  CROSS JOIN LATERAL (SELECT count(*)::integer AS n, avg(r.rating)::numeric AS avg_r FROM public.reviews r WHERE r.reviewee_id = x.pid) s;
END $$;
REVOKE ALL ON FUNCTION public.rating_badges(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rating_badges(uuid, uuid[]) TO authenticated;

-- Admin: which companies see exact ratings.
CREATE OR REPLACE FUNCTION public.admin_set_company_ratings(_company uuid, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _on THEN
    INSERT INTO public.company_rating_access(company_id, granted_by) VALUES (_company, auth.uid()) ON CONFLICT (company_id) DO NOTHING;
  ELSE
    DELETE FROM public.company_rating_access WHERE company_id = _company;
  END IF;
  PERFORM public.write_audit('admin_set_company_ratings', 'company', _company, jsonb_build_object('on', _on));
END $$;
CREATE OR REPLACE FUNCTION public.admin_company_ratings_access()
RETURNS TABLE(company_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT a.company_id FROM public.company_rating_access a;
END $$;
-- The company knows whether it sees the exact numbers (to explain the badge).
CREATE OR REPLACE FUNCTION public.my_company_sees_ratings(_company uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin')) THEN RETURN false; END IF;
  RETURN public.company_sees_ratings(_company);
END $$;
REVOKE ALL ON FUNCTION public.admin_set_company_ratings(uuid, boolean), public.admin_company_ratings_access(), public.my_company_sees_ratings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_company_ratings(uuid, boolean), public.admin_company_ratings_access(), public.my_company_sees_ratings(uuid) TO authenticated;

-- Workers do not read reviews about themselves anymore (reviewer, admin and the company of the booking still do).
DROP POLICY IF EXISTS "reviews readable" ON public.reviews;
CREATE POLICY "reviews readable" ON public.reviews FOR SELECT USING (
  reviewer_id = (SELECT auth.uid())
  OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::app_role))
  OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = reviews.booking_id AND public.company_member_any(b.company_id))
);

-- Lists that showed the exact average now show it only when allowed (the badge comes from rating_badges).
CREATE OR REPLACE FUNCTION public.job_applicants__all(_job uuid)
 RETURNS TABLE(application_id uuid, professional_id uuid, full_name text, avatar_url text, city text, state text, distance_km numeric, categories text[], avg_rating numeric, status application_status, message text, created_at timestamp with time zone, has_conflict boolean, conflict_note text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs;
begin
  select * into j from public.jobs where id=_job;
  if not found or not (public.company_can(j.company_id, 'vagas') or public.has_role(auth.uid(),'admin')) then raise exception 'Sem permissão'; end if;
  return query
  select a.id, p.id, p.full_name, p.avatar_url, p.city, p.state,
    case when p.approx_lat is null or j.approx_lat is null then null else
      round((6371 * acos(least(1, cos(radians(p.approx_lat))*cos(radians(j.approx_lat))*cos(radians(j.approx_lng)-radians(p.approx_lng)) + sin(radians(p.approx_lat))*sin(radians(j.approx_lat)))))::numeric, 0) end,
    coalesce((select array_agg(c.name order by c.name) from public.professional_categories_map m join public.professional_categories c on c.id=m.category_id where m.professional_id=p.id), '{}'::text[]),
    public.pro_rating_for(p.id, j.company_id),
    a.status, a.message, a.created_at,
    -- same rule as hiring: another active job less than 1 hour away (the exit time counts for who already left)
    (a.status <> 'hired' AND x.c IS NOT NULL),
    -- what the other job is: the title only when it is this company's own job, otherwise just the hours
    CASE WHEN a.status <> 'hired' AND x.c IS NOT NULL THEN
      CASE WHEN (SELECT o.company_id FROM public.jobs o WHERE o.id = (x.c->>'job_id')::uuid) = j.company_id THEN coalesce(x.c->>'job_title', 'Outra vaga') || ' · ' ELSE 'Outro trabalho · ' END
      || to_char((x.c->>'starts_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' às '
      || to_char((x.c->>'ends_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI')
      || CASE WHEN x.c->>'status' = 'hired' THEN ' (contratado)' ELSE ' (candidatura)' END
    END
  from public.applications a join public.profiles p on p.id=a.professional_id
  cross join lateral (select public.application_day_conflict(p.id, j.id, a.id) as c) x
  where a.job_id=_job and a.status <> 'withdrawn'
  order by a.created_at;
end $function$;

CREATE OR REPLACE FUNCTION public.my_team(_company uuid, _date date DEFAULT NULL::date)
 RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, is_favorite boolean, note text, teams jsonb, roles text[], avg_rating numeric, jobs_with_company bigint, free_on_date boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH people AS (
    SELECT f.professional_id AS pid FROM public.company_favorites f WHERE f.company_id = _company
    UNION
    SELECT m.professional_id FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = _company
  )
  SELECT p.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, fav.professional_id IS NOT NULL, fav.note,
    coalesce((SELECT jsonb_agg(jsonb_build_object('team_id', t.id, 'name', t.name, 'role_label', m.role_label) ORDER BY t.name)
                FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id
               WHERE t.company_id = _company AND m.professional_id = p.id), '[]'::jsonb),
    coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories_map cm
                JOIN public.professional_categories c ON c.id = cm.category_id WHERE cm.professional_id = p.id), '{}'::text[]),
    public.pro_rating_for(p.id, _company),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id AND b.status IN ('confirmed','completed') AND b.ends_at <= now()),
    CASE WHEN _date IS NULL THEN NULL ELSE
      NOT EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
                   WHERE a.professional_id = p.id AND a.status IN ('applied','in_review','approved','hired')
                     AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = a.id AND w.status IN ('aguardando','chamado'))
                     AND (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date)
      AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.status = 'confirmed'
                     AND (b.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date) END
  FROM people x JOIN public.profiles p ON p.id = x.pid
  LEFT JOIN public.company_favorites fav ON fav.company_id = _company AND fav.professional_id = p.id
  ORDER BY 2;
END $function$;

CREATE OR REPLACE FUNCTION public.substitute_options(_job uuid)
 RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, city text, source text, completed_jobs integer, rating numeric, busy boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH pool AS (
    SELECT w.professional_id AS pid, 0 AS rank, 'reserva'::text AS src FROM public.waitlist w
      WHERE w.job_id = _job AND w.status IN ('aguardando', 'chamado', 'expirou')
    UNION ALL
    SELECT a.professional_id, 1, 'candidatou' FROM public.applications a
      WHERE a.job_id = _job AND a.status IN ('applied', 'in_review', 'approved', 'rejected')
    UNION ALL SELECT f.professional_id, 2, 'favorito' FROM public.company_favorites f WHERE f.company_id = j.company_id
    UNION ALL SELECT m.professional_id, 2, 'equipe' FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = j.company_id
    UNION ALL SELECT b.professional_id, 3, 'ja_trabalhou' FROM public.bookings b
      WHERE b.company_id = j.company_id AND b.checked_in_at IS NOT NULL AND b.job_id <> _job
  ), best AS (SELECT DISTINCT ON (pid) pid, src FROM pool ORDER BY pid, rank)
  SELECT p.id, p.full_name, p.avatar_url, p.city, best.src,
    (SELECT count(*)::integer FROM public.bookings x WHERE x.professional_id = p.id AND x.checked_in_at IS NOT NULL AND x.ends_at < now()),
    public.pro_rating_for(p.id, j.company_id),
    public.application_day_conflict(p.id, _job, NULL) IS NOT NULL
  FROM best JOIN public.profiles p ON p.id = best.pid
  WHERE p.status = 'approved'
    AND NOT EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = j.company_id AND cb.professional_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.bookings hb WHERE hb.job_id = _job AND hb.professional_id = p.id AND hb.status <> 'cancelled')
  ORDER BY CASE best.src WHEN 'reserva' THEN 0 WHEN 'candidatou' THEN 1 ELSE 2 END, p.full_name
  LIMIT 200;
END $function$;

CREATE OR REPLACE FUNCTION public.job_person_history(_job uuid, _pro uuid)
 RETURNS TABLE(events integer, no_shows integer, late integer, late_cancels integer, rating numeric, reviews integer, first_event timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')
                       OR public.company_can(j.company_id, 'listas') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = _job AND a.professional_id = _pro
                 AND public.scope_role_ok(j.company_id, a.job_role_id)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT
    count(*) FILTER (WHERE b.checked_in_at IS NOT NULL AND b.ends_at < now())::integer,
    count(*) FILTER (WHERE b.no_show_at IS NOT NULL)::integer,
    count(*) FILTER (WHERE coalesce(b.arrived_at, b.checked_in_at) > b.starts_at + interval '15 minutes')::integer,
    count(*) FILTER (WHERE b.status = 'cancelled' AND b.late_cancellation AND coalesce(b.cancel_reason, '') <> 'dispensado')::integer,
    public.pro_rating_for(_pro, j.company_id),
    CASE WHEN public.company_sees_ratings(j.company_id) THEN (SELECT count(*)::integer FROM public.reviews r WHERE r.reviewee_id = _pro) END,
    min(b.checked_in_at)
  FROM public.bookings b
  WHERE b.professional_id = _pro;
END $function$;
