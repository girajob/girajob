-- Telefone dos contratados na Equipe contratada (igual à portaria): só quem tem 'Ver equipe e listas'
-- (dono sempre), só contratados do evento e só da área do gerente. Nunca para candidatos.
CREATE OR REPLACE FUNCTION public.job_hired_contacts(_job uuid)
RETURNS TABLE(booking_id uuid, phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'listas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT k.id, p.phone
  FROM public.bookings k JOIN public.profiles p ON p.id = k.professional_id
  WHERE k.job_id = _job AND k.status IN ('confirmed', 'completed') AND p.phone IS NOT NULL AND p.deleted_at IS NULL
    AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id));
END $$;
REVOKE ALL ON FUNCTION public.job_hired_contacts(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_hired_contacts(uuid) TO authenticated;
