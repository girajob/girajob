GRANT ALL ON TABLE public.booking_sales TO service_role;
NOTIFY pgrst, 'reload schema';
SELECT 1;