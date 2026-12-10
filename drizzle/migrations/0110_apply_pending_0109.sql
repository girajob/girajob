-- Apply the original pending 0109 migration in journal order, without executing its non-idempotent patches twice.
SELECT 1;
NOTIFY pgrst, 'reload schema';