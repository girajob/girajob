GRANT ALL ON public.substitute_calls, public.substitute_call_invites TO service_role;
NOTIFY pgrst, 'reload schema';