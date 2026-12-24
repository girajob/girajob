-- Contas excluídas: motivo escolhido com um toque e um resumo sem identificação de quem saiu,
-- para o quadro "Contas excluídas" do painel do admin. Nada de nome, CPF, telefone ou e-mail.
ALTER TABLE public.account_deletions
  ADD COLUMN IF NOT EXISTS reason_code text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS signed_up_at timestamptz,
  ADD COLUMN IF NOT EXISTS profile_status text,
  ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS applications integer,
  ADD COLUMN IF NOT EXISTS hires integer,
  ADD COLUMN IF NOT EXISTS worked integer;
ALTER TABLE public.account_deletions DROP CONSTRAINT IF EXISTS account_deletions_reason_code_check;
ALTER TABLE public.account_deletions ADD CONSTRAINT account_deletions_reason_code_check CHECK (reason_code IS NULL OR reason_code IN
  ('sem_vagas_cidade', 'nao_chamado', 'valores', 'problema_empresa', 'dificil_usar', 'outra_conta', 'so_conhecer', 'outro'));

DROP FUNCTION IF EXISTS public.delete_my_account(text);
CREATE FUNCTION public.delete_my_account(_reason text DEFAULT '', _reason_code text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); bl jsonb; p public.profiles; code text := nullif(btrim(coalesce(_reason_code, '')), '');
  k text; n_app integer; n_hire integer; n_work integer;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND deleted_at IS NOT NULL) THEN RETURN me; END IF;
  IF code IS NOT NULL AND code NOT IN ('sem_vagas_cidade', 'nao_chamado', 'valores', 'problema_empresa', 'dificil_usar', 'outra_conta', 'so_conhecer', 'outro') THEN
    code := 'outro';
  END IF;
  bl := public.account_deletion_blockers(me);
  IF jsonb_array_length(bl) > 0 THEN
    RAISE EXCEPTION '%', bl->0->>'text' USING DETAIL = bl::text;
  END IF;

  -- summary kept for the report, read before the profile is wiped
  SELECT * INTO p FROM public.profiles WHERE id = me;
  k := CASE WHEN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'contractor') THEN 'contratante'
            WHEN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'professional') THEN 'profissional'
            ELSE 'sem_papel' END;
  SELECT count(*) INTO n_app FROM public.applications WHERE professional_id = me;
  SELECT count(*) FILTER (WHERE status IN ('confirmed', 'completed', 'no_show') OR checked_in_at IS NOT NULL),
         count(*) FILTER (WHERE checked_in_at IS NOT NULL)
    INTO n_hire, n_work FROM public.bookings WHERE professional_id = me;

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
  INSERT INTO public.account_deletions (user_id, reason, reason_code, city, state, signed_up_at, profile_status, kind, applications, hires, worked)
  VALUES (me, nullif(btrim(coalesce(_reason, '')), ''), code, nullif(btrim(coalesce(p.city, '')), ''), p.state, p.created_at, p.status::text, k, n_app, n_hire, n_work)
  ON CONFLICT (user_id) DO NOTHING;
  PERFORM public.write_audit('account_deleted', 'profile', me, jsonb_build_object('reason_code', code));
  RETURN me;
END $function$;
REVOKE EXECUTE ON FUNCTION public.delete_my_account(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text, text) TO authenticated;

-- Quadro do admin. _from/_to: período; o anterior tem o mesmo tamanho, logo antes.
CREATE OR REPLACE FUNCTION public.admin_account_deletions(_from timestamptz, _to timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE len interval := _to - _from;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN (
    WITH d AS (SELECT * FROM public.account_deletions WHERE requested_at >= _from AND requested_at < _to)
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM d),
      'previous', (SELECT count(*) FROM public.account_deletions WHERE requested_at >= _from - len AND requested_at < _from),
      'all_time', (SELECT count(*) FROM public.account_deletions),
      'with_reason', (SELECT count(*) FROM d WHERE reason_code IS NOT NULL OR reason IS NOT NULL),
      'by_reason', coalesce((SELECT jsonb_agg(jsonb_build_object('code', code, 'n', n) ORDER BY n DESC, code)
         FROM (SELECT coalesce(reason_code, CASE WHEN reason IS NOT NULL THEN 'texto' ELSE 'sem_motivo' END) AS code, count(*) AS n FROM d GROUP BY 1) x), '[]'),
      'by_city', coalesce((SELECT jsonb_agg(jsonb_build_object('city', city, 'n', n) ORDER BY n DESC, city)
         FROM (SELECT coalesce(city || coalesce(' · ' || state, ''), 'Sem cidade') AS city, count(*) AS n FROM d GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6) x), '[]'),
      'profile', jsonb_build_object(
         'never_applied', (SELECT count(*) FROM d WHERE applications = 0),
         'applied_not_hired', (SELECT count(*) FROM d WHERE applications > 0 AND coalesce(hires, 0) = 0),
         'hired_not_worked', (SELECT count(*) FROM d WHERE hires > 0 AND coalesce(worked, 0) = 0),
         'worked', (SELECT count(*) FROM d WHERE worked > 0),
         'pending', (SELECT count(*) FROM d WHERE profile_status IN ('incomplete', 'pending_verification')),
         'approved', (SELECT count(*) FROM d WHERE profile_status = 'approved'),
         'contractors', (SELECT count(*) FROM d WHERE kind = 'contratante'),
         'unknown', (SELECT count(*) FROM d WHERE applications IS NULL)),
      'tenure', jsonb_build_object(
         'd7', (SELECT count(*) FROM d WHERE requested_at - signed_up_at < interval '7 days'),
         'd30', (SELECT count(*) FROM d WHERE requested_at - signed_up_at >= interval '7 days' AND requested_at - signed_up_at < interval '30 days'),
         'd90', (SELECT count(*) FROM d WHERE requested_at - signed_up_at >= interval '30 days' AND requested_at - signed_up_at < interval '90 days'),
         'more', (SELECT count(*) FROM d WHERE requested_at - signed_up_at >= interval '90 days')),
      'recent', coalesce((SELECT jsonb_agg(jsonb_build_object('at', requested_at, 'code', reason_code, 'text', reason, 'city', city,
            'days', CASE WHEN signed_up_at IS NOT NULL THEN extract(day FROM requested_at - signed_up_at)::int END, 'worked', worked) ORDER BY requested_at DESC)
         FROM (SELECT * FROM d ORDER BY requested_at DESC LIMIT 20) x), '[]'))
  );
END $$;
REVOKE ALL ON FUNCTION public.admin_account_deletions(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_deletions(timestamptz, timestamptz) TO authenticated;
