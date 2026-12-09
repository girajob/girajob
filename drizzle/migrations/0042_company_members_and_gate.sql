-- Company team access (each person with their own login and phone) and the gate ("portaria") app.
-- Phase 1: permissions 'portaria' and 'listas' are enforced here; 'vagas', 'financeiro' and 'ocorrencias'
-- are stored now and enforced in the full portal in a later migration.

CREATE TABLE public.company_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  contact text CHECK (contact IS NULL OR char_length(contact) <= 120),
  perms text[] NOT NULL DEFAULT '{portaria,listas}'
    CHECK (perms <@ ARRAY['portaria','listas','vagas','financeiro','ocorrencias']::text[]),
  status text NOT NULL DEFAULT 'convidado' CHECK (status IN ('convidado','ativo','removido')),
  invite_token text UNIQUE,
  invite_expires_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  removed_at timestamptz
);
CREATE UNIQUE INDEX company_members_one_active ON public.company_members (company_id, user_id) WHERE status <> 'removido' AND user_id IS NOT NULL;
CREATE INDEX company_members_user_idx ON public.company_members (user_id) WHERE status = 'ativo';
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;
-- The owner reads the company's list; each member reads their own row. The invite token never leaves through a SELECT.
CREATE POLICY "members owner or self" ON public.company_members FOR SELECT TO authenticated
  USING (public.owns_company(company_id) OR user_id = auth.uid());
REVOKE ALL ON public.company_members FROM anon, authenticated;
GRANT SELECT (id, company_id, user_id, name, contact, perms, status, created_at, accepted_at, removed_at, invite_expires_at) ON public.company_members TO authenticated;

-- Owner, or an active member holding the permission.
CREATE FUNCTION public.company_can(_company uuid, _perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.owns_company(_company) OR EXISTS (
    SELECT 1 FROM public.company_members m
    WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo' AND _perm = ANY (m.perms))
$$;
REVOKE EXECUTE ON FUNCTION public.company_can(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_can(uuid, text) TO authenticated;

-- How people may enter each event (chosen by the company): QR, typed worker code, face (needs a provider: later).
ALTER TABLE public.jobs ADD COLUMN checkin_methods text[] NOT NULL DEFAULT '{qr,codigo}'
  CHECK (checkin_methods <@ ARRAY['qr','codigo','rosto']::text[]);

-- The worker's 6-digit entry code, shown under the QR in the agenda.
ALTER TABLE public.bookings ADD COLUMN entry_code text;
UPDATE public.bookings SET entry_code = lpad((floor(random() * 1000000))::int::text, 6, '0') WHERE entry_code IS NULL;
ALTER TABLE public.bookings ALTER COLUMN entry_code SET DEFAULT lpad((floor(random() * 1000000))::int::text, 6, '0');
CREATE INDEX bookings_job_entry_code_idx ON public.bookings (job_id, entry_code);

ALTER TABLE public.checkins DROP CONSTRAINT IF EXISTS checkins_method_check;
ALTER TABLE public.checkins ADD CONSTRAINT checkins_method_check CHECK (method IN ('celular','qr','portaria','codigo','rosto'));

-- ───────────── Owner: manage the team ─────────────
CREATE FUNCTION public.create_company_member(_name text, _contact text, _perms text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_company uuid; v_id uuid; v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
BEGIN
  SELECT id INTO v_company FROM public.companies WHERE owner_id = auth.uid() ORDER BY created_at LIMIT 1;
  IF v_company IS NULL THEN RAISE EXCEPTION 'Só o dono da empresa adiciona pessoas'; END IF;
  IF char_length(btrim(coalesce(_name, ''))) < 2 THEN RAISE EXCEPTION 'Escreva o nome da pessoa'; END IF;
  IF coalesce(array_length(_perms, 1), 0) = 0 THEN RAISE EXCEPTION 'Escolha pelo menos uma permissão'; END IF;
  IF (SELECT count(*) FROM public.company_members WHERE company_id = v_company AND status <> 'removido') >= 30 THEN
    RAISE EXCEPTION 'Limite de 30 pessoas com acesso. Tire o acesso de quem não usa mais.';
  END IF;
  INSERT INTO public.company_members (company_id, name, contact, perms, invite_token, invite_expires_at, created_by)
  VALUES (v_company, btrim(_name), nullif(btrim(_contact), ''), (SELECT array_agg(DISTINCT p) FROM unnest(_perms) p), v_token, now() + interval '7 days', auth.uid())
  RETURNING id INTO v_id;
  PERFORM public.write_audit('member_invited', 'company_member', v_id, jsonb_build_object('perms', _perms));
  RETURN jsonb_build_object('id', v_id, 'token', v_token);
END $$;

CREATE FUNCTION public.update_company_member(_member uuid, _perms text[], _name text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members;
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member FOR UPDATE;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF m.status = 'removido' THEN RAISE EXCEPTION 'Esta pessoa já não tem acesso'; END IF;
  IF coalesce(array_length(_perms, 1), 0) = 0 THEN RAISE EXCEPTION 'Escolha pelo menos uma permissão'; END IF;
  UPDATE public.company_members SET perms = (SELECT array_agg(DISTINCT p) FROM unnest(_perms) p),
    name = coalesce(nullif(btrim(_name), ''), name) WHERE id = _member;
  PERFORM public.write_audit('member_updated', 'company_member', _member, jsonb_build_object('perms', _perms));
END $$;

-- Removing ends access at once: every check reads status on each call.
CREATE FUNCTION public.remove_company_member(_member uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members;
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member FOR UPDATE;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.company_members SET status = 'removido', removed_at = now(), invite_token = NULL WHERE id = _member;
  PERFORM public.write_audit('member_removed', 'company_member', _member, '{}'::jsonb);
END $$;

CREATE FUNCTION public.renew_member_invite(_member uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members; v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
BEGIN
  SELECT * INTO m FROM public.company_members WHERE id = _member FOR UPDATE;
  IF NOT FOUND OR NOT public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF m.status <> 'convidado' THEN RAISE EXCEPTION 'Esta pessoa já aceitou o convite'; END IF;
  UPDATE public.company_members SET invite_token = v_token, invite_expires_at = now() + interval '7 days' WHERE id = _member;
  RETURN v_token;
END $$;

-- Owner's list with how many entries each person confirmed.
CREATE FUNCTION public.company_members_list() RETURNS TABLE(id uuid, name text, contact text, perms text[], status text, created_at timestamptz,
  accepted_at timestamptz, invite_expires_at timestamptz, entries integer, last_entry_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.id, m.name, m.contact, m.perms, m.status, m.created_at, m.accepted_at, m.invite_expires_at,
    (SELECT count(*)::integer FROM public.checkins c JOIN public.bookings b ON b.id = c.booking_id WHERE c.validated_by = m.user_id AND b.company_id = m.company_id),
    (SELECT max(c.at) FROM public.checkins c JOIN public.bookings b ON b.id = c.booking_id WHERE c.validated_by = m.user_id AND b.company_id = m.company_id)
  FROM public.company_members m JOIN public.companies co ON co.id = m.company_id
  WHERE co.owner_id = auth.uid() AND m.status <> 'removido'
  ORDER BY m.created_at
$$;

-- ───────────── The invited person ─────────────
-- Readable before login (the link is the secret): only the company and what the person will be able to do.
CREATE FUNCTION public.invite_info(_token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT jsonb_build_object('company', c.name, 'logo_url', c.logo_url, 'name', m.name, 'perms', m.perms,
    'valid', m.status = 'convidado' AND m.invite_expires_at > now())
  FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
  WHERE m.invite_token = _token AND char_length(_token) >= 32
$$;

CREATE FUNCTION public.accept_company_invite(_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.company_members;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta para aceitar'; END IF;
  SELECT * INTO m FROM public.company_members WHERE invite_token = _token FOR UPDATE;
  IF NOT FOUND OR m.status <> 'convidado' OR m.invite_expires_at < now() THEN
    RAISE EXCEPTION 'Convite inválido ou vencido. Peça um novo link para a empresa.';
  END IF;
  IF public.owns_company(m.company_id) THEN RAISE EXCEPTION 'Você já é o dono desta empresa'; END IF;
  IF EXISTS (SELECT 1 FROM public.company_members x WHERE x.company_id = m.company_id AND x.user_id = auth.uid() AND x.status = 'ativo') THEN
    RAISE EXCEPTION 'Você já tem acesso a esta empresa';
  END IF;
  UPDATE public.company_members SET user_id = auth.uid(), status = 'ativo', accepted_at = now(), invite_token = NULL WHERE id = m.id;
  PERFORM public.write_audit('member_accepted', 'company_member', m.id, '{}'::jsonb);
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = m.company_id), m.name || ' aceitou o convite',
    'Já pode usar o GiraJob da sua empresa com as permissões que você escolheu.', '/contratante/acessos', NULL, false, '{}'::jsonb);
  RETURN m.company_id;
END $$;

CREATE FUNCTION public.my_memberships() RETURNS TABLE(member_id uuid, company_id uuid, company text, logo_url text, perms text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.id, c.id, c.name, c.logo_url, m.perms
  FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
  WHERE m.user_id = auth.uid() AND m.status = 'ativo'
  ORDER BY c.name
$$;

-- ───────────── Gate (portaria) ─────────────
-- Events of the companies this person can work the gate or see lists for: from 12 h ago to 2 days ahead.
CREATE FUNCTION public.portaria_events() RETURNS TABLE(job_id uuid, title text, company text, starts_at timestamptz, ends_at timestamptz,
  venue text, hired integer, checked_in integer, methods text[], can_gate boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT j.id, j.title, c.name, j.starts_at, j.ends_at, j.venue_name,
    (SELECT count(*)::integer FROM public.bookings b WHERE b.job_id = j.id AND b.status IN ('confirmed','completed')),
    (SELECT count(*)::integer FROM public.bookings b WHERE b.job_id = j.id AND b.checked_in_at IS NOT NULL),
    j.checkin_methods, public.company_can(j.company_id, 'portaria')
  FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
  WHERE j.status <> 'draft' AND j.ends_at >= now() - interval '12 hours' AND j.starts_at <= now() + interval '2 days'
    AND (public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'listas'))
  ORDER BY j.starts_at
  LIMIT 50
$$;

CREATE FUNCTION public.portaria_board(_job uuid) RETURNS TABLE(booking_id uuid, name text, avatar_url text, role_label text, starts_at timestamptz,
  status text, checked_in_at timestamptz, checked_out_at timestamptz, entry_method text, validated_by_name text, phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; v_lists boolean;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'listas')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  v_lists := public.company_can(j.company_id, 'listas');
  RETURN QUERY
  SELECT b.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, b.role_label, b.starts_at,
    CASE WHEN b.checked_out_at IS NOT NULL THEN 'saiu' WHEN b.checked_in_at IS NOT NULL THEN 'dentro'
         WHEN now() >= b.starts_at + interval '15 minutes' THEN 'atrasado' ELSE 'falta' END,
    b.checked_in_at, b.checked_out_at, i.method,
    (SELECT coalesce(vp.full_name, 'Equipe') FROM public.profiles vp WHERE vp.id = i.validated_by),
    CASE WHEN v_lists THEN p.phone END
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.checkins i ON i.booking_id = b.id AND i.kind = 'entrada'
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ORDER BY 2;
END $$;

-- Who is this? By the QR token or the 6-digit code; nothing is recorded yet.
CREATE FUNCTION public.portaria_identify(_job uuid, _qr text DEFAULT NULL, _code text DEFAULT NULL)
RETURNS TABLE(booking_id uuid, name text, avatar_url text, role_label text, starts_at timestamptz, confirmed boolean, verified boolean,
  checked_in_at timestamptz, method text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; v_booking uuid; v_method text; n integer;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF nullif(btrim(_qr), '') IS NOT NULL THEN
    IF NOT 'qr' = ANY (j.checkin_methods) THEN RAISE EXCEPTION 'Neste evento a entrada pelo QR está desligada'; END IF;
    SELECT t.booking_id INTO v_booking FROM public.service_qr_tokens t WHERE t.token = btrim(_qr) AND t.expires_at > now();
    IF v_booking IS NULL OR NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = v_booking AND b.job_id = _job) THEN
      RAISE EXCEPTION 'QR não é deste evento ou já venceu';
    END IF;
    v_method := 'qr';
  ELSIF nullif(btrim(_code), '') IS NOT NULL THEN
    IF NOT 'codigo' = ANY (j.checkin_methods) THEN RAISE EXCEPTION 'Neste evento a entrada pelo código está desligada'; END IF;
    SELECT count(*), min(b.id::text)::uuid INTO n, v_booking FROM public.bookings b
      WHERE b.job_id = _job AND b.entry_code = btrim(_code) AND b.status IN ('confirmed','completed');
    IF n = 0 THEN RAISE EXCEPTION 'Código não encontrado neste evento'; END IF;
    IF n > 1 THEN RAISE EXCEPTION 'Código repetido neste evento: use o QR ou a busca por nome'; END IF;
    v_method := 'codigo';
  ELSE
    RAISE EXCEPTION 'Leia o QR ou digite o código';
  END IF;
  PERFORM public.write_audit('gate_identify', 'booking', v_booking, jsonb_build_object('method', v_method));
  RETURN QUERY
  SELECT b.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, b.role_label, b.starts_at, b.confirmed_at IS NOT NULL,
    p.status = 'approved', b.checked_in_at, v_method
  FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id WHERE b.id = v_booking;
END $$;

-- Records the entry. The proof (QR token or code) is checked again here.
CREATE FUNCTION public.portaria_check_in(_booking uuid, _method text, _proof text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contratação não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF NOT public.company_can(b.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _method NOT IN ('qr','codigo') OR NOT _method = ANY (j.checkin_methods) THEN RAISE EXCEPTION 'Forma de entrada desligada neste evento'; END IF;
  IF _method = 'qr' AND NOT EXISTS (SELECT 1 FROM public.service_qr_tokens t WHERE t.token = btrim(_proof) AND t.booking_id = b.id AND t.expires_at > now()) THEN
    RAISE EXCEPTION 'QR inválido ou vencido';
  END IF;
  IF _method = 'codigo' AND b.entry_code IS DISTINCT FROM btrim(_proof) THEN RAISE EXCEPTION 'Código não confere'; END IF;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Contratação não está ativa'; END IF;
  IF b.checked_in_at IS NOT NULL THEN RAISE EXCEPTION 'Entrada já registrada às %', to_char(b.checked_in_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI'); END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, validated_by) VALUES (b.id, 'entrada', n, _method, auth.uid())
    ON CONFLICT ON CONSTRAINT checkins_booking_id_kind_key DO NOTHING;
  UPDATE public.bookings SET checked_in_at = n, updated_at = n WHERE id = b.id;
  IF _method = 'qr' THEN UPDATE public.service_qr_tokens SET last_scanned_at = n, scanned_by = auth.uid() WHERE booking_id = b.id; END IF;
  PERFORM public.write_audit('check_in', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', _method));
  RETURN n;
END $$;

-- "Não é a pessoa": nothing is recorded as entry; the owner is told at once.
CREATE FUNCTION public.portaria_flag(_booking uuid, _note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; v_who text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT coalesce(full_name, 'Profissional') INTO v_who FROM public.profiles WHERE id = b.professional_id;
  PERFORM public.write_audit('gate_identity_refused', 'booking', b.id, jsonb_build_object('note', left(nullif(btrim(_note), ''), 300)));
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = b.company_id), 'Portaria: pessoa não confere',
    'A pessoa que apresentou o acesso de ' || v_who || ' não é a do cadastro. A entrada não foi liberada.',
    '/contratante/vagas/' || b.job_id || '/checkin', 'ocorrencia', true, jsonb_build_object('booking_id', b.id));
END $$;

-- ───────────── Existing check-in functions also accept members with 'portaria' ─────────────
CREATE OR REPLACE FUNCTION public.manual_check_in(_booking uuid, _document_type text, _reason text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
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

CREATE OR REPLACE FUNCTION public.manual_check_out(_booking uuid, _reason text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; n timestamptz := now();
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'portaria') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'Informe o motivo'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Faça a entrada antes da saída'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'Saída já registrada'; END IF;
  INSERT INTO public.checkins (booking_id, kind, at, method, reason, validated_by)
  VALUES (b.id, 'saida', n, 'portaria', left(btrim(_reason), 200), auth.uid());
  UPDATE public.bookings SET checked_out_at = n WHERE id = b.id;
  PERFORM public.write_audit('check_out', 'booking', b.id, jsonb_build_object('job_id', b.job_id, 'method', 'portaria', 'reason', left(btrim(_reason), 200)));
  RETURN n;
END $$;

-- Print list: members with 'portaria' or 'listas' get it masked; full CPF stays with the owner and admin (audited).
CREATE OR REPLACE FUNCTION public.attendance_list(_job uuid, _job_role uuid DEFAULT NULL, _full_cpf boolean DEFAULT false)
 RETURNS TABLE(booking_id uuid, name text, job_role_id uuid, role_label text, cpf text, entry_at timestamptz, exit_at timestamptz, entry_method text, entry_document text, entry_distance_m integer)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare j public.jobs; v_full boolean := coalesce(_full_cpf, false); n integer;
begin
  select * into j from public.jobs where id = _job;
  if not found or auth.uid() is null or not (public.company_can(j.company_id, 'portaria') or public.company_can(j.company_id, 'listas') or public.has_role(auth.uid(),'admin')) then
    raise exception 'Sem permissão';
  end if;
  if v_full and not (public.owns_company(j.company_id) or public.has_role(auth.uid(),'admin')) then
    raise exception 'O CPF completo fica só com o dono da empresa';
  end if;
  if v_full then
    select count(*) into n from public.bookings b
      where b.job_id = _job and b.status <> 'cancelled' and (_job_role is null or b.job_role_id = _job_role);
    perform public.write_audit('attendance_full_cpf', 'job', _job, jsonb_build_object('job_role_id', _job_role, 'people', n));
  end if;
  return query
  select b.id, coalesce(p.full_name, 'Profissional'), b.job_role_id, b.role_label,
    case when p.cpf is null then 'não informado'
         when v_full then substr(p.cpf,1,3) || '.' || substr(p.cpf,4,3) || '.' || substr(p.cpf,7,3) || '-' || substr(p.cpf,10,2)
         else '***.' || substr(p.cpf,4,3) || '.' || substr(p.cpf,7,3) || '-**' end,
    coalesce(i.at, b.checked_in_at), coalesce(o.at, b.checked_out_at), i.method, i.document_type, i.distance_m
  from public.bookings b
  join public.profiles p on p.id = b.professional_id
  left join lateral (select c.at, c.method, c.document_type, c.distance_m from public.checkins c where c.booking_id = b.id and c.kind = 'entrada' order by c.at limit 1) i on true
  left join lateral (select c.at from public.checkins c where c.booking_id = b.id and c.kind = 'saida' order by c.at desc limit 1) o on true
  where b.job_id = _job and b.status <> 'cancelled' and (_job_role is null or b.job_role_id = _job_role)
  order by b.role_label nulls last, 2, b.id;
end $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'create_company_member(text, text, text[])', 'update_company_member(uuid, text[], text)', 'remove_company_member(uuid)',
    'renew_member_invite(uuid)', 'company_members_list()', 'accept_company_invite(text)', 'my_memberships()',
    'portaria_events()', 'portaria_board(uuid)', 'portaria_identify(uuid, text, text)', 'portaria_check_in(uuid, text, text)',
    'portaria_flag(uuid, text)']
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.invite_info(text) FROM public;
GRANT EXECUTE ON FUNCTION public.invite_info(text) TO anon, authenticated;
