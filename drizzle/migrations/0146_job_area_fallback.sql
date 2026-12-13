-- Jobs without a map point vanished from the map (jobs_in_area needs approx_lat/lng): a job saved without address, or whose
-- address was not found, never got one. Now such a job shows at its city: the form looks up the city (set_job_area) and,
-- as a safety net, a trigger copies the city's position from other jobs or workers of that city. The exact check-in point
-- (job_checkin_points) is never invented: check-in by location stays off until the company marks the place.
CREATE OR REPLACE FUNCTION public.city_position(_city text, _state text, OUT lat numeric, OUT lng numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH k AS (SELECT public.category_key(coalesce(_city, '')) AS city, upper(coalesce(_state, '')) AS st),
  pts AS (
    SELECT j.approx_lat AS la, j.approx_lng AS ln FROM public.jobs j, k
     WHERE j.approx_lat IS NOT NULL AND upper(coalesce(j.state, '')) = k.st AND public.category_key(coalesce(j.city, '')) = k.city
    UNION ALL
    SELECT p.approx_lat, p.approx_lng FROM public.profiles p, k
     WHERE p.approx_lat IS NOT NULL AND upper(coalesce(p.state, '')) = k.st AND public.category_key(coalesce(p.city, '')) = k.city)
  SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY la)::numeric, 2), round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ln)::numeric, 2)
  FROM pts, k WHERE k.city <> '' AND k.st <> '';
$$;
REVOKE ALL ON FUNCTION public.city_position(text, text) FROM PUBLIC, anon, authenticated;

-- Map position only (about 1 km), for a job with no check-in point: the city center found by the form.
CREATE OR REPLACE FUNCTION public.set_job_area(_job uuid, _lat numeric, _lng numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _company uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT company_id INTO _company FROM public.jobs WHERE id = _job;
  IF _company IS NULL THEN RAISE EXCEPTION 'job_not_found'; END IF;
  IF NOT (public.company_can(_company, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'invalid_position'; END IF;
  IF EXISTS (SELECT 1 FROM public.job_checkin_points WHERE job_id = _job) THEN RETURN; END IF;
  UPDATE public.jobs SET approx_lat = round(_lat, 2), approx_lng = round(_lng, 2) WHERE id = _job;
END $$;
REVOKE ALL ON FUNCTION public.set_job_area(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_job_area(uuid, numeric, numeric) TO authenticated;

-- Safety net: a job without a position, or whose city changed while it has no check-in point, takes its city's position.
CREATE OR REPLACE FUNCTION public.jobs_fill_area()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pos record;
BEGIN
  IF NEW.approx_lat IS NOT NULL AND (TG_OP = 'INSERT' OR (NEW.city IS NOT DISTINCT FROM OLD.city AND NEW.state IS NOT DISTINCT FROM OLD.state)
     OR NEW.approx_lat IS DISTINCT FROM OLD.approx_lat OR EXISTS (SELECT 1 FROM public.job_checkin_points WHERE job_id = NEW.id)) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO pos FROM public.city_position(NEW.city, NEW.state);
  IF pos.lat IS NOT NULL THEN NEW.approx_lat := pos.lat; NEW.approx_lng := pos.lng; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_fill_area ON public.jobs;
CREATE TRIGGER jobs_fill_area BEFORE INSERT OR UPDATE OF city, state, approx_lat ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_fill_area();

-- Jobs that are open now and have no position get their city's.
UPDATE public.jobs j SET approx_lat = (SELECT p.lat FROM public.city_position(j.city, j.state) p),
                         approx_lng = (SELECT p.lng FROM public.city_position(j.city, j.state) p)
WHERE j.approx_lat IS NULL AND j.ends_at > now() AND (SELECT p.lat FROM public.city_position(j.city, j.state) p) IS NOT NULL;
