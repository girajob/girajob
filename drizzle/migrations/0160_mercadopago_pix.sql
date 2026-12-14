-- Mercado Pago (Checkout Transparente, Orders API): Pix with automatic confirmation for what is paid TO GiraJob:
--   * the professional's open usage fees (company paid them directly);
--   * the company's GiraJob charges: plan, extra events, single jobs and the event deposit when GiraJob pays the team.
-- The server (TanStack server functions, secret MERCADOPAGO_ACCESS_TOKEN) creates the order; payment is confirmed only
-- by reading the order back from Mercado Pago (webhook or polling), never from what the browser says.
CREATE TABLE IF NOT EXISTS public.mp_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose IN ('taxa_profissional', 'cobranca_empresa')),
  created_by uuid NOT NULL,
  professional_id uuid,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  payment_ids uuid[] NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL,
  method text NOT NULL DEFAULT 'pix' CHECK (method IN ('pix')),
  status text NOT NULL DEFAULT 'criando' CHECK (status IN ('criando', 'aguardando', 'pago', 'expirado', 'falhou', 'substituido')),
  mp_order_id text UNIQUE,
  mp_status text,
  qr_code text,
  qr_base64 text,
  ticket_url text,
  expires_at timestamptz,
  paid_at timestamptz,
  paid_amount numeric(12,2),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mp_charges_creator_idx ON public.mp_charges (created_by, created_at DESC);
ALTER TABLE public.mp_charges ENABLE ROW LEVEL SECURITY;

-- ───── internal effects, shared by the admin buttons and Mercado Pago ─────
CREATE OR REPLACE FUNCTION public.billing_mark_paid_internal(_payment uuid, _by uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE x public.payments; c public.companies; s public.seller_settings; amount numeric;
BEGIN
  SELECT * INTO x FROM public.payments WHERE id = _payment AND kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'Esta cobrança já foi resolvida'; END IF;
  amount := coalesce(nullif(x.total_charge, 0), x.gross_amount);
  UPDATE public.payments SET status = 'paid', paid_at = now(), paid_method = 'pix', paid_by = _by, paid_marked_at = now(),
    paid_note = nullif(left(btrim(coalesce(_note, '')), 200), ''), updated_at = now() WHERE id = x.id;
  IF x.kind = 'vaga_avulsa' THEN
    INSERT INTO public.company_billing (company_id, plan_id, credits)
    VALUES (x.company_id, (SELECT id FROM public.plans WHERE kind = 'avulsa' ORDER BY created_at LIMIT 1), coalesce(x.quantity, 1))
    ON CONFLICT (company_id) DO UPDATE SET credits = public.company_billing.credits + coalesce(x.quantity, 1), updated_at = now();
  END IF;
  SELECT * INTO c FROM public.companies WHERE id = x.company_id;
  IF EXISTS (SELECT 1 FROM public.company_billing b WHERE b.company_id = c.id AND b.billing_blocked)
     AND NOT EXISTS (SELECT 1 FROM public.payments y WHERE y.company_id = c.id AND y.kind IN ('plano_mensal', 'excedente') AND y.status = 'pending'
                       AND y.due_date + 5 <= (now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN
    UPDATE public.companies SET blocked = false, blocked_reason = NULL WHERE id = c.id;
    UPDATE public.company_billing SET billing_blocked = false, updated_at = now() WHERE company_id = c.id;
  END IF;
  IF x.kind IN ('plano_mensal', 'excedente') AND c.seller_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = c.seller_id AND r.role = 'seller') THEN
    SELECT * INTO s FROM public.seller_settings WHERE seller_id = c.seller_id;
    IF coalesce(s.active, true) AND (s.seller_id IS NULL AND now() <= c.created_at + interval '12 months'
         OR s.seller_id IS NOT NULL AND (s.months IS NULL OR now() <= c.created_at + make_interval(months => s.months))) THEN
      INSERT INTO public.seller_commissions (seller_id, kind, payment_id, company_id, base_amount, pct, amount, earned_at)
      VALUES (c.seller_id, 'mensalidade', x.id, c.id, amount, coalesce(s.company_pct, 20), round(amount * coalesce(s.company_pct, 20) / 100, 2), now())
      ON CONFLICT (payment_id, kind) DO NOTHING;
    END IF;
  END IF;
  IF c.owner_id IS NOT NULL THEN
    PERFORM public.notify(c.owner_id, 'Pagamento confirmado',
      CASE WHEN x.kind = 'vaga_avulsa' THEN 'Suas vagas avulsas já estão liberadas para publicar.' ELSE 'Recebemos o pagamento de ' || coalesce(x.description, 'sua cobrança') || '. Obrigado!' END,
      CASE WHEN x.kind = 'vaga_avulsa' THEN '/contratante/vagas/nova' ELSE '/contratante/financeiro' END, NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit('billing_paid', 'payment', x.id, jsonb_build_object('amount', amount, 'kind', x.kind, 'note', _note));
END $function$;
REVOKE EXECUTE ON FUNCTION public.billing_mark_paid_internal(uuid, uuid, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_mark_billing_paid(_payment uuid, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.billing_mark_paid_internal(_payment, auth.uid(), _note);
END $function$;

CREATE OR REPLACE FUNCTION public.deposit_mark_received_internal(_payment uuid, _by uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE dep public.payments; v_title text; v_owner uuid;
BEGIN
  SELECT * INTO dep FROM public.payments WHERE id = _payment AND kind = 'payout_deposit' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada'; END IF;
  IF dep.status <> 'pending' THEN RAISE EXCEPTION 'Este depósito já foi marcado'; END IF;
  UPDATE public.payments SET status = 'paid', paid_at = now(), paid_by = _by, paid_marked_at = now(), reconciled_at = now(), updated_at = now() WHERE id = dep.id;
  PERFORM public.write_audit('payout_deposit_received', 'payment', dep.id, jsonb_build_object('total', dep.total_charge, 'by_mercadopago', _by IS NULL));
  SELECT title INTO v_title FROM public.jobs WHERE id::text = substr(dep.idempotency_key, 8);
  SELECT owner_id INTO v_owner FROM public.companies WHERE id = dep.company_id;
  PERFORM public.notify(v_owner, 'Pagamento recebido',
    'Recebemos seu pagamento do ' || coalesce(v_title, 'evento') || '. A GiraJob vai pagar cada pessoa da equipe.',
    '/contratante/pagamentos', 'pagamento', false, jsonb_build_object('payment_id', dep.id));
END $function$;
REVOKE EXECUTE ON FUNCTION public.deposit_mark_received_internal(uuid, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_mark_deposit_received(_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.deposit_mark_received_internal(_payment, auth.uid());
END $function$;

-- ───── starting a charge (the signed-in person; amounts always computed here) ─────
CREATE OR REPLACE FUNCTION public.mp_reuse_or_create(_purpose text, _company uuid, _ids uuid[], _amount numeric, _description text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.mp_charges; me uuid := auth.uid(); email text;
BEGIN
  SELECT u.email INTO email FROM auth.users u WHERE u.id = me;
  -- Same things, same amount, still valid for 30+ minutes: show the same Pix again instead of making a new one.
  SELECT * INTO c FROM public.mp_charges x
   WHERE x.created_by = me AND x.purpose = _purpose AND x.status = 'aguardando' AND x.amount = _amount
     AND x.payment_ids @> _ids AND x.payment_ids <@ _ids AND x.expires_at > now() + interval '30 minutes'
   ORDER BY x.created_at DESC LIMIT 1;
  IF c.id IS NOT NULL THEN
    RETURN jsonb_build_object('id', c.id, 'reuse', true, 'amount', c.amount, 'description', c.description, 'qr_code', c.qr_code,
      'qr_base64', c.qr_base64, 'ticket_url', c.ticket_url, 'expires_at', c.expires_at, 'email', email);
  END IF;
  -- Older open Pix for the same purpose stop being shown (if one is still paid, it is settled all the same).
  UPDATE public.mp_charges x SET status = 'substituido', updated_at = now()
   WHERE x.created_by = me AND x.purpose = _purpose AND x.status IN ('criando', 'aguardando') AND x.payment_ids && _ids;
  INSERT INTO public.mp_charges (purpose, created_by, professional_id, company_id, payment_ids, amount, description)
  VALUES (_purpose, me, CASE WHEN _purpose = 'taxa_profissional' THEN me END, _company, _ids, _amount, _description)
  RETURNING * INTO c;
  RETURN jsonb_build_object('id', c.id, 'reuse', false, 'amount', c.amount, 'description', c.description, 'email', email);
END $$;
REVOKE EXECUTE ON FUNCTION public.mp_reuse_or_create(text, uuid, uuid[], numeric, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mp_start_pro_fee_charge()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ids uuid[]; total numeric; n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT array_agg(payment_id ORDER BY payment_id), coalesce(sum(amount), 0), count(*) INTO ids, total, n FROM public.pro_open_fee_rows(auth.uid());
  IF n = 0 OR total <= 0 THEN RAISE EXCEPTION 'Você não tem taxas em aberto'; END IF;
  RETURN public.mp_reuse_or_create('taxa_profissional', NULL, ids, round(total, 2),
    'Taxa de uso GiraJob · ' || n || CASE WHEN n = 1 THEN ' evento' ELSE ' eventos' END);
END $$;

CREATE OR REPLACE FUNCTION public.mp_start_company_charge(_payment uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE x public.payments; total numeric; descr text;
BEGIN
  SELECT * INTO x FROM public.payments WHERE id = _payment AND kind IN ('plano_mensal', 'vaga_avulsa', 'excedente', 'payout_deposit');
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada'; END IF;
  IF NOT public.company_can(x.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'Esta cobrança já foi paga'; END IF;
  total := round(coalesce(nullif(x.total_charge, 0), x.gross_amount), 2);
  IF total IS NULL OR total <= 0 THEN RAISE EXCEPTION 'Cobrança sem valor'; END IF;
  descr := CASE x.kind
    WHEN 'payout_deposit' THEN 'GiraJob · pagamento da equipe · ' || coalesce((SELECT j.title FROM public.jobs j WHERE j.id::text = substr(x.idempotency_key, 8)), 'evento')
    ELSE 'GiraJob · ' || coalesce(x.description, CASE x.kind WHEN 'plano_mensal' THEN 'mensalidade' WHEN 'excedente' THEN 'eventos extras' ELSE 'vaga avulsa' END) END;
  RETURN public.mp_reuse_or_create('cobranca_empresa', x.company_id, ARRAY[x.id], total, left(descr, 140));
END $$;

-- The person's view of their Pix (only theirs).
CREATE OR REPLACE FUNCTION public.mp_my_charge(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', c.id, 'status', c.status, 'amount', c.amount, 'mp_order_id', c.mp_order_id, 'expires_at', c.expires_at, 'paid_at', c.paid_at)
  FROM public.mp_charges c WHERE c.id = _id AND (c.created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role));
$$;

-- ───── server only (service role): Mercado Pago's answers ─────
CREATE OR REPLACE FUNCTION public.mp_charge_created(_id uuid, _order text, _mp_status text, _qr text, _qr64 text, _ticket text, _expires timestamptz)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.mp_charges SET mp_order_id = _order, mp_status = _mp_status, qr_code = _qr, qr_base64 = _qr64, ticket_url = _ticket,
    expires_at = coalesce(_expires, now() + interval '1 day'), status = CASE WHEN status = 'criando' THEN 'aguardando' ELSE status END, updated_at = now()
  WHERE id = _id;
$$;

CREATE OR REPLACE FUNCTION public.mp_charge_failed(_id uuid, _error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.mp_charges SET status = 'falhou', error = left(_error, 500), updated_at = now() WHERE id = _id AND status = 'criando';
$$;

-- Order read back from Mercado Pago. Paid → apply what was bought (once). Expired/cancelled → closed.
CREATE OR REPLACE FUNCTION public.mp_order_update(_order text, _mp_status text, _paid boolean, _paid_amount numeric, _closed boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.mp_charges; pid uuid; n integer := 0;
BEGIN
  SELECT * INTO c FROM public.mp_charges WHERE mp_order_id = _order FOR UPDATE;
  IF NOT FOUND THEN RETURN 'desconhecido'; END IF;
  IF c.status = 'pago' THEN RETURN 'pago'; END IF;
  IF NOT _paid THEN
    UPDATE public.mp_charges SET mp_status = _mp_status, status = CASE WHEN _closed AND status IN ('aguardando', 'substituido') THEN 'expirado' ELSE status END, updated_at = now() WHERE id = c.id;
    RETURN (SELECT status FROM public.mp_charges WHERE id = c.id);
  END IF;
  IF coalesce(_paid_amount, 0) + 0.01 < c.amount THEN
    UPDATE public.mp_charges SET mp_status = _mp_status, error = 'Valor pago menor que o cobrado', updated_at = now() WHERE id = c.id;
    PERFORM public.write_audit('mp_underpaid', 'mp_charge', c.id, jsonb_build_object('order', _order, 'paid', _paid_amount, 'amount', c.amount));
    RETURN 'valor_menor';
  END IF;
  UPDATE public.mp_charges SET status = 'pago', mp_status = _mp_status, paid_at = now(), paid_amount = _paid_amount, updated_at = now() WHERE id = c.id;
  IF c.purpose = 'taxa_profissional' THEN
    UPDATE public.payments SET pro_fee_settled_at = now(), pro_fee_settled_by = NULL
     WHERE id = ANY (c.payment_ids) AND pro_fee_settled_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM public.notify(c.created_by, 'Taxa paga ✓',
      'Recebemos o Pix das suas taxas de uso. Você já pode se candidatar normalmente.', '/profissional/ganhos', 'pagamento', false, jsonb_build_object('charge', c.id));
  ELSE
    FOREACH pid IN ARRAY c.payment_ids LOOP
      IF EXISTS (SELECT 1 FROM public.payments p WHERE p.id = pid AND p.status = 'pending') THEN
        IF EXISTS (SELECT 1 FROM public.payments p WHERE p.id = pid AND p.kind = 'payout_deposit') THEN
          PERFORM public.deposit_mark_received_internal(pid, NULL);
        ELSE
          PERFORM public.billing_mark_paid_internal(pid, NULL, 'Mercado Pago ' || _order);
        END IF;
        n := n + 1;
      END IF;
    END LOOP;
  END IF;
  PERFORM public.write_audit('mp_paid', 'mp_charge', c.id, jsonb_build_object('order', _order, 'amount', _paid_amount, 'purpose', c.purpose, 'applied', n));
  RETURN 'pago';
END $$;

-- Open Pix to re-check (webhook missed): used by the robot-free polling of the server.
CREATE OR REPLACE FUNCTION public.mp_order_of(_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT mp_order_id FROM public.mp_charges WHERE id = _id;
$$;

REVOKE EXECUTE ON FUNCTION public.mp_charge_created(uuid, text, text, text, text, text, timestamptz) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mp_charge_failed(uuid, text) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mp_order_update(text, text, boolean, numeric, boolean) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mp_order_of(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mp_charge_created(uuid, text, text, text, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.mp_charge_failed(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mp_order_update(text, text, boolean, numeric, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.mp_order_of(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.mp_start_pro_fee_charge() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.mp_start_company_charge(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.mp_my_charge(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mp_start_pro_fee_charge() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mp_start_company_charge(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mp_my_charge(uuid) TO authenticated;

-- "A GiraJob paga por mim" is in development: new jobs can't choose it until platform_settings.girajob_pays_enabled = true.
-- Jobs that already have it keep working.
CREATE OR REPLACE FUNCTION public.guard_girajob_payer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.payer::text = 'girajob' AND (TG_OP = 'INSERT' OR OLD.payer::text IS DISTINCT FROM 'girajob')
     AND NOT coalesce((SELECT (value#>>'{}')::boolean FROM public.platform_settings WHERE key = 'girajob_pays_enabled'), false)
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '"A GiraJob paga por mim" ainda está em desenvolvimento. Escolha "Minha empresa paga diretamente".';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_girajob_payer ON public.jobs;
CREATE TRIGGER guard_girajob_payer BEFORE INSERT OR UPDATE OF payer ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.guard_girajob_payer();
