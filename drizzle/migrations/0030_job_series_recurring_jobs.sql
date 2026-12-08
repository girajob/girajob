CREATE TABLE public.job_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  template_job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  weekdays integer[] NOT NULL CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0,1,2,3,4,5,6]),
  start_time time NOT NULL,
  end_time time NOT NULL,
  until date,
  weeks integer CHECK (weeks BETWEEN 1 AND 52),
  auto_publish boolean NOT NULL DEFAULT false,
  invite_team_id uuid REFERENCES public.company_teams(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_series_company_idx ON public.job_series (company_id);
CREATE INDEX job_series_template_idx ON public.job_series (template_job_id);
CREATE INDEX job_series_team_idx ON public.job_series (invite_team_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.job_series TO authenticated;
GRANT ALL ON public.job_series TO service_role;
ALTER TABLE public.job_series ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads series" ON public.job_series FOR SELECT TO authenticated USING (public.owns_company(company_id));
CREATE POLICY "owner adds series" ON public.job_series FOR INSERT TO authenticated WITH CHECK (public.owns_company(company_id));
CREATE POLICY "owner edits series" ON public.job_series FOR UPDATE TO authenticated USING (public.owns_company(company_id)) WITH CHECK (public.owns_company(company_id));
CREATE POLICY "owner removes series" ON public.job_series FOR DELETE TO authenticated USING (public.owns_company(company_id));

ALTER TABLE public.jobs ADD COLUMN series_id uuid REFERENCES public.job_series(id) ON DELETE SET NULL;
CREATE INDEX jobs_series_idx ON public.jobs (series_id) WHERE series_id IS NOT NULL;

-- Every date a series already produced stays here even if its job is deleted: the same date is never created twice.
CREATE TABLE public.job_series_dates (
  series_id uuid NOT NULL REFERENCES public.job_series(id) ON DELETE CASCADE,
  day date NOT NULL,
  job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, day)
);
CREATE INDEX job_series_dates_job_idx ON public.job_series_dates (job_id);
GRANT SELECT ON public.job_series_dates TO authenticated;
GRANT ALL ON public.job_series_dates TO service_role;
ALTER TABLE public.job_series_dates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads series dates" ON public.job_series_dates FOR SELECT TO authenticated
  USING (series_id IN (SELECT s.id FROM public.job_series s WHERE public.owns_company(s.company_id)));

-- Whether the routine may publish for this company. The plan limit goes here when plans have one.
CREATE FUNCTION public.company_can_publish(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT coalesce((SELECT c.blocked FROM public.companies c WHERE c.id = _company), true)
$$;
REVOKE EXECUTE ON FUNCTION public.company_can_publish(uuid) FROM public, anon, authenticated;

CREATE FUNCTION public.invite_team_internal(_job uuid, _team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j public.jobs; t public.company_teams; m record; role_id uuid; invited int := 0; skipped int := 0; missing jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  SELECT * INTO t FROM public.company_teams WHERE id = _team;
  IF j.id IS NULL OR t.id IS NULL OR t.company_id <> j.company_id THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF (SELECT c.blocked FROM public.companies c WHERE c.id = j.company_id) THEN RAISE EXCEPTION 'Sistema bloqueado. Entre em contato com o suporte GiraJob.'; END IF;
  IF j.status <> 'published' OR j.starts_at <= now() THEN RAISE EXCEPTION 'Esta vaga não está aberta para convites'; END IF;
  FOR m IN SELECT x.professional_id, x.role_label, coalesce(p.full_name, 'Profissional') AS full_name
             FROM public.company_team_members x JOIN public.profiles p ON p.id = x.professional_id
            WHERE x.team_id = _team ORDER BY x.position, 3 LOOP
    SELECT r.id INTO role_id FROM public.job_roles r WHERE r.job_id = _job AND lower(trim(r.label)) = lower(trim(m.role_label)) ORDER BY r.created_at LIMIT 1;
    IF role_id IS NULL THEN
      missing := missing || jsonb_build_object('professional_id', m.professional_id, 'full_name', m.full_name, 'role_label', m.role_label);
    ELSIF public.invite_internal(role_id, m.professional_id) THEN invited := invited + 1;
    ELSE skipped := skipped + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('invited', invited, 'skipped', skipped, 'without_role', missing);
END $$;
REVOKE EXECUTE ON FUNCTION public.invite_team_internal(uuid, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.invite_team(_job uuid, _team uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND public.owns_company(j.company_id)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.invite_team_internal(_job, _team);
END $function$;

CREATE FUNCTION public.process_job_series(_today date DEFAULT NULL, _series uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s record; d date; today date := coalesce(_today, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
  first_day date; last_day date; new_job uuid; new_start timestamptz; new_end timestamptz; days date[]; labels text[];
  published boolean; all_published boolean; created int := 0; published_count int := 0;
BEGIN
  FOR s IN SELECT x.*, t.title AS t_title, t.starts_at AS t_starts, c.owner_id
             FROM public.job_series x JOIN public.jobs t ON t.id = x.template_job_id JOIN public.companies c ON c.id = x.company_id
            WHERE x.active AND t.company_id = x.company_id AND (_series IS NULL OR x.id = _series)
            ORDER BY x.created_at FOR UPDATE OF x LOOP
    first_day := (s.t_starts AT TIME ZONE 'America/Sao_Paulo')::date;
    last_day := CASE WHEN s.weeks IS NULL THEN s.until WHEN s.until IS NULL THEN first_day + s.weeks * 7 - 1 ELSE least(s.until, first_day + s.weeks * 7 - 1) END;
    days := '{}'; all_published := true;
    FOR d IN SELECT g::date FROM generate_series(today::timestamp, (today + 14)::timestamp, interval '1 day') g
              WHERE extract(dow FROM g)::int = ANY (s.weekdays) AND g::date > first_day AND (last_day IS NULL OR g::date <= last_day)
              ORDER BY 1 LOOP
      new_start := (d + s.start_time) AT TIME ZONE 'America/Sao_Paulo';
      IF new_start <= now() THEN CONTINUE; END IF;
      INSERT INTO public.job_series_dates (series_id, day) VALUES (s.id, d) ON CONFLICT DO NOTHING;
      IF NOT FOUND THEN CONTINUE; END IF;
      new_end := (CASE WHEN s.end_time <= s.start_time THEN d + 1 ELSE d END + s.end_time) AT TIME ZONE 'America/Sao_Paulo';
      INSERT INTO public.jobs (company_id, created_by, category_id, title, description, venue_name, positions, address, city, state, approx_lat, approx_lng,
                               starts_at, ends_at, pay_amount, requirements, benefits, application_deadline, banner_url, status, payer, checkin_radius_m, series_id)
      SELECT t.company_id, t.created_by, t.category_id, t.title, t.description, t.venue_name, t.positions, t.address, t.city, t.state, t.approx_lat, t.approx_lng,
             new_start, new_end, t.pay_amount, t.requirements, t.benefits,
             CASE WHEN t.application_deadline IS NULL THEN NULL ELSE least(new_start, new_start - (t.starts_at - t.application_deadline)) END,
             t.banner_url, 'draft', t.payer, t.checkin_radius_m, s.id
        FROM public.jobs t WHERE t.id = s.template_job_id
      RETURNING id INTO new_job;
      INSERT INTO public.job_roles (job_id, category_id, label, positions, pay_amount, entry_time, created_at)
      SELECT new_job, r.category_id, r.label, r.positions, r.pay_amount, r.entry_time, r.created_at FROM public.job_roles r WHERE r.job_id = s.template_job_id;
      INSERT INTO public.job_checkin_points (job_id, checkin_lat, checkin_lng, updated_by)
      SELECT new_job, p.checkin_lat, p.checkin_lng, p.updated_by FROM public.job_checkin_points p WHERE p.job_id = s.template_job_id;
      UPDATE public.job_series_dates SET job_id = new_job WHERE series_id = s.id AND day = d;

      published := false;
      IF s.auto_publish AND public.company_can_publish(s.company_id) AND EXISTS (SELECT 1 FROM public.job_roles r WHERE r.job_id = new_job) THEN
        BEGIN
          UPDATE public.jobs SET status = 'published' WHERE id = new_job;
          published := true;
        EXCEPTION WHEN OTHERS THEN published := false;
        END;
        IF published AND s.invite_team_id IS NOT NULL THEN
          BEGIN
            PERFORM public.invite_team_internal(new_job, s.invite_team_id);
          EXCEPTION WHEN OTHERS THEN NULL; -- the job stays published; the company can still invite by hand
          END;
        END IF;
      END IF;
      IF published THEN published_count := published_count + 1; ELSE all_published := false; END IF;
      days := days || d; created := created + 1;
    END LOOP;

    IF cardinality(days) > 0 THEN
      SELECT array_agg(to_char(x, 'DD/MM') ORDER BY x) INTO labels FROM unnest(days) x;
      PERFORM public.notify(s.owner_id, CASE WHEN cardinality(days) = 1 THEN 'Vaga criada' ELSE 'Vagas criadas' END,
        CASE WHEN all_published THEN 'Criamos e publicamos ' ELSE 'Criamos ' END
        || CASE WHEN cardinality(days) = 1 THEN 'a vaga de ' || labels[1]
                ELSE 'as vagas de ' || array_to_string(labels[1:cardinality(labels) - 1], ', ') || ' e ' || labels[cardinality(labels)] END
        || ' do ' || s.t_title || CASE WHEN all_published THEN '.' ELSE '. Confira e publique.' END,
        '/contratante/vagas');
    END IF;
    -- Past its last possible date: the series is over.
    IF last_day IS NOT NULL AND today > last_day THEN
      UPDATE public.job_series SET active = false, until = last_day WHERE id = s.id;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('created', created, 'published', published_count);
END $$;
REVOKE EXECUTE ON FUNCTION public.process_job_series(date, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_job_series(date, uuid) TO service_role;

CREATE FUNCTION public.create_job_series(_job uuid, _weekdays integer[], _until date DEFAULT NULL, _weeks integer DEFAULT NULL, _auto_publish boolean DEFAULT false, _invite_team uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j public.jobs; new_id uuid; days integer[];
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.series_id IS NOT NULL THEN RAISE EXCEPTION 'Esta vaga já faz parte de uma repetição'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'Vaga encerrada não pode se repetir'; END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO days FROM unnest(_weekdays) x;
  IF days IS NULL OR NOT days <@ ARRAY[0,1,2,3,4,5,6] THEN RAISE EXCEPTION 'Escolha os dias da semana'; END IF;
  IF _until IS NULL AND _weeks IS NULL THEN RAISE EXCEPTION 'Informe até quando a vaga se repete'; END IF;
  IF _weeks IS NOT NULL AND (_weeks < 1 OR _weeks > 52) THEN RAISE EXCEPTION 'Informe de 1 a 52 semanas'; END IF;
  IF _until IS NOT NULL AND _until <= (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data final deve ser depois da primeira vaga'; END IF;
  IF _invite_team IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.company_teams t WHERE t.id = _invite_team AND t.company_id = j.company_id) THEN RAISE EXCEPTION 'Equipe não encontrada'; END IF;
  INSERT INTO public.job_series (company_id, template_job_id, weekdays, start_time, end_time, until, weeks, auto_publish, invite_team_id)
  VALUES (j.company_id, j.id, days, (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::time, (j.ends_at AT TIME ZONE 'America/Sao_Paulo')::time, _until, _weeks, coalesce(_auto_publish, false), _invite_team)
  RETURNING id INTO new_id;
  UPDATE public.jobs SET series_id = new_id WHERE id = j.id;
  -- The model job is the first date of the series.
  INSERT INTO public.job_series_dates (series_id, day, job_id) VALUES (new_id, (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date, j.id);
  PERFORM public.process_job_series(NULL, new_id);
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_job_series(uuid, integer[], date, integer, boolean, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_job_series(uuid, integer[], date, integer, boolean, uuid) TO authenticated;