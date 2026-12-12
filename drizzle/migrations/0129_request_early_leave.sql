-- "Preciso sair antes": before the end the worker only ASKS to leave (with a reason); the company is told at once and the
-- gate registers the exit (normal or "Antes do fim" with the pay decision). If nobody registers it, the automatic exit
-- at the end counts as normal. The worker's own "Registrar saída" works only in the last 30 minutes.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS leave_requested_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS leave_request_note text;

CREATE OR REPLACE FUNCTION public.request_early_leave(_booking uuid, _note text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; n timestamptz := now(); note text := nullif(left(btrim(coalesce(_note, '')), 300), ''); pid uuid; nm text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Você ainda não entrou no evento'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'Saída já registrada'; END IF;
  IF n >= b.ends_at THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
  IF note IS NULL OR length(note) < 3 THEN RAISE EXCEPTION 'Conte o motivo para a empresa'; END IF;
  IF b.leave_requested_at IS NOT NULL AND b.leave_requested_at > n - interval '10 minutes' THEN RETURN b.leave_requested_at; END IF;
  UPDATE public.bookings SET leave_requested_at = n, leave_request_note = note WHERE id = b.id;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT full_name INTO nm FROM public.profiles WHERE id = b.professional_id;
  FOR pid IN
    SELECT owner_id FROM public.companies WHERE id = j.company_id AND owner_id IS NOT NULL
    UNION SELECT m.user_id FROM public.company_members m
      WHERE m.company_id = j.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND (m.perms && ARRAY['vagas', 'portaria'])
  LOOP
    PERFORM public.notify(pid, coalesce(split_part(nm, ' ', 1), 'Profissional') || ' precisa sair antes', coalesce(b.role_label || ' · ', '') || j.title || '. Motivo: ' || note || '. Registre a saída na portaria.',
      '/portaria/' || j.id, 'empresa_desistencia', true, '{}'::jsonb);
  END LOOP;
  PERFORM public.write_audit('request_early_leave', 'booking', b.id, jsonb_build_object('note', note));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.request_early_leave(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_early_leave(uuid, text) TO authenticated;

-- Gate / company: who asked to leave and has not left yet (within the manager's area).
CREATE OR REPLACE FUNCTION public.job_leave_requests(_job uuid)
RETURNS TABLE(booking_id uuid, requested_at timestamptz, note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT b.id, b.leave_requested_at, b.leave_request_note FROM public.bookings b
    WHERE b.job_id = _job AND b.leave_requested_at IS NOT NULL AND b.checked_out_at IS NULL AND b.status <> 'cancelled'
      AND public.scope_role_ok(j.company_id, b.job_role_id);
END $$;
REVOKE ALL ON FUNCTION public.job_leave_requests(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_leave_requests(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_out_by_location(_booking uuid, _lat numeric, _lng numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; p public.job_checkin_points; d integer; n timestamptz := now();
BEGIN
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'posicao_invalida'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Faça a entrada antes da saída'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'Saída já registrada'; END IF;
  -- Before the last 30 minutes the exit is done by the gate: the worker uses "Preciso sair antes" (request_early_leave).
  IF n < b.ends_at - interval '30 minutes' THEN
    RAISE EXCEPTION 'A saída antes do fim é feita pela portaria. Toque em Preciso sair antes para avisar a empresa.';
  END IF;
  SELECT * INTO p FROM public.job_checkin_points WHERE job_id = b.job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'sem_ponto'; END IF;
  d := public.distance_m(_lat, _lng, p.checkin_lat, p.checkin_lng);
  IF d > 500 THEN
    RAISE EXCEPTION 'fora_da_area' USING DETAIL = jsonb_build_object('distance_m', d, 'radius_m', 500)::text;
  END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, lat, lng, distance_m)
  VALUES (b.id, 'saida', n, 'celular', round(_lat, 6), round(_lng, 6), d);
  UPDATE public.bookings SET checked_out_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_out', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'celular', 'distance_m', d));
  RETURN jsonb_build_object('checked_in_at', b.checked_in_at, 'checked_out_at', n, 'distance_m', d);
END $function$;
