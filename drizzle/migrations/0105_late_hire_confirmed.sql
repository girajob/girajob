-- Hired when the confirmation window has already closed (less than 'confirmacao_horas_antes' before the start):
-- the hire itself is the confirmation. process_presence_and_waitlist already did this, but only on its next
-- run (up to 5 minutes later), so the company saw "aguardando confirmação" and a reminder that went nowhere.
-- Now it is set at the moment of hiring.
CREATE OR REPLACE FUNCTION public.bookings_late_hire_confirmed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.status = 'confirmed' AND NEW.confirmed_at IS NULL AND NEW.checked_in_at IS NULL
     AND NEW.starts_at - make_interval(secs => (public.setting_number('confirmacao_horas_antes', 12) * 3600)::double precision) <= now() THEN
    NEW.confirmed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_late_hire_confirmed ON public.bookings;
CREATE TRIGGER bookings_late_hire_confirmed BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_late_hire_confirmed();
REVOKE ALL ON FUNCTION public.bookings_late_hire_confirmed() FROM PUBLIC, anon, authenticated;

-- Hires already waiting in that situation are confirmed now.
UPDATE public.bookings b SET confirmed_at = now()
WHERE b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.confirm_deadline IS NULL AND b.checked_in_at IS NULL
  AND b.starts_at > now()
  AND b.starts_at - make_interval(secs => (public.setting_number('confirmacao_horas_antes', 12) * 3600)::double precision) <= now();
