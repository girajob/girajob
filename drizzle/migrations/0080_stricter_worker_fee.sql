-- Stricter usage fee when the company pays the worker directly (worker still pays GiraJob):
--   * applications blocked from the first open fee (pro_unpaid_fee_limit = 1, still editable in admin);
--   * the worker's own entry (QR, code, location, gate scan) is refused while a fee is open
--     (platform_settings 'pro_fee_blocks_checkin', default true). A manual entry by the company at the gate
--     (manual_check_in, document checked) is the company's call and still goes through;
--   * a warning 24 h before each job to whoever has an open fee (bookings.fee_warned_at), inside the 5-minute routine.

INSERT INTO public.platform_settings (key, value) VALUES ('pro_unpaid_fee_limit', '1'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = '1'::jsonb, updated_at = now();
INSERT INTO public.platform_settings (key, value) VALUES ('pro_fee_blocks_checkin', 'true'::jsonb) ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS fee_warned_at timestamptz;

CREATE OR REPLACE FUNCTION public.pro_fee_blocks_checkin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT coalesce((SELECT value <> 'false'::jsonb FROM public.platform_settings WHERE key = 'pro_fee_blocks_checkin'), true) $function$;
REVOKE EXECUTE ON FUNCTION public.pro_fee_blocks_checkin() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pro_fee_blocks_checkin() TO authenticated;

CREATE OR REPLACE FUNCTION public.bookings_fee_checkin_block()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.checked_in_at IS NOT NULL AND OLD.checked_in_at IS NULL
     AND coalesce(current_setting('girajob.fee_override', true), '') <> 'on'
     AND public.pro_fee_blocks_checkin()
     AND EXISTS (SELECT 1 FROM public.pro_open_fee_rows(NEW.professional_id)) THEN
    RAISE EXCEPTION 'Entrada bloqueada: há taxa de uso da GiraJob em atraso. Pague pelo Pix que aparece no app e mande o comprovante em Fale com a GiraJob.'
      USING ERRCODE = 'check_violation', DETAIL = 'taxa_em_aberto';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS bookings_fee_checkin_block ON public.bookings;
CREATE TRIGGER bookings_fee_checkin_block BEFORE UPDATE OF checked_in_at ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_fee_checkin_block();

-- The company's manual entry (document checked at the gate) is allowed through.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.manual_check_in(uuid, text, text)'::regprocedure);
  IF position('girajob.fee_override' IN def) = 0 THEN
    patched := replace(def, '  UPDATE public.bookings SET checked_in_at = n WHERE id = b.id;',
      E'  PERFORM set_config(''girajob.fee_override'', ''on'', true);\n  UPDATE public.bookings SET checked_in_at = n WHERE id = b.id;\n  PERFORM set_config(''girajob.fee_override'', '''', true);');
    IF patched = def THEN RAISE EXCEPTION 'manual_check_in: update not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.process_fee_warnings(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b record; n integer := 0;
BEGIN
  IF NOT public.pro_fee_blocks_checkin() THEN RETURN 0; END IF;
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, t.title
             FROM public.bookings k JOIN public.jobs t ON t.id = k.job_id
            WHERE k.status = 'confirmed' AND k.checked_in_at IS NULL AND k.fee_warned_at IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
              AND EXISTS (SELECT 1 FROM public.pro_open_fee_rows(k.professional_id))
            FOR UPDATE OF k SKIP LOCKED LOOP
    UPDATE public.bookings SET fee_warned_at = _now WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Pague a taxa antes do trabalho',
      'Você tem taxa de uso da GiraJob em atraso. Pague antes de ' || b.title || ' ('
        || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '), senão a sua entrada não será liberada.',
      '/profissional', NULL, true, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.process_fee_warnings(timestamptz, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_fee_warnings(timestamptz, uuid) TO service_role;

DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position('process_fee_warnings' IN def) = 0 THEN
    patched := replace(def, 'RETURN jsonb_build_object(''opened''', E'PERFORM public.process_fee_warnings(_now, _job);\n  RETURN jsonb_build_object(''opened''');
    IF patched = def THEN RAISE EXCEPTION 'process_presence_and_waitlist: return statement not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;

NOTIFY pgrst, 'reload schema';
