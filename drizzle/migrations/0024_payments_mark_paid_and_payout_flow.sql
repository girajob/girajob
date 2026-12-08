ALTER TABLE public.payments
  ADD COLUMN paid_at timestamptz,
  ADD COLUMN paid_method text,
  ADD COLUMN paid_by uuid,
  ADD COLUMN paid_note text,
  ADD COLUMN paid_marked_at timestamptz,
  ADD COLUMN not_received_at timestamptz,
  ADD COLUMN not_received_note text;
ALTER TABLE public.payments ADD CONSTRAINT payments_paid_method_check
  CHECK (paid_method IS NULL OR paid_method IN ('pix','dinheiro','outro','girajob'));
CREATE INDEX payments_booking_id_idx ON public.payments (booking_id);

-- Opening the Payments screen calls this every time: only log when something was created.
CREATE OR REPLACE FUNCTION public.generate_payment_list(_job uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs; n integer; pro_pct numeric; con_pct numeric;
begin
  select * into j from public.jobs where id=_job;
  if not found or not public.owns_company(j.company_id) then raise exception 'Sem permissão'; end if;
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

-- The company may pay someone with no registered entry: the payment line is created on demand.
CREATE FUNCTION public.payment_for_booking(_booking uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; j public.jobs; v_id uuid; pro_pct numeric; con_pct numeric; g numeric;
begin
  select * into b from public.bookings where id=_booking;
  if not found or not public.owns_company(b.company_id) then raise exception 'Sem permissão'; end if;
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
REVOKE EXECUTE ON FUNCTION public.payment_for_booking(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.payment_for_booking(uuid) TO authenticated;

CREATE FUNCTION public.job_payment_board(_job uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs;
begin
  select * into j from public.jobs where id=_job;
  if not found or not (public.owns_company(j.company_id) or public.has_role(auth.uid(),'admin')) then raise exception 'Sem permissão'; end if;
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
REVOKE EXECUTE ON FUNCTION public.job_payment_board(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_payment_board(uuid) TO authenticated;

CREATE FUNCTION public.mark_payments_paid(_payments uuid[], _method text, _paid_at timestamptz DEFAULT now(), _note text DEFAULT NULL)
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
    where pay.id is null or b.id is null or not public.owns_company(pay.company_id)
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
REVOKE EXECUTE ON FUNCTION public.mark_payments_paid(uuid[], text, timestamptz, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_payments_paid(uuid[], text, timestamptz, text) TO authenticated;

CREATE FUNCTION public.undo_payment_paid(_payment uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay public.payments; b public.bookings; v_title text; v_company text; v_reason text := left(btrim(coalesce(_reason,'')), 300);
begin
  select * into pay from public.payments where id=_payment and kind='service' for update;
  if not found or not public.owns_company(pay.company_id) then raise exception 'Sem permissão'; end if;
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
REVOKE EXECUTE ON FUNCTION public.undo_payment_paid(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.undo_payment_paid(uuid, text) TO authenticated;

CREATE FUNCTION public.report_payment_not_received(_payment uuid, _note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay public.payments; b public.bookings; v_title text; v_owner uuid; v_name text; v_note text := nullif(left(btrim(coalesce(_note,'')), 300), ''); a record;
begin
  select * into pay from public.payments where id=_payment and kind='service' for update;
  if found then select * into b from public.bookings where id=pay.booking_id; end if;
  if pay.id is null or b.id is null or auth.uid() is null or b.professional_id <> auth.uid() then raise exception 'Sem permissão'; end if;
  if pay.status <> 'paid' or pay.paid_method is null or pay.paid_method not in ('pix','dinheiro','outro') then
    raise exception 'A empresa ainda não marcou este pagamento como pago';
  end if;
  if pay.not_received_at is not null then raise exception 'Você já avisou que não recebeu'; end if;
  update public.payments set not_received_at=now(), not_received_note=v_note, updated_at=now() where id=pay.id;
  select title into v_title from public.jobs where id=b.job_id;
  select owner_id into v_owner from public.companies where id=pay.company_id;
  select coalesce(full_name,'Um profissional') into v_name from public.profiles where id=b.professional_id;
  perform public.write_audit('payment_not_received','payment',pay.id, jsonb_build_object('job_id',b.job_id,'note',v_note));
  perform public.notify(v_owner, 'Pagamento não recebido',
    v_name || ' avisou que não recebeu a diária do ' || v_title || '.' || coalesce(' ' || v_note, ''),
    '/contratante/pagamentos', 'ocorrencia', false, jsonb_build_object('payment_id', pay.id, 'job_id', b.job_id));
  for a in select distinct user_id from public.user_roles where role='admin' loop
    perform public.notify(a.user_id, 'Pagamento não recebido',
      v_name || ' avisou que não recebeu a diária do ' || v_title || '.' || coalesce(' ' || v_note, ''),
      '/admin/financeiro', 'ocorrencia', false, jsonb_build_object('payment_id', pay.id, 'job_id', b.job_id));
  end loop;
end $function$;
REVOKE EXECUTE ON FUNCTION public.report_payment_not_received(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.report_payment_not_received(uuid, text) TO authenticated;

-- What the professional sees about each job's pay; no amounts or fees beyond their own line.
CREATE FUNCTION public.my_booking_payments()
 RETURNS TABLE(booking_id uuid, payment_id uuid, status text, paid_method text, paid_at timestamptz, payer text, not_received_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id, pay.id, coalesce(pay.status,'pending'), pay.paid_method, pay.paid_at, j.payer, pay.not_received_at
  from public.bookings b
  join public.jobs j on j.id=b.job_id
  left join public.payments pay on pay.booking_id=b.id and pay.kind='service'
  where b.professional_id = auth.uid() and b.status in ('confirmed','completed')
$function$;
REVOKE EXECUTE ON FUNCTION public.my_booking_payments() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_booking_payments() TO authenticated;

-- The charge is now created when the screen opens, possibly before the team is complete:
-- keep its amount in step with the hires while it is still unpaid.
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
  IF NOT public.owns_company(v_job.company_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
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

-- Admin: jobs GiraJob pays, with the people to pay.
CREATE FUNCTION public.admin_girajob_payouts()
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
              coalesce(pay.gross_amount, b.pay_amount, j.pay_amount) as gross, b.checked_in_at,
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
REVOKE EXECUTE ON FUNCTION public.admin_girajob_payouts() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_girajob_payouts() TO authenticated;

CREATE FUNCTION public.admin_mark_deposit_received(_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare dep public.payments; v_title text; v_owner uuid;
begin
  if not public.has_role(auth.uid(),'admin') then raise exception 'Sem permissão'; end if;
  select * into dep from public.payments where id=_payment and kind='payout_deposit' for update;
  if not found then raise exception 'Cobrança não encontrada'; end if;
  if dep.status <> 'pending' then raise exception 'Este depósito já foi marcado'; end if;
  update public.payments set status='paid', paid_at=now(), paid_by=auth.uid(), paid_marked_at=now(), reconciled_at=now(), updated_at=now() where id=dep.id;
  perform public.write_audit('payout_deposit_received','payment',dep.id, jsonb_build_object('total',dep.total_charge));
  select title into v_title from public.jobs where id::text = substr(dep.idempotency_key, 8);
  select owner_id into v_owner from public.companies where id=dep.company_id;
  perform public.notify(v_owner, 'Pagamento recebido',
    'Recebemos seu pagamento do ' || coalesce(v_title,'evento') || '. A GiraJob vai pagar cada pessoa da equipe.',
    '/contratante/pagamentos', 'pagamento', false, jsonb_build_object('payment_id', dep.id));
end $function$;
REVOKE EXECUTE ON FUNCTION public.admin_mark_deposit_received(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_deposit_received(uuid) TO authenticated;

CREATE FUNCTION public.admin_mark_payout_done(_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay public.payments; b public.bookings; j public.jobs;
begin
  if not public.has_role(auth.uid(),'admin') then raise exception 'Sem permissão'; end if;
  select * into pay from public.payments where id=_payment and kind='service' for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  select * into b from public.bookings where id=pay.booking_id;
  select * into j from public.jobs where id=b.job_id;
  if j.payer <> 'girajob' then raise exception 'Esta vaga é paga direto pela empresa'; end if;
  if pay.status <> 'pending' then raise exception 'Este repasse já foi marcado'; end if;
  if not exists (select 1 from public.payments d where d.idempotency_key = 'payout:' || j.id::text and d.status='paid') then
    raise exception 'Marque o depósito da empresa como recebido primeiro';
  end if;
  update public.payments set status='paid', paid_at=now(), paid_method='girajob', paid_by=auth.uid(), paid_marked_at=now(), updated_at=now() where id=pay.id;
  perform public.write_audit('payout_done','payment',pay.id, jsonb_build_object('job_id',j.id,'net',pay.net_amount));
  perform public.notify(b.professional_id, 'Pagamento feito',
    'A GiraJob pagou sua diária do ' || j.title || '.',
    '/profissional/agenda', 'pagamento', false, jsonb_build_object('payment_id', pay.id));
end $function$;
REVOKE EXECUTE ON FUNCTION public.admin_mark_payout_done(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_payout_done(uuid) TO authenticated;