-- Clearer status when the worker gives up after being hired:
-- switch_application now records why the booking was cancelled: 'trocou_cargo' when the new application is another role
-- of the same event, 'desistiu' otherwise (another company's event is never named to this company).
-- job_cancel_info(_job) gives the company when each hire was cancelled and whether it was under 24 h before the start.

DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.switch_application(uuid, uuid, uuid, text)'::regprocedure);
  patched := replace(def, 'UPDATE public.bookings SET status=''cancelled'',cancelled_at=now(),late_cancellation=late WHERE id=b.id;',
    'UPDATE public.bookings SET status=''cancelled'',cancelled_at=now(),late_cancellation=late,cancel_reason=CASE WHEN a.job_id=target THEN ''trocou_cargo'' ELSE ''desistiu'' END WHERE id=b.id;');
  IF patched = def THEN RAISE EXCEPTION 'switch_application: statement not found'; END IF;
  EXECUTE patched;
END $do$;

CREATE OR REPLACE FUNCTION public.job_cancel_info(_job uuid)
RETURNS TABLE(booking_id uuid, cancelled_at timestamptz, late_cancellation boolean, cancel_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_member_any(j.company_id) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, b.cancelled_at, coalesce(b.late_cancellation, false), b.cancel_reason
    FROM public.bookings b
   WHERE b.job_id = _job AND b.status = 'cancelled'
     AND (b.job_role_id IS NULL OR public.member_scope(j.company_id) IS NULL OR public.scope_role_ok(j.company_id, b.job_role_id));
END $$;
REVOKE ALL ON FUNCTION public.job_cancel_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_cancel_info(uuid) TO authenticated;
