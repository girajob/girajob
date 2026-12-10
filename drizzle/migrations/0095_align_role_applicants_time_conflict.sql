CREATE OR REPLACE FUNCTION public.job_applicants_with_role(_job uuid)
 RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 SELECT to_jsonb(x)||jsonb_build_object('job_role_id',a.job_role_id,'role_label',r.label,'role_pay_amount',coalesce(r.pay_amount,j.pay_amount),'role_starts_at',public.role_starts_at(j.starts_at,r.entry_time),
   'invited',EXISTS(SELECT 1 FROM public.job_invites i WHERE i.job_id=j.id AND i.professional_id=a.professional_id),
   'in_team',public.company_has_in_team(j.company_id,a.professional_id))
 FROM public.job_applicants(_job) x JOIN public.applications a ON a.id=x.application_id JOIN public.jobs j ON j.id=a.job_id LEFT JOIN public.job_roles r ON r.id=a.job_role_id
 ORDER BY EXISTS(SELECT 1 FROM public.job_invites i WHERE i.job_id=j.id AND i.professional_id=a.professional_id) DESC, a.created_at
$function$;
REVOKE EXECUTE ON FUNCTION public.job_applicants_with_role(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_applicants_with_role(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';