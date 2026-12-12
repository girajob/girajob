-- Jobs by radius: a worker applies freely inside their radius (profiles.max_distance_km, or platform_settings
-- 'raio_padrao_km' = 50). Beyond it, they must commit to being in the job's city that day: the commitment and the
-- distance stay on the application, and the company sees both. People the company invited to that job skip the check.
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS distance_km numeric(7,1);
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS travel_city text;
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS travel_committed_at timestamptz;

INSERT INTO public.platform_settings(key, value) VALUES ('raio_padrao_km', '50'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.applications_travel_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.profiles; j public.jobs; km numeric; radius numeric; promised text;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = NEW.professional_id;
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
  IF p.approx_lat IS NULL OR p.approx_lng IS NULL OR j.approx_lat IS NULL OR j.approx_lng IS NULL THEN RETURN NEW; END IF;
  km := round(public.distance_m(p.approx_lat, p.approx_lng, j.approx_lat, j.approx_lng) / 1000.0, 1);
  NEW.distance_km := km;
  radius := coalesce(nullif(p.max_distance_km, 0), public.setting_number('raio_padrao_km', 50));
  IF km <= radius THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.job_invites i WHERE i.job_id = NEW.job_id AND i.professional_id = NEW.professional_id) THEN RETURN NEW; END IF;
  promised := nullif(btrim(current_setting('girajob.travel_city', true)), '');
  IF promised IS NULL THEN
    RAISE EXCEPTION 'Esta vaga fica a % km, fora do seu raio. Confirme que estará em % no dia para se candidatar.', round(km), j.city
      USING DETAIL = json_build_object('code', 'fora_do_raio', 'km', km, 'radius', radius, 'city', j.city, 'state', j.state)::text;
  END IF;
  NEW.travel_city := left(promised, 80);
  NEW.travel_committed_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS applications_travel_check ON public.applications;
CREATE TRIGGER applications_travel_check BEFORE INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.applications_travel_check();

-- Same as apply_to_job_role / switch_application, carrying the commitment "estarei em <cidade> no dia".
CREATE OR REPLACE FUNCTION public.apply_with_travel(_job uuid, _role uuid DEFAULT NULL, _message text DEFAULT NULL, _city text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  PERFORM set_config('girajob.travel_city', coalesce(_city, ''), true);
  RETURN public.apply_to_job_role(_job, _role, _message);
END $$;
CREATE OR REPLACE FUNCTION public.switch_with_travel(_old_application uuid, _new_job uuid, _new_job_role uuid DEFAULT NULL, _message text DEFAULT NULL, _city text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  PERFORM set_config('girajob.travel_city', coalesce(_city, ''), true);
  RETURN public.switch_application(_old_application, _new_job_role, _new_job, _message);
END $$;
REVOKE ALL ON FUNCTION public.apply_with_travel(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.switch_with_travel(uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_with_travel(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.switch_with_travel(uuid, uuid, uuid, text, text) TO authenticated;

-- Company side: distance and commitment of each applicant of a job (within a manager's area).
CREATE OR REPLACE FUNCTION public.job_travel_info(_job uuid)
RETURNS TABLE(application_id uuid, distance_km numeric, travel_city text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'listas')
                       OR public.company_can(j.company_id, 'portaria') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY SELECT a.id, a.distance_km, a.travel_city FROM public.applications a
    WHERE a.job_id = _job AND (a.distance_km IS NOT NULL OR a.travel_city IS NOT NULL)
      AND public.scope_role_ok(j.company_id, a.job_role_id);
END $$;
REVOKE ALL ON FUNCTION public.job_travel_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_travel_info(uuid) TO authenticated;
