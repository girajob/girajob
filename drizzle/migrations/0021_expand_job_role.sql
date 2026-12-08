CREATE OR REPLACE FUNCTION public.expand_job_role(_job_role uuid, _extra integer, _ask_referral boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r public.job_roles; j public.jobs; p record;
  s timestamptz; cat uuid; was text; old_positions int;
  called int := 0; notified int := 0; referred int := 0; remaining int := 0;
  day text; pay text; body text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _extra IS NULL OR _extra < 1 OR _extra > 50 THEN RAISE EXCEPTION 'Informe de 1 a 50 vagas a mais'; END IF;
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id FOR UPDATE;
  IF NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.id = j.company_id AND c.blocked) THEN
    RAISE EXCEPTION 'Sistema bloqueado. Entre em contato com o suporte GiraJob.';
  END IF;
  IF j.status NOT IN ('published', 'filled') THEN RAISE EXCEPTION 'Só é possível ampliar uma vaga publicada ou preenchida'; END IF;
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role FOR UPDATE;
  s := public.role_starts_at(j.starts_at, r.entry_time);
  IF least(s, j.starts_at) <= now() THEN RAISE EXCEPTION 'O evento já começou'; END IF;

  was := j.status::text; old_positions := r.positions;
  UPDATE public.job_roles SET positions = positions + _extra WHERE id = r.id;
  UPDATE public.jobs SET positions = (SELECT sum(positions) FROM public.job_roles WHERE job_id = j.id), status = 'published' WHERE id = j.id;

  -- The reserve list of this role comes first; what is left becomes a notice.
  called := public.call_waitlist_internal(j.id, r.id, now());
  remaining := greatest(_extra - CASE WHEN s - now() < interval '2 hours' THEN ceil(called / 3.0)::int ELSE called END, 0);

  day := to_char(s AT TIME ZONE 'America/Sao_Paulo', 'DD/MM');
  pay := 'R$ ' || replace(to_char(r.pay_amount, 'FM999999990.00'), '.', ',');
  cat := coalesce(r.category_id, j.category_id);

  IF remaining > 0 AND cat IS NOT NULL THEN
    body := CASE WHEN remaining = 1 THEN 'Abriu 1 vaga de ' ELSE 'Abriram ' || remaining || ' vagas de ' END
      || r.label || ' no ' || j.title || ', ' || day || '. Diária ' || pay || '.';
    FOR p IN
      SELECT pr.id
      FROM public.profiles pr
      WHERE pr.account_type = 'professional' AND pr.status = 'approved' AND pr.id <> auth.uid()
        AND EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = pr.id AND m.category_id = cat)
        AND CASE
          WHEN j.approx_lat IS NOT NULL AND j.approx_lng IS NOT NULL AND pr.approx_lat IS NOT NULL AND pr.approx_lng IS NOT NULL THEN
            6371 * 2 * asin(sqrt(least(1, power(sin(radians((pr.approx_lat - j.approx_lat)::double precision) / 2), 2)
              + cos(radians(j.approx_lat::double precision)) * cos(radians(pr.approx_lat::double precision))
              * power(sin(radians((pr.approx_lng - j.approx_lng)::double precision) / 2), 2)))) <= 30
          ELSE lower(btrim(coalesce(pr.city, ''))) = lower(btrim(j.city))
            AND (pr.state IS NULL OR upper(btrim(pr.state)) = upper(btrim(j.state)))
        END
        AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.professional_id = pr.id AND a.status IN ('applied','in_review','approved','hired'))
        AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = j.id AND b.professional_id = pr.id AND b.status <> 'cancelled')
        AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.job_role_id = r.id AND w.professional_id = pr.id AND w.status IN ('aguardando','chamado'))
        AND public.application_day_conflict(pr.id, j.id, NULL) IS NULL
      ORDER BY pr.created_at
      LIMIT 500
    LOOP
      PERFORM public.notify(p.id, 'Vagas novas perto de você', body, '/profissional/vagas/' || j.id, 'vagas_novas', false,
        jsonb_build_object('cargo', r.label, 'evento', j.title, 'data', day, 'vagas', remaining));
      notified := notified + 1;
    END LOOP;
  END IF;

  -- People already working at the event only hear about it when the company asks for referrals.
  IF _ask_referral AND remaining > 0 THEN
    FOR p IN SELECT DISTINCT b.professional_id AS id FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled' LOOP
      PERFORM public.notify(p.id, 'Conhece alguém?',
        'Precisamos de mais ' || remaining || ' ' || r.label || ' no ' || j.title || '. Conhece alguém? Mande o link.',
        '/profissional/vagas/' || j.id, 'vagas_novas', false,
        jsonb_build_object('cargo', r.label, 'evento', j.title, 'data', day, 'vagas', remaining, 'indicacao', true));
      referred := referred + 1;
    END LOOP;
  END IF;

  PERFORM public.write_audit('expand_job_role', 'job_role', r.id, jsonb_build_object(
    'job', j.id, 'extra', _extra, 'from', old_positions, 'to', old_positions + _extra, 'job_status_before', was,
    'ask_referral', coalesce(_ask_referral, false), 'called', called, 'notified', notified, 'referrals', referred));

  RETURN jsonb_build_object('called', called, 'notified', notified, 'referrals', referred, 'open', remaining, 'positions', old_positions + _extra);
END $function$;

REVOKE EXECUTE ON FUNCTION public.expand_job_role(uuid, integer, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.expand_job_role(uuid, integer, boolean) TO authenticated;