-- Automatic approval of workers. When a worker sends the sign-up (status → 'pending_verification') and everything checks
-- out, the profile goes straight to 'approved' and the worker can apply at once. GiraJob checks these people later on
-- /admin/cadastros ("Aprovados automaticamente: conferir") and can refuse with the usual reason.
-- Conditions: switch platform_settings 'aprovacao_automatica' on (default), not a resubmission after a refusal, 18+,
-- valid CPF used by no other profile, selfie and ID file present (profiles_require_identity already requires them) and the
-- selfie matching the ID photo (identity_checks distance < 0.5, the "Selfie confere" level). Anything else stays in the
-- manual queue as before. The match is computed on the phone, so it is never trusted alone: the later check and the
-- photo check at the gate remain.

INSERT INTO public.platform_settings(key, value) VALUES ('aprovacao_automatica', 'true'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.professional_auto_approvals (
  professional_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  approved_at timestamptz NOT NULL DEFAULT now(),
  distance real,
  checked_at timestamptz,
  checked_by uuid
);
ALTER TABLE public.professional_auto_approvals ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.auto_approval_on()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT (value#>>'{}')::boolean FROM public.platform_settings WHERE key = 'aprovacao_automatica'), true);
$$;
REVOKE EXECUTE ON FUNCTION public.auto_approval_on() FROM public, anon;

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
  SELECT selfie_doc_distance INTO dist FROM public.identity_checks WHERE professional_id = NEW.id;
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
-- Runs after profiles_guard and profiles_require_identity (BEFORE triggers fire by name), so their checks still apply.
DROP TRIGGER IF EXISTS profiles_zz_auto_approve ON public.profiles;
CREATE TRIGGER profiles_zz_auto_approve BEFORE UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_auto_approve();

-- Admin: people approved automatically and not checked yet (still approved).
CREATE OR REPLACE FUNCTION public.admin_auto_approved_professionals()
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, phone text, email text, city text, state text,
  birth_date date, cpf_end text, bio text, experience_years integer, functions text[], submitted_at timestamptz,
  created_at timestamptz, referred_by_name text, approved_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.avatar_url, p.phone, u.email::text, p.city, p.state, p.birth_date,
    CASE WHEN p.cpf IS NULL THEN NULL ELSE '***.' || substr(regexp_replace(p.cpf, '\D', '', 'g'), 4, 3) || '.***-' || right(regexp_replace(p.cpf, '\D', '', 'g'), 2) END,
    p.bio, p.experience_years,
    coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories_map m JOIN public.professional_categories c ON c.id = m.category_id WHERE m.professional_id = p.id), '{}'::text[]),
    p.updated_at, p.created_at, r.full_name, a.approved_at
  FROM public.professional_auto_approvals a
  JOIN public.profiles p ON p.id = a.professional_id AND p.status = 'approved'
  LEFT JOIN auth.users u ON u.id = p.id
  LEFT JOIN public.profiles r ON r.id = p.referred_by
  WHERE a.checked_at IS NULL
  ORDER BY a.approved_at;
END $$;

CREATE OR REPLACE FUNCTION public.admin_confirm_auto_approval(_pro uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.professional_auto_approvals SET checked_at = now(), checked_by = auth.uid() WHERE professional_id = _pro;
  PERFORM public.write_audit('professional_auto_checked', 'profile', _pro, '{}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.admin_auto_approval_setting()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.auto_approval_on();
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_auto_approval(_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  INSERT INTO public.platform_settings(key, value, updated_at, updated_by) VALUES ('aprovacao_automatica', to_jsonb(coalesce(_on, true)), now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now(), updated_by = auth.uid();
  PERFORM public.write_audit('auto_approval_switch', 'platform_settings', NULL, jsonb_build_object('on', _on));
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_auto_approved_professionals(), public.admin_confirm_auto_approval(uuid),
  public.admin_auto_approval_setting(), public.admin_set_auto_approval(boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_auto_approved_professionals(), public.admin_confirm_auto_approval(uuid),
  public.admin_auto_approval_setting(), public.admin_set_auto_approval(boolean) TO authenticated;
