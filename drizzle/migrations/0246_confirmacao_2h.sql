-- Founder's rule (Carol's Xande event lost people at 6h33 for a 18h33 event): nobody loses the job while there is time.
-- 1. Deadline to confirm = 2 hours before the start (was 12). The request still goes out 24 h before.
-- 2. Last call: an urgent notice 2 hours before the deadline (4 h before the start), once per booking.
-- 3. Whoever loses the job for not confirming is told (before, only the company was).
UPDATE public.platform_settings SET value = '2'::jsonb WHERE key = 'confirmacao_horas_antes';
INSERT INTO public.platform_settings (key, value) VALUES ('confirmacao_horas_antes', '2'::jsonb) ON CONFLICT (key) DO NOTHING;

-- Open requests already made with the old deadline get the new one (never earlier than it was).
UPDATE public.bookings SET confirm_deadline = starts_at - interval '2 hours'
 WHERE status = 'confirmed' AND confirmed_at IS NULL AND checked_in_at IS NULL
   AND confirm_deadline IS NOT NULL AND confirm_deadline > now() AND confirm_deadline < starts_at - interval '2 hours';

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS confirm_last_call_at timestamptz;

CREATE OR REPLACE FUNCTION public.process_confirm_last_call(_now timestamptz DEFAULT now(), _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; sent int := 0;
BEGIN
  FOR b IN SELECT k.id, k.professional_id, k.role_label, k.confirm_deadline, j.title
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.checked_in_at IS NULL
              AND k.confirm_deadline IS NOT NULL AND k.confirm_last_call_at IS NULL
              AND k.confirm_deadline > _now AND k.confirm_deadline <= _now + interval '2 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    UPDATE public.bookings SET confirm_last_call_at = _now WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Último aviso: confirme sua presença',
      b.title || coalesce(' · ' || b.role_label, '') || '. Confirme até ' || to_char(b.confirm_deadline AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI')
        || ' ou a vaga passa para outra pessoa.',
      '/profissional/confirmar/' || b.id, 'confirmar_presenca', true, '{}'::jsonb);
    sent := sent + 1;
  END LOOP;
  RETURN sent;
END $$;
REVOKE ALL ON FUNCTION public.process_confirm_last_call(timestamptz, uuid) FROM PUBLIC, anon, authenticated;

-- Run the last call in the 5-minute robot, before releasing anyone.
DO $$
DECLARE def text; a text := 'hours := public.setting_number(''confirmacao_horas_antes'', 12);';
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'process_presence_and_waitlist: trecho não encontrado'; END IF;
  def := replace(def, a, 'hours := public.setting_number(''confirmacao_horas_antes'', 2);
  PERFORM public.process_confirm_last_call(_now, _job);');
  -- Never release after the start (reopening a started job fails and would stop the robot); a no-show is handled at closing.
  a := 'k.confirm_deadline <= _now AND k.checked_in_at IS NULL';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'process_presence_and_waitlist: trecho de liberação não encontrado'; END IF;
  def := replace(def, a, a || ' AND k.starts_at > _now AND k.arrived_at IS NULL AND EXISTS (SELECT 1 FROM public.jobs jj WHERE jj.id = k.job_id AND jj.starts_at > _now)');
  EXECUTE def;
END $$;

-- Tell the person who lost the job.
DO $$
DECLARE def text; a text := 'PERFORM public.write_audit(''presence_'' || _reason, ''booking'', b.id, jsonb_build_object(''late_cancellation'', late));';
BEGIN
  def := pg_get_functiondef('public.release_booking_internal(uuid, text, timestamptz)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'release_booking_internal: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, a || '
  IF _reason = ''sem_resposta'' THEN
    PERFORM public.notify(b.professional_id, ''Você perdeu a vaga por não confirmar'',
      j.title || coalesce('' · '' || b.role_label, '''') || ''. A presença não foi confirmada até '' || to_char(b.confirm_deadline AT TIME ZONE ''America/Sao_Paulo'', ''DD/MM "às" HH24:MI'')
        || '' e a vaga passou para outra pessoa. Se ainda puder ir, fale com a empresa.'',
      ''/profissional/vagas/'' || j.id, ''evento_alterado'', true, ''{}''::jsonb);
  END IF;');
END $$;
