SELECT 1;
GRANT ALL ON TABLE public.training_materials, public.training_progress, public.training_questions TO service_role;
NOTIFY pgrst, 'reload schema';