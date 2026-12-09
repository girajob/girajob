REVOKE ALL ON TABLE public.notification_delivery_credentials FROM anon, authenticated;
GRANT ALL ON TABLE public.notification_delivery_credentials TO service_role;
NOTIFY pgrst, 'reload schema';