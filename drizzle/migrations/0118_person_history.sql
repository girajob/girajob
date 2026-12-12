-- History of one person, for the company team screen ("Equipe contratada"): events worked, no-shows, late
-- arrivals (arrival or entry more than 15 minutes after the start), cancellations under 24 h and the average rating.
-- Only for people who applied to that job, only to who can see the job's people (and inside their area).
CREATE OR REPLACE FUNCTION public.job_person_history(_job uuid, _pro uuid)
RETURNS TABLE(events integer, no_shows integer, late integer, late_cancels integer, rating numeric, reviews integer, first_event timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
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
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = _pro),
    (SELECT count(*)::integer FROM public.reviews r WHERE r.reviewee_id = _pro),
    min(b.checked_in_at)
  FROM public.bookings b
  WHERE b.professional_id = _pro;
END $$;
REVOKE ALL ON FUNCTION public.job_person_history(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_person_history(uuid, uuid) TO authenticated;

-- "Contratar todos": hires the candidates of a job (or of one role), first come first served, until the spots run out.
-- Each hire goes through set_application_status + confirm_hire, so every rule still applies (capacity, time conflicts,
-- blocked people, area of a manager); whoever cannot be hired is skipped with the reason.
CREATE OR REPLACE FUNCTION public.hire_all_candidates(_job uuid, _role uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; a record; hired integer := 0; skipped jsonb := '[]'::jsonb; msg text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  FOR a IN
    SELECT ap.id, ap.status, coalesce(p.full_name, 'Profissional') AS name
    FROM public.applications ap JOIN public.profiles p ON p.id = ap.professional_id
    WHERE ap.job_id = _job AND ap.status IN ('applied', 'in_review', 'approved')
      AND (_role IS NULL OR ap.job_role_id = _role)
      AND public.scope_role_ok(j.company_id, ap.job_role_id)
    ORDER BY ap.created_at
  LOOP
    BEGIN
      IF a.status <> 'approved' THEN PERFORM public.set_application_status(a.id, 'approved'); END IF;
      PERFORM public.confirm_hire(a.id);
      hired := hired + 1;
    EXCEPTION WHEN others THEN
      GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
      IF (SELECT status FROM public.jobs WHERE id = _job) = 'filled' OR msg LIKE '%preenchidas%' THEN msg := 'Sem vaga sobrando'; END IF;
      skipped := skipped || jsonb_build_object('name', a.name, 'reason', msg);
    END;
  END LOOP;
  PERFORM public.write_audit('hire_all', 'job', _job, jsonb_build_object('hired', hired, 'skipped', jsonb_array_length(skipped)));
  RETURN jsonb_build_object('hired', hired, 'skipped', skipped);
END $$;
REVOKE ALL ON FUNCTION public.hire_all_candidates(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hire_all_candidates(uuid, uuid) TO authenticated;
