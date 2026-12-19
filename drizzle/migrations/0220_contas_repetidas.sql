-- Repeated accounts: one person, two e-mails.
-- 1) A CPF already used by another profile is refused when saved, telling the person which e-mail (masked) has it.
--    Only on change: existing duplicates stay as they are (admins see them flagged in Usuários).
-- 2) Usuários shows e-mail, how the person signs in (Google / e-mail e senha) and repeated CPF / phone / name.

CREATE OR REPLACE FUNCTION public.mask_email(_email text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _email IS NULL OR position('@' in _email) < 2 THEN NULL
    ELSE left(_email, 1) || repeat('*', greatest(3, least(6, position('@' in _email) - 2))) || substr(_email, position('@' in _email)) END;
$$;

CREATE OR REPLACE FUNCTION public.profiles_cpf_unique()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE other uuid; mail text;
BEGIN
  IF NEW.cpf IS NULL OR btrim(NEW.cpf) = '' OR (TG_OP = 'UPDATE' AND NEW.cpf IS NOT DISTINCT FROM OLD.cpf) THEN RETURN NEW; END IF;
  SELECT p.id INTO other FROM public.profiles p
   WHERE regexp_replace(p.cpf, '\D', '', 'g') = regexp_replace(NEW.cpf, '\D', '', 'g') AND p.id <> NEW.id
   ORDER BY p.created_at LIMIT 1;
  IF other IS NULL THEN RETURN NEW; END IF;
  SELECT public.mask_email(u.email) INTO mail FROM auth.users u WHERE u.id = other;
  RAISE EXCEPTION '%', 'Este CPF já tem cadastro no GiraJob' || coalesce(' com o e-mail ' || mail, '')
      || '. Entre com esse e-mail (ou use "Esqueci a senha"). Se não reconhece esse cadastro, fale com a GiraJob.'
    USING DETAIL = 'cpf_em_uso';
END $$;
DROP TRIGGER IF EXISTS profiles_cpf_unique ON public.profiles;
CREATE TRIGGER profiles_cpf_unique BEFORE INSERT OR UPDATE OF cpf ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_cpf_unique();

DROP FUNCTION IF EXISTS public.admin_list_users(text);
CREATE FUNCTION public.admin_list_users(_search text DEFAULT NULL::text)
RETURNS TABLE(id uuid, full_name text, account_type app_role, status profile_status, city text, state text, created_at timestamptz,
  is_admin boolean, email text, sign_in text, phone text, same_cpf int, same_phone int, same_name int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH base AS (
    SELECT p.*, u.email AS mail,
      nullif(regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g'), '') AS cpf_d,
      nullif(right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 11), '') AS phone_d,
      nullif(lower(regexp_replace(btrim(coalesce(p.full_name, '')), '\s+', ' ', 'g')), '') AS name_d
    FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id
  ), keyed AS (
    SELECT b.*,
      count(*) FILTER (WHERE b.cpf_d IS NOT NULL) OVER (PARTITION BY b.cpf_d) - 1 AS c_cpf,
      count(*) FILTER (WHERE b.phone_d IS NOT NULL AND length(b.phone_d) >= 10) OVER (PARTITION BY b.phone_d) - 1 AS c_phone,
      count(*) FILTER (WHERE b.name_d IS NOT NULL) OVER (PARTITION BY b.name_d) - 1 AS c_name
    FROM base b
  )
  SELECT k.id, k.full_name, k.account_type, k.status, k.city, k.state, k.created_at, public.has_role(k.id, 'admin'),
    k.mail,
    (SELECT string_agg(DISTINCT CASE i.provider WHEN 'google' THEN 'Google' WHEN 'email' THEN 'E-mail e senha' WHEN 'apple' THEN 'Apple' ELSE i.provider END, ' + ')
       FROM auth.identities i WHERE i.user_id = k.id),
    k.phone,
    CASE WHEN k.cpf_d IS NULL THEN 0 ELSE greatest(k.c_cpf, 0)::int END,
    CASE WHEN k.phone_d IS NULL OR length(k.phone_d) < 10 THEN 0 ELSE greatest(k.c_phone, 0)::int END,
    CASE WHEN k.name_d IS NULL THEN 0 ELSE greatest(k.c_name, 0)::int END
  FROM keyed k
  WHERE _search IS NULL OR k.full_name ILIKE '%' || _search || '%' OR k.city ILIKE '%' || _search || '%' OR k.mail ILIKE '%' || _search || '%'
  ORDER BY k.created_at DESC LIMIT 200;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_list_users(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
