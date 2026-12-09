-- "Não recebi" becomes a conversation about one payment, with attachments on both sides and GiraJob as the last word.
-- aberta (worker reported) → respondida (company sent proof) → resolvida (worker received) | com_girajob → resolvida (admin decided).

ALTER TABLE public.payments
  ADD COLUMN dispute_status text CHECK (dispute_status IS NULL OR dispute_status IN ('aberta','respondida','com_girajob','resolvida')),
  ADD COLUMN paid_pix_key text;

-- The Pix key the worker had when the company marked the payment as paid by Pix: the proof the company points to.
CREATE FUNCTION public.payments_snapshot_pix_key() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.kind = 'service' AND NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.paid_method = 'pix' THEN
    NEW.paid_pix_key := (SELECT p.pix_key FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id WHERE b.id = NEW.booking_id);
  ELSIF NEW.status <> 'paid' AND OLD.status = 'paid' THEN
    NEW.paid_pix_key := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_snapshot_pix_key BEFORE UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.payments_snapshot_pix_key();
-- Payments already marked as paid by Pix: best available is today's key.
UPDATE public.payments pay SET paid_pix_key = p.pix_key
FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id
WHERE b.id = pay.booking_id AND pay.kind = 'service' AND pay.status = 'paid' AND pay.paid_method = 'pix' AND pay.paid_pix_key IS NULL;

CREATE TABLE public.payment_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  side text NOT NULL CHECK (side IN ('profissional','empresa','girajob')),
  kind text NOT NULL CHECK (kind IN ('nao_recebi','comprovante','recebi','ainda_nao','decisao')),
  body text CHECK (body IS NULL OR char_length(body) <= 600),
  file_path text CHECK (file_path IS NULL OR (char_length(file_path) <= 300 AND file_path ~ '^[0-9a-f-]{36}/pagamentos/')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_messages_payment_idx ON public.payment_messages (payment_id, created_at);
ALTER TABLE public.payment_messages ENABLE ROW LEVEL SECURITY;
-- Read through payment_thread(); no direct client access.
REVOKE ALL ON public.payment_messages FROM anon, authenticated;

-- Who takes part in a payment's conversation.
CREATE FUNCTION public.payment_party(_payment uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE
    WHEN b.professional_id = auth.uid() THEN 'profissional'
    WHEN public.company_can(pay.company_id, 'financeiro') THEN 'empresa'
    WHEN public.has_role(auth.uid(), 'admin') THEN 'girajob'
  END
  FROM public.payments pay JOIN public.bookings b ON b.id = pay.booking_id
  WHERE pay.id = _payment AND pay.kind = 'service'
$$;
REVOKE EXECUTE ON FUNCTION public.payment_party(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.payment_party(uuid) TO authenticated;

-- Attachments live in the private 'documents' bucket under the uploader's folder; the other side of the
-- conversation (and admin) may read a file only once it is attached to a message of a payment they take part in.
CREATE POLICY "payment attachments readable by the parties" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'documents' AND name ~ '^[0-9a-f-]{36}/pagamentos/' AND EXISTS (
    SELECT 1 FROM public.payment_messages m WHERE m.file_path = storage.objects.name AND public.payment_party(m.payment_id) IS NOT NULL)
);

CREATE FUNCTION public.check_payment_file(_file text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF _file IS NULL OR btrim(_file) = '' THEN RETURN NULL; END IF;
  IF _file !~ '^[0-9a-f-]{36}/pagamentos/' THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
  RETURN _file;
END $$;

-- 1 · Worker: "Não recebi", with an optional print. Replaces the earlier two-argument version.
DROP FUNCTION IF EXISTS public.report_payment_not_received(uuid, text);
CREATE FUNCTION public.report_payment_not_received(_payment uuid, _note text DEFAULT NULL, _file text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pay public.payments; b public.bookings; v_title text; v_owner uuid; v_name text; v_note text := nullif(left(btrim(coalesce(_note,'')), 600), ''); v_file text;
BEGIN
  SELECT * INTO pay FROM public.payments WHERE id = _payment AND kind = 'service' FOR UPDATE;
  IF FOUND THEN SELECT * INTO b FROM public.bookings WHERE id = pay.booking_id; END IF;
  IF pay.id IS NULL OR b.id IS NULL OR auth.uid() IS NULL OR b.professional_id <> auth.uid() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF pay.status <> 'paid' OR pay.paid_method IS NULL OR pay.paid_method NOT IN ('pix','dinheiro','outro') THEN
    RAISE EXCEPTION 'A empresa ainda não marcou este pagamento como pago';
  END IF;
  IF pay.dispute_status IN ('aberta','respondida','com_girajob') THEN RAISE EXCEPTION 'Você já avisou que não recebeu. Acompanhe pela conversa.'; END IF;
  v_file := public.check_payment_file(_file);
  IF v_file IS NOT NULL AND split_part(v_file, '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
  UPDATE public.payments SET not_received_at = now(), not_received_note = left(v_note, 300), dispute_status = 'aberta', updated_at = now() WHERE id = pay.id;
  INSERT INTO public.payment_messages (payment_id, author_id, side, kind, body, file_path) VALUES (pay.id, auth.uid(), 'profissional', 'nao_recebi', v_note, v_file);
  SELECT title INTO v_title FROM public.jobs WHERE id = b.job_id;
  SELECT owner_id INTO v_owner FROM public.companies WHERE id = pay.company_id;
  SELECT coalesce(full_name, 'Um profissional') INTO v_name FROM public.profiles WHERE id = b.professional_id;
  PERFORM public.write_audit('payment_not_received', 'payment', pay.id, jsonb_build_object('job_id', b.job_id, 'note', v_note, 'file', v_file IS NOT NULL));
  PERFORM public.notify(v_owner, 'Pagamento não recebido',
    v_name || ' avisou que não recebeu a diária do ' || v_title || '. Responda com o comprovante.',
    '/contratante/pagamentos', 'ocorrencia', true, jsonb_build_object('payment_id', pay.id, 'job_id', b.job_id));
END $$;

-- 2 · Company (owner, or a member with Financeiro): the proof.
CREATE FUNCTION public.reply_payment_dispute(_payment uuid, _text text, _file text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pay public.payments; b public.bookings; v_file text; v_title text;
BEGIN
  SELECT * INTO pay FROM public.payments WHERE id = _payment AND kind = 'service' FOR UPDATE;
  IF NOT FOUND OR public.payment_party(_payment) IS DISTINCT FROM 'empresa' THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF pay.dispute_status NOT IN ('aberta','respondida') THEN RAISE EXCEPTION 'Esta conversa não espera resposta da empresa'; END IF;
  v_file := public.check_payment_file(_file);
  IF v_file IS NOT NULL AND split_part(v_file, '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
  IF v_file IS NULL AND char_length(btrim(coalesce(_text, ''))) < 5 THEN RAISE EXCEPTION 'Anexe o comprovante ou explique o que aconteceu'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = pay.booking_id;
  INSERT INTO public.payment_messages (payment_id, author_id, side, kind, body, file_path)
  VALUES (pay.id, auth.uid(), 'empresa', 'comprovante', nullif(left(btrim(coalesce(_text, '')), 600), ''), v_file);
  UPDATE public.payments SET dispute_status = 'respondida', updated_at = now() WHERE id = pay.id;
  SELECT title INTO v_title FROM public.jobs WHERE id = b.job_id;
  PERFORM public.write_audit('payment_dispute_replied', 'payment', pay.id, jsonb_build_object('file', v_file IS NOT NULL));
  PERFORM public.notify(b.professional_id, 'A empresa respondeu sobre o pagamento',
    'Veja o comprovante da diária do ' || v_title || ' e diga se recebeu.', '/profissional/agenda', 'pagamento', true, jsonb_build_object('payment_id', pay.id));
END $$;

-- 3 · Worker after the proof: received (closed) or still not (goes to GiraJob).
CREATE FUNCTION public.answer_payment_dispute(_payment uuid, _received boolean, _text text DEFAULT NULL, _file text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pay public.payments; b public.bookings; v_file text; v_title text; a record;
BEGIN
  SELECT * INTO pay FROM public.payments WHERE id = _payment AND kind = 'service' FOR UPDATE;
  IF NOT FOUND OR public.payment_party(_payment) IS DISTINCT FROM 'profissional' THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF pay.dispute_status NOT IN ('aberta','respondida') THEN RAISE EXCEPTION 'Esta conversa já está com a GiraJob ou foi encerrada'; END IF;
  IF NOT _received AND pay.dispute_status <> 'respondida' THEN RAISE EXCEPTION 'Espere a resposta da empresa'; END IF;
  v_file := public.check_payment_file(_file);
  IF v_file IS NOT NULL AND split_part(v_file, '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = pay.booking_id;
  SELECT title INTO v_title FROM public.jobs WHERE id = b.job_id;
  INSERT INTO public.payment_messages (payment_id, author_id, side, kind, body, file_path)
  VALUES (pay.id, auth.uid(), 'profissional', CASE WHEN _received THEN 'recebi' ELSE 'ainda_nao' END, nullif(left(btrim(coalesce(_text, '')), 600), ''), v_file);
  IF _received THEN
    UPDATE public.payments SET dispute_status = 'resolvida', not_received_at = NULL, not_received_note = NULL, updated_at = now() WHERE id = pay.id;
    PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = pay.company_id), 'Pagamento resolvido',
      'O profissional confirmou que recebeu a diária do ' || v_title || '.', '/contratante/pagamentos', 'pagamento', false, jsonb_build_object('payment_id', pay.id));
  ELSE
    UPDATE public.payments SET dispute_status = 'com_girajob', updated_at = now() WHERE id = pay.id;
    FOR a IN SELECT DISTINCT user_id FROM public.user_roles WHERE role = 'admin' LOOP
      PERFORM public.notify(a.user_id, 'Pagamento em disputa', 'Mesmo com o comprovante, o profissional diz que não recebeu a diária do ' || v_title || '.',
        '/admin/financeiro', 'ocorrencia', true, jsonb_build_object('payment_id', pay.id));
    END LOOP;
  END IF;
  PERFORM public.write_audit(CASE WHEN _received THEN 'payment_dispute_received' ELSE 'payment_dispute_escalated' END, 'payment', pay.id, '{}'::jsonb);
END $$;

-- 4 · GiraJob decides. 'pago': closed as paid. 'nao_pago': the payment goes back to pending so the company pays again.
CREATE FUNCTION public.admin_resolve_payment_dispute(_payment uuid, _paid boolean, _text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pay public.payments; b public.bookings; v_title text; v_msg text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO pay FROM public.payments WHERE id = _payment AND kind = 'service' FOR UPDATE;
  IF NOT FOUND OR pay.dispute_status IS NULL OR pay.dispute_status = 'resolvida' THEN RAISE EXCEPTION 'Não há disputa aberta neste pagamento'; END IF;
  IF char_length(btrim(coalesce(_text, ''))) < 5 THEN RAISE EXCEPTION 'Escreva a explicação da decisão'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = pay.booking_id;
  SELECT title INTO v_title FROM public.jobs WHERE id = b.job_id;
  INSERT INTO public.payment_messages (payment_id, author_id, side, kind, body)
  VALUES (pay.id, auth.uid(), 'girajob', 'decisao', (CASE WHEN _paid THEN 'Decisão: pagamento confirmado. ' ELSE 'Decisão: pagamento não confirmado. ' END) || left(btrim(_text), 500));
  IF _paid THEN
    UPDATE public.payments SET dispute_status = 'resolvida', not_received_at = NULL, not_received_note = NULL, updated_at = now() WHERE id = pay.id;
    v_msg := 'A GiraJob analisou os comprovantes e confirmou o pagamento da diária do ' || v_title || '.';
  ELSE
    UPDATE public.payments SET dispute_status = 'resolvida', status = 'pending', paid_at = NULL, paid_method = NULL, paid_by = NULL,
      paid_marked_at = NULL, not_received_at = NULL, not_received_note = NULL, updated_at = now() WHERE id = pay.id;
    v_msg := 'A GiraJob não encontrou prova do pagamento da diária do ' || v_title || '. O pagamento voltou para pendente.';
  END IF;
  PERFORM public.write_audit('payment_dispute_decided', 'payment', pay.id, jsonb_build_object('paid', _paid));
  PERFORM public.notify(b.professional_id, 'Decisão sobre o pagamento', v_msg, '/profissional/agenda', 'pagamento', true, jsonb_build_object('payment_id', pay.id));
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = pay.company_id), 'Decisão sobre o pagamento', v_msg,
    '/contratante/pagamentos', 'pagamento', true, jsonb_build_object('payment_id', pay.id));
END $$;

-- The conversation: header + messages. Masks the Pix key for the company side (they already know it).
CREATE FUNCTION public.payment_thread(_payment uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_party text := public.payment_party(_payment); v jsonb;
BEGIN
  IF v_party IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT jsonb_build_object(
    'party', v_party, 'status', pay.dispute_status, 'job', j.title, 'starts_at', b.starts_at,
    'worker', coalesce(p.full_name, 'Profissional'), 'company', c.name,
    'amount', pay.gross_amount + coalesce((SELECT bb.amount FROM public.booking_bonuses bb WHERE bb.booking_id = b.id), 0),
    'paid_method', pay.paid_method, 'paid_at', pay.paid_at, 'paid_pix_key', pay.paid_pix_key,
    'pix_key_now', CASE WHEN v_party IN ('profissional','girajob') THEN p.pix_key END,
    'messages', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'side', m.side, 'kind', m.kind, 'body', m.body, 'file_path', m.file_path,
        'created_at', m.created_at, 'author', coalesce(ap.full_name, CASE m.side WHEN 'girajob' THEN 'Equipe GiraJob' ELSE NULL END)) ORDER BY m.created_at)
      FROM public.payment_messages m LEFT JOIN public.profiles ap ON ap.id = m.author_id WHERE m.payment_id = pay.id), '[]'::jsonb))
  INTO v
  FROM public.payments pay JOIN public.bookings b ON b.id = pay.booking_id JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = pay.company_id JOIN public.profiles p ON p.id = b.professional_id
  WHERE pay.id = _payment;
  RETURN v;
END $$;

CREATE FUNCTION public.admin_payment_disputes() RETURNS TABLE(payment_id uuid, status text, job text, worker text, company text, amount numeric, opened_at timestamptz, last_at timestamptz, messages integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT pay.id, pay.dispute_status, j.title, coalesce(p.full_name, 'Profissional'), c.name, pay.gross_amount,
    (SELECT min(m.created_at) FROM public.payment_messages m WHERE m.payment_id = pay.id),
    (SELECT max(m.created_at) FROM public.payment_messages m WHERE m.payment_id = pay.id),
    (SELECT count(*)::integer FROM public.payment_messages m WHERE m.payment_id = pay.id)
  FROM public.payments pay JOIN public.bookings b ON b.id = pay.booking_id JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = pay.company_id JOIN public.profiles p ON p.id = b.professional_id
  WHERE pay.kind = 'service' AND pay.dispute_status IN ('aberta','respondida','com_girajob')
  ORDER BY (pay.dispute_status = 'com_girajob') DESC, 7
  LIMIT 200;
END $$;

-- The worker's pay lines now carry the conversation state.
DROP FUNCTION IF EXISTS public.my_booking_payments();
CREATE FUNCTION public.my_booking_payments()
 RETURNS TABLE(booking_id uuid, payment_id uuid, status text, paid_method text, paid_at timestamptz, payer text, not_received_at timestamptz, dispute_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select b.id, pay.id, coalesce(pay.status,'pending'), pay.paid_method, pay.paid_at, j.payer, pay.not_received_at, pay.dispute_status
  from public.bookings b
  join public.jobs j on j.id=b.job_id
  left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
  where b.professional_id = auth.uid() and b.status in ('confirmed','completed')
$function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['report_payment_not_received(uuid, text, text)', 'reply_payment_dispute(uuid, text, text)',
    'answer_payment_dispute(uuid, boolean, text, text)', 'admin_resolve_payment_dispute(uuid, boolean, text)',
    'payment_thread(uuid)', 'admin_payment_disputes()', 'my_booking_payments()']
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
