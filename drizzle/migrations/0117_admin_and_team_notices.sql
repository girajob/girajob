-- More notices (each one also goes to the phone as push where the person turned notices on):
--   Admins: new company waiting approval ('admin_empresa'), job waiting review or published ('admin_vaga'),
--           worker sign-up waiting approval ('admin_cadastro').
--   Company: "Nova candidatura" now has kind 'nova_candidatura' and also reaches active team members with
--           'vagas' whose area covers the role (the owner keeps receiving it as before).

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IS NULL OR kind = ANY (ARRAY[
  'contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia',
  'empresa_atraso','ocorrencia','pagamento','nova_candidatura','admin_empresa','admin_vaga','admin_cadastro']));
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_kind_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind = ANY (ARRAY[
  'contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia',
  'empresa_atraso','ocorrencia','pagamento','nova_candidatura','admin_empresa','admin_vaga','admin_cadastro']));

CREATE OR REPLACE FUNCTION public.notify_admins(_title text, _body text, _link text, _kind text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT public.notify(r.user_id, _title, _body, _link, _kind, false, '{}'::jsonb)
  FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role = 'admin') r
$$;

-- New company waiting for approval.
CREATE OR REPLACE FUNCTION public.companies_notify_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.approval = 'pendente' AND (TG_OP = 'INSERT' OR OLD.approval IS DISTINCT FROM 'pendente') THEN
    PERFORM public.notify_admins('Nova empresa para aprovar',
      NEW.name || coalesce(' · ' || nullif(NEW.city, ''), ''), '/admin/empresas', 'admin_empresa');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS companies_notify_admins ON public.companies;
CREATE TRIGGER companies_notify_admins AFTER INSERT OR UPDATE OF approval ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.companies_notify_admins();

-- Job sent for review, or published directly by a trusted company.
CREATE OR REPLACE FUNCTION public.jobs_notify_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_company text;
BEGIN
  SELECT name INTO v_company FROM public.companies WHERE id = NEW.company_id;
  IF NEW.approval = 'pendente' AND NEW.submitted_at IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.approval IS DISTINCT FROM 'pendente' OR OLD.submitted_at IS DISTINCT FROM NEW.submitted_at) THEN
    PERFORM public.notify_admins('Vaga para aprovar', NEW.title || ' · ' || coalesce(v_company, 'Empresa'), '/admin/vagas', 'admin_vaga');
  ELSIF NEW.status = 'published' AND NEW.approval = 'aprovada' AND (TG_OP = 'INSERT' OR OLD.status = 'draft')
     AND NOT EXISTS (SELECT 1 FROM public.job_series_dates d WHERE d.job_id = NEW.id) THEN
    PERFORM public.notify_admins('Nova vaga publicada', NEW.title || ' · ' || coalesce(v_company, 'Empresa'), '/admin/vagas', 'admin_vaga');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_notify_admins ON public.jobs;
CREATE TRIGGER jobs_notify_admins AFTER INSERT OR UPDATE OF status, approval, submitted_at ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_notify_admins();

-- Worker finished the sign-up and waits for approval.
CREATE OR REPLACE FUNCTION public.profiles_notify_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.status = 'pending_verification' AND OLD.status IS DISTINCT FROM 'pending_verification' THEN
    PERFORM public.notify_admins('Novo cadastro para aprovar',
      coalesce(NEW.full_name, 'Profissional') || coalesce(' · ' || nullif(NEW.city, ''), ''), '/admin/cadastros', 'admin_cadastro');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS profiles_notify_admins ON public.profiles;
CREATE TRIGGER profiles_notify_admins AFTER UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_notify_admins();

-- "Nova candidatura": give it a kind and send it to team members with 'vagas' whose area covers the role.
CREATE OR REPLACE FUNCTION public.notifications_tag_new_application()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.kind IS NULL AND NEW.title = 'Nova candidatura' THEN NEW.kind := 'nova_candidatura'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notifications_tag_new_application ON public.notifications;
CREATE TRIGGER notifications_tag_new_application BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_tag_new_application();

CREATE OR REPLACE FUNCTION public.applications_notify_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; r public.job_roles; m record;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO r FROM public.job_roles WHERE id = NEW.job_role_id;
  FOR m IN
    SELECT cm.user_id FROM public.company_members cm
    WHERE cm.company_id = j.company_id AND cm.status = 'ativo' AND cm.user_id IS NOT NULL AND 'vagas' = ANY (cm.perms)
      AND (cm.scope_categories IS NULL OR cardinality(cm.scope_categories) = 0 OR r.category_id = ANY (cm.scope_categories))
      AND (cm.scope_jobs IS NULL OR cardinality(cm.scope_jobs) = 0 OR j.id = ANY (cm.scope_jobs))
  LOOP
    PERFORM public.notify(m.user_id, 'Nova candidatura', j.title || coalesce(' · ' || r.label, ''), '/contratante/vagas/' || j.id, 'nova_candidatura');
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS applications_notify_team ON public.applications;
CREATE TRIGGER applications_notify_team AFTER INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.applications_notify_team();

REVOKE ALL ON FUNCTION public.notify_admins(text, text, text, text) FROM PUBLIC, anon, authenticated;
