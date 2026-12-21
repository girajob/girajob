-- "Excluir minha conta" (required by the App Store and Google Play).
-- The login is removed by the server (soft delete in Supabase Auth: frees the e-mail and the Google login) and the
-- personal data is erased here. What other people depend on stays, without the person's data: payments, events
-- worked, reviews and incidents (kept for legal and accounting reasons, as the privacy page says).
-- Blocked while the person still has a commitment: upcoming work, open GiraJob fees, a company of their own,
-- a seller balance or GiraJob staff access. The screen lists what to solve first.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE TABLE IF NOT EXISTS public.account_deletions (
  user_id uuid PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  auth_removed_at timestamptz
);
ALTER TABLE public.account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletions FROM anon, authenticated;

-- What stops this person's account from being deleted now (empty = can delete).
CREATE OR REPLACE FUNCTION public.account_deletion_blockers(_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(b), '[]'::jsonb) FROM (
    SELECT jsonb_build_object('kind', 'trabalho', 'text',
      'Você tem trabalho marcado: ' || string_agg(j.title || ' (' || to_char(k.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') || ')', ', ')
      || '. Avise que não vai poder ir ou espere o evento terminar.') AS b
    FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
    WHERE k.professional_id = _user AND k.status = 'confirmed' AND k.cancelled_at IS NULL AND k.ends_at > now()
    HAVING count(*) > 0
    UNION ALL
    SELECT jsonb_build_object('kind', 'taxa', 'text', 'Você tem taxa da GiraJob em aberto. Pague em Meus ganhos antes de excluir a conta.')
    WHERE EXISTS (SELECT 1 FROM public.pro_open_fee_rows(_user))
    UNION ALL
    SELECT jsonb_build_object('kind', 'empresa', 'text',
      'Sua conta é dona da empresa ' || string_agg(c.name, ', ') || '. Para encerrar uma empresa, fale com a GiraJob em Ajuda.')
    FROM public.companies c WHERE c.owner_id = _user HAVING count(*) > 0
    UNION ALL
    SELECT jsonb_build_object('kind', 'vendedor', 'text', 'Sua conta é de vendedor da GiraJob. Para encerrar, fale com a GiraJob para acertar as comissões.')
    WHERE public.has_role(_user, 'seller'::public.app_role)
    UNION ALL
    SELECT jsonb_build_object('kind', 'equipe', 'text', 'Sua conta faz parte da equipe da GiraJob. Peça a outro administrador para tirar o seu acesso antes.')
    WHERE public.has_role(_user, 'admin'::public.app_role) OR EXISTS (SELECT 1 FROM public.girajob_partners p WHERE p.user_id = _user)
  ) x;
$$;
REVOKE ALL ON FUNCTION public.account_deletion_blockers(uuid) FROM PUBLIC, anon, authenticated;

-- For the screen: blockers and what will be erased or kept.
CREATE OR REPLACE FUNCTION public.my_account_deletion_check()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  RETURN jsonb_build_object('blockers', public.account_deletion_blockers(me));
END $$;
REVOKE EXECUTE ON FUNCTION public.my_account_deletion_check() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_account_deletion_check() TO authenticated;

-- Erase the personal data of the signed-in person. Returns the user id for the server to remove the login.
-- Called by the server route right before it removes the login; idempotent.
CREATE OR REPLACE FUNCTION public.delete_my_account(_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); bl jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND deleted_at IS NOT NULL) THEN RETURN me; END IF;
  bl := public.account_deletion_blockers(me);
  IF jsonb_array_length(bl) > 0 THEN
    RAISE EXCEPTION '%', bl->0->>'text' USING DETAIL = bl::text;
  END IF;

  PERFORM set_config('girajob.trusted', 'on', true);
  -- open applications and reserve places end
  UPDATE public.applications SET status = 'withdrawn' WHERE professional_id = me AND status IN ('applied', 'in_review', 'approved');
  DELETE FROM public.waitlist WHERE professional_id = me;
  -- personal lists and settings
  DELETE FROM public.face_templates WHERE professional_id = me;
  DELETE FROM public.availability WHERE professional_id = me;
  DELETE FROM public.company_favorites WHERE professional_id = me;
  DELETE FROM public.company_team_members WHERE professional_id = me;
  DELETE FROM public.push_subscriptions WHERE user_id = me;
  DELETE FROM public.company_members WHERE user_id = me;
  DELETE FROM public.user_roles WHERE user_id = me;
  -- the profile keeps only its id (payments and history point to it)
  UPDATE public.profiles SET
    full_name = 'Conta excluída', phone = NULL, cpf = NULL, birth_date = NULL, avatar_url = NULL, bio = NULL,
    pix_key = NULL, pix_key_type = NULL, postal_code = NULL, address_line = NULL, city = NULL, state = NULL,
    approx_lat = NULL, approx_lng = NULL, skills = '{}', experience_years = NULL, referral_code = NULL,
    email_notices = false, whatsapp_opt_in = false, status = 'incomplete', deleted_at = now()
  WHERE id = me;
  INSERT INTO public.account_deletions (user_id, reason) VALUES (me, nullif(btrim(_reason), ''))
  ON CONFLICT (user_id) DO NOTHING;
  PERFORM public.write_audit('account_deleted', 'profile', me, '{}'::jsonb);
  RETURN me;
END $$;
REVOKE EXECUTE ON FUNCTION public.delete_my_account(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;

-- The server marks when the login was removed (service role only).
CREATE OR REPLACE FUNCTION public.account_deletion_done(_user uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.account_deletions SET auth_removed_at = now() WHERE user_id = _user;
$$;
REVOKE ALL ON FUNCTION public.account_deletion_done(uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
