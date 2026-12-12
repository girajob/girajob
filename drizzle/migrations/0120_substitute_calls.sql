-- "Chamar substituto": once an event has started (and until it ends) the company invites specific people for a
-- function. Everyone invited gets an urgent notice; the first ones to accept, up to the spots asked, are hired AND
-- confirmed on the spot (they skip the 12 h confirmation). The rest are told the spot is taken.
-- Substitutes are extra hires: the role's positions are not changed and no one else is released.
CREATE TABLE IF NOT EXISTS public.substitute_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  job_role_id uuid REFERENCES public.job_roles(id) ON DELETE SET NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  spots integer NOT NULL CHECK (spots BETWEEN 1 AND 50),
  filled integer NOT NULL DEFAULT 0,
  arrive_by timestamptz NOT NULL,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.substitute_call_invites (
  call_id uuid NOT NULL REFERENCES public.substitute_calls(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_at timestamptz NOT NULL DEFAULT now(),
  answer text CHECK (answer IN ('aceitou', 'recusou', 'tarde')),
  answered_at timestamptz,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  PRIMARY KEY (call_id, professional_id)
);
CREATE INDEX IF NOT EXISTS substitute_calls_job ON public.substitute_calls(job_id);
CREATE INDEX IF NOT EXISTS substitute_call_invites_pro ON public.substitute_call_invites(professional_id);
ALTER TABLE public.substitute_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.substitute_call_invites ENABLE ROW LEVEL SECURITY;
-- no policies: only the functions below read and write them

-- People the company can call: whoever applied to this job and is not hired, its favorites and teams, and people
-- who already worked for it. Never blocked people. Only after the start and before the end.
CREATE OR REPLACE FUNCTION public.substitute_options(_job uuid)
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, city text, source text, completed_jobs integer, rating numeric, busy boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH pool AS (
    SELECT a.professional_id AS pid, 1 AS rank, 'candidatou'::text AS src FROM public.applications a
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
  ORDER BY (best.src = 'candidatou') DESC, p.full_name
  LIMIT 200;
END $$;

CREATE OR REPLACE FUNCTION public.call_substitutes(_job uuid, _role uuid, _pros uuid[], _spots integer DEFAULT 1, _arrive_by timestamptz DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; r public.job_roles; c uuid; pid uuid; sent integer := 0; arrive timestamptz;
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
  IF coalesce(array_length(_pros, 1), 0) = 0 THEN RAISE EXCEPTION 'Escolha quem chamar'; END IF;
  IF array_length(_pros, 1) > 100 THEN RAISE EXCEPTION 'Chame no máximo 100 pessoas por vez'; END IF;
  IF (SELECT count(*) FROM public.substitute_calls WHERE job_id = _job AND created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 chamados por evento em 24 horas';
  END IF;
  arrive := least(greatest(coalesce(_arrive_by, now() + interval '1 hour'), now() + interval '15 minutes'), j.ends_at - interval '30 minutes');
  IF arrive <= now() THEN RAISE EXCEPTION 'Não há mais tempo para chamar alguém neste evento'; END IF;
  INSERT INTO public.substitute_calls(job_id, job_role_id, company_id, spots, arrive_by, note, created_by)
    VALUES (_job, _role, j.company_id, greatest(1, least(coalesce(_spots, 1), 50)), arrive, nullif(left(btrim(_note), 300), ''), auth.uid())
    RETURNING id INTO c;
  FOREACH pid IN ARRAY _pros LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.company_blocked_professionals cb WHERE cb.company_id = j.company_id AND cb.professional_id = pid);
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = _job AND b.professional_id = pid AND b.status <> 'cancelled');
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = pid AND p.status = 'approved');
    INSERT INTO public.substitute_call_invites(call_id, professional_id) VALUES (c, pid) ON CONFLICT DO NOTHING;
    PERFORM public.notify(pid, 'Chamado urgente: ' || coalesce(r.label, j.title),
      j.title || ' · chegar até ' || to_char(arrive AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || ' · ' || coalesce(r.pay_amount, j.pay_amount)::text || ' reais. Quem aceitar primeiro fica com a vaga.',
      '/profissional/substituto/' || c, 'chamado_reserva', true, jsonb_build_object('evento', j.title));
    sent := sent + 1;
  END LOOP;
  IF sent = 0 THEN RAISE EXCEPTION 'Ninguém da lista pode ser chamado'; END IF;
  PERFORM public.write_audit('call_substitutes', 'job', _job, jsonb_build_object('call', c, 'role', _role, 'invited', sent, 'spots', _spots));
  RETURN jsonb_build_object('call_id', c, 'invited', sent);
END $$;

-- What the invited worker sees.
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

CREATE OR REPLACE FUNCTION public.answer_substitute_call(_call uuid, _accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.substitute_calls; j public.jobs; r public.job_roles; inv public.substitute_call_invites;
        app uuid; b_id uuid; me uuid := auth.uid(); pid uuid; name text;
BEGIN
  SELECT * INTO c FROM public.substitute_calls WHERE id = _call FOR UPDATE;  -- one answer at a time: first come, first served
  SELECT * INTO inv FROM public.substitute_call_invites WHERE call_id = _call AND professional_id = me;
  IF NOT FOUND OR inv.call_id IS NULL THEN RAISE EXCEPTION 'Chamado não encontrado'; END IF;
  IF inv.answer IS NOT NULL THEN RETURN jsonb_build_object('answer', inv.answer, 'booking_id', inv.booking_id); END IF;
  SELECT * INTO j FROM public.jobs WHERE id = c.job_id;
  IF NOT _accept THEN
    UPDATE public.substitute_call_invites SET answer = 'recusou', answered_at = now() WHERE call_id = _call AND professional_id = me;
    RETURN jsonb_build_object('answer', 'recusou');
  END IF;
  IF c.closed_at IS NOT NULL OR c.filled >= c.spots OR now() >= j.ends_at THEN
    UPDATE public.substitute_call_invites SET answer = 'tarde', answered_at = now() WHERE call_id = _call AND professional_id = me;
    RETURN jsonb_build_object('answer', 'tarde');
  END IF;
  IF c.job_role_id IS NOT NULL THEN SELECT * INTO r FROM public.job_roles WHERE id = c.job_role_id; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(me::text));
  IF public.application_day_conflict(me, j.id, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Você já tem outro trabalho nesse horário';
  END IF;
  -- the invite record lets the person past the radius check; it never hires by itself
  INSERT INTO public.job_invites(job_id, job_role_id, professional_id, company_id, invited_by)
    VALUES (j.id, c.job_role_id, me, j.company_id, c.created_by) ON CONFLICT (job_id, professional_id) DO NOTHING;
  SELECT id INTO app FROM public.applications WHERE job_id = j.id AND professional_id = me AND status <> 'withdrawn';
  IF app IS NULL THEN
    INSERT INTO public.applications(job_id, professional_id, job_role_id, status, message)
      VALUES (j.id, me, c.job_role_id, 'hired', 'Substituto chamado pela empresa') RETURNING id INTO app;
  ELSE
    UPDATE public.applications SET status = 'hired', job_role_id = c.job_role_id WHERE id = app;
  END IF;
  INSERT INTO public.bookings(application_id, job_id, professional_id, company_id, starts_at, ends_at, job_role_id, role_label, pay_amount, confirmed_at)
    VALUES (app, j.id, me, j.company_id, c.arrive_by, j.ends_at, c.job_role_id, r.label, coalesce(r.pay_amount, j.pay_amount), now())
    RETURNING id INTO b_id;
  INSERT INTO public.service_qr_tokens(booking_id, expires_at) VALUES (b_id, j.ends_at + interval '6 hours');
  UPDATE public.substitute_call_invites SET answer = 'aceitou', answered_at = now(), booking_id = b_id WHERE call_id = _call AND professional_id = me;
  UPDATE public.substitute_calls SET filled = filled + 1, closed_at = CASE WHEN filled + 1 >= spots THEN now() END WHERE id = _call;
  SELECT full_name INTO name FROM public.profiles WHERE id = me;
  -- tell the company (owner + members with 'vagas') and, when full, the people still waiting
  IF j.company_id IS NOT NULL THEN
    FOR pid IN
      SELECT owner_id FROM public.companies WHERE id = j.company_id AND owner_id IS NOT NULL
      UNION SELECT m.user_id FROM public.company_members m WHERE m.company_id = j.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND 'vagas' = ANY(m.perms)
    LOOP
      PERFORM public.notify(pid, 'Substituto confirmado', coalesce(name, 'Profissional') || ' aceitou ' || coalesce(r.label, 'a vaga') || ' em ' || j.title || ' e chega até ' || to_char(c.arrive_by AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || '.',
        '/contratante/vagas/' || j.id, 'nova_candidatura', true, '{}'::jsonb);
    END LOOP;
  END IF;
  IF c.filled + 1 >= c.spots THEN
    FOR pid IN SELECT professional_id FROM public.substitute_call_invites WHERE call_id = _call AND answer IS NULL LOOP
      PERFORM public.notify(pid, 'Chamado preenchido', 'Outra pessoa aceitou primeiro o chamado de ' || j.title || '. Obrigado pela atenção!', '/profissional/substituto/' || _call, 'chamado_reserva', false, '{}'::jsonb);
    END LOOP;
  END IF;
  PERFORM public.write_audit('substitute_accepted', 'booking', b_id, jsonb_build_object('call', _call));
  PERFORM public.notify(me, 'Você foi contratado!', j.title || coalesce(' · ' || r.label, '') || ' · chegue até ' || to_char(c.arrive_by AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI'), '/profissional/agenda', 'contratado', true, '{}'::jsonb);
  RETURN jsonb_build_object('answer', 'aceitou', 'booking_id', b_id);
END $$;

-- Company: calls of a job with who answered.
CREATE OR REPLACE FUNCTION public.job_substitute_calls(_job uuid)
RETURNS TABLE(call_id uuid, role_label text, spots integer, filled integer, arrive_by timestamptz, created_at timestamptz, open boolean,
              invited integer, accepted jsonb, declined integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT c.id, coalesce(r.label, j.title), c.spots, c.filled, c.arrive_by, c.created_at,
      c.closed_at IS NULL AND c.filled < c.spots AND now() < j.ends_at,
      (SELECT count(*)::integer FROM public.substitute_call_invites i WHERE i.call_id = c.id),
      coalesce((SELECT jsonb_agg(jsonb_build_object('name', p.full_name, 'at', i.answered_at) ORDER BY i.answered_at)
                FROM public.substitute_call_invites i JOIN public.profiles p ON p.id = i.professional_id
                WHERE i.call_id = c.id AND i.answer = 'aceitou'), '[]'::jsonb),
      (SELECT count(*)::integer FROM public.substitute_call_invites i WHERE i.call_id = c.id AND i.answer = 'recusou')
    FROM public.substitute_calls c LEFT JOIN public.job_roles r ON r.id = c.job_role_id
    WHERE c.job_id = _job AND (c.job_role_id IS NULL OR public.scope_role_ok(j.company_id, c.job_role_id))
    ORDER BY c.created_at DESC;
END $$;

CREATE OR REPLACE FUNCTION public.close_substitute_call(_call uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.substitute_calls;
BEGIN
  SELECT * INTO c FROM public.substitute_calls WHERE id = _call;
  IF NOT FOUND OR NOT public.company_can(c.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.substitute_calls SET closed_at = coalesce(closed_at, now()) WHERE id = _call;
END $$;

REVOKE ALL ON FUNCTION public.substitute_options(uuid), public.call_substitutes(uuid, uuid, uuid[], integer, timestamptz, text),
  public.my_substitute_call(uuid), public.answer_substitute_call(uuid, boolean), public.job_substitute_calls(uuid),
  public.close_substitute_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.substitute_options(uuid), public.call_substitutes(uuid, uuid, uuid[], integer, timestamptz, text),
  public.my_substitute_call(uuid), public.answer_substitute_call(uuid, boolean), public.job_substitute_calls(uuid),
  public.close_substitute_call(uuid) TO authenticated;

-- A substitute is inserted already hired: no "Nova candidatura" notice to the team.
CREATE OR REPLACE FUNCTION public.applications_notify_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; r public.job_roles; m record;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
  IF NOT FOUND OR NEW.status = 'hired' THEN RETURN NEW; END IF;  -- substitutes (0120) are hired directly: no "Nova candidatura"
  SELECT * INTO r FROM public.job_roles WHERE id = NEW.job_role_id;
  FOR m IN
    SELECT cm.user_id FROM public.company_members cm
    WHERE cm.company_id = j.company_id AND cm.status = 'ativo' AND cm.user_id IS NOT NULL AND 'vagas' = ANY (cm.perms)
      AND (cm.scope_categories IS NULL OR cardinality(cm.scope_categories) = 0 OR r.category_id = ANY (cm.scope_categories))
      AND (cm.scope_jobs IS NULL OR cardinality(cm.scope_jobs) = 0 OR j.id = ANY (cm.scope_jobs))
  LOOP
    PERFORM public.notify(m.user_id, 'Nova candidatura', j.title || coalesce(' · ' || r.label, ''), '/contratante/vagas/' || j.id, 'nova_candidatura');
  END LOOP;
  RETURN NEW;
END $$;
