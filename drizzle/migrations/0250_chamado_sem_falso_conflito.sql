-- Found in the full event-day simulation: the time-conflict check counted the person's OWN application to this same event.
-- Result: whoever applied to the event and was not hired showed as "ocupado" in Chamar substituto and could not accept
-- the call ("Você já tem outro trabalho nesse horário"); reserve people whose call expired could not be hired now either.
-- Now the person's application to this event is left out of the check (other events still count).
CREATE OR REPLACE FUNCTION public.own_application_on(_pro uuid, _job uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.applications WHERE job_id = _job AND professional_id = _pro AND status <> 'withdrawn' LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.own_application_on(uuid, uuid) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('public.answer_substitute_call(uuid, boolean)'::regprocedure);
  IF position('public.application_day_conflict(me, j.id, NULL)' IN def) = 0 THEN RAISE EXCEPTION 'answer_substitute_call: trecho não encontrado'; END IF;
  EXECUTE replace(def, 'public.application_day_conflict(me, j.id, NULL)', 'public.application_day_conflict(me, j.id, public.own_application_on(me, j.id))');

  def := pg_get_functiondef('public.substitute_options(uuid)'::regprocedure);
  IF position('public.application_day_conflict(p.id, _job, NULL)' IN def) = 0 THEN RAISE EXCEPTION 'substitute_options: trecho não encontrado'; END IF;
  EXECUTE replace(def, 'public.application_day_conflict(p.id, _job, NULL)', 'public.application_day_conflict(p.id, _job, public.own_application_on(p.id, _job))');

  def := pg_get_functiondef('public.hire_from_reserve_now(uuid, uuid, uuid[], timestamptz, text)'::regprocedure);
  IF position('public.application_day_conflict(pid, j.id, NULL)' IN def) = 0 THEN RAISE EXCEPTION 'hire_from_reserve_now: trecho não encontrado'; END IF;
  EXECUTE replace(def, 'public.application_day_conflict(pid, j.id, NULL)', 'public.application_day_conflict(pid, j.id, public.own_application_on(pid, j.id))');
END $$;
NOTIFY pgrst, 'reload schema';

-- Also found: "Profissional atrasado" went only to the owner. Gate staff and members with 'vagas' (within their area)
-- are the ones at the door, so they get it too.
DO $$
DECLARE def text; a text := '    n := n + 1;';
BEGIN
  def := pg_get_functiondef('public.process_late_checkins(timestamptz, uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'process_late_checkins: trecho não encontrado'; END IF;
  def := replace(def, 'SELECT k.id, k.job_id, k.role_label,', 'SELECT k.id, k.job_id, k.job_role_id, k.company_id, k.role_label,');
  EXECUTE replace(def, a, '    PERFORM public.notify(m.user_id, ''Profissional atrasado'',
      b.full_name || '' ainda não fez a entrada'' || coalesce('' · '' || b.role_label, '''') || '' · '' || b.title || ''.'',
      ''/portaria/'' || b.job_id, ''empresa_atraso'', true, ''{}''::jsonb)
    FROM public.company_members m
    WHERE m.company_id = b.company_id AND m.status = ''ativo'' AND m.user_id IS NOT NULL AND m.user_id IS DISTINCT FROM b.owner_id
      AND (''portaria'' = ANY(m.perms) OR ''vagas'' = ANY(m.perms))
      AND (m.scope_categories IS NULL OR (
            EXISTS (SELECT 1 FROM public.job_roles r WHERE r.id = b.job_role_id AND r.category_id = ANY(m.scope_categories))
            AND (m.scope_jobs IS NULL OR b.job_id = ANY(m.scope_jobs))));
' || a);
END $$;
