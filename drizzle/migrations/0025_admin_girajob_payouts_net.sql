CREATE OR REPLACE FUNCTION public.admin_girajob_payouts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_role(auth.uid(),'admin') then raise exception 'Sem permissão'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.created_at desc) from (
      select dep.id as payment_id, dep.status, dep.total_charge as total, dep.gross_amount as gross, dep.paid_at, dep.created_at,
        'GIRAJOB-' || upper(substr(dep.id::text,1,8)) as reference,
        j.id as job_id, j.title, j.starts_at, c.name as company,
        coalesce((
          select jsonb_agg(to_jsonb(p) order by p.name) from (
            select b.id as booking_id, coalesce(pr.full_name,'Profissional') as name, b.role_label,
              coalesce(pay.gross_amount, b.pay_amount, j.pay_amount) as gross, pay.net_amount as net, b.checked_in_at,
              pay.id as payment_id, coalesce(pay.status,'pending') as status, pay.paid_at,
              pr.pix_key, pr.pix_key_type
            from public.bookings b
            join public.profiles pr on pr.id=b.professional_id
            left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
            where b.job_id=j.id and b.status in ('confirmed','completed')
          ) p), '[]'::jsonb) as people
      from public.payments dep
      join public.jobs j on j.id::text = substr(dep.idempotency_key, 8)
      join public.companies c on c.id = dep.company_id
      where dep.kind='payout_deposit' and dep.idempotency_key like 'payout:%'
    ) d), '[]'::jsonb);
end $function$;