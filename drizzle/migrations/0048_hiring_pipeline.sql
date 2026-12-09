-- Hiring pipeline of one job: the stage each person is at (applied -> hired -> confirmed -> entered -> left -> paid)
-- and a manual "confirm your presence" reminder. The reminder never sets a deadline nor releases anyone:
-- only the automatic 24-hour request (process_presence) does that.

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS confirm_reminded_at timestamptz;

CREATE OR REPLACE FUNCTION public.job_pipeline(_job uuid)
RETURNS TABLE(
  application_id uuid, booking_id uuid, professional_id uuid, full_name text, avatar_url text, role_label text,
  stage text, applied_at timestamptz, starts_at timestamptz, confirm_deadline timestamptz, confirmed_at timestamptz,
  reminded_at timestamptz, checked_in_at timestamptz, checked_out_at timestamptz, paid_at timestamptz, cancel_reason text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_member_any(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN QUERY
  SELECT a.id, b.id, a.professional_id, p.full_name, p.avatar_url,
    coalesce(b.role_label, r.label),
    CASE
      WHEN b.id IS NULL THEN CASE a.status
        WHEN 'applied' THEN 'candidatou' WHEN 'in_review' THEN 'candidatou'
        WHEN 'approved' THEN 'aprovado' WHEN 'rejected' THEN 'recusado'
        WHEN 'withdrawn' THEN 'desistiu' ELSE 'contratado' END
      WHEN b.status = 'cancelled' THEN 'cancelado'
      WHEN b.status = 'no_show' THEN 'faltou'
      WHEN pay.paid_at IS NOT NULL THEN 'pago'
      WHEN b.checked_out_at IS NOT NULL OR b.status = 'completed' THEN 'saiu'
      WHEN b.checked_in_at IS NOT NULL THEN 'entrou'
      WHEN b.confirmed_at IS NOT NULL THEN 'confirmado'
      ELSE 'aguardando_confirmacao'
    END,
    a.created_at, coalesce(b.starts_at, j.starts_at), b.confirm_deadline, b.confirmed_at, b.confirm_reminded_at,
    b.checked_in_at, b.checked_out_at, pay.paid_at, b.cancel_reason
  FROM public.applications a
  JOIN public.profiles p ON p.id = a.professional_id
  LEFT JOIN public.job_roles r ON r.id = a.job_role_id
  LEFT JOIN LATERAL (
    SELECT k.* FROM public.bookings k WHERE k.application_id = a.id ORDER BY k.created_at DESC LIMIT 1
  ) b ON true
  LEFT JOIN LATERAL (
    SELECT max(x.paid_at) AS paid_at FROM public.payments x WHERE b.id IS NOT NULL AND x.booking_id = b.id AND x.kind = 'service'
  ) pay ON true
  WHERE a.job_id = _job
  ORDER BY a.created_at;
END $function$;
REVOKE EXECUTE ON FUNCTION public.job_pipeline(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_pipeline(uuid) TO authenticated;

-- Sends "Confirme sua presença" to hired people who have not confirmed yet (all of them, or the ones given).
-- At most one reminder per person every 2 hours. Returns how many got it and how many were skipped for that limit.
CREATE OR REPLACE FUNCTION public.remind_presence(_job uuid, _bookings uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; b record; sent int := 0; recent int := 0;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  FOR b IN SELECT k.id, k.professional_id, k.role_label, k.starts_at, k.confirm_reminded_at
             FROM public.bookings k
            WHERE k.job_id = _job AND k.status = 'confirmed' AND k.confirmed_at IS NULL
              AND k.checked_in_at IS NULL AND k.starts_at > now()
              AND (_bookings IS NULL OR k.id = ANY(_bookings))
            FOR UPDATE OF k LOOP
    IF b.confirm_reminded_at IS NOT NULL AND b.confirm_reminded_at > now() - interval '2 hours' THEN
      recent := recent + 1;
      CONTINUE;
    END IF;
    UPDATE public.bookings SET confirm_reminded_at = now() WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Confirme sua presença',
      j.title || coalesce(' · ' || b.role_label, '') || ' em ' || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '. Toque para confirmar.',
      '/profissional/confirmar/' || b.id, 'confirmar_presenca', false,
      jsonb_build_object('cargo', coalesce(b.role_label, j.title), 'evento', j.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
    sent := sent + 1;
  END LOOP;
  IF sent > 0 THEN
    PERFORM public.write_audit('presence_reminder', 'job', _job, jsonb_build_object('sent', sent));
  END IF;
  RETURN jsonb_build_object('sent', sent, 'recent', recent);
END $function$;
REVOKE EXECUTE ON FUNCTION public.remind_presence(uuid, uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remind_presence(uuid, uuid[]) TO authenticated;
