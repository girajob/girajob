-- Recados (messages from the company to hired people), stage 1.
-- Reuses: notify + Web Push (no new push table), company_can + scope_role_ok (area managers), bookings (only hired
-- people of the company's event), job_team_messages / send_job_team_message (team message, unchanged rules).
-- New: one row per person in job_messages with read/answer, a recado to ONE person (normal or urgent, "onde ir"),
-- quick answers ("Estou indo" / "Não consigo agora" + reason, "Ok, entendi", short text), the 'mensagens' team permission,
-- "Lembrar quem não leu" and the admin settings (minutes without answer; WhatsApp minutes stored for later).
-- The worker's phone, e-mail and CPF never leave through these functions.

-- 1. permission "Enviar mensagens" for company team logins (the owner always can)
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'public.company_members'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%perms <@%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE public.company_members DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE public.company_members ADD CONSTRAINT company_members_perms_check
  CHECK (perms <@ ARRAY['portaria', 'listas', 'vagas', 'financeiro', 'ocorrencias', 'caixa', 'mensagens']::text[]);

-- 2. notice kind for recados (workers can't turn urgent ones off; company gets 'recado_resposta')
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'public.notifications'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IS NULL OR kind = ANY (ARRAY[
  'contratado', 'confirmar_presenca', 'chamado_reserva', 'convite', 'evento_alterado', 'vagas_novas', 'empresa_desistencia',
  'empresa_atraso', 'ocorrencia', 'pagamento', 'nova_candidatura', 'admin_empresa', 'admin_vaga', 'admin_cadastro', 'campanha',
  'recado', 'recado_resposta']::text[]));

DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'public.notification_preferences'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%campanha%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE public.notification_preferences DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind = ANY (ARRAY[
  'contratado', 'confirmar_presenca', 'chamado_reserva', 'convite', 'evento_alterado', 'vagas_novas', 'empresa_desistencia',
  'empresa_atraso', 'ocorrencia', 'pagamento', 'nova_candidatura', 'admin_empresa', 'admin_vaga', 'admin_cadastro', 'campanha',
  'recado', 'recado_resposta']::text[]));

-- 3. one row per person who received a recado (also for team messages from now on)
CREATE TABLE IF NOT EXISTS public.job_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  professional_id uuid NOT NULL,
  team_message_id uuid REFERENCES public.job_team_messages(id) ON DELETE CASCADE,
  sender_id uuid,
  sender_name text,
  kind text NOT NULL DEFAULT 'pessoa' CHECK (kind IN ('pessoa', 'equipe')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgente')),
  place text CHECK (place IS NULL OR char_length(place) <= 60),
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  response text CHECK (response IS NULL OR response IN ('indo', 'nao_consigo', 'ok', 'texto')),
  response_note text CHECK (response_note IS NULL OR char_length(response_note) <= 300),
  responded_at timestamptz,
  reminded_at timestamptz,
  whatsapp_sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS job_messages_job_idx ON public.job_messages (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS job_messages_pro_idx ON public.job_messages (professional_id, created_at DESC);
CREATE INDEX IF NOT EXISTS job_messages_team_idx ON public.job_messages (team_message_id);
ALTER TABLE public.job_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_messages FROM anon, authenticated;

INSERT INTO public.platform_settings (key, value) VALUES
  ('recado_sem_resposta_min', '5'::jsonb),
  ('whatsapp_recado_normal_min', '30'::jsonb),
  ('whatsapp_recado_urgente_min', '5'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Who is sending: "Karol · Arcos Dourados" (team member name, else the profile name).
CREATE OR REPLACE FUNCTION public.message_sender_name(_company uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT split_part(m.name, ' ', 1) FROM public.company_members m WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo' LIMIT 1),
    (SELECT split_part(p.full_name, ' ', 1) FROM public.profiles p WHERE p.id = auth.uid()), 'Equipe')
    || ' · ' || coalesce((SELECT c.name FROM public.companies c WHERE c.id = _company), 'Empresa');
$$;
REVOKE ALL ON FUNCTION public.message_sender_name(uuid) FROM PUBLIC, anon, authenticated;

-- 4. recado to one hired person
CREATE OR REPLACE FUNCTION public.send_person_message(_booking uuid, _body text, _priority text DEFAULT 'normal', _place text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k public.bookings; j public.jobs; txt text := btrim(coalesce(_body, '')); pl text := nullif(btrim(coalesce(_place, '')), ''); new_id uuid; who text; title text;
BEGIN
  SELECT * INTO k FROM public.bookings WHERE id = _booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contratação não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = k.job_id;
  IF NOT public.company_can(j.company_id, 'mensagens') THEN RAISE EXCEPTION 'Sem permissão para enviar recados. Peça ao dono da empresa para liberar “Enviar mensagens”.'; END IF;
  IF k.job_role_id IS NOT NULL AND NOT public.scope_role_ok(j.company_id, k.job_role_id) THEN RAISE EXCEPTION 'Esta pessoa não é da sua área'; END IF;
  IF k.status <> 'confirmed' OR k.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Esta pessoa não está mais contratada neste evento'; END IF;
  IF j.ends_at < now() - interval '1 day' THEN RAISE EXCEPTION 'Este evento já terminou'; END IF;
  IF _priority NOT IN ('normal', 'urgente') THEN RAISE EXCEPTION 'Escolha a prioridade'; END IF;
  IF char_length(txt) < 2 THEN RAISE EXCEPTION 'Escreva o recado'; END IF;
  IF char_length(txt) > 500 THEN RAISE EXCEPTION 'O recado pode ter até 500 caracteres'; END IF;
  IF char_length(coalesce(pl, '')) > 60 THEN RAISE EXCEPTION 'O local pode ter até 60 caracteres'; END IF;
  IF (SELECT count(*) FROM public.job_messages m WHERE m.job_id = j.id AND m.kind = 'pessoa' AND m.created_at > now() - interval '1 hour') >= 100 THEN
    RAISE EXCEPTION 'Limite de 100 recados por hora neste evento';
  END IF;
  who := public.message_sender_name(j.company_id);
  INSERT INTO public.job_messages (job_id, company_id, booking_id, professional_id, sender_id, sender_name, kind, priority, place, body)
  VALUES (j.id, j.company_id, k.id, k.professional_id, auth.uid(), who, 'pessoa', _priority, pl, txt) RETURNING job_messages.id INTO new_id;
  title := split_part(who, ' · ', 2) || ' · ' || CASE WHEN _priority = 'urgente'
    THEN 'RECADO URGENTE' || coalesce(' · Local: ' || pl, '') ELSE 'Recado · ' || j.title END;
  PERFORM public.notify(k.professional_id, title, txt, '/profissional/recado/' || new_id, 'recado', _priority = 'urgente',
    jsonb_build_object('evento', j.title, 'mensagem', txt));
  PERFORM public.write_audit('person_message', 'booking', k.id, jsonb_build_object('priority', _priority));
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.send_person_message(uuid, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.send_person_message(uuid, text, text, text) TO authenticated;

-- 5. team messages now also keep one row per person (same rules, same notice; the link opens the recado page)
DO $$
DECLARE def text;
  a text := 'FOR b IN SELECT k.professional_id FROM public.bookings k';
  b2 text := '''/profissional/agenda'', ''evento_alterado'', true,';
BEGIN
  def := pg_get_functiondef('public.send_job_team_message(uuid, text, text)'::regprocedure);
  IF position(a IN def) = 0 OR position(b2 IN def) = 0 THEN RAISE EXCEPTION 'send_job_team_message: trecho não encontrado'; END IF;
  def := replace(def, a, 'FOR b IN SELECT k.professional_id, k.id AS booking_id FROM public.bookings k');
  def := replace(def, 'DECLARE j public.jobs;', 'DECLARE rid uuid; who text; j public.jobs;');
  def := replace(def, '    PERFORM public.notify(b.professional_id,',
    '    IF who IS NULL THEN who := public.message_sender_name(j.company_id); END IF;
    INSERT INTO public.job_messages (job_id, company_id, booking_id, professional_id, team_message_id, sender_id, sender_name, kind, priority, body)
    VALUES (_job, j.company_id, b.booking_id, b.professional_id, mid, auth.uid(), who, ''equipe'', ''normal'', txt) RETURNING id INTO rid;
    PERFORM public.notify(b.professional_id,');
  def := replace(def, b2, '''/profissional/recado/'' || rid, ''evento_alterado'', true,');
  EXECUTE def;
END $$;

-- 6. company: every recado of the event with read / answer (area managers see only their area)
CREATE OR REPLACE FUNCTION public.job_messages_board(_job uuid)
RETURNS TABLE(id uuid, kind text, team_message_id uuid, booking_id uuid, professional_id uuid, full_name text, avatar_url text, role_label text,
              priority text, place text, body text, sender_name text, created_at timestamptz, read_at timestamptz, response text,
              response_note text, responded_at timestamptz, reminded_at timestamptz, arrived_at timestamptz, checked_in_at timestamptz,
              checked_out_at timestamptz, silent_minutes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE jobs.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'mensagens') OR public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT m.id, m.kind, m.team_message_id, m.booking_id, m.professional_id, p.full_name, p.avatar_url, k.role_label,
         m.priority, m.place, m.body, m.sender_name, m.created_at, m.read_at, m.response, m.response_note, m.responded_at, m.reminded_at,
         k.arrived_at, k.checked_in_at, k.checked_out_at,
         public.setting_number('recado_sem_resposta_min', 5)::integer
  FROM public.job_messages m
  JOIN public.profiles p ON p.id = m.professional_id
  LEFT JOIN public.bookings k ON k.id = m.booking_id
  WHERE m.job_id = _job AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))
  ORDER BY m.created_at DESC
  LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_messages_board(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_messages_board(uuid) TO authenticated;

-- 7. "Lembrar quem não leu": a team message or one recado; at most once every 10 minutes per person
CREATE OR REPLACE FUNCTION public.remind_unread_messages(_job uuid, _team_message uuid DEFAULT NULL, _message uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; m record; n integer := 0;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'mensagens') OR public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  FOR m IN SELECT x.* FROM public.job_messages x LEFT JOIN public.bookings k ON k.id = x.booking_id
            WHERE x.job_id = _job AND x.read_at IS NULL
              AND (x.reminded_at IS NULL OR x.reminded_at < now() - interval '10 minutes')
              AND ((_team_message IS NOT NULL AND x.team_message_id = _team_message) OR (_message IS NOT NULL AND x.id = _message))
              AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))
            FOR UPDATE OF x LOOP
    UPDATE public.job_messages SET reminded_at = now() WHERE id = m.id;
    PERFORM public.notify(m.professional_id, 'Lembrete: ' || split_part(coalesce(m.sender_name, ''), ' · ', 2) || ' mandou um recado',
      m.body, '/profissional/recado/' || m.id, 'recado', m.priority = 'urgente', '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.remind_unread_messages(uuid, uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remind_unread_messages(uuid, uuid, uuid) TO authenticated;

-- 8. worker: my recados (newest first) and one recado, which is marked as read when opened
CREATE OR REPLACE FUNCTION public.my_messages()
RETURNS TABLE(id uuid, job_id uuid, job_title text, job_starts_at timestamptz, company_name text, company_logo text, kind text, priority text,
              place text, body text, sender_name text, created_at timestamptz, read_at timestamptz, response text, response_note text, responded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id, m.job_id, j.title, j.starts_at, c.name, c.logo_url, m.kind, m.priority, m.place, m.body, m.sender_name, m.created_at,
         m.read_at, m.response, m.response_note, m.responded_at
  FROM public.job_messages m JOIN public.jobs j ON j.id = m.job_id JOIN public.companies c ON c.id = m.company_id
  WHERE m.professional_id = auth.uid()
  ORDER BY m.created_at DESC LIMIT 200;
$$;
REVOKE EXECUTE ON FUNCTION public.my_messages() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_messages() TO authenticated;

CREATE OR REPLACE FUNCTION public.open_my_message(_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.job_messages; j public.jobs; c public.companies; k public.bookings;
BEGIN
  SELECT * INTO m FROM public.job_messages WHERE id = _id AND professional_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Recado não encontrado'; END IF;
  IF m.read_at IS NULL THEN UPDATE public.job_messages SET read_at = now() WHERE id = _id RETURNING * INTO m; END IF;
  -- the notice of this recado counts as read too
  UPDATE public.notifications SET read_at = now() WHERE user_id = auth.uid() AND read_at IS NULL AND link = '/profissional/recado/' || _id;
  SELECT * INTO j FROM public.jobs WHERE id = m.job_id;
  SELECT * INTO c FROM public.companies WHERE id = m.company_id;
  SELECT * INTO k FROM public.bookings WHERE id = m.booking_id;
  RETURN jsonb_build_object('id', m.id, 'kind', m.kind, 'priority', m.priority, 'place', m.place, 'body', m.body, 'sender_name', m.sender_name,
    'created_at', m.created_at, 'read_at', m.read_at, 'response', m.response, 'response_note', m.response_note, 'responded_at', m.responded_at,
    'job_id', j.id, 'job_title', j.title, 'starts_at', coalesce(k.starts_at, j.starts_at), 'ends_at', j.ends_at,
    'company_name', c.name, 'company_logo', c.logo_url, 'role_label', k.role_label,
    'hired', k.id IS NOT NULL AND k.status = 'confirmed' AND k.cancelled_at IS NULL);
END $$;
REVOKE EXECUTE ON FUNCTION public.open_my_message(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.open_my_message(uuid) TO authenticated;

-- 9. worker answers with one tap (or a short text); the sender is told, urgently for urgent recados
CREATE OR REPLACE FUNCTION public.answer_my_message(_id uuid, _response text, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.job_messages; who text; what text; note text := nullif(btrim(coalesce(_note, '')), ''); j public.jobs;
BEGIN
  SELECT * INTO m FROM public.job_messages WHERE id = _id AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recado não encontrado'; END IF;
  IF _response NOT IN ('indo', 'nao_consigo', 'ok', 'texto') THEN RAISE EXCEPTION 'Escolha uma resposta'; END IF;
  IF _response = 'texto' AND note IS NULL THEN RAISE EXCEPTION 'Escreva a resposta'; END IF;
  IF char_length(coalesce(note, '')) > 300 THEN RAISE EXCEPTION 'A resposta pode ter até 300 caracteres'; END IF;
  IF m.created_at < now() - interval '3 days' THEN RAISE EXCEPTION 'Este recado é antigo e não aceita mais resposta'; END IF;
  UPDATE public.job_messages SET response = _response, response_note = note, responded_at = now(), read_at = coalesce(read_at, now())
   WHERE id = _id;
  IF m.sender_id IS NOT NULL THEN
    SELECT full_name INTO who FROM public.profiles WHERE id = m.professional_id;
    SELECT * INTO j FROM public.jobs WHERE id = m.job_id;
    what := CASE _response WHEN 'indo' THEN 'Estou indo' WHEN 'nao_consigo' THEN 'Não consigo agora' WHEN 'ok' THEN 'Ok, entendi' ELSE 'Respondeu' END;
    PERFORM public.notify(m.sender_id, split_part(coalesce(who, 'Profissional'), ' ', 1) || ': ' || what,
      coalesce(note, m.body), '/contratante/vagas/' || m.job_id || '?recados=1', 'recado_resposta', m.priority = 'urgente',
      jsonb_build_object('evento', j.title));
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.answer_my_message(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.answer_my_message(uuid, text, text) TO authenticated;

-- 10. admin: read the recados of an event when there is a complaint (admin_job_detail already opens the event)
CREATE OR REPLACE FUNCTION public.admin_job_messages(_job uuid)
RETURNS TABLE(id uuid, kind text, full_name text, priority text, place text, body text, sender_name text, created_at timestamptz,
              read_at timestamptz, response text, response_note text, responded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.id, m.kind, p.full_name, m.priority, m.place, m.body, m.sender_name, m.created_at, m.read_at, m.response, m.response_note, m.responded_at
    FROM public.job_messages m JOIN public.profiles p ON p.id = m.professional_id WHERE m.job_id = _job ORDER BY m.created_at DESC LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_job_messages(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_job_messages(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
