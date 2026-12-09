-- Texto 12: more registered functions and the "ask to add a function" flow. Additive only.

-- Lowercase, no accents, single spaces: "  Garçom " → "garcom".
CREATE FUNCTION public.category_key(_text text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(lower(translate(btrim(coalesce(_text, '')),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')), '\s+', ' ', 'g')
$$;

CREATE FUNCTION public.category_slug(_text text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(public.category_key(_text), '[^a-z0-9]+', '-', 'g'), '-')
$$;

-- The list. Existing names (and any name whose slug already exists) are kept as they are.
INSERT INTO public.professional_categories (name, slug, active)
SELECT n, public.category_slug(n), true
FROM unnest(ARRAY[
  'Ajudante geral','Animador','Assistente de produção','Atendente','Auxiliar de cozinha','Auxiliar de limpeza','Barback','Barista',
  'Bartender','Bilheteiro','Bombeiro civil','Brigadista','Caixa','Camareiro','Carregador','Cerimonialista','Chapeiro','Churrasqueiro',
  'Cinegrafista','Confeiteiro','Controlador de acesso','Coordenador de equipe','Copeiro','Cozinheiro','Cumim','Decorador','DJ',
  'Eletricista','Encanador','Estoquista','Fotógrafo','Garçom','Hostess','Iluminador','Lavador de pratos','Limpeza','Maître',
  'Manobrista','Monitor infantil','Montador','Motorista','Pizzaiolo','Produtor','Promotor de vendas','Recepcionista','Recreador',
  'Roadie','Segurança','Socorrista','Sommelier','Sushiman','Técnico de luz','Técnico de som','Vigilante','Outros'
]) AS t(n)
WHERE NOT EXISTS (SELECT 1 FROM public.professional_categories c WHERE public.category_key(c.name) = public.category_key(t.n))
ON CONFLICT DO NOTHING;

CREATE TABLE public.category_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 60),
  name_key text NOT NULL,
  job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aprovada','recusada')),
  reason text,
  category_id uuid REFERENCES public.professional_categories(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz
);
-- One pending request per name across GiraJob; other companies asking the same thing just wait for it.
CREATE UNIQUE INDEX category_requests_one_pending ON public.category_requests (name_key) WHERE status = 'pendente';
CREATE INDEX category_requests_company_idx ON public.category_requests (company_id, created_at DESC);
ALTER TABLE public.category_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "category requests own company or admin" ON public.category_requests FOR SELECT TO authenticated
  USING (public.owns_company(company_id) OR public.has_role(auth.uid(),'admin'));
GRANT SELECT ON public.category_requests TO authenticated;

-- Returns {status: 'existente' | 'pedido' | 'ja_pedido', category_id?, name}.
CREATE FUNCTION public.request_category(_name text, _job uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_name text := regexp_replace(btrim(coalesce(_name, '')), '\s+', ' ', 'g'); v_key text; v_company uuid; v_cat public.professional_categories; v_id uuid; a record;
BEGIN
  SELECT id INTO v_company FROM public.companies WHERE owner_id = auth.uid() ORDER BY created_at LIMIT 1;
  IF v_company IS NULL THEN RAISE EXCEPTION 'Só contratantes podem pedir uma função'; END IF;
  IF char_length(v_name) < 3 OR char_length(v_name) > 60 THEN RAISE EXCEPTION 'Escreva o nome da função com 3 a 60 letras'; END IF;
  IF _job IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = _job AND company_id = v_company) THEN _job := NULL; END IF;
  v_key := public.category_key(v_name);

  SELECT * INTO v_cat FROM public.professional_categories WHERE public.category_key(name) = v_key ORDER BY active DESC LIMIT 1;
  IF FOUND AND v_cat.active THEN
    RETURN jsonb_build_object('status', 'existente', 'category_id', v_cat.id, 'name', v_cat.name);
  END IF;

  IF EXISTS (SELECT 1 FROM public.category_requests WHERE name_key = v_key AND status = 'pendente') THEN
    RETURN jsonb_build_object('status', 'ja_pedido', 'name', v_name);
  END IF;
  IF (SELECT count(*) FROM public.category_requests WHERE company_id = v_company AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Você já pediu 10 funções hoje. Aguarde a resposta da equipe GiraJob.';
  END IF;

  INSERT INTO public.category_requests (company_id, requested_by, name, name_key, job_id)
  VALUES (v_company, auth.uid(), v_name, v_key, _job)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('status', 'ja_pedido', 'name', v_name); END IF;

  PERFORM public.write_audit('category_requested', 'category_request', v_id, jsonb_build_object('name', v_name));
  FOR a IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    PERFORM public.notify(a.user_id, 'Pedido de função: ' || v_name,
      (SELECT name FROM public.companies WHERE id = v_company) || ' pediu para liberar esta função.', '/admin/categorias', NULL, false, jsonb_build_object('request_id', v_id));
  END LOOP;
  RETURN jsonb_build_object('status', 'pedido', 'name', v_name);
END $$;
REVOKE EXECUTE ON FUNCTION public.request_category(text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_category(text, uuid) TO authenticated;

-- Admin. Approving creates the function (the admin may fix the name) or reuses one with the same name.
CREATE FUNCTION public.decide_category_request(_request uuid, _approve boolean, _name text DEFAULT NULL, _reason text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.category_requests; v_name text; v_cat uuid; v_slug text; v_owner uuid;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO r FROM public.category_requests WHERE id = _request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado'; END IF;
  IF r.status <> 'pendente' THEN RAISE EXCEPTION 'Este pedido já foi decidido'; END IF;
  v_owner := (SELECT owner_id FROM public.companies WHERE id = r.company_id);

  IF _approve THEN
    v_name := regexp_replace(btrim(coalesce(nullif(btrim(_name), ''), r.name)), '\s+', ' ', 'g');
    IF char_length(v_name) < 3 OR char_length(v_name) > 60 THEN RAISE EXCEPTION 'O nome precisa ter de 3 a 60 letras'; END IF;
    v_name := upper(left(v_name, 1)) || substr(v_name, 2);
    SELECT id INTO v_cat FROM public.professional_categories WHERE public.category_key(name) = public.category_key(v_name) LIMIT 1;
    IF v_cat IS NULL THEN
      v_slug := public.category_slug(v_name);
      IF EXISTS (SELECT 1 FROM public.professional_categories WHERE slug = v_slug) THEN v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4); END IF;
      INSERT INTO public.professional_categories (name, slug, active) VALUES (v_name, v_slug, true) RETURNING id INTO v_cat;
    ELSE
      UPDATE public.professional_categories SET active = true, updated_at = now() WHERE id = v_cat AND NOT active;
      SELECT name INTO v_name FROM public.professional_categories WHERE id = v_cat;
    END IF;
    UPDATE public.category_requests SET status = 'aprovada', category_id = v_cat, decided_by = auth.uid(), decided_at = now() WHERE id = _request;
    PERFORM public.notify(v_owner, 'Função liberada', 'A função ' || v_name || ' foi liberada. Já dá para escolher no cargo da vaga.', '/contratante/vagas', NULL, false, jsonb_build_object('category_id', v_cat));
  ELSE
    IF char_length(btrim(coalesce(_reason, ''))) < 3 THEN RAISE EXCEPTION 'Escreva o motivo da recusa'; END IF;
    UPDATE public.category_requests SET status = 'recusada', reason = left(btrim(_reason), 300), decided_by = auth.uid(), decided_at = now() WHERE id = _request;
    PERFORM public.notify(v_owner, 'Função não liberada', 'O pedido da função ' || r.name || ' não foi aprovado: ' || left(btrim(_reason), 300), '/contratante/vagas', NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit(CASE WHEN _approve THEN 'category_request_approved' ELSE 'category_request_refused' END, 'category_request', _request,
    jsonb_build_object('name', coalesce(v_name, r.name)));
  RETURN v_cat;
END $$;
REVOKE EXECUTE ON FUNCTION public.decide_category_request(uuid, boolean, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.decide_category_request(uuid, boolean, text, text) TO authenticated;

-- Admin list with the company name.
CREATE FUNCTION public.admin_category_requests(_status text DEFAULT 'pendente')
RETURNS TABLE(id uuid, name text, company_name text, job_title text, status text, reason text, category_id uuid, created_at timestamptz, decided_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT r.id, r.name, c.name, j.title, r.status, r.reason, r.category_id, r.created_at, r.decided_at
  FROM public.category_requests r JOIN public.companies c ON c.id = r.company_id LEFT JOIN public.jobs j ON j.id = r.job_id
  WHERE _status IS NULL OR r.status = _status
  ORDER BY r.created_at DESC LIMIT 200;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_category_requests(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_category_requests(text) TO authenticated;
