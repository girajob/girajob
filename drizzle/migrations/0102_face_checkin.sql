-- Entry by face at the gate.
--   The worker registers their face once, with explicit consent (LGPD: biometric data is sensitive).
--   Only a numeric face signature (128 numbers) is kept, never the selfie. The worker can delete it any time.
--   At the gate the phone sends the signature of the face in front of it; the server compares it only with
--   the people hired for THAT event and answers who it is. Signatures never leave the server.
--   The gate person still sees the registration photo and confirms, as with the QR.
-- Also fixes checkins_method_check: 0076 left out 'codigo' (entry by 6-digit code) and 'rosto'.

ALTER TABLE public.checkins DROP CONSTRAINT IF EXISTS checkins_method_check;
ALTER TABLE public.checkins ADD CONSTRAINT checkins_method_check
  CHECK (method IN ('celular', 'qr', 'portaria', 'codigo', 'rosto', 'automatica'));

CREATE TABLE IF NOT EXISTS public.face_templates (
  professional_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  descriptor double precision[] NOT NULL CHECK (array_length(descriptor, 1) = 128),
  model text NOT NULL DEFAULT 'faceapi-128',
  consent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.face_templates ENABLE ROW LEVEL SECURITY;
-- No policies: nobody reads or writes the table directly; only the functions below.
REVOKE ALL ON public.face_templates FROM anon, authenticated;

-- Every comparison made at a gate, matched or not (audit and the proof used by portaria_check_in).
CREATE TABLE IF NOT EXISTS public.gate_face_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  matched_by uuid NOT NULL,
  distance real,
  used_at timestamptz,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gate_face_matches_by_at ON public.gate_face_matches (matched_by, at DESC);
ALTER TABLE public.gate_face_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gate_face_matches FROM anon, authenticated;

INSERT INTO public.platform_settings (key, value)
VALUES ('face_match_max_distance', '0.5'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.face_distance(a double precision[], b double precision[])
RETURNS double precision LANGUAGE sql IMMUTABLE STRICT SET search_path=public AS $$
  SELECT sqrt(sum((x - y) ^ 2)) FROM unnest(a, b) AS t(x, y)
$$;

CREATE OR REPLACE FUNCTION public.face_descriptor_ok(_d double precision[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT _d IS NOT NULL AND array_ndims(_d) = 1 AND array_length(_d, 1) = 128
    AND NOT EXISTS (SELECT 1 FROM unnest(_d) x WHERE x IS NULL OR x = 'NaN'::float8 OR abs(x) > 10)
    AND (SELECT sqrt(sum(x ^ 2)) FROM unnest(_d) x) > 0.1
$$;

-- Worker: is my face registered?
CREATE OR REPLACE FUNCTION public.my_face_status()
RETURNS TABLE(registered boolean, consent_at timestamptz, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT f.professional_id IS NOT NULL, f.consent_at, f.updated_at
  FROM (SELECT auth.uid() AS uid) me
  LEFT JOIN public.face_templates f ON f.professional_id = me.uid
$$;

-- Worker: register or replace my face. _consent must be true (the screen shows the terms first).
CREATE OR REPLACE FUNCTION public.set_my_face(_descriptor double precision[], _consent boolean)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE me uuid := auth.uid(); n timestamptz := now();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me) THEN RAISE EXCEPTION 'Complete o seu cadastro primeiro'; END IF;
  IF _consent IS DISTINCT FROM true THEN RAISE EXCEPTION 'Para cadastrar o rosto é preciso aceitar o uso para a entrada nos eventos'; END IF;
  IF NOT public.face_descriptor_ok(_descriptor) THEN RAISE EXCEPTION 'Não conseguimos ler o rosto. Tente de novo com boa luz'; END IF;
  INSERT INTO public.face_templates (professional_id, descriptor, consent_at, created_at, updated_at)
  VALUES (me, _descriptor, n, n, n)
  ON CONFLICT (professional_id) DO UPDATE SET descriptor = excluded.descriptor, consent_at = n, updated_at = n;
  PERFORM public.write_audit('face_registered', 'profile', me, '{}'::jsonb);
  RETURN n;
END $$;

-- Worker: delete my face (withdraws consent). Entry goes back to QR or code.
CREATE OR REPLACE FUNCTION public.delete_my_face()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  DELETE FROM public.face_templates WHERE professional_id = me;
  PERFORM public.write_audit('face_deleted', 'profile', me, '{}'::jsonb);
END $$;

-- Gate: how many of the hired team can enter by face.
CREATE OR REPLACE FUNCTION public.portaria_face_coverage(_job uuid)
RETURNS TABLE(total integer, with_face integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT count(*)::integer, count(f.professional_id)::integer
  FROM public.bookings b LEFT JOIN public.face_templates f ON f.professional_id = b.professional_id
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed');
END $$;

-- Gate: who is this face? Compared only with the people hired for this event.
-- Answers nobody when the best match is too far, or when two people are too close to tell apart.
CREATE OR REPLACE FUNCTION public.portaria_face_match(_job uuid, _descriptor double precision[])
RETURNS TABLE(booking_id uuid, name text, avatar_url text, role_label text, starts_at timestamptz, confirmed boolean, verified boolean,
  checked_in_at timestamptz, method text, match_id uuid, distance real)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  j public.jobs; me uuid := auth.uid(); v_max double precision; v_best uuid; v_d1 double precision; v_d2 double precision;
  v_match uuid; n integer;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT 'rosto' = ANY (j.checkin_methods) THEN RAISE EXCEPTION 'Neste evento a entrada pelo rosto está desligada'; END IF;
  IF NOT public.face_descriptor_ok(_descriptor) THEN RAISE EXCEPTION 'Não conseguimos ler o rosto. Aproxime e tente de novo'; END IF;
  SELECT count(*) INTO n FROM public.gate_face_matches m WHERE m.matched_by = me AND m.at > now() - interval '1 minute';
  IF n >= 30 THEN RAISE EXCEPTION 'Muitas tentativas seguidas. Espere um minuto ou use o QR'; END IF;
  v_max := greatest(0.3, least(0.7, coalesce(public.setting_number('face_match_max_distance', 0.5), 0.5)));

  SELECT (array_agg(c.id ORDER BY c.d))[1], (array_agg(c.d ORDER BY c.d))[1], (array_agg(c.d ORDER BY c.d))[2]
    INTO v_best, v_d1, v_d2
  FROM (
    SELECT b.id, public.face_distance(f.descriptor, _descriptor) AS d
    FROM public.bookings b JOIN public.face_templates f ON f.professional_id = b.professional_id
    WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ) c;

  IF v_best IS NULL OR v_d1 > v_max OR (v_d2 IS NOT NULL AND v_d2 - v_d1 < 0.06) THEN
    INSERT INTO public.gate_face_matches (job_id, booking_id, matched_by, distance) VALUES (_job, NULL, me, v_d1);
    RETURN;
  END IF;

  INSERT INTO public.gate_face_matches (job_id, booking_id, matched_by, distance)
  VALUES (_job, v_best, me, v_d1) RETURNING id INTO v_match;
  PERFORM public.write_audit('gate_identify', 'booking', v_best, jsonb_build_object('method', 'rosto', 'distance', round(v_d1::numeric, 3)));
  RETURN QUERY
  SELECT b.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, b.role_label, b.starts_at, b.confirmed_at IS NOT NULL,
    p.status = 'approved', b.checked_in_at, 'rosto'::text, v_match, v_d1::real
  FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id WHERE b.id = v_best;
END $$;

-- Records the entry. Now also accepts 'rosto': the proof is the match id, from the same gate person, in the last 5 minutes.
CREATE OR REPLACE FUNCTION public.portaria_check_in(_booking uuid, _method text, _proof text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; n timestamptz := now(); v_match uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contratação não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF NOT public.company_can(b.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _method NOT IN ('qr','codigo','rosto') OR NOT _method = ANY (j.checkin_methods) THEN RAISE EXCEPTION 'Forma de entrada desligada neste evento'; END IF;
  IF _method = 'qr' AND NOT EXISTS (SELECT 1 FROM public.service_qr_tokens t WHERE t.token = btrim(_proof) AND t.booking_id = b.id AND t.expires_at > now()) THEN
    RAISE EXCEPTION 'QR inválido ou vencido';
  END IF;
  IF _method = 'codigo' AND b.entry_code IS DISTINCT FROM btrim(_proof) THEN RAISE EXCEPTION 'Código não confere'; END IF;
  IF _method = 'rosto' THEN
    BEGIN v_match := btrim(_proof)::uuid; EXCEPTION WHEN others THEN v_match := NULL; END;
    IF v_match IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.gate_face_matches m
      WHERE m.id = v_match AND m.booking_id = b.id AND m.matched_by = auth.uid() AND m.used_at IS NULL AND m.at > now() - interval '5 minutes'
    ) THEN RAISE EXCEPTION 'Reconhecimento vencido: leia o rosto de novo'; END IF;
  END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Contratação não está ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada às %', to_char(b.checked_in_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI'); END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, validated_by) VALUES (b.id, 'entrada', n, _method, auth.uid())
    ON CONFLICT ON CONSTRAINT checkins_booking_id_kind_key DO NOTHING;
  UPDATE public.bookings SET checked_in_at = n, updated_at = n WHERE id = b.id;
  IF _method = 'qr' THEN UPDATE public.service_qr_tokens SET last_scanned_at = n, scanned_by = auth.uid() WHERE booking_id = b.id; END IF;
  IF _method = 'rosto' THEN UPDATE public.gate_face_matches SET used_at = n WHERE id = v_match; END IF;
  PERFORM public.write_audit('check_in', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', _method));
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.face_distance(double precision[], double precision[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.face_descriptor_ok(double precision[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_face_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_face(double precision[], boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_face() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.portaria_face_coverage(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.portaria_face_match(uuid, double precision[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.portaria_check_in(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_face_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_face(double precision[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_face() TO authenticated;
GRANT EXECUTE ON FUNCTION public.portaria_face_coverage(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.portaria_face_match(uuid, double precision[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.portaria_check_in(uuid, text, text) TO authenticated;
