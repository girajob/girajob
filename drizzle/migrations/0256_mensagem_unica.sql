-- Mensagem para a equipe: uma janela só para todos, por situação, por setor ou pessoas escolhidas,
-- com prioridade e local. Substitui o "Enviar recado" da ficha da pessoa (send_person_message fica para clientes antigos).

ALTER TABLE public.job_team_messages
  ADD COLUMN IF NOT EXISTS role_ids uuid[],
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS place text;
ALTER TABLE public.job_team_messages DROP CONSTRAINT IF EXISTS job_team_messages_target_check;
ALTER TABLE public.job_team_messages ADD CONSTRAINT job_team_messages_target_check
  CHECK (target = ANY (ARRAY['todos', 'nao_entraram', 'no_evento', 'trabalhou', 'pessoas']));
ALTER TABLE public.job_team_messages DROP CONSTRAINT IF EXISTS job_team_messages_body_check;
ALTER TABLE public.job_team_messages ADD CONSTRAINT job_team_messages_body_check CHECK (char_length(body) BETWEEN 2 AND 500);
ALTER TABLE public.job_team_messages DROP CONSTRAINT IF EXISTS job_team_messages_priority_check;
ALTER TABLE public.job_team_messages ADD CONSTRAINT job_team_messages_priority_check CHECK (priority IN ('normal', 'urgente'));
ALTER TABLE public.job_team_messages DROP CONSTRAINT IF EXISTS job_team_messages_place_check;
ALTER TABLE public.job_team_messages ADD CONSTRAINT job_team_messages_place_check CHECK (place IS NULL OR char_length(place) <= 60);

-- Quem pode receber: contratados ativos do evento, só da área de quem pergunta.
CREATE OR REPLACE FUNCTION public.team_message_recipients(_job uuid)
RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, avatar_url text, role_id uuid, role_label text,
              arrived_at timestamptz, checked_in_at timestamptz, checked_out_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'mensagens') OR public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT k.id, k.professional_id, p.full_name, p.avatar_url, k.job_role_id, coalesce(k.role_label, r.label), k.arrived_at, k.checked_in_at, k.checked_out_at
  FROM public.bookings k
  JOIN public.profiles p ON p.id = k.professional_id
  LEFT JOIN public.job_roles r ON r.id = k.job_role_id
  WHERE k.job_id = _job AND k.status = 'confirmed' AND k.cancelled_at IS NULL
    AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))
  ORDER BY coalesce(k.role_label, r.label), p.full_name;
END $$;

CREATE OR REPLACE FUNCTION public.send_team_message(_job uuid, _body text, _target text DEFAULT 'todos',
  _roles uuid[] DEFAULT NULL, _bookings uuid[] DEFAULT NULL, _priority text DEFAULT 'normal', _place text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE j public.jobs; txt text := btrim(coalesce(_body, '')); pl text := nullif(btrim(coalesce(_place, '')), '');
  cname text; who text; mid uuid; rid uuid; b record; n integer := 0; picked integer; title text; ntitle text;
  roles uuid[] := CASE WHEN cardinality(_roles) > 0 THEN _roles END;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado'; END IF;
  IF _target NOT IN ('todos', 'nao_entraram', 'no_evento', 'trabalhou', 'pessoas') THEN RAISE EXCEPTION 'Escolha para quem enviar'; END IF;
  IF _target = 'pessoas' THEN
    IF NOT public.company_can(j.company_id, 'mensagens') THEN
      RAISE EXCEPTION 'Sem permissão para escolher pessoas. Peça ao dono da empresa para liberar “Enviar mensagens”.';
    END IF;
    IF coalesce(cardinality(_bookings), 0) = 0 THEN RAISE EXCEPTION 'Escolha quem vai receber'; END IF;
    IF cardinality(_bookings) > 300 THEN RAISE EXCEPTION 'Escolha até 300 pessoas'; END IF;
  ELSIF NOT (public.company_can(j.company_id, 'mensagens') OR public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF _priority NOT IN ('normal', 'urgente') THEN RAISE EXCEPTION 'Escolha a prioridade'; END IF;
  IF char_length(txt) < 2 THEN RAISE EXCEPTION 'Escreva a mensagem'; END IF;
  IF char_length(txt) > 500 THEN RAISE EXCEPTION 'A mensagem pode ter até 500 caracteres'; END IF;
  IF char_length(coalesce(pl, '')) > 60 THEN RAISE EXCEPTION 'O local pode ter até 60 caracteres'; END IF;
  IF j.ends_at < now() - interval '1 day' THEN RAISE EXCEPTION 'Este evento já terminou'; END IF;
  IF _target = 'pessoas' THEN
    IF (SELECT count(*) FROM public.job_messages m WHERE m.job_id = _job AND m.kind = 'pessoa' AND m.created_at > now() - interval '1 hour') >= 100 THEN
      RAISE EXCEPTION 'Limite de 100 recados por hora neste evento';
    END IF;
  ELSIF (SELECT count(*) FROM public.job_team_messages m WHERE m.job_id = _job AND m.target <> 'pessoas' AND m.created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 mensagens por dia para este evento';
  END IF;

  IF _target = 'pessoas' THEN
    SELECT count(*) INTO picked FROM public.bookings k
     WHERE k.id = ANY (_bookings) AND k.job_id = _job AND k.status = 'confirmed' AND k.cancelled_at IS NULL
       AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id));
    IF picked < (SELECT count(DISTINCT x) FROM unnest(_bookings) x) THEN
      RAISE EXCEPTION 'Alguém da lista não está mais contratado ou não é da sua área. Atualize a lista e tente de novo.';
    END IF;
  END IF;

  SELECT name INTO cname FROM public.companies WHERE id = j.company_id;
  who := public.message_sender_name(j.company_id);
  INSERT INTO public.job_team_messages (job_id, sender_id, target, body, role_ids, priority, place)
  VALUES (_job, auth.uid(), _target, txt, roles, _priority, pl) RETURNING id INTO mid;

  title := coalesce(cname, 'Empresa') || ' · ' || CASE
    WHEN _priority = 'urgente' THEN 'RECADO URGENTE' || coalesce(' · Local: ' || pl, '')
    WHEN _target = 'pessoas' THEN 'Recado · ' || j.title
    ELSE 'Mensagem · ' || j.title END;

  FOR b IN SELECT k.id AS booking_id, k.professional_id FROM public.bookings k
            WHERE k.job_id = _job AND k.status = 'confirmed' AND k.cancelled_at IS NULL
              AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))
              AND (roles IS NULL OR k.job_role_id = ANY (roles))
              AND CASE _target
                    WHEN 'pessoas' THEN k.id = ANY (_bookings)
                    WHEN 'nao_entraram' THEN k.checked_in_at IS NULL
                    WHEN 'no_evento' THEN k.checked_in_at IS NOT NULL AND k.checked_out_at IS NULL
                    WHEN 'trabalhou' THEN k.checked_in_at IS NOT NULL
                    ELSE true END LOOP
    INSERT INTO public.job_messages (job_id, company_id, booking_id, professional_id, team_message_id, sender_id, sender_name, kind, priority, place, body)
    VALUES (_job, j.company_id, b.booking_id, b.professional_id, mid, auth.uid(), who,
            CASE WHEN _target = 'pessoas' THEN 'pessoa' ELSE 'equipe' END, _priority, pl, txt) RETURNING id INTO rid;
    ntitle := title;
    PERFORM public.notify(b.professional_id, ntitle, txt, '/profissional/recado/' || rid,
      CASE WHEN _target = 'pessoas' OR _priority = 'urgente' THEN 'recado' ELSE 'evento_alterado' END,
      _priority = 'urgente' OR _target <> 'pessoas',
      jsonb_build_object('evento', j.title, 'data', to_char(j.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'mensagem', txt));
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Ninguém para receber: não há contratados nesse grupo'; END IF;
  UPDATE public.job_team_messages SET recipients = n WHERE id = mid;
  PERFORM public.write_audit('job_team_message', 'job', _job,
    jsonb_build_object('target', _target, 'recipients', n, 'priority', _priority, 'roles', cardinality(roles)));
  RETURN n;
END $$;

-- Enviadas, com leitura e respostas (contadas só na área de quem pergunta).
DROP FUNCTION IF EXISTS public.job_team_messages_list(uuid);
CREATE FUNCTION public.job_team_messages_list(_job uuid)
RETURNS TABLE(id uuid, target text, body text, recipients integer, created_at timestamptz, sender text,
              priority text, place text, roles text, people text, seen integer, read integer, going integer, cant integer, answered integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'mensagens') OR public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT m.id, m.target, m.body, m.recipients, m.created_at, split_part(coalesce(p.full_name, 'Equipe'), ' ', 1),
         m.priority, m.place,
         (SELECT string_agg(r.label, ', ' ORDER BY r.label) FROM public.job_roles r WHERE r.id = ANY (m.role_ids)),
         CASE WHEN m.target = 'pessoas' THEN
           (SELECT string_agg(split_part(coalesce(q.full_name, 'Profissional'), ' ', 1), ', ' ORDER BY q.full_name)
              FROM public.job_messages x JOIN public.profiles q ON q.id = x.professional_id LEFT JOIN public.bookings k ON k.id = x.booking_id
             WHERE x.team_message_id = m.id AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))) END,
         s.seen, s.rd, s.go, s.ct, s.ans
  FROM public.job_team_messages m
  LEFT JOIN public.profiles p ON p.id = m.sender_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS seen,
           count(*) FILTER (WHERE x.read_at IS NOT NULL)::int AS rd,
           count(*) FILTER (WHERE x.response IN ('indo', 'ok'))::int AS go,
           count(*) FILTER (WHERE x.response = 'nao_consigo')::int AS ct,
           count(*) FILTER (WHERE x.response = 'texto')::int AS ans
    FROM public.job_messages x LEFT JOIN public.bookings k ON k.id = x.booking_id
    WHERE x.team_message_id = m.id AND (k.job_role_id IS NULL OR public.scope_role_ok(j.company_id, k.job_role_id))) s
  WHERE m.job_id = _job AND (s.seen > 0 OR m.sender_id = auth.uid() OR public.member_scope(j.company_id) IS NULL)
  ORDER BY m.created_at DESC LIMIT 30;
END $$;

REVOKE ALL ON FUNCTION public.team_message_recipients(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.send_team_message(uuid, text, text, uuid[], uuid[], text, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.job_team_messages_list(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.team_message_recipients(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_team_message(uuid, text, text, uuid[], uuid[], text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_team_messages_list(uuid) TO authenticated;
