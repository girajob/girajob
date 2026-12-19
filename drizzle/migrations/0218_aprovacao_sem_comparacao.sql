-- Founder's choice: no selfie x document comparison. The sign-up keeps the selfie (photo for the gate) and the ID file.
-- Automatic approval (when the admin turns it on) now relies only on what the server itself checks:
-- adult birth date, valid CPF not used by another profile, a selfie and an ID file in storage. Nothing the browser
-- sends decides it. The admin still reviews every automatic approval in "Aprovados automaticamente: conferir".
CREATE OR REPLACE FUNCTION public.profiles_auto_approve()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  IF nullif(btrim(NEW.avatar_url), '') IS NULL
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'documents' AND o.name LIKE NEW.id::text || '/documento-%') THEN
    RETURN NEW;
  END IF;
  NEW.status := 'approved';
  INSERT INTO public.professional_auto_approvals (professional_id, distance) VALUES (NEW.id, NULL)
  ON CONFLICT (professional_id) DO UPDATE SET approved_at = now(), distance = NULL, checked_at = NULL, checked_by = NULL;
  PERFORM public.notify(NEW.id, 'Cadastro aprovado! 🎉', 'Você já pode se candidatar às vagas da GiraJob.', '/profissional', NULL, false, '{}'::jsonb);
  PERFORM public.notify_admins('Cadastro aprovado automaticamente',
    coalesce(NEW.full_name, 'Profissional') || coalesce(' · ' || nullif(NEW.city, ''), '') || ': confira a foto e o documento.',
    '/admin/cadastros', 'admin_cadastro');
  RETURN NEW;
END $$;

-- The switch works again (0215 had paused it while approval depended on a comparison).
CREATE OR REPLACE FUNCTION public.admin_set_auto_approval(_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  INSERT INTO public.platform_settings(key, value, updated_at, updated_by) VALUES ('aprovacao_automatica', to_jsonb(coalesce(_on, true)), now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now(), updated_by = auth.uid();
  PERFORM public.write_audit('auto_approval_switch', 'platform_settings', NULL, jsonb_build_object('on', _on));
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_auto_approval(boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_auto_approval(boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
