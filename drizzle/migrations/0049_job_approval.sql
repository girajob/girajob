-- Job approval: a company's job only goes live after GiraJob approves it, unless admin marked the company as trusted
-- (companies.publish_trusted). While waiting it stays status 'draft' with approval 'pendente', so every existing
-- reader (RLS, showcase, map) already hides it. Approving publishes it and sends "vaga nova" to matching professionals.

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS publish_trusted boolean NOT NULL DEFAULT false;

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS approval text NOT NULL DEFAULT 'aprovada';
ALTER TABLE public.jobs ALTER COLUMN approval SET DEFAULT 'pendente';
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_approval_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_approval_check CHECK (approval IN ('pendente', 'aprovada', 'recusada'));
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS approval_note text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS reviewed_by uuid;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS announced_at timestamptz;
-- Jobs that were live before this migration count as approved and announced.
UPDATE public.jobs SET approval = 'aprovada', announced_at = coalesce(published_at, created_at) WHERE status <> 'draft' AND announced_at IS NULL;
CREATE INDEX IF NOT EXISTS jobs_approval_pending_idx ON public.jobs (submitted_at) WHERE approval = 'pendente' AND submitted_at IS NOT NULL;

-- Admin-only company fields: owners and sellers can edit their company, but not these.
CREATE OR REPLACE FUNCTION public.guard_company_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF (NEW.publish_trusted IS DISTINCT FROM OLD.publish_trusted
      OR NEW.blocked IS DISTINCT FROM OLD.blocked
      OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason)
     AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS companies_guard_admin_fields ON public.companies;
CREATE TRIGGER companies_guard_admin_fields BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.guard_company_admin_fields();

CREATE OR REPLACE FUNCTION public.guard_company_insert_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    NEW.publish_trusted := false; NEW.blocked := false; NEW.blocked_reason := NULL;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS companies_guard_insert_admin_fields ON public.companies;
CREATE TRIGGER companies_guard_insert_admin_fields BEFORE INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.guard_company_insert_admin_fields();

-- Runs before jobs_validate (triggers fire in name order), so a held job never gets published_at.
CREATE OR REPLACE FUNCTION public.jobs_review_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE allowed boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.approval = OLD.approval AND NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  allowed := public.has_role(auth.uid(), 'admin'::public.app_role)
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = NEW.company_id AND c.publish_trusted)
    OR (NEW.series_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.jobs o WHERE o.series_id = NEW.series_id AND o.id <> NEW.id AND o.approval = 'aprovada' AND o.status <> 'draft'));
  -- Only the gate or an admin turns a job into 'aprovada'.
  IF NEW.approval = 'aprovada' AND (TG_OP = 'INSERT' OR OLD.approval <> 'aprovada') AND NOT allowed THEN
    NEW.approval := 'pendente';
  END IF;
  IF NEW.status IN ('published', 'paused', 'filled') AND NEW.approval <> 'aprovada' THEN
    IF allowed THEN
      NEW.approval := 'aprovada';
      NEW.approval_note := NULL;
      NEW.reviewed_at := now();
    ELSE
      IF TG_OP = 'INSERT' OR OLD.approval <> 'pendente' OR OLD.submitted_at IS NULL THEN
        NEW.submitted_at := now();
      END IF;
      NEW.status := 'draft';
      NEW.approval := 'pendente';
      NEW.approval_note := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS jobs_review_gate ON public.jobs;
CREATE TRIGGER jobs_review_gate BEFORE INSERT OR UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_review_gate();

-- "Vaga nova perto de você" to approved professionals of the job's functions within 30 km (or the same city),
-- not yet in the job and free that day. Once per job (jobs.announced_at), at most 500 people.
CREATE OR REPLACE FUNCTION public.announce_job_internal(_job uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; p record; cats uuid[]; notified int := 0; day text; pay numeric; body text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job FOR UPDATE;
  IF NOT FOUND OR j.status <> 'published' OR j.approval <> 'aprovada' OR j.announced_at IS NOT NULL
     OR j.starts_at <= now() OR coalesce(j.is_demo, false) THEN
    RETURN 0;
  END IF;
  UPDATE public.jobs SET announced_at = now() WHERE id = j.id;
  SELECT array_agg(DISTINCT r.category_id) FILTER (WHERE r.category_id IS NOT NULL), min(nullif(r.pay_amount, 0))
    INTO cats, pay FROM public.job_roles r WHERE r.job_id = j.id;
  IF cats IS NULL AND j.category_id IS NOT NULL THEN cats := ARRAY[j.category_id]; END IF;
  IF cats IS NULL THEN RETURN 0; END IF;
  pay := coalesce(pay, nullif(j.pay_amount, 0));
  day := to_char(j.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM');
  body := j.title || ', ' || day || coalesce('. Diária a partir de R$ ' || replace(to_char(pay, 'FM999999990.00'), '.', ','), '') || '.';
  FOR p IN
    SELECT pr.id FROM public.profiles pr
    WHERE pr.account_type = 'professional' AND pr.status = 'approved'
      AND EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = pr.id AND m.category_id = ANY(cats))
      AND CASE
        WHEN j.approx_lat IS NOT NULL AND j.approx_lng IS NOT NULL AND pr.approx_lat IS NOT NULL AND pr.approx_lng IS NOT NULL THEN
          6371 * 2 * asin(sqrt(least(1, power(sin(radians((pr.approx_lat - j.approx_lat)::double precision) / 2), 2)
            + cos(radians(j.approx_lat::double precision)) * cos(radians(pr.approx_lat::double precision))
            * power(sin(radians((pr.approx_lng - j.approx_lng)::double precision) / 2), 2)))) <= 30
        ELSE lower(btrim(coalesce(pr.city, ''))) = lower(btrim(j.city))
          AND (pr.state IS NULL OR upper(btrim(pr.state)) = upper(btrim(j.state)))
      END
      AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.professional_id = pr.id AND a.status <> 'withdrawn')
      AND public.application_day_conflict(pr.id, j.id, NULL) IS NULL
    ORDER BY pr.created_at
    LIMIT 500
  LOOP
    PERFORM public.notify(p.id, 'Vaga nova perto de você', body, '/profissional/vagas/' || j.id, 'vagas_novas', false,
      jsonb_build_object('evento', j.title, 'data', day));
    notified := notified + 1;
  END LOOP;
  PERFORM public.write_audit('announce_job', 'job', j.id, jsonb_build_object('notified', notified));
  RETURN notified;
END $function$;
REVOKE EXECUTE ON FUNCTION public.announce_job_internal(uuid) FROM public, anon, authenticated;

-- Called by the job form after the roles are saved: announces a job that went live right away (trusted company).
CREATE OR REPLACE FUNCTION public.announce_job(_job uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN jsonb_build_object('approval', j.approval, 'notified', public.announce_job_internal(_job));
END $function$;
REVOKE EXECUTE ON FUNCTION public.announce_job(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.announce_job(uuid) TO authenticated;

-- Admin queue: jobs waiting for review, the closest event first among urgent ones (< 24 h), then by waiting time.
CREATE OR REPLACE FUNCTION public.admin_jobs_for_review()
RETURNS TABLE(
  job_id uuid, title text, company_id uuid, company_name text, company_jobs bigint, city text, state text, venue_name text,
  starts_at timestamptz, ends_at timestamptz, pay_amount numeric, positions integer, description text, requirements text,
  banner_url text, payer text, submitted_at timestamptz, roles jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, j.title, c.id, c.name,
    (SELECT count(*) FROM public.jobs o WHERE o.company_id = c.id AND o.approval = 'aprovada' AND o.status <> 'draft'),
    j.city, j.state, j.venue_name, j.starts_at, j.ends_at, j.pay_amount, j.positions, j.description, j.requirements,
    j.banner_url, j.payer::text, j.submitted_at,
    coalesce((SELECT jsonb_agg(jsonb_build_object('label', r.label, 'positions', r.positions, 'pay', r.pay_amount) ORDER BY r.label)
                FROM public.job_roles r WHERE r.job_id = j.id), '[]'::jsonb)
  FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
  WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()
  ORDER BY (j.starts_at < now() + interval '24 hours') DESC,
    CASE WHEN j.starts_at < now() + interval '24 hours' THEN j.starts_at END, j.submitted_at;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_jobs_for_review() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_jobs_for_review() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_job(_job uuid, _approve boolean, _reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; owner uuid; notified int := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = _job FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vaga não encontrada'; END IF;
  IF j.approval <> 'pendente' OR j.submitted_at IS NULL THEN RAISE EXCEPTION 'Esta vaga não está aguardando análise'; END IF;
  SELECT c.owner_id INTO owner FROM public.companies c WHERE c.id = j.company_id;
  IF _approve THEN
    IF j.starts_at <= now() THEN RAISE EXCEPTION 'O evento já começou: recuse e peça para a empresa criar outra data'; END IF;
    UPDATE public.jobs SET approval = 'aprovada', status = 'published', approval_note = NULL, reviewed_at = now(), reviewed_by = auth.uid()
      WHERE id = j.id;
    notified := public.announce_job_internal(j.id);
    PERFORM public.notify(owner, 'Vaga aprovada', j.title || ' já está no ar para os profissionais.', '/contratante/vagas/' || j.id, NULL, false, '{}'::jsonb);
  ELSE
    IF nullif(btrim(coalesce(_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Escreva o motivo da recusa'; END IF;
    UPDATE public.jobs SET approval = 'recusada', approval_note = btrim(_reason), reviewed_at = now(), reviewed_by = auth.uid()
      WHERE id = j.id;
    PERFORM public.notify(owner, 'Vaga não aprovada', j.title || ': ' || btrim(_reason) || ' Ajuste e envie de novo.', '/contratante/vagas/' || j.id, NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit(CASE WHEN _approve THEN 'job_approved' ELSE 'job_rejected' END, 'job', j.id,
    jsonb_build_object('reason', _reason, 'notified', notified));
  RETURN jsonb_build_object('notified', notified);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_review_job(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_job(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_company_trusted(_company uuid, _trusted boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.companies SET publish_trusted = _trusted WHERE id = _company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  PERFORM public.write_audit('company_publish_trusted', 'company', _company, jsonb_build_object('trusted', _trusted));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_set_company_trusted(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_company_trusted(uuid, boolean) TO authenticated;

-- Menu count for the queue.
CREATE OR REPLACE FUNCTION public.admin_nav_counts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'live', (SELECT count(*) FROM public.jobs j WHERE j.status IN ('published','filled','closed') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()),
    'incidents', (SELECT count(*) FROM public.incidents i WHERE i.kind = 'ocorrencia' AND (i.status = 'aberta' OR (i.status = 'aguarda_resposta' AND i.reply_deadline < now()))),
    'professionals', (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'professional' WHERE p.status = 'pending_verification'),
    'fee_people', (SELECT count(DISTINCT b.professional_id) FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
        WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro')
          AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL),
    'jobs_review', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()),
    'jobs_review_late', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()
        AND (j.submitted_at < now() - interval '12 hours' OR j.starts_at < now() + interval '24 hours')));
END $function$;
