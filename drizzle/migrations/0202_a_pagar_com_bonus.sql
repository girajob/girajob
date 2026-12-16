-- "A pagar" of the company's Payments page now matches what each person receives: the daily pay times the days
-- worked (several-day events) plus the bonus/commission, the same amount the Pix list asks the company to send.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.company_payment_overview(uuid)'::regprocedure);
  patched := replace(def,
    'coalesce(sum(coalesce(p.gross_amount, b.pay_amount, j.pay_amount)) FILTER (WHERE',
    'coalesce(sum(coalesce(p.gross_amount, coalesce(b.pay_amount, j.pay_amount) * greatest(1, coalesce(public.pay_days(b.id), 1)))
        + coalesce((SELECT sum(bb.amount) FROM public.booking_bonuses bb WHERE bb.booking_id = b.id), 0)) FILTER (WHERE');
  IF patched = def THEN RAISE EXCEPTION 'company_payment_overview: statement not found'; END IF;
  EXECUTE patched;
END $do$;
