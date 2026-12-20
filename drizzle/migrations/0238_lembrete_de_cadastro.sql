-- Reminders for people who stopped half way (founder's request):
--   professional with the sign-up incomplete  → "Falta pouco para você ver as vagas" (says what is missing)
--   account that never chose a type            → "Termine seu cadastro no GiraJob"
--   company approved and no job yet            → "Publique sua primeira vaga"
-- At most 2 per person: 1 day after signing up (or approval) and 3 days after the first; only 9:00–20:00 in São Paulo.
-- They also go by e-mail (people this new rarely have push on). Runs inside the 5-minute robot.

CREATE TABLE IF NOT EXISTS public.signup_reminders (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('profissional', 'sem_tipo', 'empresa_sem_vaga')),
  sent int NOT NULL DEFAULT 0,
  last_at timestamptz,
  PRIMARY KEY (user_id, kind)
);
ALTER TABLE public.signup_reminders ENABLE ROW LEVEL SECURITY;

-- The new titles also go by e-mail.
CREATE OR REPLACE FUNCTION public.notice_wants_email(_title text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT coalesce(_title, '') ~ ('^(Cadastro aprovado|Cadastro não aprovado|Plano contratado|Pagamento confirmado'
    || '|Pagamento da GiraJob vence em breve|Sistema bloqueado por atraso|Publicação de vagas pausada'
    || '|Pessoas além do saldo|Contratações além do plano|Parte do seu saldo vence em breve'
    || '|Pague a taxa antes do trabalho|Taxa da GiraJob em aberto|Pagamento da equipe:'
    || '|Falta pouco para você ver as vagas|Termine seu cadastro no GiraJob|Publique sua primeira vaga)')
$$;

-- What a professional still has to send, in words, with the verb ("faltam a selfie e a chave Pix").
CREATE OR REPLACE FUNCTION public.signup_missing_text(_pro uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.profiles; items text[] := '{}';
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = _pro;
  IF nullif(btrim(coalesce(p.full_name, '')), '') IS NULL OR nullif(btrim(coalesce(p.cpf, '')), '') IS NULL THEN items := array_append(items, 'seus dados'); END IF;
  IF nullif(btrim(coalesce(p.avatar_url, '')), '') IS NULL THEN items := array_append(items, 'a selfie'); END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'documents' AND o.name LIKE _pro::text || '/documento-%') THEN
    items := array_append(items, 'a foto do documento');
  END IF;
  IF nullif(btrim(coalesce(p.pix_key, '')), '') IS NULL THEN items := array_append(items, 'a chave Pix'); END IF;
  IF cardinality(items) = 0 THEN RETURN 'falta só aceitar os termos e enviar'; END IF;
  IF cardinality(items) = 1 THEN RETURN 'falta ' || items[1]; END IF;
  RETURN 'faltam ' || array_to_string(items[1:cardinality(items) - 1], ', ') || ' e ' || items[cardinality(items)];
END $$;
REVOKE ALL ON FUNCTION public.signup_missing_text(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.process_signup_reminders(_now timestamptz DEFAULT now())
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n integer := 0; local_hour int := extract(hour FROM _now AT TIME ZONE 'America/Sao_Paulo');
BEGIN
  IF local_hour < 9 OR local_hour >= 20 THEN RETURN 0; END IF;

  -- Professionals with the sign-up incomplete.
  FOR r IN
    SELECT p.id, coalesce(split_part(btrim(p.full_name), ' ', 1), '') AS first, s.sent
      FROM public.profiles p
      LEFT JOIN public.signup_reminders s ON s.user_id = p.id AND s.kind = 'profissional'
     WHERE p.status = 'incomplete'
       AND (p.account_type = 'professional' OR EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id = p.id AND u.role = 'professional'))
       AND coalesce(s.sent, 0) < 2
       AND CASE WHEN coalesce(s.sent, 0) = 0 THEN p.created_at <= _now - interval '1 day' ELSE s.last_at <= _now - interval '3 days' END
     LIMIT 200
  LOOP
    PERFORM public.notify(r.id, 'Falta pouco para você ver as vagas',
      coalesce(nullif(r.first, '') || ', p', 'P') || 'ara terminar seu cadastro no GiraJob ' || public.signup_missing_text(r.id)
        || '. Leva poucos minutos e as vagas perto de você já aparecem.',
      '/profissional/cadastro', NULL, false, '{}'::jsonb);
    INSERT INTO public.signup_reminders(user_id, kind, sent, last_at) VALUES (r.id, 'profissional', 1, _now)
    ON CONFLICT (user_id, kind) DO UPDATE SET sent = signup_reminders.sent + 1, last_at = _now;
    n := n + 1;
  END LOOP;

  -- Accounts that never chose between working and hiring.
  FOR r IN
    SELECT p.id, s.sent
      FROM public.profiles p
      LEFT JOIN public.signup_reminders s ON s.user_id = p.id AND s.kind = 'sem_tipo'
     WHERE p.account_type IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id = p.id)
       AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.owner_id = p.id)
       AND coalesce(s.sent, 0) < 2
       AND CASE WHEN coalesce(s.sent, 0) = 0 THEN p.created_at <= _now - interval '1 day' ELSE s.last_at <= _now - interval '3 days' END
     LIMIT 200
  LOOP
    PERFORM public.notify(r.id, 'Termine seu cadastro no GiraJob',
      'Falta só escolher: você quer trabalhar em eventos, bares e restaurantes, ou contratar uma equipe? Leva um minuto.',
      '/escolher-perfil', NULL, false, '{}'::jsonb);
    INSERT INTO public.signup_reminders(user_id, kind, sent, last_at) VALUES (r.id, 'sem_tipo', 1, _now)
    ON CONFLICT (user_id, kind) DO UPDATE SET sent = signup_reminders.sent + 1, last_at = _now;
    n := n + 1;
  END LOOP;

  -- Companies approved that never published nor sent a job to review.
  FOR r IN
    SELECT c.id AS company_id, c.owner_id, c.name, s.sent
      FROM public.companies c
      LEFT JOIN public.signup_reminders s ON s.user_id = c.owner_id AND s.kind = 'empresa_sem_vaga'
     WHERE c.owner_id IS NOT NULL AND c.approval = 'aprovada' AND NOT coalesce(c.blocked, false)
       AND NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = c.id AND (j.status <> 'draft' OR j.approval = 'pendente'))
       AND coalesce(s.sent, 0) < 2
       AND CASE WHEN coalesce(s.sent, 0) = 0 THEN coalesce(c.reviewed_at, c.created_at) <= _now - interval '1 day' ELSE s.last_at <= _now - interval '3 days' END
     LIMIT 200
  LOOP
    PERFORM public.notify(r.owner_id, 'Publique sua primeira vaga',
      r.name || ' já está aprovada no GiraJob. Crie a vaga em poucos minutos: os profissionais perto do evento recebem o aviso na hora.',
      '/contratante/vagas/nova', NULL, false, '{}'::jsonb);
    INSERT INTO public.signup_reminders(user_id, kind, sent, last_at) VALUES (r.owner_id, 'empresa_sem_vaga', 1, _now)
    ON CONFLICT (user_id, kind) DO UPDATE SET sent = signup_reminders.sent + 1, last_at = _now;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.process_signup_reminders(timestamptz) FROM public, anon, authenticated;

-- Hook into the 5-minute robot.
DO $$
DECLARE def text; a text := 'IF _job IS NULL THEN PERFORM public.process_person_packages(_now); END IF;';
BEGIN
  def := pg_get_functiondef('public.process_presence_and_waitlist(timestamptz, uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'process_presence_and_waitlist: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, a || '
  IF _job IS NULL THEN PERFORM public.process_signup_reminders(_now); END IF;');
END $$;
