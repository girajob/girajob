GRANT ALL ON TABLE public.payment_followups TO service_role;
NOTIFY pgrst, 'reload schema';