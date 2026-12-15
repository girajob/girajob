-- Important notices also go by e-mail (from notificacoes@girajob.com.br, sent by the app server through Resend).
-- notifications.email marks which ones: sign-up decisions, plan contracted, GiraJob payments (due, paid, late, blocked),
-- charges beyond plan/balance, the worker's usage fee and reminders to pay the team. Everything else stays push only.
-- profiles.email_notices lets each person turn the e-mails off.

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_notices boolean NOT NULL DEFAULT true;

ALTER TABLE public.notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_channel_check;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_channel_check
  CHECK (channel = ANY (ARRAY['push'::text, 'whatsapp'::text, 'email'::text]));

-- Which notices are worth an e-mail, by title (the titles the database functions write).
CREATE OR REPLACE FUNCTION public.notice_wants_email(_title text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(_title, '') ~ ('^(Cadastro aprovado|Cadastro não aprovado|Plano contratado|Pagamento confirmado'
    || '|Pagamento da GiraJob vence em breve|Sistema bloqueado por atraso|Publicação de vagas pausada'
    || '|Pessoas além do saldo|Contratações além do plano|Parte do seu saldo vence em breve'
    || '|Pague a taxa antes do trabalho|Taxa da GiraJob em aberto|Pagamento da equipe:)')
$$;

CREATE OR REPLACE FUNCTION public.notifications_mark_email()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF public.notice_wants_email(NEW.title) THEN NEW.email := true; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notifications_mark_email ON public.notifications;
CREATE TRIGGER notifications_mark_email BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_mark_email();

-- Plan contracted: the owner gets the plan's name (and an e-mail).
CREATE OR REPLACE FUNCTION public.company_billing_tell_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.plans; c public.companies;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.plan_id IS NOT DISTINCT FROM OLD.plan_id THEN RETURN NEW; END IF;
  SELECT * INTO p FROM public.plans WHERE id = NEW.plan_id;
  SELECT * INTO c FROM public.companies WHERE id = NEW.company_id;
  IF p.id IS NULL OR c.owner_id IS NULL THEN RETURN NEW; END IF;
  PERFORM public.notify(c.owner_id, 'Plano contratado: ' || p.name,
    'O plano ' || p.name || ' está ativo para ' || c.name || '. Veja o uso e as cobranças em Meu plano.',
    '/contratante/plano', NULL, false, '{}'::jsonb);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS company_billing_tell_plan ON public.company_billing;
CREATE TRIGGER company_billing_tell_plan AFTER INSERT OR UPDATE OF plan_id ON public.company_billing
  FOR EACH ROW EXECUTE FUNCTION public.company_billing_tell_plan();

-- Usage fee left open when the company marks a worker as paid directly: tell the worker once per payment (and e-mail).
CREATE OR REPLACE FUNCTION public.payments_tell_open_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pro uuid;
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND coalesce(NEW.paid_method, '') <> 'girajob'
     AND coalesce(NEW.pro_fee_amount, 0) > 0 AND NEW.pro_fee_settled_at IS NULL AND NEW.booking_id IS NOT NULL THEN
    SELECT professional_id INTO pro FROM public.bookings WHERE id = NEW.booking_id;
    IF pro IS NULL THEN RETURN NEW; END IF;
    PERFORM public.notify(pro, 'Taxa da GiraJob em aberto',
      'A empresa marcou a sua diária como paga. Falta a taxa de uso da GiraJob de R$ '
        || replace(to_char(NEW.pro_fee_amount, 'FM999G990D00'), '.', ',')
        || '. Pague pelo Pix no app para continuar se candidatando.',
      '/profissional/ganhos', NULL, false, '{}'::jsonb);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payments_tell_open_fee ON public.payments;
CREATE TRIGGER payments_tell_open_fee AFTER UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.payments_tell_open_fee();

-- The person's choice, for the settings screen.
CREATE OR REPLACE FUNCTION public.set_my_email_notices(_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET email_notices = coalesce(_on, true) WHERE id = auth.uid();
END $$;
REVOKE ALL ON FUNCTION public.set_my_email_notices(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_email_notices(boolean) TO authenticated;
