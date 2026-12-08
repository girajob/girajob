-- Texto 7: ganhos, disponibilidade e termos do profissional. Only additions.

-- Days the professional can or can't work: a weekly rule (weekday) or one specific day (day) that overrides it.
CREATE TABLE public.availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  weekday smallint CHECK (weekday BETWEEN 0 AND 6),
  day date,
  available boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT availability_weekday_or_day CHECK ((weekday IS NULL) <> (day IS NULL))
);
CREATE UNIQUE INDEX availability_one_per_weekday ON public.availability (professional_id, weekday) WHERE weekday IS NOT NULL;
CREATE UNIQUE INDEX availability_one_per_day ON public.availability (professional_id, day) WHERE day IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.availability TO authenticated;
GRANT ALL ON public.availability TO service_role;
ALTER TABLE public.availability ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own availability" ON public.availability FOR ALL TO authenticated
  USING (professional_id = auth.uid()) WITH CHECK (professional_id = auth.uid());
CREATE POLICY "admin reads availability" ON public.availability FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- How far the professional is willing to travel.
ALTER TABLE public.profiles ADD COLUMN max_distance_km integer
  CONSTRAINT profiles_max_distance_allowed CHECK (max_distance_km IN (5, 10, 20, 50));

-- Every acceptance is a new row; nothing is updated or deleted, so the history stays.
CREATE TABLE public.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  item text NOT NULL CHECK (item IN ('termos', 'privacidade', 'maioridade', 'localizacao', 'whatsapp_vagas', 'banco_talentos')),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 20),
  accepted boolean NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_user_item_latest ON public.consents (user_id, item, accepted_at DESC);
GRANT SELECT, INSERT ON public.consents TO authenticated;
GRANT ALL ON public.consents TO service_role;
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own consents" ON public.consents FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "add own consents" ON public.consents FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND accepted_at > now() - interval '1 minute');

-- The professional's jobs of one month (America/Sao_Paulo), with hours and pay status.
CREATE FUNCTION public.my_earnings(_month date)
 RETURNS TABLE(booking_id uuid, job_id uuid, job_title text, company_name text, role_label text,
               starts_at timestamptz, ends_at timestamptz, entry_at timestamptz, exit_at timestamptz,
               gross numeric, pro_fee numeric, net numeric, payment_id uuid, status text,
               paid_method text, paid_at timestamptz, payer text, not_received_at timestamptz)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT b.id, j.id, j.title, c.name, b.role_label, b.starts_at, b.ends_at, b.checked_in_at, b.checked_out_at,
         coalesce(pay.gross_amount, b.pay_amount, j.pay_amount), pay.pro_fee_amount, pay.net_amount,
         pay.id, coalesce(pay.status, 'pending'), pay.paid_method, pay.paid_at, j.payer, pay.not_received_at
  FROM public.bookings b
  JOIN public.jobs j ON j.id = b.job_id
  JOIN public.companies c ON c.id = j.company_id
  LEFT JOIN public.payments pay ON pay.booking_id = b.id AND pay.kind = 'service'
  WHERE b.professional_id = auth.uid()
    AND b.status IN ('confirmed', 'completed')
    AND date_trunc('month', b.starts_at AT TIME ZONE 'America/Sao_Paulo') = date_trunc('month', _month::timestamp)
  ORDER BY b.starts_at
$function$;
REVOKE EXECUTE ON FUNCTION public.my_earnings(date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_earnings(date) TO authenticated;
