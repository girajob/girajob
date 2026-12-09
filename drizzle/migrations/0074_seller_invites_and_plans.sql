-- Seller invites the admin has not seen accepted: list, renew (new link, 7 more days) and cancel.
-- Sellers may set the plan of their own companies (not Cortesia) and read those companies' plans.

CREATE OR REPLACE FUNCTION public.admin_seller_invites()
RETURNS TABLE(token text, name text, pro_fee_pct numeric, company_pct numeric, months integer, created_at timestamptz, expires_at timestamptz, expired boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT i.token, i.name, i.pro_fee_pct, i.company_pct, i.months, i.created_at, i.expires_at, i.expires_at < now()
  FROM public.seller_invites i WHERE i.accepted_at IS NULL ORDER BY i.created_at DESC LIMIT 100;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_seller_invites() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_seller_invites() TO authenticated;

-- A new token replaces the old one (the old link stops working) and the invite gets 7 more days.
CREATE OR REPLACE FUNCTION public.admin_renew_seller_invite(_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE tok text := public.new_invite_token();
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.seller_invites SET token = tok, expires_at = now() + interval '7 days' WHERE token = _token AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Este convite já foi usado ou não existe'; END IF;
  RETURN tok;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_renew_seller_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_renew_seller_invite(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_cancel_seller_invite(_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  DELETE FROM public.seller_invites WHERE token = _token AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Este convite já foi usado ou não existe'; END IF;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_seller_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_seller_invite(text) TO authenticated;

-- Admin sees every company's plan; a seller sees the plans of the companies they brought.
CREATE OR REPLACE FUNCTION public.admin_company_plans()
RETURNS TABLE(company_id uuid, plan_id uuid, plan_name text, kind text, price numeric, events integer, extra_price numeric, due_day integer,
  credits integer, locked_until timestamptz, custom boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE adm boolean := public.has_role(auth.uid(), 'admin'::public.app_role);
BEGIN
  IF NOT (adm OR public.has_role(auth.uid(), 'seller'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT b.company_id, p.id, p.name, p.kind, coalesce(b.custom_price, p.price), coalesce(b.custom_events, p.events_per_month),
    coalesce(b.custom_extra, p.extra_event_price), b.due_day, b.credits, b.locked_until,
    b.custom_price IS NOT NULL OR b.custom_events IS NOT NULL OR b.custom_extra IS NOT NULL
  FROM public.company_billing b JOIN public.plans p ON p.id = b.plan_id
  WHERE adm OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = b.company_id AND c.seller_id = auth.uid());
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_company_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_company_plans() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_company_plan(_company uuid, _plan uuid, _custom_price numeric DEFAULT NULL, _custom_events integer DEFAULT NULL,
  _custom_extra numeric DEFAULT NULL, _due_day integer DEFAULT NULL, _min_months integer DEFAULT NULL, _charge_now boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.plans; months int; day int;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role)
          OR (public.has_role(auth.uid(), 'seller'::public.app_role) AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _company AND c.seller_id = auth.uid()))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  SELECT * INTO p FROM public.plans WHERE id = _plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plano não encontrado ou inativo'; END IF;
  -- A seller sells: courtesy (free) stays a GiraJob decision.
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) AND p.kind = 'cortesia' THEN
    RAISE EXCEPTION 'Cortesia só pode ser dada pela GiraJob';
  END IF;
  day := coalesce(_due_day, least(extract(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::int, 28));
  IF day < 1 OR day > 28 THEN RAISE EXCEPTION 'Escolha um dia de vencimento de 1 a 28'; END IF;
  months := coalesce(_min_months, p.min_months);
  INSERT INTO public.company_billing (company_id, plan_id, custom_price, custom_events, custom_extra, due_day, started_at, locked_until, updated_by)
  VALUES (_company, p.id, _custom_price, _custom_events, _custom_extra, day, now(), CASE WHEN months > 0 THEN now() + make_interval(months => months) END, auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, custom_price = EXCLUDED.custom_price, custom_events = EXCLUDED.custom_events,
    custom_extra = EXCLUDED.custom_extra, due_day = EXCLUDED.due_day, started_at = now(), locked_until = EXCLUDED.locked_until, updated_at = now(), updated_by = auth.uid();
  IF _charge_now THEN PERFORM public.billing_ensure_monthly(_company); END IF;
  PERFORM public.write_audit('plan_set', 'company', _company, jsonb_build_object('plan', p.id, 'price', _custom_price, 'events', _custom_events, 'extra', _custom_extra, 'due_day', day));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_set_company_plan(uuid, uuid, numeric, integer, numeric, integer, integer, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_company_plan(uuid, uuid, numeric, integer, numeric, integer, integer, boolean) TO authenticated;


NOTIFY pgrst, 'reload schema';
