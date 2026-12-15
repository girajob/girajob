-- The company picks its plan right after signing up, while the sign-up is still in the GiraJob review.
-- Before approval the choice is only kept (company_plan_requests): nothing is charged. When the admin approves the
-- company, the chosen plan starts that day (same as choose_plan). The admin sees the chosen plan in the review queue.

CREATE TABLE IF NOT EXISTS public.company_plan_requests (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  requested_by uuid,
  requested_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_plan_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_plan_requests FROM anon, authenticated;

-- Start a plan now (shared by choose_plan after approval and by the approval itself).
CREATE OR REPLACE FUNCTION public.plan_start_internal(_company uuid, _plan uuid, _by uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.plans; day int := least(extract(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::int, 28);
BEGIN
  SELECT * INTO p FROM public.plans WHERE id = _plan;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.company_billing (company_id, plan_id, due_day, started_at, locked_until, updated_by)
  VALUES (_company, p.id, day, now(), CASE WHEN p.min_months > 0 THEN now() + make_interval(months => p.min_months) END, _by)
  ON CONFLICT (company_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, custom_price = NULL, custom_events = NULL, custom_extra = NULL,
    due_day = EXCLUDED.due_day, started_at = now(), locked_until = EXCLUDED.locked_until, updated_at = now(), updated_by = _by;
  PERFORM public.billing_ensure_monthly(_company);
  DELETE FROM public.company_plan_requests WHERE company_id = _company;
END $$;
REVOKE ALL ON FUNCTION public.plan_start_internal(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- choose_plan: while the sign-up is not approved, only keep the choice.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.choose_plan(uuid, uuid)'::regprocedure);
  patched := replace(def, '  SELECT * INTO t FROM public.billing_terms(_company);',
'  IF (SELECT approval FROM public.companies WHERE id = _company) IS DISTINCT FROM ''aprovada'' THEN
    INSERT INTO public.company_plan_requests (company_id, plan_id, requested_by) VALUES (_company, p.id, auth.uid())
    ON CONFLICT (company_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, requested_by = EXCLUDED.requested_by, requested_at = now();
    PERFORM public.write_audit(''plan_requested'', ''company'', _company, jsonb_build_object(''plan'', p.id));
    RETURN;
  END IF;
  DELETE FROM public.company_plan_requests WHERE company_id = _company;
  SELECT * INTO t FROM public.billing_terms(_company);');
  IF patched = def THEN RAISE EXCEPTION 'choose_plan: statement not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.admin_review_company(uuid, boolean, text)'::regprocedure);
  patched := replace(def, '  IF c.owner_id IS NOT NULL THEN
    IF _approve THEN',
'  IF _approve THEN
    PERFORM public.plan_start_internal(c.id, r.plan_id, auth.uid()) FROM public.company_plan_requests r WHERE r.company_id = c.id;
  END IF;
  IF c.owner_id IS NOT NULL THEN
    IF _approve THEN');
  IF patched = def THEN RAISE EXCEPTION 'admin_review_company: statement not found'; END IF;
  EXECUTE patched;
END $do$;

-- The company: which plan it picked and is waiting for the approval.
CREATE OR REPLACE FUNCTION public.my_plan_request(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('plan_id', p.id, 'name', p.name, 'requested_at', r.requested_at)
    FROM public.company_plan_requests r JOIN public.plans p ON p.id = r.plan_id
   WHERE r.company_id = _company AND (public.company_can(_company, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role));
$$;

-- Admin review queue: the plan each company picked.
CREATE OR REPLACE FUNCTION public.admin_plan_requests()
RETURNS TABLE(company_id uuid, plan_name text, requested_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT r.company_id, p.name, r.requested_at FROM public.company_plan_requests r JOIN public.plans p ON p.id = r.plan_id;
END $$;

REVOKE ALL ON FUNCTION public.my_plan_request(uuid), public.admin_plan_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan_request(uuid), public.admin_plan_requests() TO authenticated;
