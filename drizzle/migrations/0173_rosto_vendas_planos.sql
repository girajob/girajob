-- 1) Face entry off by default: the admin turns it on per company (company_face_access). Without it, 'rosto' is taken out
--    of the event's entry methods and the gate never offers it. Workers are only invited to register a face while some
--    company has it on (face_entry_available).
-- 2) Sales by person: besides the gate ('caixa'), whoever has 'financeiro' types a person's sales by payment method
--    (same closing, worker accepts). It works for roles that close a register and for anyone with a commission.
-- 3) Per-event plans and single-event credits hidden unless platform_settings 'planos_por_evento' is true (admin switch).

-- 1) Face ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_face_access (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_face_access ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
REVOKE ALL ON public.company_face_access FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.company_face_on(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.company_face_access WHERE company_id = _company);
$$;
REVOKE ALL ON FUNCTION public.company_face_on(uuid) FROM PUBLIC, anon, authenticated;

-- Company screens: may this event offer face entry?
CREATE OR REPLACE FUNCTION public.job_face_enabled(_job uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT public.company_face_on(j.company_id) FROM public.jobs j WHERE j.id = _job
                    AND (public.company_member_any(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))), false);
$$;

-- Worker screens: is face entry offered anywhere?
CREATE OR REPLACE FUNCTION public.face_entry_available()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.company_face_access);
$$;

CREATE OR REPLACE FUNCTION public.admin_company_face_access()
RETURNS TABLE(company_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT a.company_id FROM public.company_face_access a;
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_company_face(_company uuid, _on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _on THEN
    INSERT INTO public.company_face_access (company_id, granted_by) VALUES (_company, auth.uid()) ON CONFLICT (company_id) DO NOTHING;
  ELSE
    DELETE FROM public.company_face_access WHERE company_id = _company;
    UPDATE public.jobs SET checkin_methods = CASE WHEN cardinality(array_remove(checkin_methods, 'rosto')) = 0 THEN '{qr,codigo}'::text[]
                                                  ELSE array_remove(checkin_methods, 'rosto') END
     WHERE company_id = _company AND 'rosto' = ANY (checkin_methods) AND status <> 'closed';
  END IF;
  PERFORM public.write_audit('company_face_access', 'company', _company, jsonb_build_object('on', _on));
  RETURN _on;
END $$;

CREATE OR REPLACE FUNCTION public.jobs_face_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF 'rosto' = ANY (NEW.checkin_methods) AND NOT public.company_face_on(NEW.company_id) THEN
    NEW.checkin_methods := array_remove(NEW.checkin_methods, 'rosto');
    IF cardinality(NEW.checkin_methods) = 0 THEN NEW.checkin_methods := '{qr,codigo}'::text[]; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_face_guard ON public.jobs;
CREATE TRIGGER jobs_face_guard BEFORE INSERT OR UPDATE OF checkin_methods ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_face_guard();

-- Events not finished lose 'rosto' now (no company has it on yet). Only this column changes: other job triggers are skipped.
ALTER TABLE public.jobs DISABLE TRIGGER USER;
UPDATE public.jobs SET checkin_methods = CASE WHEN cardinality(array_remove(checkin_methods, 'rosto')) = 0 THEN '{qr,codigo}'::text[]
                                              ELSE array_remove(checkin_methods, 'rosto') END
 WHERE 'rosto' = ANY (checkin_methods) AND status <> 'closed';
ALTER TABLE public.jobs ENABLE TRIGGER USER;

-- 2) Sales by person ----------------------------------------------------------------------------------------------------
-- Who may type a closing: 'caixa' (at the gate) or 'financeiro' (later, from Pagamentos), within a manager's area.
CREATE OR REPLACE FUNCTION public.register_ok(_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings b
                  WHERE b.id = _booking AND (public.company_can(b.company_id, 'caixa') OR public.company_can(b.company_id, 'financeiro'))
                    AND (b.job_role_id IS NULL OR public.scope_role_ok(b.company_id, b.job_role_id)));
$$;
REVOKE ALL ON FUNCTION public.register_ok(uuid) FROM PUBLIC, anon, authenticated;

-- A person's sales can be typed when the role closes a register or the person earns a commission.
CREATE OR REPLACE FUNCTION public.booking_sells(_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings b LEFT JOIN public.job_roles r ON r.id = b.job_role_id
                  WHERE b.id = _booking AND (coalesce(r.closes_register, false) OR coalesce(public.booking_commission_pct(b.id), 0) > 0));
$$;
REVOKE ALL ON FUNCTION public.booking_sells(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.close_register(uuid, jsonb, numeric, text)'::regprocedure);
  patched := replace(def, 'IF rl.id IS NULL OR NOT rl.closes_register THEN RAISE EXCEPTION ''Este cargo não fecha caixa''; END IF;',
                          'IF NOT public.booking_sells(_booking) THEN RAISE EXCEPTION ''Esta pessoa não fecha caixa nem tem comissão''; END IF;');
  IF patched = def THEN RAISE EXCEPTION 'close_register: statement not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.job_register(uuid)'::regprocedure);
  patched := replace(def, '''can_close'', public.company_can(j.company_id, ''caixa''),',
                          '''can_close'', public.company_can(j.company_id, ''caixa''), ''can_type'', public.company_can(j.company_id, ''financeiro''),');
  patched := replace(patched, 'WHERE b.job_id = _job AND b.status = ''confirmed'' AND r.closes_register',
                              'WHERE b.job_id = _job AND b.status = ''confirmed'' AND public.booking_sells(b.id)');
  patched := replace(patched, '''day_no'', coalesce(b.day_no, 1))',
    '''day_no'', coalesce(b.day_no, 1), ''change'', (SELECT coalesce(sum(bk.amount), 0) FROM public.booking_kit bk '
    || 'JOIN public.job_kit_items ki ON ki.id = bk.item_id WHERE bk.booking_id = b.id AND ki.kind = ''valor''))');
  IF patched = def OR position('booking_sells' IN patched) = 0 OR position('can_type' IN patched) = 0
     OR position('''change''' IN patched) = 0 THEN
    RAISE EXCEPTION 'job_register: statements not found'; END IF;
  EXECUTE patched;
END $do$;

-- 3) Per-event plans ----------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.events_plans_on()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT (value #>> '{}')::boolean FROM public.platform_settings WHERE key = 'planos_por_evento'), false);
$$;
INSERT INTO public.platform_settings (key, value) VALUES ('planos_por_evento', 'false'::jsonb) ON CONFLICT (key) DO NOTHING;

DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.company_plan_status(uuid)'::regprocedure);
  patched := replace(def, '''avulsa_price'', t.avulsa_price,', '''avulsa_price'', CASE WHEN public.events_plans_on() THEN t.avulsa_price END,');
  patched := replace(patched, 'FROM public.plans p WHERE p.public AND p.active AND p.kind = ''mensal''), ''[]''::jsonb));',
                              'FROM public.plans p WHERE p.public AND p.active AND p.kind = ''mensal'' AND (p.unit = ''contratacoes'' OR public.events_plans_on())), ''[]''::jsonb));');
  IF patched = def OR position('events_plans_on() THEN' IN patched) = 0 OR position('OR public.events_plans_on())' IN patched) = 0 THEN
    RAISE EXCEPTION 'company_plan_status: statements not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.choose_plan(uuid, uuid)'::regprocedure);
  patched := replace(def, 'WHERE id = _plan AND public AND active AND kind = ''mensal'';',
                          'WHERE id = _plan AND public AND active AND kind = ''mensal'' AND (unit = ''contratacoes'' OR public.events_plans_on());');
  IF patched = def THEN RAISE EXCEPTION 'choose_plan: statement not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.buy_single_events(uuid, integer)'::regprocedure);
  patched := replace(def, 'IF t.avulsa_price IS NULL OR t.avulsa_price <= 0 THEN',
                          'IF NOT public.events_plans_on() OR t.avulsa_price IS NULL OR t.avulsa_price <= 0 THEN');
  IF patched = def THEN RAISE EXCEPTION 'buy_single_events: statement not found'; END IF;
  EXECUTE patched;
END $do$;

REVOKE ALL ON FUNCTION public.job_face_enabled(uuid), public.face_entry_available(), public.admin_company_face_access(),
  public.admin_set_company_face(uuid, boolean), public.events_plans_on() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_face_enabled(uuid), public.face_entry_available(), public.admin_company_face_access(),
  public.admin_set_company_face(uuid, boolean), public.events_plans_on() TO authenticated;
