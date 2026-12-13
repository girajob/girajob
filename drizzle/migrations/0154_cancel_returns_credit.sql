-- Cancelling an event (before it starts, nobody arrived or entered) gives the event back to the company's plan:
-- it stops counting in the month, a single-event credit returns, an open extra-event charge is dropped.
CREATE OR REPLACE FUNCTION public.cancel_job(_job uuid, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; r text := nullif(left(btrim(coalesce(_reason, '')), 300), ''); n timestamptz := now();
        b record; a record; hired integer := 0; told integer := 0;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job FOR UPDATE;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') OR public.member_scope(j.company_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Sem permissão'; END IF;
  IF r IS NULL OR char_length(r) < 3 THEN RAISE EXCEPTION 'Diga o motivo do cancelamento: os contratados vão ler'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'Esta vaga já está encerrada'; END IF;
  IF j.starts_at <= n THEN RAISE EXCEPTION 'O evento já começou: use Encerrar e, se precisar, Dispensar quem não entrou'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings k WHERE k.job_id = _job AND (k.checked_in_at IS NOT NULL OR k.arrived_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'Já tem gente que chegou ou entrou: o evento aconteceu, use Encerrar'; END IF;

  -- The reserve first, so cancelling the hires below calls nobody.
  FOR a IN SELECT w.id, ap.professional_id FROM public.waitlist w JOIN public.applications ap ON ap.id = w.application_id
            WHERE ap.job_id = _job AND w.status IN ('aguardando', 'chamado') LOOP
    UPDATE public.waitlist SET status = 'saiu' WHERE id = a.id;
  END LOOP;

  PERFORM set_config('girajob.release_at', n::text, true);
  FOR b IN SELECT k.id, k.professional_id, k.application_id, k.role_label, k.starts_at FROM public.bookings k
            WHERE k.job_id = _job AND k.status = 'confirmed' LOOP
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = n, late_cancellation = false, cancel_reason = 'evento_cancelado' WHERE id = b.id;
    DELETE FROM public.service_qr_tokens WHERE booking_id = b.id;
    hired := hired + 1;
    PERFORM public.notify(b.professional_id, 'Evento cancelado: ' || j.title,
      'A empresa cancelou o evento de ' || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
        || coalesce(' (' || b.role_label || ')', '') || '. Motivo: ' || r || ' Isso não conta contra você.',
      '/profissional/agenda', NULL, true, jsonb_build_object('job', j.id));
  END LOOP;
  PERFORM set_config('girajob.release_at', '', true);

  FOR a IN SELECT ap.id, ap.professional_id, ap.status FROM public.applications ap
            WHERE ap.job_id = _job AND ap.status IN ('applied', 'in_review', 'approved', 'hired') LOOP
    UPDATE public.applications SET status = 'rejected' WHERE id = a.id;
    IF a.status <> 'hired' THEN
      told := told + 1;
      PERFORM public.notify(a.professional_id, 'Evento cancelado: ' || j.title,
        'A empresa cancelou este evento, então a sua candidatura foi encerrada. Motivo: ' || r,
        '/profissional/candidaturas', NULL, false, jsonb_build_object('job', j.id));
    END IF;
  END LOOP;

  UPDATE public.substitute_calls SET closed_at = coalesce(closed_at, n) WHERE job_id = _job;
  -- The event did not happen: it does not count in the plan, a single-event credit comes back and an extra-event charge
  -- still open is dropped (as when GiraJob refuses a job).
  IF j.billing_source = 'avulsa' THEN
    UPDATE public.company_billing SET credits = credits + 1, updated_at = n WHERE company_id = j.company_id;
  ELSIF j.billing_source = 'excedente' THEN
    UPDATE public.payments SET status = 'cancelled', updated_at = n WHERE idempotency_key = 'excedente:' || j.id::text AND status = 'pending';
  END IF;
  UPDATE public.jobs SET status = 'closed', cancelled_at = n, cancel_note = r, billing_source = NULL, billing_counted_at = NULL WHERE id = _job;
  PERFORM public.write_audit('job_cancelled', 'job', _job, jsonb_build_object('reason', r, 'hired', hired, 'applicants', told, 'billing_returned', j.billing_source));
  RETURN jsonb_build_object('hired', hired, 'applicants', told);
END $$;
REVOKE ALL ON FUNCTION public.cancel_job(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_job(uuid, text) TO authenticated;
