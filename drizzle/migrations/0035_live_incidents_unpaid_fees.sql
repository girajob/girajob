-- Texto 8: admin live panel, incidents (ocorrências e elogios) and the professional's unpaid usage fee block.

-- ───────────── Unpaid usage fee ─────────────
-- When the company pays the professional directly, the GiraJob usage fee (payments.pro_fee_amount) stays open
-- until the admin marks it as received. Reaching 'pro_unpaid_fee_limit' open fees blocks new applications.
ALTER TABLE public.payments
  ADD COLUMN pro_fee_settled_at timestamptz,
  ADD COLUMN pro_fee_settled_by uuid;

CREATE FUNCTION public.pro_unpaid_fee_limit() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT greatest(coalesce((SELECT (value#>>'{}')::integer FROM public.platform_settings WHERE key='pro_unpaid_fee_limit'), 2), 0)
$$;

-- Open fees of one professional (internal).
CREATE FUNCTION public.pro_open_fee_rows(_user uuid)
RETURNS TABLE(payment_id uuid, job_id uuid, title text, starts_at timestamptz, amount numeric, paid_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT pay.id, j.id, j.title, b.starts_at, pay.pro_fee_amount, pay.paid_at
  FROM public.payments pay
  JOIN public.bookings b ON b.id = pay.booking_id
  JOIN public.jobs j ON j.id = b.job_id
  WHERE b.professional_id = _user
    AND pay.kind = 'service' AND pay.pro_fee_amount > 0
    AND pay.paid_at IS NOT NULL AND pay.paid_method IN ('pix','dinheiro','outro')
    AND pay.not_received_at IS NULL AND pay.pro_fee_settled_at IS NULL
  ORDER BY pay.paid_at
$$;
REVOKE EXECUTE ON FUNCTION public.pro_open_fee_rows(uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pro_unpaid_fee_limit() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pro_unpaid_fee_limit() TO authenticated;

-- The professional's own view: what is open, the limit and where to pay.
CREATE FUNCTION public.my_open_fees() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_items jsonb; v_count integer; v_sum numeric; v_limit integer := public.pro_unpaid_fee_limit();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('payment_id', payment_id, 'title', title, 'starts_at', starts_at, 'amount', amount) ORDER BY paid_at), '[]'::jsonb),
         count(*), coalesce(sum(amount), 0)
    INTO v_items, v_count, v_sum FROM public.pro_open_fee_rows(auth.uid());
  RETURN jsonb_build_object('count', v_count, 'amount', v_sum, 'limit', v_limit,
    'blocked', v_limit > 0 AND v_count >= v_limit, 'items', v_items,
    'pix_key', coalesce((SELECT value#>>'{}' FROM public.platform_settings WHERE key='pix_key'), ''));
END $$;
REVOKE EXECUTE ON FUNCTION public.my_open_fees() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_open_fees() TO authenticated;

CREATE FUNCTION public.admin_open_pro_fees()
RETURNS TABLE(professional_id uuid, name text, city text, open_count integer, open_amount numeric, oldest_paid_at timestamptz, blocked boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_limit integer := public.pro_unpaid_fee_limit();
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.professional_id, coalesce(p.full_name, 'Profissional'), p.city, count(*)::integer, sum(pay.pro_fee_amount), min(pay.paid_at),
         v_limit > 0 AND count(*) >= v_limit
  FROM public.payments pay
  JOIN public.bookings b ON b.id = pay.booking_id
  LEFT JOIN public.profiles p ON p.id = b.professional_id
  WHERE pay.kind = 'service' AND pay.pro_fee_amount > 0
    AND pay.paid_at IS NOT NULL AND pay.paid_method IN ('pix','dinheiro','outro')
    AND pay.not_received_at IS NULL AND pay.pro_fee_settled_at IS NULL
  GROUP BY b.professional_id, p.full_name, p.city
  ORDER BY count(*) DESC, sum(pay.pro_fee_amount) DESC
  LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_open_pro_fees() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_open_pro_fees() TO authenticated;

-- Admin: the professional paid GiraJob → every open fee is settled at once and applying is free again.
CREATE FUNCTION public.admin_settle_pro_fees(_professional uuid, _note text DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer; v_sum numeric;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT count(*), coalesce(sum(amount),0) INTO n, v_sum FROM public.pro_open_fee_rows(_professional);
  IF n = 0 THEN RETURN 0; END IF;
  UPDATE public.payments SET pro_fee_settled_at = now(), pro_fee_settled_by = auth.uid()
   WHERE id IN (SELECT payment_id FROM public.pro_open_fee_rows(_professional));
  PERFORM public.write_audit('pro_fees_settled', 'profile', _professional,
    jsonb_build_object('count', n, 'amount', v_sum, 'note', left(nullif(btrim(_note), ''), 200)));
  PERFORM public.notify(_professional, 'Taxas quitadas',
    'Recebemos o pagamento das suas taxas de uso. Você já pode se candidatar de novo.', '/profissional/ganhos', 'pagamento', false, '{}'::jsonb);
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_settle_pro_fees(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_settle_pro_fees(uuid, text) TO authenticated;

-- ───────────── Suspensions ─────────────
-- A separate table: a new profiles column would be self-editable through the profile form.
CREATE TABLE public.professional_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  until timestamptz NOT NULL,
  reason text,
  incident_id uuid,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX professional_suspensions_pro_idx ON public.professional_suspensions (professional_id, until DESC);
ALTER TABLE public.professional_suspensions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "suspension own or admin" ON public.professional_suspensions FOR SELECT TO authenticated
  USING (professional_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
GRANT SELECT ON public.professional_suspensions TO authenticated;

-- Every new application (apply, switch, invite answers) passes here.
CREATE FUNCTION public.guard_professional_standing() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_until timestamptz; v_count integer; v_sum numeric; v_limit integer;
BEGIN
  SELECT max(until) INTO v_until FROM public.professional_suspensions WHERE professional_id = NEW.professional_id AND until > now();
  IF v_until IS NOT NULL THEN
    RAISE EXCEPTION 'Sua conta está suspensa até %. Se discordar, fale com o suporte.', to_char(v_until AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY')
      USING DETAIL = 'conta_suspensa';
  END IF;
  v_limit := public.pro_unpaid_fee_limit();
  IF v_limit > 0 THEN
    SELECT count(*), coalesce(sum(amount),0) INTO v_count, v_sum FROM public.pro_open_fee_rows(NEW.professional_id);
    IF v_count >= v_limit THEN
      RAISE EXCEPTION 'Você tem % em aberto (R$ %). Regularize para voltar a se candidatar.',
        CASE WHEN v_count = 1 THEN '1 taxa de uso' ELSE v_count || ' taxas de uso' END, replace(to_char(v_sum, 'FM999990D00'), '.', ',')
        USING DETAIL = 'taxas_em_aberto';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER applications_professional_standing BEFORE INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_professional_standing();

-- ───────────── Incidents ─────────────
CREATE TABLE public.incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  opened_by uuid NOT NULL,
  against text NOT NULL CHECK (against IN ('profissional','empresa')),
  kind text NOT NULL CHECK (kind IN ('ocorrencia','elogio')),
  report text NOT NULL CHECK (char_length(report) BETWEEN 5 AND 2000),
  reply text CHECK (reply IS NULL OR char_length(reply) <= 2000),
  replied_at timestamptz,
  reply_deadline timestamptz,
  status text NOT NULL DEFAULT 'aguarda_resposta' CHECK (status IN ('aberta','aguarda_resposta','resolvida')),
  decision text CHECK (decision IS NULL OR decision IN ('arquivar','advertir','suspender','bloquear','elogio')),
  decision_note text,
  suspend_days integer CHECK (suspend_days IS NULL OR suspend_days BETWEEN 1 AND 365),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX incidents_status_idx ON public.incidents (status, created_at DESC);
CREATE INDEX incidents_professional_idx ON public.incidents (professional_id, created_at DESC);
CREATE INDEX incidents_company_idx ON public.incidents (company_id, created_at DESC);
CREATE INDEX incidents_job_idx ON public.incidents (job_id);
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "incident parties or admin" ON public.incidents FOR SELECT TO authenticated
  USING (professional_id = auth.uid() OR public.owns_company(company_id) OR public.has_role(auth.uid(),'admin'));
GRANT SELECT ON public.incidents TO authenticated;
ALTER TABLE public.professional_suspensions
  ADD CONSTRAINT professional_suspensions_incident_fkey FOREIGN KEY (incident_id) REFERENCES public.incidents(id) ON DELETE SET NULL;

-- The company opens about the professional (check-in screen); the professional opens about the company (agenda).
CREATE FUNCTION public.open_incident(_booking uuid, _kind text, _report text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; v_against text; v_id uuid; v_other uuid; v_who text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contratação não encontrada'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  IF public.owns_company(b.company_id) THEN v_against := 'profissional'; v_other := b.professional_id;
  ELSIF b.professional_id = auth.uid() THEN v_against := 'empresa'; v_other := (SELECT owner_id FROM public.companies WHERE id = b.company_id);
  ELSE RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _kind NOT IN ('ocorrencia','elogio') THEN RAISE EXCEPTION 'Tipo inválido'; END IF;
  IF char_length(btrim(coalesce(_report,''))) < 5 THEN RAISE EXCEPTION 'Conte o que aconteceu'; END IF;
  IF b.starts_at > now() + interval '12 hours' THEN RAISE EXCEPTION 'Registre depois que o evento começar'; END IF;
  IF b.ends_at < now() - interval '30 days' THEN RAISE EXCEPTION 'O prazo para registrar este evento terminou'; END IF;
  IF (SELECT count(*) FROM public.incidents WHERE booking_id = _booking AND opened_by = auth.uid()) >= 3 THEN
    RAISE EXCEPTION 'Você já registrou 3 vezes sobre esta pessoa neste evento';
  END IF;
  INSERT INTO public.incidents (booking_id, job_id, company_id, professional_id, opened_by, against, kind, report, status, reply_deadline, decision, decided_at)
  VALUES (_booking, b.job_id, b.company_id, b.professional_id, auth.uid(), v_against, _kind, left(btrim(_report), 2000),
    CASE WHEN _kind = 'elogio' THEN 'resolvida' ELSE 'aguarda_resposta' END,
    CASE WHEN _kind = 'elogio' THEN NULL ELSE now() + interval '48 hours' END,
    CASE WHEN _kind = 'elogio' THEN 'elogio' END,
    CASE WHEN _kind = 'elogio' THEN now() END)
  RETURNING id INTO v_id;
  PERFORM public.write_audit(CASE WHEN _kind = 'elogio' THEN 'compliment_created' ELSE 'incident_opened' END, 'incident', v_id,
    jsonb_build_object('booking', _booking, 'against', v_against));
  v_who := CASE WHEN v_against = 'profissional' THEN (SELECT name FROM public.companies WHERE id = b.company_id) ELSE coalesce((SELECT full_name FROM public.profiles WHERE id = b.professional_id), 'O profissional') END;
  IF _kind = 'elogio' THEN
    PERFORM public.notify(v_other, 'Você recebeu um elogio', v_who || ' · ' || j.title,
      CASE WHEN v_against = 'profissional' THEN '/profissional/ocorrencias' ELSE '/contratante/ocorrencias' END, 'ocorrencia', false, jsonb_build_object('incident_id', v_id));
  ELSE
    PERFORM public.notify(v_other, 'Ocorrência registrada: responda em 48 h', v_who || ' registrou uma ocorrência em ' || j.title || '. Conte o seu lado.',
      CASE WHEN v_against = 'profissional' THEN '/profissional/ocorrencias' ELSE '/contratante/ocorrencias' END, 'ocorrencia', true, jsonb_build_object('incident_id', v_id));
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.open_incident(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.open_incident(uuid, text, text) TO authenticated;

-- Only the side the report is about answers, once. A late answer is still accepted until the admin decides.
CREATE FUNCTION public.reply_incident(_incident uuid, _reply text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.incidents;
BEGIN
  SELECT * INTO i FROM public.incidents WHERE id = _incident FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ocorrência não encontrada'; END IF;
  IF NOT ((i.against = 'profissional' AND i.professional_id = auth.uid()) OR (i.against = 'empresa' AND public.owns_company(i.company_id))) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF i.kind <> 'ocorrencia' OR i.status = 'resolvida' THEN RAISE EXCEPTION 'Esta ocorrência já foi encerrada'; END IF;
  IF i.reply IS NOT NULL THEN RAISE EXCEPTION 'Você já respondeu'; END IF;
  IF char_length(btrim(coalesce(_reply,''))) < 5 THEN RAISE EXCEPTION 'Escreva a sua resposta'; END IF;
  UPDATE public.incidents SET reply = left(btrim(_reply), 2000), replied_at = now(), status = 'aberta' WHERE id = _incident;
  PERFORM public.write_audit('incident_replied', 'incident', _incident, '{}'::jsonb);
END $$;
REVOKE EXECUTE ON FUNCTION public.reply_incident(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reply_incident(uuid, text) TO authenticated;

-- Admin decision. Suspension is for professionals only; a company is blocked through companies.blocked.
CREATE FUNCTION public.resolve_incident(_incident uuid, _decision text, _days integer DEFAULT NULL, _note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.incidents; j public.jobs; v_owner uuid; v_text text;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT * INTO i FROM public.incidents WHERE id = _incident FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ocorrência não encontrada'; END IF;
  IF i.kind <> 'ocorrencia' OR i.status = 'resolvida' THEN RAISE EXCEPTION 'Esta ocorrência já foi decidida'; END IF;
  IF _decision NOT IN ('arquivar','advertir','suspender','bloquear') THEN RAISE EXCEPTION 'Decisão inválida'; END IF;
  IF _decision = 'suspender' AND i.against <> 'profissional' THEN RAISE EXCEPTION 'Suspensão é só para profissional. Para a empresa, advirta ou bloqueie.'; END IF;
  IF _decision = 'suspender' AND (_days IS NULL OR _days NOT BETWEEN 1 AND 365) THEN RAISE EXCEPTION 'Escolha de 1 a 365 dias'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = i.job_id;
  v_owner := (SELECT owner_id FROM public.companies WHERE id = i.company_id);

  UPDATE public.incidents SET status = 'resolvida', decision = _decision, decision_note = left(nullif(btrim(_note), ''), 1000),
    suspend_days = CASE WHEN _decision = 'suspender' THEN _days END, decided_by = auth.uid(), decided_at = now()
   WHERE id = _incident;

  IF _decision = 'suspender' THEN
    INSERT INTO public.professional_suspensions (professional_id, until, reason, incident_id, created_by)
    VALUES (i.professional_id, now() + make_interval(days => _days), 'Ocorrência em ' || j.title, _incident, auth.uid());
  ELSIF _decision = 'bloquear' AND i.against = 'profissional' THEN
    PERFORM set_config('girajob.trusted', 'on', true);
    UPDATE public.profiles SET status = 'blocked', updated_at = now() WHERE id = i.professional_id;
    PERFORM set_config('girajob.trusted', 'off', true);
  ELSIF _decision = 'bloquear' THEN
    UPDATE public.companies SET blocked = true, blocked_reason = 'Ocorrência em ' || j.title, updated_at = now() WHERE id = i.company_id;
  END IF;
  PERFORM public.write_audit('incident_resolved', 'incident', _incident,
    jsonb_build_object('decision', _decision, 'days', _days, 'against', i.against, 'note', left(nullif(btrim(_note), ''), 200)));

  v_text := CASE _decision
    WHEN 'arquivar' THEN 'A ocorrência foi analisada e arquivada.'
    WHEN 'advertir' THEN 'A ocorrência foi analisada: foi dada uma advertência.'
    WHEN 'suspender' THEN 'A ocorrência foi analisada: suspensão de ' || _days || ' dias.'
    ELSE 'A ocorrência foi analisada: a conta foi bloqueada.' END;
  PERFORM public.notify(i.professional_id, 'Ocorrência decidida · ' || j.title, v_text, '/profissional/ocorrencias', 'ocorrencia', false, jsonb_build_object('incident_id', _incident));
  PERFORM public.notify(v_owner, 'Ocorrência decidida · ' || j.title, v_text, '/contratante/ocorrencias', 'ocorrencia', false, jsonb_build_object('incident_id', _incident));
END $$;
REVOKE EXECUTE ON FUNCTION public.resolve_incident(uuid, text, integer, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.resolve_incident(uuid, text, integer, text) TO authenticated;

-- Lists with names for each side (names live in profiles/companies, which the other side may not read directly).
CREATE FUNCTION public.my_incidents() RETURNS TABLE(
  id uuid, job_id uuid, job_title text, starts_at timestamptz, other_name text, against text, kind text, mine boolean,
  report text, reply text, status text, decision text, decision_note text, suspend_days integer, reply_deadline timestamptz, created_at timestamptz, can_reply boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT i.id, i.job_id, j.title, b.starts_at,
    CASE WHEN i.professional_id = auth.uid() THEN c.name ELSE coalesce(p.full_name, 'Profissional') END,
    i.against, i.kind, i.opened_by = auth.uid(), i.report, i.reply, i.status, i.decision, i.decision_note, i.suspend_days, i.reply_deadline, i.created_at,
    i.kind = 'ocorrencia' AND i.status <> 'resolvida' AND i.reply IS NULL AND
      ((i.against = 'profissional' AND i.professional_id = auth.uid()) OR (i.against = 'empresa' AND public.owns_company(i.company_id)))
  FROM public.incidents i
  JOIN public.jobs j ON j.id = i.job_id
  JOIN public.bookings b ON b.id = i.booking_id
  JOIN public.companies c ON c.id = i.company_id
  LEFT JOIN public.profiles p ON p.id = i.professional_id
  WHERE i.professional_id = auth.uid() OR public.owns_company(i.company_id)
  ORDER BY (i.kind = 'ocorrencia' AND i.status <> 'resolvida') DESC, i.created_at DESC
  LIMIT 200
$$;
REVOKE EXECUTE ON FUNCTION public.my_incidents() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_incidents() TO authenticated;

CREATE FUNCTION public.admin_incidents(_status text DEFAULT NULL) RETURNS TABLE(
  id uuid, job_id uuid, job_title text, starts_at timestamptz, company_id uuid, company_name text, professional_id uuid, professional_name text,
  against text, kind text, report text, reply text, replied_at timestamptz, reply_deadline timestamptz, status text, decision text, decision_note text,
  suspend_days integer, decided_at timestamptz, created_at timestamptz,
  checked_in_at timestamptz, checked_out_at timestamptz, entry_method text, entry_reason text,
  pro_jobs integer, pro_incidents integer, pro_compliments integer, company_incidents integer, suspended_until timestamptz, pro_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT i.id, i.job_id, j.title, b.starts_at, i.company_id, c.name, i.professional_id, coalesce(p.full_name, 'Profissional'),
    i.against, i.kind, i.report, i.reply, i.replied_at, i.reply_deadline, i.status, i.decision, i.decision_note, i.suspend_days, i.decided_at, i.created_at,
    b.checked_in_at, b.checked_out_at, ci.method, ci.reason,
    (SELECT count(*)::integer FROM public.bookings x WHERE x.professional_id = i.professional_id AND x.checked_in_at IS NOT NULL),
    (SELECT count(*)::integer FROM public.incidents x WHERE x.professional_id = i.professional_id AND x.against = 'profissional' AND x.kind = 'ocorrencia'),
    (SELECT count(*)::integer FROM public.incidents x WHERE x.professional_id = i.professional_id AND x.kind = 'elogio' AND x.against = 'profissional'),
    (SELECT count(*)::integer FROM public.incidents x WHERE x.company_id = i.company_id AND x.against = 'empresa' AND x.kind = 'ocorrencia'),
    (SELECT max(s.until) FROM public.professional_suspensions s WHERE s.professional_id = i.professional_id AND s.until > now()),
    p.status::text
  FROM public.incidents i
  JOIN public.jobs j ON j.id = i.job_id
  JOIN public.bookings b ON b.id = i.booking_id
  JOIN public.companies c ON c.id = i.company_id
  LEFT JOIN public.profiles p ON p.id = i.professional_id
  LEFT JOIN public.checkins ci ON ci.booking_id = i.booking_id AND ci.kind = 'entrada'
  WHERE (_status IS NULL AND i.kind = 'ocorrencia' AND i.status <> 'resolvida')
     OR (_status = 'todas')
     OR (_status = i.status AND i.kind = 'ocorrencia')
  ORDER BY (i.status = 'aberta') DESC, i.created_at DESC
  LIMIT 300;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_incidents(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_incidents(text) TO authenticated;

-- ───────────── Live events ─────────────
-- Jobs happening now (and those starting in the next 3 hours), one row each.
CREATE FUNCTION public.admin_live_events() RETURNS TABLE(
  job_id uuid, title text, company_name text, city text, starts_at timestamptz, ends_at timestamptz,
  hired integer, checked_in integer, gate_entries integer, late integer, checked_out integer, open_incidents integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT j.id, j.title, c.name, j.city, j.starts_at, j.ends_at,
    count(b.id) FILTER (WHERE b.status IN ('confirmed','completed'))::integer,
    count(b.id) FILTER (WHERE b.checked_in_at IS NOT NULL)::integer,
    (SELECT count(*)::integer FROM public.checkins ci JOIN public.bookings bb ON bb.id = ci.booking_id WHERE bb.job_id = j.id AND ci.kind = 'entrada' AND ci.method = 'portaria'),
    count(b.id) FILTER (WHERE b.status = 'confirmed' AND b.checked_in_at IS NULL AND b.starts_at + interval '15 minutes' < now())::integer,
    count(b.id) FILTER (WHERE b.checked_out_at IS NOT NULL)::integer,
    (SELECT count(*)::integer FROM public.incidents x WHERE x.job_id = j.id AND x.kind = 'ocorrencia' AND x.status <> 'resolvida')
  FROM public.jobs j
  JOIN public.companies c ON c.id = j.company_id
  LEFT JOIN public.bookings b ON b.job_id = j.id
  WHERE j.status IN ('published','filled','closed') AND j.starts_at <= now() + interval '3 hours' AND j.ends_at >= now()
  GROUP BY j.id, c.name
  ORDER BY j.starts_at
  LIMIT 300;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_live_events() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_live_events() TO authenticated;

-- Last things that happened in live events: gate entries, reserve calls, incidents, late people.
CREATE FUNCTION public.admin_live_alerts() RETURNS TABLE(at timestamptz, kind text, job_id uuid, job_title text, person text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH live AS (
    SELECT j.id, j.title FROM public.jobs j
    WHERE j.status IN ('published','filled','closed') AND j.starts_at <= now() + interval '3 hours' AND j.ends_at >= now()
  )
  SELECT * FROM (
    SELECT ci.at, 'portaria'::text, l.id, l.title, coalesce(p.full_name, 'Profissional'), coalesce(ci.document_type || ' · ', '') || coalesce(ci.reason, 'Entrada liberada pela portaria')
      FROM public.checkins ci JOIN public.bookings b ON b.id = ci.booking_id JOIN live l ON l.id = b.job_id
      LEFT JOIN public.profiles p ON p.id = b.professional_id
     WHERE ci.method = 'portaria' AND ci.kind = 'entrada'
    UNION ALL
    SELECT w.called_at, 'reserva', l.id, l.title, coalesce(p.full_name, 'Profissional'), 'Reserva chamada'
      FROM public.waitlist w JOIN live l ON l.id = w.job_id LEFT JOIN public.profiles p ON p.id = w.professional_id
     WHERE w.called_at IS NOT NULL
    UNION ALL
    SELECT i.created_at, 'ocorrencia', l.id, l.title, coalesce(p.full_name, 'Profissional'),
           CASE WHEN i.against = 'empresa' THEN 'Profissional relatou problema com a empresa' ELSE 'Empresa registrou ocorrência' END
      FROM public.incidents i JOIN live l ON l.id = i.job_id LEFT JOIN public.profiles p ON p.id = i.professional_id
     WHERE i.kind = 'ocorrencia'
    UNION ALL
    SELECT b.starts_at + interval '15 minutes', 'atraso', l.id, l.title, coalesce(p.full_name, 'Profissional'), 'Sem check-in 15 min depois do início'
      FROM public.bookings b JOIN live l ON l.id = b.job_id LEFT JOIN public.profiles p ON p.id = b.professional_id
     WHERE b.status = 'confirmed' AND b.checked_in_at IS NULL AND b.starts_at + interval '15 minutes' < now()
  ) a(at, kind, job_id, job_title, person, detail)
  ORDER BY a.at DESC
  LIMIT 40;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_live_alerts() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_live_alerts() TO authenticated;
