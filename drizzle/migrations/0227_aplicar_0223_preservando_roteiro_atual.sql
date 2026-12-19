-- "Seu primeiro evento" is not shown to companies already working with GiraJob.
CREATE OR REPLACE FUNCTION public.company_first_steps(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; first_job uuid; first_status text; first_approval text; r jsonb;
BEGIN
  SELECT * INTO c FROM public.companies WHERE id = _company;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  IF NOT (c.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT j.id, j.status::text, j.approval INTO first_job, first_status, first_approval FROM public.jobs j
   WHERE j.company_id = _company AND j.cancelled_at IS NULL
   ORDER BY (j.status <> 'draft') DESC, (j.approval = 'pendente') DESC, j.created_at LIMIT 1;
  r := jsonb_build_object(
    -- New companies only (from the launch of the guide), plus older ones that never published a job.
    'show', c.created_at >= timestamptz '2026-12-19 00:00:00-03'
         OR NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = _company AND j.status <> 'draft'),
    'approval', c.approval,
    'plan', EXISTS (SELECT 1 FROM public.company_billing b WHERE b.company_id = _company AND b.plan_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM public.company_plan_requests q WHERE q.company_id = _company)
         OR EXISTS (SELECT 1 FROM public.company_credit_lots l WHERE l.company_id = _company)
         OR coalesce((SELECT (value#>>'{}')::boolean FROM public.platform_settings WHERE key = 'cobranca_pacotes'), false),
    'job_id', first_job,
    'job_state', CASE WHEN first_job IS NULL THEN 'nenhuma'
                      WHEN first_status <> 'draft' THEN 'publicada'
                      WHEN first_approval = 'pendente' THEN 'em_analise'
                      WHEN first_approval = 'recusada' THEN 'recusada'
                      ELSE 'rascunho' END,
    'hired', EXISTS (SELECT 1 FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id WHERE j.company_id = _company AND b.status <> 'cancelled'),
    'entered', EXISTS (SELECT 1 FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id WHERE j.company_id = _company AND b.checked_in_at IS NOT NULL),
    'paid', EXISTS (SELECT 1 FROM public.payments p WHERE p.company_id = _company AND p.kind = 'service' AND p.status = 'paid'),
    'reviewed', EXISTS (SELECT 1 FROM public.reviews v JOIN public.bookings b ON b.id = v.booking_id JOIN public.jobs j ON j.id = b.job_id
                         WHERE j.company_id = _company AND v.reviewee_id = b.professional_id)
  );
  RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION public.company_first_steps(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_first_steps(uuid) TO authenticated;

-- Preserve the newer 0224 behavior already used by the app after running 0223.
-- "Seu primeiro evento" for everyone: older companies see it once ("Entendi"), new ones until the first event is done.
-- Closing is saved on the server, so it does not come back on another device. Replaces the 0223 rule (only new companies).
CREATE TABLE IF NOT EXISTS public.company_guide_dismissals (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  dismissed_by uuid
);
ALTER TABLE public.company_guide_dismissals ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.dismiss_first_steps(_company uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _company AND c.owner_id = auth.uid()) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  INSERT INTO public.company_guide_dismissals(company_id, dismissed_by) VALUES (_company, auth.uid()) ON CONFLICT (company_id) DO NOTHING;
END $$;
REVOKE EXECUTE ON FUNCTION public.dismiss_first_steps(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_first_steps(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.company_first_steps(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; first_job uuid; first_status text; first_approval text; r jsonb;
BEGIN
  SELECT * INTO c FROM public.companies WHERE id = _company;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  IF NOT (c.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT j.id, j.status::text, j.approval INTO first_job, first_status, first_approval FROM public.jobs j
   WHERE j.company_id = _company AND j.cancelled_at IS NULL
   ORDER BY (j.status <> 'draft') DESC, (j.approval = 'pendente') DESC, j.created_at LIMIT 1;
  r := jsonb_build_object(
    -- 'antigo': company already working with GiraJob before the guide (sees it once, as a tour); 'novo': guide until the 1st event.
    'mode', CASE WHEN c.created_at < timestamptz '2026-12-19 00:00:00-03'
                  AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = _company AND j.status <> 'draft') THEN 'antigo' ELSE 'novo' END,
    'dismissed', EXISTS (SELECT 1 FROM public.company_guide_dismissals d WHERE d.company_id = _company),
    'approval', c.approval,
    'plan', EXISTS (SELECT 1 FROM public.company_billing b WHERE b.company_id = _company AND b.plan_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM public.company_plan_requests q WHERE q.company_id = _company)
         OR EXISTS (SELECT 1 FROM public.company_credit_lots l WHERE l.company_id = _company)
         OR coalesce((SELECT (value#>>'{}')::boolean FROM public.platform_settings WHERE key = 'cobranca_pacotes'), false),
    'job_id', first_job,
    'job_state', CASE WHEN first_job IS NULL THEN 'nenhuma'
                      WHEN first_status <> 'draft' THEN 'publicada'
                      WHEN first_approval = 'pendente' THEN 'em_analise'
                      WHEN first_approval = 'recusada' THEN 'recusada'
                      ELSE 'rascunho' END,
    'hired', EXISTS (SELECT 1 FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id WHERE j.company_id = _company AND b.status <> 'cancelled'),
    'entered', EXISTS (SELECT 1 FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id WHERE j.company_id = _company AND b.checked_in_at IS NOT NULL),
    'paid', EXISTS (SELECT 1 FROM public.payments p WHERE p.company_id = _company AND p.kind = 'service' AND p.status = 'paid'),
    'reviewed', EXISTS (SELECT 1 FROM public.reviews v JOIN public.bookings b ON b.id = v.booking_id JOIN public.jobs j ON j.id = b.job_id
                         WHERE j.company_id = _company AND v.reviewee_id = b.professional_id)
  );
  RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION public.company_first_steps(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_first_steps(uuid) TO authenticated;