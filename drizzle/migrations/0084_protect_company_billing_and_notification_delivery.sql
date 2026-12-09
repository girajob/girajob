CREATE OR REPLACE FUNCTION public.guard_company_ownership() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT coalesce(public.has_role((select auth.uid()), 'admin'::public.app_role), false) THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN
      RAISE EXCEPTION 'A propriedade da empresa só pode mudar pelo convite de ativação ou pela GiraJob.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_company_ownership() FROM public, anon, authenticated;
CREATE TRIGGER companies_00_guard_ownership BEFORE UPDATE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.guard_company_ownership();

CREATE OR REPLACE FUNCTION public.guard_job_billing_fields() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.billing_source IS NOT NULL OR NEW.billing_counted_at IS NOT NULL THEN
        RAISE EXCEPTION 'A cobrança da vaga é calculada pela GiraJob.' USING ERRCODE = '42501';
      END IF;
    ELSE
      IF NEW.billing_source IS DISTINCT FROM OLD.billing_source OR NEW.billing_counted_at IS DISTINCT FROM OLD.billing_counted_at
         OR (OLD.billing_source IS NOT NULL AND NEW.company_id IS DISTINCT FROM OLD.company_id) THEN
        RAISE EXCEPTION 'A cobrança da vaga é calculada pela GiraJob.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_job_billing_fields() FROM public, anon, authenticated;
CREATE TRIGGER jobs_00_guard_billing_fields BEFORE INSERT OR UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.guard_job_billing_fields();

CREATE TABLE public.notification_delivery_credentials (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  token uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '6 hours')
);
GRANT ALL ON public.notification_delivery_credentials TO service_role;
ALTER TABLE public.notification_delivery_credentials ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.notification_delivery_credentials IS 'Service-only per-notice capability. Never expose these credentials to application users.';

CREATE OR REPLACE FUNCTION public.verify_notification_delivery(_id uuid, _token uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.notification_delivery_credentials WHERE notification_id = _id AND token = _token AND expires_at > now());
$$;
REVOKE EXECUTE ON FUNCTION public.verify_notification_delivery(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_notification_delivery(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.dispatch_notification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u text; capability uuid;
BEGIN
  INSERT INTO public.notification_delivery_credentials(notification_id) VALUES (NEW.id) RETURNING token INTO capability;
  BEGIN
    FOR u IN SELECT jsonb_array_elements_text(value) FROM public.platform_settings WHERE key = 'notify_webhook_urls' LOOP
      PERFORM net.http_post(url := u, body := jsonb_build_object('id', NEW.id, 'token', capability), headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 10000);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.dispatch_notification() FROM public, anon, authenticated;
NOTIFY pgrst, 'reload schema';