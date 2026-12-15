GRANT ALL ON TABLE public.job_days, public.booking_days TO service_role;
NOTIFY pgrst, 'reload schema';
SELECT 1;