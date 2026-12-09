-- Sellers: invite by link, terms per seller and commission on the GiraJob fee of the workers they brought.
-- A worker belongs to the seller whose referral link they used (profiles.referred_by). Commission is earned only when
-- GiraJob actually received the fee: kept on a GiraJob-paid payout, or settled by admin when the company paid directly.
-- Company plans (kind 'mensalidade') use the same ledger once plans exist.

CREATE TABLE IF NOT EXISTS public.seller_settings (
  seller_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  pro_fee_pct numeric(5,2) NOT NULL DEFAULT 20 CHECK (pro_fee_pct >= 0 AND pro_fee_pct <= 100),
  company_pct numeric(5,2) NOT NULL DEFAULT 20 CHECK (company_pct >= 0 AND company_pct <= 100),
  months integer CHECK (months IS NULL OR months BETWEEN 1 AND 120),
  active boolean NOT NULL DEFAULT true,
  pix_key text CHECK (pix_key IS NULL OR char_length(pix_key) <= 140),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.seller_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_settings FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  note text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  paid_by uuid NOT NULL
);
ALTER TABLE public.seller_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_payouts FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('taxa_trabalhador', 'mensalidade')),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  professional_id uuid,
  company_id uuid,
  base_amount numeric(12,2) NOT NULL,
  pct numeric(5,2) NOT NULL,
  amount numeric(12,2) NOT NULL,
  earned_at timestamptz NOT NULL,
  payout_id uuid REFERENCES public.seller_payouts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, kind)
);
CREATE INDEX IF NOT EXISTS seller_commissions_seller_idx ON public.seller_commissions (seller_id, earned_at);
ALTER TABLE public.seller_commissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_commissions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_invites (
  token text PRIMARY KEY,
  name text,
  pro_fee_pct numeric(5,2),
  company_pct numeric(5,2),
  months integer,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_by uuid,
  accepted_at timestamptz
);
ALTER TABLE public.seller_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_invites FROM anon, authenticated;

-- Writes the missing commission rows: fees GiraJob received from workers a seller brought, inside the seller's window.
CREATE OR REPLACE FUNCTION public.refresh_seller_commissions()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE n integer;
BEGIN
  INSERT INTO public.seller_commissions (seller_id, kind, payment_id, professional_id, base_amount, pct, amount, earned_at)
  SELECT pr.referred_by, 'taxa_trabalhador', p.id, b.professional_id, p.pro_fee_amount, coalesce(s.pro_fee_pct, 20),
    round(p.pro_fee_amount * coalesce(s.pro_fee_pct, 20) / 100, 2), x.received
  FROM public.payments p
  JOIN public.bookings b ON b.id = p.booking_id
  JOIN public.profiles pr ON pr.id = b.professional_id
  JOIN public.user_roles r ON r.user_id = pr.referred_by AND r.role = 'seller'
  LEFT JOIN public.seller_settings s ON s.seller_id = pr.referred_by
  CROSS JOIN LATERAL (SELECT CASE WHEN p.pro_fee_settled_at IS NOT NULL THEN p.pro_fee_settled_at
                                  WHEN p.status = 'paid' AND p.paid_method = 'girajob' THEN p.paid_at END AS received) x
  WHERE p.kind = 'service' AND p.pro_fee_amount > 0 AND x.received IS NOT NULL
    AND coalesce(s.active, true)
    AND (s.seller_id IS NULL OR s.months IS NULL OR x.received <= pr.referred_at + make_interval(months => s.months))
    AND (s.seller_id IS NOT NULL OR x.received <= pr.referred_at + interval '12 months')
  ON CONFLICT (payment_id, kind) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.refresh_seller_commissions() FROM public, anon, authenticated;

-- Admin: a one-time 7-day link that turns whoever accepts it into a seller with these terms.
CREATE OR REPLACE FUNCTION public.admin_create_seller_invite(_name text, _pro_fee_pct numeric DEFAULT 20, _company_pct numeric DEFAULT 20, _months integer DEFAULT 12)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE tok text := public.new_invite_token();
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _pro_fee_pct < 0 OR _pro_fee_pct > 100 OR _company_pct < 0 OR _company_pct > 100 THEN RAISE EXCEPTION 'Use porcentagens de 0 a 100'; END IF;
  INSERT INTO public.seller_invites (token, name, pro_fee_pct, company_pct, months, created_by)
  VALUES (tok, nullif(btrim(coalesce(_name, '')), ''), _pro_fee_pct, _company_pct, _months, auth.uid());
  RETURN tok;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_create_seller_invite(text, numeric, numeric, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_seller_invite(text, numeric, numeric, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.seller_invite_info(_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE i public.seller_invites;
BEGIN
  SELECT * INTO i FROM public.seller_invites WHERE token = _token;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('name', i.name, 'pro_fee_pct', i.pro_fee_pct, 'company_pct', i.company_pct, 'months', i.months,
    'valid', i.accepted_at IS NULL AND i.expires_at > now());
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_invite_info(text) FROM public;
GRANT EXECUTE ON FUNCTION public.seller_invite_info(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_seller_invite(_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE i public.seller_invites;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta para aceitar'; END IF;
  SELECT * INTO i FROM public.seller_invites WHERE token = _token FOR UPDATE;
  IF NOT FOUND OR i.accepted_at IS NOT NULL OR i.expires_at < now() THEN RAISE EXCEPTION 'Convite inválido ou vencido. Peça um novo para a GiraJob.'; END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (auth.uid(), 'seller') ON CONFLICT DO NOTHING;
  INSERT INTO public.seller_settings (seller_id, pro_fee_pct, company_pct, months)
  VALUES (auth.uid(), coalesce(i.pro_fee_pct, 20), coalesce(i.company_pct, 20), i.months)
  ON CONFLICT (seller_id) DO UPDATE SET pro_fee_pct = EXCLUDED.pro_fee_pct, company_pct = EXCLUDED.company_pct, months = EXCLUDED.months, active = true, updated_at = now();
  UPDATE public.seller_invites SET accepted_at = now(), accepted_by = auth.uid() WHERE token = _token;
  PERFORM public.write_audit('seller_joined', 'profile', auth.uid(), '{}'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.accept_seller_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accept_seller_invite(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_seller_terms(_seller uuid, _pro_fee_pct numeric, _company_pct numeric, _months integer, _active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _seller AND role = 'seller') THEN RAISE EXCEPTION 'Esta pessoa não é vendedora'; END IF;
  INSERT INTO public.seller_settings (seller_id, pro_fee_pct, company_pct, months, active)
  VALUES (_seller, _pro_fee_pct, _company_pct, _months, _active)
  ON CONFLICT (seller_id) DO UPDATE SET pro_fee_pct = EXCLUDED.pro_fee_pct, company_pct = EXCLUDED.company_pct,
    months = EXCLUDED.months, active = EXCLUDED.active, updated_at = now();
  PERFORM public.write_audit('seller_terms', 'profile', _seller, jsonb_build_object('pro', _pro_fee_pct, 'company', _company_pct, 'months', _months, 'active', _active));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_set_seller_terms(uuid, numeric, numeric, integer, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_seller_terms(uuid, numeric, numeric, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sellers()
RETURNS TABLE(seller_id uuid, full_name text, email text, pro_fee_pct numeric, company_pct numeric, months integer, active boolean,
  pix_key text, workers bigint, workers_worked bigint, companies bigint, earned_total numeric, unpaid numeric, last_payout timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.refresh_seller_commissions();
  RETURN QUERY
  SELECT r.user_id, p.full_name, u.email::text, coalesce(s.pro_fee_pct, 20), coalesce(s.company_pct, 20),
    CASE WHEN s.seller_id IS NULL THEN 12 ELSE s.months END, coalesce(s.active, true), s.pix_key,
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = r.user_id),
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = r.user_id AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.id AND b.checked_in_at IS NOT NULL)),
    (SELECT count(*) FROM public.companies c WHERE c.seller_id = r.user_id),
    coalesce((SELECT sum(c.amount) FROM public.seller_commissions c WHERE c.seller_id = r.user_id), 0),
    coalesce((SELECT sum(c.amount) FROM public.seller_commissions c WHERE c.seller_id = r.user_id AND c.payout_id IS NULL), 0),
    (SELECT max(o.paid_at) FROM public.seller_payouts o WHERE o.seller_id = r.user_id)
  FROM public.user_roles r
  JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  LEFT JOIN public.seller_settings s ON s.seller_id = r.user_id
  WHERE r.role = 'seller'
  ORDER BY p.full_name;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_sellers() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_sellers() TO authenticated;

-- Admin pays everything still open for a seller (one Pix, done outside the system) and records it.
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
  PERFORM public.notify(_seller, 'Comissão paga', 'A GiraJob pagou R$ ' || replace(to_char(total, 'FM999999990.00'), '.', ',') || ' de comissão.', '/vendedor/ganhos', NULL, false, '{}'::jsonb);
  PERFORM public.write_audit('seller_paid', 'profile', _seller, jsonb_build_object('amount', total, 'payout', pid));
  RETURN total;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pay_seller(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pay_seller(uuid, text) TO authenticated;

-- The seller's own statement: terms, what they brought, commissions and payouts.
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
    'workers', (SELECT count(*) FROM public.profiles w WHERE w.referred_by = me),
    'workers_worked', (SELECT count(*) FROM public.profiles w WHERE w.referred_by = me AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.id AND b.checked_in_at IS NOT NULL)),
    'companies', (SELECT count(*) FROM public.companies c WHERE c.seller_id = me),
    'earned_month', coalesce((SELECT sum(amount) FROM public.seller_commissions WHERE seller_id = me AND earned_at >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'), 0),
    'unpaid', coalesce((SELECT sum(amount) FROM public.seller_commissions WHERE seller_id = me AND payout_id IS NULL), 0),
    'paid', coalesce((SELECT sum(amount) FROM public.seller_payouts WHERE seller_id = me), 0),
    'recent', coalesce((SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
        SELECT jsonb_build_object('at', c.earned_at, 'kind', c.kind, 'who', split_part(coalesce(nullif(btrim(p.full_name), ''), 'Alguém'), ' ', 1),
          'base', c.base_amount, 'pct', c.pct, 'amount', c.amount, 'paid', c.payout_id IS NOT NULL) AS x
        FROM public.seller_commissions c LEFT JOIN public.profiles p ON p.id = c.professional_id
        WHERE c.seller_id = me ORDER BY c.earned_at DESC LIMIT 50) y), '[]'::jsonb),
    'payouts', coalesce((SELECT jsonb_agg(jsonb_build_object('at', o.paid_at, 'amount', o.amount, 'note', o.note) ORDER BY o.paid_at DESC)
        FROM public.seller_payouts o WHERE o.seller_id = me), '[]'::jsonb));
END $function$;
REVOKE EXECUTE ON FUNCTION public.seller_statement() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seller_statement() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_my_seller_pix(_pix text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'seller'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  INSERT INTO public.seller_settings (seller_id, months, pix_key) VALUES (auth.uid(), 12, nullif(left(btrim(coalesce(_pix, '')), 140), ''))
  ON CONFLICT (seller_id) DO UPDATE SET pix_key = EXCLUDED.pix_key, updated_at = now();
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_my_seller_pix(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_my_seller_pix(text) TO authenticated;
