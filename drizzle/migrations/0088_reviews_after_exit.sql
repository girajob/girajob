-- Reviews open when the person leaves (or at the scheduled end, whichever comes first) and last 7 days from then.
-- Only people who entered the event review or are reviewed (a missed job is tracked by no_show_at instead).
-- On the company side anyone with the 'vagas' permission reviews; one company review per person per job.

CREATE OR REPLACE FUNCTION public.review_opens_at(_b public.bookings)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT CASE WHEN _b.checked_out_at IS NOT NULL THEN least(_b.checked_out_at, _b.ends_at) ELSE _b.ends_at END $function$;

CREATE OR REPLACE FUNCTION public.submit_review(_booking uuid, _rating integer, _comment text DEFAULT NULL, _tags text[] DEFAULT '{}')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings; owner uuid; me uuid := auth.uid(); target uuid; t text[] := coalesce(_tags, '{}'); new_id uuid; opens timestamptz;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT c.owner_id INTO owner FROM public.companies c WHERE c.id = b.company_id;
  IF me = b.professional_id THEN
    IF owner IS NULL THEN RAISE EXCEPTION 'Esta empresa ainda não tem um responsável para receber a avaliação'; END IF;
    target := owner;
    IF NOT t <@ ARRAY['Pagou certo','Bem organizado','Equipe respeitosa','Atrasou o pagamento','Desorganizado'] THEN RAISE EXCEPTION 'Etiqueta inválida'; END IF;
    IF EXISTS (SELECT 1 FROM public.reviews r WHERE r.booking_id = _booking AND r.reviewer_id = me) THEN RAISE EXCEPTION 'Você já avaliou este trabalho'; END IF;
  ELSIF public.company_can(b.company_id, 'vagas') THEN
    target := b.professional_id; t := '{}';
    IF EXISTS (SELECT 1 FROM public.reviews r WHERE r.booking_id = _booking AND r.reviewee_id = b.professional_id) THEN
      RAISE EXCEPTION 'Esta pessoa já foi avaliada neste evento';
    END IF;
  ELSE
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF b.status NOT IN ('confirmed','completed') THEN RAISE EXCEPTION 'Esta contratação foi cancelada'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Só dá para avaliar quem entrou no evento'; END IF;
  opens := public.review_opens_at(b);
  IF opens > now() THEN RAISE EXCEPTION 'A avaliação abre quando a pessoa sai ou no fim do evento'; END IF;
  IF now() > opens + interval '7 days' THEN RAISE EXCEPTION 'O prazo de 7 dias para avaliar terminou'; END IF;
  IF _rating IS NULL OR _rating < 1 OR _rating > 5 THEN RAISE EXCEPTION 'Dê de 1 a 5 estrelas'; END IF;
  INSERT INTO public.reviews (booking_id, reviewer_id, reviewee_id, rating, comment, tags)
  VALUES (_booking, me, target, _rating, nullif(trim(left(coalesce(_comment, ''), 1000)), ''), t) RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.submit_review(uuid, integer, text, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_review(uuid, integer, text, text[]) TO authenticated;

DROP FUNCTION IF EXISTS public.job_review_board(uuid);
CREATE FUNCTION public.job_review_board(_job uuid)
 RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, role_label text, checked_in boolean, my_rating integer, in_team boolean,
   ends_at timestamptz, opens_at timestamptz)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, b.professional_id, coalesce(p.full_name, 'Profissional'), b.role_label, b.checked_in_at IS NOT NULL,
    -- the company's review of this person, whoever in the company gave it
    (SELECT r.rating FROM public.reviews r WHERE r.booking_id = b.id AND r.reviewee_id = b.professional_id ORDER BY r.created_at LIMIT 1),
    EXISTS (SELECT 1 FROM public.company_favorites f WHERE f.company_id = j.company_id AND f.professional_id = b.professional_id),
    b.ends_at, public.review_opens_at(b)
  FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ORDER BY b.role_label NULLS LAST, 3, b.id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.job_review_board(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_review_board(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.process_review_prompts(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b record; e record; u uuid; n int := 0; v_link text;
BEGIN
  -- Each worker who entered, once they left or the event ended.
  FOR b IN SELECT k.id, k.professional_id, j.title FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status IN ('confirmed','completed') AND k.review_notified_at IS NULL AND k.checked_in_at IS NOT NULL
              AND public.review_opens_at(k) <= _now AND public.review_opens_at(k) > _now - interval '7 days'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    UPDATE public.bookings SET review_notified_at = _now WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Como foi trabalhar no ' || b.title || '?', 'Dê suas estrelas. Você tem 7 dias para avaliar.', '/profissional/agenda');
    n := n + 1;
  END LOOP;
  -- The company: when the event ended, or earlier when everyone who was hired has entered and left.
  FOR e IN SELECT j.id, j.title, j.company_id FROM public.jobs j
            WHERE j.starts_at <= _now AND j.ends_at > _now - interval '7 days' AND (_job IS NULL OR j.id = _job)
              AND EXISTS (SELECT 1 FROM public.bookings k WHERE k.job_id = j.id AND k.status IN ('confirmed','completed') AND k.checked_in_at IS NOT NULL)
              AND (j.ends_at <= _now OR NOT EXISTS (SELECT 1 FROM public.bookings k WHERE k.job_id = j.id AND k.status = 'confirmed' AND k.checked_out_at IS NULL)) LOOP
    v_link := '/contratante/vagas/' || e.id || '/avaliar';
    FOR u IN SELECT c.owner_id FROM public.companies c WHERE c.id = e.company_id AND c.owner_id IS NOT NULL
             UNION SELECT m.user_id FROM public.company_members m
                    WHERE m.company_id = e.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND 'vagas' = ANY (m.perms) LOOP
      IF NOT EXISTS (SELECT 1 FROM public.notifications x WHERE x.user_id = u AND x.link = v_link) THEN
        PERFORM public.notify(u, 'Avalie a equipe do ' || e.title, 'Dê estrelas a quem trabalhou. Você tem 7 dias para avaliar.', v_link);
        n := n + 1;
      END IF;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_review_prompts(timestamptz, uuid) FROM public, anon, authenticated;

NOTIFY pgrst, 'reload schema';
