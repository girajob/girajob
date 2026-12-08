DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('public.expand_job_role(uuid, integer, boolean)'::regprocedure);
  IF position('cat := coalesce(r.category_id, j.category_id);' in def) = 0 THEN RAISE EXCEPTION 'expand_job_role: expected line not found'; END IF;
  def := replace(def, 'cat := coalesce(r.category_id, j.category_id);', 'cat := r.category_id; -- the event category mirrors another role, so it is not a fallback');
  EXECUTE def;
END $do$;