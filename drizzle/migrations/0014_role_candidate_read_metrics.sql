CREATE FUNCTION public.job_role_availability(_job uuid) RETURNS TABLE(job_role_id uuid, filled bigint) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=_job AND (j.status<>'draft' OR public.owns_company(j.company_id) OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 RETURN QUERY SELECT r.id, count(b.id) FROM public.job_roles r LEFT JOIN public.bookings b ON b.job_role_id=r.id AND b.status<>'cancelled' WHERE r.job_id=_job GROUP BY r.id;
END $$;
REVOKE ALL ON FUNCTION public.job_role_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_role_availability(uuid) TO authenticated, service_role;
CREATE FUNCTION public.job_applicant_track_record(_job uuid) RETURNS TABLE(professional_id uuid, completed_jobs bigint, recent_no_show boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=_job AND (public.owns_company(j.company_id) OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 RETURN QUERY SELECT a.professional_id, (SELECT count(*) FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='completed'), EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='no_show' AND b.starts_at >= now()-interval '90 days' AND b.starts_at<=now()) FROM public.applications a WHERE a.job_id=_job GROUP BY a.professional_id;
END $$;
REVOKE ALL ON FUNCTION public.job_applicant_track_record(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_applicant_track_record(uuid) TO authenticated, service_role;