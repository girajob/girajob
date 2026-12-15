-- Commission by role ("garçom: 10% sobre as vendas"). Set on the job's role, shown to candidates, and applied by itself
-- when the company imports the event's sales (or types a person's sales by hand). It becomes the person's bonus line, so
-- it is in Pagamentos (diária + comissão) and in the Pix amount. The GiraJob fee stays on the daily pay only.
ALTER TABLE public.job_roles ADD COLUMN IF NOT EXISTS commission_pct numeric(5,2);
ALTER TABLE public.job_roles DROP CONSTRAINT IF EXISTS job_roles_commission_pct_check;
ALTER TABLE public.job_roles ADD CONSTRAINT job_roles_commission_pct_check CHECK (commission_pct IS NULL OR (commission_pct > 0 AND commission_pct <= 50));

ALTER TABLE public.booking_bonuses ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
ALTER TABLE public.booking_bonuses DROP CONSTRAINT IF EXISTS booking_bonuses_source_check;
ALTER TABLE public.booking_bonuses ADD CONSTRAINT booking_bonuses_source_check CHECK (source IN ('manual', 'comissao'));
ALTER TABLE public.booking_bonuses ADD COLUMN IF NOT EXISTS sales_amount numeric(12,2);

-- Sales typed by the company when there is no file (one value per person and event).
CREATE TABLE IF NOT EXISTS public.booking_sales (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0 AND amount <= 10000000),
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.booking_sales ENABLE ROW LEVEL SECURITY;

-- The roles' commission is saved with the roles (the job form sends commission_pct with each role).
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.sync_job_roles(uuid, jsonb)'::regprocedure);
  IF position('commission_pct' IN def) = 0 THEN
    patched := replace(def,
      'INSERT INTO public.job_roles(job_id,label,category_id,positions,pay_amount,entry_time) VALUES(_job,item->>''label'',nullif(item->>''category_id'','''')::uuid,(item->>''positions'')::integer,(item->>''pay_amount'')::numeric,nullif(item->>''entry_time'','''')::time)',
      'INSERT INTO public.job_roles(job_id,label,category_id,positions,pay_amount,entry_time,commission_pct) VALUES(_job,item->>''label'',nullif(item->>''category_id'','''')::uuid,(item->>''positions'')::integer,(item->>''pay_amount'')::numeric,nullif(item->>''entry_time'','''')::time,nullif(nullif(item->>''commission_pct'',''''),''0'')::numeric)');
    patched := replace(patched,
      'entry_time=nullif(item->>''entry_time'','''')::time WHERE id=rid AND job_id=_job',
      'entry_time=nullif(item->>''entry_time'','''')::time,commission_pct=nullif(nullif(item->>''commission_pct'',''''),''0'')::numeric WHERE id=rid AND job_id=_job');
    IF patched = def OR position('commission_pct=' IN patched) = 0 THEN RAISE EXCEPTION 'sync_job_roles: statements not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;

-- A person's sales in the event: confirmed imports + what the company typed.
CREATE OR REPLACE FUNCTION public.booking_sales_total(_booking uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT sum(l.total) FROM public.sales_lines l JOIN public.sales_imports i ON i.id = l.import_id
                    WHERE l.booking_id = _booking AND NOT l.ignored AND i.confirmed_at IS NOT NULL), 0)
       + coalesce((SELECT amount FROM public.booking_sales WHERE booking_id = _booking), 0);
$$;

-- Applies the role's commission to everyone of the event (or one person). A bonus the company set by hand is kept.
CREATE OR REPLACE FUNCTION public.apply_commissions(_job uuid, _booking uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; sales numeric; amt numeric; had public.booking_bonuses; n integer := 0; title text;
BEGIN
  SELECT j.title INTO title FROM public.jobs j WHERE j.id = _job;
  FOR r IN SELECT b.id, b.company_id, b.professional_id, jr.commission_pct
             FROM public.bookings b JOIN public.job_roles jr ON jr.id = b.job_role_id
            WHERE b.job_id = _job AND (_booking IS NULL OR b.id = _booking) AND b.status IN ('confirmed', 'completed')
              AND jr.commission_pct IS NOT NULL LOOP
    SELECT * INTO had FROM public.booking_bonuses WHERE booking_id = r.id;
    IF had.booking_id IS NOT NULL AND had.source = 'manual' THEN CONTINUE; END IF;
    sales := public.booking_sales_total(r.id);
    amt := round(sales * r.commission_pct / 100, 2);
    IF amt <= 0 THEN
      DELETE FROM public.booking_bonuses WHERE booking_id = r.id AND source = 'comissao';
      CONTINUE;
    END IF;
    INSERT INTO public.booking_bonuses (booking_id, company_id, amount, pct, note, source, sales_amount, created_by)
    VALUES (r.id, r.company_id, least(amt, 100000), r.commission_pct,
      'Comissão de ' || replace(rtrim(rtrim(r.commission_pct::text, '0'), '.'), '.', ',') || '% sobre R$ ' || replace(to_char(sales, 'FM999999990.00'), '.', ','), 'comissao', sales,
      coalesce(auth.uid(), r.professional_id))
    ON CONFLICT (booking_id) DO UPDATE SET amount = excluded.amount, pct = excluded.pct, note = excluded.note, sales_amount = excluded.sales_amount,
      source = 'comissao', updated_at = now();
    IF had.booking_id IS NULL OR amt > had.amount THEN
      PERFORM public.notify(r.professional_id, 'Sua comissão saiu',
        'Você vendeu R$ ' || replace(to_char(sales, 'FM999999990.00'), '.', ',') || ' em ' || title || ': comissão de R$ '
          || replace(to_char(amt, 'FM999999990.00'), '.', ',') || ', paga junto com a diária.',
        '/profissional/ganhos', 'pagamento', false, jsonb_build_object('booking', r.id));
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.apply_commissions(uuid, uuid) FROM public, anon, authenticated;

-- Company (financeiro): type a person's sales when there is no file. 0 clears it.
CREATE OR REPLACE FUNCTION public.set_booking_sales(_booking uuid, _amount numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; j public.jobs; out numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(b.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF j.payer <> 'company' THEN RAISE EXCEPTION 'Em vagas pagas pela GiraJob, combine a comissão com o suporte'; END IF;
  IF _amount IS NULL OR _amount < 0 OR _amount > 10000000 THEN RAISE EXCEPTION 'Valor de vendas inválido'; END IF;
  IF _amount = 0 THEN DELETE FROM public.booking_sales WHERE booking_id = _booking;
  ELSE
    INSERT INTO public.booking_sales (booking_id, amount, set_by) VALUES (_booking, round(_amount, 2), auth.uid())
    ON CONFLICT (booking_id) DO UPDATE SET amount = excluded.amount, set_by = excluded.set_by, set_at = now();
  END IF;
  -- Typing the sales again recalculates the commission even if a manual bonus was there before.
  UPDATE public.booking_bonuses SET source = 'comissao' WHERE booking_id = _booking AND source = 'manual' AND pct IS NOT NULL;
  PERFORM public.apply_commissions(b.job_id, _booking);
  PERFORM public.write_audit('sales_typed', 'booking', _booking, jsonb_build_object('amount', _amount));
  SELECT amount INTO out FROM public.booking_bonuses WHERE booking_id = _booking;
  RETURN coalesce(out, 0);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_booking_sales(uuid, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_booking_sales(uuid, numeric) TO authenticated;

-- Company (financeiro): commission people of an event, for the Pagamentos screen.
CREATE OR REPLACE FUNCTION public.job_commissions(_job uuid)
RETURNS TABLE(booking_id uuid, name text, role_label text, commission_pct numeric, sales numeric, typed numeric, commission numeric, manual boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, p.full_name, b.role_label, jr.commission_pct, public.booking_sales_total(b.id), s.amount, bb.amount, coalesce(bb.source = 'manual', false)
  FROM public.bookings b JOIN public.job_roles jr ON jr.id = b.job_role_id
  LEFT JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.booking_sales s ON s.booking_id = b.id
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed') AND jr.commission_pct IS NOT NULL AND b.checked_in_at IS NOT NULL
  ORDER BY p.full_name;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_commissions(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_commissions(uuid) TO authenticated;

-- Confirming an import applies the commissions.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.confirm_sales_import(uuid)'::regprocedure);
  IF position('apply_commissions' IN def) = 0 THEN
    patched := replace(def, '  UPDATE public.sales_imports SET confirmed_at = now() WHERE id = _import;',
      E'  UPDATE public.sales_imports SET confirmed_at = now() WHERE id = _import;\n  PERFORM public.apply_commissions(imp.job_id);');
    IF patched = def THEN RAISE EXCEPTION 'confirm_sales_import: update not found'; END IF;
    EXECUTE patched;
  END IF;
END $do$;
