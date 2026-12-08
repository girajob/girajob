ALTER TABLE public.bookings ADD COLUMN cancelled_at timestamptz, ADD COLUMN late_cancellation boolean NOT NULL DEFAULT false;

-- Withdrawn applications stay as history; only one non-withdrawn application per professional and event.
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_job_id_professional_id_key;
CREATE UNIQUE INDEX applications_one_open_per_job ON public.applications(job_id, professional_id) WHERE status <> 'withdrawn';
CREATE INDEX applications_job_id_idx ON public.applications(job_id);

-- The professional's other active application on the same day (America/Sao_Paulo) as _job, if any.
CREATE FUNCTION public.application_day_conflict(_pro uuid, _job uuid, _exclude uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT jsonb_build_object('application_id',a.id,'job_id',j.id,'job_title',j.title,'company_name',c.name,'role_label',r.label,
   'starts_at',public.role_starts_at(j.starts_at,r.entry_time),'ends_at',j.ends_at,'status',a.status)
 FROM public.applications a JOIN public.jobs j ON j.id=a.job_id JOIN public.companies c ON c.id=j.company_id LEFT JOIN public.job_roles r ON r.id=a.job_role_id
 WHERE a.professional_id=_pro AND a.status IN ('applied','in_review','approved','hired') AND a.id IS DISTINCT FROM _exclude
  AND (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date=(SELECT (t.starts_at AT TIME ZONE 'America/Sao_Paulo')::date FROM public.jobs t WHERE t.id=_job)
 ORDER BY (a.status='hired') DESC, a.created_at LIMIT 1 $$;
REVOKE EXECUTE ON FUNCTION public.application_day_conflict(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_to_job_role(_job uuid, _role uuid DEFAULT NULL, _message text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs; p public.profiles; r public.job_roles; new_id uuid; s timestamptz; other jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'professional') THEN RAISE EXCEPTION 'Apenas profissionais podem se candidatar'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid();
 IF p.status IN ('blocked','rejected','incomplete') THEN RAISE EXCEPTION 'Conclua seu cadastro ou verifique sua aprovação'; END IF;
 SELECT * INTO j FROM public.jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR j.status<>'published' THEN RAISE EXCEPTION 'Esta vaga não está aceitando candidaturas'; END IF;
 IF j.application_deadline < now() THEN RAISE EXCEPTION 'O prazo de candidatura terminou'; END IF;
 IF EXISTS(SELECT 1 FROM public.job_roles WHERE job_id=_job) AND _role IS NULL THEN RAISE EXCEPTION 'Escolha o cargo para se candidatar'; END IF;
 s:=j.starts_at;
 IF _role IS NOT NULL THEN
  SELECT * INTO r FROM public.job_roles WHERE id=_role AND job_id=_job;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cargo não pertence a este evento'; END IF;
  s:=public.role_starts_at(j.starts_at,r.entry_time);
  IF (SELECT count(*) FROM public.bookings WHERE job_role_id=r.id AND status<>'cancelled')>=r.positions THEN RAISE EXCEPTION 'As vagas deste cargo já foram preenchidas'; END IF;
 END IF;
 IF s<=now() OR s>=j.ends_at THEN RAISE EXCEPTION 'Este cargo já começou ou tem horário inválido'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text));
 IF EXISTS(SELECT 1 FROM public.applications WHERE job_id=_job AND professional_id=auth.uid() AND status='rejected') THEN RAISE EXCEPTION 'Você já se candidatou a este evento'; END IF;
 other:=public.application_day_conflict(auth.uid(),_job);
 IF other IS NOT NULL THEN RAISE EXCEPTION 'ja_tem_vaga_no_dia' USING DETAIL=other::text; END IF;
 INSERT INTO public.applications(job_id,professional_id,job_role_id,message) VALUES(_job,auth.uid(),_role,nullif(trim(_message),'')) RETURNING id INTO new_id;
 INSERT INTO public.job_analytics_events(job_id,actor_id,event_type) VALUES(_job,auth.uid(),'apply_completed') ON CONFLICT DO NOTHING;
 PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id=j.company_id),'Nova candidatura',j.title || coalesce(' · '||r.label,''),'/contratante/vagas/'||j.id);
 RETURN new_id;
END $$;

-- Backstop for every other path that re-activates an application (e.g. a company re-approving a rejected one).
CREATE FUNCTION public.guard_one_application_per_day() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.status IN ('applied','in_review','approved','hired') AND (TG_OP='INSERT' OR OLD.status NOT IN ('applied','in_review','approved','hired'))
    AND public.application_day_conflict(NEW.professional_id,NEW.job_id,NEW.id) IS NOT NULL THEN
  RAISE EXCEPTION 'Este profissional já está em outra vaga neste dia';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER applications_one_per_day BEFORE INSERT OR UPDATE OF status ON public.applications FOR EACH ROW EXECUTE FUNCTION public.guard_one_application_per_day();

CREATE FUNCTION public.switch_application(_old_application uuid, _new_job_role uuid DEFAULT NULL, _new_job uuid DEFAULT NULL, _message text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.applications; oj public.jobs; b public.bookings; target uuid; new_id uuid; late boolean:=false; old_label text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre para continuar'; END IF;
 target:=_new_job;
 IF _new_job_role IS NOT NULL THEN
  SELECT job_id INTO target FROM public.job_roles WHERE id=_new_job_role;
  IF target IS NULL OR (_new_job IS NOT NULL AND _new_job<>target) THEN RAISE EXCEPTION 'Cargo não pertence a este evento'; END IF;
 END IF;
 IF target IS NULL THEN RAISE EXCEPTION 'Vaga não encontrada'; END IF;
 SELECT * INTO a FROM public.applications WHERE id=_old_application AND professional_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Candidatura não encontrada'; END IF;
 PERFORM 1 FROM public.jobs WHERE id IN (a.job_id,target) ORDER BY id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text));
 SELECT * INTO a FROM public.applications WHERE id=_old_application FOR UPDATE;
 IF a.status NOT IN ('applied','in_review','approved','hired') THEN RAISE EXCEPTION 'Esta candidatura não está mais ativa'; END IF;
 IF a.job_id=target AND a.job_role_id IS NOT DISTINCT FROM _new_job_role THEN RAISE EXCEPTION 'Você já está nesta vaga'; END IF;
 SELECT * INTO oj FROM public.jobs WHERE id=a.job_id;
 SELECT label INTO old_label FROM public.job_roles WHERE id=a.job_role_id;
 IF a.status='hired' THEN
  SELECT * INTO b FROM public.bookings WHERE application_id=a.id AND status='confirmed' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Este trabalho já foi encerrado e não pode ser cancelado'; END IF;
  IF b.checked_in_at IS NOT NULL OR b.starts_at<=now() THEN RAISE EXCEPTION 'Este trabalho já começou e não pode ser cancelado'; END IF;
  late:=b.starts_at-now()<interval '24 hours';
  UPDATE public.bookings SET status='cancelled',cancelled_at=now(),late_cancellation=late WHERE id=b.id;
  DELETE FROM public.service_qr_tokens WHERE booking_id=b.id;
  IF oj.status='filled' AND NOT EXISTS(SELECT 1 FROM public.companies WHERE id=oj.company_id AND blocked) THEN
   UPDATE public.jobs SET status='published' WHERE id=oj.id;
  END IF;
 END IF;
 UPDATE public.applications SET status='withdrawn' WHERE id=a.id;
 new_id:=public.apply_to_job_role(target,_new_job_role,_message);
 PERFORM public.write_audit('switch_application','application',new_id,jsonb_build_object('old_application',a.id,'old_job',a.job_id,'booking_cancelled',b.id,'late_cancellation',late));
 PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id=oj.company_id),
   coalesce((SELECT full_name FROM public.profiles WHERE id=auth.uid()),'Um profissional')||' desistiu de '||coalesce(old_label,oj.title)||'. A vaga voltou a ficar aberta.',
   oj.title,'/contratante/vagas/'||oj.id);
 RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.switch_application(uuid,uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_application(uuid,uuid,uuid,text) TO authenticated, service_role;