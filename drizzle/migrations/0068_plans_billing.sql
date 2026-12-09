-- Plans and billing for companies. A company publishes events with: a courtesy plan (free), a monthly plan with a number
-- of events per month (extra events become a charge), or single paid events ("vaga avulsa" credits). Charges are rows in
-- payments (kinds plano_mensal, vaga_avulsa, excedente) paid by Pix to GiraJob and confirmed by admin. 1 event = 1 job
-- published (counted when first sent to publish; refunded if GiraJob refuses it).

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_kind_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_kind_check
  CHECK (kind IN ('service', 'subscription', 'payout_deposit', 'plano_mensal', 'vaga_avulsa', 'excedente'));
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS due_date date;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS period_start date;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS quantity integer;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS reported_at timestamptz;
CREATE INDEX IF NOT EXISTS payments_billing_idx ON public.payments (company_id, kind, status, due_date) WHERE kind IN ('plano_mensal', 'vaga_avulsa', 'excedente');

CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  kind text NOT NULL CHECK (kind IN ('mensal', 'avulsa', 'cortesia')),
  price numeric(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  events_per_month integer CHECK (events_per_month IS NULL OR events_per_month >= 1),
  extra_event_price numeric(12,2) CHECK (extra_event_price IS NULL OR extra_event_price >= 0),
  min_months integer NOT NULL DEFAULT 0 CHECK (min_months BETWEEN 0 AND 36),
  public boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  description text CHECK (description IS NULL OR char_length(description) <= 400),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plans FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.company_billing (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  custom_price numeric(12,2) CHECK (custom_price IS NULL OR custom_price >= 0),
  custom_events integer CHECK (custom_events IS NULL OR custom_events >= 1),
  custom_extra numeric(12,2) CHECK (custom_extra IS NULL OR custom_extra >= 0),
  due_day integer NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 28),
  started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  credits integer NOT NULL DEFAULT 0 CHECK (credits >= 0),
  billing_blocked boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.company_billing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_billing FROM anon, authenticated;

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS billing_source text CHECK (billing_source IS NULL OR billing_source IN ('cortesia', 'plano', 'excedente', 'avulsa'));
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS billing_counted_at timestamptz;

INSERT INTO public.plans (name, kind, price, public, active, description)
SELECT 'Cortesia', 'cortesia', 0, false, true, 'Sem cobrança: para clientes antigos ou parceiros.'
WHERE NOT EXISTS (SELECT 1 FROM public.plans WHERE kind = 'cortesia');
INSERT INTO public.plans (name, kind, price, public, active, description)
SELECT 'Vaga avulsa', 'avulsa', 0, true, false, 'Paga por evento publicado. Defina o preço e ative.'
WHERE NOT EXISTS (SELECT 1 FROM public.plans WHERE kind = 'avulsa');

-- Companies that already use GiraJob keep working for free until admin chooses their plan.
INSERT INTO public.company_billing (company_id, plan_id, due_day)
SELECT c.id, (SELECT id FROM public.plans WHERE kind = 'cortesia' ORDER BY created_at LIMIT 1), least(extract(day FROM now())::int, 28)
FROM public.companies c
ON CONFLICT (company_id) DO NOTHING;
-- Events already published count as courtesy.
UPDATE public.jobs SET billing_source = 'cortesia', billing_counted_at = coalesce(published_at, created_at)
WHERE status <> 'draft' AND billing_source IS NULL;

-- Server routines (billing, cron) may change admin-only company fields.
CREATE OR REPLACE FUNCTION public.guard_company_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('girajob.trusted', true) = 'on' THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.publish_trusted IS DISTINCT FROM OLD.publish_trusted
       OR NEW.blocked IS DISTINCT FROM OLD.blocked
       OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason
       OR NEW.approval IS DISTINCT FROM OLD.approval
       OR NEW.approval_note IS DISTINCT FROM OLD.approval_note
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
      RAISE EXCEPTION 'Sem permissão';
    END IF;
    IF OLD.approval = 'recusada' THEN
      NEW.approval := 'pendente'; NEW.submitted_at := now();
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- Current terms of a company: plan with negotiated values, the monthly period it is in and what it used.
CREATE OR REPLACE FUNCTION public.billing_terms(_company uuid)
RETURNS TABLE(plan_id uuid, plan_name text, kind text, price numeric, events integer, extra_price numeric, due_day integer,
  period_start date, period_end date, used bigint, credits integer, locked_until timestamptz, billing_blocked boolean, has_plan boolean, avulsa_price numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.company_billing; p public.plans; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; ps date; av numeric;
BEGIN
  SELECT x.price INTO av FROM public.plans x WHERE x.kind = 'avulsa' AND x.active ORDER BY x.created_at LIMIT 1;
  SELECT * INTO b FROM public.company_billing WHERE company_id = _company;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'Sem plano'::text, 'nenhum'::text, 0::numeric, NULL::int, NULL::numeric, NULL::int, NULL::date, NULL::date,
      0::bigint, 0, NULL::timestamptz, false, false, av;
    RETURN;
  END IF;
  SELECT * INTO p FROM public.plans WHERE id = b.plan_id;
  ps := make_date(extract(year FROM today)::int, extract(month FROM today)::int, b.due_day);
  IF ps > today THEN ps := (ps - interval '1 month')::date; END IF;
  RETURN QUERY SELECT p.id, p.name, p.kind, coalesce(b.custom_price, p.price), coalesce(b.custom_events, p.events_per_month),
    coalesce(b.custom_extra, p.extra_event_price), b.due_day, ps, (ps + interval '1 month')::date,
    (SELECT count(*) FROM public.jobs j WHERE j.company_id = _company AND j.billing_source IN ('plano', 'excedente')
       AND (j.billing_counted_at AT TIME ZONE 'America/Sao_Paulo')::date >= ps AND (j.billing_counted_at AT TIME ZONE 'America/Sao_Paulo')::date < (ps + interval '1 month')::date),
    b.credits, b.locked_until, b.billing_blocked, true,
    CASE WHEN p.kind = 'avulsa' AND b.custom_price IS NOT NULL THEN b.custom_price ELSE av END;
END $function$;
REVOKE EXECUTE ON FUNCTION public.billing_terms(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.billing_ref(_id uuid) RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT 'GIRAJOB-' || upper(substr(_id::text, 1, 8)) $$;

-- Counts an event when a company first sends it to publish, and gives it back if GiraJob refuses it. Runs before the
-- blocked-company guard and the review gate (trigger names sort that way).
CREATE OR REPLACE FUNCTION public.jobs_billing_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE t record; staff boolean := public.has_role(auth.uid(), 'admin'::public.app_role); due date;
BEGIN
  -- Refused by GiraJob: the event does not count.
  IF TG_OP = 'UPDATE' AND NEW.approval = 'recusada' AND OLD.approval IS DISTINCT FROM 'recusada' AND NEW.billing_source IS NOT NULL THEN
    IF NEW.billing_source = 'avulsa' THEN
      UPDATE public.company_billing SET credits = credits + 1, updated_at = now() WHERE company_id = NEW.company_id;
    ELSIF NEW.billing_source = 'excedente' THEN
      UPDATE public.payments SET status = 'cancelled', updated_at = now() WHERE idempotency_key = 'excedente:' || NEW.id::text AND status = 'pending';
    END IF;
    NEW.billing_source := NULL; NEW.billing_counted_at := NULL;
    RETURN NEW;
  END IF;
  IF NOT (NEW.status IN ('published', 'paused', 'filled') AND NEW.billing_source IS NULL AND (TG_OP = 'INSERT' OR OLD.status = 'draft')) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO t FROM public.billing_terms(NEW.company_id);
  IF t.kind = 'cortesia' THEN
    NEW.billing_source := 'cortesia';
  ELSIF t.kind = 'mensal' AND t.used < coalesce(t.events, 0) THEN
    NEW.billing_source := 'plano';
  ELSIF t.kind = 'mensal' THEN
    NEW.billing_source := 'excedente';
    due := t.period_end;
    IF coalesce(t.extra_price, 0) > 0 THEN
      -- On INSERT the job row does not exist yet: the charge keeps its id in the key only.
      INSERT INTO public.payments (kind, company_id, job_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, description)
      VALUES ('excedente', NEW.company_id, CASE WHEN TG_OP = 'UPDATE' THEN NEW.id END, t.extra_price, t.extra_price, t.extra_price, 'pending',
        'excedente:' || NEW.id::text, due, 'Evento além do plano: ' || NEW.title)
      ON CONFLICT (idempotency_key) DO UPDATE SET status = 'pending', updated_at = now();
    END IF;
  ELSIF t.credits > 0 THEN
    UPDATE public.company_billing SET credits = credits - 1, updated_at = now() WHERE company_id = NEW.company_id;
    NEW.billing_source := 'avulsa';
  ELSIF staff THEN
    NEW.billing_source := 'cortesia';
  ELSIF auth.uid() IS NULL THEN
    NEW.status := 'draft';  -- a repeating series without credit waits as a draft
    RETURN NEW;
  ELSE
    RAISE EXCEPTION 'Para publicar, escolha um plano ou compre uma vaga avulsa em Financeiro.' USING DETAIL = 'sem_credito';
  END IF;
  NEW.billing_counted_at := now();
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS jobs_billing_gate ON public.jobs;
CREATE TRIGGER jobs_billing_gate BEFORE INSERT OR UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.jobs_billing_gate();

-- New monthly charge for the period a company is in, if it does not exist yet.
CREATE OR REPLACE FUNCTION public.billing_ensure_monthly(_company uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE t record; pid uuid;
BEGIN
  SELECT * INTO t FROM public.billing_terms(_company);
  IF t.kind <> 'mensal' OR coalesce(t.price, 0) <= 0 THEN RETURN NULL; END IF;
  INSERT INTO public.payments (kind, company_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, period_start, description)
  VALUES ('plano_mensal', _company, t.price, t.price, t.price, 'pending', 'mensal:' || _company::text || ':' || t.period_start::text,
    greatest(t.period_start, (SELECT (b.started_at AT TIME ZONE 'America/Sao_Paulo')::date FROM public.company_billing b WHERE b.company_id = _company)),
    t.period_start, 'Mensalidade ' || t.plan_name || ' · ' || to_char(t.period_start, 'DD/MM') || ' a ' || to_char(t.period_end - 1, 'DD/MM'))
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO pid;
  RETURN pid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.billing_ensure_monthly(uuid) FROM public, anon, authenticated;

-- Runs inside the 5-minute job (at most every 30 minutes): monthly charges, reminder 5 days before, block 5 days after.
CREATE OR REPLACE FUNCTION public.process_billing()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c record; p record; last timestamptz; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; made int := 0; reminded int := 0; blocked int := 0;
BEGIN
  SELECT (value #>> '{}')::timestamptz INTO last FROM public.platform_settings WHERE key = 'billing_last_run';
  IF last IS NOT NULL AND last > now() - interval '30 minutes' THEN RETURN jsonb_build_object('skipped', true); END IF;
  INSERT INTO public.platform_settings (key, value) VALUES ('billing_last_run', to_jsonb(now()::text))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  PERFORM set_config('girajob.trusted', 'on', true);

  FOR c IN SELECT b.company_id FROM public.company_billing b JOIN public.plans pl ON pl.id = b.plan_id WHERE pl.kind = 'mensal' LOOP
    IF public.billing_ensure_monthly(c.company_id) IS NOT NULL THEN made := made + 1; END IF;
  END LOOP;

  FOR p IN SELECT x.id, x.company_id, x.due_date, coalesce(nullif(x.total_charge, 0), x.gross_amount) AS amount, co.owner_id
             FROM public.payments x JOIN public.companies co ON co.id = x.company_id
            WHERE x.kind IN ('plano_mensal', 'excedente') AND x.status = 'pending' AND x.reminded_at IS NULL
              AND x.due_date IS NOT NULL AND x.due_date - 5 <= today AND x.due_date >= today LOOP
    UPDATE public.payments SET reminded_at = now() WHERE id = p.id;
    IF p.owner_id IS NOT NULL THEN
      PERFORM public.notify(p.owner_id, 'Pagamento da GiraJob vence em breve',
        'R$ ' || replace(to_char(p.amount, 'FM999999990.00'), '.', ',') || ' vence em ' || to_char(p.due_date, 'DD/MM') || '. Pague pelo Pix em Financeiro.',
        '/contratante/financeiro', NULL, false, '{}'::jsonb);
    END IF;
    reminded := reminded + 1;
  END LOOP;

  FOR c IN SELECT DISTINCT x.company_id, co.owner_id FROM public.payments x JOIN public.companies co ON co.id = x.company_id
            WHERE x.kind IN ('plano_mensal', 'excedente') AND x.status = 'pending' AND x.due_date IS NOT NULL AND x.due_date + 5 <= today
              AND NOT co.blocked LOOP
    UPDATE public.companies SET blocked = true, blocked_reason = 'Pagamento em atraso com a GiraJob' WHERE id = c.company_id;
    UPDATE public.company_billing SET billing_blocked = true, updated_at = now() WHERE company_id = c.company_id;
    IF c.owner_id IS NOT NULL THEN
      PERFORM public.notify(c.owner_id, 'Sistema bloqueado por atraso', 'Há um pagamento com a GiraJob vencido há mais de 5 dias. Pague em Financeiro para liberar.',
        '/contratante/financeiro', NULL, true, '{}'::jsonb);
    END IF;
    blocked := blocked + 1;
  END LOOP;
  PERFORM set_config('girajob.trusted', 'off', true);
  RETURN jsonb_build_object('created', made, 'reminded', reminded, 'blocked', blocked);
END $function$;
REVOKE EXECUTE ON FUNCTION public.process_billing() FROM public, anon, authenticated;

-- Company: what it is on, what it used, what is open, and the plans it may choose.
CREATE OR REPLACE FUNCTION public.company_plan_status(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE t record; pix text;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO t FROM public.billing_terms(_company);
  SELECT value #>> '{}' INTO pix FROM public.platform_settings WHERE key = 'pix_key';
  RETURN jsonb_build_object(
    'plan_id', t.plan_id, 'plan_name', t.plan_name, 'kind', t.kind, 'price', t.price, 'events', t.events, 'extra_price', t.extra_price,
    'due_day', t.due_day, 'period_start', t.period_start, 'period_end', t.period_end, 'used', t.used, 'credits', t.credits,
    'locked_until', t.locked_until, 'billing_blocked', t.billing_blocked, 'avulsa_price', t.avulsa_price, 'pix_key', pix,
    'open', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'description', x.description,
        'amount', coalesce(nullif(x.total_charge, 0), x.gross_amount), 'due_date', x.due_date, 'reported_at', x.reported_at,
        'reference', public.billing_ref(x.id)) ORDER BY x.due_date NULLS FIRST)
      FROM public.payments x WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') AND x.status = 'pending'), '[]'::jsonb),
    'plans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind, 'price', p.price,
        'events', p.events_per_month, 'extra_price', p.extra_event_price, 'min_months', p.min_months, 'description', p.description) ORDER BY p.price)
      FROM public.plans p WHERE p.public AND p.active AND p.kind = 'mensal'), '[]'::jsonb));
END $function$;
REVOKE EXECUTE ON FUNCTION public.company_plan_status(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_plan_status(uuid) TO authenticated;

-- Company buys single events; credits arrive when GiraJob confirms the Pix.
CREATE OR REPLACE FUNCTION public.buy_single_events(_company uuid, _qty integer DEFAULT 1)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE t record; pid uuid; total numeric;
BEGIN
  IF NOT (public.company_can(_company, 'financeiro') OR public.company_can(_company, 'vagas')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _qty IS NULL OR _qty < 1 OR _qty > 50 THEN RAISE EXCEPTION 'Escolha de 1 a 50 vagas'; END IF;
  SELECT * INTO t FROM public.billing_terms(_company);
  IF t.avulsa_price IS NULL OR t.avulsa_price <= 0 THEN RAISE EXCEPTION 'A venda de vaga avulsa ainda não está disponível. Fale com a GiraJob.'; END IF;
  IF (SELECT count(*) FROM public.payments WHERE company_id = _company AND kind = 'vaga_avulsa' AND status = 'pending') >= 3 THEN
    RAISE EXCEPTION 'Você já tem compras esperando pagamento. Pague ou cancele antes de criar outra.';
  END IF;
  total := round(t.avulsa_price * _qty, 2);
  INSERT INTO public.payments (kind, company_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, quantity, description)
  VALUES ('vaga_avulsa', _company, total, total, total, 'pending', 'avulsa:' || gen_random_uuid()::text, (now() AT TIME ZONE 'America/Sao_Paulo')::date, _qty,
    CASE WHEN _qty = 1 THEN '1 vaga avulsa' ELSE _qty || ' vagas avulsas' END)
  RETURNING id INTO pid;
  RETURN pid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.buy_single_events(uuid, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.buy_single_events(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_single_events(_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE x public.payments;
BEGIN
  SELECT * INTO x FROM public.payments WHERE id = _payment AND kind = 'vaga_avulsa' FOR UPDATE;
  IF NOT FOUND OR NOT (public.company_can(x.company_id, 'financeiro') OR public.company_can(x.company_id, 'vagas')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'Esta compra não pode mais ser cancelada'; END IF;
  UPDATE public.payments SET status = 'cancelled', updated_at = now() WHERE id = x.id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.cancel_single_events(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cancel_single_events(uuid) TO authenticated;

-- "Já paguei": tells GiraJob to check the Pix.
CREATE OR REPLACE FUNCTION public.report_billing_paid(_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE x public.payments; a record; cname text;
BEGIN
  SELECT * INTO x FROM public.payments WHERE id = _payment AND kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') FOR UPDATE;
  IF NOT FOUND OR NOT public.company_can(x.company_id, 'financeiro') AND NOT public.company_can(x.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'Esta cobrança já foi resolvida'; END IF;
  UPDATE public.payments SET reported_at = now(), updated_at = now() WHERE id = x.id;
  SELECT name INTO cname FROM public.companies WHERE id = x.company_id;
  FOR a IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    PERFORM public.notify(a.user_id, 'Empresa informou pagamento', cname || ': ' || coalesce(x.description, 'cobrança') || ' · ' || public.billing_ref(x.id),
      '/admin/cobrancas', NULL, false, jsonb_build_object('payment_id', x.id));
  END LOOP;
END $function$;
REVOKE EXECUTE ON FUNCTION public.report_billing_paid(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.report_billing_paid(uuid) TO authenticated;

-- Company changes its own plan among the public ones. During the minimum period it may only move to a pricier plan.
CREATE OR REPLACE FUNCTION public.choose_plan(_company uuid, _plan uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.plans; t record; day int := least(extract(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::int, 28);
BEGIN
  IF NOT public.owns_company(_company) THEN RAISE EXCEPTION 'Só o responsável pela empresa troca o plano'; END IF;
  SELECT * INTO p FROM public.plans WHERE id = _plan AND public AND active AND kind = 'mensal';
  IF NOT FOUND THEN RAISE EXCEPTION 'Plano não disponível'; END IF;
  SELECT * INTO t FROM public.billing_terms(_company);
  IF t.plan_id = p.id THEN RAISE EXCEPTION 'Este já é o seu plano'; END IF;
  IF t.locked_until IS NOT NULL AND t.locked_until > now() AND t.kind = 'mensal' AND p.price < t.price THEN
    RAISE EXCEPTION 'Seu plano tem fidelidade até %. Até lá você pode subir de plano, mas não descer.', to_char(t.locked_until AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY');
  END IF;
  INSERT INTO public.company_billing (company_id, plan_id, due_day, started_at, locked_until, updated_by)
  VALUES (_company, p.id, day, now(), CASE WHEN p.min_months > 0 THEN now() + make_interval(months => p.min_months) END, auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, custom_price = NULL, custom_events = NULL, custom_extra = NULL,
    due_day = EXCLUDED.due_day, started_at = now(), locked_until = EXCLUDED.locked_until, updated_at = now(), updated_by = auth.uid();
  PERFORM public.billing_ensure_monthly(_company);
  PERFORM public.write_audit('plan_chosen', 'company', _company, jsonb_build_object('plan', p.id));
END $function$;
REVOKE EXECUTE ON FUNCTION public.choose_plan(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.choose_plan(uuid, uuid) TO authenticated;

-- Admin (or the seller of that company): plan with negotiated values and due day.
CREATE OR REPLACE FUNCTION public.admin_set_company_plan(_company uuid, _plan uuid, _custom_price numeric DEFAULT NULL, _custom_events integer DEFAULT NULL,
  _custom_extra numeric DEFAULT NULL, _due_day integer DEFAULT NULL, _min_months integer DEFAULT NULL, _charge_now boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.plans; months int; day int;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role)
          OR (public.has_role(auth.uid(), 'seller'::public.app_role) AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _company AND c.seller_id = auth.uid()))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  SELECT * INTO p FROM public.plans WHERE id = _plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plano não encontrado ou inativo'; END IF;
  day := coalesce(_due_day, least(extract(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::int, 28));
  IF day < 1 OR day > 28 THEN RAISE EXCEPTION 'Escolha um dia de vencimento de 1 a 28'; END IF;
  months := coalesce(_min_months, p.min_months);
  INSERT INTO public.company_billing (company_id, plan_id, custom_price, custom_events, custom_extra, due_day, started_at, locked_until, updated_by)
  VALUES (_company, p.id, _custom_price, _custom_events, _custom_extra, day, now(), CASE WHEN months > 0 THEN now() + make_interval(months => months) END, auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, custom_price = EXCLUDED.custom_price, custom_events = EXCLUDED.custom_events,
    custom_extra = EXCLUDED.custom_extra, due_day = EXCLUDED.due_day, started_at = now(), locked_until = EXCLUDED.locked_until, updated_at = now(), updated_by = auth.uid();
  IF _charge_now THEN PERFORM public.billing_ensure_monthly(_company); END IF;
  PERFORM public.write_audit('plan_set', 'company', _company, jsonb_build_object('plan', p.id, 'price', _custom_price, 'events', _custom_events, 'extra', _custom_extra, 'due_day', day));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_set_company_plan(uuid, uuid, numeric, integer, numeric, integer, integer, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_company_plan(uuid, uuid, numeric, integer, numeric, integer, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_plans()
RETURNS TABLE(id uuid, name text, kind text, price numeric, events_per_month integer, extra_event_price numeric, min_months integer,
  public boolean, active boolean, description text, companies bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'seller'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT p.id, p.name, p.kind, p.price, p.events_per_month, p.extra_event_price, p.min_months, p.public, p.active, p.description,
    (SELECT count(*) FROM public.company_billing b WHERE b.plan_id = p.id)
  FROM public.plans p ORDER BY p.active DESC, p.kind, p.price;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_plans() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_plan(_id uuid, _data jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE rid uuid := _id; k text := _data->>'kind';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF k NOT IN ('mensal', 'avulsa', 'cortesia') THEN RAISE EXCEPTION 'Tipo de plano inválido'; END IF;
  IF k = 'mensal' AND coalesce((_data->>'events_per_month')::int, 0) < 1 THEN RAISE EXCEPTION 'Informe quantos eventos por mês'; END IF;
  IF rid IS NULL THEN
    INSERT INTO public.plans (name, kind, price, events_per_month, extra_event_price, min_months, public, active, description)
    VALUES (btrim(_data->>'name'), k, coalesce((_data->>'price')::numeric, 0), CASE WHEN k = 'mensal' THEN (_data->>'events_per_month')::int END,
      CASE WHEN k = 'mensal' THEN (_data->>'extra_event_price')::numeric END, coalesce((_data->>'min_months')::int, 0),
      coalesce((_data->>'public')::boolean, false), coalesce((_data->>'active')::boolean, true), nullif(btrim(coalesce(_data->>'description', '')), ''))
    RETURNING id INTO rid;
  ELSE
    UPDATE public.plans SET name = btrim(_data->>'name'), kind = k, price = coalesce((_data->>'price')::numeric, 0),
      events_per_month = CASE WHEN k = 'mensal' THEN (_data->>'events_per_month')::int END,
      extra_event_price = CASE WHEN k = 'mensal' THEN (_data->>'extra_event_price')::numeric END,
      min_months = coalesce((_data->>'min_months')::int, 0), public = coalesce((_data->>'public')::boolean, false),
      active = coalesce((_data->>'active')::boolean, true), description = nullif(btrim(coalesce(_data->>'description', '')), '')
    WHERE id = rid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Plano não encontrado'; END IF;
  END IF;
  PERFORM public.write_audit('plan_saved', 'plan', rid, _data);
  RETURN rid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_save_plan(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_plan(uuid, jsonb) TO authenticated;

-- Admin list of company charges: reported by the company, open, overdue or paid.
CREATE OR REPLACE FUNCTION public.admin_billing(_status text DEFAULT NULL)
RETURNS TABLE(id uuid, company_id uuid, company text, kind text, description text, amount numeric, due_date date, status text,
  reported_at timestamptz, paid_at timestamptz, reference text, overdue boolean, plan_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  PERFORM public.process_billing();
  RETURN QUERY
  SELECT x.id, x.company_id, c.name, x.kind, x.description, coalesce(nullif(x.total_charge, 0), x.gross_amount), x.due_date, x.status,
    x.reported_at, x.paid_at, public.billing_ref(x.id),
    x.status = 'pending' AND x.due_date IS NOT NULL AND x.due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date,
    (SELECT pl.name FROM public.company_billing b JOIN public.plans pl ON pl.id = b.plan_id WHERE b.company_id = x.company_id)
  FROM public.payments x JOIN public.companies c ON c.id = x.company_id
  WHERE x.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente')
    AND (_status IS NULL
      OR (_status = 'informadas' AND x.status = 'pending' AND x.reported_at IS NOT NULL)
      OR (_status = 'abertas' AND x.status = 'pending')
      OR (_status = 'vencidas' AND x.status = 'pending' AND x.due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
      OR (_status = 'pagas' AND x.status = 'paid'))
  ORDER BY (x.reported_at IS NOT NULL AND x.status = 'pending') DESC, x.due_date NULLS LAST, x.created_at DESC
  LIMIT 500;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_billing(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_billing(text) TO authenticated;

-- Admin confirms the Pix: credits for single events, unblock when nothing else is overdue, seller commission on plans.
CREATE OR REPLACE FUNCTION public.admin_mark_billing_paid(_payment uuid, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE x public.payments; c public.companies; s public.seller_settings; amount numeric;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO x FROM public.payments WHERE id = _payment AND kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'Esta cobrança já foi resolvida'; END IF;
  amount := coalesce(nullif(x.total_charge, 0), x.gross_amount);
  UPDATE public.payments SET status = 'paid', paid_at = now(), paid_method = 'pix', paid_by = auth.uid(), paid_marked_at = now(),
    paid_note = nullif(left(btrim(coalesce(_note, '')), 200), ''), updated_at = now() WHERE id = x.id;
  IF x.kind = 'vaga_avulsa' THEN
    INSERT INTO public.company_billing (company_id, plan_id, credits)
    VALUES (x.company_id, (SELECT id FROM public.plans WHERE kind = 'avulsa' ORDER BY created_at LIMIT 1), coalesce(x.quantity, 1))
    ON CONFLICT (company_id) DO UPDATE SET credits = public.company_billing.credits + coalesce(x.quantity, 1), updated_at = now();
  END IF;
  SELECT * INTO c FROM public.companies WHERE id = x.company_id;
  IF EXISTS (SELECT 1 FROM public.company_billing b WHERE b.company_id = c.id AND b.billing_blocked)
     AND NOT EXISTS (SELECT 1 FROM public.payments y WHERE y.company_id = c.id AND y.kind IN ('plano_mensal', 'excedente') AND y.status = 'pending'
                       AND y.due_date + 5 <= (now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN
    UPDATE public.companies SET blocked = false, blocked_reason = NULL WHERE id = c.id;
    UPDATE public.company_billing SET billing_blocked = false, updated_at = now() WHERE company_id = c.id;
  END IF;
  -- Seller commission on what the company pays for its plan.
  IF x.kind IN ('plano_mensal', 'excedente') AND c.seller_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = c.seller_id AND r.role = 'seller') THEN
    SELECT * INTO s FROM public.seller_settings WHERE seller_id = c.seller_id;
    IF coalesce(s.active, true) AND (s.seller_id IS NULL AND now() <= c.created_at + interval '12 months'
         OR s.seller_id IS NOT NULL AND (s.months IS NULL OR now() <= c.created_at + make_interval(months => s.months))) THEN
      INSERT INTO public.seller_commissions (seller_id, kind, payment_id, company_id, base_amount, pct, amount, earned_at)
      VALUES (c.seller_id, 'mensalidade', x.id, c.id, amount, coalesce(s.company_pct, 20), round(amount * coalesce(s.company_pct, 20) / 100, 2), now())
      ON CONFLICT (payment_id, kind) DO NOTHING;
    END IF;
  END IF;
  IF c.owner_id IS NOT NULL THEN
    PERFORM public.notify(c.owner_id, 'Pagamento confirmado',
      CASE WHEN x.kind = 'vaga_avulsa' THEN 'Suas vagas avulsas já estão liberadas para publicar.' ELSE 'Recebemos o pagamento de ' || coalesce(x.description, 'sua cobrança') || '. Obrigado!' END,
      CASE WHEN x.kind = 'vaga_avulsa' THEN '/contratante/vagas/nova' ELSE '/contratante/financeiro' END, NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit('billing_paid', 'payment', x.id, jsonb_build_object('amount', amount, 'kind', x.kind));
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_mark_billing_paid(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_billing_paid(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_cancel_billing(_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.payments SET status = 'cancelled', updated_at = now() WHERE id = _payment AND kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada ou já resolvida'; END IF;
  PERFORM public.write_audit('billing_cancelled', 'payment', _payment, '{}'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_billing(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_billing(uuid) TO authenticated;

-- Plan of each company for the admin client list.
CREATE OR REPLACE FUNCTION public.admin_company_plans()
RETURNS TABLE(company_id uuid, plan_id uuid, plan_name text, kind text, price numeric, events integer, extra_price numeric, due_day integer,
  credits integer, locked_until timestamptz, custom boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT b.company_id, p.id, p.name, p.kind, coalesce(b.custom_price, p.price), coalesce(b.custom_events, p.events_per_month),
    coalesce(b.custom_extra, p.extra_event_price), b.due_day, b.credits, b.locked_until,
    b.custom_price IS NOT NULL OR b.custom_events IS NOT NULL OR b.custom_extra IS NOT NULL
  FROM public.company_billing b JOIN public.plans p ON p.id = b.plan_id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_company_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_company_plans() TO authenticated;

-- The 5-minute job also runs billing (every 30 minutes at most).
CREATE OR REPLACE FUNCTION public.process_presence_and_waitlist(_now timestamp with time zone DEFAULT now(), _job uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b record; w record; hours numeric; deadline timestamptz; opened int := 0; released int := 0; expired int := 0; called int := 0;
BEGIN
  hours := public.setting_number('confirmacao_horas_antes', 12);
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.role_label, j.title
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    deadline := b.starts_at - make_interval(secs => (hours * 3600)::double precision);
    IF deadline <= _now THEN
      -- Hired after the deadline window had already started: the hire itself is the confirmation.
      UPDATE public.bookings SET confirmed_at = _now WHERE id = b.id;
    ELSE
      UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Confirme sua presença',
        b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
        '/profissional/confirmar/' || b.id, 'confirmar_presenca', false,
        jsonb_build_object('cargo', coalesce(b.role_label, b.title), 'evento', b.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
      opened := opened + 1;
    END IF;
  END LOOP;

  FOR b IN SELECT k.id FROM public.bookings k
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now
              AND (_job IS NULL OR k.job_id = _job) LOOP
    PERFORM public.release_booking_internal(b.id, 'sem_resposta', _now);
    released := released + 1;
  END LOOP;

  FOR w IN SELECT x.id, x.job_id, x.job_role_id, x.professional_id, x.application_id FROM public.waitlist x
            WHERE x.status = 'chamado' AND x.expires_at <= _now AND (_job IS NULL OR x.job_id = _job)
            ORDER BY x.position FOR UPDATE LOOP
    UPDATE public.waitlist SET status = 'expirou' WHERE id = w.id;
    -- Off the queue, the application counts for the day again: it cannot coexist with another job that day.
    IF public.application_day_conflict(w.professional_id, w.job_id, w.application_id) IS NOT NULL THEN
      UPDATE public.applications SET status = 'withdrawn' WHERE id = w.application_id AND status IN ('applied','in_review','approved');
    END IF;
    expired := expired + 1;
  END LOOP;
  FOR w IN SELECT DISTINCT x.job_id, x.job_role_id FROM public.waitlist x
            WHERE x.status = 'expirou' AND x.updated_at >= now() - interval '1 minute' AND (_job IS NULL OR x.job_id = _job) LOOP
    called := called + public.call_waitlist_internal(w.job_id, w.job_role_id, _now);
  END LOOP;
  PERFORM public.process_late_checkins(_now, _job);
  PERFORM public.process_review_prompts(_now, _job);
  IF _job IS NULL THEN PERFORM public.process_billing(); END IF;
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;

-- Financeiro lists plan, single-event and over-plan charges with the rest owed to GiraJob.
CREATE OR REPLACE FUNCTION public.company_finance(_company uuid, _month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m0 timestamptz; m1 timestamptz; events jsonb; charges jsonb; plans jsonb;
BEGIN
  IF NOT (public.company_can(_company, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  m0 := (date_trunc('month', _month)::timestamp) AT TIME ZONE 'America/Sao_Paulo';
  m1 := ((date_trunc('month', _month) + interval '1 month')::timestamp) AT TIME ZONE 'America/Sao_Paulo';

  WITH people AS (
    SELECT b.job_id, b.id,
      coalesce(b.pay_amount, j.pay_amount) + coalesce((SELECT sum(x.amount) FROM public.booking_bonuses x WHERE x.booking_id = b.id), 0) AS cost,
      EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid') AS paid,
      coalesce((SELECT sum(p.contractor_fee_amount) FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service'), 0) AS fee
    FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
    WHERE j.company_id = _company AND j.starts_at >= m0 AND j.starts_at < m1
      AND b.status <> 'cancelled' AND (b.checked_in_at IS NOT NULL OR j.ends_at > now())
  ), ev AS (
    SELECT j.id, j.title, j.starts_at, j.ends_at, j.payer::text AS payer, j.ends_at < now() AS finished,
      count(p.id) AS people, coalesce(sum(p.cost), 0) AS cost,
      coalesce(sum(p.cost) FILTER (WHERE p.paid), 0) AS paid,
      coalesce(sum(p.fee), 0) AS fee,
      d.id AS deposit_id, d.status AS deposit_status, coalesce(nullif(d.total_charge, 0), d.gross_amount) AS deposit_total
    FROM public.jobs j
    LEFT JOIN people p ON p.job_id = j.id
    LEFT JOIN public.payments d ON d.idempotency_key = 'payout:' || j.id::text AND d.kind = 'payout_deposit'
    WHERE j.company_id = _company AND j.status <> 'draft' AND j.starts_at >= m0 AND j.starts_at < m1
    GROUP BY j.id, d.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'job_id', id, 'title', title, 'starts_at', starts_at, 'payer', payer, 'finished', finished, 'people', people,
      'cost', cost, 'paid', CASE WHEN payer = 'girajob' THEN CASE WHEN deposit_status = 'paid' THEN cost ELSE 0 END ELSE paid END,
      'fee', fee, 'deposit_id', deposit_id, 'deposit_status', deposit_status, 'deposit_total', deposit_total)
      ORDER BY starts_at), '[]'::jsonb)
    INTO events FROM ev;

  -- Everything owed to GiraJob, open first, plus what was paid this month.
  SELECT coalesce(jsonb_agg(c ORDER BY (c->>'status') = 'paid', c->>'date'), '[]'::jsonb) INTO charges FROM (
    SELECT jsonb_build_object('id', d.id, 'kind', 'deposito', 'job_id', j.id, 'title', j.title, 'date', j.starts_at,
        'amount', coalesce(nullif(d.total_charge, 0), d.gross_amount), 'status', d.status, 'paid_at', d.paid_at) AS c
      FROM public.payments d LEFT JOIN public.jobs j ON 'payout:' || j.id::text = d.idempotency_key
     WHERE d.company_id = _company AND d.kind = 'payout_deposit'
       AND (d.status <> 'paid' OR (d.paid_at >= m0 AND d.paid_at < m1) OR (j.starts_at >= m0 AND j.starts_at < m1))
    UNION ALL
    SELECT jsonb_build_object('id', x.id, 'kind', x.kind, 'job_id', x.job_id, 'title', x.description, 'date', x.due_date,
        'amount', coalesce(nullif(x.total_charge, 0), x.gross_amount), 'status', x.status, 'paid_at', x.paid_at)
      FROM public.payments x
     WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') AND x.status IN ('pending', 'paid')
       AND (x.status = 'pending' OR (x.paid_at >= m0 AND x.paid_at < m1))
    UNION ALL
    SELECT jsonb_build_object('id', j.id, 'kind', 'taxa', 'job_id', j.id, 'title', j.title, 'date', j.starts_at,
        'amount', sum(p.contractor_fee_amount), 'status', 'pending', 'paid_at', NULL)
      FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id JOIN public.jobs j ON j.id = b.job_id
     WHERE p.company_id = _company AND p.kind = 'service' AND p.contractor_fee_amount > 0 AND j.payer = 'company'
       AND j.starts_at >= m0 AND j.starts_at < m1
     GROUP BY j.id
  ) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'plan', s.plan, 'status', s.status, 'amount', s.amount,
      'current_period_end', s.current_period_end) ORDER BY s.created_at DESC), '[]'::jsonb)
    INTO plans FROM public.subscriptions s WHERE s.company_id = _company;

  RETURN jsonb_build_object('events', events, 'charges', charges, 'plans', plans);
END $function$;

-- Portal home: GiraJob charges due in 5 days or less.
CREATE OR REPLACE FUNCTION public.company_attention(_company uuid)
 RETURNS TABLE(key text, total bigint, jobs bigint, job_id uuid, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE vagas boolean; gate boolean; money boolean; occ boolean;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  vagas := public.company_can(_company, 'vagas');
  gate := vagas OR public.company_can(_company, 'portaria');
  money := public.company_can(_company, 'financeiro');
  occ := public.company_can(_company, 'ocorrencias');

  IF gate THEN
    -- Confirmed people who have not entered 15 minutes after their start, while the event is on.
    RETURN QUERY SELECT 'atrasados'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.checked_in_at IS NULL
        AND b.starts_at + interval '15 minutes' < now() AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF vagas THEN
    RETURN QUERY SELECT 'sem_confirmar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.checked_in_at IS NULL
        AND b.starts_at > now() AND b.starts_at < now() + interval '48 hours'
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'candidatos_novos'::text, count(*), count(DISTINCT a.job_id), (array_agg(a.job_id ORDER BY j.starts_at))[1], NULL::numeric
      FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
      WHERE j.company_id = _company AND a.status = 'applied' AND j.status IN ('published', 'filled') AND j.starts_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'vagas_sobrando'::text, count(*), count(*), (array_agg(x.id ORDER BY x.starts_at))[1], sum(x.missing)::numeric
      FROM (SELECT j.id, j.starts_at, j.positions - (SELECT count(*) FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled') AS missing
              FROM public.jobs j
             WHERE j.company_id = _company AND j.status = 'published' AND j.starts_at > now() AND j.starts_at < now() + interval '72 hours') x
      WHERE x.missing > 0
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'recusadas'::text, count(*), count(*), (array_agg(j.id ORDER BY j.reviewed_at DESC))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'recusada' AND j.ends_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'em_analise'::text, count(*), count(*), (array_agg(j.id ORDER BY j.submitted_at))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF money THEN
    RETURN QUERY SELECT 'nao_recebi'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY p.not_received_at))[1], sum(p.gross_amount)
      FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
      WHERE p.company_id = _company AND p.kind = 'service' AND p.dispute_status = 'aberta'
      HAVING count(*) > 0;
    -- People who worked at a finished event the company pays itself and who are not marked as paid yet.
    RETURN QUERY SELECT 'a_pagar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY j.ends_at))[1],
        sum(coalesce(b.pay_amount, j.pay_amount))
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND j.payer = 'company' AND j.ends_at < now()
        AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid')
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'cobranca_girajob'::text, count(*), count(*), NULL::uuid, sum(coalesce(nullif(x.total_charge, 0), x.gross_amount))
      FROM public.payments x
      WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'excedente', 'vaga_avulsa') AND x.status = 'pending' AND x.reported_at IS NULL
        AND (x.kind = 'vaga_avulsa' OR x.due_date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date + 5)
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'deposito_girajob'::text, count(*), count(*), NULL::uuid, sum(coalesce(nullif(p.total_charge, 0), p.gross_amount))
      FROM public.payments p
      WHERE p.company_id = _company AND p.kind = 'payout_deposit' AND p.status = 'pending'
      HAVING count(*) > 0;
  END IF;

  IF occ THEN
    RETURN QUERY SELECT 'ocorrencias'::text, count(*), count(DISTINCT i.job_id), (array_agg(i.job_id ORDER BY i.created_at))[1], NULL::numeric
      FROM public.incidents i
      WHERE i.company_id = _company AND i.against = 'empresa' AND i.kind = 'ocorrencia' AND i.status = 'aguarda_resposta' AND i.replied_at IS NULL
      HAVING count(*) > 0;
  END IF;
END $function$;
