-- Admin queue of workers waiting for verification ("Cadastros para aprovar"), with approve/refuse that tells the worker.

CREATE OR REPLACE FUNCTION public.admin_pending_professionals()
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, phone text, email text, city text, state text,
  birth_date date, cpf_end text, bio text, experience_years integer, functions text[], submitted_at timestamptz, created_at timestamptz,
  referred_by_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.avatar_url, p.phone, u.email::text, p.city, p.state, p.birth_date,
    CASE WHEN p.cpf IS NULL THEN NULL ELSE '***.' || substr(regexp_replace(p.cpf, '\D', '', 'g'), 4, 3) || '.***-' || right(regexp_replace(p.cpf, '\D', '', 'g'), 2) END,
    p.bio, p.experience_years,
    coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories_map m JOIN public.professional_categories c ON c.id = m.category_id WHERE m.professional_id = p.id), '{}'::text[]),
    p.updated_at, p.created_at, r.full_name
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  LEFT JOIN public.profiles r ON r.id = p.referred_by
  WHERE p.account_type = 'professional' AND p.status = 'pending_verification'
  ORDER BY p.updated_at;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pending_professionals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pending_professionals() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_professional(_pro uuid, _approve boolean, _reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.profiles;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _pro FOR UPDATE;
  IF NOT FOUND OR p.account_type <> 'professional' THEN RAISE EXCEPTION 'Profissional não encontrado'; END IF;
  IF NOT _approve AND nullif(btrim(coalesce(_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Escreva o motivo da recusa'; END IF;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET status = CASE WHEN _approve THEN 'approved'::public.profile_status ELSE 'rejected'::public.profile_status END WHERE id = _pro;
  PERFORM set_config('girajob.trusted', 'off', true);
  IF _approve THEN
    PERFORM public.notify(_pro, 'Cadastro aprovado! 🎉', 'Você já pode se candidatar às vagas da GiraJob.', '/profissional', NULL, false, '{}'::jsonb);
  ELSE
    PERFORM public.notify(_pro, 'Cadastro não aprovado', btrim(_reason) || ' Corrija o seu cadastro e envie de novo.', '/profissional/cadastro', NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit(CASE WHEN _approve THEN 'professional_approved' ELSE 'professional_rejected' END, 'profile', _pro, jsonb_build_object('reason', _reason));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_review_professional(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_professional(uuid, boolean, text) TO authenticated;

-- A refused worker can fix the sign-up and send it again (rejected → pending_verification), as from incomplete.
CREATE OR REPLACE FUNCTION public.guard_profile_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if current_setting('girajob.trusted', true) = 'on' then return new; end if;
  if auth.uid() is not null and not public.has_role(auth.uid(),'admin') then
    new.account_type := old.account_type;
    new.verification_provider := old.verification_provider;
    new.verification_ref := old.verification_ref;
    new.referral_code := old.referral_code;
    new.referred_by := old.referred_by;
    new.referred_at := old.referred_at;
    if new.status is distinct from old.status then
      if not (old.status in ('incomplete', 'rejected') and new.status = 'pending_verification') then
        new.status := old.status;
      end if;
    end if;
  end if;
  return new;
end $function$;
