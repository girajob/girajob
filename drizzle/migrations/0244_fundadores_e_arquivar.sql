-- Founder offer and clean plan/package lists (founder's request).
-- 1. Packages can be "só para fundadores": only companies in company_founders (until a date) see, buy and are charged by them.
--    Everyone else never sees or pays a founder price, not even in the charge for people beyond the balance.
-- 2. Plans and packages never used can be deleted; used ones are archived (hidden from the lists, history kept).

ALTER TABLE public.person_packages ADD COLUMN IF NOT EXISTS founders_only boolean NOT NULL DEFAULT false;
ALTER TABLE public.person_packages ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE TABLE IF NOT EXISTS public.company_founders (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  until date NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_founders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_founders FROM anon, authenticated;

-- Founder price is valid through the "until" day (São Paulo).
CREATE OR REPLACE FUNCTION public.is_founder(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.company_founders f WHERE f.company_id = _company
                 AND f.until >= (now() AT TIME ZONE 'America/Sao_Paulo')::date);
$$;
REVOKE ALL ON FUNCTION public.is_founder(uuid) FROM PUBLIC, anon, authenticated;

-- A package this company may see, buy and be charged by.
CREATE OR REPLACE FUNCTION public.package_open_to(_package public.person_packages, _company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _package.active AND _package.archived_at IS NULL AND (NOT _package.founders_only OR public.is_founder(_company));
$$;
REVOKE ALL ON FUNCTION public.package_open_to(public.person_packages, uuid) FROM PUBLIC, anon, authenticated;

-- Charge for people beyond the balance: only packages open to this company.
DO $$
DECLARE def text; a text := 'SELECT * INTO pk FROM public.person_packages WHERE active AND people >= n ORDER BY price LIMIT 1;';
BEGIN
  def := pg_get_functiondef('public.charge_event_extras(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'charge_event_extras: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, 'SELECT * INTO pk FROM public.person_packages p WHERE public.package_open_to(p, j.company_id) AND p.people >= n ORDER BY p.price LIMIT 1;');
END $$;

-- Price per person beyond the balance = last package bought, ignoring founder lots once the company is no longer a founder.
CREATE OR REPLACE FUNCTION public.person_extra_price(_company uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT round(l.unit_price, 2) FROM public.company_credit_lots l LEFT JOIN public.person_packages p ON p.id = l.package_id
      WHERE l.company_id = _company AND l.source = 'pacote' AND l.status IN ('ativo', 'vencido') AND l.unit_price > 0
        AND (p.id IS NULL OR NOT p.founders_only OR public.is_founder(_company))
      ORDER BY l.activated_at DESC NULLS LAST LIMIT 1),
    (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'), 7.9);
$$;

DO $$
DECLARE def text; a text := 'SELECT * INTO pk FROM public.person_packages WHERE id = _package AND active;';
BEGIN
  def := pg_get_functiondef('public.buy_person_package(uuid, uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'buy_person_package: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, 'SELECT * INTO pk FROM public.person_packages p WHERE p.id = _package AND public.package_open_to(p, _company);');
END $$;

DO $$
DECLARE def text;
  a text := 'FROM public.person_packages p WHERE p.active), ''[]''::jsonb));';
BEGIN
  def := pg_get_functiondef('public.company_packages_status(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'company_packages_status: trecho não encontrado'; END IF;
  def := replace(def, a, 'FROM public.person_packages p WHERE public.package_open_to(p, _company)), ''[]''::jsonb),
    ''founder_until'', (SELECT f.until FROM public.company_founders f WHERE f.company_id = _company AND public.is_founder(_company)));');
  def := replace(def, 'jsonb_build_object(''id'', p.id, ''name'', p.name, ''people'', p.people, ''price'', p.price)',
                      'jsonb_build_object(''id'', p.id, ''name'', p.name, ''people'', p.people, ''price'', p.price, ''founders_only'', p.founders_only)');
  EXECUTE def;
END $$;

-- Public page: never founder or archived packages.
CREATE OR REPLACE FUNCTION public.public_packages()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.packages_on() THEN jsonb_build_object(
    'extra_price', (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'),
    'packages', coalesce((SELECT jsonb_agg(jsonb_build_object('name', p.name, 'people', p.people, 'price', p.price) ORDER BY p.people)
      FROM public.person_packages p WHERE p.active AND p.archived_at IS NULL AND NOT p.founders_only), '[]'::jsonb)) END;
$$;

-- Admin list: each package with whether it was ever bought or used (then it can only be archived).
CREATE OR REPLACE FUNCTION public.admin_person_packages()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object('on', public.packages_on(),
    'extra_price', (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'),
    'packages', coalesce((SELECT jsonb_agg(to_jsonb(p) || jsonb_build_object('used',
        EXISTS (SELECT 1 FROM public.company_credit_lots l WHERE l.package_id = p.id)
        OR EXISTS (SELECT 1 FROM public.person_extra_charges e WHERE e.package_id = p.id)) ORDER BY p.people, p.price)
      FROM public.person_packages p), '[]'::jsonb),
    'founders', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', f.company_id, 'name', c.name, 'until', f.until, 'note', f.note,
        'active', public.is_founder(f.company_id)) ORDER BY c.name)
      FROM public.company_founders f JOIN public.companies c ON c.id = f.company_id), '[]'::jsonb));
END $$;

DROP FUNCTION IF EXISTS public.admin_save_person_package(uuid, text, integer, numeric, boolean);
CREATE OR REPLACE FUNCTION public.admin_save_person_package(_id uuid, _name text, _people integer, _price numeric, _active boolean, _founders_only boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE out uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.person_packages (name, people, price, active, founders_only)
    VALUES (btrim(_name), _people, _price, coalesce(_active, true), coalesce(_founders_only, false)) RETURNING id INTO out;
  ELSE
    UPDATE public.person_packages SET name = btrim(_name), people = _people, price = _price, active = coalesce(_active, true),
      founders_only = coalesce(_founders_only, false) WHERE id = _id AND archived_at IS NULL RETURNING id INTO out;
    IF out IS NULL THEN RAISE EXCEPTION 'Pacote arquivado: restaure antes de editar.'; END IF;
  END IF;
  PERFORM public.write_audit('package_saved', 'package', out, jsonb_build_object('people', _people, 'price', _price, 'active', _active, 'founders_only', _founders_only));
  RETURN out;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_save_person_package(uuid, text, integer, numeric, boolean, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_person_package(uuid, text, integer, numeric, boolean, boolean) TO authenticated;

-- Delete only what was never bought or used; otherwise archive.
CREATE OR REPLACE FUNCTION public.admin_remove_person_package(_id uuid, _archive boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.person_packages WHERE id = _id) THEN RAISE EXCEPTION 'Pacote não encontrado'; END IF;
  used := EXISTS (SELECT 1 FROM public.company_credit_lots l WHERE l.package_id = _id)
       OR EXISTS (SELECT 1 FROM public.person_extra_charges e WHERE e.package_id = _id);
  IF _archive IS NULL THEN  -- restore
    UPDATE public.person_packages SET archived_at = NULL WHERE id = _id;
    PERFORM public.write_audit('package_restored', 'package', _id, '{}'::jsonb);
    RETURN 'restaurado';
  ELSIF NOT _archive AND NOT used THEN
    DELETE FROM public.person_packages WHERE id = _id;
    PERFORM public.write_audit('package_deleted', 'package', _id, '{}'::jsonb);
    RETURN 'excluido';
  ELSE
    UPDATE public.person_packages SET archived_at = now(), active = false WHERE id = _id;
    PERFORM public.write_audit('package_archived', 'package', _id, '{}'::jsonb);
    RETURN 'arquivado';
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_remove_person_package(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_person_package(uuid, boolean) TO authenticated;

-- Plans: same rule. A plan in use (a company on it or a request) is archived: hidden and not offered; companies on it keep it.
DROP FUNCTION IF EXISTS public.admin_plans();
CREATE OR REPLACE FUNCTION public.admin_plans()
RETURNS TABLE(id uuid, name text, kind text, price numeric, events_per_month integer, extra_event_price numeric, min_months integer, public boolean,
              active boolean, description text, companies bigint, unit text, archived_at timestamptz, used boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'seller'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT p.id, p.name, p.kind, p.price, p.events_per_month, p.extra_event_price, p.min_months, p.public, p.active, p.description,
    (SELECT count(*) FROM public.company_billing b WHERE b.plan_id = p.id), p.unit, p.archived_at,
    EXISTS (SELECT 1 FROM public.company_billing b WHERE b.plan_id = p.id) OR EXISTS (SELECT 1 FROM public.company_plan_requests r WHERE r.plan_id = p.id)
  FROM public.plans p
  WHERE p.archived_at IS NULL OR public.has_role(auth.uid(), 'admin'::public.app_role)
  ORDER BY p.archived_at NULLS FIRST, p.active DESC, p.kind, p.unit DESC, p.price;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_plans() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_remove_plan(_id uuid, _archive boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = _id) THEN RAISE EXCEPTION 'Plano não encontrado'; END IF;
  used := EXISTS (SELECT 1 FROM public.company_billing b WHERE b.plan_id = _id) OR EXISTS (SELECT 1 FROM public.company_plan_requests r WHERE r.plan_id = _id);
  IF _archive IS NULL THEN
    UPDATE public.plans SET archived_at = NULL WHERE id = _id;
    PERFORM public.write_audit('plan_restored', 'plan', _id, '{}'::jsonb);
    RETURN 'restaurado';
  ELSIF NOT _archive AND NOT used THEN
    DELETE FROM public.plans WHERE id = _id;
    PERFORM public.write_audit('plan_deleted', 'plan', _id, '{}'::jsonb);
    RETURN 'excluido';
  ELSE
    UPDATE public.plans SET archived_at = now(), active = false, public = false WHERE id = _id;
    PERFORM public.write_audit('plan_archived', 'plan', _id, '{}'::jsonb);
    RETURN 'arquivado';
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_remove_plan(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_plan(uuid, boolean) TO authenticated;

-- Founders: admin marks a company with an end date (or removes it). The owner is told once when it is turned on.
CREATE OR REPLACE FUNCTION public.admin_set_founder(_company uuid, _until date, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner uuid; was boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT owner_id INTO owner FROM public.companies WHERE id = _company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  IF _until IS NULL THEN
    DELETE FROM public.company_founders WHERE company_id = _company;
    PERFORM public.write_audit('founder_removed', 'company', _company, '{}'::jsonb);
    RETURN;
  END IF;
  IF _until < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data final já passou.'; END IF;
  was := public.is_founder(_company);
  INSERT INTO public.company_founders (company_id, until, note, created_by) VALUES (_company, _until, nullif(btrim(_note), ''), auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET until = excluded.until, note = excluded.note, updated_at = now();
  PERFORM public.write_audit('founder_set', 'company', _company, jsonb_build_object('until', _until));
  IF NOT was AND owner IS NOT NULL THEN
    PERFORM public.notify(owner, 'Sua empresa é Fundadora GiraJob',
      'Você tem preço de fundador nos pacotes de pessoas até ' || to_char(_until, 'DD/MM/YYYY') || '. Veja em Plano.',
      '/contratante/plano', NULL, false, '{}'::jsonb);
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_founder(uuid, date, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_founder(uuid, date, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
