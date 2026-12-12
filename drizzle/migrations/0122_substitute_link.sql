-- Substitute calls, part 2: a share link (WhatsApp) anyone approved can open, "Anunciar perto do evento" (approved
-- workers of the function within 20 km) and the reserve list at the top of the options.
ALTER TABLE public.substitute_calls ADD COLUMN IF NOT EXISTS link_token uuid UNIQUE;
ALTER TABLE public.substitute_calls ADD COLUMN IF NOT EXISTS announced integer NOT NULL DEFAULT 0;

DROP FUNCTION IF EXISTS public.call_substitutes(uuid, uuid, uuid[], integer, timestamptz, text);
CREATE OR REPLACE FUNCTION public.call_substitutes(_job uuid, _role uuid, _pros uuid[], _spots integer DEFAULT 1, _arrive_by timestamptz DEFAULT NULL, _note text DEFAULT NULL, _announce boolean DEFAULT false, _share_link boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; r public.job_roles; c uuid; pid uuid; sent integer := 0; arrive timestamptz; n_announced integer := 0; tok uuid; cats uuid[];
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF now() < j.starts_at - interval '3 hours' THEN RAISE EXCEPTION 'O chamado de substituto abre 3 horas antes do evento. Antes disso, use a reserva ou os convites.'; END IF;
  IF now() >= j.ends_at THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.call_substitutes(uuid, uuid, uuid[], integer, timestamptz, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_substitutes(uuid, uuid, uuid[], integer, timestamptz, text, boolean, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.substitute_options(_job uuid)
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, city text, source text, completed_jobs integer, rating numeric, busy boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH pool AS (
    SELECT w.professional_id AS pid, 0 AS rank, 'reserva'::text AS src FROM public.waitlist w
      WHERE w.job_id = _job AND w.status IN ('aguardando', 'chamado', 'expirou')
    UNION ALL
    SELECT a.professional_id, 1, 'candidatou' FROM public.applications a
      WHERE a.job_id = _job AND a.status IN ('applied', 'in_review', 'approved', 'rejected')
    UNION ALL SELECT f.professional_id, 2, 'favorito' FROM public.company_favorites f WHERE f.company_id = j.company_id
    UNION ALL SELECT m.professional_id, 2, 'equipe' FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = j.company_id
    UNION ALL SELECT b.professional_id, 3, 'ja_trabalhou' FROM public.bookings b
      WHERE b.company_id = j.company_id AND b.checked_in_at IS NOT NULL AND b.job_id <> _job
  ), best AS (SELECT DISTINCT ON (pid) pid, src FROM pool ORDER BY pid, rank)
  SELECT p.id, p.full_name, p.avatar_url, p.city, best.src,
    (SELECT count(*)::integer FROM public.bookings x WHERE x.professional_id = p.id AND x.checked_in_at IS NOT NULL AND x.ends_at < now()),
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = p.id),
    public.application_day_conflict(p.id, _job, NULL) IS NOT NULL
  FROM best JOIN public.profiles p ON p.id = best.pid
  WHERE p.status = 'approved'
    AND NOT EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = j.company_id AND cb.professional_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.bookings hb WHERE hb.job_id = _job AND hb.professional_id = p.id AND hb.status <> 'cancelled')
  ORDER BY CASE best.src WHEN 'reserva' THEN 0 WHEN 'candidatou' THEN 1 ELSE 2 END, p.full_name
  LIMIT 200;
END $$;

-- Public page of the link (no exact address, no names): anyone with the link sees it, signed in or not.
CREATE OR REPLACE FUNCTION public.substitute_link_info(_token uuid)
RETURNS TABLE(title text, company_name text, city text, state text, role_label text, pay_amount numeric,
              arrive_by timestamptz, ends_at timestamptz, open boolean, spots_left integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT j.title, co.name, j.city, j.state, coalesce(r.label, j.title), coalesce(r.pay_amount, j.pay_amount), c.arrive_by, j.ends_at,
         c.closed_at IS NULL AND c.filled < c.spots AND now() < j.ends_at, greatest(c.spots - c.filled, 0)
  FROM public.substitute_calls c JOIN public.jobs j ON j.id = c.job_id JOIN public.companies co ON co.id = c.company_id
  LEFT JOIN public.job_roles r ON r.id = c.job_role_id
  WHERE c.link_token = _token AND _token IS NOT NULL;
$$;
GRANT EXECUTE ON FUNCTION public.substitute_link_info(uuid) TO anon, authenticated;

-- Opening the link as a signed-in worker adds them to the call; then they answer like any invited person.
CREATE OR REPLACE FUNCTION public.join_substitute_link(_token uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.substitute_calls; me uuid := auth.uid(); st text;
BEGIN
  IF me IS NULL OR NOT public.has_role(me, 'professional') THEN RAISE EXCEPTION 'Entre com sua conta de profissional para aceitar'; END IF;
  SELECT * INTO c FROM public.substitute_calls WHERE link_token = _token AND _token IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido ou encerrado'; END IF;
  SELECT status INTO st FROM public.profiles WHERE id = me;
  IF st IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Seu cadastro ainda não foi aprovado pela GiraJob, então não dá para aceitar este chamado'; END IF;
  IF EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = c.company_id AND cb.professional_id = me) THEN
    RAISE EXCEPTION 'Este chamado não está disponível para você';
  END IF;
  INSERT INTO public.substitute_call_invites(call_id, professional_id) VALUES (c.id, me) ON CONFLICT DO NOTHING;
  RETURN c.id;
END $$;
REVOKE ALL ON FUNCTION public.join_substitute_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_substitute_link(uuid) TO authenticated;

-- Company: the link of each call (only for who can make calls).
CREATE OR REPLACE FUNCTION public.substitute_call_link(_call uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.substitute_calls;
BEGIN
  SELECT * INTO c FROM public.substitute_calls WHERE id = _call;
  IF NOT FOUND OR NOT public.company_can(c.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN c.link_token;
END $$;
REVOKE ALL ON FUNCTION public.substitute_call_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.substitute_call_link(uuid) TO authenticated;

-- Hire straight from the reserve after the start: these people agreed to stand by, so the company hires them without
-- waiting for an answer. They get an urgent "Você foi contratado, precisamos de você" and may answer "Não posso ir"
-- (decline_direct_hire): the hire is undone with no penalty and the company is told.
ALTER TABLE public.substitute_call_invites DROP CONSTRAINT IF EXISTS substitute_call_invites_answer_check;
ALTER TABLE public.substitute_call_invites ADD CONSTRAINT substitute_call_invites_answer_check
  CHECK (answer IN ('aceitou', 'recusou', 'tarde', 'contratado_direto', 'nao_pode'));
ALTER TABLE public.substitute_calls ADD COLUMN IF NOT EXISTS direct boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.hire_from_reserve_now(_job uuid, _role uuid, _pros uuid[], _arrive_by timestamptz DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; r public.job_roles; c uuid; pid uuid; arrive timestamptz; app uuid; b_id uuid;
        hired integer := 0; skipped jsonb := '[]'::jsonb; nm text; msg text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF now() < j.starts_at - interval '3 hours' THEN RAISE EXCEPTION 'Antes do evento a reserva é chamada sozinha quando alguém sai.'; END IF;
  IF now() >= j.ends_at THEN RAISE EXCEPTION 'O evento já terminou'; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.hire_from_reserve_now(uuid, uuid, uuid[], timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hire_from_reserve_now(uuid, uuid, uuid[], timestamptz, text) TO authenticated;

-- "Não posso ir": only for a direct hire from the reserve, before entering. No penalty (not a late cancellation).
CREATE OR REPLACE FUNCTION public.decline_direct_hire(_call uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE inv public.substitute_call_invites; b public.bookings; j public.jobs; pid uuid; nm text;
BEGIN
  SELECT * INTO inv FROM public.substitute_call_invites WHERE call_id = _call AND professional_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR inv.answer <> 'contratado_direto' THEN RAISE EXCEPTION 'Nada para recusar aqui'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = inv.booking_id;
  IF b.checked_in_at IS NOT NULL OR b.arrived_at IS NOT NULL THEN RAISE EXCEPTION 'Você já chegou ao evento'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), late_cancellation = false, cancel_reason = 'nao_pode_chamado' WHERE id = b.id;
  UPDATE public.applications SET status = 'withdrawn' WHERE id = b.application_id;
  UPDATE public.substitute_call_invites SET answer = 'nao_pode', answered_at = now() WHERE call_id = _call AND professional_id = auth.uid();
  UPDATE public.substitute_calls SET filled = greatest(filled - 1, 0) WHERE id = _call;
  SELECT full_name INTO nm FROM public.profiles WHERE id = auth.uid();
  FOR pid IN
    SELECT owner_id FROM public.companies WHERE id = j.company_id AND owner_id IS NOT NULL
    UNION SELECT m.user_id FROM public.company_members m WHERE m.company_id = j.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND 'vagas' = ANY(m.perms)
  LOOP
    PERFORM public.notify(pid, 'Não pode ir', coalesce(nm, 'Profissional') || ' não pode ir a ' || j.title || '. Chame outra pessoa em "Chamar substituto".', '/contratante/vagas/' || j.id, 'empresa_desistencia', true, '{}'::jsonb);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.decline_direct_hire(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_direct_hire(uuid) TO authenticated;

-- The worker page also knows whether it was a direct hire.
DROP FUNCTION IF EXISTS public.my_substitute_call(uuid);
CREATE OR REPLACE FUNCTION public.my_substitute_call(_call uuid)
RETURNS TABLE(call_id uuid, job_id uuid, title text, company_name text, venue_name text, city text, state text, role_label text,
              pay_amount numeric, arrive_by timestamptz, ends_at timestamptz, note text, open boolean, my_answer text, booking_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT c.id, j.id, j.title, co.name, j.venue_name, j.city, j.state, coalesce(r.label, j.title), coalesce(r.pay_amount, j.pay_amount),
         c.arrive_by, j.ends_at, c.note, c.closed_at IS NULL AND c.filled < c.spots AND now() < j.ends_at, i.answer, i.booking_id
  FROM public.substitute_call_invites i
  JOIN public.substitute_calls c ON c.id = i.call_id
  JOIN public.jobs j ON j.id = c.job_id
  JOIN public.companies co ON co.id = c.company_id
  LEFT JOIN public.job_roles r ON r.id = c.job_role_id
  WHERE i.call_id = _call AND i.professional_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_substitute_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_substitute_call(uuid) TO authenticated;
