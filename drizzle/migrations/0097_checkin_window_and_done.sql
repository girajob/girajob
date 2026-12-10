-- Entering the event, the same window for every route (location, QR, code, manual gate):
--   platform_settings 'entrada_horas_antes' (default 3): entries open that many hours before the person's start, so a
--   company that asked people to come earlier is covered, and nobody "finishes" a job weeks before it happens.
-- Entering counts as confirming presence (confirmed_at), so nobody who is already inside is asked to confirm or released.

INSERT INTO public.platform_settings (key, value) VALUES ('entrada_horas_antes', '3'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.bookings_checkin_window()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE opens timestamptz;
BEGIN
  IF NEW.checked_in_at IS NOT NULL AND OLD.checked_in_at IS NULL THEN
    opens := NEW.starts_at - make_interval(hours => greatest(1, least(24, public.setting_number('entrada_horas_antes', 3)::int)));
    IF NEW.checked_in_at < opens THEN
      RAISE EXCEPTION 'cedo_demais' USING DETAIL = jsonb_build_object('opens_at', opens)::text;
    END IF;
    NEW.confirmed_at := coalesce(NEW.confirmed_at, NEW.checked_in_at);
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS bookings_checkin_window ON public.bookings;
CREATE TRIGGER bookings_checkin_window BEFORE UPDATE OF checked_in_at ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_checkin_window();

-- The location check-in had its own 60-minute rule: use the same setting.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.check_in_by_location(uuid, numeric, numeric)'::regprocedure);
  patched := replace(def, 'b.starts_at - interval ''60 minutes''',
    'b.starts_at - make_interval(hours => greatest(1, least(24, public.setting_number(''entrada_horas_antes'', 3)::int)))');
  IF patched = def AND position('entrada_horas_antes' IN def) = 0 THEN RAISE EXCEPTION 'check_in_by_location: early rule not found'; END IF;
  EXECUTE patched;
END $do$;

-- People already inside are never asked to confirm nor released for not answering.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  patched := replace(def, 'WHERE k.status = ''confirmed'' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL',
                          'WHERE k.status = ''confirmed'' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL AND k.checked_in_at IS NULL');
  patched := replace(patched, 'WHERE k.status = ''confirmed'' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now',
                              'WHERE k.status = ''confirmed'' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now AND k.checked_in_at IS NULL');
  IF patched = def AND position('k.checked_in_at IS NULL' IN def) = 0 THEN RAISE EXCEPTION 'process_presence_and_waitlist: presence loops not found'; END IF;
  EXECUTE patched;
END $do$;

UPDATE public.bookings SET confirmed_at = checked_in_at WHERE checked_in_at IS NOT NULL AND confirmed_at IS NULL;

NOTIFY pgrst, 'reload schema';
