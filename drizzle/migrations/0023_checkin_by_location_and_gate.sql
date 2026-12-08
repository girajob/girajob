ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS checkin_radius_m integer NOT NULL DEFAULT 200;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_checkin_radius_allowed CHECK (checkin_radius_m IN (100, 200, 500));
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checked_out_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS late_notified_at timestamptz;
CREATE INDEX IF NOT EXISTS bookings_late_watch_idx ON public.bookings (starts_at) WHERE status = 'confirmed' AND checked_in_at IS NULL AND late_notified_at IS NULL;

CREATE TABLE public.checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('entrada', 'saida')),
  at timestamptz NOT NULL DEFAULT now(),
  method text NOT NULL CHECK (method IN ('celular', 'qr', 'portaria')),
  lat numeric,
  lng numeric,
  distance_m integer,
  document_type text CHECK (document_type IN ('RG', 'CNH')),
  reason text,
  validated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, kind)
);
GRANT SELECT ON public.checkins TO authenticated;
GRANT ALL ON public.checkins TO service_role;
ALTER TABLE public.checkins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "professional company and admin read checkins" ON public.checkins FOR SELECT TO authenticated
USING (
  booking_id IN (
    SELECT b.id FROM public.bookings b
     WHERE b.professional_id = (SELECT auth.uid())
        OR b.company_id IN (SELECT c.id FROM public.companies c WHERE c.owner_id = (SELECT auth.uid()))
  )
  OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
);

-- Entries registered by QR before this table existed.
INSERT INTO public.checkins (booking_id, kind, at, method)
SELECT b.id, 'entrada', b.checked_in_at, 'qr' FROM public.bookings b WHERE b.checked_in_at IS NOT NULL
ON CONFLICT (booking_id, kind) DO NOTHING;

CREATE OR REPLACE FUNCTION public.distance_m(_lat1 numeric, _lng1 numeric, _lat2 numeric, _lng2 numeric)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT round(6371000 * 2 * asin(sqrt(least(1::double precision,
    power(sin(radians((_lat2 - _lat1)::double precision) / 2), 2)
    + cos(radians(_lat1::double precision)) * cos(radians(_lat2::double precision))
      * power(sin(radians((_lng2 - _lng1)::double precision) / 2), 2)))))::integer
$$;

CREATE OR REPLACE FUNCTION public.check_in_by_location(_booking uuid, _lat numeric, _lng numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; p public.job_checkin_points; r integer; d integer; n timestamptz := now();
BEGIN
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'posicao_invalida'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Contratação não está ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada'; END IF;
  IF n < b.starts_at - interval '60 minutes' THEN
    RAISE EXCEPTION 'cedo_demais' USING DETAIL = jsonb_build_object('opens_at', b.starts_at - interval '60 minutes')::text;
  END IF;
  IF n > b.ends_at THEN RAISE EXCEPTION 'evento_encerrado'; END IF;
  SELECT * INTO p FROM public.job_checkin_points WHERE job_id = b.job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'sem_ponto'; END IF;
  SELECT j.checkin_radius_m INTO r FROM public.jobs j WHERE j.id = b.job_id;
  d := public.distance_m(_lat, _lng, p.checkin_lat, p.checkin_lng);
  IF d > r THEN
    RAISE EXCEPTION 'fora_da_area' USING DETAIL = jsonb_build_object('distance_m', d, 'radius_m', r)::text;
  END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, lat, lng, distance_m)
  VALUES (b.id, 'entrada', n, 'celular', round(_lat, 6), round(_lng, 6), d);
  UPDATE public.bookings SET checked_in_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_in', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'celular', 'distance_m', d));
  RETURN jsonb_build_object('checked_in_at', n, 'distance_m', d, 'radius_m', r);
END $$;
REVOKE EXECUTE ON FUNCTION public.check_in_by_location(uuid, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.check_in_by_location(uuid, numeric, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_out_by_location(_booking uuid, _lat numeric, _lng numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; p public.job_checkin_points; d integer; n timestamptz := now();
BEGIN
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'posicao_invalida'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Faça a entrada antes da saída'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'Saída já registrada'; END IF;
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
END $$;
REVOKE EXECUTE ON FUNCTION public.check_out_by_location(uuid, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.check_out_by_location(uuid, numeric, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.manual_check_in(_booking uuid, _document_type text, _reason text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT public.owns_company(b.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _document_type IS NULL OR _document_type NOT IN ('RG', 'CNH') THEN RAISE EXCEPTION 'Informe o documento conferido: RG ou CNH'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'Informe o motivo'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Contratação não está ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada'; END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, document_type, reason, validated_by)
  VALUES (b.id, 'entrada', n, 'portaria', _document_type, left(btrim(_reason), 200), auth.uid());
  UPDATE public.bookings SET checked_in_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_in', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'portaria', 'document_type', _document_type, 'reason', left(btrim(_reason), 200)));
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.manual_check_in(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.manual_check_in(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.manual_check_out(_booking uuid, _reason text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT public.owns_company(b.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'Informe o motivo'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Faça a entrada antes da saída'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'Saída já registrada'; END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, reason, validated_by)
  VALUES (b.id, 'saida', n, 'portaria', left(btrim(_reason), 200), auth.uid());
  UPDATE public.bookings SET checked_out_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_out', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'portaria', 'reason', left(btrim(_reason), 200)));
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.manual_check_out(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.manual_check_out(uuid, text) TO authenticated;

-- The QR entry keeps working as before and now also leaves a row in checkins.
CREATE OR REPLACE FUNCTION public.check_in_booking(_token text)
 RETURNS TABLE(booking_id uuid, job_title text, professional_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, checked_in_at timestamp with time zone)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare t public.service_qr_tokens; b public.bookings;
begin
  select * into t from public.service_qr_tokens where token=_token;
  if not found or t.expires_at < now() then raise exception 'QR Code inválido ou expirado'; end if;
  select * into b from public.bookings where id=t.booking_id;
  if not public.owns_company(b.company_id) then raise exception 'Este QR Code não pertence à sua empresa'; end if;
  if b.status <> 'confirmed' then raise exception 'Contratação não está ativa'; end if;
  if b.checked_in_at is not null then raise exception 'Entrada já registrada anteriormente'; end if;
  update public.bookings set checked_in_at=now(), updated_at=now() where id=b.id;
  insert into public.checkins (booking_id, kind, at, method, validated_by) values (b.id, 'entrada', now(), 'qr', auth.uid())
    on conflict on constraint checkins_booking_id_kind_key do nothing;
  update public.service_qr_tokens set last_scanned_at=now(), scanned_by=auth.uid() where id=t.id;
  perform public.write_audit('check_in','booking',b.id,jsonb_build_object('job_id',b.job_id));
  return query select b.id, j.title, coalesce(p.full_name,'Profissional'), b.starts_at, b.ends_at, now()
    from public.jobs j, public.profiles p where j.id=b.job_id and p.id=b.professional_id;
end $function$;

-- Who arrived, who is on the way, who is late and who left, for the company's check-in screen.
CREATE OR REPLACE FUNCTION public.job_checkin_board(_job uuid, _now timestamptz DEFAULT now())
RETURNS TABLE(booking_id uuid, professional_name text, job_role_id uuid, role_label text, starts_at timestamptz, status text,
  checked_in_at timestamptz, checked_out_at timestamptz, in_method text, in_distance_m integer, in_document text, out_method text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, coalesce(p.full_name, 'Profissional'), b.job_role_id, b.role_label, b.starts_at,
    CASE WHEN b.checked_out_at IS NOT NULL THEN 'saiu'
         WHEN b.checked_in_at IS NOT NULL THEN 'chegou'
         WHEN _now >= b.starts_at + interval '15 minutes' THEN 'atrasado'
         ELSE 'a_caminho' END,
    b.checked_in_at, b.checked_out_at, i.method, i.distance_m, i.document_type, o.method
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.checkins i ON i.booking_id = b.id AND i.kind = 'entrada'
  LEFT JOIN public.checkins o ON o.booking_id = b.id AND o.kind = 'saida'
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed')
    AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND (public.owns_company(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role)))
  ORDER BY b.starts_at, 2
$$;
REVOKE EXECUTE ON FUNCTION public.job_checkin_board(uuid, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_checkin_board(uuid, timestamptz) TO authenticated;

-- 15 minutes after the role's entry time without an entry: tell the company once.
CREATE OR REPLACE FUNCTION public.process_late_checkins(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; n integer := 0;
BEGIN
  FOR b IN SELECT k.id, k.job_id, k.role_label, k.starts_at, j.title, c.owner_id, coalesce(p.full_name, 'Profissional') AS full_name
             FROM public.bookings k
             JOIN public.jobs j ON j.id = k.job_id
             JOIN public.companies c ON c.id = k.company_id
             JOIN public.profiles p ON p.id = k.professional_id
            WHERE k.status = 'confirmed' AND k.checked_in_at IS NULL AND k.late_notified_at IS NULL
              AND k.starts_at + interval '15 minutes' <= _now AND k.ends_at > _now
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    UPDATE public.bookings SET late_notified_at = _now WHERE id = b.id;
    PERFORM public.notify(b.owner_id, 'Profissional atrasado',
      b.full_name || ' ainda não fez a entrada' || coalesce(' · ' || b.role_label, '') || ' · ' || b.title || '.',
      '/contratante/vagas/' || b.job_id || '/checkin', 'empresa_atraso', true,
      jsonb_build_object('profissional', b.full_name, 'cargo', coalesce(b.role_label, b.title), 'evento', b.title,
        'horario', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI')));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_late_checkins(timestamptz, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_late_checkins(timestamptz, uuid) TO service_role;

-- The routine that already runs every 5 minutes also looks for late arrivals: no extra scheduled runs.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position('process_late_checkins' IN def) = 0 THEN
    patched := replace(def, 'RETURN jsonb_build_object(''opened''', E'PERFORM public.process_late_checkins(_now, _job);\n  RETURN jsonb_build_object(''opened''');
    IF patched = def THEN RAISE EXCEPTION 'process_presence_and_waitlist: return statement not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;