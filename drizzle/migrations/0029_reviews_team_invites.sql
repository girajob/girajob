ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS review_notified_at timestamptz;
CREATE INDEX IF NOT EXISTS reviews_reviewee_id_idx ON public.reviews (reviewee_id);

-- Reviews are written only by submit_review (7-day window, one per side).
DROP POLICY IF EXISTS "participants review" ON public.reviews;
REVOKE INSERT, UPDATE, DELETE ON public.reviews FROM anon, authenticated;

CREATE FUNCTION public.submit_review(_booking uuid, _rating integer, _comment text DEFAULT NULL, _tags text[] DEFAULT '{}')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings; owner uuid; me uuid := auth.uid(); target uuid; t text[] := coalesce(_tags, '{}'); new_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT c.owner_id INTO owner FROM public.companies c WHERE c.id = b.company_id;
  IF me = b.professional_id THEN
    target := owner;
    IF NOT t <@ ARRAY['Pagou certo','Bem organizado','Equipe respeitosa','Atrasou o pagamento','Desorganizado'] THEN RAISE EXCEPTION 'Etiqueta inválida'; END IF;
  ELSIF me = owner THEN
    target := b.professional_id; t := '{}';
  ELSE
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF b.status NOT IN ('confirmed','completed') THEN RAISE EXCEPTION 'Esta contratação foi cancelada'; END IF;
  IF b.ends_at > now() THEN RAISE EXCEPTION 'A avaliação abre depois do fim do evento'; END IF;
  IF now() > b.ends_at + interval '7 days' THEN RAISE EXCEPTION 'O prazo de 7 dias para avaliar terminou'; END IF;
  IF _rating IS NULL OR _rating < 1 OR _rating > 5 THEN RAISE EXCEPTION 'Dê de 1 a 5 estrelas'; END IF;
  IF EXISTS (SELECT 1 FROM public.reviews r WHERE r.booking_id = _booking AND r.reviewer_id = me) THEN RAISE EXCEPTION 'Você já avaliou este trabalho'; END IF;
  INSERT INTO public.reviews (booking_id, reviewer_id, reviewee_id, rating, comment, tags)
  VALUES (_booking, me, target, _rating, nullif(trim(left(coalesce(_comment, ''), 1000)), ''), t) RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.submit_review(uuid, integer, text, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_review(uuid, integer, text, text[]) TO authenticated;

CREATE FUNCTION public.company_knows_professional(_company uuid, _pro uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id WHERE j.company_id = _company AND a.professional_id = _pro)
$$;
REVOKE EXECUTE ON FUNCTION public.company_knows_professional(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_knows_professional(uuid, uuid) TO authenticated;

CREATE TABLE public.company_favorites (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, professional_id)
);
CREATE INDEX company_favorites_professional_idx ON public.company_favorites (professional_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_favorites TO authenticated;
GRANT ALL ON public.company_favorites TO service_role;
ALTER TABLE public.company_favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads favorites" ON public.company_favorites FOR SELECT TO authenticated USING (public.owns_company(company_id));
CREATE POLICY "owner adds favorites" ON public.company_favorites FOR INSERT TO authenticated
  WITH CHECK (public.owns_company(company_id) AND public.company_knows_professional(company_id, professional_id));
CREATE POLICY "owner edits favorites" ON public.company_favorites FOR UPDATE TO authenticated USING (public.owns_company(company_id)) WITH CHECK (public.owns_company(company_id));
CREATE POLICY "owner removes favorites" ON public.company_favorites FOR DELETE TO authenticated USING (public.owns_company(company_id));

CREATE TABLE public.company_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX company_teams_company_idx ON public.company_teams (company_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_teams TO authenticated;
GRANT ALL ON public.company_teams TO service_role;
ALTER TABLE public.company_teams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads teams" ON public.company_teams FOR SELECT TO authenticated USING (public.owns_company(company_id));
CREATE POLICY "owner adds teams" ON public.company_teams FOR INSERT TO authenticated WITH CHECK (public.owns_company(company_id));
CREATE POLICY "owner edits teams" ON public.company_teams FOR UPDATE TO authenticated USING (public.owns_company(company_id)) WITH CHECK (public.owns_company(company_id));
CREATE POLICY "owner removes teams" ON public.company_teams FOR DELETE TO authenticated USING (public.owns_company(company_id));

CREATE TABLE public.company_team_members (
  team_id uuid NOT NULL REFERENCES public.company_teams(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_label text NOT NULL CHECK (length(trim(role_label)) BETWEEN 1 AND 80),
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, professional_id)
);
CREATE INDEX company_team_members_professional_idx ON public.company_team_members (professional_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_team_members TO authenticated;
GRANT ALL ON public.company_team_members TO service_role;
ALTER TABLE public.company_team_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads team members" ON public.company_team_members FOR SELECT TO authenticated
  USING (team_id IN (SELECT t.id FROM public.company_teams t WHERE public.owns_company(t.company_id)));
CREATE POLICY "owner adds team members" ON public.company_team_members FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.company_teams t JOIN public.company_favorites f ON f.company_id = t.company_id
                      WHERE t.id = team_id AND f.professional_id = company_team_members.professional_id AND public.owns_company(t.company_id)));
CREATE POLICY "owner edits team members" ON public.company_team_members FOR UPDATE TO authenticated
  USING (team_id IN (SELECT t.id FROM public.company_teams t WHERE public.owns_company(t.company_id)))
  WITH CHECK (team_id IN (SELECT t.id FROM public.company_teams t WHERE public.owns_company(t.company_id)));
CREATE POLICY "owner removes team members" ON public.company_team_members FOR DELETE TO authenticated
  USING (team_id IN (SELECT t.id FROM public.company_teams t WHERE public.owns_company(t.company_id)));

CREATE TABLE public.job_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  job_role_id uuid NOT NULL REFERENCES public.job_roles(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invited_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, professional_id)
);
CREATE INDEX job_invites_professional_idx ON public.job_invites (professional_id);
CREATE INDEX job_invites_role_idx ON public.job_invites (job_role_id);
CREATE INDEX job_invites_company_idx ON public.job_invites (company_id);
GRANT SELECT ON public.job_invites TO authenticated;
GRANT ALL ON public.job_invites TO service_role;
ALTER TABLE public.job_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invited person and owner read invites" ON public.job_invites FOR SELECT TO authenticated
  USING (professional_id = (SELECT auth.uid()) OR public.owns_company(company_id));

CREATE FUNCTION public.company_has_in_team(_company uuid, _pro uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.company_favorites f WHERE f.company_id = _company AND f.professional_id = _pro)
      OR EXISTS (SELECT 1 FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = _company AND m.professional_id = _pro)
$$;
REVOKE EXECUTE ON FUNCTION public.company_has_in_team(uuid, uuid) FROM public, anon, authenticated;

CREATE FUNCTION public.my_team(_company uuid, _date date DEFAULT NULL)
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, is_favorite boolean, note text, teams jsonb, roles text[], avg_rating numeric, jobs_with_company bigint, free_on_date boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT public.owns_company(_company) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH people AS (
    SELECT f.professional_id AS pid FROM public.company_favorites f WHERE f.company_id = _company
    UNION
    SELECT m.professional_id FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = _company
  )
  SELECT p.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, fav.professional_id IS NOT NULL, fav.note,
    coalesce((SELECT jsonb_agg(jsonb_build_object('team_id', t.id, 'name', t.name, 'role_label', m.role_label) ORDER BY t.name)
                FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id
               WHERE t.company_id = _company AND m.professional_id = p.id), '[]'::jsonb),
    coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories_map cm
                JOIN public.professional_categories c ON c.id = cm.category_id WHERE cm.professional_id = p.id), '{}'::text[]),
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = p.id),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id AND b.status IN ('confirmed','completed') AND b.ends_at <= now()),
    CASE WHEN _date IS NULL THEN NULL ELSE
      NOT EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
                   WHERE a.professional_id = p.id AND a.status IN ('applied','in_review','approved','hired')
                     AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = a.id AND w.status IN ('aguardando','chamado'))
                     AND (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date)
      AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.status = 'confirmed'
                     AND (b.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date) END
  FROM people x JOIN public.profiles p ON p.id = x.pid
  LEFT JOIN public.company_favorites fav ON fav.company_id = _company AND fav.professional_id = p.id
  ORDER BY 2;
END $$;
REVOKE EXECUTE ON FUNCTION public.my_team(uuid, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_team(uuid, date) TO authenticated;

-- One invite per person and event; an invite is only a notice, never a hire.
CREATE FUNCTION public.invite_internal(_role uuid, _pro uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.job_roles; j public.jobs; cname text; new_id uuid;
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _role;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id;
  SELECT c.name INTO cname FROM public.companies c WHERE c.id = j.company_id;
  IF NOT public.company_has_in_team(j.company_id, _pro) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.professional_id = _pro AND a.status <> 'withdrawn') THEN RETURN false; END IF;
  INSERT INTO public.job_invites (job_id, job_role_id, professional_id, company_id, invited_by)
  VALUES (j.id, r.id, _pro, j.company_id, auth.uid()) ON CONFLICT (job_id, professional_id) DO NOTHING RETURNING id INTO new_id;
  IF new_id IS NULL THEN RETURN false; END IF;
  PERFORM public.notify(_pro, 'Convite para uma vaga', cname || ' convidou você para ' || r.label || ' no ' || j.title,
    '/profissional/vagas/' || j.id, 'convite', false,
    jsonb_build_object('cargo', r.label, 'evento', j.title, 'empresa', cname,
      'data', to_char(public.role_starts_at(j.starts_at, r.entry_time) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.invite_internal(uuid, uuid) FROM public, anon, authenticated;

CREATE FUNCTION public.invite_professionals(_job_role uuid, _professionals uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.job_roles; j public.jobs; pro uuid; invited int := 0; total int := 0;
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id;
  IF auth.uid() IS NULL OR NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF (SELECT c.blocked FROM public.companies c WHERE c.id = j.company_id) THEN RAISE EXCEPTION 'Sistema bloqueado. Entre em contato com o suporte GiraJob.'; END IF;
  IF j.status <> 'published' OR j.starts_at <= now() THEN RAISE EXCEPTION 'Esta vaga não está aberta para convites'; END IF;
  IF coalesce(cardinality(_professionals), 0) = 0 OR cardinality(_professionals) > 100 THEN RAISE EXCEPTION 'Escolha de 1 a 100 pessoas'; END IF;
  FOR pro IN SELECT DISTINCT u FROM unnest(_professionals) u LOOP
    total := total + 1;
    IF public.invite_internal(r.id, pro) THEN invited := invited + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('invited', invited, 'skipped', total - invited);
END $$;
REVOKE EXECUTE ON FUNCTION public.invite_professionals(uuid, uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.invite_professionals(uuid, uuid[]) TO authenticated;

CREATE FUNCTION public.invite_team(_job uuid, _team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j public.jobs; t public.company_teams; m record; role_id uuid; invited int := 0; skipped int := 0; missing jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  SELECT * INTO t FROM public.company_teams WHERE id = _team;
  IF auth.uid() IS NULL OR j.id IS NULL OR t.id IS NULL OR t.company_id <> j.company_id OR NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF (SELECT c.blocked FROM public.companies c WHERE c.id = j.company_id) THEN RAISE EXCEPTION 'Sistema bloqueado. Entre em contato com o suporte GiraJob.'; END IF;
  IF j.status <> 'published' OR j.starts_at <= now() THEN RAISE EXCEPTION 'Esta vaga não está aberta para convites'; END IF;
  FOR m IN SELECT x.professional_id, x.role_label, coalesce(p.full_name, 'Profissional') AS full_name
             FROM public.company_team_members x JOIN public.profiles p ON p.id = x.professional_id
            WHERE x.team_id = _team ORDER BY x.position, 3 LOOP
    SELECT r.id INTO role_id FROM public.job_roles r WHERE r.job_id = _job AND lower(trim(r.label)) = lower(trim(m.role_label)) ORDER BY r.created_at LIMIT 1;
    IF role_id IS NULL THEN
      missing := missing || jsonb_build_object('professional_id', m.professional_id, 'full_name', m.full_name, 'role_label', m.role_label);
    ELSIF public.invite_internal(role_id, m.professional_id) THEN invited := invited + 1;
    ELSE skipped := skipped + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('invited', invited, 'skipped', skipped, 'without_role', missing);
END $$;
REVOKE EXECUTE ON FUNCTION public.invite_team(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.invite_team(uuid, uuid) TO authenticated;

CREATE FUNCTION public.my_invites()
RETURNS TABLE(invite_id uuid, job_id uuid, job_role_id uuid, company_name text, job_title text, role_label text, starts_at timestamptz, ends_at timestamptz, pay_amount numeric, city text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT i.id, j.id, r.id, c.name, j.title, r.label, public.role_starts_at(j.starts_at, r.entry_time), j.ends_at, r.pay_amount, j.city
  FROM public.job_invites i JOIN public.jobs j ON j.id = i.job_id JOIN public.job_roles r ON r.id = i.job_role_id JOIN public.companies c ON c.id = j.company_id
  WHERE i.professional_id = auth.uid() AND j.status = 'published' AND j.starts_at > now()
    AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.professional_id = i.professional_id AND a.status <> 'withdrawn')
  ORDER BY j.starts_at
$$;
REVOKE EXECUTE ON FUNCTION public.my_invites() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_invites() TO authenticated;

CREATE FUNCTION public.job_review_board(_job uuid)
RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, role_label text, checked_in boolean, my_rating integer, in_team boolean, ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, b.professional_id, coalesce(p.full_name, 'Profissional'), b.role_label, b.checked_in_at IS NOT NULL,
    (SELECT r.rating FROM public.reviews r WHERE r.booking_id = b.id AND r.reviewer_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.company_favorites f WHERE f.company_id = j.company_id AND f.professional_id = b.professional_id),
    b.ends_at
  FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ORDER BY b.role_label NULLS LAST, 3, b.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_review_board(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_review_board(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.job_applicants_with_role(_job uuid)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT to_jsonb(x)||jsonb_build_object('job_role_id',a.job_role_id,'role_label',r.label,'role_pay_amount',coalesce(r.pay_amount,j.pay_amount),'role_starts_at',public.role_starts_at(j.starts_at,r.entry_time),'has_conflict',EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='confirmed' AND b.job_id<>j.id AND tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(public.role_starts_at(j.starts_at,r.entry_time),j.ends_at,'[)')),
   'invited',EXISTS(SELECT 1 FROM public.job_invites i WHERE i.job_id=j.id AND i.professional_id=a.professional_id),
   'in_team',public.company_has_in_team(j.company_id,a.professional_id))
 FROM public.job_applicants(_job) x JOIN public.applications a ON a.id=x.application_id JOIN public.jobs j ON j.id=a.job_id LEFT JOIN public.job_roles r ON r.id=a.job_role_id
 ORDER BY EXISTS(SELECT 1 FROM public.job_invites i WHERE i.job_id=j.id AND i.professional_id=a.professional_id) DESC, a.created_at $function$;

-- After the event: one notice per worker and one per event for the company, inside the existing 5-minute routine.
CREATE FUNCTION public.process_review_prompts(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b record; e record; n int := 0;
BEGIN
  FOR b IN SELECT k.id, k.professional_id, j.title FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status IN ('confirmed','completed') AND k.review_notified_at IS NULL
              AND k.ends_at <= _now AND k.ends_at > _now - interval '7 days' AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    UPDATE public.bookings SET review_notified_at = _now WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Como foi trabalhar no ' || b.title || '?', 'Dê suas estrelas. Você tem 7 dias para avaliar.', '/profissional/agenda');
    n := n + 1;
  END LOOP;
  FOR e IN SELECT j.id, j.title, c.owner_id FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
            WHERE j.ends_at <= _now AND j.ends_at > _now - interval '7 days' AND (_job IS NULL OR j.id = _job)
              AND EXISTS (SELECT 1 FROM public.bookings k WHERE k.job_id = j.id AND k.status IN ('confirmed','completed'))
              AND NOT EXISTS (SELECT 1 FROM public.notifications x WHERE x.user_id = c.owner_id AND x.link = '/contratante/vagas/' || j.id || '/avaliar') LOOP
    PERFORM public.notify(e.owner_id, 'Avalie a equipe do ' || e.title, 'Dê estrelas a quem trabalhou. Você tem 7 dias para avaliar.', '/contratante/vagas/' || e.id || '/avaliar');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_review_prompts(timestamptz, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.process_presence_and_waitlist(_now timestamp with time zone DEFAULT now(), _job uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b record; w record; hours numeric; deadline timestamptz; opened int := 0; released int := 0; expired int := 0; called int := 0;
BEGIN
  hours := public.setting_number('confirmacao_horas_antes', 12);
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.role_label, j.title
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    deadline := b.starts_at - make_interval(secs => (hours * 3600)::double precision);
    IF deadline <= _now THEN
      -- Hired after the deadline window had already started: the hire itself is the confirmation.
      UPDATE public.bookings SET confirmed_at = _now WHERE id = b.id;
    ELSE
      UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Confirme sua presença',
        b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
        '/profissional/confirmar/' || b.id, 'confirmar_presenca', false,
        jsonb_build_object('cargo', coalesce(b.role_label, b.title), 'evento', b.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
      opened := opened + 1;
    END IF;
  END LOOP;

  FOR b IN SELECT k.id FROM public.bookings k
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now
              AND (_job IS NULL OR k.job_id = _job) LOOP
    PERFORM public.release_booking_internal(b.id, 'sem_resposta', _now);
    released := released + 1;
  END LOOP;

  FOR w IN SELECT x.id, x.job_id, x.job_role_id, x.professional_id, x.application_id FROM public.waitlist x
            WHERE x.status = 'chamado' AND x.expires_at <= _now AND (_job IS NULL OR x.job_id = _job)
            ORDER BY x.position FOR UPDATE LOOP
    UPDATE public.waitlist SET status = 'expirou' WHERE id = w.id;
    -- Off the queue, the application counts for the day again: it cannot coexist with another job that day.
    IF public.application_day_conflict(w.professional_id, w.job_id, w.application_id) IS NOT NULL THEN
      UPDATE public.applications SET status = 'withdrawn' WHERE id = w.application_id AND status IN ('applied','in_review','approved');
    END IF;
    expired := expired + 1;
  END LOOP;
  FOR w IN SELECT DISTINCT x.job_id, x.job_role_id FROM public.waitlist x
            WHERE x.status = 'expirou' AND x.updated_at >= now() - interval '1 minute' AND (_job IS NULL OR x.job_id = _job) LOOP
    called := called + public.call_waitlist_internal(w.job_id, w.job_role_id, _now);
  END LOOP;
  PERFORM public.process_late_checkins(_now, _job);
  PERFORM public.process_review_prompts(_now, _job);
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;