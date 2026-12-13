-- Substitute calls are refused once the job is closed ("Encerrada") or back to draft.
-- Team message to "Quem trabalhou" (everyone who entered, also those who already left): useful after the event.
ALTER TABLE public.job_team_messages DROP CONSTRAINT IF EXISTS job_team_messages_target_check;
ALTER TABLE public.job_team_messages ADD CONSTRAINT job_team_messages_target_check CHECK (target IN ('todos', 'nao_entraram', 'no_evento', 'trabalhou'));
CREATE OR REPLACE FUNCTION public.send_job_team_message(_job uuid, _body text, _target text DEFAULT 'todos'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; cname text; txt text := btrim(coalesce(_body, '')); b record; n integer := 0; mid uuid;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _target NOT IN ('todos', 'nao_entraram', 'no_evento', 'trabalhou') THEN RAISE EXCEPTION 'Escolha para quem enviar'; END IF;
  IF char_length(txt) < 3 THEN RAISE EXCEPTION 'Escreva a mensagem'; END IF;
  IF char_length(txt) > 500 THEN RAISE EXCEPTION 'A mensagem pode ter até 500 caracteres'; END IF;
  IF j.ends_at < now() - interval '1 day' THEN RAISE EXCEPTION 'Este evento já terminou'; END IF;
  IF (SELECT count(*) FROM public.job_team_messages m WHERE m.job_id = _job AND m.created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 mensagens por dia para este evento';
  END IF;
  SELECT name INTO cname FROM public.companies WHERE id = j.company_id;
  INSERT INTO public.job_team_messages (job_id, sender_id, target, body) VALUES (_job, auth.uid(), _target, txt) RETURNING id INTO mid;
  FOR b IN SELECT k.professional_id FROM public.bookings k
            WHERE k.job_id = _job AND k.status = 'confirmed'
              AND (_target = 'todos' OR (_target = 'nao_entraram' AND k.checked_in_at IS NULL)
                   OR (_target = 'no_evento' AND k.checked_in_at IS NOT NULL AND k.checked_out_at IS NULL)
                   OR (_target = 'trabalhou' AND k.checked_in_at IS NOT NULL)) LOOP
    PERFORM public.notify(b.professional_id, 'Mensagem de ' || coalesce(cname, 'a empresa') || ' · ' || j.title, txt,
      '/profissional/agenda', 'evento_alterado', true,
      jsonb_build_object('evento', j.title, 'data', to_char(j.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'mensagem', txt));
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Ninguém para receber: não há contratados nesse grupo'; END IF;
  UPDATE public.job_team_messages SET recipients = n WHERE id = mid;
  PERFORM public.write_audit('job_team_message', 'job', _job, jsonb_build_object('target', _target, 'recipients', n));
  RETURN n;
END $function$;

CREATE OR REPLACE FUNCTION public.call_substitutes(_job uuid, _role uuid, _pros uuid[], _spots integer DEFAULT 1, _arrive_by timestamp with time zone DEFAULT NULL::timestamp with time zone, _note text DEFAULT NULL::text, _announce boolean DEFAULT false, _share_link boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; r public.job_roles; c uuid; pid uuid; sent integer := 0; arrive timestamptz; n_announced integer := 0; tok uuid; cats uuid[];
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF now() < j.starts_at - interval '3 hours' THEN RAISE EXCEPTION 'O chamado de substituto abre 3 horas antes do evento. Antes disso, use a reserva ou os convites.'; END IF;
  IF now() >= j.ends_at THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
  IF j.status IN ('closed', 'draft') THEN RAISE EXCEPTION 'A vaga está encerrada: reabra a vaga para chamar alguém'; END IF;
  IF _role IS NOT NULL THEN
    SELECT * INTO r FROM public.job_roles WHERE id = _role AND job_id = _job;
    IF NOT FOUND THEN RAISE EXCEPTION 'Função não encontrada neste evento'; END IF;
    IF NOT public.scope_role_ok(j.company_id, _role) THEN RAISE EXCEPTION 'fora_da_area_gerente'; END IF;
  ELSIF EXISTS (SELECT 1 FROM public.job_roles WHERE job_id = _job) THEN
    RAISE EXCEPTION 'Escolha a função do substituto';
  END IF;
  IF coalesce(array_length(_pros, 1), 0) = 0 AND NOT coalesce(_announce, false) AND NOT coalesce(_share_link, false) THEN RAISE EXCEPTION 'Escolha quem chamar, anuncie perto do evento ou gere o link'; END IF;
  IF coalesce(array_length(_pros, 1), 0) > 100 THEN RAISE EXCEPTION 'Chame no máximo 100 pessoas por vez'; END IF;
  IF (SELECT count(*) FROM public.substitute_calls WHERE job_id = _job AND created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 chamados por evento em 24 horas';
  END IF;
  arrive := least(greatest(coalesce(_arrive_by, now() + interval '1 hour'), now() + interval '15 minutes'), j.ends_at - interval '30 minutes');
  IF arrive <= now() THEN RAISE EXCEPTION 'Não há mais tempo para chamar alguém neste evento'; END IF;
  INSERT INTO public.substitute_calls(job_id, job_role_id, company_id, spots, arrive_by, note, created_by)
    VALUES (_job, _role, j.company_id, greatest(1, least(coalesce(_spots, 1), 50)), arrive, nullif(left(btrim(_note), 300), ''), auth.uid())
    RETURNING id INTO c;
  IF coalesce(_share_link, false) THEN
    tok := gen_random_uuid();
    UPDATE public.substitute_calls SET link_token = tok WHERE id = c;
  END IF;
  FOREACH pid IN ARRAY coalesce(_pros, '{}'::uuid[]) LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = j.company_id AND cb.professional_id = pid);
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = _job AND b.professional_id = pid AND b.status <> 'cancelled');
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = pid AND p.status = 'approved');
    INSERT INTO public.substitute_call_invites(call_id, professional_id) VALUES (c, pid) ON CONFLICT DO NOTHING;
    PERFORM public.notify(pid, 'Chamado urgente: ' || coalesce(r.label, j.title),
      j.title || ' · chegar até ' || to_char(arrive AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || ' · ' || coalesce(r.pay_amount, j.pay_amount)::text || ' reais. Quem aceitar primeiro fica com a vaga.',
      '/profissional/substituto/' || c, 'chamado_reserva', true, jsonb_build_object('evento', j.title));
    sent := sent + 1;
  END LOOP;
  -- "Anunciar perto do evento": approved workers of the function within 20 km of the event (max 300), same urgent notice
  IF coalesce(_announce, false) AND j.approx_lat IS NOT NULL AND j.approx_lng IS NOT NULL THEN
    cats := CASE WHEN r.category_id IS NOT NULL THEN ARRAY[r.category_id] WHEN j.category_id IS NOT NULL THEN ARRAY[j.category_id] END;
    FOR pid IN
      SELECT pr.id FROM public.profiles pr
      WHERE pr.status = 'approved' AND pr.approx_lat IS NOT NULL AND pr.approx_lng IS NOT NULL
        AND public.has_role(pr.id, 'professional')
        AND public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng) <= 20000
        AND (cats IS NULL OR EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = pr.id AND m.category_id = ANY(cats)))
        AND NOT EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = j.company_id AND cb.professional_id = pr.id)
        AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = _job AND b.professional_id = pr.id AND b.status <> 'cancelled')
        AND NOT EXISTS (SELECT 1 FROM public.substitute_call_invites x WHERE x.call_id = c AND x.professional_id = pr.id)
      ORDER BY public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng)
      LIMIT 300
    LOOP
      INSERT INTO public.substitute_call_invites(call_id, professional_id) VALUES (c, pid) ON CONFLICT DO NOTHING;
    PERFORM public.notify(pid, 'Chamado urgente: ' || coalesce(r.label, j.title),
      j.title || ' · chegar até ' || to_char(arrive AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || ' · ' || coalesce(r.pay_amount, j.pay_amount)::text || ' reais. Quem aceitar primeiro fica com a vaga.',
      '/profissional/substituto/' || c, 'chamado_reserva', true, jsonb_build_object('evento', j.title));
      n_announced := n_announced + 1;
    END LOOP;
    UPDATE public.substitute_calls SET announced = n_announced WHERE id = c;
  END IF;
  IF sent = 0 AND n_announced = 0 AND tok IS NULL THEN RAISE EXCEPTION 'Ninguém pode ser chamado: escolha outras pessoas ou gere o link'; END IF;
  PERFORM public.write_audit('call_substitutes', 'job', _job, jsonb_build_object('call', c, 'role', _role, 'invited', sent, 'announced', n_announced, 'link', tok IS NOT NULL, 'spots', _spots));
  RETURN jsonb_build_object('call_id', c, 'invited', sent, 'announced', n_announced, 'link_token', tok);
END $function$;

CREATE OR REPLACE FUNCTION public.hire_from_reserve_now(_job uuid, _role uuid, _pros uuid[], _arrive_by timestamp with time zone DEFAULT NULL::timestamp with time zone, _note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; r public.job_roles; c uuid; pid uuid; arrive timestamptz; app uuid; b_id uuid;
        hired integer := 0; skipped jsonb := '[]'::jsonb; nm text; msg text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF now() < j.starts_at - interval '3 hours' THEN RAISE EXCEPTION 'Antes do evento a reserva é chamada sozinha quando alguém sai.'; END IF;
  IF now() >= j.ends_at THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
  IF j.status IN ('closed', 'draft') THEN RAISE EXCEPTION 'A vaga está encerrada: reabra a vaga para chamar alguém'; END IF;
  IF _role IS NOT NULL THEN
    SELECT * INTO r FROM public.job_roles WHERE id = _role AND job_id = _job;
    IF NOT FOUND THEN RAISE EXCEPTION 'Função não encontrada neste evento'; END IF;
    IF NOT public.scope_role_ok(j.company_id, _role) THEN RAISE EXCEPTION 'fora_da_area_gerente'; END IF;
  ELSIF EXISTS (SELECT 1 FROM public.job_roles WHERE job_id = _job) THEN
    RAISE EXCEPTION 'Escolha a função';
  END IF;
  IF coalesce(array_length(_pros, 1), 0) = 0 THEN RAISE EXCEPTION 'Escolha quem da reserva contratar'; END IF;
  arrive := least(greatest(coalesce(_arrive_by, now() + interval '1 hour'), now() + interval '15 minutes'), j.ends_at - interval '30 minutes');
  IF arrive <= now() THEN RAISE EXCEPTION 'Não há mais tempo para chamar alguém neste evento'; END IF;
  INSERT INTO public.substitute_calls(job_id, job_role_id, company_id, spots, filled, arrive_by, note, created_by, closed_at, direct)
    VALUES (_job, _role, j.company_id, array_length(_pros, 1), 0, arrive, nullif(left(btrim(_note), 300), ''), auth.uid(), now(), true)
    RETURNING id INTO c;
  FOREACH pid IN ARRAY _pros LOOP
    SELECT full_name INTO nm FROM public.profiles WHERE id = pid;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.job_id = _job AND w.professional_id = pid AND w.status IN ('aguardando', 'chamado', 'expirou')) THEN
        RAISE EXCEPTION 'Não está na reserva deste evento';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = _job AND b.professional_id = pid AND b.status <> 'cancelled') THEN
        RAISE EXCEPTION 'Já está contratado';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext(pid::text));
      IF public.application_day_conflict(pid, j.id, NULL) IS NOT NULL THEN RAISE EXCEPTION 'Tem outro trabalho nesse horário'; END IF;
      SELECT id INTO app FROM public.applications WHERE job_id = j.id AND professional_id = pid AND status <> 'withdrawn';
      IF app IS NULL THEN RAISE EXCEPTION 'Candidatura não encontrada'; END IF;
      UPDATE public.applications SET status = 'hired', job_role_id = coalesce(_role, job_role_id) WHERE id = app;
      INSERT INTO public.bookings(application_id, job_id, professional_id, company_id, starts_at, ends_at, job_role_id, role_label, pay_amount, confirmed_at)
        VALUES (app, j.id, pid, j.company_id, arrive, j.ends_at, _role, r.label, coalesce(r.pay_amount, j.pay_amount), now())
        RETURNING id INTO b_id;
      INSERT INTO public.service_qr_tokens(booking_id, expires_at) VALUES (b_id, j.ends_at + interval '6 hours');
      UPDATE public.waitlist SET status = 'aceitou', updated_at = now() WHERE job_id = _job AND professional_id = pid;
      INSERT INTO public.substitute_call_invites(call_id, professional_id, answer, answered_at, booking_id) VALUES (c, pid, 'contratado_direto', now(), b_id);
      PERFORM public.notify(pid, 'Você foi contratado: precisamos de você agora!',
        j.title || coalesce(' · ' || r.label, '') || '. Chegue até ' || to_char(arrive AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || '. Se não puder ir, avise no app agora.',
        '/profissional/substituto/' || c, 'contratado', true, jsonb_build_object('evento', j.title));
      hired := hired + 1;
    EXCEPTION WHEN others THEN
      GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
      skipped := skipped || jsonb_build_object('name', coalesce(nm, 'Profissional'), 'reason', msg);
    END;
  END LOOP;
  UPDATE public.substitute_calls SET filled = hired, spots = greatest(hired, 1) WHERE id = c;
  PERFORM public.write_audit('hire_from_reserve_now', 'job', _job, jsonb_build_object('call', c, 'hired', hired));
  RETURN jsonb_build_object('call_id', c, 'hired', hired, 'skipped', skipped);
END $function$;
