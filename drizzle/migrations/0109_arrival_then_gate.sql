-- Arrival and entry are two steps.
--   "Cheguei" (worker's phone, at the place) records the ARRIVAL: bookings.arrived_at + a checkins row kind 'chegada'.
--   Lateness counts from the arrival, so a queue at the gate never makes anyone late.
--   The ENTRY (checked_in_at, what pays, reviews and the attendance list use) is validated by the gate:
--   face, QR, code or manual with document.
-- Per event: jobs.gate_validation (new events: on). Off = the phone check-in is the entry, as before.
-- Events that existed before this migration keep the old behaviour (off).

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS gate_validation boolean NOT NULL DEFAULT false;
ALTER TABLE public.jobs ALTER COLUMN gate_validation SET DEFAULT true;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS arrived_at timestamptz;

ALTER TABLE public.checkins DROP CONSTRAINT IF EXISTS checkins_kind_check;
ALTER TABLE public.checkins ADD CONSTRAINT checkins_kind_check CHECK (kind IN ('chegada', 'entrada', 'saida'));

-- Any entry also counts as arrival (gate without a phone arrival, manual entry, old events).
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
    NEW.arrived_at := coalesce(NEW.arrived_at, NEW.checked_in_at);
  END IF;
  RETURN NEW;
END $function$;

-- "Cheguei" by location: arrival only when the gate validates the entry; entry otherwise (as before).
CREATE OR REPLACE FUNCTION public.check_in_by_location(_booking uuid, _lat numeric, _lng numeric)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; p public.job_checkin_points; r integer; d integer; n timestamptz := now(); v_gate boolean;
BEGIN
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'posicao_invalida'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Contratação não está ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada'; END IF;
  SELECT j.gate_validation, j.checkin_radius_m INTO v_gate, r FROM public.jobs j WHERE j.id = b.job_id;
  IF v_gate AND b.arrived_at IS NOT NULL THEN RAISE EXCEPTION 'Chegada já registrada. Agora valide a entrada na portaria'; END IF;
  IF n < b.starts_at - make_interval(hours => greatest(1, least(24, public.setting_number('entrada_horas_antes', 3)::int))) THEN
    RAISE EXCEPTION 'cedo_demais' USING DETAIL = jsonb_build_object('opens_at', b.starts_at - make_interval(hours => greatest(1, least(24, public.setting_number('entrada_horas_antes', 3)::int))))::text;
  END IF;
  IF n > b.ends_at THEN RAISE EXCEPTION 'evento_encerrado'; END IF;
  SELECT * INTO p FROM public.job_checkin_points WHERE job_id = b.job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'sem_ponto'; END IF;
  d := public.distance_m(_lat, _lng, p.checkin_lat, p.checkin_lng);
  IF d > r THEN
    RAISE EXCEPTION 'fora_da_area' USING DETAIL = jsonb_build_object('distance_m', d, 'radius_m', r)::text;
  END IF;
  IF v_gate THEN
    INSERT INTO public.checkins (booking_id, kind, at, method, lat, lng, distance_m)
    VALUES (b.id, 'chegada', n, 'celular', round(_lat, 6), round(_lng, 6), d);
    UPDATE public.bookings SET arrived_at = n, confirmed_at = coalesce(confirmed_at, n) WHERE id = b.id;
    PERFORM public.write_audit('arrival', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'distance_m', d));
    RETURN jsonb_build_object('arrived_at', n, 'needs_gate', true, 'distance_m', d, 'radius_m', r);
  END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, lat, lng, distance_m)
  VALUES (b.id, 'entrada', n, 'celular', round(_lat, 6), round(_lng, 6), d);
  UPDATE public.bookings SET checked_in_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_in', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'celular', 'distance_m', d));
  RETURN jsonb_build_object('checked_in_at', n, 'distance_m', d, 'radius_m', r);
END $function$;

-- Late = no arrival 15 minutes after the start (people waiting at the gate are not late).
DO $do$
DECLARE f text; def text; patched text;
BEGIN
  FOREACH f IN ARRAY ARRAY['process_late_checkins(timestamptz, uuid)', 'company_attention(uuid)', 'admin_live_alerts()', 'admin_live_events()'] LOOP
    def := pg_get_functiondef(('public.' || f)::regprocedure);
    patched := regexp_replace(def, '(\m[a-z])\.checked_in_at IS NULL', '\1.checked_in_at IS NULL AND \1.arrived_at IS NULL', 'g');
    IF patched = def THEN RAISE EXCEPTION '%: late rule not found', f; END IF;
    EXECUTE patched;
  END LOOP;
END $do$;

-- Gate board: new status 'chegou' (arrived, waiting for the gate) and the arrival time.
DROP FUNCTION IF EXISTS public.portaria_board(uuid);
CREATE FUNCTION public.portaria_board(_job uuid)
 RETURNS TABLE(booking_id uuid, name text, avatar_url text, role_label text, starts_at timestamp with time zone, status text,
   checked_in_at timestamp with time zone, checked_out_at timestamp with time zone, entry_method text, validated_by_name text, phone text,
   arrived_at timestamp with time zone)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; v_lists boolean;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'listas')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  v_lists := public.company_can(j.company_id, 'listas');
  RETURN QUERY
  SELECT b.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, b.role_label, b.starts_at,
    CASE WHEN b.checked_out_at IS NOT NULL THEN 'saiu' WHEN b.checked_in_at IS NOT NULL THEN 'dentro'
         WHEN b.arrived_at IS NOT NULL THEN 'chegou'
         WHEN now() >= b.starts_at + interval '15 minutes' THEN 'atrasado' ELSE 'falta' END,
    b.checked_in_at, b.checked_out_at, i.method,
    (SELECT coalesce(vp.full_name, 'Equipe') FROM public.profiles vp WHERE vp.id = i.validated_by),
    CASE WHEN v_lists THEN p.phone END,
    b.arrived_at
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.checkins i ON i.booking_id = b.id AND i.kind = 'entrada'
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ORDER BY (b.arrived_at IS NOT NULL AND b.checked_in_at IS NULL) DESC, 2;
END $function$;

-- Company check-in board: 'na_porta' (arrived, not validated yet) and the arrival time.
DROP FUNCTION IF EXISTS public.job_checkin_board(uuid, timestamptz);
CREATE FUNCTION public.job_checkin_board(_job uuid, _now timestamp with time zone DEFAULT now())
 RETURNS TABLE(booking_id uuid, professional_name text, job_role_id uuid, role_label text, starts_at timestamp with time zone, status text,
   checked_in_at timestamp with time zone, checked_out_at timestamp with time zone, in_method text, in_distance_m integer, in_document text, out_method text,
   arrived_at timestamp with time zone)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT b.id, coalesce(p.full_name, 'Profissional'), b.job_role_id, b.role_label, b.starts_at,
    CASE WHEN b.checked_out_at IS NOT NULL THEN 'saiu'
         WHEN b.checked_in_at IS NOT NULL THEN 'chegou'
         WHEN b.arrived_at IS NOT NULL THEN 'na_porta'
         WHEN _now >= b.starts_at + interval '15 minutes' THEN 'atrasado'
         ELSE 'a_caminho' END,
    b.checked_in_at, b.checked_out_at, i.method, coalesce(i.distance_m, a.distance_m), i.document_type, o.method,
    b.arrived_at
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.checkins i ON i.booking_id = b.id AND i.kind = 'entrada'
  LEFT JOIN public.checkins a ON a.booking_id = b.id AND a.kind = 'chegada'
  LEFT JOIN public.checkins o ON o.booking_id = b.id AND o.kind = 'saida'
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed')
    AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND ((public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'listas')) OR public.has_role(auth.uid(), 'admin'::public.app_role)))
  ORDER BY b.starts_at, 2
$function$;

-- Closing: someone who arrived but was never validated is not a no-show. The booking stays open for the company
-- to validate the entry (or record an incident); both sides are told once.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.process_booking_closure(timestamptz, uuid)'::regprocedure);
  patched := replace(def, $o$    ELSE
      UPDATE public.bookings SET no_show_at = _now, closed_at = _now WHERE id = b.id;$o$,
$n$    ELSIF b.arrived_at IS NOT NULL THEN
      UPDATE public.bookings SET closed_at = _now WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Entrada não validada',
        'Sua chegada em ' || b.title || ' foi registrada, mas a portaria não validou a entrada. Fale com a empresa para ela registrar a entrada e liberar o pagamento.',
        '/profissional/agenda', NULL, false, jsonb_build_object('job', b.job_id));
      PERFORM public.notify(b.owner_id, 'Entrada sem validação',
        b.full_name || ' chegou em ' || b.title || ' às ' || to_char(b.arrived_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || ', mas a portaria não validou a entrada. Registre a entrada no check-in para pagar, ou abra uma ocorrência.',
        '/contratante/vagas/' || b.job_id || '/checkin', NULL, false, jsonb_build_object('job', b.job_id));
    ELSE
      UPDATE public.bookings SET no_show_at = _now, closed_at = _now WHERE id = b.id;$n$);
  patched := replace(patched, 'SELECT k.id, k.job_id, k.professional_id, k.checked_in_at, k.checked_out_at, k.ends_at, k.role_label, t.title
             FROM public.bookings k JOIN public.jobs t ON t.id = k.job_id',
    'SELECT k.id, k.job_id, k.professional_id, k.checked_in_at, k.checked_out_at, k.ends_at, k.role_label, t.title, k.arrived_at,
                  c.owner_id, coalesce(pp.full_name, ''Profissional'') AS full_name
             FROM public.bookings k JOIN public.jobs t ON t.id = k.job_id JOIN public.companies c ON c.id = k.company_id
             JOIN public.profiles pp ON pp.id = k.professional_id');
  IF patched = def OR position('Entrada sem validação' IN patched) = 0 OR position('k.arrived_at' IN patched) = 0 THEN
    RAISE EXCEPTION 'process_booking_closure: patch did not apply';
  END IF;
  EXECUTE patched;
END $do$;

REVOKE ALL ON FUNCTION public.portaria_board(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.job_checkin_board(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portaria_board(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_checkin_board(uuid, timestamptz) TO authenticated;

-- Validating after the event someone who arrived: the entry takes the arrival time and the exit the event end,
-- so hours and payment match what happened.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.manual_check_in(uuid, text, text)'::regprocedure);
  patched := replace(def, $o$  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada'; END IF;
$o$, $n$  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada'; END IF;
  IF b.arrived_at IS NOT NULL AND n > b.ends_at THEN n := b.arrived_at; END IF;
$n$);
  patched := replace(patched, $o$  PERFORM set_config('girajob.fee_override', '', true);
$o$, $n$  PERFORM set_config('girajob.fee_override', '', true);
  IF n < now() AND now() > b.ends_at AND b.checked_out_at IS NULL THEN
    INSERT INTO public.checkins (booking_id, kind, at, method, reason)
    VALUES (b.id, 'saida', b.ends_at, 'automatica', 'Entrada validada depois do evento: saída no horário de término')
    ON CONFLICT (booking_id, kind) DO NOTHING;
    UPDATE public.bookings SET checked_out_at = b.ends_at, auto_checkout = true WHERE id = b.id;
  END IF;
$n$);
  IF patched = def OR position('n := b.arrived_at' IN patched) = 0 OR position('Entrada validada depois do evento' IN patched) = 0 THEN
    RAISE EXCEPTION 'manual_check_in: patch did not apply';
  END IF;
  EXECUTE patched;
END $do$;
