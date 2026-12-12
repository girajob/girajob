SELECT 1;
GRANT ALL ON TABLE public.company_rating_access TO service_role;
NOTIFY pgrst, 'reload schema';