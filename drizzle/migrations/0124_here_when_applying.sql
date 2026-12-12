-- "Está na cidade agora": the app sends where the phone is when applying. The distance from there to the event is kept
-- apart (applications.here_km / here_at); the sign-up address (distance_km) stays as "mora em". When the phone is inside
-- the worker's radius, no "estarei em <cidade>" promise is required. A phone position is not proof: the company sees
-- it labelled "pelo celular" and decides.
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS here_km numeric(7,1);
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS here_at timestamptz;

CREATE OR REPLACE FUNCTION public.applications_travel_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.profiles; j public.jobs; km numeric; radius numeric; promised text; hlat numeric; hlng numeric; hkm numeric;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = NEW.professional_id;
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
  radius := coalesce(nullif(p.max_distance_km, 0), public.setting_number('raio_padrao_km', 50));
  -- Where the phone was when applying (sent by the app, not proof: shown to the company as "pelo celular")
  BEGIN
    hlat := nullif(current_setting('girajob.here_lat', true), '')::numeric;
    hlng := nullif(current_setting('girajob.here_lng', true), '')::numeric;
  EXCEPTION WHEN others THEN hlat := NULL; hlng := NULL;
  END;
  IF hlat BETWEEN -90 AND 90 AND hlng BETWEEN -180 AND 180 AND j.approx_lat IS NOT NULL AND j.approx_lng IS NOT NULL THEN
    hkm := round(public.distance_m(hlat, hlng, j.approx_lat, j.approx_lng) / 1000.0, 1);
    NEW.here_km := hkm;
    NEW.here_at := now();
  END IF;
  IF p.approx_lat IS NULL OR p.approx_lng IS NULL OR j.approx_lat IS NULL OR j.approx_lng IS NULL THEN RETURN NEW; END IF;
  km := round(public.distance_m(p.approx_lat, p.approx_lng, j.approx_lat, j.approx_lng) / 1000.0, 1);
  NEW.distance_km := km;
  IF km <= radius THEN RETURN NEW; END IF;
  IF hkm IS NOT NULL AND hkm <= radius THEN RETURN NEW; END IF;  -- already in the event's city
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

DROP FUNCTION IF EXISTS public.apply_with_travel(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.switch_with_travel(uuid, uuid, uuid, text, text);
CREATE OR REPLACE FUNCTION public.apply_with_travel(_job uuid, _role uuid DEFAULT NULL, _message text DEFAULT NULL, _city text DEFAULT NULL,
                                                    _here_lat numeric DEFAULT NULL, _here_lng numeric DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  PERFORM set_config('girajob.travel_city', coalesce(_city, ''), true);
  PERFORM set_config('girajob.here_lat', coalesce(_here_lat::text, ''), true);
  PERFORM set_config('girajob.here_lng', coalesce(_here_lng::text, ''), true);
  RETURN public.apply_to_job_role(_job, _role, _message);
END $$;
CREATE OR REPLACE FUNCTION public.switch_with_travel(_old_application uuid, _new_job uuid, _new_job_role uuid DEFAULT NULL, _message text DEFAULT NULL, _city text DEFAULT NULL,
                                                     _here_lat numeric DEFAULT NULL, _here_lng numeric DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  PERFORM set_config('girajob.travel_city', coalesce(_city, ''), true);
  PERFORM set_config('girajob.here_lat', coalesce(_here_lat::text, ''), true);
  PERFORM set_config('girajob.here_lng', coalesce(_here_lng::text, ''), true);
  RETURN public.switch_application(_old_application, _new_job_role, _new_job, _message);
END $$;
REVOKE ALL ON FUNCTION public.apply_with_travel(uuid, uuid, text, text, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.switch_with_travel(uuid, uuid, uuid, text, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_with_travel(uuid, uuid, text, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.switch_with_travel(uuid, uuid, uuid, text, text, numeric, numeric) TO authenticated;

DROP FUNCTION IF EXISTS public.job_travel_info(uuid);
CREATE OR REPLACE FUNCTION public.job_travel_info(_job uuid)
RETURNS TABLE(application_id uuid, distance_km numeric, travel_city text, here_km numeric, here_at timestamptz, home_city text, home_state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'listas')
                       OR public.company_can(j.company_id, 'portaria') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY SELECT a.id, a.distance_km, a.travel_city, a.here_km, a.here_at, p.city, p.state
    FROM public.applications a JOIN public.profiles p ON p.id = a.professional_id
    WHERE a.job_id = _job AND (a.distance_km IS NOT NULL OR a.travel_city IS NOT NULL OR a.here_km IS NOT NULL)
      AND public.scope_role_ok(j.company_id, a.job_role_id);
END $$;
REVOKE ALL ON FUNCTION public.job_travel_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_travel_info(uuid) TO authenticated;
