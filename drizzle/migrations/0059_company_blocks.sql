-- "Não trabalhar mais com esta pessoa": a company hides its jobs from one professional, who is not told.
-- Effects (jobs the person already worked stay visible in their history): jobs of that company leave the professional's lists, map and public page; no applications, invites or
-- job notices from it; the person leaves the company's favorites and teams; pending applications to future jobs are refused.

CREATE TABLE IF NOT EXISTS public.company_blocked_professionals (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, professional_id)
);
CREATE INDEX IF NOT EXISTS company_blocked_professionals_pro_idx ON public.company_blocked_professionals (professional_id);
ALTER TABLE public.company_blocked_professionals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_blocked_professionals FROM anon, authenticated;

-- True when the signed-in professional was blocked by this company.
CREATE OR REPLACE FUNCTION public.blocked_by_company(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT auth.uid() IS NOT NULL AND EXISTS (
  SELECT 1 FROM public.company_blocked_professionals x WHERE x.company_id = _company AND x.professional_id = auth.uid()) $$;
GRANT EXECUTE ON FUNCTION public.blocked_by_company(uuid) TO authenticated;

ALTER POLICY "visible jobs" ON public.jobs
  USING (((status <> 'draft'::job_status) AND (NOT public.blocked_by_company(company_id)
      OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = jobs.id AND b.professional_id = auth.uid())))
    OR public.company_member_any(company_id) OR public.has_role(auth.uid(), 'admin'::app_role));

CREATE OR REPLACE FUNCTION public.jobs_in_area(_min_lat numeric, _max_lat numeric, _min_lng numeric, _max_lng numeric)
RETURNS TABLE(id uuid, title text, venue_name text, company_name text, city text, state text, starts_at timestamptz, ends_at timestamptz,
  pay_amount numeric, category_id uuid, category_name text, approx_lat numeric, approx_lng numeric, roles jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select j.id, j.title, j.venue_name, c.name, j.city, j.state, j.starts_at, j.ends_at, j.pay_amount,
         j.category_id, pc.name, j.approx_lat, j.approx_lng,
         coalesce((
           select jsonb_agg(jsonb_build_object('label', r.label, 'category_id', r.category_id, 'pay_amount', r.pay_amount) order by r.created_at)
           from public.job_roles r where r.job_id = j.id
         ), '[]'::jsonb)
  from public.jobs j
  join public.companies c on c.id = j.company_id
  left join public.professional_categories pc on pc.id = j.category_id
  where auth.uid() is not null
    and j.status = 'published'
    and j.starts_at > now()
    and j.approx_lat between _min_lat and _max_lat
    and j.approx_lng between _min_lng and _max_lng
    and not public.blocked_by_company(j.company_id)
  order by j.starts_at
  limit 300
$function$;

CREATE OR REPLACE FUNCTION public.public_job(_job uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; c public.companies;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR j.status NOT IN ('published', 'filled') OR j.approval <> 'aprovada' OR coalesce(j.is_demo, false)
     OR public.blocked_by_company(j.company_id) THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.companies WHERE id = j.company_id;
  RETURN jsonb_build_object(
    'id', j.id, 'title', j.title, 'company', c.name, 'logo_url', c.logo_url, 'venue_name', j.venue_name,
    'city', j.city, 'state', j.state, 'starts_at', j.starts_at, 'ends_at', j.ends_at, 'pay_amount', j.pay_amount,
    'description', j.description, 'requirements', j.requirements, 'benefits', j.benefits,
    'open', j.status = 'published' AND j.starts_at > now() AND (j.application_deadline IS NULL OR j.application_deadline > now()),
    'roles', coalesce((SELECT jsonb_agg(jsonb_build_object('label', r.label, 'pay', r.pay_amount, 'positions', r.positions,
        'filled', (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = r.id AND b.status <> 'cancelled')) ORDER BY r.pay_amount DESC)
      FROM public.job_roles r WHERE r.job_id = j.id), '[]'::jsonb));
END $function$;

-- No applications to a company that blocked the person (same neutral words as a job that is gone).
CREATE OR REPLACE FUNCTION public.guard_company_block_application()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.company_blocked_professionals x JOIN public.jobs j ON j.company_id = x.company_id
             WHERE j.id = NEW.job_id AND x.professional_id = NEW.professional_id) THEN
    RAISE EXCEPTION 'Esta vaga não está mais disponível';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS applications_company_block ON public.applications;
CREATE TRIGGER applications_company_block BEFORE INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_company_block_application();

-- Job notices (new jobs, invites, referrals) about a company that blocked the person are dropped silently.
CREATE OR REPLACE FUNCTION public.drop_blocked_job_notices()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE jid uuid;
BEGIN
  IF NEW.kind IN ('vagas_novas', 'convite', 'chamado_reserva') AND NEW.link ~ '^/profissional/vagas/[0-9a-f-]{36}' THEN
    jid := substring(NEW.link from '^/profissional/vagas/([0-9a-f-]{36})')::uuid;
    IF EXISTS (SELECT 1 FROM public.company_blocked_professionals x JOIN public.jobs j ON j.company_id = x.company_id
               WHERE j.id = jid AND x.professional_id = NEW.user_id) THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS notifications_drop_blocked ON public.notifications;
CREATE TRIGGER notifications_drop_blocked BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.drop_blocked_job_notices();

CREATE OR REPLACE FUNCTION public.block_professional(_company uuid, _pro uuid, _reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE refused int := 0; upcoming int := 0;
BEGIN
  IF NOT (public.company_can(_company, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id WHERE j.company_id = _company AND a.professional_id = _pro) THEN
    RAISE EXCEPTION 'Só dá para bloquear quem já se candidatou a uma vaga sua';
  END IF;
  INSERT INTO public.company_blocked_professionals (company_id, professional_id, reason, created_by)
  VALUES (_company, _pro, nullif(left(btrim(coalesce(_reason, '')), 500), ''), auth.uid())
  ON CONFLICT (company_id, professional_id) DO UPDATE SET reason = EXCLUDED.reason;
  DELETE FROM public.company_favorites WHERE company_id = _company AND professional_id = _pro;
  DELETE FROM public.company_team_members m USING public.company_teams t WHERE t.id = m.team_id AND t.company_id = _company AND m.professional_id = _pro;
  DELETE FROM public.waitlist w USING public.jobs j WHERE j.id = w.job_id AND j.company_id = _company AND w.professional_id = _pro AND w.status IN ('aguardando', 'chamado');
  UPDATE public.applications a SET status = 'rejected' FROM public.jobs j
    WHERE j.id = a.job_id AND j.company_id = _company AND a.professional_id = _pro AND a.status IN ('applied', 'in_review', 'approved') AND j.starts_at > now();
  GET DIAGNOSTICS refused = ROW_COUNT;
  SELECT count(*) INTO upcoming FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = _pro AND b.status = 'confirmed' AND b.starts_at > now();
  PERFORM public.write_audit('professional_blocked', 'company', _company, jsonb_build_object('professional', _pro, 'reason', _reason));
  RETURN jsonb_build_object('refused', refused, 'upcoming', upcoming);
END $function$;
REVOKE EXECUTE ON FUNCTION public.block_professional(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.block_professional(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.unblock_professional(_company uuid, _pro uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.company_can(_company, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  DELETE FROM public.company_blocked_professionals WHERE company_id = _company AND professional_id = _pro;
  PERFORM public.write_audit('professional_unblocked', 'company', _company, jsonb_build_object('professional', _pro));
END $function$;
REVOKE EXECUTE ON FUNCTION public.unblock_professional(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.unblock_professional(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.company_blocked_list(_company uuid)
RETURNS TABLE(professional_id uuid, full_name text, reason text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.company_can(_company, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT x.professional_id, p.full_name, x.reason, x.created_at
    FROM public.company_blocked_professionals x JOIN public.profiles p ON p.id = x.professional_id
    WHERE x.company_id = _company ORDER BY x.created_at DESC;
END $function$;
REVOKE EXECUTE ON FUNCTION public.company_blocked_list(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_blocked_list(uuid) TO authenticated;
