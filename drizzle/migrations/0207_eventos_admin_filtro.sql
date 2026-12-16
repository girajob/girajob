-- Admin › Eventos e equipes: an event ended with "Encerrar" (status closed, also cancelled) goes to "Passados" and leaves
-- "Acontecendo" and "Próximos". An event of several days is "Acontecendo" only while one of its days runs (or starts
-- within 3 hours); between days it is in "Próximos". Same rule as Eventos ao vivo (0204).
DO $$
DECLARE def text;
  old text := 'WHEN ''agora'' THEN j.starts_at - interval ''3 hours'' <= now() AND j.ends_at > now()
          WHEN ''passados'' THEN j.ends_at <= now()
          WHEN ''todos'' THEN true
          ELSE j.ends_at > now() END';
  live text := '(j.status <> ''closed'' AND j.starts_at - interval ''3 hours'' <= now() AND j.ends_at > now()'
    || ' AND (NOT EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id)'
    || ' OR EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id AND jd.starts_at - interval ''3 hours'' <= now() AND jd.ends_at > now())))';
BEGIN
  def := pg_get_functiondef('public.admin_jobs_list(text, text, integer)'::regprocedure);
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'admin_jobs_list não tem o filtro esperado'; END IF;
  EXECUTE replace(def, old, 'WHEN ''agora'' THEN ' || live || '
          WHEN ''passados'' THEN (j.ends_at <= now() OR j.status = ''closed'')
          WHEN ''todos'' THEN true
          ELSE (j.status <> ''closed'' AND j.ends_at > now() AND NOT ' || live || ') END');
END $$;
