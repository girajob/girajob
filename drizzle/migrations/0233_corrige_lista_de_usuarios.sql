-- Fix: Usuários came back empty in production. auth.users.email is varchar there (text in the local copy), so the
-- function's rows did not match its declared text columns and every call failed. Same function, with explicit casts.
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
  SELECT k.id, k.full_name::text, k.account_type, k.status, k.city::text, k.state::text, k.created_at, public.has_role(k.id, 'admin'),
    k.mail::text,
    (SELECT string_agg(DISTINCT CASE i.provider WHEN 'google' THEN 'Google' WHEN 'email' THEN 'E-mail e senha' WHEN 'apple' THEN 'Apple' ELSE i.provider END, ' + ')
       FROM auth.identities i WHERE i.user_id = k.id),
    k.phone::text,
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
