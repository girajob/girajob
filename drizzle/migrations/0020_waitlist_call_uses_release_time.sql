CREATE OR REPLACE FUNCTION public.booking_cancelled_calls_waitlist()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- The release routine shares its clock for this transaction, so the reserve deadline counts from the release.
  PERFORM public.call_waitlist_internal(NEW.job_id, NEW.job_role_id,
    coalesce(nullif(current_setting('girajob.release_at', true), '')::timestamptz, now()));
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.booking_cancelled_calls_waitlist() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.release_booking_internal(_booking uuid, _reason text, _now timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; j public.jobs; late boolean; pro_name text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking FOR UPDATE;
  IF NOT FOUND OR b.status <> 'confirmed' THEN RETURN; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id FOR UPDATE;
  late := b.starts_at - _now < interval '24 hours';
  PERFORM set_config('girajob.release_at', _now::text, true);
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = _now, late_cancellation = late, cancel_reason = _reason WHERE id = b.id;
  PERFORM set_config('girajob.release_at', '', true);
  DELETE FROM public.service_qr_tokens WHERE booking_id = b.id;
  UPDATE public.applications SET status = 'withdrawn' WHERE id = b.application_id AND status = 'hired';
  IF j.status = 'filled' AND NOT EXISTS (SELECT 1 FROM public.companies WHERE id = j.company_id AND blocked) THEN
    UPDATE public.jobs SET status = 'published' WHERE id = j.id;
  END IF;
  SELECT coalesce(full_name, 'Um profissional') INTO pro_name FROM public.profiles WHERE id = b.professional_id;
  PERFORM public.write_audit('presence_' || _reason, 'booking', b.id, jsonb_build_object('late_cancellation', late));
  PERFORM public.notify((SELECT owner_id FROM public.companies WHERE id = j.company_id),
    coalesce(pro_name, 'Um profissional') || CASE WHEN _reason = 'sem_resposta' THEN ' não confirmou presença em ' ELSE ' avisou que não vai em ' END
      || coalesce(b.role_label, j.title) || '. A vaga voltou a ficar aberta.',
    j.title, '/contratante/vagas/' || j.id, 'empresa_desistencia', late,
    jsonb_build_object('cargo', coalesce(b.role_label, j.title), 'evento', j.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
END $$;
REVOKE EXECUTE ON FUNCTION public.release_booking_internal(uuid, text, timestamptz) FROM public, anon, authenticated;