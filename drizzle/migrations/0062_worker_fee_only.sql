-- GiraJob fee only from the people who worked: the company pays its plan or single job, never a per-person fee.
-- The worker fee is either a percentage of the daily pay or a fixed amount per worked day (platform_settings
-- 'service_fee_mode' = 'percent' | 'fixed', 'service_fee_pct', 'service_fee_fixed').

INSERT INTO public.platform_settings (key, value) VALUES ('contractor_fee_pct', '0'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = '0'::jsonb, updated_at = now();
INSERT INTO public.platform_settings (key, value) VALUES ('service_fee_mode', '"percent"'::jsonb) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.platform_settings (key, value) VALUES ('service_fee_fixed', '0'::jsonb) ON CONFLICT (key) DO NOTHING;

-- No per-person fee for companies anymore, whatever is stored.
CREATE OR REPLACE FUNCTION public.contractor_fee_pct()
RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT 0::numeric $$;

-- Worker fee for one daily pay: percentage or fixed amount (never more than the pay itself).
CREATE OR REPLACE FUNCTION public.pro_fee_for(_gross numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN coalesce(_gross, 0) <= 0 THEN 0
    WHEN coalesce((SELECT value #>> '{}' FROM public.platform_settings WHERE key = 'service_fee_mode'), 'percent') = 'fixed'
      THEN least(round(coalesce((SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'service_fee_fixed'), 0), 2), _gross)
    ELSE round(_gross * public.service_fee_pct() / 100, 2)
  END
$$;
GRANT EXECUTE ON FUNCTION public.pro_fee_for(numeric) TO authenticated;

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
    public.pro_fee_for(coalesce(b.pay_amount,j.pay_amount)) + round(coalesce(b.pay_amount,j.pay_amount) * con_pct / 100, 2),
    coalesce(b.pay_amount,j.pay_amount) - public.pro_fee_for(coalesce(b.pay_amount,j.pay_amount)),
    'pending', 'job:' || j.id::text || ':' || b.id::text,
    public.pro_fee_for(coalesce(b.pay_amount,j.pay_amount)),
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
end $function$

;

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
  values ('service', j.company_id, b.id, g, public.pro_fee_for(g) + round(g*con_pct/100,2), g - public.pro_fee_for(g), 'pending',
    'job:' || j.id::text || ':' || b.id::text, public.pro_fee_for(g), round(g*con_pct/100,2), g + round(g*con_pct/100,2))
  on conflict (idempotency_key) do nothing;
  select id into v_id from public.payments where idempotency_key = 'job:' || j.id::text || ':' || b.id::text;
  return v_id;
end $function$

;


-- Company report: the team cost is the daily pay the company owes; the worker fee is not the company's cost.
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
    coalesce((select sum(p.gross_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0),
    coalesce((select sum(p.contractor_fee_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0),
    coalesce((select sum(r.amount) from public.event_revenues r where r.job_id=j.id), 0),
    coalesce((select sum(r.amount) from public.event_revenues r where r.job_id=j.id), 0)
      - coalesce((select sum(nullif(p.total_charge,0)) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'),
                 (select sum(p.gross_amount) from public.payments p where p.booking_id in (select b.id from public.bookings b where b.job_id=j.id) and p.kind='service'), 0)
  from public.jobs j
  where public.company_can(j.company_id, 'financeiro') and j.status <> 'draft'
  order by j.starts_at desc;
end $function$;
