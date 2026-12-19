-- Admin fixes an account made as "contratante" by mistake: it becomes a professional account (same e-mail and password).
-- Only while its company is empty: no published job, no charge or payment, no team member, no bought people balance.
-- Drafts, a chosen plan and other empty setup are removed with the company. The person is told and, on the next
-- opening, lands on the worker sign-up. One account keeps one type: the contractor access is taken away.

CREATE OR REPLACE FUNCTION public.account_switch_blockers(_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; reasons text[] := '{}'; n bigint; drafts bigint := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user AND account_type = 'contractor') THEN
    RETURN jsonb_build_object('can', false, 'reasons', jsonb_build_array('Esta conta não é de contratante.'));
  END IF;
  IF EXISTS (SELECT 1 FROM public.company_members m WHERE m.user_id = _user AND m.status = 'ativo') THEN
    reasons := array_append(reasons, 'A pessoa faz parte da equipe de uma empresa.');
  END IF;
  SELECT id, name INTO c FROM public.companies WHERE owner_id = _user LIMIT 1;
  IF c.id IS NOT NULL THEN
    SELECT count(*) INTO n FROM public.jobs WHERE company_id = c.id AND status <> 'draft';
    IF n > 0 THEN reasons := array_append(reasons, (n || CASE WHEN n = 1 THEN ' vaga publicada.' ELSE ' vagas publicadas.' END)); END IF;
    SELECT count(*) INTO drafts FROM public.jobs WHERE company_id = c.id AND status = 'draft';
    SELECT count(*) INTO n FROM public.payments WHERE company_id = c.id;
    IF n > 0 THEN reasons := array_append(reasons, 'A empresa tem cobranças ou pagamentos.'); END IF;
    SELECT count(*) INTO n FROM public.bookings WHERE company_id = c.id;
    IF n > 0 THEN reasons := array_append(reasons, 'A empresa já contratou pessoas.'); END IF;
    SELECT count(*) INTO n FROM public.company_members WHERE company_id = c.id AND status <> 'removido';
    IF n > 0 THEN reasons := array_append(reasons, 'A empresa tem membros na equipe.'); END IF;
    SELECT count(*) INTO n FROM public.company_credit_lots WHERE company_id = c.id AND source <> 'cortesia';
    IF n > 0 THEN reasons := array_append(reasons, 'A empresa comprou pacotes de pessoas.'); END IF;
  END IF;
  RETURN jsonb_build_object('can', cardinality(reasons) = 0, 'reasons', to_jsonb(reasons),
    'company_id', c.id, 'company_name', c.name, 'drafts', drafts);
END $$;
REVOKE EXECUTE ON FUNCTION public.account_switch_blockers(uuid) FROM public, anon, authenticated;

-- What would happen (admin): can it be switched, why not, and what is removed.
CREATE OR REPLACE FUNCTION public.admin_account_switch_check(_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN public.account_switch_blockers(_user);
END $$;

CREATE OR REPLACE FUNCTION public.admin_switch_to_professional(_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE chk jsonb; comp uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'Você não pode mudar a sua própria conta.'; END IF;
  IF public.has_role(_user, 'admin'::public.app_role) OR public.has_role(_user, 'seller'::public.app_role) THEN
    RAISE EXCEPTION 'Esta conta é da equipe GiraJob ou de vendedor: mude o acesso em Equipe ou Vendedores.';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = _user FOR UPDATE;
  chk := public.account_switch_blockers(_user);
  IF NOT (chk->>'can')::boolean THEN
    RAISE EXCEPTION 'Não dá para mudar: %', array_to_string(ARRAY(SELECT jsonb_array_elements_text(chk->'reasons')), ' ')
      USING DETAIL = 'troca_bloqueada';
  END IF;
  comp := nullif(chk->>'company_id', '')::uuid;
  IF comp IS NOT NULL THEN
    PERFORM set_config('girajob.trusted', 'on', true);
    DELETE FROM public.companies WHERE id = comp;
  END IF;
  DELETE FROM public.user_roles WHERE user_id = _user AND role = 'contractor';
  INSERT INTO public.user_roles(user_id, role) VALUES (_user, 'professional') ON CONFLICT DO NOTHING;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET account_type = 'professional', status = 'incomplete', onboarding_step = 1 WHERE id = _user;
  PERFORM set_config('girajob.trusted', 'off', true);
  PERFORM public.notify(_user, 'Ajustamos sua conta para profissional',
    'Sua conta foi criada como empresa, mas você é profissional. Já ajustamos: entre com o mesmo e-mail e senha e termine seu cadastro para ver as vagas.',
    '/profissional/cadastro', NULL, false, '{}'::jsonb);
  PERFORM public.write_audit('admin_switch_to_professional', 'profile', _user,
    jsonb_build_object('company', comp, 'company_name', chk->>'company_name', 'drafts', chk->'drafts'));
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_account_switch_check(uuid), public.admin_switch_to_professional(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_switch_check(uuid), public.admin_switch_to_professional(uuid) TO authenticated;

-- Admin event page: applicants carry the person's id, so the page shows one line per person (earlier tries as history).
DO $$
DECLARE def text; a text := 'SELECT coalesce(jsonb_agg(jsonb_build_object(''id'', a.id, ''name'', coalesce(p.full_name, ''Profissional''),';
BEGIN
  def := pg_get_functiondef('public.admin_job_detail(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'admin_job_detail: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, 'SELECT coalesce(jsonb_agg(jsonb_build_object(''id'', a.id, ''pro'', p.id, ''name'', coalesce(p.full_name, ''Profissional''),');
END $$;

-- Admin: the owner of a company (for "Mudar para profissional" from the company queue).
CREATE OR REPLACE FUNCTION public.admin_company_owner(_company uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN (SELECT owner_id FROM public.companies WHERE id = _company);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_company_owner(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_company_owner(uuid) TO authenticated;
