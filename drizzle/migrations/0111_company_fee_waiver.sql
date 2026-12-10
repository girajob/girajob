-- Per company: do not charge the GiraJob fee to the workers of its events (e.g. a launch partner).
--   company_fee_waivers (admin only): optional end date, counted by the event date (America/Sao_Paulo).
--   pro_fee_for_company(company, event start, gross) = 0 while the waiver covers the event, else pro_fee_for(gross).
--   generate_payment_list and payment_for_booking use it. Turning the waiver on also clears the fee of payments of
--   covered events that were not settled yet (pending, or paid by the company with the fee still open).

CREATE TABLE IF NOT EXISTS public.company_fee_waivers (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  until date,
  note text,
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_fee_waivers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_fee_waivers FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.fee_waived(_company uuid, _event_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.company_fee_waivers w
    WHERE w.company_id = _company
      AND (w.until IS NULL OR (_event_at AT TIME ZONE 'America/Sao_Paulo')::date <= w.until)
  )
$$;

CREATE OR REPLACE FUNCTION public.pro_fee_for_company(_company uuid, _event_at timestamptz, _gross numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.fee_waived(_company, _event_at) THEN 0 ELSE public.pro_fee_for(_gross) END
$$;

DO $do$
DECLARE f text; def text; patched text;
BEGIN
  FOREACH f IN ARRAY ARRAY['generate_payment_list(uuid)', 'payment_for_booking(uuid)'] LOOP
    def := pg_get_functiondef(('public.' || f)::regprocedure);
    patched := replace(def, 'public.pro_fee_for(', 'public.pro_fee_for_company(j.company_id, j.starts_at, ');
    IF patched = def THEN RAISE EXCEPTION '%: fee call not found', f; END IF;
    EXECUTE patched;
  END LOOP;
END $do$;

-- Admin: turn the waiver on (optional end date) or off.
CREATE OR REPLACE FUNCTION public.admin_set_fee_waiver(_company uuid, _on boolean, _until date DEFAULT NULL, _note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = _company) THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
  IF NOT _on THEN
    DELETE FROM public.company_fee_waivers WHERE company_id = _company;
    PERFORM public.write_audit('fee_waiver_off', 'company', _company, '{}'::jsonb);
    RETURN 0;
  END IF;
  IF _until IS NOT NULL AND _until < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data final já passou'; END IF;
  INSERT INTO public.company_fee_waivers (company_id, until, note, set_by, set_at)
  VALUES (_company, _until, left(nullif(btrim(_note), ''), 200), auth.uid(), now())
  ON CONFLICT (company_id) DO UPDATE SET until = excluded.until, note = excluded.note, set_by = excluded.set_by, set_at = now();
  -- Fees not settled yet on covered events go to zero.
  UPDATE public.payments p
     SET fee_amount = p.fee_amount - p.pro_fee_amount, net_amount = p.gross_amount, pro_fee_amount = 0, updated_at = now()
    FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
   WHERE p.booking_id = b.id AND p.kind = 'service' AND j.company_id = _company AND p.pro_fee_amount > 0
     AND public.fee_waived(_company, j.starts_at)
     AND (p.status = 'pending' OR (p.status = 'paid' AND p.pro_fee_settled_at IS NULL AND coalesce(p.paid_method, '') <> 'girajob'));
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.write_audit('fee_waiver_on', 'company', _company, jsonb_build_object('until', _until, 'cleared', n));
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.admin_fee_waivers()
RETURNS TABLE(company_id uuid, until date, note text, set_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT w.company_id, w.until, w.note, w.set_at FROM public.company_fee_waivers w;
END $$;

-- Worker job page: "Sem taxa da GiraJob neste evento".
CREATE OR REPLACE FUNCTION public.job_fee_waived(_job uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce((SELECT public.fee_waived(j.company_id, j.starts_at) FROM public.jobs j WHERE j.id = _job), false)
$$;

REVOKE ALL ON FUNCTION public.fee_waived(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pro_fee_for_company(uuid, timestamptz, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_fee_waiver(uuid, boolean, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_fee_waivers() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.job_fee_waived(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_fee_waiver(uuid, boolean, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fee_waivers() TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_fee_waived(uuid) TO authenticated;
