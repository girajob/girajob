-- Acesso de equipe por evento: qualquer perfil (ex.: Portaria) pode valer só para eventos escolhidos, sem precisar
-- ser "gerente de área". O acesso termina sozinho 24 h depois do fim do último evento escolhido (scope_until).
ALTER TABLE public.company_members ADD COLUMN IF NOT EXISTS scope_until timestamptz;

-- Eventos do acesso: valem com ou sem funções escolhidas.
CREATE OR REPLACE FUNCTION public.member_scope_jobs(_company uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.owns_company(_company) OR public.has_role(auth.uid(), 'admin') THEN NULL
    ELSE (SELECT m.scope_jobs FROM public.company_members m
          WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo'
            AND m.scope_jobs IS NOT NULL AND cardinality(m.scope_jobs) > 0
          LIMIT 1)
  END
$function$;

-- Funções escolhidas, como gravadas (NULL = todas).
CREATE OR REPLACE FUNCTION public.member_scope_categories(_company uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.owns_company(_company) OR public.has_role(auth.uid(), 'admin') THEN NULL
    ELSE (SELECT m.scope_categories FROM public.company_members m
          WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo'
            AND m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0
          LIMIT 1)
  END
$function$;

-- "Tem limite?": não-NULL quando o acesso é limitado por função OU por evento. As listas que pulam o filtro com
-- "member_scope(...) IS NULL" passam a filtrar também o acesso só por evento. Só por evento devolve todas as funções.
CREATE OR REPLACE FUNCTION public.member_scope(_company uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.owns_company(_company) OR public.has_role(auth.uid(), 'admin') THEN NULL
    ELSE coalesce(public.member_scope_categories(_company),
                  CASE WHEN public.member_scope_jobs(_company) IS NOT NULL
                       THEN (SELECT coalesce(array_agg(pc.id), '{}') FROM public.professional_categories pc) END)
  END
$function$;

CREATE OR REPLACE FUNCTION public.scope_role_ok(_company uuid, _role uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT (sc IS NULL AND sj IS NULL) OR EXISTS (
    SELECT 1 FROM public.job_roles r
    WHERE r.id = _role AND (sc IS NULL OR r.category_id = ANY (sc)) AND (sj IS NULL OR r.job_id = ANY (sj)))
  FROM (SELECT public.member_scope_categories(_company) AS sc, public.member_scope_jobs(_company) AS sj) x
$function$;

-- Acesso vencido não vale mais (o dono continua sempre).
CREATE OR REPLACE FUNCTION public.company_can(_company uuid, _perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.owns_company(_company) OR EXISTS (
    SELECT 1 FROM public.company_members m
    WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo' AND _perm = ANY (m.perms)
      AND (m.scope_until IS NULL OR m.scope_until > now()))
$function$;

DROP FUNCTION IF EXISTS public.set_member_scope(uuid, uuid[], uuid[]);
CREATE FUNCTION public.set_member_scope(_member uuid, _categories uuid[], _jobs uuid[] DEFAULT NULL, _auto_end boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE m public.company_members; v uuid[]; vj uuid[]; until timestamptz;
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  v := CASE WHEN _categories IS NULL OR cardinality(_categories) = 0 THEN NULL ELSE _categories END;
  vj := CASE WHEN _jobs IS NULL OR cardinality(_jobs) = 0 THEN NULL ELSE _jobs END;
  IF v IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(v) c WHERE NOT EXISTS (SELECT 1 FROM public.professional_categories pc WHERE pc.id = c)) THEN
    RAISE EXCEPTION 'Função não encontrada';
  END IF;
  IF vj IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(vj) x WHERE NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = x AND j.company_id = m.company_id)) THEN
    RAISE EXCEPTION 'Evento não encontrado';
  END IF;
  IF vj IS NOT NULL AND coalesce(_auto_end, true) THEN
    SELECT max(j.ends_at) + interval '24 hours' INTO until FROM public.jobs j WHERE j.id = ANY (vj);
  END IF;
  UPDATE public.company_members
     SET scope_categories = v, scope_jobs = vj, scope_until = until,
         perms = CASE WHEN v IS NULL THEN perms ELSE array_remove(perms, 'financeiro') END
   WHERE id = _member;
  PERFORM public.write_audit('member_scope', 'company_member', _member, jsonb_build_object('categories', v, 'jobs', vj, 'until', until));
END $function$;
REVOKE ALL ON FUNCTION public.set_member_scope(uuid, uuid[], uuid[], boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_member_scope(uuid, uuid[], uuid[], boolean) TO authenticated;

DROP FUNCTION IF EXISTS public.company_member_scopes();
CREATE FUNCTION public.company_member_scopes()
RETURNS TABLE(member_id uuid, categories uuid[], jobs uuid[], until timestamptz, job_titles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.id, m.scope_categories, m.scope_jobs, m.scope_until,
    (SELECT array_agg(j.title ORDER BY j.starts_at) FROM public.jobs j WHERE j.id = ANY (m.scope_jobs))
  FROM public.company_members m
  JOIN public.companies c ON c.id = m.company_id
  WHERE c.owner_id = auth.uid() AND m.status <> 'removido'
$function$;
REVOKE ALL ON FUNCTION public.company_member_scopes() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_member_scopes() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_member_scope()
RETURNS TABLE(company_id uuid, categories uuid[], names text[], jobs uuid[], job_titles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.company_id, m.scope_categories,
    (SELECT array_agg(pc.name ORDER BY pc.name) FROM public.professional_categories pc WHERE pc.id = ANY (m.scope_categories)),
    m.scope_jobs,
    (SELECT array_agg(j.title ORDER BY j.starts_at) FROM public.jobs j WHERE j.id = ANY (m.scope_jobs))
  FROM public.company_members m
  WHERE m.user_id = auth.uid() AND m.status = 'ativo'
    AND ((m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0) OR (m.scope_jobs IS NOT NULL AND cardinality(m.scope_jobs) > 0))
$function$;

-- Aviso de atraso: quem tem acesso só a alguns eventos recebe só desses.
DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('public.process_late_checkins'::regproc);
  IF position('AND (m.scope_categories IS NULL OR (' in def) = 0 THEN RAISE EXCEPTION 'process_late_checkins: trecho não encontrado'; END IF;
  def := replace(def,
'      AND (m.scope_categories IS NULL OR (
            EXISTS (SELECT 1 FROM public.job_roles r WHERE r.id = b.job_role_id AND r.category_id = ANY(m.scope_categories))
            AND (m.scope_jobs IS NULL OR b.job_id = ANY(m.scope_jobs))));',
'      AND (m.scope_until IS NULL OR m.scope_until > now())
      AND (m.scope_jobs IS NULL OR b.job_id = ANY(m.scope_jobs))
      AND (m.scope_categories IS NULL OR
            EXISTS (SELECT 1 FROM public.job_roles r WHERE r.id = b.job_role_id AND r.category_id = ANY(m.scope_categories)));');
  IF position('m.scope_until IS NULL OR m.scope_until > now()' in def) = 0 THEN RAISE EXCEPTION 'process_late_checkins: troca não aplicada'; END IF;
  EXECUTE def;
END $$;
