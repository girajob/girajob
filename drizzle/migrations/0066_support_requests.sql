-- "Fale com a GiraJob": workers and companies write to GiraJob inside the app (with an attachment, e.g. a receipt) and
-- admin answers from an inbox. The WhatsApp number for quick talks is platform_settings 'support_whatsapp'.

INSERT INTO public.platform_settings (key, value) VALUES ('support_whatsapp', '"31993367286"'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  topic text NOT NULL CHECK (topic IN ('pendencia', 'vendedor', 'indicar', 'pagamento', 'cadastro', 'vagas', 'plano', 'outro')),
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'respondido', 'resolvido')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_requests_user_idx ON public.support_requests (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_requests_status_idx ON public.support_requests (status, updated_at);
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_requests FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.support_requests(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  from_girajob boolean NOT NULL DEFAULT false,
  body text CHECK (body IS NULL OR char_length(body) <= 2000),
  file_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (nullif(btrim(coalesce(body, '')), '') IS NOT NULL OR file_path IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS support_messages_request_idx ON public.support_messages (request_id, created_at);
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_messages FROM anon, authenticated;

-- The person who opened the request may read GiraJob's attachments in it (their own files are already theirs).
DROP POLICY IF EXISTS "support attachments readable by the requester" ON storage.objects;
CREATE POLICY "support attachments readable by the requester" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND name ~ '^[0-9a-f-]{36}/suporte/' AND EXISTS (
    SELECT 1 FROM public.support_messages m JOIN public.support_requests r ON r.id = m.request_id
    WHERE m.file_path = objects.name AND r.user_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.check_support_file(_request uuid, _file text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path TO 'public'
AS $function$
BEGIN
  IF _file IS NULL THEN RETURN; END IF;
  IF _file !~ ('^' || auth.uid()::text || '/suporte/' || _request::text || '/[^/]+$') THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.open_support_request(_topic text, _message text, _company uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE rid uuid; who text; a record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  IF char_length(btrim(coalesce(_message, ''))) < 3 THEN RAISE EXCEPTION 'Escreva a sua mensagem'; END IF;
  IF _company IS NOT NULL AND NOT public.company_member_any(_company) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF (SELECT count(*) FROM public.support_requests WHERE user_id = auth.uid() AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Você já abriu muitos pedidos hoje. Responda num dos que estão abertos.';
  END IF;
  INSERT INTO public.support_requests (user_id, company_id, topic) VALUES (auth.uid(), _company, _topic) RETURNING id INTO rid;
  INSERT INTO public.support_messages (request_id, author_id, body) VALUES (rid, auth.uid(), left(btrim(_message), 2000));
  SELECT coalesce(c.name, p.full_name, 'Alguém') INTO who FROM public.profiles p LEFT JOIN public.companies c ON c.id = _company WHERE p.id = auth.uid();
  FOR a IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    PERFORM public.notify(a.user_id, 'Nova mensagem para a GiraJob', who || ': ' || left(btrim(_message), 120), '/admin/atendimento', NULL, false, jsonb_build_object('request_id', rid));
  END LOOP;
  RETURN rid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.open_support_request(text, text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.open_support_request(text, text, uuid) TO authenticated;

-- A new message from the person or from GiraJob (admin). GiraJob's answer notifies the person.
CREATE OR REPLACE FUNCTION public.reply_support(_request uuid, _body text DEFAULT NULL, _file text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r public.support_requests; staff boolean := public.has_role(auth.uid(), 'admin'::public.app_role);
BEGIN
  SELECT * INTO r FROM public.support_requests WHERE id = _request FOR UPDATE;
  IF NOT FOUND OR NOT (r.user_id = auth.uid() OR staff) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.check_support_file(_request, _file);
  IF nullif(btrim(coalesce(_body, '')), '') IS NULL AND _file IS NULL THEN RAISE EXCEPTION 'Escreva uma mensagem ou anexe um arquivo'; END IF;
  INSERT INTO public.support_messages (request_id, author_id, from_girajob, body, file_path)
  VALUES (_request, auth.uid(), staff AND r.user_id <> auth.uid(), nullif(left(btrim(coalesce(_body, '')), 2000), ''), _file);
  IF staff AND r.user_id <> auth.uid() THEN
    UPDATE public.support_requests SET status = 'respondido', updated_at = now() WHERE id = r.id;
    PERFORM public.notify(r.user_id, 'A GiraJob respondeu', coalesce(left(btrim(_body), 140), 'Enviamos um arquivo para você.'),
      CASE WHEN r.company_id IS NULL THEN '/profissional/ajuda' ELSE '/contratante/ajuda' END, NULL, false, jsonb_build_object('request_id', r.id));
  ELSE
    UPDATE public.support_requests SET status = 'aberto', updated_at = now() WHERE id = r.id;
  END IF;
END $function$;
REVOKE EXECUTE ON FUNCTION public.reply_support(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reply_support(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_support(_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r public.support_requests;
BEGIN
  SELECT * INTO r FROM public.support_requests WHERE id = _request;
  IF NOT FOUND OR NOT (r.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.support_requests SET status = 'resolvido', updated_at = now() WHERE id = r.id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.close_support(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.close_support(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_support_requests()
RETURNS TABLE(id uuid, topic text, status text, created_at timestamptz, updated_at timestamptz, last_body text, last_from_girajob boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT r.id, r.topic, r.status, r.created_at, r.updated_at, m.body, m.from_girajob
  FROM public.support_requests r
  LEFT JOIN LATERAL (SELECT x.body, x.from_girajob FROM public.support_messages x WHERE x.request_id = r.id ORDER BY x.created_at DESC LIMIT 1) m ON true
  WHERE r.user_id = auth.uid() ORDER BY r.updated_at DESC LIMIT 50
$$;
REVOKE EXECUTE ON FUNCTION public.my_support_requests() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_support_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.support_thread(_request uuid)
RETURNS TABLE(id uuid, from_girajob boolean, author_name text, body text, file_path text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.support_requests r WHERE r.id = _request AND (r.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY SELECT m.id, m.from_girajob, CASE WHEN m.from_girajob THEN 'GiraJob' ELSE p.full_name END, m.body, m.file_path, m.created_at
    FROM public.support_messages m LEFT JOIN public.profiles p ON p.id = m.author_id
    WHERE m.request_id = _request ORDER BY m.created_at;
END $function$;
REVOKE EXECUTE ON FUNCTION public.support_thread(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.support_thread(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_support_requests(_status text DEFAULT NULL)
RETURNS TABLE(id uuid, topic text, status text, created_at timestamptz, updated_at timestamptz, user_id uuid, who text,
  company text, phone text, account_type text, last_body text, last_from_girajob boolean, messages bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT r.id, r.topic, r.status, r.created_at, r.updated_at, r.user_id, p.full_name, c.name, p.phone, p.account_type::text,
    m.body, m.from_girajob, (SELECT count(*) FROM public.support_messages x WHERE x.request_id = r.id)
  FROM public.support_requests r
  JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.companies c ON c.id = r.company_id
  LEFT JOIN LATERAL (SELECT x.body, x.from_girajob FROM public.support_messages x WHERE x.request_id = r.id ORDER BY x.created_at DESC LIMIT 1) m ON true
  WHERE _status IS NULL OR r.status = _status
  ORDER BY (r.status = 'aberto') DESC, r.updated_at DESC
  LIMIT 300;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_support_requests(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_support_requests(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_nav_counts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'live', (SELECT count(*) FROM public.jobs j WHERE j.status IN ('published','filled','closed') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()),
    'incidents', (SELECT count(*) FROM public.incidents i WHERE i.kind = 'ocorrencia' AND (i.status = 'aberta' OR (i.status = 'aguarda_resposta' AND i.reply_deadline < now()))),
    'professionals', (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'professional' WHERE p.status = 'pending_verification'),
    'fee_people', (SELECT count(DISTINCT b.professional_id) FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
        WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND p.paid_at IS NOT NULL AND p.paid_method IN ('pix','dinheiro','outro')
          AND p.not_received_at IS NULL AND p.pro_fee_settled_at IS NULL),
    'jobs_review', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()),
    'jobs_review_late', (SELECT count(*) FROM public.jobs j WHERE j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.status = 'draft' AND j.ends_at > now()
        AND (j.submitted_at < now() - interval '12 hours' OR j.starts_at < now() + interval '24 hours')),
    'companies_review', (SELECT count(*) FROM public.companies c WHERE c.approval = 'pendente'),
    'support_open', (SELECT count(*) FROM public.support_requests s WHERE s.status = 'aberto'));
END $function$;
