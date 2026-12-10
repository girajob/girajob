-- The applicant list warned "já tem outro trabalho nesse horário" from the scheduled times only, so a worker who had
-- already left another event (or whose other job is 1 hour apart) could not be hired. It now uses the same check as hiring.

CREATE OR REPLACE FUNCTION public.job_applicants(_job uuid)
 RETURNS TABLE(application_id uuid, professional_id uuid, full_name text, avatar_url text, city text, state text, distance_km numeric, categories text[], avg_rating numeric, status application_status, message text, created_at timestamp with time zone, has_conflict boolean)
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
    (select round(avg(r.rating)::numeric,1) from public.reviews r where r.reviewee_id=p.id),
    a.status, a.message, a.created_at,
    -- same rule as hiring: another active job less than 1 hour away (the exit time counts for who already left)
    (a.status <> 'hired' AND public.application_day_conflict(p.id, j.id, a.id) IS NOT NULL)
  from public.applications a join public.profiles p on p.id=a.professional_id
  where a.job_id=_job and a.status <> 'withdrawn'
  order by a.created_at;
end $function$;


NOTIFY pgrst, 'reload schema';
