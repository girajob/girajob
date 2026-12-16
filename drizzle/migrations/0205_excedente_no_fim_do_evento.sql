-- Monthly plans by people (unit 'contratacoes'): the people above the plan are charged at the end of EACH event, not only
-- when the month closes. When an event ends (closed, or 3 h after ends_at), the robot (process_billing, every 30 min)
-- counts the people who entered finished events of the current period, takes away the plan limit and what was already
-- charged this period, and creates one 'excedente' charge "N pessoas além do plano · <evento>", due in 5 days.
-- The limit is the plan in force at that moment: a company that moves to a bigger plan before the event ends pays no extra.
-- The month-end charge (billing_charge_extra_hires) now leaves out what the events already charged.
-- A company with such a charge overdue cannot publish a new job (live jobs keep working); the full block 5 days after the
-- due date is the one process_billing already applies to every overdue 'excedente'.

-- Events already looked at (no client access).
CREATE TABLE IF NOT EXISTS public.plan_event_checks (
  job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL
);
ALTER TABLE public.plan_event_checks ENABLE ROW LEVEL SECURITY;

-- Events that ended before this migration stay with the month-end rule.
INSERT INTO public.plan_event_checks (job_id)
SELECT j.id FROM public.jobs j WHERE j.status = 'closed' OR j.ends_at + interval '3 hours' < now()
ON CONFLICT DO NOTHING;

-- People who entered FINISHED events of the company in [_from, _to) (Sao Paulo dates).
CREATE OR REPLACE FUNCTION public.hires_used_done(_company uuid, _from date, _to date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*) FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
  WHERE j.company_id = _company AND NOT coalesce(j.is_demo, false) AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
    AND (j.status = 'closed' OR j.ends_at + interval '3 hours' < now())
    AND (b.checked_in_at AT TIME ZONE 'America/Sao_Paulo')::date >= _from AND (b.checked_in_at AT TIME ZONE 'America/Sao_Paulo')::date < _to;
$$;
REVOKE EXECUTE ON FUNCTION public.hires_used_done(uuid, date, date) FROM public, anon, authenticated;

-- People already charged by events in the period that starts at _period.
CREATE OR REPLACE FUNCTION public.extra_hires_billed(_company uuid, _period date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(quantity), 0)::bigint FROM public.payments
  WHERE company_id = _company AND kind = 'excedente'
    AND idempotency_key LIKE 'excedente_evento:' || _company::text || ':' || _period::text || ':%';
$$;
REVOKE EXECUTE ON FUNCTION public.extra_hires_billed(uuid, date) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.billing_charge_event_extra(_job uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; t record; started date; done bigint; extra bigint; amount numeric; pid uuid; owner uuid;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO t FROM public.billing_terms(j.company_id);
  IF t.kind IS DISTINCT FROM 'mensal' OR t.unit IS DISTINCT FROM 'contratacoes' OR coalesce(t.extra_price, 0) <= 0 THEN RETURN NULL; END IF;
  SELECT (b.started_at AT TIME ZONE 'America/Sao_Paulo')::date INTO started FROM public.company_billing b WHERE b.company_id = j.company_id;
  done := public.hires_used_done(j.company_id, greatest(t.period_start, coalesce(started, t.period_start)), t.period_end);
  extra := done - coalesce(t.events, 0) - public.extra_hires_billed(j.company_id, t.period_start);
  IF extra <= 0 THEN RETURN NULL; END IF;
  amount := round(extra * t.extra_price, 2);
  INSERT INTO public.payments (kind, company_id, job_id, gross_amount, net_amount, total_charge, status, idempotency_key, due_date, period_start, quantity, description)
  VALUES ('excedente', j.company_id, j.id, amount, amount, amount, 'pending',
    'excedente_evento:' || j.company_id::text || ':' || t.period_start::text || ':' || j.id::text,
    (now() AT TIME ZONE 'America/Sao_Paulo')::date + 5, t.period_start, extra::int,
    extra || CASE WHEN extra = 1 THEN ' pessoa além do plano' ELSE ' pessoas além do plano' END || ' · ' || j.title)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO pid;
  IF pid IS NOT NULL THEN
    SELECT owner_id INTO owner FROM public.companies WHERE id = j.company_id;
    IF owner IS NOT NULL THEN
      PERFORM public.notify(owner, 'Contratações além do plano',
        extra || CASE WHEN extra = 1 THEN ' pessoa' ELSE ' pessoas' END || ' além do seu plano em ' || j.title || ': R$ '
          || replace(to_char(amount, 'FM999999990.00'), '.', ',') || ', vence em '
          || to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date + 5, 'DD/MM') || '. Pague pelo Pix em Financeiro.',
        '/contratante/financeiro', NULL, false, '{}'::jsonb);
    END IF;
  END IF;
  RETURN pid;
END $$;
REVOKE EXECUTE ON FUNCTION public.billing_charge_event_extra(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.process_plan_event_extras()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; pid uuid; made int := 0;
BEGIN
  FOR r IN SELECT j.id FROM public.jobs j
             JOIN public.company_billing b ON b.company_id = j.company_id
             JOIN public.plans pl ON pl.id = b.plan_id
            WHERE pl.kind = 'mensal' AND pl.unit = 'contratacoes' AND j.billing_source IS NOT NULL AND NOT coalesce(j.is_demo, false)
              AND (j.status = 'closed' OR j.ends_at + interval '3 hours' < now()) AND j.ends_at > now() - interval '45 days'
              AND NOT EXISTS (SELECT 1 FROM public.plan_event_checks c WHERE c.job_id = j.id)
            ORDER BY j.ends_at LOOP
    pid := public.billing_charge_event_extra(r.id);
    INSERT INTO public.plan_event_checks (job_id, payment_id) VALUES (r.id, pid) ON CONFLICT DO NOTHING;
    IF pid IS NOT NULL THEN made := made + 1; END IF;
  END LOOP;
  RETURN made;
END $$;
REVOKE EXECUTE ON FUNCTION public.process_plan_event_extras() FROM public, anon, authenticated;

-- Overdue extra people: no new job until paid.
CREATE OR REPLACE FUNCTION public.overdue_extra_hires(_company uuid)
RETURNS TABLE(amount numeric, due_date date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT sum(coalesce(nullif(total_charge, 0), gross_amount)), min(due_date) FROM public.payments
  WHERE company_id = _company AND kind = 'excedente' AND status = 'pending'
    AND (idempotency_key LIKE 'excedente_evento:%' OR idempotency_key LIKE 'excedente_pessoas:%')
    AND due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date
  HAVING count(*) > 0;
$$;
REVOKE EXECUTE ON FUNCTION public.overdue_extra_hires(uuid) FROM public, anon, authenticated;

DO $$
DECLARE def text; patched text; a text; b text;
BEGIN
  -- 1. Publishing: refused while extra people are overdue (admins pass; a series waits as a draft).
  def := pg_get_functiondef('public.jobs_billing_gate()'::regprocedure);
  a := '  SELECT * INTO t FROM public.billing_terms(NEW.company_id);';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'jobs_billing_gate: trecho não encontrado'; END IF;
  b := '  SELECT * INTO o FROM public.overdue_extra_hires(NEW.company_id);
  IF o.amount IS NOT NULL AND NOT staff THEN
    IF auth.uid() IS NULL THEN NEW.status := ''draft''; RETURN NEW; END IF;
    RAISE EXCEPTION ''Você tem R$ % de pessoas além do plano vencido em %. Pague pelo Pix em Financeiro para publicar.'',
      replace(to_char(o.amount, ''FM999999990.00''), ''.'', '',''), to_char(o.due_date, ''DD/MM'') USING DETAIL = ''excedente_vencido'';
  END IF;
' || a;
  patched := replace(def, a, b);
  patched := replace(patched, 'DECLARE t record;', 'DECLARE o record; t record;');
  IF position('DECLARE o record; t record;' IN patched) = 0 THEN RAISE EXCEPTION 'jobs_billing_gate: DECLARE não encontrado'; END IF;
  EXECUTE patched;

  -- 2. Month end: leave out the people the events already charged.
  def := pg_get_functiondef('public.billing_charge_extra_hires(uuid)'::regprocedure);
  a := '  extra := used - coalesce(t.events, 0);';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'billing_charge_extra_hires: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, '  extra := used - coalesce(t.events, 0) - public.extra_hires_billed(_company, prev);');

  -- 3. Robot: charge finished events first.
  def := pg_get_functiondef('public.process_billing()'::regprocedure);
  a := '  -- Plans by people hired: charge the extra people of the period that just ended';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'process_billing: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, '  made := made + public.process_plan_event_extras();
' || a);

  -- 4. Notice at 80%/100%: say when the extra is charged and that moving up before the event ends avoids it.
  def := pg_get_functiondef('public.billing_usage_alert(uuid)'::regprocedure);
  a := '''. Para pagar menos por pessoa, suba de plano em Financeiro.''';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'billing_usage_alert: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, ''', cobrada no fim de cada evento. Se subir de plano antes do evento acabar, o novo limite já vale e não há cobrança extra.''');
END $$;

-- Admin menu count and admin home "ao vivo" use the same rule as Eventos ao vivo (0204): no event ended with Encerrar,
-- and an event of several days counts only while one of its days is running.
DO $$
DECLARE f text; def text;
  old text := 'j.status IN (''published'',''filled'',''closed'') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()';
  new text := 'j.status IN (''published'',''filled'') AND NOT coalesce(j.is_demo, false) AND j.starts_at <= now() AND j.ends_at >= now()'
    || ' AND (NOT EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id)'
    || ' OR EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id AND jd.starts_at <= now() AND jd.ends_at >= now()))';
BEGIN
  FOREACH f IN ARRAY ARRAY['admin_nav_counts()', 'admin_home(timestamptz, timestamptz)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old IN def) = 0 THEN RAISE EXCEPTION '% não tem o filtro esperado', f; END IF;
    EXECUTE replace(def, old, new);
  END LOOP;
END $$;
