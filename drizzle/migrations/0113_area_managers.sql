-- Area managers: a team member limited to some functions (e.g. "gerente de caixa" = only Caixa).
--   company_members.scope_categories: NULL = every function (as before); a list = only those functions.
--   A limited member sees and acts only on applications/bookings of roles of those functions:
--   lists are filtered (wrappers below) and writes outside the area are refused (triggers below).
--   A limited member never creates or edits jobs/roles and has no 'financeiro'.

ALTER TABLE public.company_members ADD COLUMN IF NOT EXISTS scope_categories uuid[];

-- NULL = sees everything (owner, admin, unlimited member, or not a member at all: other checks decide).
CREATE OR REPLACE FUNCTION public.member_scope(_company uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.owns_company(_company) OR public.has_role(auth.uid(), 'admin') THEN NULL
    ELSE (SELECT m.scope_categories FROM public.company_members m
          WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo'
            AND m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0
          LIMIT 1)
  END
$$;

CREATE OR REPLACE FUNCTION public.scope_role_ok(_company uuid, _role uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT s IS NULL OR EXISTS (SELECT 1 FROM public.job_roles r WHERE r.id = _role AND r.category_id = ANY (s))
  FROM (SELECT public.member_scope(_company) AS s) x
$$;

CREATE OR REPLACE FUNCTION public.scope_job_company(_job uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT company_id FROM public.jobs WHERE id = _job
$$;

-- Owner sets the area of a member (NULL or empty = every function).
CREATE OR REPLACE FUNCTION public.set_member_scope(_member uuid, _categories uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members; v uuid[];
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  v := CASE WHEN _categories IS NULL OR cardinality(_categories) = 0 THEN NULL ELSE _categories END;
  IF v IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(v) c WHERE NOT EXISTS (SELECT 1 FROM public.professional_categories pc WHERE pc.id = c)) THEN
    RAISE EXCEPTION 'Função não encontrada';
  END IF;
  UPDATE public.company_members
     SET scope_categories = v,
         perms = CASE WHEN v IS NULL THEN perms ELSE array_remove(perms, 'financeiro') END
   WHERE id = _member;
  PERFORM public.write_audit('member_scope', 'company_member', _member, jsonb_build_object('categories', v));
END $$;

-- Limited members never get 'financeiro' back through other edits.
CREATE OR REPLACE FUNCTION public.company_members_scope_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.scope_categories IS NOT NULL AND cardinality(NEW.scope_categories) > 0 THEN
    NEW.perms := array_remove(NEW.perms, 'financeiro');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS company_members_scope_guard ON public.company_members;
CREATE TRIGGER company_members_scope_guard BEFORE INSERT OR UPDATE ON public.company_members
  FOR EACH ROW EXECUTE FUNCTION public.company_members_scope_guard();

-- ---------- writes outside the area are refused ----------
CREATE OR REPLACE FUNCTION public.area_guard_role_rows()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_company uuid; v_role uuid;
BEGIN
  IF TG_TABLE_NAME = 'applications' THEN
    v_company := public.scope_job_company(NEW.job_id); v_role := NEW.job_role_id;
  ELSIF TG_TABLE_NAME = 'bookings' THEN
    v_company := NEW.company_id; v_role := NEW.job_role_id;
  ELSE -- checkins
    SELECT b.company_id, b.job_role_id INTO v_company, v_role FROM public.bookings b WHERE b.id = NEW.booking_id;
  END IF;
  -- Workers acting on their own rows are not members of the company: member_scope is NULL for them.
  IF NOT public.scope_role_ok(v_company, v_role) THEN
    RAISE EXCEPTION 'Esta pessoa é de outra função: fora da sua área' USING DETAIL = 'fora_da_area_gerente';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS applications_area_guard ON public.applications;
CREATE TRIGGER applications_area_guard BEFORE UPDATE ON public.applications FOR EACH ROW EXECUTE FUNCTION public.area_guard_role_rows();
DROP TRIGGER IF EXISTS bookings_area_guard ON public.bookings;
CREATE TRIGGER bookings_area_guard BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.area_guard_role_rows();
DROP TRIGGER IF EXISTS checkins_area_guard ON public.checkins;
CREATE TRIGGER checkins_area_guard BEFORE INSERT ON public.checkins FOR EACH ROW EXECUTE FUNCTION public.area_guard_role_rows();

CREATE OR REPLACE FUNCTION public.area_guard_jobs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_company uuid;
BEGIN
  IF TG_TABLE_NAME = 'jobs' THEN v_company := coalesce(NEW.company_id, OLD.company_id);
  ELSE v_company := public.scope_job_company(coalesce(NEW.job_id, OLD.job_id)); END IF;
  IF public.member_scope(v_company) IS NOT NULL THEN
    -- Hiring the last person (job 'filled') or dismissing someone (job reopens) changes the job by itself: allowed.
    IF TG_TABLE_NAME = 'jobs' AND TG_OP = 'UPDATE' AND NEW.status IN ('published', 'filled') AND OLD.status IN ('published', 'filled')
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_each(to_jsonb(NEW)) n
         WHERE n.key NOT IN ('status', 'updated_at', 'announced_at') AND n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Gerente de área não cria nem altera a vaga. Peça ao responsável da empresa.' USING DETAIL = 'gerente_nao_edita_vaga';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS jobs_area_guard ON public.jobs;
CREATE TRIGGER jobs_area_guard BEFORE INSERT OR UPDATE OR DELETE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.area_guard_jobs();
DROP TRIGGER IF EXISTS job_roles_area_guard ON public.job_roles;
CREATE TRIGGER job_roles_area_guard BEFORE INSERT OR UPDATE OR DELETE ON public.job_roles FOR EACH ROW EXECUTE FUNCTION public.area_guard_jobs();

-- Company-side reviews of people outside the area.
CREATE OR REPLACE FUNCTION public.reviews_area_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = NEW.booking_id;
  IF FOUND AND NEW.reviewee_id = b.professional_id AND NOT public.scope_role_ok(b.company_id, b.job_role_id) THEN
    RAISE EXCEPTION 'Esta pessoa é de outra função: fora da sua área' USING DETAIL = 'fora_da_area_gerente';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS reviews_area_guard ON public.reviews;
CREATE TRIGGER reviews_area_guard BEFORE INSERT ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.reviews_area_guard();

-- ---------- lists show only the area ----------
-- Each list keeps its name and arguments: the original is renamed <name>__all (callable only internally)
-- and the new <name> returns the same rows filtered by the caller's area.
DO $do$
DECLARE
  r record; args text; res text; call text; filt text; f text;
  lists text[][] := ARRAY[
    ['job_applicants', 'EXISTS (SELECT 1 FROM public.applications a WHERE a.id = x.application_id AND public.scope_role_ok(c.company_id, a.job_role_id))'],
    ['job_pipeline', 'EXISTS (SELECT 1 FROM public.applications a WHERE a.id = x.application_id AND public.scope_role_ok(c.company_id, a.job_role_id))'],
    ['job_checkin_board', 'public.scope_role_ok(c.company_id, x.job_role_id)'],
    ['portaria_board', 'EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = x.booking_id AND public.scope_role_ok(c.company_id, b.job_role_id))'],
    ['portaria_identify', 'EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = x.booking_id AND public.scope_role_ok(c.company_id, b.job_role_id))'],
    ['attendance_list', 'public.scope_role_ok(c.company_id, x.job_role_id)'],
    ['job_review_board', 'EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = x.booking_id AND public.scope_role_ok(c.company_id, b.job_role_id))'],
    ['job_confirmations', 'public.scope_role_ok(c.company_id, x.job_role_id)'],
    ['job_applicant_track_record', 'EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = _job AND a.professional_id = x.professional_id AND public.scope_role_ok(c.company_id, a.job_role_id))']
  ];
BEGIN
  FOR i IN 1 .. array_length(lists, 1) LOOP
    f := lists[i][1]; filt := lists[i][2];
    SELECT p.oid, pg_get_function_arguments(p.oid) AS a, pg_get_function_identity_arguments(p.oid) AS ia, pg_get_function_result(p.oid) AS rs
      INTO r FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = f;
    IF r IS NULL THEN RAISE EXCEPTION '% not found', f; END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = f || '__all') THEN
      RAISE EXCEPTION '% already wrapped', f;
    END IF;
    -- names of the arguments, in order, to pass them on
    SELECT string_agg(split_part(btrim(x), ' ', 1), ', ' ORDER BY o) INTO call
      FROM unnest(string_to_array(r.ia, ',')) WITH ORDINALITY AS t(x, o);
    EXECUTE format('ALTER FUNCTION public.%I(%s) RENAME TO %I', f, r.ia, f || '__all');
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', f || '__all', r.ia);
    EXECUTE format($f$CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $b$
      SELECT x.* FROM public.%I(%s) x CROSS JOIN (SELECT public.scope_job_company(_job) AS company_id) c
      WHERE public.member_scope(c.company_id) IS NULL OR %s
    $b$$f$, f, r.a, r.rs, f || '__all', call, filt);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon', f, r.ia);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', f, r.ia);
  END LOOP;
END $do$;

-- Gate events list: a limited member sees only events with roles of the area.
DO $do$
DECLARE r record;
BEGIN
  SELECT pg_get_function_result(p.oid) AS rs INTO r FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'portaria_events';
  ALTER FUNCTION public.portaria_events() RENAME TO portaria_events__all;
  REVOKE ALL ON FUNCTION public.portaria_events__all() FROM PUBLIC, anon, authenticated;
  EXECUTE format($f$CREATE FUNCTION public.portaria_events() RETURNS %s LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $b$
    SELECT x.* FROM public.portaria_events__all() x
    WHERE public.member_scope(public.scope_job_company(x.job_id)) IS NULL
       OR EXISTS (SELECT 1 FROM public.job_roles r WHERE r.job_id = x.job_id AND public.scope_role_ok(public.scope_job_company(x.job_id), r.id))
  $b$$f$, r.rs);
  REVOKE ALL ON FUNCTION public.portaria_events() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.portaria_events() TO authenticated;
END $do$;

-- The member's own area (portal: hide job editing, show "Sua área: Caixa").
CREATE OR REPLACE FUNCTION public.my_member_scope()
RETURNS TABLE(company_id uuid, categories uuid[], names text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.company_id, m.scope_categories,
    (SELECT array_agg(pc.name ORDER BY pc.name) FROM public.professional_categories pc WHERE pc.id = ANY (m.scope_categories))
  FROM public.company_members m
  WHERE m.user_id = auth.uid() AND m.status = 'ativo' AND m.scope_categories IS NOT NULL AND cardinality(m.scope_categories) > 0
$$;

REVOKE ALL ON FUNCTION public.member_scope(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.scope_role_ok(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.scope_job_company(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_member_scope(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_member_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_scope(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_member_scope() TO authenticated;

-- Owner: the area of each member (Acessos page).
CREATE OR REPLACE FUNCTION public.company_member_scopes()
RETURNS TABLE(member_id uuid, categories uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.id, m.scope_categories FROM public.company_members m
  JOIN public.companies c ON c.id = m.company_id
  WHERE c.owner_id = auth.uid() AND m.status <> 'removido'
$$;
REVOKE ALL ON FUNCTION public.company_member_scopes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_member_scopes() TO authenticated;
