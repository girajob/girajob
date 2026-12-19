-- Switching plans before paying left the old plan's charge open (and switching back kept the wrong amount, because the
-- charge of the period already existed). Now, when the plan (or its negotiated price) changes, the open monthly charge of the
-- current period follows the new plan: one open charge only, with the new name and amount.
-- Untouched: charges already paid, "Já paguei" reported ones, and older months that are over (real debts).

-- 1) The monthly charge of a period is updated to the current plan while it is still open (and revived on a plan switch).
DO $$
DECLARE def text; a text := 'ON CONFLICT (idempotency_key) DO NOTHING';
BEGIN
  def := pg_get_functiondef('public.billing_ensure_monthly(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'billing_ensure_monthly: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, 'ON CONFLICT (idempotency_key) DO UPDATE SET gross_amount = EXCLUDED.gross_amount, net_amount = EXCLUDED.net_amount,
    total_charge = EXCLUDED.total_charge, description = EXCLUDED.description, due_date = EXCLUDED.due_date, status = ''pending'', updated_at = now()
  WHERE payments.reported_at IS NULL
    AND (payments.status = ''pending'' OR (payments.status = ''cancelled'' AND current_setting(''girajob.plan_switch'', true) = ''on''))');
END $$;

-- 2) On a plan switch: cancel the open charge of the running period, then create (or revive) the one of the new plan.
CREATE OR REPLACE FUNCTION public.company_billing_plan_switch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(p.id) INTO ids FROM public.payments p
   WHERE p.company_id = NEW.company_id AND p.kind = 'plano_mensal' AND p.status = 'pending' AND p.reported_at IS NULL
     AND p.period_start > (now() AT TIME ZONE 'America/Sao_Paulo')::date - interval '1 month';
  IF ids IS NOT NULL THEN
    UPDATE public.payments SET status = 'cancelled', updated_at = now() WHERE id = ANY (ids);
    UPDATE public.mp_charges SET status = 'substituido', updated_at = now() WHERE status = 'aguardando' AND payment_ids && ids;
  END IF;
  PERFORM set_config('girajob.plan_switch', 'on', true);
  PERFORM public.billing_ensure_monthly(NEW.company_id);
  PERFORM set_config('girajob.plan_switch', 'off', true);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS company_billing_plan_switch ON public.company_billing;
CREATE TRIGGER company_billing_plan_switch AFTER UPDATE OF plan_id, custom_price ON public.company_billing
  FOR EACH ROW WHEN (OLD.plan_id IS DISTINCT FROM NEW.plan_id OR OLD.custom_price IS DISTINCT FROM NEW.custom_price)
  EXECUTE FUNCTION public.company_billing_plan_switch();

NOTIFY pgrst, 'reload schema';
