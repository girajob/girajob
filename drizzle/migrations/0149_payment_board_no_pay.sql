-- Payments of a job: people who left before the end without pay ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
-- stay on the board as history (no_pay, exit_outcome, exit_note) but out of the amounts to pay, the fee total and the Pix list.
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
                           where b.job_id=_job and pay.kind='service' and pay.status <> 'cancelled' and b.status in ('confirmed','completed')
                             and coalesce(b.exit_outcome,'') NOT IN ('liberado_sem_pagamento','dispensado_sem_pagamento')),0),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.name, r.booking_id) from (
        select b.id as booking_id, coalesce(p.full_name,'Profissional') as name, b.role_label,
          coalesce((select max(c.at) from public.checkins c where c.booking_id=b.id and c.kind='entrada'), b.checked_in_at) as entry_at,
          coalesce((select max(c.at) from public.checkins c where c.booking_id=b.id and c.kind='saida'), b.checked_out_at) as exit_at,
          coalesce(pay.gross_amount, b.pay_amount, j.pay_amount) as gross,
          pay.id as payment_id, coalesce(pay.status,'pending') as status, pay.paid_at, pay.paid_method,
          (pay.status='paid' and pay.paid_method in ('pix','dinheiro','outro') and pay.paid_marked_at > now() - interval '24 hours') as can_undo,
          pay.not_received_at, pay.not_received_note,
          p.pix_key, p.pix_key_type, p.city,
          b.exit_outcome, b.exit_note,
          (b.exit_outcome IN ('liberado_sem_pagamento','dispensado_sem_pagamento')) AS no_pay
        from public.bookings b
        join public.profiles p on p.id=b.professional_id
        left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
        where b.job_id=_job and b.status in ('confirmed','completed')
      ) r), '[]'::jsonb)
  );
end $function$;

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
    and coalesce(b.exit_outcome,'') NOT IN ('liberado_sem_pagamento','dispensado_sem_pagamento')
  order by p.full_name;
end $function$;
