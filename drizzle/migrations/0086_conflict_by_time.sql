-- "Uma vaga por dia" becomes "horários que não se cruzam": two jobs on the same day are fine when there is at least
-- 1 hour between the end of one and the start of the other (e.g. 18:00–20:00 and 22:00–04:00).
-- The end of a job someone already left is the exit time (left early → free earlier).
-- Applications not hired on jobs that are closed or over no longer hold anyone.
-- Same function, same callers ('ja_tem_vaga_no_dia' refusal, hiring and reserve checks, switch_application).

CREATE OR REPLACE FUNCTION public.application_day_conflict(_pro uuid, _job uuid, _exclude uuid DEFAULT NULL::uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 WITH t AS (SELECT starts_at, ends_at FROM public.jobs WHERE id = _job)
 SELECT jsonb_build_object('application_id',a.id,'job_id',j.id,'job_title',j.title,'company_name',c.name,'role_label',r.label,
   'starts_at',public.role_starts_at(j.starts_at,r.entry_time),'ends_at',coalesce(b.checked_out_at, j.ends_at),'status',a.status)
 FROM t, public.applications a
 JOIN public.jobs j ON j.id=a.job_id
 JOIN public.companies c ON c.id=j.company_id
 LEFT JOIN public.job_roles r ON r.id=a.job_role_id
 LEFT JOIN public.bookings b ON b.application_id=a.id AND b.status='confirmed'
 WHERE a.professional_id=_pro AND a.status IN ('applied','in_review','approved','hired') AND a.id IS DISTINCT FROM _exclude
  AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id=a.id AND w.status IN ('aguardando','chamado'))
  AND (a.status='hired' OR (j.status <> 'closed' AND j.ends_at > now()))
  -- overlap with a 1-hour gap on both sides
  AND t.starts_at < coalesce(b.checked_out_at, j.ends_at) + interval '1 hour'
  AND public.role_starts_at(j.starts_at,r.entry_time) < t.ends_at + interval '1 hour'
 ORDER BY (a.status='hired') DESC, a.created_at LIMIT 1 $function$;

CREATE OR REPLACE FUNCTION public.guard_one_application_per_day()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
 IF NEW.status IN ('applied','in_review','approved','hired')
    AND (TG_OP='INSERT' OR OLD.status NOT IN ('applied','in_review','approved','hired') OR (NEW.status='hired' AND OLD.status<>'hired'))
    AND public.application_day_conflict(NEW.professional_id,NEW.job_id,NEW.id) IS NOT NULL THEN
  RAISE EXCEPTION 'Este profissional já está em outra vaga num horário que cruza com este (é preciso 1 hora entre uma e outra)';
 END IF;
 RETURN NEW;
END $function$;

NOTIFY pgrst, 'reload schema';
