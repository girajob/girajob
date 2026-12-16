-- Eventos ao vivo (admin): an event ended with "Encerrar" (status closed) no longer shows, and an event of several days
-- shows only while one of its days is running (or starts within 3 hours), not in the gap between days.
DO $$
DECLARE f text; def text; patched text;
  old text := 'j.status IN (''published'',''filled'',''closed'') AND j.starts_at <= now() + interval ''3 hours'' AND j.ends_at >= now()';
  new text := 'j.status IN (''published'',''filled'') AND j.starts_at <= now() + interval ''3 hours'' AND j.ends_at >= now()'
    || ' AND (NOT EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id)'
    || ' OR EXISTS (SELECT 1 FROM public.job_days jd WHERE jd.job_id = j.id AND jd.starts_at <= now() + interval ''3 hours'' AND jd.ends_at >= now()))';
BEGIN
  FOREACH f IN ARRAY ARRAY['admin_live_events()', 'admin_live_alerts()'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old IN def) = 0 THEN RAISE EXCEPTION '% não tem o filtro esperado', f; END IF;
    patched := replace(def, old, new);
    EXECUTE patched;
  END LOOP;
END $$;
