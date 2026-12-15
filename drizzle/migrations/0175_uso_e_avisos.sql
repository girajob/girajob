-- 1) Fewer notices: a notice that repeats one still unread is folded into it instead of becoming a new one (and a new push).
--    'nova_candidatura' for the same event within 24 h becomes "N novas candidaturas"; any other non-urgent notice with
--    the same title and link within 30 minutes replaces the text of the unread one. Urgent notices always go out.
-- 2) Admin "Uso das funções": how many companies used each feature in the period, and how events are running.

-- 1) Grouping -----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notifications_group()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE prev public.notifications; n integer; roles jsonb; role text;
BEGIN
  IF NEW.urgent THEN RETURN NEW; END IF;
  IF NEW.kind = 'nova_candidatura' THEN
    SELECT * INTO prev FROM public.notifications
     WHERE user_id = NEW.user_id AND kind = 'nova_candidatura' AND link IS NOT DISTINCT FROM NEW.link AND read_at IS NULL
       AND created_at > now() - interval '24 hours'
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    n := coalesce((prev.data ->> 'count')::int, 1) + 1;
    role := NULLIF(split_part(coalesce(NEW.body, ''), ' · ', 2), '');
    roles := coalesce(prev.data -> 'roles', CASE WHEN NULLIF(split_part(coalesce(prev.body, ''), ' · ', 2), '') IS NOT NULL
                                                 THEN jsonb_build_array(split_part(prev.body, ' · ', 2)) ELSE '[]'::jsonb END);
    IF role IS NOT NULL AND NOT roles ? role THEN roles := roles || to_jsonb(role); END IF;
    UPDATE public.notifications
       SET title = n || ' novas candidaturas',
           body = split_part(coalesce(NEW.body, prev.body, ''), ' · ', 1)
                  || CASE WHEN jsonb_array_length(roles) > 0 THEN ' · ' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(roles) x) ELSE '' END,
           data = prev.data || jsonb_build_object('count', n, 'roles', roles),
           created_at = now()
     WHERE id = prev.id;
    RETURN NULL;
  END IF;
  SELECT * INTO prev FROM public.notifications
   WHERE user_id = NEW.user_id AND title = NEW.title AND link IS NOT DISTINCT FROM NEW.link AND read_at IS NULL AND NOT urgent
     AND created_at > now() - interval '30 minutes'
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  UPDATE public.notifications SET body = NEW.body, data = prev.data || NEW.data, created_at = now() WHERE id = prev.id;
  RETURN NULL;
END $$;
-- Name sorts after notifications_tag_new_application (BEFORE triggers run in name order), so the kind is already set.
DROP TRIGGER IF EXISTS notifications_zz_group ON public.notifications;
CREATE TRIGGER notifications_zz_group BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_group();

-- 2) Usage --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_feature_usage(_days integer DEFAULT 30)
RETURNS TABLE(feature text, companies integer, uses integer, last_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(_days, 30), 365)));
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH ev(feature, company_id, at) AS (
    SELECT 'vagas_publicadas', j.company_id, coalesce(j.published_at, j.created_at) FROM public.jobs j WHERE j.status <> 'draft'
    UNION ALL SELECT 'varios_dias', j.company_id, j.created_at FROM public.jobs j WHERE EXISTS (SELECT 1 FROM public.job_days d WHERE d.job_id = j.id)
    UNION ALL SELECT 'serie', s.company_id, s.created_at FROM public.job_series s
    UNION ALL SELECT 'convite_equipe', i.company_id, i.created_at FROM public.job_invites i
    UNION ALL SELECT 'reserva', j.company_id, w.created_at FROM public.waitlist w JOIN public.jobs j ON j.id = w.job_id
    UNION ALL SELECT 'substituto', c.company_id, c.created_at FROM public.substitute_calls c
    UNION ALL SELECT 'mudanca_horario', j.company_id, t.created_at FROM public.job_time_changes t JOIN public.jobs j ON j.id = t.job_id
    UNION ALL SELECT 'mensagem_equipe', j.company_id, m.created_at FROM public.job_team_messages m JOIN public.jobs j ON j.id = m.job_id
    UNION ALL SELECT 'treinamento', t.company_id, t.created_at FROM public.training_materials t
    UNION ALL SELECT 'entrada_' || c.method, b.company_id, c.created_at FROM public.checkins c JOIN public.bookings b ON b.id = c.booking_id
      WHERE c.kind = 'entrada' AND c.method IN ('qr', 'codigo', 'rosto', 'portaria', 'celular')
    UNION ALL SELECT 'cheguei', b.company_id, c.created_at FROM public.checkins c JOIN public.bookings b ON b.id = c.booking_id WHERE c.kind = 'chegada'
    UNION ALL SELECT 'kit', b.company_id, k.delivered_at FROM public.booking_kit k JOIN public.bookings b ON b.id = k.booking_id
    UNION ALL SELECT 'caixa', b.company_id, r.closed_at FROM public.register_closings r JOIN public.bookings b ON b.id = r.booking_id
    UNION ALL SELECT 'vendas_arquivo', s.company_id, s.confirmed_at FROM public.sales_imports s WHERE s.confirmed_at IS NOT NULL
    UNION ALL SELECT 'comissao', x.company_id, x.created_at FROM public.booking_bonuses x WHERE x.source = 'comissao'
    UNION ALL SELECT 'saida_antes', b.company_id, b.checked_out_at FROM public.bookings b WHERE b.exit_outcome IS NOT NULL
    UNION ALL SELECT 'ocorrencia', i.company_id, i.created_at FROM public.incidents i
    UNION ALL SELECT 'avaliacao', b.company_id, r.created_at FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id
      WHERE r.reviewee_id = b.professional_id
    UNION ALL SELECT 'favoritos', f.company_id, f.created_at FROM public.company_favorites f
    UNION ALL SELECT 'equipe_acessos', m.company_id, m.accepted_at FROM public.company_members m WHERE m.accepted_at IS NOT NULL
    UNION ALL SELECT 'pagamento_marcado', p.company_id, p.paid_marked_at FROM public.payments p WHERE p.kind = 'service' AND p.paid_marked_at IS NOT NULL
    UNION ALL SELECT 'pix_mercado_pago', c.company_id, c.paid_at FROM public.mp_charges c WHERE c.company_id IS NOT NULL AND c.paid_at IS NOT NULL
  ), keys(feature) AS (
    VALUES ('vagas_publicadas'), ('varios_dias'), ('serie'), ('convite_equipe'), ('reserva'), ('substituto'), ('mudanca_horario'),
           ('mensagem_equipe'), ('treinamento'), ('cheguei'), ('entrada_qr'), ('entrada_codigo'), ('entrada_rosto'), ('entrada_portaria'),
           ('entrada_celular'), ('kit'), ('caixa'), ('vendas_arquivo'), ('comissao'), ('saida_antes'), ('ocorrencia'), ('avaliacao'),
           ('favoritos'), ('equipe_acessos'), ('pagamento_marcado'), ('pix_mercado_pago')
  )
  SELECT k.feature, count(DISTINCT e.company_id)::int, count(e.at)::int, max(e.at)
    FROM keys k LEFT JOIN ev e ON e.feature = k.feature AND e.at >= since
   GROUP BY k.feature;
END $$;

-- How events that ended in the period ran (company-paid and GiraJob-paid alike).
CREATE OR REPLACE FUNCTION public.admin_event_process(_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(_days, 30), 365))); out jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  WITH jb AS (
    SELECT j.id, j.company_id FROM public.jobs j
     WHERE j.ends_at >= since AND j.ends_at < now() AND j.status <> 'draft' AND j.cancelled_at IS NULL
  ), bk AS (
    SELECT b.*, coalesce(b.arrived_at, b.checked_in_at) AS came_at FROM public.bookings b JOIN jb ON jb.id = b.job_id
     WHERE b.cancelled_at IS NULL AND b.status = 'confirmed'
  ), pay AS (
    SELECT p.booking_id, p.paid_at, j.ends_at FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
      JOIN public.jobs j ON j.id = b.job_id JOIN jb ON jb.id = j.id
     WHERE p.kind = 'service' AND p.status NOT IN ('cancelled', 'failed', 'refunded')
  )
  SELECT jsonb_build_object(
    'events', (SELECT count(*) FROM jb),
    'companies', (SELECT count(DISTINCT company_id) FROM jb),
    'hired', (SELECT count(*) FROM bk),
    'confirmed', (SELECT count(*) FROM bk WHERE confirmed_at IS NOT NULL),
    'entered', (SELECT count(*) FROM bk WHERE checked_in_at IS NOT NULL),
    'no_show', (SELECT count(*) FROM bk WHERE checked_in_at IS NULL AND arrived_at IS NULL),
    'late', (SELECT count(*) FROM bk WHERE came_at > starts_at + interval '15 minutes'),
    'arrived_by_phone', (SELECT count(*) FROM bk WHERE arrived_at IS NOT NULL AND arrived_at < coalesce(checked_in_at, 'infinity')),
    'left_early', (SELECT count(*) FROM bk WHERE exit_outcome IS NOT NULL),
    'to_pay', (SELECT count(*) FROM pay),
    'paid', (SELECT count(*) FROM pay WHERE paid_at IS NOT NULL),
    'pay_hours_median', (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM paid_at - ends_at) / 3600)::numeric, 1)
                           FROM pay WHERE paid_at IS NOT NULL),
    'rating', (SELECT round(avg(r.rating)::numeric, 2) FROM public.reviews r JOIN bk ON bk.id = r.booking_id WHERE r.reviewee_id = bk.professional_id),
    'company_rating', (SELECT round(avg(r.rating)::numeric, 2) FROM public.reviews r JOIN bk ON bk.id = r.booking_id WHERE r.reviewer_id = bk.professional_id)
  ) INTO out;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION public.admin_feature_usage(integer), public.admin_event_process(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_feature_usage(integer), public.admin_event_process(integer) TO authenticated;
