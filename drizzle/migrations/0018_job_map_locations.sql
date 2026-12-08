CREATE TABLE public.job_checkin_points (
  job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  checkin_lat numeric(9,6) NOT NULL CHECK (checkin_lat BETWEEN -90 AND 90),
  checkin_lng numeric(9,6) NOT NULL CHECK (checkin_lng BETWEEN -180 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT ON public.job_checkin_points TO authenticated;
GRANT ALL ON public.job_checkin_points TO service_role;
ALTER TABLE public.job_checkin_points ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner admin and hired read check-in point"
ON public.job_checkin_points FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_checkin_points.job_id AND public.owns_company(j.company_id))
  OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  OR EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.job_id = job_checkin_points.job_id
      AND b.professional_id = (SELECT auth.uid())
      AND b.status IN ('confirmed', 'completed')
  )
);

CREATE OR REPLACE FUNCTION public.set_job_location(_job uuid, _lat numeric, _lng numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  _company uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select company_id into _company from public.jobs where id = _job;
  if _company is null then raise exception 'job_not_found'; end if;
  if not (public.owns_company(_company) or public.has_role(auth.uid(), 'admin'::public.app_role)) then
    raise exception 'forbidden';
  end if;
  if _lat is null or _lng is null or _lat not between -90 and 90 or _lng not between -180 and 180 then
    raise exception 'invalid_position';
  end if;
  insert into public.job_checkin_points (job_id, checkin_lat, checkin_lng, updated_by)
  values (_job, round(_lat, 6), round(_lng, 6), auth.uid())
  on conflict (job_id) do update
    set checkin_lat = excluded.checkin_lat, checkin_lng = excluded.checkin_lng,
        updated_at = now(), updated_by = excluded.updated_by;
  update public.jobs set approx_lat = round(_lat, 2), approx_lng = round(_lng, 2) where id = _job;
end $$;
REVOKE EXECUTE ON FUNCTION public.set_job_location(uuid, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_job_location(uuid, numeric, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.jobs_in_area(_min_lat numeric, _max_lat numeric, _min_lng numeric, _max_lng numeric)
RETURNS TABLE (
  id uuid, title text, venue_name text, company_name text, city text, state text,
  starts_at timestamptz, ends_at timestamptz, pay_amount numeric,
  category_id uuid, category_name text, approx_lat numeric, approx_lng numeric, roles jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  select j.id, j.title, j.venue_name, c.name, j.city, j.state, j.starts_at, j.ends_at, j.pay_amount,
         j.category_id, pc.name, j.approx_lat, j.approx_lng,
         coalesce((
           select jsonb_agg(jsonb_build_object('label', r.label, 'category_id', r.category_id, 'pay_amount', r.pay_amount) order by r.created_at)
           from public.job_roles r where r.job_id = j.id
         ), '[]'::jsonb)
  from public.jobs j
  join public.companies c on c.id = j.company_id
  left join public.professional_categories pc on pc.id = j.category_id
  where auth.uid() is not null
    and j.status = 'published'
    and j.starts_at > now()
    and j.approx_lat between _min_lat and _max_lat
    and j.approx_lng between _min_lng and _max_lng
  order by j.starts_at
  limit 300
$$;
REVOKE EXECUTE ON FUNCTION public.jobs_in_area(numeric, numeric, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jobs_in_area(numeric, numeric, numeric, numeric) TO authenticated, service_role;

CREATE INDEX jobs_published_approx_idx ON public.jobs (approx_lat, approx_lng) WHERE status = 'published';