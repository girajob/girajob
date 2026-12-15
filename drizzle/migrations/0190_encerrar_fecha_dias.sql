-- "Encerrar" on a several-day event closes the hires on the spot: the day in progress is stored and the days worked are
-- summed (multiday_finalize), so the payment list can be made right away. Before, payments waited for the robot to close
-- the last day (3 h after its end), even with the event already closed by the company.

CREATE OR REPLACE FUNCTION public.jobs_closed_finalize_days()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record;
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' AND NEW.cancelled_at IS NULL
     AND public.job_is_multiday(NEW.id) THEN
    FOR b IN SELECT id FROM public.bookings WHERE job_id = NEW.id AND status = 'confirmed' AND closed_at IS NULL LOOP
      PERFORM public.multiday_finalize(b.id, now());
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_closed_finalize_days ON public.jobs;
CREATE TRIGGER jobs_closed_finalize_days AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_closed_finalize_days();

-- Events already closed by the company with hires still open (the case that showed the error).
DO $do$
DECLARE b record;
BEGIN
  FOR b IN SELECT bk.id FROM public.bookings bk JOIN public.jobs j ON j.id = bk.job_id
            WHERE j.status = 'closed' AND j.cancelled_at IS NULL AND public.job_is_multiday(j.id)
              AND bk.status = 'confirmed' AND bk.closed_at IS NULL LOOP
    PERFORM public.multiday_finalize(b.id, now());
  END LOOP;
END $do$;

-- The message now says what to do when the event is over.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.payment_for_booking(uuid)'::regprocedure);
  patched := replace(def, 'o pagamento soma os dias quando o último dia fechar''',
    'o pagamento soma os dias quando o último dia fechar. Se o evento já acabou, toque em Encerrar na página da vaga''');
  IF patched = def THEN RAISE EXCEPTION 'payment_for_booking: statement not found'; END IF;
  EXECUTE patched;
END $do$;
