-- Area managers can also be limited to some events (e.g. "gerente de caixa do Réveillon").
--   company_members.scope_jobs: NULL = every event; a list = only those events. Functions stay required to limit.
--   scope_role_ok now also checks the event, so every list and guard of 0113 follows.

ALTER TABLE public.company_members ADD COLUMN IF NOT EXISTS scope_jobs uuid[];

CREATE OR REPLACE FUNCTION public.member_scope_jobs(_company uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.owns_company(_company) OR public.has_role(auth.uid(), 'admin') THEN NULL
    ELSE (SELECT m.scope_jobs FROM public.company_members m
          WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo'
            AND m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0
            AND m.scope_jobs IS NOT NULL AND cardinality(m.scope_jobs) > 0
          LIMIT 1)
  END
$$;

CREATE OR REPLACE FUNCTION public.scope_role_ok(_company uuid, _role uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT s IS NULL OR EXISTS (
    SELECT 1 FROM public.job_roles r
    WHERE r.id = _role AND r.category_id = ANY (s) AND (sj IS NULL OR r.job_id = ANY (sj)))
  FROM (SELECT public.member_scope(_company) AS s, public.member_scope_jobs(_company) AS sj) x
$$;

DROP FUNCTION IF EXISTS public.set_member_scope(uuid, uuid[]);
CREATE FUNCTION public.set_member_scope(_member uuid, _categories uuid[], _jobs uuid[] DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members; v uuid[]; vj uuid[];
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  v := CASE WHEN _categories IS NULL OR cardinality(_categories) = 0 THEN NULL ELSE _categories END;
  vj := CASE WHEN v IS NULL OR _jobs IS NULL OR cardinality(_jobs) = 0 THEN NULL ELSE _jobs END;
  IF v IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(v) c WHERE NOT EXISTS (SELECT 1 FROM public.professional_categories pc WHERE pc.id = c)) THEN
    RAISE EXCEPTION 'Função não encontrada';
  END IF;
  IF vj IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(vj) x WHERE NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = x AND j.company_id = m.company_id)) THEN
    RAISE EXCEPTION 'Evento não encontrado';
  END IF;
  UPDATE public.company_members
     SET scope_categories = v, scope_jobs = vj,
         perms = CASE WHEN v IS NULL THEN perms ELSE array_remove(perms, 'financeiro') END
   WHERE id = _member;
  PERFORM public.write_audit('member_scope', 'company_member', _member, jsonb_build_object('categories', v, 'jobs', vj));
END $$;

DROP FUNCTION IF EXISTS public.company_member_scopes();
CREATE FUNCTION public.company_member_scopes()
RETURNS TABLE(member_id uuid, categories uuid[], jobs uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.id, m.scope_categories, m.scope_jobs FROM public.company_members m
  JOIN public.companies c ON c.id = m.company_id
  WHERE c.owner_id = auth.uid() AND m.status <> 'removido'
$$;

DROP FUNCTION IF EXISTS public.my_member_scope();
CREATE FUNCTION public.my_member_scope()
RETURNS TABLE(company_id uuid, categories uuid[], names text[], jobs uuid[], job_titles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.company_id, m.scope_categories,
    (SELECT array_agg(pc.name ORDER BY pc.name) FROM public.professional_categories pc WHERE pc.id = ANY (m.scope_categories)),
    m.scope_jobs,
    (SELECT array_agg(j.title ORDER BY j.starts_at) FROM public.jobs j WHERE j.id = ANY (m.scope_jobs))
  FROM public.company_members m
  WHERE m.user_id = auth.uid() AND m.status = 'ativo' AND m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0
$$;

-- Owner, Acessos page: events still open and the functions used in each (to pick the area from what exists).
CREATE OR REPLACE FUNCTION public.company_area_options()
RETURNS TABLE(job_id uuid, title text, starts_at timestamptz, open boolean, category_id uuid, category text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT j.id, j.title, j.starts_at, j.status IN ('published', 'filled', 'draft', 'paused') AND j.ends_at > now(), r.category_id, pc.name
  FROM public.jobs j
  JOIN public.companies c ON c.id = j.company_id AND c.owner_id = auth.uid()
  JOIN public.job_roles r ON r.job_id = j.id
  JOIN public.professional_categories pc ON pc.id = r.category_id
  WHERE j.starts_at > now() - interval '180 days'
  GROUP BY j.id, r.category_id, pc.name
  ORDER BY j.starts_at, pc.name
$$;

REVOKE ALL ON FUNCTION public.member_scope_jobs(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_member_scope(uuid, uuid[], uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_member_scopes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_member_scope() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_area_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_scope(uuid, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_member_scopes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_member_scope() TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_area_options() TO authenticated;
