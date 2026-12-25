-- Pagamentos da empresa: quanto já foi pago em cada evento (diárias pagas + bônus de quem foi pago),
-- o mesmo "Já pago" da tela do evento, para a lista de concluídos e o resumo do mês.
CREATE OR REPLACE FUNCTION public.company_paid_by_job(_company uuid)
RETURNS TABLE(job_id uuid, paid_amount numeric, paid_people integer, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.company_can(_company, 'financeiro') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, coalesce(sum(x.paid + CASE WHEN x.paid > 0 THEN x.bonus ELSE 0 END), 0)::numeric,
         (count(*) FILTER (WHERE x.paid > 0))::int, j.status::text
  FROM public.jobs j
  LEFT JOIN LATERAL (
    SELECT b.id,
           coalesce((SELECT sum(p.gross_amount) FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid'), 0) AS paid,
           coalesce((SELECT bb.amount FROM public.booking_bonuses bb WHERE bb.booking_id = b.id), 0) AS bonus
    FROM public.bookings b WHERE b.job_id = j.id) x ON true
  WHERE j.company_id = _company AND j.status <> 'draft'
  GROUP BY j.id;
END $$;
REVOKE ALL ON FUNCTION public.company_paid_by_job(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_paid_by_job(uuid) TO authenticated;
