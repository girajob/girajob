-- "Meus ganhos": a hire without a payment line was always "a receber". Now each line says what it is:
-- paid / pending (a receber) from the payment; without one: sem_pagamento (left before the end without pay),
-- faltou (never entered), sem_entrada (arrived but the gate never validated the entry), agendado (not over yet).
-- Only "pending" adds to the amount to receive. Several-day events count the days worked.
CREATE OR REPLACE FUNCTION public.my_earnings(_month date)
 RETURNS TABLE(booking_id uuid, job_id uuid, job_title text, company_name text, role_label text, starts_at timestamp with time zone, ends_at timestamp with time zone, entry_at timestamp with time zone, exit_at timestamp with time zone, gross numeric, pro_fee numeric, net numeric, payment_id uuid, status text, paid_method text, paid_at timestamp with time zone, payer text, not_received_at timestamp with time zone, bonus numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH x AS (
    SELECT b.*, j.title AS j_title, j.pay_amount AS j_pay, j.payer AS j_payer, c.name AS c_name, pay.id AS pay_id, pay.gross_amount AS pay_gross,
           pay.pro_fee_amount AS pay_fee, pay.net_amount AS pay_net, pay.status AS pay_status, pay.paid_method AS pay_method, pay.paid_at AS pay_paid_at,
           pay.not_received_at AS pay_nr, bb.amount AS bonus_amount,
           CASE
             WHEN pay.id IS NOT NULL THEN pay.status
             WHEN b.exit_outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento') THEN 'sem_pagamento'
             WHEN b.checked_in_at IS NULL AND b.ends_at > now() AND b.closed_at IS NULL THEN 'agendado'
             WHEN b.checked_in_at IS NULL AND b.arrived_at IS NOT NULL THEN 'sem_entrada'
             WHEN b.checked_in_at IS NULL THEN 'faltou'
             ELSE 'pending'
           END AS st
      FROM public.bookings b
      JOIN public.jobs j ON j.id = b.job_id
      JOIN public.companies c ON c.id = j.company_id
      LEFT JOIN public.payments pay ON pay.booking_id = b.id AND pay.kind = 'service'
      LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
     WHERE b.professional_id = auth.uid()
       AND b.status IN ('confirmed', 'completed')
       AND date_trunc('month', b.starts_at AT TIME ZONE 'America/Sao_Paulo') = date_trunc('month', _month::timestamp)
  )
  SELECT x.id, x.job_id, x.j_title, x.c_name, x.role_label, x.starts_at, x.ends_at, x.checked_in_at, x.checked_out_at,
         CASE WHEN x.pay_id IS NOT NULL THEN x.pay_gross
              WHEN x.st IN ('sem_pagamento', 'faltou', 'sem_entrada') THEN 0
              WHEN x.st = 'agendado' THEN coalesce(x.pay_amount, x.j_pay)
              ELSE coalesce(x.pay_amount, x.j_pay) * greatest(1, coalesce(public.pay_days(x.id), 1)) END,
         x.pay_fee, x.pay_net, x.pay_id, x.st, x.pay_method, x.pay_paid_at, x.j_payer, x.pay_nr,
         CASE WHEN x.st IN ('sem_pagamento', 'faltou', 'sem_entrada') THEN NULL ELSE x.bonus_amount END
    FROM x ORDER BY x.starts_at
$function$;
