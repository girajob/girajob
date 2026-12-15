-- "Comissionado": a person hired in a role without commission (a cashier who works the tables) gets a % of their own
-- sales in this event. bookings.commission_pct overrides the role's; NULL = the role's (or none).
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS commission_pct numeric(5,2);
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_commission_pct_check;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_commission_pct_check CHECK (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 50));

CREATE OR REPLACE FUNCTION public.booking_commission_pct(_booking uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT nullif(coalesce(b.commission_pct, jr.commission_pct), 0)
  FROM public.bookings b LEFT JOIN public.job_roles jr ON jr.id = b.job_role_id WHERE b.id = _booking;
$$;

-- Company (financeiro): mark or unmark a person as comissionado (0 = no commission, even if the role has one).
CREATE OR REPLACE FUNCTION public.set_booking_commission(_booking uuid, _pct numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; j public.jobs; before numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.company_can(b.company_id, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF b.status NOT IN ('confirmed', 'completed') THEN RAISE EXCEPTION 'Esta contratação foi cancelada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF j.payer <> 'company' THEN RAISE EXCEPTION 'Em vagas pagas pela GiraJob, combine a comissão com o suporte'; END IF;
  IF _pct IS NULL OR _pct < 0 OR _pct > 50 THEN RAISE EXCEPTION 'Comissão de 0 a 50%%'; END IF;
  before := public.booking_commission_pct(_booking);
  UPDATE public.bookings SET commission_pct = round(_pct, 2) WHERE id = _booking;
  IF _pct = 0 THEN
    DELETE FROM public.booking_bonuses WHERE booking_id = _booking AND source = 'comissao';
  ELSE
    PERFORM public.apply_commissions(b.job_id, _booking);
    IF before IS DISTINCT FROM round(_pct, 2) THEN
      PERFORM public.notify(b.professional_id, 'Você é comissionado neste evento',
        'Em ' || j.title || ' você recebe ' || replace(rtrim(rtrim(round(_pct, 2)::text, '0'), '.'), '.', ',') || '% das suas vendas, além da diária.',
        '/profissional/agenda', 'pagamento', false, jsonb_build_object('booking', _booking));
    END IF;
  END IF;
  PERFORM public.write_audit('commission_set', 'booking', _booking, jsonb_build_object('pct', _pct));
END $$;
REVOKE EXECUTE ON FUNCTION public.set_booking_commission(uuid, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_booking_commission(uuid, numeric) TO authenticated;

-- Commissions use the person's own % when set.
CREATE OR REPLACE FUNCTION public.apply_commissions(_job uuid, _booking uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; sales numeric; amt numeric; had public.booking_bonuses; n integer := 0; title text;
BEGIN
  SELECT j.title INTO title FROM public.jobs j WHERE j.id = _job;
  FOR r IN SELECT b.id, b.company_id, b.professional_id, public.booking_commission_pct(b.id) AS pct
             FROM public.bookings b
            WHERE b.job_id = _job AND (_booking IS NULL OR b.id = _booking) AND b.status IN ('confirmed', 'completed') LOOP
    IF r.pct IS NULL THEN CONTINUE; END IF;
    SELECT * INTO had FROM public.booking_bonuses WHERE booking_id = r.id;
    IF had.booking_id IS NOT NULL AND had.source = 'manual' THEN CONTINUE; END IF;
    sales := public.booking_sales_total(r.id);
    amt := round(sales * r.pct / 100, 2);
    IF amt <= 0 THEN
      DELETE FROM public.booking_bonuses WHERE booking_id = r.id AND source = 'comissao';
      CONTINUE;
    END IF;
    INSERT INTO public.booking_bonuses (booking_id, company_id, amount, pct, note, source, sales_amount, created_by)
    VALUES (r.id, r.company_id, least(amt, 100000), r.pct,
      'Comissão de ' || replace(rtrim(rtrim(r.pct::text, '0'), '.'), '.', ',') || '% sobre R$ ' || replace(to_char(sales, 'FM999999990.00'), '.', ','), 'comissao', sales,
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

-- Everyone hired, with their commission (people without one are the candidates for "Comissionado").
DROP FUNCTION IF EXISTS public.job_commissions(uuid);
CREATE FUNCTION public.job_commissions(_job uuid)
RETURNS TABLE(booking_id uuid, name text, role_label text, commission_pct numeric, from_role boolean, sales numeric, typed numeric, commission numeric,
  manual boolean, entered boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, p.full_name, b.role_label, public.booking_commission_pct(b.id), b.commission_pct IS NULL AND jr.commission_pct IS NOT NULL,
    public.booking_sales_total(b.id), s.amount, bb.amount, coalesce(bb.source = 'manual', false),
    b.checked_in_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.booking_days d WHERE d.booking_id = b.id AND d.checked_in_at IS NOT NULL)
  FROM public.bookings b LEFT JOIN public.job_roles jr ON jr.id = b.job_role_id
  LEFT JOIN public.profiles p ON p.id = b.professional_id
  LEFT JOIN public.booking_sales s ON s.booking_id = b.id
  LEFT JOIN public.booking_bonuses bb ON bb.booking_id = b.id
  WHERE b.job_id = _job AND b.status IN ('confirmed', 'completed')
  ORDER BY public.booking_commission_pct(b.id) IS NULL, p.full_name;
END $$;
REVOKE EXECUTE ON FUNCTION public.job_commissions(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_commissions(uuid) TO authenticated;
