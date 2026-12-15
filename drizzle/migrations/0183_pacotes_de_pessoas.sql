-- Pacotes de pessoas: the company buys a balance of people (paid before, by Pix) and each person who ENTERS an event uses
-- one (a person counts once per hire, also in multi-day events; no-shows never count). Nothing ever blocks the event:
-- beyond the balance people are still taken and, after the event, the company is charged for them at the lowest price
-- (the per-person price of its last package, or the package that covers them if cheaper; the rest of such a package becomes
-- balance). Buying a package first settles the people still open. Balance never returns money, lasts 12 months after the
-- payment, and the company is warned 60 days before it ends, at 80% used and when it runs out.
-- Turned on by platform_settings 'cobranca_pacotes' (admin switch). Companies on a monthly plan or courtesy keep their rules.

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_kind_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_kind_check CHECK (kind = ANY (ARRAY['service', 'subscription', 'payout_deposit',
  'plano_mensal', 'vaga_avulsa', 'excedente', 'pacote_pessoas', 'pessoas_extras']::text[]));
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_billing_source_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_billing_source_check
  CHECK (billing_source IS NULL OR billing_source = ANY (ARRAY['cortesia', 'plano', 'excedente', 'avulsa', 'pacote']::text[]));

INSERT INTO public.platform_settings (key, value) VALUES ('cobranca_pacotes', 'false'::jsonb), ('pessoa_sem_pacote_preco', '7.9'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.person_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  people integer NOT NULL CHECK (people BETWEEN 1 AND 100000),
  price numeric(12,2) NOT NULL CHECK (price > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.person_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_packages FROM anon, authenticated;
INSERT INTO public.person_packages (name, people, price)
SELECT * FROM (VALUES ('30 pessoas', 30, 179), ('100 pessoas', 100, 449), ('500 pessoas', 500, 1790),
                      ('1.000 pessoas', 1000, 2990), ('2.000 pessoas', 2000, 4990)) v(n, p, pr)
WHERE NOT EXISTS (SELECT 1 FROM public.person_packages);

CREATE TABLE IF NOT EXISTS public.company_credit_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  package_id uuid REFERENCES public.person_packages(id),
  payment_id uuid REFERENCES public.payments(id),
  people integer NOT NULL CHECK (people >= 0),
  remaining integer NOT NULL CHECK (remaining >= 0),
  unit_price numeric(12,4) NOT NULL DEFAULT 0,
  source text NOT NULL CHECK (source IN ('pacote', 'sobra', 'cortesia')),
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando', 'ativo', 'vencido', 'cancelado')),
  absorbed integer NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  expires_at timestamptz,
  warned_expiry_at timestamptz
);
CREATE INDEX IF NOT EXISTS company_credit_lots_company ON public.company_credit_lots(company_id, status, expires_at);
ALTER TABLE public.company_credit_lots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_credit_lots FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.company_credit_usage (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  lot_id uuid REFERENCES public.company_credit_lots(id),
  unit_price numeric(12,4) NOT NULL DEFAULT 0,
  used_at timestamptz NOT NULL DEFAULT now(),
  charge_id uuid REFERENCES public.payments(id)
);
CREATE INDEX IF NOT EXISTS company_credit_usage_extras ON public.company_credit_usage(job_id) WHERE lot_id IS NULL AND charge_id IS NULL;
ALTER TABLE public.company_credit_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_credit_usage FROM anon, authenticated;

-- What an extras charge covers (for "the lowest price": a package can cover them and leave the rest as balance).
CREATE TABLE IF NOT EXISTS public.person_extra_charges (
  payment_id uuid PRIMARY KEY REFERENCES public.payments(id) ON DELETE CASCADE,
  company_id uuid NOT NULL,
  job_id uuid NOT NULL,
  people integer NOT NULL,
  package_id uuid REFERENCES public.person_packages(id),
  leftover integer NOT NULL DEFAULT 0
);
ALTER TABLE public.person_extra_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_extra_charges FROM anon, authenticated;

-- Balance warnings already sent (cleared by the next purchase).
CREATE TABLE IF NOT EXISTS public.company_credit_alerts (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  low_at timestamptz,
  out_at timestamptz
);
ALTER TABLE public.company_credit_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_credit_alerts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.packages_on()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT (value #>> '{}')::boolean FROM public.platform_settings WHERE key = 'cobranca_pacotes'), false);
$$;

-- This company pays by packages: the switch is on and it has no monthly plan or courtesy.
CREATE OR REPLACE FUNCTION public.company_uses_packages(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.packages_on() AND coalesce((SELECT t.kind NOT IN ('mensal', 'cortesia') FROM public.billing_terms(_company) t), true);
$$;

CREATE OR REPLACE FUNCTION public.person_extra_price(_company uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT round(l.unit_price, 2) FROM public.company_credit_lots l
      WHERE l.company_id = _company AND l.source = 'pacote' AND l.status IN ('ativo', 'vencido') AND l.unit_price > 0
      ORDER BY l.activated_at DESC NULLS LAST LIMIT 1),
    (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'), 7.9);
$$;

CREATE OR REPLACE FUNCTION public.company_balance(_company uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(remaining), 0)::int FROM public.company_credit_lots
   WHERE company_id = _company AND status = 'ativo' AND (expires_at IS NULL OR expires_at > now());
$$;

-- Each person who enters uses one from the balance (oldest to expire first), or becomes an extra to charge after the event.
CREATE OR REPLACE FUNCTION public.bookings_use_credit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; lot public.company_credit_lots; total int; left_ int; owner uuid; price numeric;
BEGIN
  IF NEW.checked_in_at IS NULL OR (TG_OP = 'UPDATE' AND OLD.checked_in_at IS NOT NULL) THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.company_credit_usage WHERE booking_id = NEW.id) THEN RETURN NEW; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id;
  IF coalesce(j.is_demo, false) OR NOT public.company_uses_packages(NEW.company_id) THEN RETURN NEW; END IF;
  SELECT * INTO lot FROM public.company_credit_lots
   WHERE company_id = NEW.company_id AND status = 'ativo' AND remaining > 0 AND (expires_at IS NULL OR expires_at > now())
   ORDER BY expires_at NULLS LAST, created_at LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    UPDATE public.company_credit_lots SET remaining = remaining - 1 WHERE id = lot.id;
    INSERT INTO public.company_credit_usage (booking_id, company_id, job_id, lot_id, unit_price) VALUES (NEW.id, NEW.company_id, NEW.job_id, lot.id, lot.unit_price);
  ELSE
    INSERT INTO public.company_credit_usage (booking_id, company_id, job_id, lot_id, unit_price)
    VALUES (NEW.id, NEW.company_id, NEW.job_id, NULL, public.person_extra_price(NEW.company_id));
  END IF;
  -- Warnings: 80% of the active balance used, and the balance ran out (once until the next purchase).
  SELECT coalesce(sum(people), 0), coalesce(sum(remaining), 0) INTO total, left_ FROM public.company_credit_lots
   WHERE company_id = NEW.company_id AND status = 'ativo' AND (expires_at IS NULL OR expires_at > now());
  SELECT owner_id INTO owner FROM public.companies WHERE id = NEW.company_id;
  IF owner IS NOT NULL AND total > 0 THEN
    INSERT INTO public.company_credit_alerts (company_id) VALUES (NEW.company_id) ON CONFLICT (company_id) DO NOTHING;
    IF left_ = 0 AND NOT EXISTS (SELECT 1 FROM public.company_credit_alerts WHERE company_id = NEW.company_id AND out_at IS NOT NULL) THEN
      price := public.person_extra_price(NEW.company_id);
      PERFORM public.notify(owner, 'Seu saldo de pessoas acabou',
        'O evento continua normalmente. Cada pessoa a mais será cobrada depois do evento, a R$ ' || replace(to_char(price, 'FM999990.00'), '.', ',')
          || '. Se preferir, compre um pacote agora.', '/contratante/financeiro', NULL, true, '{}'::jsonb);
      UPDATE public.company_credit_alerts SET out_at = now() WHERE company_id = NEW.company_id;
    ELSIF left_ > 0 AND left_ <= total * 0.2 AND NOT EXISTS (SELECT 1 FROM public.company_credit_alerts WHERE company_id = NEW.company_id AND low_at IS NOT NULL) THEN
      PERFORM public.notify(owner, 'Seu saldo de pessoas está no fim',
        'Você já usou ' || (total - left_) || ' de ' || total || ' pessoas. Restam ' || left_ || '.', '/contratante/financeiro', NULL, false, '{}'::jsonb);
      UPDATE public.company_credit_alerts SET low_at = now() WHERE company_id = NEW.company_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_use_credit ON public.bookings;
CREATE TRIGGER bookings_use_credit AFTER INSERT OR UPDATE OF checked_in_at ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_use_credit();

-- Charge the people beyond the balance of one event, at the lowest price.
CREATE OR REPLACE FUNCTION public.charge_event_extras(_job uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; n int; per numeric; by_person numeric; pk public.person_packages; amount numeric; pay uuid; owner uuid; brl text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  SELECT count(*), coalesce(sum(unit_price), 0) INTO n, by_person FROM public.company_credit_usage WHERE job_id = _job AND lot_id IS NULL AND charge_id IS NULL;
  IF n = 0 THEN RETURN NULL; END IF;
  by_person := round(by_person, 2);
  SELECT * INTO pk FROM public.person_packages WHERE active AND people >= n ORDER BY price LIMIT 1;
  amount := CASE WHEN pk.id IS NOT NULL AND pk.price < by_person THEN pk.price ELSE by_person END;
  INSERT INTO public.payments (kind, company_id, job_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, description, quantity)
  VALUES ('pessoas_extras', j.company_id, j.id, amount, amount, amount, 'pending', 'extras:' || j.id || ':' || gen_random_uuid(),
          (now() AT TIME ZONE 'America/Sao_Paulo')::date + 5,
          n || CASE WHEN n = 1 THEN ' pessoa' ELSE ' pessoas' END || ' além do saldo · ' || j.title, n)
  RETURNING id INTO pay;
  INSERT INTO public.person_extra_charges (payment_id, company_id, job_id, people, package_id, leftover)
  VALUES (pay, j.company_id, j.id, n, CASE WHEN amount = pk.price AND pk.id IS NOT NULL AND pk.price < by_person THEN pk.id END,
          CASE WHEN pk.id IS NOT NULL AND pk.price < by_person THEN pk.people - n ELSE 0 END);
  UPDATE public.company_credit_usage SET charge_id = pay WHERE job_id = _job AND lot_id IS NULL AND charge_id IS NULL;
  SELECT owner_id INTO owner FROM public.companies WHERE id = j.company_id;
  brl := 'R$ ' || replace(to_char(amount, 'FM999999990.00'), '.', ',');
  IF owner IS NOT NULL THEN
    PERFORM public.notify(owner, 'Pessoas além do saldo: ' || brl,
      j.title || ': ' || n || CASE WHEN n = 1 THEN ' pessoa trabalhou' ELSE ' pessoas trabalharam' END || ' além do seu saldo. '
        || CASE WHEN amount < by_person THEN 'Cobramos pelo pacote de ' || pk.people || ' (mais barato), e as ' || (pk.people - n) || ' que sobram viram saldo quando pagar. ' ELSE '' END
        || 'Pague por Pix em até 5 dias.', '/contratante/financeiro', NULL, false, '{}'::jsonb);
  END IF;
  PERFORM public.write_audit('extras_charged', 'job', j.id, jsonb_build_object('people', n, 'amount', amount, 'payment', pay));
  RETURN pay;
END $$;
REVOKE ALL ON FUNCTION public.charge_event_extras(uuid) FROM PUBLIC, anon, authenticated;

-- Robot: charge extras once events are over, warn about balances that will end in 60 days, end expired ones,
-- and block companies 7 days after an unpaid extras charge was due.
CREATE OR REPLACE FUNCTION public.process_person_packages(_now timestamptz DEFAULT now())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; today date := (_now AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  FOR r IN SELECT DISTINCT u.job_id FROM public.company_credit_usage u JOIN public.jobs j ON j.id = u.job_id
            WHERE u.lot_id IS NULL AND u.charge_id IS NULL AND (j.status = 'closed' OR j.ends_at + interval '3 hours' < _now) LOOP
    PERFORM public.charge_event_extras(r.job_id);
  END LOOP;
  FOR r IN SELECT l.*, c.owner_id FROM public.company_credit_lots l JOIN public.companies c ON c.id = l.company_id
            WHERE l.status = 'ativo' AND l.remaining > 0 AND l.expires_at IS NOT NULL AND l.warned_expiry_at IS NULL
              AND l.expires_at - interval '60 days' <= _now LOOP
    UPDATE public.company_credit_lots SET warned_expiry_at = _now WHERE id = r.id;
    IF r.owner_id IS NOT NULL THEN
      PERFORM public.notify(r.owner_id, 'Parte do seu saldo vence em breve',
        r.remaining || ' pessoas do seu saldo vencem em ' || to_char(r.expires_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || '. Use antes disso.',
        '/contratante/financeiro', NULL, false, '{}'::jsonb);
    END IF;
  END LOOP;
  UPDATE public.company_credit_lots SET status = 'vencido' WHERE status = 'ativo' AND expires_at <= _now;
  FOR r IN SELECT DISTINCT x.company_id FROM public.payments x JOIN public.companies co ON co.id = x.company_id
            WHERE x.kind = 'pessoas_extras' AND x.status = 'pending' AND x.due_date + 7 <= today AND NOT co.blocked LOOP
    UPDATE public.companies SET blocked = true, blocked_reason = 'Pagamento em atraso com a GiraJob' WHERE id = r.company_id;
    UPDATE public.company_billing SET billing_blocked = true, updated_at = now() WHERE company_id = r.company_id;
    PERFORM public.notify(owner_id, 'Publicação de vagas pausada', 'Há uma cobrança de pessoas além do saldo vencida há 7 dias. Pague para voltar a publicar.',
      '/contratante/financeiro', NULL, true, '{}'::jsonb) FROM public.companies WHERE id = r.company_id AND owner_id IS NOT NULL;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.process_person_packages(timestamptz) FROM PUBLIC, anon, authenticated;

-- Company: buy a package (Financeiro). It settles the people still open first; the rest becomes balance when paid.
CREATE OR REPLACE FUNCTION public.buy_person_package(_company uuid, _package uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pk public.person_packages; open_people int; pay uuid; c public.companies;
BEGIN
  IF NOT public.company_can(_company, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO c FROM public.companies WHERE id = _company;
  IF c.approval IS DISTINCT FROM 'aprovada' THEN RAISE EXCEPTION 'Você poderá comprar pacotes depois que a GiraJob aprovar o seu cadastro.'; END IF;
  IF NOT public.company_uses_packages(_company) THEN RAISE EXCEPTION 'Sua empresa está num plano mensal. Fale com a GiraJob para mudar para pacotes.'; END IF;
  SELECT * INTO pk FROM public.person_packages WHERE id = _package AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pacote não disponível'; END IF;
  SELECT coalesce(sum(e.people), 0) INTO open_people FROM public.person_extra_charges e JOIN public.payments x ON x.id = e.payment_id
   WHERE e.company_id = _company AND x.status = 'pending';
  IF open_people > pk.people THEN
    RAISE EXCEPTION 'Você tem % pessoas em aberto. Escolha um pacote de pelo menos % pessoas ou pague o que está em aberto.', open_people, open_people;
  END IF;
  -- One package purchase waiting at a time: a new choice replaces the unpaid one.
  UPDATE public.payments SET status = 'cancelled', updated_at = now()
   WHERE company_id = _company AND kind = 'pacote_pessoas' AND status = 'pending';
  UPDATE public.company_credit_lots SET status = 'cancelado' WHERE company_id = _company AND status = 'aguardando';
  INSERT INTO public.payments (kind, company_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, description, quantity)
  VALUES ('pacote_pessoas', _company, pk.price, pk.price, pk.price, 'pending', 'pacote:' || gen_random_uuid(),
          (now() AT TIME ZONE 'America/Sao_Paulo')::date + 3, 'Pacote de ' || pk.name, pk.people)
  RETURNING id INTO pay;
  INSERT INTO public.company_credit_lots (company_id, package_id, payment_id, people, remaining, unit_price, source, status)
  VALUES (_company, pk.id, pay, pk.people, pk.people, pk.price / pk.people, 'pacote', 'aguardando');
  PERFORM public.write_audit('package_ordered', 'company', _company, jsonb_build_object('package', pk.id, 'payment', pay, 'open_people', open_people));
  RETURN pay;
END $$;

-- Payment effects for the two new kinds (called by billing_mark_paid_internal: Pix automatic or admin).
CREATE OR REPLACE FUNCTION public.packages_on_paid(_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE x public.payments; lot public.company_credit_lots; e record; used int := 0; ex public.person_extra_charges; pk public.person_packages;
BEGIN
  SELECT * INTO x FROM public.payments WHERE id = _payment;
  IF x.kind = 'pacote_pessoas' THEN
    SELECT * INTO lot FROM public.company_credit_lots WHERE payment_id = x.id FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    FOR e IN SELECT ec.*, p.id AS pid FROM public.person_extra_charges ec JOIN public.payments p ON p.id = ec.payment_id
              WHERE ec.company_id = x.company_id AND p.status = 'pending' ORDER BY p.created_at LOOP
      EXIT WHEN used + e.people > lot.people;
      UPDATE public.payments SET status = 'cancelled', paid_note = 'Incluído no ' || x.description, updated_at = now() WHERE id = e.pid;
      used := used + e.people;
    END LOOP;
    UPDATE public.company_credit_lots SET status = 'ativo', activated_at = now(), expires_at = now() + interval '12 months',
      remaining = greatest(lot.people - used, 0), absorbed = used WHERE id = lot.id;
    UPDATE public.company_credit_alerts SET low_at = NULL, out_at = NULL WHERE company_id = x.company_id;
  ELSIF x.kind = 'pessoas_extras' THEN
    SELECT * INTO ex FROM public.person_extra_charges WHERE payment_id = x.id;
    IF ex.leftover > 0 AND ex.package_id IS NOT NULL THEN
      SELECT * INTO pk FROM public.person_packages WHERE id = ex.package_id;
      INSERT INTO public.company_credit_lots (company_id, package_id, payment_id, people, remaining, unit_price, source, status, activated_at, expires_at)
      VALUES (x.company_id, pk.id, x.id, ex.leftover, ex.leftover, pk.price / pk.people, 'sobra', 'ativo', now(), now() + interval '12 months');
    END IF;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.packages_on_paid(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE def text; patched text;
BEGIN
  -- Paid: accept the new kinds, apply their effects, count them for unblocking and the seller commission.
  def := pg_get_functiondef('public.billing_mark_paid_internal(uuid, uuid, text)'::regprocedure);
  patched := replace(def, 'kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'') FOR UPDATE',
                          'kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''pacote_pessoas'', ''pessoas_extras'') FOR UPDATE');
  patched := replace(patched, '  SELECT * INTO c FROM public.companies WHERE id = x.company_id;',
                              '  PERFORM public.packages_on_paid(x.id);
  SELECT * INTO c FROM public.companies WHERE id = x.company_id;');
  patched := replace(patched, 'y.kind IN (''plano_mensal'', ''excedente'') AND y.status = ''pending''',
                              'y.kind IN (''plano_mensal'', ''excedente'', ''pessoas_extras'') AND y.status = ''pending''');
  patched := replace(patched, 'IF x.kind IN (''plano_mensal'', ''excedente'') AND c.seller_id IS NOT NULL',
                              'IF x.kind IN (''plano_mensal'', ''excedente'', ''pacote_pessoas'', ''pessoas_extras'') AND c.seller_id IS NOT NULL');
  IF position('packages_on_paid' IN patched) = 0 OR position('''pacote_pessoas'', ''pessoas_extras'') FOR UPDATE' IN patched) = 0 THEN
    RAISE EXCEPTION 'billing_mark_paid_internal: statements not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.mp_start_company_charge(uuid)'::regprocedure);
  patched := replace(def, 'kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''payout_deposit'')',
                          'kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''payout_deposit'', ''pacote_pessoas'', ''pessoas_extras'')');
  IF patched = def THEN RAISE EXCEPTION 'mp_start_company_charge: statement not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.company_plan_status(uuid)'::regprocedure);
  patched := replace(def, 'x.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'') AND x.status = ''pending''',
                          'x.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''pacote_pessoas'', ''pessoas_extras'') AND x.status = ''pending''');
  IF patched = def THEN RAISE EXCEPTION 'company_plan_status: statement not found'; END IF;
  EXECUTE patched;

  def := pg_get_functiondef('public.admin_billing'::regproc);
  patched := replace(def, 'x.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'')',
                          'x.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''pacote_pessoas'', ''pessoas_extras'')');
  IF patched = def THEN RAISE EXCEPTION 'admin_billing: statement not found'; END IF;
  EXECUTE patched;

  -- Publishing: a package company needs no plan or credit.
  def := pg_get_functiondef('public.jobs_billing_gate()'::regprocedure);
  patched := replace(def, '  SELECT * INTO t FROM public.billing_terms(NEW.company_id);',
'  IF public.company_uses_packages(NEW.company_id) THEN
    NEW.billing_source := ''pacote''; NEW.billing_counted_at := now();
    RETURN NEW;
  END IF;
  SELECT * INTO t FROM public.billing_terms(NEW.company_id);');
  IF patched = def THEN RAISE EXCEPTION 'jobs_billing_gate: statement not found'; END IF;
  EXECUTE patched;

  -- Robot.
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  patched := replace(def, '  IF _job IS NULL THEN PERFORM public.process_payment_followup(_now); END IF;',
                          '  IF _job IS NULL THEN PERFORM public.process_payment_followup(_now); END IF;
  IF _job IS NULL THEN PERFORM public.process_person_packages(_now); END IF;');
  IF patched = def THEN RAISE EXCEPTION 'process_presence_and_waitlist: statement not found'; END IF;
  EXECUTE patched;

  -- Partner panel: package revenue counts as plans.
  def := pg_get_functiondef('public.partner_overview(integer)'::regprocedure);
  patched := replace(def, 'p.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''excedente_pessoas'')',
                          'p.kind IN (''plano_mensal'', ''vaga_avulsa'', ''excedente'', ''pacote_pessoas'', ''pessoas_extras'')');
  IF patched = def THEN RAISE EXCEPTION 'partner_overview: statement not found'; END IF;
  EXECUTE patched;
END $do$;

-- Company: balance, usage and the packages it can buy.
CREATE OR REPLACE FUNCTION public.company_packages_status(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.company_can(_company, 'financeiro') OR public.company_can(_company, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'on', public.company_uses_packages(_company),
    'switch_on', public.packages_on(),
    'balance', public.company_balance(_company),
    'total', (SELECT coalesce(sum(people - absorbed), 0) FROM public.company_credit_lots WHERE company_id = _company AND status = 'ativo' AND expires_at > now()),
    'extra_price', public.person_extra_price(_company),
    'open_people', (SELECT coalesce(sum(e.people), 0) FROM public.person_extra_charges e JOIN public.payments x ON x.id = e.payment_id
                     WHERE e.company_id = _company AND x.status = 'pending'),
    'pending_extras', (SELECT count(*) FROM public.company_credit_usage WHERE company_id = _company AND lot_id IS NULL AND charge_id IS NULL),
    'lots', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'people', l.people, 'remaining', l.remaining, 'absorbed', l.absorbed,
        'source', l.source, 'status', l.status, 'activated_at', l.activated_at, 'expires_at', l.expires_at, 'payment_id', l.payment_id)
        ORDER BY l.created_at DESC) FROM public.company_credit_lots l WHERE l.company_id = _company AND l.status <> 'cancelado'), '[]'::jsonb),
    'packages', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'people', p.people, 'price', p.price) ORDER BY p.people)
        FROM public.person_packages p WHERE p.active), '[]'::jsonb));
END $$;

-- Public page /contratar.
CREATE OR REPLACE FUNCTION public.public_packages()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.packages_on() THEN jsonb_build_object(
    'extra_price', (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'),
    'packages', coalesce((SELECT jsonb_agg(jsonb_build_object('name', p.name, 'people', p.people, 'price', p.price) ORDER BY p.people)
      FROM public.person_packages p WHERE p.active), '[]'::jsonb)) END;
$$;

-- Admin: the package catalog.
CREATE OR REPLACE FUNCTION public.admin_person_packages()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object('on', public.packages_on(),
    'extra_price', (SELECT (value #>> '{}')::numeric FROM public.platform_settings WHERE key = 'pessoa_sem_pacote_preco'),
    'packages', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.people) FROM public.person_packages p), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.admin_save_person_package(_id uuid, _name text, _people integer, _price numeric, _active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE out uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.person_packages (name, people, price, active) VALUES (btrim(_name), _people, _price, coalesce(_active, true)) RETURNING id INTO out;
  ELSE
    UPDATE public.person_packages SET name = btrim(_name), people = _people, price = _price, active = coalesce(_active, true) WHERE id = _id RETURNING id INTO out;
  END IF;
  PERFORM public.write_audit('package_saved', 'package', out, jsonb_build_object('people', _people, 'price', _price, 'active', _active));
  RETURN out;
END $$;

-- Admin: give balance to a company (courtesy, test, negotiation).
CREATE OR REPLACE FUNCTION public.admin_grant_people(_company uuid, _people integer, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _people IS NULL OR _people < 1 OR _people > 100000 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
  INSERT INTO public.company_credit_lots (company_id, people, remaining, unit_price, source, status, activated_at, expires_at, note)
  VALUES (_company, _people, _people, 0, 'cortesia', 'ativo', now(), now() + interval '12 months', NULLIF(left(btrim(coalesce(_note, '')), 200), ''));
  PERFORM public.write_audit('people_granted', 'company', _company, jsonb_build_object('people', _people, 'note', _note));
END $$;

REVOKE ALL ON FUNCTION public.packages_on(), public.company_uses_packages(uuid), public.person_extra_price(uuid), public.company_balance(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.buy_person_package(uuid, uuid), public.company_packages_status(uuid), public.admin_person_packages(),
  public.admin_save_person_package(uuid, text, integer, numeric, boolean), public.admin_grant_people(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buy_person_package(uuid, uuid), public.company_packages_status(uuid), public.admin_person_packages(),
  public.admin_save_person_package(uuid, text, integer, numeric, boolean), public.admin_grant_people(uuid, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.public_packages() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_packages() TO anon, authenticated;
