-- 1) Adults only, checked by the database: a birth date under 18 is refused, and a professional cannot be approved
--    without a birth date of 18 or more (America/Sao_Paulo date). Only changed values are checked, so old rows still save.
-- 2) The company can dismiss someone it hired (perm 'vagas') before the person enters: booking cancelled with
--    cancel_reason 'dispensado', application 'rejected', a filled job reopens and the reserve list is called by the
--    existing bookings_cancelled_calls_waitlist trigger. The worker is told with the reason; it never counts against them.

CREATE OR REPLACE FUNCTION public.is_adult(_birth date)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT _birth IS NOT NULL AND _birth <= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - interval '18 years')::date $function$;

CREATE OR REPLACE FUNCTION public.profiles_adult_only()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.birth_date IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.birth_date IS DISTINCT FROM OLD.birth_date) AND NOT public.is_adult(NEW.birth_date) THEN
    RAISE EXCEPTION 'É preciso ter 18 anos ou mais para usar a GiraJob' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = NEW.id AND r.role = 'professional')
     AND NOT public.is_adult(NEW.birth_date) THEN
    RAISE EXCEPTION 'Não dá para aprovar: falta a data de nascimento ou a pessoa tem menos de 18 anos' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS profiles_adult_only ON public.profiles;
CREATE TRIGGER profiles_adult_only BEFORE INSERT OR UPDATE OF birth_date, status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_adult_only();

CREATE OR REPLACE FUNCTION public.dismiss_booking(_booking uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; j public.jobs; r text := nullif(left(btrim(coalesce(_reason, '')), 300), ''); n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF r IS NULL OR char_length(r) < 3 THEN RAISE EXCEPTION 'Diga o motivo para a pessoa'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Esta contratação não está mais ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'A pessoa já entrou no evento: registre a saída pela portaria'; END IF;
  IF b.ends_at <= n THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id FOR UPDATE;
  PERFORM set_config('girajob.release_at', n::text, true);
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = n, late_cancellation = false, cancel_reason = 'dispensado' WHERE id = b.id;
  PERFORM set_config('girajob.release_at', '', true);
  DELETE FROM public.service_qr_tokens WHERE booking_id = b.id;
  UPDATE public.applications SET status = 'rejected' WHERE id = b.application_id AND status = 'hired';
  IF j.status = 'filled' AND NOT EXISTS (SELECT 1 FROM public.companies WHERE id = j.company_id AND blocked) THEN
    UPDATE public.jobs SET status = 'published' WHERE id = j.id;
  END IF;
  PERFORM public.notify(b.professional_id, 'Contratação cancelada pela empresa',
    'A empresa cancelou a sua contratação em ' || j.title || coalesce(' (' || b.role_label || ')', '') || ' de '
      || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '. Motivo: ' || r || ' Isso não conta contra você.',
    '/profissional/agenda', NULL, b.starts_at - n < interval '24 hours', jsonb_build_object('job', j.id));
  PERFORM public.write_audit('booking_dismissed', 'booking', b.id,
    jsonb_build_object('job_id', j.id, 'reason', r, 'hours_before', round(extract(epoch FROM b.starts_at - n) / 3600)));
END $function$;
REVOKE EXECUTE ON FUNCTION public.dismiss_booking(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_booking(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
