-- Seller area: a seller registers a client company (approved at once, owner still empty) and sends the client a
-- one-time link; whoever accepts it becomes the company's owner (contractor). Tokens live in a table clients cannot read.

ALTER TABLE public.companies ALTER COLUMN owner_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS public.company_owner_invites (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  owner_name text,
  owner_contact text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  accepted_at timestamptz,
  accepted_by uuid
);
ALTER TABLE public.company_owner_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_owner_invites FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.new_invite_token()
RETURNS text LANGUAGE sql VOLATILE SET search_path TO 'public'
AS $$ SELECT replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') $$;

CREATE OR REPLACE FUNCTION public.seller_create_company(_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cid uuid; tok text; doc text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'seller'::public.app_role) THEN RAISE EXCEPTION 'Só vendedores cadastram empresas por aqui'; END IF;
  IF length(btrim(coalesce(_data->>'name', ''))) < 2 THEN RAISE EXCEPTION 'Informe o nome da empresa'; END IF;
  doc := nullif(regexp_replace(coalesce(_data->>'document', ''), '\D', '', 'g'), '');
  IF doc IS NOT NULL AND EXISTS (SELECT 1 FROM public.companies c WHERE regexp_replace(coalesce(c.document, ''), '\D', '', 'g') = doc) THEN
    RAISE EXCEPTION 'Já existe uma empresa com este CNPJ na GiraJob';
  END IF;
  INSERT INTO public.companies (name, document, phone, city, state, postal_code, address_line, address_number, address_complement,
    address_district, description, seller_id)
  VALUES (btrim(_data->>'name'), nullif(btrim(coalesce(_data->>'document', '')), ''), nullif(btrim(coalesce(_data->>'phone', '')), ''),
    nullif(btrim(coalesce(_data->>'city', '')), ''), nullif(upper(btrim(coalesce(_data->>'state', ''))), ''),
    nullif(btrim(coalesce(_data->>'postal_code', '')), ''), nullif(btrim(coalesce(_data->>'address_line', '')), ''),
    nullif(btrim(coalesce(_data->>'address_number', '')), ''), nullif(btrim(coalesce(_data->>'address_complement', '')), ''),
    nullif(btrim(coalesce(_data->>'address_district', '')), ''), nullif(btrim(coalesce(_data->>'description', '')), ''), auth.uid())
  RETURNING id INTO cid;
  tok := public.new_invite_token();
  INSERT INTO public.company_owner_invites (company_id, token, owner_name, owner_contact, created_by)
  VALUES (cid, tok, nullif(btrim(coalesce(_data->>'owner_name', '')), ''), nullif(btrim(coalesce(_data->>'owner_contact', '')), ''), auth.uid());
  PERFORM public.write_audit('seller_company_created', 'company', cid, '{}'::jsonb);
  RETURN jsonb_build_object('company_id', cid, 'token', tok);
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_create_company(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_create_company(jsonb) TO authenticated;

-- The seller's companies with what matters to follow them up.
CREATE OR REPLACE FUNCTION public.seller_companies()
RETURNS TABLE(company_id uuid, name text, document text, city text, state text, owner_name text, invited_name text,
  invited_contact text, claimed boolean, invite_valid boolean, blocked boolean, created_at timestamptz,
  jobs_30d bigint, jobs_total bigint, last_event timestamptz, hires_30d bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'seller'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT c.id, c.name, c.document, c.city, c.state, p.full_name, i.owner_name, i.owner_contact,
    c.owner_id IS NOT NULL, i.accepted_at IS NULL AND i.expires_at > now(), c.blocked, c.created_at,
    (SELECT count(*) FROM public.jobs j WHERE j.company_id = c.id AND j.status <> 'draft' AND j.starts_at >= now() - interval '30 days'),
    (SELECT count(*) FROM public.jobs j WHERE j.company_id = c.id AND j.status <> 'draft'),
    (SELECT max(j.starts_at) FROM public.jobs j WHERE j.company_id = c.id AND j.status <> 'draft'),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = c.id AND b.status <> 'cancelled' AND b.starts_at >= now() - interval '30 days')
  FROM public.companies c
  LEFT JOIN public.profiles p ON p.id = c.owner_id
  LEFT JOIN public.company_owner_invites i ON i.company_id = c.id
  WHERE c.seller_id = auth.uid()
  ORDER BY c.created_at DESC;
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_companies() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_companies() TO authenticated;

-- A new link for a company nobody has claimed yet (the old one stops working).
CREATE OR REPLACE FUNCTION public.seller_renew_owner_invite(_company uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.companies; tok text;
BEGIN
  SELECT * INTO c FROM public.companies WHERE id = _company;
  IF NOT FOUND OR NOT ((c.seller_id = auth.uid() AND public.has_role(auth.uid(), 'seller'::public.app_role)) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF c.owner_id IS NOT NULL THEN RAISE EXCEPTION 'O cliente já ativou esta empresa'; END IF;
  tok := public.new_invite_token();
  INSERT INTO public.company_owner_invites (company_id, token, created_by) VALUES (c.id, tok, auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET token = EXCLUDED.token, created_at = now(), expires_at = now() + interval '30 days',
    accepted_at = NULL, accepted_by = NULL;
  RETURN tok;
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_renew_owner_invite(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_renew_owner_invite(uuid) TO authenticated;

-- What the link shows before signing in.
CREATE OR REPLACE FUNCTION public.owner_invite_info(_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE i public.company_owner_invites; c public.companies; s text;
BEGIN
  SELECT * INTO i FROM public.company_owner_invites WHERE token = _token;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.companies WHERE id = i.company_id;
  SELECT full_name INTO s FROM public.profiles WHERE id = c.seller_id;
  RETURN jsonb_build_object('company', c.name, 'logo_url', c.logo_url, 'owner_name', i.owner_name, 'seller', s,
    'valid', i.accepted_at IS NULL AND i.expires_at > now() AND c.owner_id IS NULL);
END $function$;
REVOKE EXECUTE ON FUNCTION public.owner_invite_info(text) FROM public;
GRANT EXECUTE ON FUNCTION public.owner_invite_info(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_owner_invite(_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE i public.company_owner_invites; c public.companies; p public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta para aceitar'; END IF;
  SELECT * INTO i FROM public.company_owner_invites WHERE token = _token FOR UPDATE;
  IF NOT FOUND OR i.accepted_at IS NOT NULL OR i.expires_at < now() THEN
    RAISE EXCEPTION 'Link inválido ou vencido. Peça um novo para o seu vendedor GiraJob.';
  END IF;
  SELECT * INTO c FROM public.companies WHERE id = i.company_id FOR UPDATE;
  IF c.owner_id IS NOT NULL THEN RAISE EXCEPTION 'Esta empresa já foi ativada'; END IF;
  IF EXISTS (SELECT 1 FROM public.companies x WHERE x.owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Esta conta já é dona de outra empresa na GiraJob. Entre com outro e-mail.';
  END IF;
  SELECT * INTO p FROM public.profiles WHERE id = auth.uid();
  IF p.account_type = 'professional' THEN
    RAISE EXCEPTION 'Esta conta é de profissional. Para a empresa, entre com outro e-mail.';
  END IF;
  UPDATE public.companies SET owner_id = auth.uid() WHERE id = c.id;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET account_type = 'contractor' WHERE id = auth.uid() AND account_type IS NULL;
  PERFORM set_config('girajob.trusted', 'off', true);
  INSERT INTO public.user_roles (user_id, role) VALUES (auth.uid(), 'contractor') ON CONFLICT DO NOTHING;
  UPDATE public.company_owner_invites SET accepted_at = now(), accepted_by = auth.uid() WHERE company_id = c.id;
  PERFORM public.write_audit('company_claimed', 'company', c.id, '{}'::jsonb);
  IF c.seller_id IS NOT NULL THEN
    PERFORM public.notify(c.seller_id, 'Cliente ativou a empresa', c.name || ' já entrou na GiraJob.', '/vendedor', NULL, false, '{}'::jsonb);
  END IF;
  RETURN c.id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.accept_owner_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accept_owner_invite(text) TO authenticated;

-- A company without owner yet has nobody to notify.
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
  IF c.owner_id IS NOT NULL THEN
    IF _approve THEN
      PERFORM public.notify(c.owner_id, 'Cadastro aprovado', c.name || ' já pode publicar vagas na GiraJob.', '/contratante', NULL, false, '{}'::jsonb);
    ELSE
      PERFORM public.notify(c.owner_id, 'Cadastro não aprovado', btrim(_reason) || ' Corrija os dados da empresa para enviar de novo.', '/contratante/empresa', NULL, false, '{}'::jsonb);
    END IF;
  END IF;
  PERFORM public.write_audit(CASE WHEN _approve THEN 'company_approved' ELSE 'company_rejected' END, 'company', c.id, jsonb_build_object('reason', _reason));
END $function$;
