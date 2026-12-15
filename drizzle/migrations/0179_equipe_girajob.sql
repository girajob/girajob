-- Equipe GiraJob: the admin invites people to GiraJob's own team, with one of two accesses:
--   'admin' = full admin (user_roles 'admin', as before);
--   'socio' = read-only partner panel (/socio): numbers, revenue, usage and how events run — no names of workers,
--             no CPF, no Pix keys, nothing that changes data. Kept in girajob_partners (no app_role change).
-- Invites are links valid 7 days, tied to the invited e-mail (the account that accepts must have that e-mail).
-- Every grant, change and removal is audited and told to the other admins. Nobody removes their own admin, and the
-- last admin cannot be removed.

CREATE TABLE IF NOT EXISTS public.girajob_partners (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.girajob_partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.girajob_partners FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.girajob_team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18), 'hex'),
  email text NOT NULL CHECK (position('@' IN email) > 1 AND char_length(email) <= 200),
  name text CHECK (name IS NULL OR char_length(name) <= 120),
  access text NOT NULL CHECK (access IN ('admin', 'socio')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_by uuid,
  accepted_at timestamptz,
  cancelled_at timestamptz
);
ALTER TABLE public.girajob_team_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.girajob_team_invites FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_girajob_partner(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.girajob_partners WHERE user_id = _user);
$$;
REVOKE ALL ON FUNCTION public.is_girajob_partner(uuid) FROM PUBLIC, anon, authenticated;

-- Admin or partner: may read the partner panel.
CREATE OR REPLACE FUNCTION public.can_see_partner_panel()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_girajob_partner(auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.my_girajob_access()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.has_role(auth.uid(), 'admin'::public.app_role) THEN 'admin'
              WHEN public.is_girajob_partner(auth.uid()) THEN 'socio' END;
$$;

-- Team list (admin): current admins and partners, and invites still open.
CREATE OR REPLACE FUNCTION public.admin_girajob_team()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'members', coalesce((SELECT jsonb_agg(m ORDER BY m.access, m.name) FROM (
        SELECT u.id AS user_id, coalesce(p.full_name, u.email) AS name, u.email,
               CASE WHEN r.user_id IS NOT NULL THEN 'admin' ELSE 'socio' END AS access,
               coalesce(gp.granted_at, u.created_at) AS since, u.last_sign_in_at AS last_seen, u.id = auth.uid() AS me
          FROM auth.users u
          LEFT JOIN public.profiles p ON p.id = u.id
          LEFT JOIN public.user_roles r ON r.user_id = u.id AND r.role = 'admin'::public.app_role
          LEFT JOIN public.girajob_partners gp ON gp.user_id = u.id
         WHERE r.user_id IS NOT NULL OR gp.user_id IS NOT NULL) m), '[]'::jsonb),
    'invites', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'token', i.token, 'email', i.email, 'name', i.name,
        'access', i.access, 'created_at', i.created_at, 'expires_at', i.expires_at) ORDER BY i.created_at DESC)
      FROM public.girajob_team_invites i
      WHERE i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.admin_invite_team(_email text, _name text, _access text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e text := lower(btrim(coalesce(_email, ''))); tok text; who text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _access NOT IN ('admin', 'socio') THEN RAISE EXCEPTION 'Escolha Admin ou Sócio'; END IF;
  IF e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'E-mail inválido'; END IF;
  IF (SELECT count(*) FROM public.girajob_team_invites WHERE created_by = auth.uid() AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'Muitos convites hoje. Tente amanhã.'; END IF;
  UPDATE public.girajob_team_invites SET cancelled_at = now()
   WHERE lower(email) = e AND accepted_at IS NULL AND cancelled_at IS NULL;
  INSERT INTO public.girajob_team_invites (email, name, access, created_by)
  VALUES (e, NULLIF(left(btrim(coalesce(_name, '')), 120), ''), _access, auth.uid())
  RETURNING token INTO tok;
  SELECT coalesce(full_name, 'Um admin') INTO who FROM public.profiles WHERE id = auth.uid();
  PERFORM public.write_audit('girajob_team_invite', 'user', auth.uid(), jsonb_build_object('email', e, 'access', _access));
  PERFORM public.notify(x.user_id, 'Convite para a equipe GiraJob',
      who || ' convidou ' || e || ' como ' || CASE WHEN _access = 'admin' THEN 'admin (acesso total)' ELSE 'sócio (só visualizar)' END || '.',
      '/admin/equipe', NULL, false, '{}'::jsonb)
    FROM public.user_roles x WHERE x.role = 'admin'::public.app_role AND x.user_id <> auth.uid();
  RETURN tok;
END $$;

CREATE OR REPLACE FUNCTION public.admin_cancel_team_invite(_invite uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.girajob_team_invites SET cancelled_at = now() WHERE id = _invite AND accepted_at IS NULL;
END $$;

-- Public page of the invite: only what the person needs to decide (never the e-mail in full).
CREATE OR REPLACE FUNCTION public.girajob_invite_info(_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', i.name, 'access', i.access,
           'email_hint', left(i.email, 2) || '•••@' || split_part(i.email, '@', 2),
           'valid', i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now())
    FROM public.girajob_team_invites i WHERE i.token = _token;
$$;

CREATE OR REPLACE FUNCTION public.accept_girajob_invite(_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.girajob_team_invites; mail text; who text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta para aceitar'; END IF;
  SELECT * INTO i FROM public.girajob_team_invites WHERE token = _token FOR UPDATE;
  IF NOT FOUND OR i.accepted_at IS NOT NULL OR i.cancelled_at IS NOT NULL OR i.expires_at <= now() THEN
    RAISE EXCEPTION 'Este convite não vale mais. Peça um novo.'; END IF;
  SELECT lower(email) INTO mail FROM auth.users WHERE id = auth.uid();
  IF mail IS DISTINCT FROM lower(i.email) THEN
    RAISE EXCEPTION 'Este convite é para outro e-mail. Entre com a conta de %', left(i.email, 2) || '•••@' || split_part(i.email, '@', 2);
  END IF;
  IF i.access = 'admin' THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (auth.uid(), 'admin'::public.app_role) ON CONFLICT DO NOTHING;
    DELETE FROM public.girajob_partners WHERE user_id = auth.uid();
  ELSE
    INSERT INTO public.girajob_partners (user_id, granted_by) VALUES (auth.uid(), i.created_by) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  UPDATE public.girajob_team_invites SET accepted_by = auth.uid(), accepted_at = now() WHERE id = i.id;
  SELECT coalesce(full_name, mail) INTO who FROM public.profiles WHERE id = auth.uid();
  PERFORM public.write_audit('girajob_team_join', 'user', auth.uid(), jsonb_build_object('access', i.access, 'invite', i.id));
  PERFORM public.notify_admins('Entrou na equipe GiraJob',
    coalesce(who, mail) || ' aceitou o convite como ' || CASE WHEN i.access = 'admin' THEN 'admin' ELSE 'sócio (só visualizar)' END || '.',
    '/admin/equipe', NULL);
  RETURN i.access;
END $$;

-- Change or remove someone's access ('admin', 'socio' or NULL = remove).
CREATE OR REPLACE FUNCTION public.admin_set_team_access(_user uuid, _access text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text; was text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _access IS NOT NULL AND _access NOT IN ('admin', 'socio') THEN RAISE EXCEPTION 'Acesso inválido'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'Você não pode mudar o seu próprio acesso. Peça a outro admin.'; END IF;
  PERFORM 1 FROM public.user_roles WHERE role = 'admin'::public.app_role FOR UPDATE;
  was := CASE WHEN public.has_role(_user, 'admin'::public.app_role) THEN 'admin' WHEN public.is_girajob_partner(_user) THEN 'socio' END;
  IF was IS NULL THEN RAISE EXCEPTION 'Esta pessoa não está na equipe GiraJob'; END IF;
  IF was = 'admin' AND _access IS DISTINCT FROM 'admin'
     AND (SELECT count(*) FROM public.user_roles WHERE role = 'admin'::public.app_role) <= 1 THEN
    RAISE EXCEPTION 'É preciso ter pelo menos um admin'; END IF;
  IF _access IS DISTINCT FROM 'admin' THEN DELETE FROM public.user_roles WHERE user_id = _user AND role = 'admin'::public.app_role; END IF;
  IF _access IS DISTINCT FROM 'socio' THEN DELETE FROM public.girajob_partners WHERE user_id = _user; END IF;
  IF _access = 'admin' THEN INSERT INTO public.user_roles (user_id, role) VALUES (_user, 'admin'::public.app_role) ON CONFLICT DO NOTHING; END IF;
  IF _access = 'socio' THEN INSERT INTO public.girajob_partners (user_id, granted_by) VALUES (_user, auth.uid()) ON CONFLICT (user_id) DO NOTHING; END IF;
  SELECT coalesce(p.full_name, u.email) INTO who FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE u.id = _user;
  PERFORM public.write_audit('girajob_team_access', 'user', _user, jsonb_build_object('from', was, 'to', _access));
  PERFORM public.notify_admins('Acesso da equipe GiraJob alterado',
    coalesce(who, 'Uma pessoa') || ': ' || CASE was WHEN 'admin' THEN 'admin' ELSE 'sócio' END || ' → '
      || coalesce(CASE _access WHEN 'admin' THEN 'admin' WHEN 'socio' THEN 'sócio' END, 'sem acesso') || '.',
    '/admin/equipe', NULL);
  RETURN _access;
END $$;

-- Partner panel numbers (admin or partner): business totals only, no people.
CREATE OR REPLACE FUNCTION public.partner_overview(_months integer DEFAULT 6)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m0 timestamptz;
BEGIN
  IF NOT public.can_see_partner_panel() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  m0 := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'
        - make_interval(months => greatest(1, least(coalesce(_months, 6), 24)) - 1);
  RETURN jsonb_build_object(
    'totals', jsonb_build_object(
      'companies', (SELECT count(*) FROM public.companies),
      'companies_approved', (SELECT count(*) FROM public.companies WHERE approval = 'aprovada'),
      'workers', (SELECT count(*) FROM public.profiles WHERE account_type = 'professional'),
      'workers_approved', (SELECT count(*) FROM public.profiles WHERE account_type = 'professional' AND status = 'approved'),
      'sellers', (SELECT count(*) FROM public.user_roles WHERE role = 'seller'::public.app_role)
    ),
    'months', (
      SELECT jsonb_agg(jsonb_build_object(
        'month', to_char(m.d AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'),
        'events', (SELECT count(*) FROM public.jobs j WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false) AND j.cancelled_at IS NULL
                     AND j.starts_at >= m.d AND j.starts_at < m.d + interval '1 month'),
        'companies', (SELECT count(DISTINCT j.company_id) FROM public.jobs j WHERE j.status <> 'draft' AND NOT coalesce(j.is_demo, false)
                     AND j.cancelled_at IS NULL AND j.starts_at >= m.d AND j.starts_at < m.d + interval '1 month'),
        'worked', (SELECT count(*) FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id
                     WHERE b.checked_in_at IS NOT NULL AND NOT coalesce(j.is_demo, false) AND j.starts_at >= m.d AND j.starts_at < m.d + interval '1 month'),
        'team_pay', (SELECT coalesce(sum(p.gross_amount), 0) FROM public.payments p WHERE p.kind = 'service'
                     AND p.status NOT IN ('cancelled', 'failed', 'refunded') AND p.created_at >= m.d AND p.created_at < m.d + interval '1 month'),
        'worker_fees', (SELECT coalesce(sum(coalesce(p.fee_amount, p.pro_fee_amount, 0)), 0) FROM public.payments p WHERE p.kind = 'service'
                     AND (p.pro_fee_settled_at >= m.d AND p.pro_fee_settled_at < m.d + interval '1 month'
                          OR (p.paid_method = 'girajob' AND p.paid_at >= m.d AND p.paid_at < m.d + interval '1 month'))),
        'plans', (SELECT coalesce(sum(coalesce(p.total_charge, p.gross_amount)), 0) FROM public.payments p
                   WHERE p.kind IN ('plano_mensal', 'vaga_avulsa', 'excedente', 'excedente_pessoas') AND p.status = 'paid'
                     AND p.paid_at >= m.d AND p.paid_at < m.d + interval '1 month'),
        'seller_paid', (SELECT coalesce(sum(s.amount), 0) FROM public.seller_payouts s WHERE s.paid_at >= m.d AND s.paid_at < m.d + interval '1 month')
      ) ORDER BY m.d)
      FROM generate_series(m0, m0 + make_interval(months => greatest(1, least(coalesce(_months, 6), 24)) - 1), interval '1 month') m(d)
    )
  );
END $$;

-- The usage panel is shared with partners.
DO $do$
DECLARE f text; def text; patched text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.admin_feature_usage(integer)', 'public.admin_event_process(integer)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    patched := replace(def, 'IF NOT public.has_role(auth.uid(), ''admin''::public.app_role) THEN RAISE EXCEPTION ''Sem permissão''; END IF;',
                            'IF NOT public.can_see_partner_panel() THEN RAISE EXCEPTION ''Sem permissão''; END IF;');
    IF patched = def THEN RAISE EXCEPTION '%: check not found', f; END IF;
    EXECUTE patched;
  END LOOP;
END $do$;

REVOKE ALL ON FUNCTION public.can_see_partner_panel(), public.my_girajob_access(), public.admin_girajob_team(),
  public.admin_invite_team(text, text, text), public.admin_cancel_team_invite(uuid), public.accept_girajob_invite(text),
  public.admin_set_team_access(uuid, text), public.partner_overview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_see_partner_panel(), public.my_girajob_access(), public.admin_girajob_team(),
  public.admin_invite_team(text, text, text), public.admin_cancel_team_invite(uuid), public.accept_girajob_invite(text),
  public.admin_set_team_access(uuid, text), public.partner_overview(integer) TO authenticated;
REVOKE ALL ON FUNCTION public.girajob_invite_info(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.girajob_invite_info(text) TO anon, authenticated;
