-- Company sign-up approval: a new company can fill its data and keep drafts, but publishes nothing until GiraJob approves it.
-- Companies registered by a seller and those that existed before this migration are approved.

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS approval text NOT NULL DEFAULT 'aprovada';
ALTER TABLE public.companies ALTER COLUMN approval SET DEFAULT 'pendente';
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_approval_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_approval_check CHECK (approval IN ('pendente', 'aprovada', 'recusada'));
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS approval_note text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS reviewed_by uuid;

CREATE OR REPLACE FUNCTION public.guard_company_insert_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    NEW.publish_trusted := false; NEW.blocked := false; NEW.blocked_reason := NULL;
    NEW.approval_note := NULL; NEW.reviewed_at := NULL; NEW.reviewed_by := NULL;
    IF NEW.seller_id IS NOT NULL AND NEW.seller_id = auth.uid() AND public.has_role(auth.uid(), 'seller'::public.app_role) THEN
      NEW.approval := 'aprovada'; NEW.reviewed_at := now(); NEW.reviewed_by := auth.uid();
    ELSE
      NEW.approval := 'pendente';
    END IF;
  ELSIF NEW.approval IS NULL OR NEW.approval = 'pendente' THEN
    NEW.approval := coalesce(NEW.approval, 'pendente');
  END IF;
  IF NEW.approval = 'pendente' THEN NEW.submitted_at := now(); END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_company_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.publish_trusted IS DISTINCT FROM OLD.publish_trusted
       OR NEW.blocked IS DISTINCT FROM OLD.blocked
       OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason
       OR NEW.approval IS DISTINCT FROM OLD.approval
       OR NEW.approval_note IS DISTINCT FROM OLD.approval_note
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
      RAISE EXCEPTION 'Sem permissão';
    END IF;
    -- Editing a refused sign-up sends it back to the queue.
    IF OLD.approval = 'recusada' THEN
      NEW.approval := 'pendente'; NEW.submitted_at := now();
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- Publishing needs an approved company (admin acts anyway).
CREATE OR REPLACE FUNCTION public.guard_blocked_company()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.companies;
BEGIN
  IF NEW.status IN ('published', 'paused', 'filled') THEN
    SELECT * INTO c FROM public.companies WHERE id = NEW.company_id;
    IF c.blocked THEN RAISE EXCEPTION 'company_blocked'; END IF;
    IF c.approval <> 'aprovada' AND (TG_OP = 'INSERT' OR OLD.status = 'draft')
       AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
      RAISE EXCEPTION 'Seu cadastro ainda está em análise pela GiraJob. Você pode salvar a vaga como rascunho e publicar assim que for aprovado.';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.admin_companies_for_review()
RETURNS TABLE(company_id uuid, name text, document text, phone text, city text, state text, address text, description text,
  owner_name text, owner_email text, owner_phone text, submitted_at timestamptz, created_at timestamptz, drafts bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT c.id, c.name, c.document, c.phone, c.city, c.state,
    nullif(concat_ws(', ', nullif(concat_ws(' ', c.address_line, c.address_number), ''), c.address_complement, c.address_district, c.postal_code), ''),
    c.description, p.full_name, u.email::text, p.phone, coalesce(c.submitted_at, c.created_at), c.created_at,
    (SELECT count(*) FROM public.jobs j WHERE j.company_id = c.id)
  FROM public.companies c
  LEFT JOIN public.profiles p ON p.id = c.owner_id
  LEFT JOIN auth.users u ON u.id = c.owner_id
  WHERE c.approval = 'pendente'
  ORDER BY coalesce(c.submitted_at, c.created_at);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_companies_for_review() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_companies_for_review() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_company(_company uuid, _approve boolean, _reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.companies;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO c FROM public.companies WHERE id = _company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  IF NOT _approve AND nullif(btrim(coalesce(_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Escreva o motivo da recusa'; END IF;
  UPDATE public.companies SET approval = CASE WHEN _approve THEN 'aprovada' ELSE 'recusada' END,
    approval_note = CASE WHEN _approve THEN NULL ELSE btrim(_reason) END, reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = c.id;
  IF _approve THEN
    PERFORM public.notify(c.owner_id, 'Cadastro aprovado', c.name || ' já pode publicar vagas na GiraJob.', '/contratante', NULL, false, '{}'::jsonb);
  ELSE
    PERFORM public.notify(c.owner_id, 'Cadastro não aprovado', btrim(_reason) || ' Corrija os dados da empresa para enviar de novo.', '/contratante/empresa', NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit(CASE WHEN _approve THEN 'company_approved' ELSE 'company_rejected' END, 'company', c.id, jsonb_build_object('reason', _reason));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_review_company(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_company(uuid, boolean, text) TO authenticated;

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
        AND (j.submitted_at < now() - interval '12 hours' OR j.starts_at < now() + interval '24 hours')),
    'companies_review', (SELECT count(*) FROM public.companies c WHERE c.approval = 'pendente'));
END $function$;
