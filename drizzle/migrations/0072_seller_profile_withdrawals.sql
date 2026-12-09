-- Seller onboarding and withdrawals.
-- After accepting the invite the seller fills "Seus dados" (full name, CPF or CNPJ, phone, Pix key) before using the area.
-- Withdrawals start from the seller: they ask for everything available, optionally with an invoice (nota fiscal) attached.
-- The commissions of an open request are reserved for it; admin pays (one Pix, outside the system) or refuses it.
-- platform_settings 'seller_invoice_required' (false by default) makes the invoice mandatory.

ALTER TABLE public.seller_settings
  ADD COLUMN IF NOT EXISTS full_name text CHECK (full_name IS NULL OR char_length(full_name) <= 120),
  ADD COLUMN IF NOT EXISTS document text CHECK (document IS NULL OR char_length(document) <= 20),
  ADD COLUMN IF NOT EXISTS phone text CHECK (phone IS NULL OR char_length(phone) <= 20),
  ADD COLUMN IF NOT EXISTS profile_done_at timestamptz;

CREATE TABLE IF NOT EXISTS public.seller_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  pix_key text NOT NULL,
  invoice_path text,
  invoice_number text CHECK (invoice_number IS NULL OR char_length(invoice_number) <= 60),
  status text NOT NULL DEFAULT 'pedido' CHECK (status IN ('pedido', 'pago', 'recusado', 'cancelado')),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 300),
  payout_id uuid REFERENCES public.seller_payouts(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_withdrawals_one_open ON public.seller_withdrawals (seller_id) WHERE status = 'pedido';
CREATE INDEX IF NOT EXISTS seller_withdrawals_seller_idx ON public.seller_withdrawals (seller_id, requested_at DESC);
ALTER TABLE public.seller_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_withdrawals FROM anon, authenticated;

ALTER TABLE public.seller_commissions ADD COLUMN IF NOT EXISTS withdrawal_id uuid REFERENCES public.seller_withdrawals(id);

INSERT INTO public.platform_settings (key, value) VALUES ('seller_invoice_required', 'false'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_valid_cpf(_v text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public'
AS $function$
DECLARE d text := regexp_replace(coalesce(_v, ''), '\D', '', 'g'); s int; r int; i int; k int;
BEGIN
  IF char_length(d) <> 11 OR d ~ '^(\d)\1{10}$' THEN RETURN false; END IF;
  FOR k IN 9..10 LOOP
    s := 0;
    FOR i IN 1..k LOOP s := s + substr(d, i, 1)::int * (k + 2 - i); END LOOP;
    r := (s * 10) % 11;
    IF r = 10 THEN r := 0; END IF;
    IF r <> substr(d, k + 1, 1)::int THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.seller_invoice_required()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT coalesce((SELECT value = 'true'::jsonb FROM public.platform_settings WHERE key = 'seller_invoice_required'), false) $function$;
REVOKE EXECUTE ON FUNCTION public.seller_invoice_required() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_invoice_required() TO authenticated;

-- What the seller filled in, for the gate and the "Meus dados" form. Null for someone who is not a seller.
CREATE OR REPLACE FUNCTION public.my_seller_profile()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.seller_settings; p public.profiles;
BEGIN
  IF NOT public.has_role(auth.uid(), 'seller'::public.app_role) THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.seller_settings WHERE seller_id = auth.uid();
  SELECT * INTO p FROM public.profiles WHERE id = auth.uid();
  RETURN jsonb_build_object('full_name', coalesce(s.full_name, p.full_name), 'document', s.document, 'phone', coalesce(s.phone, p.phone),
    'pix_key', s.pix_key, 'done', s.profile_done_at IS NOT NULL);
END $function$;
REVOKE EXECUTE ON FUNCTION public.my_seller_profile() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_seller_profile() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_my_seller_profile(_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE n text := btrim(coalesce(_data->>'full_name', '')); doc text := btrim(coalesce(_data->>'document', ''));
  ph text := btrim(coalesce(_data->>'phone', '')); pix text := btrim(coalesce(_data->>'pix_key', ''));
  dd text := regexp_replace(doc, '\D', '', 'g'); pd text := regexp_replace(ph, '\D', '', 'g');
BEGIN
  IF NOT public.has_role(auth.uid(), 'seller'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF char_length(n) < 5 OR n !~ '\s' THEN RAISE EXCEPTION 'Informe o seu nome completo'; END IF;
  IF char_length(dd) NOT IN (11, 14) THEN RAISE EXCEPTION 'Informe o seu CPF ou o CNPJ'; END IF;
  IF char_length(dd) = 11 AND NOT public.is_valid_cpf(dd) THEN RAISE EXCEPTION 'CPF inválido'; END IF;
  IF char_length(pd) NOT IN (10, 11) THEN RAISE EXCEPTION 'Informe o seu telefone com DDD'; END IF;
  IF char_length(pix) < 3 THEN RAISE EXCEPTION 'Informe a sua chave Pix'; END IF;
  INSERT INTO public.seller_settings (seller_id, months, full_name, document, phone, pix_key, profile_done_at)
  VALUES (auth.uid(), 12, left(n, 120), left(doc, 20), left(ph, 20), left(pix, 140), now())
  ON CONFLICT (seller_id) DO UPDATE SET full_name = EXCLUDED.full_name, document = EXCLUDED.document, phone = EXCLUDED.phone,
    pix_key = EXCLUDED.pix_key, profile_done_at = coalesce(seller_settings.profile_done_at, now()), updated_at = now();
  PERFORM public.write_audit('seller_profile', 'profile', auth.uid(), '{}'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_my_seller_profile(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_my_seller_profile(jsonb) TO authenticated;

-- The seller asks for everything available. The invoice is a file the seller uploaded to their own folder.
CREATE OR REPLACE FUNCTION public.request_seller_withdrawal(_invoice_path text DEFAULT NULL, _invoice_number text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); s public.seller_settings; wid uuid; total numeric;
  f text := nullif(btrim(coalesce(_invoice_path, '')), ''); num text := nullif(left(btrim(coalesce(_invoice_number, '')), 60), '');
BEGIN
  IF NOT public.has_role(me, 'seller'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO s FROM public.seller_settings WHERE seller_id = me;
  IF s.profile_done_at IS NULL OR s.pix_key IS NULL THEN RAISE EXCEPTION 'Preencha os seus dados e a chave Pix em Meus dados'; END IF;
  IF f IS NOT NULL AND f !~ ('^' || me::text || '/notas/[^/]+$') THEN RAISE EXCEPTION 'Anexo inválido'; END IF;
  IF f IS NULL AND public.seller_invoice_required() THEN RAISE EXCEPTION 'Anexe a nota fiscal do valor do saque'; END IF;
  IF EXISTS (SELECT 1 FROM public.seller_withdrawals WHERE seller_id = me AND status = 'pedido') THEN
    RAISE EXCEPTION 'Você já tem um saque pedido. Aguarde a GiraJob pagar ou cancele o pedido.';
  END IF;
  PERFORM public.refresh_seller_commissions();
  SELECT coalesce(sum(amount), 0) INTO total FROM public.seller_commissions WHERE seller_id = me AND payout_id IS NULL AND withdrawal_id IS NULL;
  IF total <= 0 THEN RAISE EXCEPTION 'Não há saldo para sacar'; END IF;
  INSERT INTO public.seller_withdrawals (seller_id, amount, pix_key, invoice_path, invoice_number)
  VALUES (me, total, s.pix_key, f, num) RETURNING id INTO wid;
  UPDATE public.seller_commissions SET withdrawal_id = wid WHERE seller_id = me AND payout_id IS NULL AND withdrawal_id IS NULL;
  PERFORM public.write_audit('seller_withdrawal_requested', 'profile', me, jsonb_build_object('amount', total, 'withdrawal', wid, 'invoice', f IS NOT NULL));
  RETURN total;
END $function$;
REVOKE EXECUTE ON FUNCTION public.request_seller_withdrawal(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_seller_withdrawal(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_seller_withdrawal(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.seller_withdrawals SET status = 'cancelado', decided_at = now(), decided_by = auth.uid()
  WHERE id = _id AND seller_id = auth.uid() AND status = 'pedido';
  IF NOT FOUND THEN RAISE EXCEPTION 'Este pedido não pode mais ser cancelado'; END IF;
  UPDATE public.seller_commissions SET withdrawal_id = NULL WHERE withdrawal_id = _id AND payout_id IS NULL;
END $function$;
REVOKE EXECUTE ON FUNCTION public.cancel_seller_withdrawal(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cancel_seller_withdrawal(uuid) TO authenticated;

-- Admin inbox: open requests first, then the last 60 days.
CREATE OR REPLACE FUNCTION public.admin_seller_withdrawals()
RETURNS TABLE(id uuid, seller_id uuid, seller text, document text, phone text, amount numeric, pix_key text, invoice_path text,
  invoice_number text, status text, reason text, requested_at timestamptz, decided_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT w.id, w.seller_id, coalesce(s.full_name, p.full_name), s.document, coalesce(s.phone, p.phone), w.amount, w.pix_key, w.invoice_path,
    w.invoice_number, w.status, w.reason, w.requested_at, w.decided_at
  FROM public.seller_withdrawals w
  JOIN public.profiles p ON p.id = w.seller_id
  LEFT JOIN public.seller_settings s ON s.seller_id = w.seller_id
  WHERE w.status = 'pedido' OR w.requested_at > now() - interval '60 days'
  ORDER BY (w.status = 'pedido') DESC, w.requested_at DESC
  LIMIT 200;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_seller_withdrawals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_seller_withdrawals() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_pay_withdrawal(_id uuid, _note text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE w public.seller_withdrawals; pid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO w FROM public.seller_withdrawals WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'pedido' THEN RAISE EXCEPTION 'Este pedido já foi resolvido'; END IF;
  INSERT INTO public.seller_payouts (seller_id, amount, note, paid_by)
  VALUES (w.seller_id, w.amount, coalesce(nullif(left(btrim(coalesce(_note, '')), 200), ''), 'Saque' || coalesce(' · nota ' || w.invoice_number, '')), auth.uid())
  RETURNING id INTO pid;
  UPDATE public.seller_commissions SET payout_id = pid WHERE withdrawal_id = _id AND payout_id IS NULL;
  UPDATE public.seller_withdrawals SET status = 'pago', payout_id = pid, decided_at = now(), decided_by = auth.uid() WHERE id = _id;
  PERFORM public.notify(w.seller_id, 'Saque pago', 'A GiraJob pagou o seu saque de R$ ' || replace(to_char(w.amount, 'FM999999990.00'), '.', ',') || ' no Pix ' || w.pix_key || '.', '/vendedor/ganhos', NULL, false, '{}'::jsonb);
  PERFORM public.write_audit('seller_paid', 'profile', w.seller_id, jsonb_build_object('amount', w.amount, 'payout', pid, 'withdrawal', _id));
  RETURN w.amount;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pay_withdrawal(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pay_withdrawal(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_reject_withdrawal(_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE w public.seller_withdrawals; r text := nullif(left(btrim(coalesce(_reason, '')), 300), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF r IS NULL THEN RAISE EXCEPTION 'Diga o motivo para o vendedor'; END IF;
  SELECT * INTO w FROM public.seller_withdrawals WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'pedido' THEN RAISE EXCEPTION 'Este pedido já foi resolvido'; END IF;
  UPDATE public.seller_withdrawals SET status = 'recusado', reason = r, decided_at = now(), decided_by = auth.uid() WHERE id = _id;
  UPDATE public.seller_commissions SET withdrawal_id = NULL WHERE withdrawal_id = _id AND payout_id IS NULL;
  PERFORM public.notify(w.seller_id, 'Saque não aprovado', r, '/vendedor/ganhos', NULL, false, '{}'::jsonb);
  PERFORM public.write_audit('seller_withdrawal_rejected', 'profile', w.seller_id, jsonb_build_object('withdrawal', _id, 'reason', r));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_reject_withdrawal(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_withdrawal(uuid, text) TO authenticated;

-- Paying everything at once still works and closes an open request with the same payout.
CREATE OR REPLACE FUNCTION public.admin_pay_seller(_seller uuid, _note text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE total numeric; pid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.refresh_seller_commissions();
  SELECT coalesce(sum(amount), 0) INTO total FROM public.seller_commissions WHERE seller_id = _seller AND payout_id IS NULL;
  IF total <= 0 THEN RAISE EXCEPTION 'Nada a pagar para este vendedor'; END IF;
  INSERT INTO public.seller_payouts (seller_id, amount, note, paid_by) VALUES (_seller, total, nullif(left(btrim(coalesce(_note, '')), 200), ''), auth.uid())
  RETURNING id INTO pid;
  UPDATE public.seller_commissions SET payout_id = pid WHERE seller_id = _seller AND payout_id IS NULL;
  UPDATE public.seller_withdrawals SET status = 'pago', payout_id = pid, decided_at = now(), decided_by = auth.uid()
  WHERE seller_id = _seller AND status = 'pedido';
  PERFORM public.notify(_seller, 'Comissão paga', 'A GiraJob pagou R$ ' || replace(to_char(total, 'FM999999990.00'), '.', ',') || ' de comissão.', '/vendedor/ganhos', NULL, false, '{}'::jsonb);
  PERFORM public.write_audit('seller_paid', 'profile', _seller, jsonb_build_object('amount', total, 'payout', pid));
  RETURN total;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pay_seller(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pay_seller(uuid, text) TO authenticated;

-- The seller's statement now also carries their data, what is available to withdraw and their requests.
CREATE OR REPLACE FUNCTION public.seller_statement()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); s public.seller_settings;
BEGIN
  IF NOT public.has_role(me, 'seller'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.refresh_seller_commissions();
  SELECT * INTO s FROM public.seller_settings WHERE seller_id = me;
  RETURN jsonb_build_object(
    'terms', jsonb_build_object('pro_fee_pct', coalesce(s.pro_fee_pct, 20), 'company_pct', coalesce(s.company_pct, 20),
      'months', CASE WHEN s.seller_id IS NULL THEN 12 ELSE s.months END, 'active', coalesce(s.active, true), 'pix_key', s.pix_key),
    'profile_done', s.profile_done_at IS NOT NULL,
    'invoice_required', public.seller_invoice_required(),
    'workers', (SELECT count(*) FROM public.profiles w WHERE w.referred_by = me),
    'workers_worked', (SELECT count(*) FROM public.profiles w WHERE w.referred_by = me AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.id AND b.checked_in_at IS NOT NULL)),
    'companies', (SELECT count(*) FROM public.companies c WHERE c.seller_id = me),
    'earned_month', coalesce((SELECT sum(amount) FROM public.seller_commissions WHERE seller_id = me AND earned_at >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'), 0),
    'unpaid', coalesce((SELECT sum(amount) FROM public.seller_commissions WHERE seller_id = me AND payout_id IS NULL), 0),
    'available', coalesce((SELECT sum(amount) FROM public.seller_commissions WHERE seller_id = me AND payout_id IS NULL AND withdrawal_id IS NULL), 0),
    'paid', coalesce((SELECT sum(amount) FROM public.seller_payouts WHERE seller_id = me), 0),
    'recent', coalesce((SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
        SELECT jsonb_build_object('at', c.earned_at, 'kind', c.kind, 'who', split_part(coalesce(nullif(btrim(p.full_name), ''), 'Alguém'), ' ', 1),
          'base', c.base_amount, 'pct', c.pct, 'amount', c.amount, 'paid', c.payout_id IS NOT NULL, 'requested', c.withdrawal_id IS NOT NULL AND c.payout_id IS NULL) AS x
        FROM public.seller_commissions c LEFT JOIN public.profiles p ON p.id = c.professional_id
        WHERE c.seller_id = me ORDER BY c.earned_at DESC LIMIT 50) y), '[]'::jsonb),
    'payouts', coalesce((SELECT jsonb_agg(jsonb_build_object('at', o.paid_at, 'amount', o.amount, 'note', o.note) ORDER BY o.paid_at DESC)
        FROM public.seller_payouts o WHERE o.seller_id = me), '[]'::jsonb),
    'withdrawals', coalesce((SELECT jsonb_agg(jsonb_build_object('id', w.id, 'at', w.requested_at, 'amount', w.amount, 'status', w.status,
          'reason', w.reason, 'invoice', w.invoice_path IS NOT NULL, 'invoice_number', w.invoice_number, 'decided_at', w.decided_at) ORDER BY w.requested_at DESC)
        FROM (SELECT * FROM public.seller_withdrawals WHERE seller_id = me ORDER BY requested_at DESC LIMIT 20) w), '[]'::jsonb));
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_statement() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_statement() TO authenticated;

-- Admin list of sellers gains the seller's own data and any open request.
DROP FUNCTION IF EXISTS public.admin_sellers();
CREATE FUNCTION public.admin_sellers()
RETURNS TABLE(seller_id uuid, full_name text, email text, pro_fee_pct numeric, company_pct numeric, months integer, active boolean,
  pix_key text, workers bigint, workers_worked bigint, companies bigint, earned_total numeric, unpaid numeric, last_payout timestamptz,
  document text, phone text, profile_done boolean, requested numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.refresh_seller_commissions();
  RETURN QUERY
  SELECT r.user_id, coalesce(s.full_name, p.full_name), u.email::text, coalesce(s.pro_fee_pct, 20), coalesce(s.company_pct, 20),
    CASE WHEN s.seller_id IS NULL THEN 12 ELSE s.months END, coalesce(s.active, true), s.pix_key,
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = r.user_id),
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = r.user_id AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.id AND b.checked_in_at IS NOT NULL)),
    (SELECT count(*) FROM public.companies c WHERE c.seller_id = r.user_id),
    coalesce((SELECT sum(c.amount) FROM public.seller_commissions c WHERE c.seller_id = r.user_id), 0),
    coalesce((SELECT sum(c.amount) FROM public.seller_commissions c WHERE c.seller_id = r.user_id AND c.payout_id IS NULL), 0),
    (SELECT max(o.paid_at) FROM public.seller_payouts o WHERE o.seller_id = r.user_id),
    s.document, coalesce(s.phone, p.phone), s.profile_done_at IS NOT NULL,
    (SELECT w.amount FROM public.seller_withdrawals w WHERE w.seller_id = r.user_id AND w.status = 'pedido')
  FROM public.user_roles r
  JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  LEFT JOIN public.seller_settings s ON s.seller_id = r.user_id
  WHERE r.role = 'seller'
  ORDER BY 2;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_sellers() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_sellers() TO authenticated;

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
    'support_open', (SELECT count(*) FROM public.support_requests s WHERE s.status = 'aberto'),
    'seller_withdrawals', (SELECT count(*) FROM public.seller_withdrawals w WHERE w.status = 'pedido'));
END $function$;

NOTIFY pgrst, 'reload schema';
