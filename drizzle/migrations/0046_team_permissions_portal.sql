-- Team permissions, phase 2: members with 'vagas', 'financeiro' or 'ocorrencias' now act in the company portal.
-- Every function and rule below kept its body and only swaps owns_company() for company_can(<company>, <permission>):
--   vagas: events, roles, applicants, hiring, reserve list, invites, favorites/teams, series, price catalog
--   financeiro: payments, Pix lists, bonuses, sales import/analysis, revenues, subscriptions
--   ocorrencias: open/reply/list incidents
-- Owner-only stays owner-only: company data, team access, full CPF.

-- Owner or any active member: reads the company's own jobs, drafts included.
CREATE FUNCTION public.company_member_any(_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.owns_company(_company) OR EXISTS (
    SELECT 1 FROM public.company_members m WHERE m.company_id = _company AND m.user_id = auth.uid() AND m.status = 'ativo')
$$;
REVOKE EXECUTE ON FUNCTION public.company_member_any(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_member_any(uuid) TO authenticated;

ALTER POLICY "visible jobs" ON public.jobs
  USING ((status <> 'draft'::job_status) OR public.company_member_any(company_id) OR has_role(auth.uid(), 'admin'::app_role));
ALTER POLICY "owner insert jobs" ON public.jobs
  WITH CHECK (public.company_can(company_id, 'vagas') AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = jobs.company_id AND c.blocked));
ALTER POLICY "owner update jobs" ON public.jobs
  USING (public.company_can(company_id, 'vagas') AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = jobs.company_id AND c.blocked))
  WITH CHECK (public.company_can(company_id, 'vagas') AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = jobs.company_id AND c.blocked));
ALTER POLICY "owner delete draft jobs" ON public.jobs
  USING (public.company_can(company_id, 'vagas') AND status = 'draft'::job_status);

ALTER POLICY "professional company and admin read waitlist" ON public.waitlist
  USING (professional_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = waitlist.job_id AND public.company_can(j.company_id, 'vagas'))
    OR (SELECT has_role((SELECT auth.uid()), 'admin'::app_role)));
ALTER POLICY "professional company and admin read checkins" ON public.checkins
  USING (booking_id IN (SELECT b.id FROM public.bookings b WHERE b.professional_id = (SELECT auth.uid())
      OR public.company_can(b.company_id, 'portaria') OR public.company_can(b.company_id, 'vagas') OR public.company_can(b.company_id, 'financeiro'))
    OR (SELECT has_role((SELECT auth.uid()), 'admin'::app_role)));

-- Functions
-- add_to_waitlist: vagas
CREATE OR REPLACE FUNCTION public.add_to_waitlist(_application uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE a public.applications; j public.jobs; pos int; new_id uuid; label text;
BEGIN
  SELECT * INTO a FROM public.applications WHERE id = _application;
  IF NOT FOUND THEN RAISE EXCEPTION 'Candidatura não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = a.job_id FOR UPDATE;
  IF NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF a.status NOT IN ('applied','in_review','approved') THEN RAISE EXCEPTION 'Esta candidatura não pode ir para a reserva'; END IF;
  IF j.starts_at <= now() THEN RAISE EXCEPTION 'Este evento já começou'; END IF;
  IF EXISTS (SELECT 1 FROM public.waitlist WHERE application_id = a.id AND status IN ('aguardando','chamado')) THEN
    RAISE EXCEPTION 'Esta pessoa já está na reserva';
  END IF;
  SELECT coalesce(max(position), 0) + 1 INTO pos FROM public.waitlist
   WHERE job_id = j.id AND job_role_id IS NOT DISTINCT FROM a.job_role_id AND status IN ('aguardando','chamado');
  INSERT INTO public.waitlist (job_id, job_role_id, application_id, professional_id, position)
  VALUES (j.id, a.job_role_id, a.id, a.professional_id, pos) RETURNING id INTO new_id;
  SELECT r.label INTO label FROM public.job_roles r WHERE r.id = a.job_role_id;
  PERFORM public.write_audit('waitlist_added', 'application', a.id, jsonb_build_object('position', pos));
  PERFORM public.notify(a.professional_id, 'Você está na lista de reserva',
    j.title || coalesce(' · ' || label, '') || '. Posição ' || pos || ' na fila. Avisaremos se abrir uma vaga.', '/profissional/candidaturas');
  RETURN new_id;
END $function$;

-- call_from_waitlist: vagas
CREATE OR REPLACE FUNCTION public.call_from_waitlist(_job_role uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.job_roles; j public.jobs;
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id;
  IF NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.call_waitlist_internal(j.id, r.id, now());
END $function$;

-- confirm_hire: vagas
CREATE OR REPLACE FUNCTION public.confirm_hire(_app uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE a public.applications; j public.jobs; r public.job_roles; hired int; b_id uuid; s timestamptz; amount numeric;
BEGIN
 SELECT * INTO a FROM public.applications WHERE id=_app;
 IF NOT FOUND THEN RAISE EXCEPTION 'Candidatura não encontrada'; END IF;
 SELECT * INTO j FROM public.jobs WHERE id=a.job_id FOR UPDATE;
 IF NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 SELECT * INTO a FROM public.applications WHERE id=_app FOR UPDATE;
 IF a.status<>'approved' THEN RAISE EXCEPTION 'Aprove a candidatura antes de contratar'; END IF;
 IF j.status NOT IN ('published','paused') THEN RAISE EXCEPTION 'Vaga não está ativa'; END IF;
 s:=j.starts_at; amount:=j.pay_amount;
 IF a.job_role_id IS NOT NULL THEN
  SELECT * INTO r FROM public.job_roles WHERE id=a.job_role_id AND job_id=j.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não encontrado'; END IF;
  IF (SELECT count(*) FROM public.bookings WHERE job_role_id=r.id AND status<>'cancelled')>=r.positions THEN RAISE EXCEPTION 'As vagas deste cargo já foram preenchidas'; END IF;
  s:=public.role_starts_at(j.starts_at,r.entry_time); amount:=r.pay_amount;
 END IF;
 IF s>=j.ends_at THEN RAISE EXCEPTION 'Horário do cargo inválido'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(a.professional_id::text));
 SELECT count(*) INTO hired FROM public.bookings WHERE job_id=j.id AND status<>'cancelled';
 IF hired>=j.positions THEN RAISE EXCEPTION 'Todas as vagas já foram preenchidas'; END IF;
 IF EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='confirmed' AND tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(s,j.ends_at,'[)')) THEN RAISE EXCEPTION 'O profissional já tem uma contratação confirmada nesse horário'; END IF;
 INSERT INTO public.bookings(application_id,job_id,professional_id,company_id,starts_at,ends_at,job_role_id,role_label,pay_amount) VALUES(a.id,j.id,a.professional_id,j.company_id,s,j.ends_at,a.job_role_id,r.label,amount) RETURNING id INTO b_id;
 UPDATE public.applications SET status='hired' WHERE id=a.id;
 INSERT INTO public.service_qr_tokens(booking_id,expires_at) VALUES(b_id,j.ends_at+interval '6 hours');
 INSERT INTO public.job_analytics_events(job_id,actor_id,event_type) VALUES(j.id,a.professional_id,'hire_confirmed') ON CONFLICT DO NOTHING;
 IF hired+1>=j.positions THEN UPDATE public.jobs SET status='filled' WHERE id=j.id; END IF;
 PERFORM public.write_audit('confirm_hire','booking',b_id,jsonb_build_object('application',a.id,'role',a.job_role_id));
 PERFORM public.notify(a.professional_id,'Contratação confirmada!',j.title||coalesce(' · '||r.label,''),'/profissional/agenda','contratado',false,jsonb_build_object('cargo',coalesce(r.label,j.title),'evento',j.title,'data',to_char(s at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')));
 RETURN b_id;
END $function$;

-- create_job_series: vagas
CREATE OR REPLACE FUNCTION public.create_job_series(_job uuid, _weekdays integer[], _until date DEFAULT NULL::date, _weeks integer DEFAULT NULL::integer, _auto_publish boolean DEFAULT false, _invite_team uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; new_id uuid; days integer[];
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.series_id IS NOT NULL THEN RAISE EXCEPTION 'Esta vaga já faz parte de uma repetição'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'Vaga encerrada não pode se repetir'; END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO days FROM unnest(_weekdays) x;
  IF days IS NULL OR NOT days <@ ARRAY[0,1,2,3,4,5,6] THEN RAISE EXCEPTION 'Escolha os dias da semana'; END IF;
  IF _until IS NULL AND _weeks IS NULL THEN RAISE EXCEPTION 'Informe até quando a vaga se repete'; END IF;
  IF _weeks IS NOT NULL AND (_weeks < 1 OR _weeks > 52) THEN RAISE EXCEPTION 'Informe de 1 a 52 semanas'; END IF;
  IF _until IS NOT NULL AND _until <= (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data final deve ser depois da primeira vaga'; END IF;
  IF _invite_team IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.company_teams t WHERE t.id = _invite_team AND t.company_id = j.company_id) THEN RAISE EXCEPTION 'Equipe não encontrada'; END IF;
  INSERT INTO public.job_series (company_id, template_job_id, weekdays, start_time, end_time, until, weeks, auto_publish, invite_team_id)
  VALUES (j.company_id, j.id, days, (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::time, (j.ends_at AT TIME ZONE 'America/Sao_Paulo')::time, _until, _weeks, coalesce(_auto_publish, false), _invite_team)
  RETURNING id INTO new_id;
  UPDATE public.jobs SET series_id = new_id WHERE id = j.id;
  -- The model job is the first date of the series.
  INSERT INTO public.job_series_dates (series_id, day, job_id) VALUES (new_id, (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date, j.id);
  PERFORM public.process_job_series(NULL, new_id);
  RETURN new_id;
END $function$;

-- expand_job_role: vagas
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
  IF NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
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
  cat := r.category_id; -- the event category mirrors another role, so it is not a fallback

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

-- invite_professionals: vagas
CREATE OR REPLACE FUNCTION public.invite_professionals(_job_role uuid, _professionals uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.job_roles; j public.jobs; pro uuid; invited int := 0; total int := 0;
BEGIN
  SELECT * INTO r FROM public.job_roles WHERE id = _job_role;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = r.job_id;
  IF auth.uid() IS NULL OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF (SELECT c.blocked FROM public.companies c WHERE c.id = j.company_id) THEN RAISE EXCEPTION 'Sistema bloqueado. Entre em contato com o suporte GiraJob.'; END IF;
  IF j.status <> 'published' OR j.starts_at <= now() THEN RAISE EXCEPTION 'Esta vaga não está aberta para convites'; END IF;
  IF coalesce(cardinality(_professionals), 0) = 0 OR cardinality(_professionals) > 100 THEN RAISE EXCEPTION 'Escolha de 1 a 100 pessoas'; END IF;
  FOR pro IN SELECT DISTINCT u FROM unnest(_professionals) u LOOP
    total := total + 1;
    IF public.invite_internal(r.id, pro) THEN invited := invited + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('invited', invited, 'skipped', total - invited);
END $function$;

-- invite_team: vagas
CREATE OR REPLACE FUNCTION public.invite_team(_job uuid, _team uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND public.company_can(j.company_id, 'vagas')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.invite_team_internal(_job, _team);
END $function$;

-- job_applicant_track_record: vagas
CREATE OR REPLACE FUNCTION public.job_applicant_track_record(_job uuid)
 RETURNS TABLE(professional_id uuid, completed_jobs bigint, recent_no_show boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=_job AND (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 RETURN QUERY SELECT a.professional_id, (SELECT count(*) FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='completed'), EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status='no_show' AND b.starts_at >= now()-interval '90 days' AND b.starts_at<=now()) FROM public.applications a WHERE a.job_id=_job GROUP BY a.professional_id;
END $function$;

-- job_applicants: vagas
CREATE OR REPLACE FUNCTION public.job_applicants(_job uuid)
 RETURNS TABLE(application_id uuid, professional_id uuid, full_name text, avatar_url text, city text, state text, distance_km numeric, categories text[], avg_rating numeric, status application_status, message text, created_at timestamp with time zone, has_conflict boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs;
begin
  select * into j from public.jobs where id=_job;
  if not found or not (public.company_can(j.company_id, 'vagas') or public.has_role(auth.uid(),'admin')) then raise exception 'Sem permissão'; end if;
  return query
  select a.id, p.id, p.full_name, p.avatar_url, p.city, p.state,
    case when p.approx_lat is null or j.approx_lat is null then null else
      round((6371 * acos(least(1, cos(radians(p.approx_lat))*cos(radians(j.approx_lat))*cos(radians(j.approx_lng)-radians(p.approx_lng)) + sin(radians(p.approx_lat))*sin(radians(j.approx_lat)))))::numeric, 0) end,
    coalesce((select array_agg(c.name order by c.name) from public.professional_categories_map m join public.professional_categories c on c.id=m.category_id where m.professional_id=p.id), '{}'::text[]),
    (select round(avg(r.rating)::numeric,1) from public.reviews r where r.reviewee_id=p.id),
    a.status, a.message, a.created_at,
    exists(select 1 from public.bookings b where b.professional_id=p.id and b.status='confirmed' and b.job_id<>j.id
      and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(j.starts_at,j.ends_at,'[)'))
  from public.applications a join public.profiles p on p.id=a.professional_id
  where a.job_id=_job and a.status <> 'withdrawn'
  order by a.created_at;
end $function$;

-- job_confirmations: vagas
CREATE OR REPLACE FUNCTION public.job_confirmations(_job uuid)
 RETURNS TABLE(job_role_id uuid, role_label text, confirmed bigint, awaiting bigint, not_asked bigint, declined bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT b.job_role_id, max(b.role_label),
    count(*) FILTER (WHERE b.status <> 'cancelled' AND b.confirmed_at IS NOT NULL),
    count(*) FILTER (WHERE b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.confirm_deadline IS NOT NULL),
    count(*) FILTER (WHERE b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.confirm_deadline IS NULL),
    count(*) FILTER (WHERE b.status = 'cancelled' AND b.cancel_reason IN ('recusou','sem_resposta'))
  FROM public.bookings b WHERE b.job_id = _job GROUP BY b.job_role_id;
END $function$;

-- job_role_availability: vagas
CREATE OR REPLACE FUNCTION public.job_role_availability(_job uuid)
 RETURNS TABLE(job_role_id uuid, filled bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=_job AND (j.status<>'draft' OR public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 RETURN QUERY SELECT r.id, count(b.id) FROM public.job_roles r LEFT JOIN public.bookings b ON b.job_role_id=r.id AND b.status<>'cancelled' WHERE r.job_id=_job GROUP BY r.id;
END $function$;

-- job_review_board: vagas
CREATE OR REPLACE FUNCTION public.job_review_board(_job uuid)
 RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, role_label text, checked_in boolean, my_rating integer, in_team boolean, ends_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, b.professional_id, coalesce(p.full_name, 'Profissional'), b.role_label, b.checked_in_at IS NOT NULL,
    (SELECT r.rating FROM public.reviews r WHERE r.booking_id = b.id AND r.reviewer_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.company_favorites f WHERE f.company_id = j.company_id AND f.professional_id = b.professional_id),
    b.ends_at
  FROM public.bookings b JOIN public.profiles p ON p.id = b.professional_id
  WHERE b.job_id = _job AND b.status IN ('confirmed','completed')
  ORDER BY b.role_label NULLS LAST, 3, b.id;
END $function$;

-- my_team: vagas
CREATE OR REPLACE FUNCTION public.my_team(_company uuid, _date date DEFAULT NULL::date)
 RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, is_favorite boolean, note text, teams jsonb, roles text[], avg_rating numeric, jobs_with_company bigint, free_on_date boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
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
END $function$;

-- remove_from_waitlist: vagas
CREATE OR REPLACE FUNCTION public.remove_from_waitlist(_waitlist uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE w public.waitlist; j public.jobs;
BEGIN
  SELECT * INTO w FROM public.waitlist WHERE id = _waitlist FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reserva não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = w.job_id;
  IF NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF w.status NOT IN ('aguardando','chamado') THEN RETURN; END IF;
  UPDATE public.waitlist SET status = 'saiu' WHERE id = w.id;
  IF w.status = 'chamado' THEN PERFORM public.call_waitlist_internal(w.job_id, w.job_role_id, now()); END IF;
END $function$;

-- set_application_status: vagas
CREATE OR REPLACE FUNCTION public.set_application_status(_app uuid, _status application_status)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.applications; j public.jobs;
begin
  if _status not in ('in_review','approved','rejected') then raise exception 'Status inválido'; end if;
  select * into a from public.applications where id=_app for update;
  if not found then raise exception 'Candidatura não encontrada'; end if;
  select * into j from public.jobs where id=a.job_id;
  if not public.company_can(j.company_id, 'vagas') then raise exception 'Sem permissão'; end if;
  if a.status in ('hired','withdrawn') then raise exception 'Esta candidatura não pode ser alterada'; end if;
  update public.applications set status=_status where id=_app;
  perform public.write_audit('application_status','application',_app,jsonb_build_object('status',_status));
  perform public.notify(a.professional_id, 'Candidatura atualizada', j.title, '/profissional/candidaturas');
end $function$;

-- set_job_location: vagas
CREATE OR REPLACE FUNCTION public.set_job_location(_job uuid, _lat numeric, _lng numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _company uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select company_id into _company from public.jobs where id = _job;
  if _company is null then raise exception 'job_not_found'; end if;
  if not (public.company_can(_company, 'vagas') or public.has_role(auth.uid(), 'admin'::public.app_role)) then
    raise exception 'forbidden';
  end if;
  if _lat is null or _lng is null or _lat not between -90 and 90 or _lng not between -180 and 180 then
    raise exception 'invalid_position';
  end if;
  insert into public.job_checkin_points (job_id, checkin_lat, checkin_lng, updated_by)
  values (_job, round(_lat, 6), round(_lng, 6), auth.uid())
  on conflict (job_id) do update
    set checkin_lat = excluded.checkin_lat, checkin_lng = excluded.checkin_lng,
        updated_at = now(), updated_by = excluded.updated_by;
  update public.jobs set approx_lat = round(_lat, 2), approx_lng = round(_lng, 2) where id = _job;
end $function$;

-- sync_job_roles: vagas
CREATE OR REPLACE FUNCTION public.sync_job_roles(_job uuid, _roles jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE item jsonb; rid uuid; ids uuid[]:='{}'; j public.jobs;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 IF EXISTS(SELECT 1 FROM public.companies WHERE id=j.company_id AND blocked) THEN RAISE EXCEPTION 'Sistema bloqueado'; END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(_roles) LOOP
  rid:=nullif(item->>'id','')::uuid;
  IF rid IS NULL THEN
   INSERT INTO public.job_roles(job_id,label,category_id,positions,pay_amount,entry_time) VALUES(_job,item->>'label',nullif(item->>'category_id','')::uuid,(item->>'positions')::integer,(item->>'pay_amount')::numeric,nullif(item->>'entry_time','')::time) RETURNING id INTO rid;
  ELSE
   UPDATE public.job_roles SET label=item->>'label',category_id=nullif(item->>'category_id','')::uuid,positions=(item->>'positions')::integer,pay_amount=(item->>'pay_amount')::numeric,entry_time=nullif(item->>'entry_time','')::time WHERE id=rid AND job_id=_job;
   IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não pertence a este evento'; END IF;
  END IF;
  ids:=array_append(ids,rid);
 END LOOP;
 DELETE FROM public.job_roles WHERE job_id=_job AND NOT(id=ANY(ids));
END $function$;

-- track_job_event: vagas
CREATE OR REPLACE FUNCTION public.track_job_event(_job uuid, _type text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then return; end if;
  if _type not in ('view','click','apply_started') then raise exception 'invalid event'; end if;
  if exists(select 1 from public.jobs j where j.id=_job and public.company_can(j.company_id, 'vagas')) then return; end if;
  insert into public.job_analytics_events(job_id, actor_id, event_type) values (_job, auth.uid(), _type)
  on conflict do nothing;
end $function$;

-- add_event_revenue: financeiro
CREATE OR REPLACE FUNCTION public.add_event_revenue(_job uuid, _description text, _amount numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs; rid uuid;
begin
  select * into j from public.jobs where id=_job;
  if not found or not public.company_can(j.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  if _amount <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  if length(trim(_description)) < 2 then raise exception 'Descreva a receita'; end if;
  insert into public.event_revenues (job_id, company_id, description, amount)
  values (_job, j.company_id, trim(_description), _amount) returning id into rid;
  return rid;
end $function$;

-- delete_event_revenue: financeiro
CREATE OR REPLACE FUNCTION public.delete_event_revenue(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.event_revenues;
begin
  select * into r from public.event_revenues where id=_id;
  if not found or not public.company_can(r.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  delete from public.event_revenues where id=_id;
end $function$;

-- contractor_events_report: financeiro
CREATE OR REPLACE FUNCTION public.contractor_events_report()
 RETURNS TABLE(job_id uuid, title text, starts_at timestamp with time zone, status job_status, positions integer, hired bigint, checkins bigint, labor_cost numeric, pro_payout numeric, fees numeric, revenue numeric, balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return query
  select j.id, j.title, j.starts_at, j.status, j.positions,
    (select count(*) from public.bookings b where b.job_id=j.id and b.status in ('confirmed','completed')),
    (select count(*) from public.bookings b where b.job_id=j.id and b.checked_in_at is not null),
    coalesce((select sum(nullif(p.total_charge,0)) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'),
             (select sum(p.gross_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0),
    coalesce((select sum(p.net_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0),
    coalesce((select sum(p.fee_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0),
    coalesce((select sum(r.amount) from public.event_revenues r where r.job_id=j.id), 0),
    coalesce((select sum(r.amount) from public.event_revenues r where r.job_id=j.id), 0)
      - coalesce((select sum(nullif(p.total_charge,0)) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'),
                 (select sum(p.gross_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0)
  from public.jobs j
  where public.company_can(j.company_id, 'financeiro') and j.status <> 'draft'
  order by j.starts_at desc;
end $function$;

-- generate_payment_list: financeiro
CREATE OR REPLACE FUNCTION public.generate_payment_list(_job uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs; n integer; pro_pct numeric; con_pct numeric;
begin
  select * into j from public.jobs where id=_job;
  if not found or not public.company_can(j.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  pro_pct := public.service_fee_pct();
  con_pct := public.contractor_fee_pct();
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  select 'service', j.company_id, b.id, coalesce(b.pay_amount,j.pay_amount),
    round(coalesce(b.pay_amount,j.pay_amount) * pro_pct / 100, 2) + round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2),
    coalesce(b.pay_amount,j.pay_amount) - round(coalesce(b.pay_amount,j.pay_amount) * pro_pct / 100, 2),
    'pending', 'job:' || j.id::text || ':' || b.id::text,
    round(coalesce(b.pay_amount,j.pay_amount) * pro_pct / 100, 2),
    round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2),
    coalesce(b.pay_amount,j.pay_amount) + round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2)
  from public.bookings b
  where b.job_id=j.id and b.status in ('confirmed','completed') and b.checked_in_at is not null
  on conflict (idempotency_key) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.write_audit('payment_list_generated','job',j.id,jsonb_build_object('created',n));
  end if;
  return n;
end $function$;

-- job_payment_board: financeiro
CREATE OR REPLACE FUNCTION public.job_payment_board(_job uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs;
begin
  select * into j from public.jobs where id=_job;
  if not found or not (public.company_can(j.company_id, 'financeiro') or public.has_role(auth.uid(),'admin')) then raise exception 'Sem permissão'; end if;
  return jsonb_build_object(
    'payer', j.payer,
    'fee_total', coalesce((select sum(pay.fee_amount) from public.payments pay join public.bookings b on b.id=pay.booking_id
                           where b.job_id=_job and pay.kind='service' and b.status in ('confirmed','completed')),0),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.name, r.booking_id) from (
        select b.id as booking_id, coalesce(p.full_name,'Profissional') as name, b.role_label,
          coalesce((select max(c.at) from public.checkins c where c.booking_id=b.id and c.kind='entrada'), b.checked_in_at) as entry_at,
          coalesce((select max(c.at) from public.checkins c where c.booking_id=b.id and c.kind='saida'), b.checked_out_at) as exit_at,
          coalesce(pay.gross_amount, b.pay_amount, j.pay_amount) as gross,
          pay.id as payment_id, coalesce(pay.status,'pending') as status, pay.paid_at, pay.paid_method,
          (pay.status='paid' and pay.paid_method in ('pix','dinheiro','outro') and pay.paid_marked_at > now() - interval '24 hours') as can_undo,
          pay.not_received_at, pay.not_received_note,
          p.pix_key, p.pix_key_type, p.city
        from public.bookings b
        join public.profiles p on p.id=b.professional_id
        left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
        where b.job_id=_job and b.status in ('confirmed','completed')
      ) r), '[]'::jsonb)
  );
end $function$;

-- job_payment_list: financeiro
CREATE OR REPLACE FUNCTION public.job_payment_list(_job uuid)
 RETURNS TABLE(booking_id uuid, professional_name text, booking_status booking_status, checked_in_at timestamp with time zone, gross numeric, payment_id uuid, payment_status text, fee numeric, net numeric, pro_fee numeric, contractor_fee numeric, total_charge numeric, pix_key text, pix_key_type text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs;
begin
  select * into j from public.jobs where id=_job;
  if not found or not (public.company_can(j.company_id, 'financeiro') or public.has_role(auth.uid(),'admin')) then raise exception 'Sem permissão'; end if;
  return query
  select b.id, coalesce(p.full_name,'Profissional'), b.status, b.checked_in_at, coalesce(pay.gross_amount,b.pay_amount,j.pay_amount),
    pay.id, pay.status, pay.fee_amount, pay.net_amount, pay.pro_fee_amount, pay.contractor_fee_amount, pay.total_charge,
    p.pix_key, p.pix_key_type
  from public.bookings b
  join public.profiles p on p.id=b.professional_id
  left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
  where b.job_id=_job and b.status in ('confirmed','completed')
  order by p.full_name;
end $function$;

-- mark_payments_paid: financeiro
CREATE OR REPLACE FUNCTION public.mark_payments_paid(_payments uuid[], _method text, _paid_at timestamp with time zone DEFAULT now(), _note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n integer := 0; v_when timestamptz := coalesce(_paid_at, now()); v_label text; v_note text := nullif(left(btrim(coalesce(_note,'')), 300), '');
begin
  if auth.uid() is null then raise exception 'Sem permissão'; end if;
  if _method is null or _method not in ('pix','dinheiro','outro') then raise exception 'Escolha como foi pago: Pix, dinheiro ou outro'; end if;
  if v_when > now() + interval '5 minutes' then raise exception 'A data do pagamento não pode ser no futuro'; end if;
  if coalesce(array_length(_payments,1),0) = 0 then return 0; end if;
  if array_length(_payments,1) > 500 then raise exception 'Marque no máximo 500 pagamentos por vez'; end if;
  if exists (
    select 1 from unnest(_payments) x(id)
    left join public.payments pay on pay.id = x.id and pay.kind = 'service'
    left join public.bookings b on b.id = pay.booking_id
    where pay.id is null or b.id is null or not public.company_can(pay.company_id, 'financeiro')
  ) then raise exception 'Sem permissão'; end if;
  if exists (
    select 1 from public.payments pay join public.bookings b on b.id = pay.booking_id join public.jobs j on j.id = b.job_id
    where pay.id = any(_payments) and j.payer <> 'company'
  ) then raise exception 'Esta vaga é paga pela GiraJob'; end if;
  v_label := case _method when 'pix' then 'Pix' when 'dinheiro' then 'dinheiro' else 'outro meio' end;
  for r in
    select pay.id, b.professional_id, b.job_id, j.title, c.name as company
    from public.payments pay
    join public.bookings b on b.id = pay.booking_id
    join public.jobs j on j.id = b.job_id
    join public.companies c on c.id = pay.company_id
    where pay.id = any(_payments) and pay.status = 'pending'
    for update of pay
  loop
    update public.payments set status='paid', paid_at=v_when, paid_method=_method, paid_by=auth.uid(), paid_note=v_note,
      paid_marked_at=now(), not_received_at=null, not_received_note=null, updated_at=now() where id=r.id;
    perform public.write_audit('payment_marked_paid','payment',r.id,
      jsonb_build_object('job_id',r.job_id,'method',_method,'paid_at',v_when,'note',v_note));
    perform public.notify(r.professional_id, 'Pagamento marcado',
      r.company || ' marcou sua diária do ' || r.title || ' como paga (' || v_label || ').',
      '/profissional/agenda', 'pagamento', false, jsonb_build_object('payment_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $function$;

-- undo_payment_paid: financeiro
CREATE OR REPLACE FUNCTION public.undo_payment_paid(_payment uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay public.payments; b public.bookings; v_title text; v_company text; v_reason text := left(btrim(coalesce(_reason,'')), 300);
begin
  select * into pay from public.payments where id=_payment and kind='service' for update;
  if not found or not public.company_can(pay.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  if v_reason = '' then raise exception 'Informe o motivo'; end if;
  if pay.status <> 'paid' or pay.paid_method is null or pay.paid_method not in ('pix','dinheiro','outro') then
    raise exception 'Este pagamento não está marcado como pago pela empresa';
  end if;
  if pay.paid_marked_at is null or pay.paid_marked_at <= now() - interval '24 hours' then
    raise exception 'Só é possível desfazer nas primeiras 24 horas';
  end if;
  update public.payments set status='pending', paid_at=null, paid_method=null, paid_by=null, paid_note=null,
    paid_marked_at=null, not_received_at=null, not_received_note=null, updated_at=now() where id=pay.id;
  perform public.write_audit('payment_paid_undone','payment',pay.id,
    jsonb_build_object('reason',v_reason,'was_method',pay.paid_method,'was_paid_at',pay.paid_at,'was_marked_at',pay.paid_marked_at));
  select * into b from public.bookings where id=pay.booking_id;
  select title into v_title from public.jobs where id=b.job_id;
  select name into v_company from public.companies where id=pay.company_id;
  perform public.notify(b.professional_id, 'Pagamento desmarcado',
    v_company || ' desfez a marcação de pagamento da sua diária do ' || v_title || '.',
    '/profissional/agenda', 'pagamento', false, jsonb_build_object('payment_id', pay.id));
end $function$;

-- payment_for_booking: financeiro
CREATE OR REPLACE FUNCTION public.payment_for_booking(_booking uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; j public.jobs; v_id uuid; pro_pct numeric; con_pct numeric; g numeric;
begin
  select * into b from public.bookings where id=_booking;
  if not found or not public.company_can(b.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  if b.status not in ('confirmed','completed') then raise exception 'Contratação cancelada'; end if;
  select * into j from public.jobs where id=b.job_id;
  pro_pct := public.service_fee_pct();
  con_pct := public.contractor_fee_pct();
  g := coalesce(b.pay_amount, j.pay_amount);
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  values ('service', j.company_id, b.id, g, round(g*pro_pct/100,2) + round(g*con_pct/100,2), g - round(g*pro_pct/100,2), 'pending',
    'job:' || j.id::text || ':' || b.id::text, round(g*pro_pct/100,2), round(g*con_pct/100,2), g + round(g*con_pct/100,2))
  on conflict (idempotency_key) do nothing;
  select id into v_id from public.payments where idempotency_key = 'job:' || j.id::text || ':' || b.id::text;
  return v_id;
end $function$;

-- payment_instructions: financeiro
CREATE OR REPLACE FUNCTION public.payment_instructions(_payment uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pay public.payments%ROWTYPE;
  v_pix text;
  v_boleto text;
BEGIN
  SELECT * INTO v_pay FROM public.payments WHERE id = _payment;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  IF NOT (public.company_can(v_pay.company_id, 'financeiro') OR public.has_role(auth.uid(), 'admin')) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT value #>> '{}' INTO v_pix FROM public.platform_settings WHERE key = 'pix_key';
  SELECT value #>> '{}' INTO v_boleto FROM public.platform_settings WHERE key = 'boleto_instructions';
  RETURN jsonb_build_object(
    'payment_id', v_pay.id,
    'amount', v_pay.total_charge,
    'status', v_pay.status,
    'pix_key', COALESCE(v_pix, ''),
    'boleto', COALESCE(v_boleto, ''),
    'reference', 'GIRAJOB-' || upper(substr(v_pay.id::text, 1, 8))
  );
END $function$;

-- request_payout: financeiro
CREATE OR REPLACE FUNCTION public.request_payout(_job uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs%ROWTYPE;
  v_gross numeric;
  v_pct numeric;
  v_total numeric;
  v_id uuid;
  v_status text;
  v_key text := 'payout:' || _job::text;
BEGIN
  SELECT * INTO v_job FROM public.jobs WHERE id = _job;
  IF NOT FOUND THEN RAISE EXCEPTION 'job_not_found'; END IF;
  IF NOT public.company_can(v_job.company_id, 'financeiro') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_job.payer <> 'girajob' THEN RAISE EXCEPTION 'job_not_girajob_paid'; END IF;

  SELECT COALESCE(SUM(coalesce(b.pay_amount,v_job.pay_amount)), 0) INTO v_gross
  FROM public.bookings b
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed');
  v_pct := public.contractor_fee_pct();
  v_total := round(v_gross * (1 + v_pct / 100), 2);

  SELECT id, status INTO v_id, v_status FROM public.payments WHERE idempotency_key = v_key FOR UPDATE;
  IF FOUND THEN
    IF v_status = 'pending' AND v_gross > 0 THEN
      UPDATE public.payments SET gross_amount = v_gross, net_amount = v_gross, contractor_fee_amount = v_total - v_gross,
        total_charge = v_total, updated_at = now()
      WHERE id = v_id AND total_charge IS DISTINCT FROM v_total;
    END IF;
    RETURN v_id;
  END IF;
  IF v_gross <= 0 THEN RAISE EXCEPTION 'no_hires'; END IF;

  INSERT INTO public.payments (kind, company_id, gross_amount, fee_amount, net_amount, pro_fee_amount, contractor_fee_amount, total_charge, status, idempotency_key)
  VALUES ('payout_deposit', v_job.company_id, v_gross, 0, v_gross, 0, v_total - v_gross, v_total, 'pending', v_key)
  RETURNING id INTO v_id;

  PERFORM public.write_audit('payout_requested', 'job', _job, jsonb_build_object('payment_id', v_id, 'total', v_total));
  RETURN v_id;
END $function$;

-- set_booking_bonus: financeiro
CREATE OR REPLACE FUNCTION public.set_booking_bonus(_booking uuid, _amount numeric, _pct numeric DEFAULT NULL::numeric, _note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; j public.jobs; had numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(b.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF b.status NOT IN ('confirmed', 'completed') THEN RAISE EXCEPTION 'Esta contratação foi cancelada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF j.payer <> 'company' THEN RAISE EXCEPTION 'Em vagas pagas pela GiraJob, combine o bônus com o suporte'; END IF;
  SELECT amount INTO had FROM public.booking_bonuses WHERE booking_id = _booking;
  IF coalesce(_amount, 0) <= 0 THEN
    DELETE FROM public.booking_bonuses WHERE booking_id = _booking;
    PERFORM public.write_audit('bonus_removed', 'booking', _booking, '{}'::jsonb);
    RETURN;
  END IF;
  IF _amount > 100000 THEN RAISE EXCEPTION 'Bônus muito alto'; END IF;
  INSERT INTO public.booking_bonuses (booking_id, company_id, amount, pct, note)
  VALUES (_booking, b.company_id, round(_amount, 2), _pct, left(nullif(btrim(_note), ''), 200))
  ON CONFLICT (booking_id) DO UPDATE SET amount = excluded.amount, pct = excluded.pct, note = excluded.note, updated_at = now();
  PERFORM public.write_audit('bonus_set', 'booking', _booking, jsonb_build_object('amount', round(_amount, 2), 'pct', _pct));
  IF had IS NULL OR round(_amount, 2) > had THEN
    PERFORM public.notify(b.professional_id, 'Você ganhou um bônus!',
      (SELECT name FROM public.companies WHERE id = b.company_id) || ' deu a você um bônus de R$ '
        || replace(to_char(round(_amount, 2), 'FM999999990D00'), '.', ',') || ' no ' || j.title || '.',
      '/profissional/ganhos', 'pagamento', false, jsonb_build_object('booking', _booking));
  END IF;
END $function$;

-- create_sales_import: financeiro
CREATE OR REPLACE FUNCTION public.create_sales_import(_job uuid, _file_name text, _format text, _lines jsonb, _hours jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; imp uuid; l jsonb; n int := 0; v_cpf text; v_key text; b_id uuid; how text; tot numeric;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(j.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.starts_at > now() THEN RAISE EXCEPTION 'Importe as vendas depois que o evento começar'; END IF;
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN RAISE EXCEPTION 'O arquivo não tem linhas de venda'; END IF;
  IF jsonb_array_length(_lines) > 500 THEN RAISE EXCEPTION 'O arquivo tem mais de 500 pessoas'; END IF;

  DELETE FROM public.sales_imports WHERE job_id = _job;
  INSERT INTO public.sales_imports (job_id, company_id, file_name, source_format, has_hours)
  VALUES (_job, j.company_id, left(_file_name, 200), _format, jsonb_typeof(_hours) = 'array' AND jsonb_array_length(_hours) > 0)
  RETURNING id INTO imp;

  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    n := n + 1;
    b_id := NULL; how := NULL;
    v_cpf := regexp_replace(coalesce(l->>'cpf', ''), '\D', '', 'g');
    IF length(v_cpf) = 11 THEN
      SELECT bk.id INTO b_id FROM public.bookings bk JOIN public.profiles p ON p.id = bk.professional_id
       WHERE bk.job_id = _job AND bk.status IN ('confirmed', 'completed') AND p.cpf = v_cpf LIMIT 1;
      IF b_id IS NOT NULL THEN how := 'cpf'; END IF;
    END IF;
    IF b_id IS NULL THEN
      v_key := public.sales_code_key(coalesce(nullif(l->>'code', ''), l->>'label'));
      SELECT bk.id INTO b_id FROM public.sales_code_links k JOIN public.bookings bk ON bk.professional_id = k.professional_id
       WHERE k.company_id = j.company_id AND k.code_key = v_key AND bk.job_id = _job AND bk.status IN ('confirmed', 'completed') LIMIT 1;
      IF b_id IS NOT NULL THEN how := 'codigo'; END IF;
    END IF;
    tot := coalesce(nullif(l->>'total', '')::numeric,
      coalesce(nullif(l->>'debit', '')::numeric, 0) + coalesce(nullif(l->>'credit', '')::numeric, 0) + coalesce(nullif(l->>'cash', '')::numeric, 0)
      + coalesce(nullif(l->>'pix', '')::numeric, 0) + coalesce(nullif(l->>'other', '')::numeric, 0));
    INSERT INTO public.sales_lines (import_id, position, label, code, debit, credit, cash, pix, other, total, booking_id, matched_by)
    VALUES (imp, n, left(coalesce(nullif(btrim(l->>'label'), ''), 'Linha ' || n), 120), left(nullif(btrim(l->>'code'), ''), 60),
            coalesce(nullif(l->>'debit', '')::numeric, 0), coalesce(nullif(l->>'credit', '')::numeric, 0), coalesce(nullif(l->>'cash', '')::numeric, 0),
            coalesce(nullif(l->>'pix', '')::numeric, 0), coalesce(nullif(l->>'other', '')::numeric, 0), tot, b_id, how);
  END LOOP;

  IF jsonb_typeof(_hours) = 'array' THEN
    INSERT INTO public.sales_hours (import_id, hour, amount)
    SELECT imp, (h->>'hour')::smallint, sum((h->>'amount')::numeric)
    FROM jsonb_array_elements(_hours) h WHERE (h->>'hour')::int BETWEEN 0 AND 23 GROUP BY 2;
  END IF;

  PERFORM public.write_audit('sales_import', 'job', _job, jsonb_build_object('import', imp, 'lines', n, 'format', _format));
  RETURN imp;
END $function$;

-- confirm_sales_import: financeiro
CREATE OR REPLACE FUNCTION public.confirm_sales_import(_import uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE imp public.sales_imports; pending int;
BEGIN
  SELECT * INTO imp FROM public.sales_imports WHERE id = _import;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(imp.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT count(*) INTO pending FROM public.sales_lines WHERE import_id = _import AND booking_id IS NULL AND NOT ignored;
  IF pending > 0 THEN RAISE EXCEPTION 'Ainda há % linha(s) sem pessoa. Escolha quem é ou ignore.', pending; END IF;
  UPDATE public.sales_imports SET confirmed_at = now() WHERE id = _import;
  PERFORM public.write_audit('sales_import_confirmed', 'job', imp.job_id, jsonb_build_object('import', _import));
END $function$;

-- link_sales_line: financeiro
CREATE OR REPLACE FUNCTION public.link_sales_line(_line uuid, _booking uuid DEFAULT NULL::uuid, _ignore boolean DEFAULT false, _remember boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_line public.sales_lines; imp public.sales_imports; pro uuid;
BEGIN
  SELECT * INTO v_line FROM public.sales_lines WHERE id = _line;
  SELECT * INTO imp FROM public.sales_imports WHERE id = v_line.import_id;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(imp.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(_ignore, false) THEN
    UPDATE public.sales_lines SET booking_id = NULL, matched_by = NULL, ignored = true WHERE id = _line;
    RETURN;
  END IF;
  IF _booking IS NULL THEN
    UPDATE public.sales_lines SET booking_id = NULL, matched_by = NULL, ignored = false WHERE id = _line;
    RETURN;
  END IF;
  SELECT professional_id INTO pro FROM public.bookings WHERE id = _booking AND job_id = imp.job_id AND status IN ('confirmed', 'completed');
  IF pro IS NULL THEN RAISE EXCEPTION 'Essa pessoa não está na equipe deste evento'; END IF;
  UPDATE public.sales_lines SET booking_id = _booking, matched_by = 'manual', ignored = false WHERE id = _line;
  IF coalesce(_remember, true) AND public.sales_code_key(coalesce(v_line.code, v_line.label)) IS NOT NULL THEN
    INSERT INTO public.sales_code_links (company_id, code_key, professional_id)
    VALUES (imp.company_id, public.sales_code_key(coalesce(v_line.code, v_line.label)), pro)
    ON CONFLICT (company_id, code_key) DO UPDATE SET professional_id = excluded.professional_id, updated_at = now();
  END IF;
END $function$;

-- sales_team_analysis: financeiro
CREATE OR REPLACE FUNCTION public.sales_team_analysis(_job uuid)
 RETURNS TABLE(booking_id uuid, professional_id uuid, name text, role_label text, worked_hours numeric, debit numeric, credit numeric, cash numeric, pix numeric, other numeric, total numeric, prev_events integer, prev_per_hour numeric, bonus_amount numeric, bonus_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT (public.company_can(j.company_id, 'financeiro') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  WITH mine AS (
    SELECT sl.booking_id AS bid, sum(sl.debit) d, sum(sl.credit) c, sum(sl.cash) ca, sum(sl.pix) px, sum(sl.other) o, sum(sl.total) t
    FROM public.sales_lines sl JOIN public.sales_imports si ON si.id = sl.import_id
    WHERE si.job_id = _job AND si.confirmed_at IS NOT NULL AND sl.booking_id IS NOT NULL AND NOT sl.ignored
    GROUP BY sl.booking_id
  ), past AS (
    SELECT bk.professional_id AS pid, count(DISTINCT si.job_id)::int AS events,
           sum(sl.total) / nullif(sum(extract(epoch FROM (bk.checked_out_at - bk.checked_in_at)) / 3600), 0) AS per_hour
    FROM public.sales_lines sl
    JOIN public.sales_imports si ON si.id = sl.import_id AND si.confirmed_at IS NOT NULL
    JOIN public.bookings bk ON bk.id = sl.booking_id
    WHERE si.company_id = j.company_id AND si.job_id <> _job AND NOT sl.ignored
      AND bk.checked_in_at IS NOT NULL AND bk.checked_out_at > bk.checked_in_at
    GROUP BY bk.professional_id
  )
  SELECT b.id, b.professional_id, p.full_name, b.role_label,
         CASE WHEN b.checked_in_at IS NOT NULL AND b.checked_out_at > b.checked_in_at
              THEN round((extract(epoch FROM (b.checked_out_at - b.checked_in_at)) / 3600)::numeric, 2) END,
         m.d, m.c, m.ca, m.px, m.o, m.t, coalesce(pa.events, 0), round(pa.per_hour, 2), bb.amount, bb.pct
  FROM mine m
  JOIN public.bookings b ON b.id = m.bid
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN past pa ON pa.pid = b.professional_id
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  ORDER BY m.t DESC;
END $function$;

-- open_incident: ocorrencias
CREATE OR REPLACE FUNCTION public.open_incident(_booking uuid, _kind text, _report text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; j public.jobs; v_against text; v_id uuid; v_other uuid; v_who text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contratação não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF public.company_can(b.company_id, 'ocorrencias') THEN v_against := 'profissional'; v_other := b.professional_id;
  ELSIF b.professional_id = auth.uid() THEN v_against := 'empresa'; v_other := (SELECT owner_id FROM public.companies WHERE id = b.company_id);
  ELSE RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _kind NOT IN ('ocorrencia','elogio') THEN RAISE EXCEPTION 'Tipo inválido'; END IF;
  IF char_length(btrim(coalesce(_report,''))) < 5 THEN RAISE EXCEPTION 'Conte o que aconteceu'; END IF;
  IF b.starts_at > now() + interval '12 hours' THEN RAISE EXCEPTION 'Registre depois que o evento começar'; END IF;
  IF b.ends_at < now() - interval '30 days' THEN RAISE EXCEPTION 'O prazo para registrar este evento terminou'; END IF;
  IF (SELECT count(*) FROM public.incidents WHERE booking_id = _booking AND opened_by = auth.uid()) >= 3 THEN
    RAISE EXCEPTION 'Você já registrou 3 vezes sobre esta pessoa neste evento';
  END IF;
  INSERT INTO public.incidents (booking_id, job_id, company_id, professional_id, opened_by, against, kind, report, status, reply_deadline, decision, decided_at)
  VALUES (_booking, b.job_id, b.company_id, b.professional_id, auth.uid(), v_against, _kind, left(btrim(_report), 2000),
    CASE WHEN _kind = 'elogio' THEN 'resolvida' ELSE 'aguarda_resposta' END,
    CASE WHEN _kind = 'elogio' THEN NULL ELSE now() + interval '48 hours' END,
    CASE WHEN _kind = 'elogio' THEN 'elogio' END,
    CASE WHEN _kind = 'elogio' THEN now() END)
  RETURNING id INTO v_id;
  PERFORM public.write_audit(CASE WHEN _kind = 'elogio' THEN 'compliment_created' ELSE 'incident_opened' END, 'incident', v_id,
    jsonb_build_object('booking', _booking, 'against', v_against));
  v_who := CASE WHEN v_against = 'profissional' THEN (SELECT name FROM public.companies WHERE id = b.company_id) ELSE coalesce((SELECT full_name FROM public.profiles WHERE id = b.professional_id), 'O profissional') END;
  IF _kind = 'elogio' THEN
    PERFORM public.notify(v_other, 'Você recebeu um elogio', v_who || ' · ' || j.title,
      CASE WHEN v_against = 'profissional' THEN '/profissional/ocorrencias' ELSE '/contratante/ocorrencias' END, 'ocorrencia', false, jsonb_build_object('incident_id', v_id));
  ELSE
    PERFORM public.notify(v_other, 'Ocorrência registrada: responda em 48 h', v_who || ' registrou uma ocorrência em ' || j.title || '. Conte o seu lado.',
      CASE WHEN v_against = 'profissional' THEN '/profissional/ocorrencias' ELSE '/contratante/ocorrencias' END, 'ocorrencia', true, jsonb_build_object('incident_id', v_id));
  END IF;
  RETURN v_id;
END $function$;

-- reply_incident: ocorrencias
CREATE OR REPLACE FUNCTION public.reply_incident(_incident uuid, _reply text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE i public.incidents;
BEGIN
  SELECT * INTO i FROM public.incidents WHERE id = _incident FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ocorrência não encontrada'; END IF;
  IF NOT ((i.against = 'profissional' AND i.professional_id = auth.uid()) OR (i.against = 'empresa' AND public.company_can(i.company_id, 'ocorrencias'))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF i.kind <> 'ocorrencia' OR i.status = 'resolvida' THEN RAISE EXCEPTION 'Esta ocorrência já foi encerrada'; END IF;
  IF i.reply IS NOT NULL THEN RAISE EXCEPTION 'Você já respondeu'; END IF;
  IF char_length(btrim(coalesce(_reply,''))) < 5 THEN RAISE EXCEPTION 'Escreva a sua resposta'; END IF;
  UPDATE public.incidents SET reply = left(btrim(_reply), 2000), replied_at = now(), status = 'aberta' WHERE id = _incident;
  PERFORM public.write_audit('incident_replied', 'incident', _incident, '{}'::jsonb);
END $function$;

-- my_incidents: ocorrencias
CREATE OR REPLACE FUNCTION public.my_incidents()
 RETURNS TABLE(id uuid, job_id uuid, job_title text, starts_at timestamp with time zone, other_name text, against text, kind text, mine boolean, report text, reply text, status text, decision text, decision_note text, suspend_days integer, reply_deadline timestamp with time zone, created_at timestamp with time zone, can_reply boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT i.id, i.job_id, j.title, b.starts_at,
    CASE WHEN i.professional_id = auth.uid() THEN c.name ELSE coalesce(p.full_name, 'Profissional') END,
    i.against, i.kind, i.opened_by = auth.uid(), i.report, i.reply, i.status, i.decision, i.decision_note, i.suspend_days, i.reply_deadline, i.created_at,
    i.kind = 'ocorrencia' AND i.status <> 'resolvida' AND i.reply IS NULL AND
      ((i.against = 'profissional' AND i.professional_id = auth.uid()) OR (i.against = 'empresa' AND public.company_can(i.company_id, 'ocorrencias')))
  FROM public.incidents i
  JOIN public.jobs j ON j.id = i.job_id
  JOIN public.bookings b ON b.id = i.booking_id
  JOIN public.companies c ON c.id = i.company_id
  LEFT JOIN public.profiles p ON p.id = i.professional_id
  WHERE i.professional_id = auth.uid() OR public.company_can(i.company_id, 'ocorrencias')
  ORDER BY (i.kind = 'ocorrencia' AND i.status <> 'resolvida') DESC, i.created_at DESC
  LIMIT 200
$function$;

-- check_in_booking: portaria
CREATE OR REPLACE FUNCTION public.check_in_booking(_token text)
 RETURNS TABLE(booking_id uuid, job_title text, professional_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, checked_in_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t public.service_qr_tokens; b public.bookings;
begin
  select * into t from public.service_qr_tokens where token=_token;
  if not found or t.expires_at < now() then raise exception 'QR Code inválido ou expirado'; end if;
  select * into b from public.bookings where id=t.booking_id;
  if not public.company_can(b.company_id, 'portaria') then raise exception 'Este QR Code não pertence à sua empresa'; end if;
  if b.status <> 'confirmed' then raise exception 'Contratação não está ativa'; end if;
  if b.checked_in_at is not null then raise exception 'Entrada já registrada anteriormente'; end if;
  update public.bookings set checked_in_at=now(), updated_at=now() where id=b.id;
  insert into public.checkins (booking_id, kind, at, method, validated_by) values (b.id, 'entrada', now(), 'qr', auth.uid())
    on conflict on constraint checkins_booking_id_kind_key do nothing;
  update public.service_qr_tokens set last_scanned_at=now(), scanned_by=auth.uid() where id=t.id;
  perform public.write_audit('check_in','booking',b.id,jsonb_build_object('job_id',b.job_id));
  return query select b.id, j.title, coalesce(p.full_name,'Profissional'), b.starts_at, b.ends_at, now()
    from public.jobs j, public.profiles p where j.id=b.job_id and p.id=b.professional_id;
end $function$;

-- verify_qr_token: portaria
CREATE OR REPLACE FUNCTION public.verify_qr_token(_token text)
 RETURNS TABLE(booking_id uuid, job_title text, professional_name text, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t public.service_qr_tokens; b public.bookings;
begin
  select * into t from public.service_qr_tokens where token=_token;
  if not found or t.expires_at < now() then raise exception 'QR Code inválido ou expirado'; end if;
  select * into b from public.bookings where id=t.booking_id;
  if not public.company_can(b.company_id, 'portaria') then raise exception 'Este QR Code não pertence à sua empresa'; end if;
  if b.status <> 'confirmed' then raise exception 'Contratação não está ativa'; end if;
  update public.service_qr_tokens set last_scanned_at=now(), scanned_by=auth.uid() where id=t.id;
  perform public.write_audit('qr_scanned','booking',b.id,'{}');
  return query select b.id, j.title, split_part(coalesce(p.full_name,'Profissional'),' ',1), b.starts_at, b.ends_at
    from public.jobs j, public.profiles p where j.id=b.job_id and p.id=b.professional_id;
end $function$;

-- job_checkin_board: portaria|listas
CREATE OR REPLACE FUNCTION public.job_checkin_board(_job uuid, _now timestamp with time zone DEFAULT now())
 RETURNS TABLE(booking_id uuid, professional_name text, job_role_id uuid, role_label text, starts_at timestamp with time zone, status text, checked_in_at timestamp with time zone, checked_out_at timestamp with time zone, in_method text, in_distance_m integer, in_document text, out_method text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT b.id, coalesce(p.full_name, 'Profissional'), b.job_role_id, b.role_label, b.starts_at,
    CASE WHEN b.checked_out_at IS NOT NULL THEN 'saiu'
         WHEN b.checked_in_at IS NOT NULL THEN 'chegou'
         WHEN _now >= b.starts_at + interval '15 minutes' THEN 'atrasado'
         ELSE 'a_caminho' END,
    b.checked_in_at, b.checked_out_at, i.method, i.distance_m, i.document_type, o.method
  FROM public.bookings b
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.checkins i ON i.booking_id = b.id AND i.kind = 'entrada'
  LEFT JOIN public.checkins o ON o.booking_id = b.id AND o.kind = 'saida'
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed')
    AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job AND ((public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'listas')) OR public.has_role(auth.uid(), 'admin'::public.app_role)))
  ORDER BY b.starts_at, 2
$function$;

CREATE OR REPLACE FUNCTION public.request_category(_name text, _job uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_name text := regexp_replace(btrim(coalesce(_name, '')), '\s+', ' ', 'g'); v_key text; v_company uuid; v_cat public.professional_categories; v_id uuid; a record;
BEGIN
  SELECT id INTO v_company FROM public.companies WHERE owner_id = auth.uid() ORDER BY created_at LIMIT 1;
  IF v_company IS NULL THEN
    SELECT m.company_id INTO v_company FROM public.company_members m WHERE m.user_id = auth.uid() AND m.status = 'ativo' AND 'vagas' = ANY (m.perms) ORDER BY m.accepted_at LIMIT 1;
  END IF;
  IF v_company IS NULL THEN RAISE EXCEPTION 'Só contratantes podem pedir uma função'; END IF;
  IF char_length(v_name) < 3 OR char_length(v_name) > 60 THEN RAISE EXCEPTION 'Escreva o nome da função com 3 a 60 letras'; END IF;
  IF _job IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = _job AND company_id = v_company) THEN _job := NULL; END IF;
  v_key := public.category_key(v_name);

  SELECT * INTO v_cat FROM public.professional_categories WHERE public.category_key(name) = v_key ORDER BY active DESC LIMIT 1;
  IF FOUND AND v_cat.active THEN
    RETURN jsonb_build_object('status', 'existente', 'category_id', v_cat.id, 'name', v_cat.name);
  END IF;

  IF EXISTS (SELECT 1 FROM public.category_requests WHERE name_key = v_key AND status = 'pendente') THEN
    RETURN jsonb_build_object('status', 'ja_pedido', 'name', v_name);
  END IF;
  IF (SELECT count(*) FROM public.category_requests WHERE company_id = v_company AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Você já pediu 10 funções hoje. Aguarde a resposta da equipe GiraJob.';
  END IF;

  INSERT INTO public.category_requests (company_id, requested_by, name, name_key, job_id)
  VALUES (v_company, auth.uid(), v_name, v_key, _job)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('status', 'ja_pedido', 'name', v_name); END IF;

  PERFORM public.write_audit('category_requested', 'category_request', v_id, jsonb_build_object('name', v_name));
  FOR a IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    PERFORM public.notify(a.user_id, 'Pedido de função: ' || v_name,
      (SELECT name FROM public.companies WHERE id = v_company) || ' pediu para liberar esta função.', '/admin/categorias', NULL, false, jsonb_build_object('request_id', v_id));
  END LOOP;
  RETURN jsonb_build_object('status', 'pedido', 'name', v_name);
END $function$;

-- Access rules
ALTER POLICY "read own or company applications" ON public.applications
  USING (((professional_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = applications.job_id) AND public.company_can(j.company_id, 'vagas')))) OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "read own bookings" ON public.bookings
  USING (((professional_id = auth.uid()) OR (public.company_can(company_id, 'vagas') OR public.company_can(company_id, 'financeiro')) OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "owner reads subs" ON public.subscriptions
  USING ((public.company_can(company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "owner reads payments" ON public.payments
  USING ((public.company_can(company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "company reads events" ON public.job_analytics_events
  USING (((EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_analytics_events.job_id) AND public.company_can(j.company_id, 'vagas')))) OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "owner reads revenues" ON public.event_revenues
  USING ((public.company_can(company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "owner removes series" ON public.job_series
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner manages price catalog" ON public.price_catalog
  USING ((public.company_can(company_id, 'vagas') OR has_role(auth.uid(), 'admin'::app_role)))
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner manages roles" ON public.job_roles
  USING ((EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_roles.job_id) AND public.company_can(j.company_id, 'vagas')))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_roles.job_id) AND public.company_can(j.company_id, 'vagas')))));
ALTER POLICY "owner admin and hired read check-in point" ON public.job_checkin_points
  USING (((EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_checkin_points.job_id) AND (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria'))))) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR (EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.job_id = job_checkin_points.job_id) AND (b.professional_id = ( SELECT auth.uid() AS uid)) AND (b.status = ANY (ARRAY['confirmed'::booking_status, 'completed'::booking_status])))))));
ALTER POLICY "owner reads favorites" ON public.company_favorites
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner adds favorites" ON public.company_favorites
  WITH CHECK ((public.company_can(company_id, 'vagas') AND company_knows_professional(company_id, professional_id)));
ALTER POLICY "owner edits favorites" ON public.company_favorites
  USING (public.company_can(company_id, 'vagas'))
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner removes favorites" ON public.company_favorites
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner reads teams" ON public.company_teams
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner adds teams" ON public.company_teams
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner edits teams" ON public.company_teams
  USING (public.company_can(company_id, 'vagas'))
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner removes teams" ON public.company_teams
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner reads team members" ON public.company_team_members
  USING ((team_id IN ( SELECT t.id
   FROM company_teams t
  WHERE public.company_can(t.company_id, 'vagas'))));
ALTER POLICY "owner adds team members" ON public.company_team_members
  WITH CHECK ((EXISTS ( SELECT 1
   FROM (company_teams t
     JOIN company_favorites f ON ((f.company_id = t.company_id)))
  WHERE ((t.id = company_team_members.team_id) AND (f.professional_id = company_team_members.professional_id) AND public.company_can(t.company_id, 'vagas')))));
ALTER POLICY "owner edits team members" ON public.company_team_members
  USING ((team_id IN ( SELECT t.id
   FROM company_teams t
  WHERE public.company_can(t.company_id, 'vagas'))))
  WITH CHECK ((team_id IN ( SELECT t.id
   FROM company_teams t
  WHERE public.company_can(t.company_id, 'vagas'))));
ALTER POLICY "owner removes team members" ON public.company_team_members
  USING ((team_id IN ( SELECT t.id
   FROM company_teams t
  WHERE public.company_can(t.company_id, 'vagas'))));
ALTER POLICY "invited person and owner read invites" ON public.job_invites
  USING (((professional_id = ( SELECT auth.uid() AS uid)) OR public.company_can(company_id, 'vagas')));
ALTER POLICY "owner reads series" ON public.job_series
  USING (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner adds series" ON public.job_series
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner edits series" ON public.job_series
  USING (public.company_can(company_id, 'vagas'))
  WITH CHECK (public.company_can(company_id, 'vagas'));
ALTER POLICY "owner reads series dates" ON public.job_series_dates
  USING ((series_id IN ( SELECT s.id
   FROM job_series s
  WHERE public.company_can(s.company_id, 'vagas'))));
ALTER POLICY "owner reads sales imports" ON public.sales_imports
  USING ((public.company_can(company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role)));
ALTER POLICY "owner reads sales lines" ON public.sales_lines
  USING ((EXISTS ( SELECT 1
   FROM sales_imports i
  WHERE ((i.id = sales_lines.import_id) AND (public.company_can(i.company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role))))));
ALTER POLICY "owner reads sales hours" ON public.sales_hours
  USING ((EXISTS ( SELECT 1
   FROM sales_imports i
  WHERE ((i.id = sales_hours.import_id) AND (public.company_can(i.company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role))))));
ALTER POLICY "owner reads code links" ON public.sales_code_links
  USING (public.company_can(company_id, 'financeiro'));
ALTER POLICY "owner and professional read bonuses" ON public.booking_bonuses
  USING ((public.company_can(company_id, 'financeiro') OR has_role(auth.uid(), 'admin'::app_role) OR (EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_bonuses.booking_id) AND (b.professional_id = auth.uid()))))));
ALTER POLICY "incident parties or admin" ON public.incidents
  USING (((professional_id = auth.uid()) OR public.company_can(company_id, 'ocorrencias') OR has_role(auth.uid(), 'admin'::app_role)));
