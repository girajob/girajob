-- Portal home: what needs the company's attention now, each item only for people with the matching permission.
-- Returns one row per item with anything pending: key, count, how many jobs it touches, the first (closest) job and an amount when it is money.
CREATE OR REPLACE FUNCTION public.company_attention(_company uuid)
RETURNS TABLE(key text, total bigint, jobs bigint, job_id uuid, amount numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE vagas boolean; gate boolean; money boolean; occ boolean;
BEGIN
  IF NOT (public.company_member_any(_company) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  vagas := public.company_can(_company, 'vagas');
  gate := vagas OR public.company_can(_company, 'portaria');
  money := public.company_can(_company, 'financeiro');
  occ := public.company_can(_company, 'ocorrencias');

  IF gate THEN
    -- Confirmed people who have not entered 15 minutes after their start, while the event is on.
    RETURN QUERY SELECT 'atrasados'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.checked_in_at IS NULL
        AND b.starts_at + interval '15 minutes' < now() AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF vagas THEN
    RETURN QUERY SELECT 'sem_confirmar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY b.starts_at))[1], NULL::numeric
      FROM public.bookings b
      WHERE b.company_id = _company AND b.status = 'confirmed' AND b.confirmed_at IS NULL AND b.checked_in_at IS NULL
        AND b.starts_at > now() AND b.starts_at < now() + interval '48 hours'
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'candidatos_novos'::text, count(*), count(DISTINCT a.job_id), (array_agg(a.job_id ORDER BY j.starts_at))[1], NULL::numeric
      FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
      WHERE j.company_id = _company AND a.status = 'applied' AND j.status IN ('published', 'filled') AND j.starts_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'vagas_sobrando'::text, count(*), count(*), (array_agg(x.id ORDER BY x.starts_at))[1], sum(x.missing)::numeric
      FROM (SELECT j.id, j.starts_at, j.positions - (SELECT count(*) FROM public.bookings b WHERE b.job_id = j.id AND b.status <> 'cancelled') AS missing
              FROM public.jobs j
             WHERE j.company_id = _company AND j.status = 'published' AND j.starts_at > now() AND j.starts_at < now() + interval '72 hours') x
      WHERE x.missing > 0
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'recusadas'::text, count(*), count(*), (array_agg(j.id ORDER BY j.reviewed_at DESC))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'recusada' AND j.ends_at > now()
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'em_analise'::text, count(*), count(*), (array_agg(j.id ORDER BY j.submitted_at))[1], NULL::numeric
      FROM public.jobs j
      WHERE j.company_id = _company AND j.status = 'draft' AND j.approval = 'pendente' AND j.submitted_at IS NOT NULL AND j.ends_at > now()
      HAVING count(*) > 0;
  END IF;

  IF money THEN
    RETURN QUERY SELECT 'nao_recebi'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY p.not_received_at))[1], sum(p.gross_amount)
      FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
      WHERE p.company_id = _company AND p.kind = 'service' AND p.dispute_status = 'aberta'
      HAVING count(*) > 0;
    -- People who worked at a finished event the company pays itself and who are not marked as paid yet.
    RETURN QUERY SELECT 'a_pagar'::text, count(*), count(DISTINCT b.job_id), (array_agg(b.job_id ORDER BY j.ends_at))[1],
        sum(coalesce(b.pay_amount, j.pay_amount))
      FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
      WHERE b.company_id = _company AND j.payer = 'company' AND j.ends_at < now()
        AND b.status <> 'cancelled' AND b.checked_in_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.kind = 'service' AND p.status = 'paid')
      HAVING count(*) > 0;
    RETURN QUERY SELECT 'deposito_girajob'::text, count(*), count(*), NULL::uuid, sum(coalesce(nullif(p.total_charge, 0), p.gross_amount))
      FROM public.payments p
      WHERE p.company_id = _company AND p.kind = 'payout_deposit' AND p.status = 'pending'
      HAVING count(*) > 0;
  END IF;

  IF occ THEN
    RETURN QUERY SELECT 'ocorrencias'::text, count(*), count(DISTINCT i.job_id), (array_agg(i.job_id ORDER BY i.created_at))[1], NULL::numeric
      FROM public.incidents i
      WHERE i.company_id = _company AND i.against = 'empresa' AND i.kind = 'ocorrencia' AND i.status = 'aguarda_resposta' AND i.replied_at IS NULL
      HAVING count(*) > 0;
  END IF;
END $function$;
REVOKE EXECUTE ON FUNCTION public.company_attention(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_attention(uuid) TO authenticated;
