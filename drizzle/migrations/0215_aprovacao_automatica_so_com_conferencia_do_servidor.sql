-- Security fix: automatic approval (0209) trusted identity_checks.selfie_doc_distance, a value the worker's own
-- browser sends through set_identity_check, so any signed-in user could approve their own profile.
-- Approval now needs a comparison stored by the server (server_distance: no client can write it; identity_checks has no
-- client access and set_identity_check never touches it). Until a server-side comparison exists nobody qualifies, so
-- every sign-up goes to the manual queue. The browser value stays only as a hint for the admin.

ALTER TABLE public.identity_checks ADD COLUMN IF NOT EXISTS server_distance real;
ALTER TABLE public.identity_checks ADD COLUMN IF NOT EXISTS server_checked_at timestamptz;
COMMENT ON COLUMN public.identity_checks.server_distance IS 'Selfie x ID comparison made by the server (service role only). The only value automatic approval trusts.';

CREATE OR REPLACE FUNCTION public.profiles_auto_approve()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE dist real;
BEGIN
  IF NEW.status IS DISTINCT FROM 'pending_verification' OR OLD.status IS NOT DISTINCT FROM 'pending_verification'
     OR OLD.status = 'rejected' OR NOT public.auto_approval_on()
     OR NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = NEW.id AND r.role = 'professional') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_adult(NEW.birth_date) OR NOT public.cpf_is_valid(NEW.cpf)
     OR EXISTS (SELECT 1 FROM public.profiles o WHERE o.cpf = NEW.cpf AND o.id <> NEW.id) THEN
    RETURN NEW;
  END IF;
  -- Only the server's comparison counts; the browser's selfie_doc_distance is never trusted here.
  SELECT server_distance INTO dist FROM public.identity_checks
   WHERE professional_id = NEW.id AND server_checked_at IS NOT NULL;
  IF dist IS NULL OR dist >= 0.5 THEN RETURN NEW; END IF;
  NEW.status := 'approved';
  INSERT INTO public.professional_auto_approvals (professional_id, distance) VALUES (NEW.id, dist)
  ON CONFLICT (professional_id) DO UPDATE SET approved_at = now(), distance = excluded.distance, checked_at = NULL, checked_by = NULL;
  PERFORM public.notify(NEW.id, 'Cadastro aprovado! 🎉', 'Você já pode se candidatar às vagas da GiraJob.', '/profissional', NULL, false, '{}'::jsonb);
  PERFORM public.notify_admins('Cadastro aprovado automaticamente',
    coalesce(NEW.full_name, 'Profissional') || coalesce(' · ' || nullif(NEW.city, ''), '') || ': confira a foto e o documento.',
    '/admin/cadastros', 'admin_cadastro');
  RETURN NEW;
END $$;

-- The switch cannot be turned on while there is no server-side comparison (it would approve nobody and mislead the admin).
CREATE OR REPLACE FUNCTION public.admin_set_auto_approval(_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(_on, true) THEN
    RAISE EXCEPTION 'A aprovação automática está pausada por segurança: a conferência da selfie com o documento precisa ser feita pelo servidor. Por enquanto todo cadastro passa pela fila.';
  END IF;
  INSERT INTO public.platform_settings(key, value, updated_at, updated_by) VALUES ('aprovacao_automatica', 'false'::jsonb, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now(), updated_by = auth.uid();
  PERFORM public.write_audit('auto_approval_switch', 'platform_settings', NULL, jsonb_build_object('on', false));
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_auto_approval(boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_auto_approval(boolean) TO authenticated;

UPDATE public.platform_settings SET value = 'false'::jsonb, updated_at = now() WHERE key = 'aprovacao_automatica';

NOTIFY pgrst, 'reload schema';