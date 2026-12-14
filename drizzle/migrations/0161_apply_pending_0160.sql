GRANT ALL ON TABLE public.mp_charges TO service_role;
NOTIFY pgrst, 'reload schema';
SELECT 1;