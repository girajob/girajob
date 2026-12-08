CREATE FUNCTION public.guard_job_payer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.payer is distinct from old.payer and (
    exists (select 1 from public.bookings b where b.job_id = old.id and b.status <> 'cancelled')
    or exists (select 1 from public.payments p join public.bookings b on b.id = p.booking_id where b.job_id = old.id)
    or exists (select 1 from public.payments p where p.idempotency_key = 'payout:' || old.id::text)
  ) then
    raise exception 'Não dá para mudar quem paga depois de contratar';
  end if;
  return new;
end $function$;
REVOKE EXECUTE ON FUNCTION public.guard_job_payer() FROM public, anon, authenticated;

CREATE TRIGGER jobs_lock_payer_after_hire
  BEFORE UPDATE OF payer ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.guard_job_payer();