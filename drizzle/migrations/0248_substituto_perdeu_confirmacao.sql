-- Founder's request (Carol, Xande event): people who lost the job for not confirming could not be hired back —
-- their application is 'withdrawn', so neither Contratar nor Chamar substituto listed them.
-- Now Chamar substituto lists them first ("Perdeu a vaga por não confirmar"); whoever accepts comes back hired and confirmed.
DO $$
DECLARE def text;
  a text := 'SELECT w.professional_id AS pid, 0 AS rank, ''reserva''::text AS src FROM public.waitlist w';
BEGIN
  def := pg_get_functiondef('public.substitute_options(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'substitute_options: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, 'SELECT k.professional_id AS pid, 0 AS rank, ''perdeu_confirmacao''::text AS src FROM public.bookings k
      WHERE k.job_id = _job AND k.status = ''cancelled'' AND k.cancel_reason = ''sem_resposta''
    UNION ALL
    ' || replace(a, 'SELECT w.professional_id AS pid, 0 AS rank', 'SELECT w.professional_id, 0'));
END $$;
NOTIFY pgrst, 'reload schema';
