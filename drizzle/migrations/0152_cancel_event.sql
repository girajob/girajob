-- "Cancelar evento" (before it starts) is different from "Encerrar" (the event happened and is over).
-- cancel_job(_job, _reason): perm 'vagas' (and not a limited area manager); only before the start. It records the reason
-- (jobs.cancelled_at / cancel_note), empties the reserve, cancels every active hire with cancel_reason 'evento_cancelado'
-- (no late-cancellation penalty, the reserve is not called), closes open applications and the job, and tells everyone:
-- hired people urgently with the reason, open applicants and the reserve with a normal notice.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS cancelled_at timestamptz, ADD COLUMN IF NOT EXISTS cancel_note text;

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
  UPDATE public.jobs SET status = 'closed', cancelled_at = n, cancel_note = r WHERE id = _job;
  PERFORM public.write_audit('job_cancelled', 'job', _job, jsonb_build_object('reason', r, 'hired', hired, 'applicants', told));
  RETURN jsonb_build_object('hired', hired, 'applicants', told);
END $$;
REVOKE ALL ON FUNCTION public.cancel_job(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_job(uuid, text) TO authenticated;

-- Closing a job before it starts must go through cancel_job (so the team is told); the robot and admins are not people
-- of the company, and a job closed by cancel_job carries cancelled_at.
CREATE OR REPLACE FUNCTION public.guard_close_before_start()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' AND OLD.status <> 'draft' AND NEW.starts_at > now()
     AND NEW.cancelled_at IS NULL AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'O evento ainda não começou: use Cancelar evento, que avisa a equipe';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_guard_close_before_start ON public.jobs;
CREATE TRIGGER jobs_guard_close_before_start BEFORE UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.guard_close_before_start();
