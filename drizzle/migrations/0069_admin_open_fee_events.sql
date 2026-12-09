-- Admin: the events behind a worker's open usage fees (event, company, date, daily pay, fee, when the company paid).
CREATE OR REPLACE FUNCTION public.admin_pro_open_fee_rows(_pro uuid)
RETURNS TABLE(payment_id uuid, job_id uuid, title text, company text, starts_at timestamptz, gross numeric, fee numeric, paid_at timestamptz, paid_method text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT pay.id, j.id, j.title, c.name, b.starts_at, pay.gross_amount, pay.pro_fee_amount, pay.paid_at, pay.paid_method
  FROM public.payments pay
  JOIN public.bookings b ON b.id = pay.booking_id
  JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = j.company_id
  WHERE b.professional_id = _pro AND pay.kind = 'service' AND pay.pro_fee_amount > 0
    AND pay.paid_at IS NOT NULL AND pay.paid_method IN ('pix', 'dinheiro', 'outro')
    AND pay.not_received_at IS NULL AND pay.pro_fee_settled_at IS NULL
  ORDER BY b.starts_at;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pro_open_fee_rows(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pro_open_fee_rows(uuid) TO authenticated;
