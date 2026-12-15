-- A job sent for GiraJob's review (company not trusted) gets the same checks as a direct publish:
-- start in the future and a daily pay. Before, the review gate turned it into a draft first and skipped them.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.jobs_review_gate()'::regprocedure);
  patched := replace(def, '      IF TG_OP = ''INSERT'' OR OLD.approval <> ''pendente'' OR OLD.submitted_at IS NULL THEN
        NEW.submitted_at := now();
      END IF;',
'      IF NEW.starts_at <= now() THEN RAISE EXCEPTION ''A data de início deve estar no futuro''; END IF;
      IF coalesce(NEW.pay_amount, 0) <= 0 THEN RAISE EXCEPTION ''Informe o valor da diária''; END IF;
      IF TG_OP = ''INSERT'' OR OLD.approval <> ''pendente'' OR OLD.submitted_at IS NULL THEN
        NEW.submitted_at := now();
      END IF;');
  IF patched = def THEN RAISE EXCEPTION 'jobs_review_gate: statement not found'; END IF;
  EXECUTE patched;
END $do$;
