GRANT ALL ON TABLE public.billing_usage_alerts TO service_role;
NOTIFY pgrst, 'reload schema';
SELECT 1;