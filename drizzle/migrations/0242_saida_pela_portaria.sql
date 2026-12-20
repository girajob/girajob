-- Founder's rule: on events with a gate (jobs.gate_validation), the exit is registered by the gate, like the entry.
-- The worker no longer registers their own exit from the phone there; they use "Preciso sair antes" when urgent.
-- If the gate forgets, the automatic exit at the end still counts as a normal exit. Events without a gate keep the
-- worker's own exit in the last 30 minutes.
DO $$
DECLARE def text; a text := 'IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION ''Saída já registrada''; END IF;';
BEGIN
  def := pg_get_functiondef('public.check_out_by_location(uuid, numeric, numeric)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'check_out_by_location: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, a || '
  IF coalesce((SELECT j.gate_validation FROM public.jobs j WHERE j.id = b.job_id), false) THEN
    RAISE EXCEPTION ''A saída é registrada pela portaria. Passe na portaria ao sair; se precisar sair antes, toque em Preciso sair antes.'';
  END IF;');
END $$;
