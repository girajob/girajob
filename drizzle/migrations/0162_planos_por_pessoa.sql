-- Plans by people hired ("contratação efetivada" = someone who ENTERED the event: gate, face, QR or manual entry).
-- plans.unit: 'eventos' (as before: a monthly number of events) or 'contratacoes' (a monthly number of people who entered;
-- each person above it is charged at the extra price when the period ends). The same columns hold the numbers:
-- events_per_month = the monthly limit, extra_event_price = the price of each extra event or person. Admin edits them in Planos.
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'eventos';
ALTER TABLE public.plans DROP CONSTRAINT IF EXISTS plans_unit_check;
ALTER TABLE public.plans ADD CONSTRAINT plans_unit_check CHECK (unit IN ('eventos', 'contratacoes'));
-- A plan by people may have 0 included (pay per person, no monthly fee).
ALTER TABLE public.plans DROP CONSTRAINT IF EXISTS plans_events_per_month_check;
ALTER TABLE public.plans ADD CONSTRAINT plans_events_per_month_check CHECK (events_per_month IS NULL OR events_per_month >= 0);
ALTER TABLE public.company_billing DROP CONSTRAINT IF EXISTS company_billing_custom_events_check;
ALTER TABLE public.company_billing ADD CONSTRAINT company_billing_custom_events_check CHECK (custom_events IS NULL OR custom_events >= 0);

CREATE TABLE IF NOT EXISTS public.billing_usage_alerts (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  level integer NOT NULL CHECK (level IN (80, 100)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_start, level)
);
ALTER TABLE public.billing_usage_alerts ENABLE ROW LEVEL SECURITY;

-- People who entered the company's events in [_from, _to) (Sao Paulo dates). Cancelled hires and demo events don't count.
CREATE OR REPLACE FUNCTION public.hires_used(_company uuid, _from date, _to date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*) FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
  WHERE j.company_id = _company AND NOT coalesce(j.is_demo, false) AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
    AND (b.checked_in_at AT TIME ZONE 'America/Sao_Paulo')::date >= _from AND (b.checked_in_at AT TIME ZONE 'America/Sao_Paulo')::date < _to;
$$;
REVOKE EXECUTE ON FUNCTION public.hires_used(uuid, date, date) FROM public, anon, authenticated;

DROP FUNCTION IF EXISTS public.billing_terms(uuid);
CREATE FUNCTION public.billing_terms(_company uuid)
RETURNS TABLE(plan_id uuid, plan_name text, kind text, price numeric, events integer, extra_price numeric, due_day integer,
  period_start date, period_end date, used bigint, credits integer, locked_until timestamptz, billing_blocked boolean, has_plan boolean, avulsa_price numeric,
  unit text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.company_billing; p public.plans; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; ps date; av numeric;
BEGIN
  SELECT x.price INTO av FROM public.plans x WHERE x.kind = 'avulsa' AND x.active ORDER BY x.created_at LIMIT 1;
  SELECT * INTO b FROM public.company_billing WHERE company_id = _company;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'Sem plano'::text, 'nenhum'::text, 0::numeric, NULL::int, NULL::numeric, NULL::int, NULL::date, NULL::date,
      0::bigint, 0, NULL::timestamptz, false, false, av, 'eventos'::text;
    RETURN;
  END IF;
  SELECT * INTO p FROM public.plans WHERE id = b.plan_id;
  ps := make_date(extract(year FROM today)::int, extract(month FROM today)::int, b.due_day);
  IF ps > today THEN ps := (ps - interval '1 month')::date; END IF;
  RETURN QUERY SELECT p.id, p.name, p.kind, coalesce(b.custom_price, p.price), coalesce(b.custom_events, p.events_per_month),
    coalesce(b.custom_extra, p.extra_event_price), b.due_day, ps, (ps + interval '1 month')::date,
    CASE WHEN p.unit = 'contratacoes' THEN public.hires_used(_company, ps, (ps + interval '1 month')::date)
    ELSE (SELECT count(*) FROM public.jobs j WHERE j.company_id = _company AND j.billing_source IN ('plano', 'excedente')
       AND (j.billing_counted_at AT TIME ZONE 'America/Sao_Paulo')::date >= ps AND (j.billing_counted_at AT TIME ZONE 'America/Sao_Paulo')::date < (ps + interval '1 month')::date) END,
    b.credits, b.locked_until, b.billing_blocked, true,
    CASE WHEN p.kind = 'avulsa' AND b.custom_price IS NOT NULL THEN b.custom_price ELSE av END,
    p.unit;
END $function$;
REVOKE EXECUTE ON FUNCTION public.billing_terms(uuid) FROM public, anon, authenticated;

-- Extra people of the period that just ended: one charge "N pessoas além do plano", due 5 days after the period.
CREATE OR REPLACE FUNCTION public.billing_charge_extra_hires(_company uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t record; prev date; used bigint; extra bigint; amount numeric; pid uuid; started date;
BEGIN
  SELECT * INTO t FROM public.billing_terms(_company);
  IF t.kind <> 'mensal' OR t.unit <> 'contratacoes' OR coalesce(t.extra_price, 0) <= 0 THEN RETURN NULL; END IF;
  prev := (t.period_start - interval '1 month')::date;
  SELECT (b.started_at AT TIME ZONE 'America/Sao_Paulo')::date INTO started FROM public.company_billing b WHERE b.company_id = _company;
  -- Count only from when this plan started (people before it were on the old plan).
  used := public.hires_used(_company, greatest(prev, coalesce(started, prev)), t.period_start);
  extra := used - coalesce(t.events, 0);
  IF extra <= 0 THEN RETURN NULL; END IF;
  amount := round(extra * t.extra_price, 2);
  INSERT INTO public.payments (kind, company_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, period_start, quantity, description)
  VALUES ('excedente', _company, amount, amount, amount, 'pending', 'excedente_pessoas:' || _company::text || ':' || prev::text,
    t.period_start + 5, prev, extra::int,
    extra || CASE WHEN extra = 1 THEN ' pessoa além do plano' ELSE ' pessoas além do plano' END || ' · ' || to_char(prev, 'DD/MM') || ' a ' || to_char(t.period_start - 1, 'DD/MM'))
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO pid;
  IF pid IS NOT NULL THEN
    PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = _company), 'Contratações além do plano',
      extra || CASE WHEN extra = 1 THEN ' pessoa' ELSE ' pessoas' END || ' além do seu plano no último período: R$ ' || replace(to_char(amount, 'FM999999990.00'), '.', ',') || '. Pague em Financeiro.',
      '/contratante/financeiro', NULL, false, '{}'::jsonb);
  END IF;
  RETURN pid;
END $$;
REVOKE EXECUTE ON FUNCTION public.billing_charge_extra_hires(uuid) FROM public, anon, authenticated;

-- Notice at 80% and 100% of the people included this period (once each).
CREATE OR REPLACE FUNCTION public.billing_usage_alert(_company uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t record; lvl int; owner uuid;
BEGIN
  SELECT * INTO t FROM public.billing_terms(_company);
  IF t.kind <> 'mensal' OR t.unit <> 'contratacoes' OR coalesce(t.events, 0) <= 0 THEN RETURN; END IF;
  lvl := CASE WHEN t.used >= t.events THEN 100 WHEN t.used * 10 >= t.events * 8 THEN 80 END;
  IF lvl IS NULL THEN RETURN; END IF;
  INSERT INTO public.billing_usage_alerts (company_id, period_start, level) VALUES (_company, t.period_start, lvl) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT owner_id INTO owner FROM public.companies WHERE id = _company;
  IF owner IS NULL THEN RETURN; END IF;
  PERFORM public.notify(owner,
    CASE WHEN lvl = 100 THEN 'Você usou todas as contratações do plano' ELSE 'Você já usou 80% das contratações do plano' END,
    t.used || ' de ' || t.events || ' contratações até ' || to_char(t.period_end - 1, 'DD/MM') || '. Cada pessoa a mais custa R$ '
      || replace(to_char(coalesce(t.extra_price, 0), 'FM999999990.00'), '.', ',') || '. Para pagar menos por pessoa, suba de plano em Financeiro.',
    '/contratante/financeiro', NULL, lvl = 100, '{}'::jsonb);
END $$;
REVOKE EXECUTE ON FUNCTION public.billing_usage_alert(uuid) FROM public, anon, authenticated;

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
  ELSIF t.kind = 'mensal' AND t.unit = 'contratacoes' THEN
    NEW.billing_source := 'plano';  -- charged per person who entered, not per event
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

  -- Plans by people hired: charge the extra people of the period that just ended, and warn at 80% and 100% of the limit.
  FOR c IN SELECT b.company_id FROM public.company_billing b JOIN public.plans pl ON pl.id = b.plan_id
            WHERE pl.kind = 'mensal' AND pl.unit = 'contratacoes' LOOP
    PERFORM public.billing_charge_extra_hires(c.company_id);
    PERFORM public.billing_usage_alert(c.company_id);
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

CREATE OR REPLACE FUNCTION public.company_plan_status(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE t record; pix text;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO t FROM public.billing_terms(_company);
  SELECT value #>> '{}' INTO pix FROM public.platform_settings WHERE key = 'pix_key';
  RETURN jsonb_build_object(
    'plan_id', t.plan_id, 'plan_name', t.plan_name, 'unit', t.unit, 'kind', t.kind, 'price', t.price, 'events', t.events, 'extra_price', t.extra_price,
    'due_day', t.due_day, 'period_start', t.period_start, 'period_end', t.period_end, 'used', t.used, 'credits', t.credits,
    'locked_until', t.locked_until, 'billing_blocked', t.billing_blocked, 'avulsa_price', t.avulsa_price, 'pix_key', pix,
    'open', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'description', x.description,
        'amount', coalesce(nullif(x.total_charge, 0), x.gross_amount), 'due_date', x.due_date, 'reported_at', x.reported_at,
        'reference', public.billing_ref(x.id)) ORDER BY x.due_date NULLS FIRST)
      FROM public.payments x WHERE x.company_id = _company AND x.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente') AND x.status = 'pending'), '[]'::jsonb),
    'plans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind, 'price', p.price,
        'events', p.events_per_month, 'extra_price', p.extra_event_price, 'unit', p.unit, 'min_months', p.min_months, 'description', p.description) ORDER BY p.price)
      FROM public.plans p WHERE p.public AND p.active AND p.kind = 'mensal'), '[]'::jsonb));
END $function$;


DROP FUNCTION IF EXISTS public.admin_plans();
CREATE FUNCTION public.admin_plans()
RETURNS TABLE(id uuid, name text, kind text, price numeric, events_per_month integer, extra_event_price numeric, min_months integer,
  public boolean, active boolean, description text, companies bigint, unit text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'seller'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT p.id, p.name, p.kind, p.price, p.events_per_month, p.extra_event_price, p.min_months, p.public, p.active, p.description,
    (SELECT count(*) FROM public.company_billing b WHERE b.plan_id = p.id), p.unit
  FROM public.plans p ORDER BY p.active DESC, p.kind, p.unit DESC, p.price;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_plans() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_plan(_data jsonb, _id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE rid uuid := _id; k text := _data->>'kind'; u text := coalesce(nullif(_data->>'unit', ''), 'eventos');
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
  END IF;
  IF k IS NULL OR k NOT IN ('mensal', 'avulsa', 'cortesia') THEN RAISE EXCEPTION 'Tipo de plano inválido'; END IF;
  IF u NOT IN ('eventos', 'contratacoes') THEN RAISE EXCEPTION 'Unidade inválida'; END IF;
  IF k <> 'mensal' THEN u := 'eventos'; END IF;
  IF k = 'mensal' AND u = 'eventos' AND coalesce((_data->>'events_per_month')::int, 0) < 1 THEN RAISE EXCEPTION 'Informe quantos eventos por mês'; END IF;
  IF k = 'mensal' AND u = 'contratacoes' AND (_data->>'events_per_month') IS NULL THEN RAISE EXCEPTION 'Informe quantas contratações por mês (0 = paga por pessoa)'; END IF;
  IF k = 'mensal' AND u = 'contratacoes' AND coalesce((_data->>'events_per_month')::int, 0) = 0 AND coalesce((_data->>'extra_event_price')::numeric, 0) <= 0 THEN
    RAISE EXCEPTION 'Sem contratações incluídas, informe o preço por pessoa';
  END IF;
  IF rid IS NULL THEN
    INSERT INTO public.plans (name, kind, unit, price, events_per_month, extra_event_price, min_months, public, active, description)
    VALUES (btrim(_data->>'name'), k, u, coalesce((_data->>'price')::numeric, 0), CASE WHEN k = 'mensal' THEN (_data->>'events_per_month')::int END,
      CASE WHEN k = 'mensal' THEN (_data->>'extra_event_price')::numeric END, coalesce((_data->>'min_months')::int, 0),
      coalesce((_data->>'public')::boolean, false), coalesce((_data->>'active')::boolean, true), nullif(btrim(coalesce(_data->>'description', '')), ''))
    RETURNING id INTO rid;
  ELSE
    UPDATE public.plans SET name = btrim(_data->>'name'), kind = k, unit = u, price = coalesce((_data->>'price')::numeric, 0),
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
REVOKE EXECUTE ON FUNCTION public.admin_save_plan(jsonb, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_plan(jsonb, uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_company_plans();
CREATE FUNCTION public.admin_company_plans()
RETURNS TABLE(company_id uuid, plan_id uuid, plan_name text, kind text, price numeric, events integer, extra_price numeric, due_day integer,
  credits integer, locked_until timestamptz, custom boolean, unit text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE adm boolean := public.has_role(auth.uid(), 'admin'::public.app_role);
BEGIN
  IF NOT (adm OR public.has_role(auth.uid(), 'seller'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT b.company_id, p.id, p.name, p.kind, coalesce(b.custom_price, p.price), coalesce(b.custom_events, p.events_per_month),
    coalesce(b.custom_extra, p.extra_event_price), b.due_day, b.credits, b.locked_until,
    b.custom_price IS NOT NULL OR b.custom_events IS NOT NULL OR b.custom_extra IS NOT NULL, p.unit
  FROM public.company_billing b JOIN public.plans p ON p.id = b.plan_id
  WHERE adm OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = b.company_id AND c.seller_id = auth.uid());
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_company_plans() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_company_plans() TO authenticated;

-- Public price table (site /contratar and sign-up): plans the admin marked public, by people hired.
CREATE OR REPLACE FUNCTION public.public_plans()
RETURNS TABLE(id uuid, name text, price numeric, included integer, extra_price numeric, min_months integer, description text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.name, p.price, p.events_per_month, p.extra_event_price, p.min_months, p.description
  FROM public.plans p WHERE p.public AND p.active AND p.kind = 'mensal' AND p.unit = 'contratacoes'
  ORDER BY coalesce(p.events_per_month, 0), p.price;
$$;
GRANT EXECUTE ON FUNCTION public.public_plans() TO anon, authenticated;

-- Starting table (from the planning document): created hidden; the admin reviews prices and marks them public.
INSERT INTO public.plans (name, kind, unit, price, events_per_month, extra_event_price, min_months, public, active, description)
SELECT v.name, 'mensal', 'contratacoes', v.price, v.inc, v.extra, v.months, false, true, v.descr
FROM (VALUES
  ('Avulso', 0::numeric, 0, 7.90::numeric, 0, 'Sem mensalidade: paga só por quem entrou no evento.'),
  ('Essencial', 179, 30, 6.90, 0, 'Até 30 pessoas por mês. Para bares e restaurantes.'),
  ('Profissional', 449, 100, 5.50, 3, 'Até 100 pessoas por mês.'),
  ('Negócios', 1790, 500, 4.50, 3, 'Até 500 pessoas por mês.'),
  ('Empresarial', 2990, 1000, 3.90, 6, 'Até 1.000 pessoas por mês.'),
  ('Corporativo', 4990, 2000, 3.20, 6, 'Até 2.000 pessoas por mês. Acima disso, fale com o comercial.')
) AS v(name, price, inc, extra, months, descr)
WHERE NOT EXISTS (SELECT 1 FROM public.plans WHERE unit = 'contratacoes');
