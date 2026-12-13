-- Campaigns (admin only): a push to approved workers of a city (or a radius around it, optionally one function, optionally
-- only people who already worked), with the city's open jobs, asking them to share in their WhatsApp groups with their own
-- referral link. Tracks sent / opened / shared, and sign-ups and applications that came from the recipients' links.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IS NULL OR kind = ANY (ARRAY[
  'contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia','empresa_atraso',
  'ocorrencia','pagamento','nova_candidatura','admin_empresa','admin_vaga','admin_cadastro','campanha']));
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_kind_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind = ANY (ARRAY[
  'contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia','empresa_atraso',
  'ocorrencia','pagamento','nova_candidatura','admin_empresa','admin_vaga','admin_cadastro','campanha']));

CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  city text NOT NULL,
  state text NOT NULL,
  radius_km integer,                       -- NULL = only people whose city is this one
  category_id uuid REFERENCES public.professional_categories(id) ON DELETE SET NULL,
  only_worked boolean NOT NULL DEFAULT false,
  title text NOT NULL,
  body text NOT NULL,
  job_ids uuid[] NOT NULL DEFAULT '{}',
  sent_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.campaign_recipients (
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  opened_at timestamptz,
  shared_at timestamptz,
  PRIMARY KEY (campaign_id, professional_id)
);
CREATE INDEX IF NOT EXISTS campaign_recipients_pro ON public.campaign_recipients(professional_id);
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_recipients ENABLE ROW LEVEL SECURITY;  -- no policies: functions only

-- Who would get it. The center of a radius is the average position of approved workers registered in that city.
CREATE OR REPLACE FUNCTION public.campaign_audience(_city text, _state text, _radius_km integer, _category uuid, _only_worked boolean)
RETURNS TABLE(professional_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE clat numeric; clng numeric;
BEGIN
  IF _radius_km IS NOT NULL THEN
    SELECT avg(p.approx_lat), avg(p.approx_lng) INTO clat, clng FROM public.profiles p
      WHERE public.category_key(p.city) = public.category_key(_city) AND upper(coalesce(p.state, '')) = upper(_state) AND p.approx_lat IS NOT NULL;
    IF clat IS NULL THEN
      SELECT avg(j.approx_lat), avg(j.approx_lng) INTO clat, clng FROM public.jobs j
        WHERE public.category_key(j.city) = public.category_key(_city) AND upper(coalesce(j.state, '')) = upper(_state) AND j.approx_lat IS NOT NULL;
    END IF;
  END IF;
  RETURN QUERY
  SELECT p.id FROM public.profiles p
  WHERE p.status = 'approved' AND public.has_role(p.id, 'professional')
    AND CASE WHEN _radius_km IS NULL OR clat IS NULL
             THEN public.category_key(p.city) = public.category_key(_city) AND upper(coalesce(p.state, '')) = upper(_state)
             ELSE p.approx_lat IS NOT NULL AND public.distance_m(p.approx_lat, p.approx_lng, clat, clng) <= _radius_km * 1000 END
    AND (_category IS NULL OR EXISTS (SELECT 1 FROM public.professional_categories_map m WHERE m.professional_id = p.id AND m.category_id = _category))
    AND (NOT coalesce(_only_worked, false) OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.checked_in_at IS NOT NULL))
    AND NOT EXISTS (SELECT 1 FROM public.professional_suspensions s WHERE s.professional_id = p.id AND s.until > now())
  LIMIT 5000;
END $$;
REVOKE ALL ON FUNCTION public.campaign_audience(text, text, integer, uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_campaign_preview(_city text, _state text, _radius_km integer DEFAULT NULL, _category uuid DEFAULT NULL, _only_worked boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer; jobs jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT count(*) INTO n FROM public.campaign_audience(_city, _state, _radius_km, _category, _only_worked);
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'starts_at', j.starts_at, 'pay', j.pay_amount, 'company', c.name) ORDER BY j.starts_at), '[]'::jsonb)
    INTO jobs
    FROM public.jobs j JOIN public.companies c ON c.id = j.company_id
    WHERE j.status = 'published' AND j.approval = 'aprovada' AND j.starts_at > now()
      AND public.category_key(j.city) = public.category_key(_city) AND upper(coalesce(j.state, '')) = upper(_state);
  RETURN jsonb_build_object('people', n, 'jobs', jobs,
    'last_campaign', (SELECT max(created_at) FROM public.campaigns WHERE public.category_key(city) = public.category_key(_city) AND upper(state) = upper(_state)));
END $$;

CREATE OR REPLACE FUNCTION public.admin_send_campaign(_city text, _state text, _radius_km integer, _category uuid, _only_worked boolean,
                                                       _title text, _body text, _job_ids uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c uuid; pid uuid; n integer := 0; t text := btrim(coalesce(_title, '')); b text := btrim(coalesce(_body, ''));
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF length(t) < 3 OR length(t) > 80 THEN RAISE EXCEPTION 'O título precisa ter de 3 a 80 letras'; END IF;
  IF length(b) < 10 OR length(b) > 400 THEN RAISE EXCEPTION 'O texto precisa ter de 10 a 400 letras'; END IF;
  IF btrim(coalesce(_city, '')) = '' OR btrim(coalesce(_state, '')) = '' THEN RAISE EXCEPTION 'Escolha a cidade e o estado'; END IF;
  IF EXISTS (SELECT 1 FROM public.campaigns WHERE public.category_key(city) = public.category_key(_city) AND upper(state) = upper(_state)
             AND created_at > now() - interval '24 hours') THEN
    RAISE EXCEPTION 'Já saiu uma campanha para esta cidade nas últimas 24 horas';
  END IF;
  INSERT INTO public.campaigns(created_by, city, state, radius_km, category_id, only_worked, title, body, job_ids)
    VALUES (auth.uid(), btrim(_city), upper(btrim(_state)), _radius_km, _category, coalesce(_only_worked, false), t, b, coalesce(_job_ids, '{}'))
    RETURNING id INTO c;
  FOR pid IN SELECT a.professional_id FROM public.campaign_audience(_city, _state, _radius_km, _category, _only_worked) a LOOP
    INSERT INTO public.campaign_recipients(campaign_id, professional_id) VALUES (c, pid) ON CONFLICT DO NOTHING;
    PERFORM public.notify(pid, t, b, '/profissional/campanha/' || c, 'campanha', false, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Ninguém para receber com esses filtros'; END IF;
  UPDATE public.campaigns SET sent_count = n WHERE id = c;
  PERFORM public.write_audit('admin_send_campaign', 'campaign', c, jsonb_build_object('city', _city, 'state', _state, 'sent', n));
  RETURN jsonb_build_object('campaign_id', c, 'sent', n);
END $$;

-- History with results: sign-ups referred by recipients after the campaign, and their applications.
CREATE OR REPLACE FUNCTION public.admin_campaigns()
RETURNS TABLE(id uuid, created_at timestamptz, city text, state text, title text, sent integer, opened integer, shared integer, signups integer, applications integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT c.id, c.created_at, c.city, c.state, c.title, c.sent_count,
    (SELECT count(*)::integer FROM public.campaign_recipients r WHERE r.campaign_id = c.id AND r.opened_at IS NOT NULL),
    (SELECT count(*)::integer FROM public.campaign_recipients r WHERE r.campaign_id = c.id AND r.shared_at IS NOT NULL),
    (SELECT count(*)::integer FROM public.profiles np JOIN public.campaign_recipients r ON r.campaign_id = c.id AND np.referred_by = r.professional_id
      WHERE np.referred_at >= c.created_at AND np.referred_at < c.created_at + interval '30 days'),
    (SELECT count(*)::integer FROM public.applications a JOIN public.profiles np ON np.id = a.professional_id
      JOIN public.campaign_recipients r ON r.campaign_id = c.id AND np.referred_by = r.professional_id
      WHERE np.referred_at >= c.created_at AND a.created_at >= c.created_at AND a.created_at < c.created_at + interval '30 days')
  FROM public.campaigns c ORDER BY c.created_at DESC LIMIT 100;
END $$;

-- What the recipient sees (also marks it opened): the message, the open jobs of the campaign and their referral code.
CREATE OR REPLACE FUNCTION public.my_campaign(_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.campaigns; jobs jsonb;
BEGIN
  SELECT x.* INTO c FROM public.campaigns x JOIN public.campaign_recipients r ON r.campaign_id = x.id AND r.professional_id = auth.uid() WHERE x.id = _campaign;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campanha não encontrada'; END IF;
  UPDATE public.campaign_recipients SET opened_at = coalesce(opened_at, now()) WHERE campaign_id = _campaign AND professional_id = auth.uid();
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'city', j.city, 'state', j.state, 'starts_at', j.starts_at, 'pay', j.pay_amount) ORDER BY j.starts_at), '[]'::jsonb)
    INTO jobs FROM public.jobs j
    WHERE j.id = ANY (c.job_ids) AND j.status IN ('published', 'filled') AND j.approval = 'aprovada' AND j.starts_at > now()
      AND NOT public.blocked_by_company(j.company_id);
  RETURN jsonb_build_object('title', c.title, 'body', c.body, 'city', c.city, 'state', c.state, 'jobs', jobs, 'ref', public.my_referral_code());
END $$;

CREATE OR REPLACE FUNCTION public.mark_campaign_shared(_campaign uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.campaign_recipients SET shared_at = coalesce(shared_at, now()) WHERE campaign_id = _campaign AND professional_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.admin_campaign_preview(text, text, integer, uuid, boolean), public.admin_send_campaign(text, text, integer, uuid, boolean, text, text, uuid[]),
  public.admin_campaigns(), public.my_campaign(uuid), public.mark_campaign_shared(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_campaign_preview(text, text, integer, uuid, boolean), public.admin_send_campaign(text, text, integer, uuid, boolean, text, text, uuid[]),
  public.admin_campaigns(), public.my_campaign(uuid), public.mark_campaign_shared(uuid) TO authenticated;
