-- Events of several days (a fair, a 10-day festival with lodging): ONE job, ONE application, ONE hire, and a shift per day.
-- jobs.starts_at/ends_at = first day's start / last day's end; job_days lists each day. The booking keeps ends_at = the
-- last day's end (so time conflicts and the final closing see the whole event) and carries the CURRENT day in
-- starts_at / day_ends_at / day_no: every existing per-shift rule (entry window, lateness, gate, exit) works on that day.
-- One hour after a day ends the robot stores the day in booking_days (arrival, entry, exit, lateness, outcome) and moves
-- the booking to the next day. Pay = daily pay × days worked; plans by people count the hire once (one contratação).
CREATE TABLE IF NOT EXISTS public.job_days (
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  day_no integer NOT NULL CHECK (day_no BETWEEN 1 AND 31),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  PRIMARY KEY (job_id, day_no),
  CHECK (ends_at > starts_at AND ends_at <= starts_at + interval '24 hours')
);
ALTER TABLE public.job_days ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS job_days_read ON public.job_days;
CREATE POLICY job_days_read ON public.job_days FOR SELECT TO authenticated USING (true);
GRANT SELECT ON public.job_days TO authenticated;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS day_no integer;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS day_ends_at timestamptz;

CREATE TABLE IF NOT EXISTS public.booking_days (
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  day_no integer NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  arrived_at timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  auto_checkout boolean NOT NULL DEFAULT false,
  late_minutes integer,
  exit_outcome text,
  exit_fee_waived boolean NOT NULL DEFAULT false,
  checkins jsonb NOT NULL DEFAULT '[]'::jsonb,
  stored_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, day_no)
);
ALTER TABLE public.booking_days ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.job_is_multiday(_job uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.job_days WHERE job_id = _job AND day_no = 2);
$$;

-- A job lasts at most 24 hours, unless it has days (then the whole event, up to 31 days).
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_check1;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_check1 CHECK (ends_at - starts_at <= interval '32 days');
CREATE OR REPLACE FUNCTION public.jobs_duration_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.ends_at - NEW.starts_at > interval '24 hours' AND NOT public.job_is_multiday(NEW.id) THEN
    RAISE EXCEPTION 'Um turno dura no máximo 24 horas. Para vários dias, use "Evento de vários dias".' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS jobs_duration_guard ON public.jobs;
CREATE TRIGGER jobs_duration_guard BEFORE INSERT OR UPDATE OF starts_at, ends_at ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.jobs_duration_guard();

-- Company: the days of an event (same "vagas" rule as editing the job). Days already started can't change.
CREATE OR REPLACE FUNCTION public.set_job_days(_job uuid, _days jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; d jsonb; i integer := 0; s timestamptz; e timestamptz; prev_end timestamptz; first_s timestamptz; last_e timestamptz;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vaga não encontrada'; END IF;
  IF NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'Este evento já foi encerrado'; END IF;
  IF jsonb_typeof(_days) <> 'array' OR jsonb_array_length(_days) > 31 THEN RAISE EXCEPTION 'Informe até 31 dias'; END IF;
  IF jsonb_array_length(_days) > 1 AND j.starts_at <= now() THEN RAISE EXCEPTION 'O evento já começou: não dá para mudar os dias'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = _job AND b.status = 'confirmed') AND jsonb_array_length(_days) <= 1
     AND public.job_is_multiday(_job) THEN
    RAISE EXCEPTION 'Já há contratados para vários dias: para encurtar, fale com a GiraJob';
  END IF;
  DELETE FROM public.job_days WHERE job_id = _job;
  IF jsonb_array_length(_days) <= 1 THEN RETURN 0; END IF;
  FOR d IN SELECT x FROM jsonb_array_elements(_days) x LOOP
    i := i + 1;
    s := (d->>'starts_at')::timestamptz; e := (d->>'ends_at')::timestamptz;
    IF s IS NULL OR e IS NULL OR e <= s OR e > s + interval '24 hours' THEN RAISE EXCEPTION 'Horário inválido no dia %', i; END IF;
    IF prev_end IS NOT NULL AND s < prev_end THEN RAISE EXCEPTION 'Os dias precisam estar em ordem e não podem se sobrepor (dia %)', i; END IF;
    INSERT INTO public.job_days (job_id, day_no, starts_at, ends_at) VALUES (_job, i, s, e);
    prev_end := e; first_s := coalesce(first_s, s); last_e := e;
  END LOOP;
  UPDATE public.jobs SET starts_at = first_s, ends_at = last_e WHERE id = _job AND (starts_at IS DISTINCT FROM first_s OR ends_at IS DISTINCT FROM last_e);
  -- People already hired follow the new days (still before the start).
  UPDATE public.bookings b SET day_no = 1, day_ends_at = (SELECT ends_at FROM public.job_days WHERE job_id = _job AND day_no = 1), ends_at = last_e
   WHERE b.job_id = _job AND b.status = 'confirmed' AND b.closed_at IS NULL;
  PERFORM public.write_audit('job_days_set', 'job', _job, jsonb_build_object('days', i));
  RETURN i;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_job_days(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_job_days(uuid, jsonb) TO authenticated;

-- A hire on a several-day event starts on the first day still ahead, with the role's offset (arrival before the start).
CREATE OR REPLACE FUNCTION public.bookings_multiday_start()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d1 public.job_days; d public.job_days; last_e timestamptz;
BEGIN
  IF NOT public.job_is_multiday(NEW.job_id) THEN RETURN NEW; END IF;
  SELECT * INTO d1 FROM public.job_days WHERE job_id = NEW.job_id AND day_no = 1;
  SELECT * INTO d FROM public.job_days WHERE job_id = NEW.job_id AND ends_at > now() ORDER BY day_no LIMIT 1;
  IF d.job_id IS NULL THEN d := d1; END IF;
  SELECT max(ends_at) INTO last_e FROM public.job_days WHERE job_id = NEW.job_id;
  NEW.starts_at := d.starts_at + (NEW.starts_at - d1.starts_at);
  NEW.day_no := d.day_no;
  NEW.day_ends_at := d.ends_at;
  NEW.ends_at := last_e;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_multiday_start ON public.bookings;
CREATE TRIGGER bookings_multiday_start BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.bookings_multiday_start();

-- Stores the booking's current day (exit filled with the day's end when the person entered and never left).
CREATE OR REPLACE FUNCTION public.multiday_store_day(_booking uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; d public.job_days; out_at timestamptz; auto boolean := false;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  SELECT * INTO d FROM public.job_days WHERE job_id = b.job_id AND day_no = b.day_no;
  IF d.job_id IS NULL THEN RETURN; END IF;
  out_at := b.checked_out_at;
  IF b.checked_in_at IS NOT NULL AND out_at IS NULL THEN out_at := greatest(coalesce(b.day_ends_at, d.ends_at), b.checked_in_at); auto := true; END IF;
  INSERT INTO public.booking_days (booking_id, day_no, starts_at, ends_at, arrived_at, checked_in_at, checked_out_at, auto_checkout, late_minutes,
    exit_outcome, exit_fee_waived, checkins)
  VALUES (b.id, b.day_no, b.starts_at, coalesce(b.day_ends_at, d.ends_at), b.arrived_at, b.checked_in_at, out_at, auto or b.auto_checkout,
    CASE WHEN coalesce(b.arrived_at, b.checked_in_at) IS NOT NULL
      THEN greatest(0, floor(extract(epoch FROM coalesce(b.arrived_at, b.checked_in_at) - b.starts_at) / 60))::int END,
    b.exit_outcome, b.exit_fee_waived,
    coalesce((SELECT jsonb_agg(jsonb_build_object('kind', c.kind, 'at', c.at, 'method', c.method, 'reason', c.reason) ORDER BY c.at)
              FROM public.checkins c WHERE c.booking_id = b.id), '[]'::jsonb))
  ON CONFLICT (booking_id, day_no) DO NOTHING;
END $$;
REVOKE EXECUTE ON FUNCTION public.multiday_store_day(uuid) FROM public, anon, authenticated;

-- Robot: one hour after a day ends, store it and move the hire to the next day.
CREATE OR REPLACE FUNCTION public.process_multiday(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; nx public.job_days; cur public.job_days; n integer := 0;
BEGIN
  FOR b IN SELECT k.id, k.job_id, k.day_no, k.starts_at FROM public.bookings k
            WHERE k.status = 'confirmed' AND k.closed_at IS NULL AND k.day_ends_at IS NOT NULL AND k.day_ends_at + interval '1 hour' <= _now
              AND (_job IS NULL OR k.job_id = _job)
              AND EXISTS (SELECT 1 FROM public.job_days x WHERE x.job_id = k.job_id AND x.day_no > k.day_no)
            ORDER BY k.day_ends_at LIMIT 500 FOR UPDATE OF k SKIP LOCKED LOOP
    SELECT * INTO cur FROM public.job_days WHERE job_id = b.job_id AND day_no = b.day_no;
    SELECT * INTO nx FROM public.job_days WHERE job_id = b.job_id AND day_no > b.day_no ORDER BY day_no LIMIT 1;
    PERFORM public.multiday_store_day(b.id);
    DELETE FROM public.checkins WHERE booking_id = b.id;   -- kept in booking_days.checkins
    UPDATE public.bookings SET day_no = nx.day_no, starts_at = nx.starts_at + (b.starts_at - cur.starts_at), day_ends_at = nx.ends_at,
      checked_in_at = NULL, checked_out_at = NULL, arrived_at = NULL, late_notified_at = NULL, no_show_at = NULL, auto_checkout = false,
      exit_outcome = NULL, exit_note = NULL, exit_set_by = NULL, exit_set_at = NULL, exit_fee_waived = false,
      leave_requested_at = NULL, leave_request_note = NULL, updated_at = _now
    WHERE id = b.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_multiday(timestamptz, uuid) FROM public, anon, authenticated;

-- Last day closed: the booking becomes the whole event (first entry → last exit) so payments, reports and history see it.
CREATE OR REPLACE FUNCTION public.multiday_finalize(_booking uuid, _now timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; first_in timestamptz; first_arr timestamptz; last_out timestamptz; d1 public.job_days; offs interval; t text;
BEGIN
  PERFORM public.multiday_store_day(_booking);
  DELETE FROM public.checkins WHERE booking_id = _booking;
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  SELECT min(checked_in_at), min(arrived_at), max(checked_out_at) INTO first_in, first_arr, last_out FROM public.booking_days WHERE booking_id = _booking;
  SELECT * INTO d1 FROM public.job_days WHERE job_id = b.job_id AND day_no = 1;
  offs := b.starts_at - (SELECT starts_at FROM public.job_days WHERE job_id = b.job_id AND day_no = b.day_no);
  IF first_in IS NULL THEN
    UPDATE public.bookings SET no_show_at = _now, closed_at = _now, day_ends_at = NULL WHERE id = _booking;
    SELECT title INTO t FROM public.jobs WHERE id = b.job_id;
    PERFORM public.notify(b.professional_id, 'Falta registrada', 'Você não registrou entrada em nenhum dia de ' || t || ' e ficou com falta.',
      '/profissional/agenda', NULL, false, jsonb_build_object('job', b.job_id));
    RETURN;
  END IF;
  PERFORM set_config('girajob.fee_override', 'on', true);
  UPDATE public.bookings SET starts_at = d1.starts_at + offs, checked_in_at = first_in, arrived_at = coalesce(first_arr, first_in), checked_out_at = last_out,
    no_show_at = NULL, exit_outcome = NULL, exit_fee_waived = false, auto_checkout = false, closed_at = _now, day_ends_at = NULL
   WHERE id = _booking;
  PERFORM set_config('girajob.fee_override', '', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.multiday_finalize(uuid, timestamptz) FROM public, anon, authenticated;

-- Days paid: 1 for a one-day event; for several days, the days entered that were not left without pay.
CREATE OR REPLACE FUNCTION public.pay_days(_booking uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN NOT public.job_is_multiday(b.job_id) THEN 1
    ELSE (SELECT count(*)::int FROM public.booking_days d WHERE d.booking_id = b.id AND d.checked_in_at IS NOT NULL
            AND coalesce(d.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')) END
  FROM public.bookings b WHERE b.id = _booking;
$$;

-- Company: presence of each person, day by day (perm vagas, portaria or financeiro; no phone, no CPF).
CREATE OR REPLACE FUNCTION public.job_days_board(_job uuid)
RETURNS TABLE(booking_id uuid, name text, role_label text, pay_amount numeric, day_no integer, starts_at timestamptz, ends_at timestamptz,
  arrived_at timestamptz, checked_in_at timestamptz, checked_out_at timestamptz, late_minutes integer, auto_checkout boolean, exit_outcome text, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria') OR public.company_can(j.company_id, 'financeiro')
                       OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, p.full_name, b.role_label, coalesce(b.pay_amount, j.pay_amount), d.day_no, d.starts_at, d.ends_at,
    s.arrived_at, s.checked_in_at, s.checked_out_at, s.late_minutes, coalesce(s.auto_checkout, false), s.exit_outcome,
    CASE WHEN s.booking_id IS NOT NULL THEN CASE WHEN s.checked_in_at IS NULL THEN 'falta' WHEN coalesce(s.late_minutes, 0) > 15 THEN 'atrasou' ELSE 'no_horario' END
         WHEN b.day_no = d.day_no AND b.closed_at IS NULL THEN CASE WHEN b.checked_in_at IS NOT NULL THEN 'hoje_entrou' WHEN now() > b.starts_at THEN 'hoje_aguardando' ELSE 'hoje' END
         ELSE 'futuro' END
  FROM public.bookings b
  JOIN public.job_days d ON d.job_id = b.job_id
  LEFT JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN LATERAL (
    SELECT x.booking_id, x.arrived_at, x.checked_in_at, x.checked_out_at, x.late_minutes, x.auto_checkout, x.exit_outcome FROM public.booking_days x
     WHERE x.booking_id = b.id AND x.day_no = d.day_no
    UNION ALL
    SELECT b.id, b.arrived_at, b.checked_in_at, b.checked_out_at,
      CASE WHEN coalesce(b.arrived_at, b.checked_in_at) IS NOT NULL THEN greatest(0, floor(extract(epoch FROM coalesce(b.arrived_at, b.checked_in_at) - b.starts_at) / 60))::int END,
      b.auto_checkout, b.exit_outcome
     WHERE b.day_no = d.day_no AND b.closed_at IS NULL AND b.checked_in_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.booking_days y WHERE y.booking_id = b.id AND y.day_no = d.day_no)
    LIMIT 1) s ON true
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed')
  ORDER BY p.full_name, d.day_no;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_days_board(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_days_board(uuid) TO authenticated;

-- Plans by people: a person counts once per event (first entry), even over many days.
CREATE OR REPLACE FUNCTION public.hires_used(_company uuid, _from date, _to date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*) FROM (
    SELECT coalesce((SELECT min(d.checked_in_at) FROM public.booking_days d WHERE d.booking_id = b.id), b.checked_in_at) AS first_in
    FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
    WHERE j.company_id = _company AND NOT coalesce(j.is_demo, false) AND b.status <> 'cancelled') x
  WHERE x.first_in IS NOT NULL
    AND (x.first_in AT TIME ZONE 'America/Sao_Paulo')::date >= _from AND (x.first_in AT TIME ZONE 'America/Sao_Paulo')::date < _to;
$$;
REVOKE EXECUTE ON FUNCTION public.hires_used(uuid, date, date) FROM public, anon, authenticated;

-- Payments: daily pay × days worked (the GiraJob fee per day too); on a several-day event only once it is closed.
CREATE OR REPLACE FUNCTION public.generate_payment_list(_job uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare j public.jobs; n integer; con_pct numeric; multi boolean;
begin
  select * into j from public.jobs where id=_job;
  if not found or not public.company_can(j.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  con_pct := public.contractor_fee_pct();
  multi := public.job_is_multiday(j.id);
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  select 'service', j.company_id, x.id, x.g, x.fee + round(x.g * con_pct / 100, 2), x.g - x.fee, 'pending', 'job:' || j.id::text || ':' || x.id::text,
    x.fee, round(x.g * con_pct / 100, 2), x.g + round(x.g * con_pct / 100, 2)
  from (
    select b.id, coalesce(b.pay_amount,j.pay_amount) * public.pay_days(b.id) as g,
      CASE WHEN b.exit_fee_waived THEN 0 ELSE public.pro_fee_for_company(j.company_id, j.starts_at, coalesce(b.pay_amount,j.pay_amount)) * public.pay_days(b.id) END as fee
    from public.bookings b
    where b.job_id=j.id and b.status in ('confirmed','completed') and b.checked_in_at is not null
      and coalesce(b.exit_outcome, '') NOT IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento')
      and (not multi or b.closed_at is not null)
  ) x where x.g > 0
  on conflict (idempotency_key) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.write_audit('payment_list_generated','job',j.id,jsonb_build_object('created',n));
  end if;
  if multi and exists (select 1 from public.bookings b where b.job_id = j.id and b.status = 'confirmed' and b.closed_at is null) then
    raise notice 'evento_em_andamento';
  end if;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.payment_for_booking(_booking uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare b public.bookings; j public.jobs; v_id uuid; con_pct numeric; g numeric; days integer; fee numeric;
begin
  select * into b from public.bookings where id=_booking;
  if not found or not public.company_can(b.company_id, 'financeiro') then raise exception 'Sem permissão'; end if;
  if b.status not in ('confirmed','completed') then raise exception 'Contratação cancelada'; end if;
  if b.exit_outcome in ('liberado_sem_pagamento', 'dispensado_sem_pagamento') then raise exception 'Esta pessoa saiu sem pagamento: mude a saída para Dispensar e pagar se quiser pagar'; end if;
  select * into j from public.jobs where id=b.job_id;
  if public.job_is_multiday(j.id) and b.closed_at is null then raise exception 'O evento ainda não terminou: o pagamento soma os dias quando o último dia fechar'; end if;
  con_pct := public.contractor_fee_pct();
  days := greatest(1, public.pay_days(b.id));
  g := coalesce(b.pay_amount, j.pay_amount) * days;
  fee := public.pro_fee_for_company(j.company_id, j.starts_at, coalesce(b.pay_amount, j.pay_amount)) * days;
  insert into public.payments (kind, company_id, booking_id, gross_amount, fee_amount, net_amount, status, idempotency_key, pro_fee_amount, contractor_fee_amount, total_charge)
  values ('service', j.company_id, b.id, g, fee + round(g*con_pct/100,2), g - fee, 'pending',
    'job:' || j.id::text || ':' || b.id::text, fee, round(g*con_pct/100,2), g + round(g*con_pct/100,2))
  on conflict (idempotency_key) do nothing;
  select id into v_id from public.payments where idempotency_key = 'job:' || j.id::text || ':' || b.id::text;
  return v_id;
end $function$;

-- Existing routines learn about days.
DO $do$
DECLARE def text; patched text;
BEGIN
  -- Closing a several-day hire = finalize it (the last day is stored first).
  def := pg_get_functiondef('public.process_booking_closure(timestamptz, uuid)'::regprocedure);
  IF position('multiday_finalize' IN def) = 0 THEN
    patched := replace(def, E'    IF b.checked_in_at IS NOT NULL THEN\n      IF b.checked_out_at IS NULL THEN',
      E'    IF public.job_is_multiday(b.job_id) THEN\n      PERFORM public.multiday_finalize(b.id, _now);\n      n := n + 1;\n      CONTINUE;\n    END IF;\n    IF b.checked_in_at IS NOT NULL THEN\n      IF b.checked_out_at IS NULL THEN');
    IF patched = def THEN RAISE EXCEPTION 'process_booking_closure: entry branch not found'; END IF;
    EXECUTE patched;
  END IF;
  -- The worker's own exit: the last 30 minutes of the DAY.
  def := pg_get_functiondef('public.check_out_by_location(uuid, numeric, numeric)'::regprocedure);
  IF position('day_ends_at' IN def) = 0 THEN
    patched := replace(def, 'IF n < b.ends_at - interval ''30 minutes'' THEN', 'IF n < coalesce(b.day_ends_at, b.ends_at) - interval ''30 minutes'' THEN');
    IF patched = def THEN RAISE EXCEPTION 'check_out_by_location: rule not found'; END IF;
    EXECUTE patched;
  END IF;
  -- The 5-minute robot moves several-day hires to the next day before closing anything.
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position('process_multiday' IN def) = 0 THEN
    patched := replace(def, 'PERFORM public.process_booking_closure(_now, _job);', E'PERFORM public.process_multiday(_now, _job);\n  PERFORM public.process_booking_closure(_now, _job);');
    IF patched = def THEN RAISE EXCEPTION 'process_presence_and_waitlist: closure call not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;
