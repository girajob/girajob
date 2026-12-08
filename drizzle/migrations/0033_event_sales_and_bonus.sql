-- Texto 14: vendas do evento (relatório importado), análise dos caixas e bônus. Only additions.
-- The company's own sales report is matched to the hired team. CPFs in the report are only used to match
-- inside create_sales_import and are never stored.

CREATE TABLE public.sales_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
  source_format text NOT NULL CHECK (source_format IN ('xlsx', 'csv', 'pdf')),
  has_hours boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);
CREATE UNIQUE INDEX sales_imports_one_per_job ON public.sales_imports (job_id);

CREATE TABLE public.sales_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id uuid NOT NULL REFERENCES public.sales_imports(id) ON DELETE CASCADE,
  position integer NOT NULL,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  code text CHECK (code IS NULL OR length(code) <= 60),
  debit numeric(12,2) NOT NULL DEFAULT 0,
  credit numeric(12,2) NOT NULL DEFAULT 0,
  cash numeric(12,2) NOT NULL DEFAULT 0,
  pix numeric(12,2) NOT NULL DEFAULT 0,
  other numeric(12,2) NOT NULL DEFAULT 0,
  total numeric(12,2) NOT NULL,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  matched_by text CHECK (matched_by IN ('cpf', 'codigo', 'manual')),
  ignored boolean NOT NULL DEFAULT false
);
CREATE INDEX sales_lines_import ON public.sales_lines (import_id);

CREATE TABLE public.sales_hours (
  import_id uuid NOT NULL REFERENCES public.sales_imports(id) ON DELETE CASCADE,
  hour smallint NOT NULL CHECK (hour BETWEEN 0 AND 23),
  amount numeric(12,2) NOT NULL,
  PRIMARY KEY (import_id, hour)
);

-- "Caixa 03 = Diego": remembered per company so the next file links by itself.
CREATE TABLE public.sales_code_links (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code_key text NOT NULL CHECK (length(code_key) BETWEEN 1 AND 120),
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, code_key)
);

CREATE TABLE public.booking_bonuses (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0 AND amount <= 100000),
  pct numeric(5,2) CHECK (pct IS NULL OR (pct > 0 AND pct <= 500)),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.sales_imports, public.sales_lines, public.sales_hours, public.sales_code_links, public.booking_bonuses TO authenticated;
GRANT ALL ON public.sales_imports, public.sales_lines, public.sales_hours, public.sales_code_links, public.booking_bonuses TO service_role;
ALTER TABLE public.sales_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_code_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_bonuses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads sales imports" ON public.sales_imports FOR SELECT TO authenticated
  USING (public.owns_company(company_id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "owner reads sales lines" ON public.sales_lines FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.sales_imports i WHERE i.id = import_id AND (public.owns_company(i.company_id) OR public.has_role(auth.uid(), 'admin'))));
CREATE POLICY "owner reads sales hours" ON public.sales_hours FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.sales_imports i WHERE i.id = import_id AND (public.owns_company(i.company_id) OR public.has_role(auth.uid(), 'admin'))));
CREATE POLICY "owner reads code links" ON public.sales_code_links FOR SELECT TO authenticated
  USING (public.owns_company(company_id));
CREATE POLICY "owner and professional read bonuses" ON public.booking_bonuses FOR SELECT TO authenticated
  USING (public.owns_company(company_id) OR public.has_role(auth.uid(), 'admin')
         OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = booking_id AND b.professional_id = auth.uid()));

CREATE FUNCTION public.sales_code_key(_text text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(regexp_replace(lower(btrim(coalesce(_text, ''))), '\s+', ' ', 'g'), '')
$$;

-- Saves (or replaces) the report of one job and links what it can: CPF, then remembered codes.
CREATE FUNCTION public.create_sales_import(_job uuid, _file_name text, _format text, _lines jsonb, _hours jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; imp uuid; l jsonb; n int := 0; v_cpf text; v_key text; b_id uuid; how text; tot numeric;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(j.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.starts_at > now() THEN RAISE EXCEPTION 'Importe as vendas depois que o evento começar'; END IF;
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN RAISE EXCEPTION 'O arquivo não tem linhas de venda'; END IF;
  IF jsonb_array_length(_lines) > 500 THEN RAISE EXCEPTION 'O arquivo tem mais de 500 pessoas'; END IF;

  DELETE FROM public.sales_imports WHERE job_id = _job;
  INSERT INTO public.sales_imports (job_id, company_id, file_name, source_format, has_hours)
  VALUES (_job, j.company_id, left(_file_name, 200), _format, jsonb_typeof(_hours) = 'array' AND jsonb_array_length(_hours) > 0)
  RETURNING id INTO imp;

  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    n := n + 1;
    b_id := NULL; how := NULL;
    v_cpf := regexp_replace(coalesce(l->>'cpf', ''), '\D', '', 'g');
    IF length(v_cpf) = 11 THEN
      SELECT bk.id INTO b_id FROM public.bookings bk JOIN public.profiles p ON p.id = bk.professional_id
       WHERE bk.job_id = _job AND bk.status IN ('confirmed', 'completed') AND p.cpf = v_cpf LIMIT 1;
      IF b_id IS NOT NULL THEN how := 'cpf'; END IF;
    END IF;
    IF b_id IS NULL THEN
      v_key := public.sales_code_key(coalesce(nullif(l->>'code', ''), l->>'label'));
      SELECT bk.id INTO b_id FROM public.sales_code_links k JOIN public.bookings bk ON bk.professional_id = k.professional_id
       WHERE k.company_id = j.company_id AND k.code_key = v_key AND bk.job_id = _job AND bk.status IN ('confirmed', 'completed') LIMIT 1;
      IF b_id IS NOT NULL THEN how := 'codigo'; END IF;
    END IF;
    tot := coalesce(nullif(l->>'total', '')::numeric,
      coalesce(nullif(l->>'debit', '')::numeric, 0) + coalesce(nullif(l->>'credit', '')::numeric, 0) + coalesce(nullif(l->>'cash', '')::numeric, 0)
      + coalesce(nullif(l->>'pix', '')::numeric, 0) + coalesce(nullif(l->>'other', '')::numeric, 0));
    INSERT INTO public.sales_lines (import_id, position, label, code, debit, credit, cash, pix, other, total, booking_id, matched_by)
    VALUES (imp, n, left(coalesce(nullif(btrim(l->>'label'), ''), 'Linha ' || n), 120), left(nullif(btrim(l->>'code'), ''), 60),
            coalesce(nullif(l->>'debit', '')::numeric, 0), coalesce(nullif(l->>'credit', '')::numeric, 0), coalesce(nullif(l->>'cash', '')::numeric, 0),
            coalesce(nullif(l->>'pix', '')::numeric, 0), coalesce(nullif(l->>'other', '')::numeric, 0), tot, b_id, how);
  END LOOP;

  IF jsonb_typeof(_hours) = 'array' THEN
    INSERT INTO public.sales_hours (import_id, hour, amount)
    SELECT imp, (h->>'hour')::smallint, sum((h->>'amount')::numeric)
    FROM jsonb_array_elements(_hours) h WHERE (h->>'hour')::int BETWEEN 0 AND 23 GROUP BY 2;
  END IF;

  PERFORM public.write_audit('sales_import', 'job', _job, jsonb_build_object('import', imp, 'lines', n, 'format', _format));
  RETURN imp;
END $function$;

-- Links one line to a hired person (or ignores it) and remembers the code for the next file.
CREATE FUNCTION public.link_sales_line(_line uuid, _booking uuid DEFAULT NULL, _ignore boolean DEFAULT false, _remember boolean DEFAULT true)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_line public.sales_lines; imp public.sales_imports; pro uuid;
BEGIN
  SELECT * INTO v_line FROM public.sales_lines WHERE id = _line;
  SELECT * INTO imp FROM public.sales_imports WHERE id = v_line.import_id;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(imp.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF coalesce(_ignore, false) THEN
    UPDATE public.sales_lines SET booking_id = NULL, matched_by = NULL, ignored = true WHERE id = _line;
    RETURN;
  END IF;
  IF _booking IS NULL THEN
    UPDATE public.sales_lines SET booking_id = NULL, matched_by = NULL, ignored = false WHERE id = _line;
    RETURN;
  END IF;
  SELECT professional_id INTO pro FROM public.bookings WHERE id = _booking AND job_id = imp.job_id AND status IN ('confirmed', 'completed');
  IF pro IS NULL THEN RAISE EXCEPTION 'Essa pessoa não está na equipe deste evento'; END IF;
  UPDATE public.sales_lines SET booking_id = _booking, matched_by = 'manual', ignored = false WHERE id = _line;
  IF coalesce(_remember, true) AND public.sales_code_key(coalesce(v_line.code, v_line.label)) IS NOT NULL THEN
    INSERT INTO public.sales_code_links (company_id, code_key, professional_id)
    VALUES (imp.company_id, public.sales_code_key(coalesce(v_line.code, v_line.label)), pro)
    ON CONFLICT (company_id, code_key) DO UPDATE SET professional_id = excluded.professional_id, updated_at = now();
  END IF;
END $function$;

CREATE FUNCTION public.confirm_sales_import(_import uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE imp public.sales_imports; pending int;
BEGIN
  SELECT * INTO imp FROM public.sales_imports WHERE id = _import;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(imp.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT count(*) INTO pending FROM public.sales_lines WHERE import_id = _import AND booking_id IS NULL AND NOT ignored;
  IF pending > 0 THEN RAISE EXCEPTION 'Ainda há % linha(s) sem pessoa. Escolha quem é ou ignore.', pending; END IF;
  UPDATE public.sales_imports SET confirmed_at = now() WHERE id = _import;
  PERFORM public.write_audit('sales_import_confirmed', 'job', imp.job_id, jsonb_build_object('import', _import));
END $function$;

-- One row per hired person with sales in the confirmed report, plus their history with this company.
CREATE FUNCTION public.sales_team_analysis(_job uuid)
 RETURNS TABLE(booking_id uuid, professional_id uuid, name text, role_label text, worked_hours numeric,
               debit numeric, credit numeric, cash numeric, pix numeric, other numeric, total numeric,
               prev_events integer, prev_per_hour numeric, bonus_amount numeric, bonus_pct numeric)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT (public.owns_company(j.company_id) OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  WITH mine AS (
    SELECT sl.booking_id AS bid, sum(sl.debit) d, sum(sl.credit) c, sum(sl.cash) ca, sum(sl.pix) px, sum(sl.other) o, sum(sl.total) t
    FROM public.sales_lines sl JOIN public.sales_imports si ON si.id = sl.import_id
    WHERE si.job_id = _job AND si.confirmed_at IS NOT NULL AND sl.booking_id IS NOT NULL AND NOT sl.ignored
    GROUP BY sl.booking_id
  ), past AS (
    SELECT bk.professional_id AS pid, count(DISTINCT si.job_id)::int AS events,
           sum(sl.total) / nullif(sum(extract(epoch FROM (bk.checked_out_at - bk.checked_in_at)) / 3600), 0) AS per_hour
    FROM public.sales_lines sl
    JOIN public.sales_imports si ON si.id = sl.import_id AND si.confirmed_at IS NOT NULL
    JOIN public.bookings bk ON bk.id = sl.booking_id
    WHERE si.company_id = j.company_id AND si.job_id <> _job AND NOT sl.ignored
      AND bk.checked_in_at IS NOT NULL AND bk.checked_out_at > bk.checked_in_at
    GROUP BY bk.professional_id
  )
  SELECT b.id, b.professional_id, p.full_name, b.role_label,
         CASE WHEN b.checked_in_at IS NOT NULL AND b.checked_out_at > b.checked_in_at
              THEN round((extract(epoch FROM (b.checked_out_at - b.checked_in_at)) / 3600)::numeric, 2) END,
         m.d, m.c, m.ca, m.px, m.o, m.t, coalesce(pa.events, 0), round(pa.per_hour, 2), bb.amount, bb.pct
  FROM mine m
  JOIN public.bookings b ON b.id = m.bid
  JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN past pa ON pa.pid = b.professional_id
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  ORDER BY m.t DESC;
END $function$;

-- Bonus is the company's choice. Amount 0 removes it. Only for jobs the company pays itself.
CREATE FUNCTION public.set_booking_bonus(_booking uuid, _amount numeric, _pct numeric DEFAULT NULL, _note text DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.bookings; j public.jobs; had numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.owns_company(b.company_id) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF b.status NOT IN ('confirmed', 'completed') THEN RAISE EXCEPTION 'Esta contratação foi cancelada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF j.payer <> 'company' THEN RAISE EXCEPTION 'Em vagas pagas pela GiraJob, combine o bônus com o suporte'; END IF;
  SELECT amount INTO had FROM public.booking_bonuses WHERE booking_id = _booking;
  IF coalesce(_amount, 0) <= 0 THEN
    DELETE FROM public.booking_bonuses WHERE booking_id = _booking;
    PERFORM public.write_audit('bonus_removed', 'booking', _booking, '{}'::jsonb);
    RETURN;
  END IF;
  IF _amount > 100000 THEN RAISE EXCEPTION 'Bônus muito alto'; END IF;
  INSERT INTO public.booking_bonuses (booking_id, company_id, amount, pct, note)
  VALUES (_booking, b.company_id, round(_amount, 2), _pct, left(nullif(btrim(_note), ''), 200))
  ON CONFLICT (booking_id) DO UPDATE SET amount = excluded.amount, pct = excluded.pct, note = excluded.note, updated_at = now();
  PERFORM public.write_audit('bonus_set', 'booking', _booking, jsonb_build_object('amount', round(_amount, 2), 'pct', _pct));
  IF had IS NULL OR round(_amount, 2) > had THEN
    PERFORM public.notify(b.professional_id, 'Você ganhou um bônus!',
      (SELECT name FROM public.companies WHERE id = b.company_id) || ' deu a você um bônus de R$ '
        || replace(to_char(round(_amount, 2), 'FM999999990D00'), '.', ',') || ' no ' || j.title || '.',
      '/profissional/ganhos', 'pagamento', false, jsonb_build_object('booking', _booking));
  END IF;
END $function$;

-- my_earnings now also returns the bonus.
DROP FUNCTION public.my_earnings(date);
CREATE FUNCTION public.my_earnings(_month date)
 RETURNS TABLE(booking_id uuid, job_id uuid, job_title text, company_name text, role_label text,
               starts_at timestamptz, ends_at timestamptz, entry_at timestamptz, exit_at timestamptz,
               gross numeric, pro_fee numeric, net numeric, payment_id uuid, status text,
               paid_method text, paid_at timestamptz, payer text, not_received_at timestamptz, bonus numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT b.id, j.id, j.title, c.name, b.role_label, b.starts_at, b.ends_at, b.checked_in_at, b.checked_out_at,
         coalesce(pay.gross_amount, b.pay_amount, j.pay_amount), pay.pro_fee_amount, pay.net_amount,
         pay.id, coalesce(pay.status, 'pending'), pay.paid_method, pay.paid_at, j.payer, pay.not_received_at, bb.amount
  FROM public.bookings b
  JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = j.company_id
  LEFT JOIN public.payments pay ON pay.booking_id = b.id AND pay.kind = 'service'
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  WHERE b.professional_id = auth.uid()
    AND b.status IN ('confirmed', 'completed')
    AND date_trunc('month', b.starts_at AT TIME ZONE 'America/Sao_Paulo') = date_trunc('month', _month::timestamp)
  ORDER BY b.starts_at
$function$;

REVOKE EXECUTE ON FUNCTION public.sales_code_key(text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.create_sales_import(uuid, text, text, jsonb, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.link_sales_line(uuid, uuid, boolean, boolean) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.confirm_sales_import(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.sales_team_analysis(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_booking_bonus(uuid, numeric, numeric, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.my_earnings(date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sales_code_key(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_sales_import(uuid, text, text, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_sales_line(uuid, uuid, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_sales_import(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sales_team_analysis(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_booking_bonus(uuid, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_earnings(date) TO authenticated;
