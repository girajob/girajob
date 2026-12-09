-- Admin ranking of workers (events worked, compliments, rating, companies that keep them in their team, friends brought)
-- and rewards GiraJob gives them (gift, money, highlight). Medal levels and the score live in src/lib/ranking.ts.

CREATE TABLE IF NOT EXISTS public.pro_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('brinde', 'dinheiro', 'destaque', 'outro')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  amount numeric(12,2) CHECK (amount IS NULL OR amount >= 0),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pro_rewards_pro_idx ON public.pro_rewards (professional_id, created_at DESC);
ALTER TABLE public.pro_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_rewards FROM anon, authenticated;

-- One row per approved worker with what counts for the ranking. _days limits events, compliments, ratings and
-- incidents to the last N days (NULL = all time); team and friends are always all time.
CREATE OR REPLACE FUNCTION public.admin_pro_ranking(_days integer DEFAULT NULL, _city text DEFAULT NULL)
RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, city text, state text, member_since timestamptz,
  events bigint, compliments bigint, rating numeric, ratings bigint, teams bigint, referrals bigint, referrals_worked bigint,
  incidents bigint, no_shows bigint, rewards bigint, last_reward timestamptz, last_event timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE since timestamptz := CASE WHEN _days IS NULL THEN '-infinity'::timestamptz ELSE now() - make_interval(days => _days) END;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.avatar_url, p.city, p.state, p.created_at,
    (SELECT count(*) FROM public.bookings b WHERE b.professional_id = p.id AND b.checked_in_at IS NOT NULL AND b.starts_at >= since),
    (SELECT count(*) FROM public.incidents i WHERE i.professional_id = p.id AND i.against = 'profissional' AND i.kind = 'elogio' AND i.created_at >= since),
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.reviews r WHERE r.reviewee_id = p.id AND r.created_at >= since),
    (SELECT count(*) FROM public.reviews r WHERE r.reviewee_id = p.id AND r.created_at >= since),
    (SELECT count(DISTINCT x.company_id) FROM (
        SELECT f.company_id FROM public.company_favorites f WHERE f.professional_id = p.id
        UNION SELECT t.company_id FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE m.professional_id = p.id) x),
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = p.id),
    (SELECT count(*) FROM public.profiles w WHERE w.referred_by = p.id AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.id AND b.checked_in_at IS NOT NULL)),
    (SELECT count(*) FROM public.incidents i WHERE i.professional_id = p.id AND i.against = 'profissional' AND i.kind = 'ocorrencia'
        AND i.decision IN ('advertir', 'suspender', 'bloquear') AND i.created_at >= since),
    (SELECT count(*) FROM public.bookings b WHERE b.professional_id = p.id AND b.status = 'no_show' AND b.starts_at >= since),
    (SELECT count(*) FROM public.pro_rewards w WHERE w.professional_id = p.id),
    (SELECT max(w.created_at) FROM public.pro_rewards w WHERE w.professional_id = p.id),
    (SELECT max(b.starts_at) FROM public.bookings b WHERE b.professional_id = p.id AND b.checked_in_at IS NOT NULL)
  FROM public.profiles p
  WHERE p.account_type = 'professional' AND p.status = 'approved'
    AND (_city IS NULL OR btrim(_city) = '' OR lower(p.city) = lower(btrim(_city)))
    AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.checked_in_at IS NOT NULL)
  LIMIT 2000;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pro_ranking(integer, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pro_ranking(integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_give_reward(_pro uuid, _kind text, _title text, _amount numeric DEFAULT NULL, _note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE rid uuid; first text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _kind NOT IN ('brinde', 'dinheiro', 'destaque', 'outro') THEN RAISE EXCEPTION 'Tipo de prêmio inválido'; END IF;
  IF char_length(btrim(coalesce(_title, ''))) < 2 THEN RAISE EXCEPTION 'Escreva o que a pessoa vai ganhar'; END IF;
  IF _kind = 'dinheiro' AND coalesce(_amount, 0) <= 0 THEN RAISE EXCEPTION 'Informe o valor'; END IF;
  INSERT INTO public.pro_rewards (professional_id, kind, title, amount, note, created_by)
  VALUES (_pro, _kind, btrim(_title), CASE WHEN _kind = 'dinheiro' THEN _amount END, nullif(left(btrim(coalesce(_note, '')), 500), ''), auth.uid())
  RETURNING id INTO rid;
  SELECT split_part(coalesce(full_name, ''), ' ', 1) INTO first FROM public.profiles WHERE id = _pro;
  PERFORM public.notify(_pro, 'Você ganhou um presente da GiraJob! 🎉',
    coalesce(nullif(first, '') || ', o', 'O') || ' seu trabalho está sendo reconhecido: ' || btrim(_title)
      || CASE WHEN _kind = 'dinheiro' THEN ' (R$ ' || replace(to_char(_amount, 'FM999999990.00'), '.', ',') || ')' ELSE '' END || '.',
    '/profissional/perfil', NULL, false, jsonb_build_object('reward_id', rid));
  PERFORM public.write_audit('pro_reward', 'profile', _pro, jsonb_build_object('kind', _kind, 'title', _title, 'amount', _amount));
  RETURN rid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_give_reward(uuid, text, text, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_give_reward(uuid, text, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_pro_rewards(_pro uuid)
RETURNS TABLE(id uuid, kind text, title text, amount numeric, note text, created_at timestamptz, given_by text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT w.id, w.kind, w.title, w.amount, w.note, w.created_at, p.full_name
    FROM public.pro_rewards w LEFT JOIN public.profiles p ON p.id = w.created_by
    WHERE w.professional_id = _pro ORDER BY w.created_at DESC;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_pro_rewards(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_pro_rewards(uuid) TO authenticated;

-- The worker sees their own rewards on the profile.
CREATE OR REPLACE FUNCTION public.my_rewards()
RETURNS TABLE(kind text, title text, amount numeric, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT w.kind, w.title, w.amount, w.created_at FROM public.pro_rewards w WHERE w.professional_id = auth.uid() ORDER BY w.created_at DESC LIMIT 50 $$;
REVOKE EXECUTE ON FUNCTION public.my_rewards() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_rewards() TO authenticated;
