GRANT ALL ON TABLE public.campaigns, public.campaign_recipients TO service_role;
NOTIFY pgrst, 'reload schema';