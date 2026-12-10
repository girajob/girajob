-- Message from the company to the people hired for an event (push in the app, kind 'evento_alterado', urgent):
-- e.g. "the event starts earlier, be at the gate at 17:00". Anyone with 'vagas' or 'portaria' sends; 20 per event per day.
-- Who: everyone hired, only who has not entered yet, or only who is inside. History kept in job_team_messages.

CREATE TABLE IF NOT EXISTS public.job_team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  target text NOT NULL CHECK (target IN ('todos', 'nao_entraram', 'no_evento')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 3 AND 500),
  recipients integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_team_messages_job_idx ON public.job_team_messages (job_id, created_at DESC);
ALTER TABLE public.job_team_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_team_messages FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_job_team_message(_job uuid, _body text, _target text DEFAULT 'todos')
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; cname text; txt text := btrim(coalesce(_body, '')); b record; n integer := 0; mid uuid;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _target NOT IN ('todos', 'nao_entraram', 'no_evento') THEN RAISE EXCEPTION 'Escolha para quem enviar'; END IF;
  IF char_length(txt) < 3 THEN RAISE EXCEPTION 'Escreva a mensagem'; END IF;
  IF char_length(txt) > 500 THEN RAISE EXCEPTION 'A mensagem pode ter até 500 caracteres'; END IF;
  IF j.ends_at < now() - interval '1 day' THEN RAISE EXCEPTION 'Este evento já terminou'; END IF;
  IF (SELECT count(*) FROM public.job_team_messages m WHERE m.job_id = _job AND m.created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 mensagens por dia para este evento';
  END IF;
  SELECT name INTO cname FROM public.companies WHERE id = j.company_id;
  INSERT INTO public.job_team_messages (job_id, sender_id, target, body) VALUES (_job, auth.uid(), _target, txt) RETURNING id INTO mid;
  FOR b IN SELECT k.professional_id FROM public.bookings k
            WHERE k.job_id = _job AND k.status = 'confirmed'
              AND (_target = 'todos' OR (_target = 'nao_entraram' AND k.checked_in_at IS NULL)
                   OR (_target = 'no_evento' AND k.checked_in_at IS NOT NULL AND k.checked_out_at IS NULL)) LOOP
    PERFORM public.notify(b.professional_id, 'Mensagem de ' || coalesce(cname, 'a empresa') || ' · ' || j.title, txt,
      '/profissional/agenda', 'evento_alterado', true,
      jsonb_build_object('evento', j.title, 'data', to_char(j.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'mensagem', txt));
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Ninguém para receber: não há contratados nesse grupo'; END IF;
  UPDATE public.job_team_messages SET recipients = n WHERE id = mid;
  PERFORM public.write_audit('job_team_message', 'job', _job, jsonb_build_object('target', _target, 'recipients', n));
  RETURN n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.send_job_team_message(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.send_job_team_message(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.job_team_messages_list(_job uuid)
RETURNS TABLE(id uuid, target text, body text, recipients integer, created_at timestamptz, sender text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.id, m.target, m.body, m.recipients, m.created_at, split_part(coalesce(p.full_name, 'Equipe'), ' ', 1)
  FROM public.job_team_messages m LEFT JOIN public.profiles p ON p.id = m.sender_id
  WHERE m.job_id = _job ORDER BY m.created_at DESC LIMIT 30;
END $function$;
REVOKE EXECUTE ON FUNCTION public.job_team_messages_list(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.job_team_messages_list(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
