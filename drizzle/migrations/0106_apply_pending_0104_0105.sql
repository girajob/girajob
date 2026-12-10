-- Apply the pending 0104 and 0105 migrations in their existing journal order.
GRANT ALL ON TABLE public.identity_checks TO service_role;
NOTIFY pgrst, 'reload schema';