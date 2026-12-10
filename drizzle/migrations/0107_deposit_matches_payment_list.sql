-- GiraJob-paid events: the company's deposit summed every hired booking, including people who never entered
-- (no-shows), while the payment list (generate_payment_list) pays only people who entered. The deposit now
-- sums the event's payment list (service payments not cancelled), so the company pays exactly what goes to the team.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.request_payout(uuid)'::regprocedure);
  patched := replace(def,
$old$  SELECT COALESCE(SUM(coalesce(b.pay_amount,v_job.pay_amount)), 0) INTO v_gross
  FROM public.bookings b
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed');$old$,
$new$  SELECT COALESCE(SUM(p.gross_amount), 0) INTO v_gross
  FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
  WHERE b.job_id = _job AND p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded');$new$);
  IF patched = def THEN RAISE EXCEPTION 'request_payout: gross query not found'; END IF;
  EXECUTE patched;
END $do$;
