-- Payments page: one line per event with what is still open, so the page can show "A pagar" first,
-- upcoming events apart and finished ones (everyone paid, nothing open) in a green history.
CREATE OR REPLACE FUNCTION public.company_payment_overview(_company uuid)
RETURNS TABLE(job_id uuid, title text, starts_at timestamptz, ends_at timestamptz, payer text,
  hired integer, entered integer, paid integer, to_pay integer, to_pay_amount numeric, open_disputes integer, deposit_open boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.company_can(_company, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, j.title, j.starts_at, j.ends_at, j.payer::text,
    count(b.id)::integer,
    count(b.id) FILTER (WHERE b.checked_in_at IS NOT NULL)::integer,
    count(b.id) FILTER (WHERE p.status = 'paid')::integer,
    -- open: a pending payment, or someone who entered and has no payment line yet
    count(b.id) FILTER (WHERE p.status = 'pending' OR (p.id IS NULL AND b.checked_in_at IS NOT NULL))::integer,
    coalesce(sum(coalesce(p.gross_amount, b.pay_amount, j.pay_amount)) FILTER (WHERE p.status = 'pending' OR (p.id IS NULL AND b.checked_in_at IS NOT NULL)), 0),
    count(b.id) FILTER (WHERE p.dispute_status IN ('aberta', 'respondida', 'com_girajob'))::integer,
    j.payer = 'girajob' AND EXISTS (SELECT 1 FROM public.payments d WHERE d.idempotency_key = 'payout:' || j.id::text AND d.status <> 'paid')
  FROM public.jobs j
  JOIN public.bookings b ON b.job_id = j.id AND b.status IN ('confirmed', 'completed')
  LEFT JOIN public.payments p ON p.booking_id = b.id AND p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded')
  WHERE j.company_id = _company
  GROUP BY j.id
  ORDER BY j.starts_at DESC;
END $$;
REVOKE ALL ON FUNCTION public.company_payment_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_payment_overview(uuid) TO authenticated;
