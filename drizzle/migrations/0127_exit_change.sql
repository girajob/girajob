-- Changing the exit later: back to 'turno' (normal, clears the outcome) or between paid and unpaid while not paid yet.
-- A line cancelled by an unpaid exit comes back as pending when the exit becomes paid again.
CREATE OR REPLACE FUNCTION public.end_work_early(_booking uuid, _outcome text, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; n timestamptz := now(); note text := nullif(left(btrim(coalesce(_note, '')), 300), '');
        pay public.payments; msg text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR NOT (public.company_can(b.company_id, 'vagas') OR public.company_can(b.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _outcome NOT IN ('turno', 'liberado_sem_pagamento', 'dispensado_sem_pagamento', 'dispensado_pago') THEN RAISE EXCEPTION 'Escolha como foi a saída'; END IF;
  IF _outcome = 'turno' AND b.exit_outcome IS NULL THEN RETURN jsonb_build_object('outcome', 'turno'); END IF;
  IF _outcome = 'dispensado_sem_pagamento' AND note IS NULL THEN RAISE EXCEPTION 'Escreva o motivo de dispensar sem pagamento'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'A pessoa ainda não entrou: use Dispensar na lista da equipe'; END IF;
  IF b.status = 'cancelled' THEN RAISE EXCEPTION 'Contratação cancelada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT * INTO pay FROM public.payments WHERE booking_id = b.id AND kind = 'service' AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1;
  IF _outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento') AND pay.id IS NULL THEN NULL; END IF;
  IF _outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento') AND pay.id IS NOT NULL AND pay.status <> 'pending' THEN
    RAISE EXCEPTION 'O pagamento desta pessoa já foi feito: não dá mais para tirar o pagamento';
  END IF;
  IF b.checked_out_at IS NULL THEN
    INSERT INTO public.checkins (booking_id, kind, at, method, reason, validated_by)
      VALUES (b.id, 'saida', n, 'portaria', CASE _outcome WHEN 'liberado_sem_pagamento' THEN 'Liberado sem pagamento' WHEN 'dispensado_sem_pagamento' THEN 'Dispensado sem pagamento' ELSE 'Dispensado com pagamento' END || coalesce(': ' || note, ''), auth.uid());
    UPDATE public.bookings SET checked_out_at = n WHERE id = b.id;
  END IF;
  UPDATE public.bookings SET exit_outcome = nullif(_outcome, 'turno'), exit_note = CASE WHEN _outcome = 'turno' THEN NULL ELSE note END,
    exit_set_by = auth.uid(), exit_set_at = n, exit_fee_waived = CASE WHEN _outcome = 'dispensado_pago' THEN exit_fee_waived ELSE false END WHERE id = b.id;
  IF _outcome IN ('liberado_sem_pagamento', 'dispensado_sem_pagamento') AND pay.id IS NOT NULL THEN
    UPDATE public.payments SET status = 'cancelled' WHERE id = pay.id;  -- pending line removed: no pay, no GiraJob fee
  ELSIF _outcome IN ('turno', 'dispensado_pago') AND pay.id IS NULL THEN
    -- changed back to a paid exit: the line cancelled before comes back as pending (same idempotency key)
    UPDATE public.payments SET status = 'pending' WHERE id = (SELECT x.id FROM public.payments x WHERE x.booking_id = b.id AND x.kind = 'service' AND x.status = 'cancelled' ORDER BY x.created_at DESC LIMIT 1);
  END IF;
  msg := CASE _outcome
    WHEN 'turno' THEN 'A empresa corrigiu a sua saída para saída normal: você recebe a diária.'
    WHEN 'liberado_sem_pagamento' THEN 'Você foi liberado antes do fim e, como não completou o dia, não há diária a receber.'
    WHEN 'dispensado_sem_pagamento' THEN 'Você foi dispensado do evento sem pagamento.'
    ELSE 'Você foi dispensado do evento e vai receber a diária normalmente.' END;
  PERFORM public.notify(b.professional_id, 'Saída registrada: ' || j.title, msg || coalesce(' Motivo: ' || note, '') || ' Se discordar, fale com a GiraJob pela Ajuda.',
    '/profissional/agenda', 'evento_alterado', true, '{}'::jsonb);
  PERFORM public.write_audit('end_work_early', 'booking', b.id, jsonb_build_object('outcome', _outcome, 'note', note, 'job_id', b.job_id));
  RETURN jsonb_build_object('outcome', _outcome, 'checked_out_at', coalesce(b.checked_out_at, n));
END $$;
