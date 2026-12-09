-- Sharing jobs and inviting friends: a public job page anyone can open, and a referral code per person
-- (profiles.referral_code / referred_by, both written only by the functions below).

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referral_code text UNIQUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_at timestamptz;

-- Same rules as before, plus the referral columns.
CREATE OR REPLACE FUNCTION public.guard_profile_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if current_setting('girajob.trusted', true) = 'on' then return new; end if;
  if auth.uid() is not null and not public.has_role(auth.uid(),'admin') then
    new.account_type := old.account_type;
    new.verification_provider := old.verification_provider;
    new.verification_ref := old.verification_ref;
    new.referral_code := old.referral_code;
    new.referred_by := old.referred_by;
    new.referred_at := old.referred_at;
    if new.status is distinct from old.status then
      if not (old.status = 'incomplete' and new.status = 'pending_verification') then
        new.status := old.status;
      end if;
    end if;
  end if;
  return new;
end $function$;

-- The signed-in person's code (created on first use): 6 letters/digits without look-alikes.
CREATE OR REPLACE FUNCTION public.my_referral_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE code text; alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  SELECT referral_code INTO code FROM public.profiles WHERE id = auth.uid();
  IF code IS NOT NULL THEN RETURN code; END IF;
  LOOP
    code := '';
    FOR i IN 1..6 LOOP code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE referral_code = code);
  END LOOP;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET referral_code = code WHERE id = auth.uid();
  PERFORM set_config('girajob.trusted', 'off', true);
  RETURN code;
END $function$;
REVOKE EXECUTE ON FUNCTION public.my_referral_code() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_referral_code() TO authenticated;

-- Called once after sign-up with the code from the link. Only for accounts up to 7 days old, never oneself.
CREATE OR REPLACE FUNCTION public.set_referrer(_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE me public.profiles; ref uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT * INTO me FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR me.referred_by IS NOT NULL OR me.created_at < now() - interval '7 days' THEN RETURN false; END IF;
  SELECT id INTO ref FROM public.profiles WHERE referral_code = upper(btrim(coalesce(_code, '')));
  IF ref IS NULL OR ref = auth.uid() THEN RETURN false; END IF;
  PERFORM set_config('girajob.trusted', 'on', true);
  UPDATE public.profiles SET referred_by = ref, referred_at = now() WHERE id = auth.uid();
  PERFORM set_config('girajob.trusted', 'off', true);
  PERFORM public.write_audit('referral', 'profile', auth.uid(), jsonb_build_object('by', ref));
  RETURN true;
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_referrer(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_referrer(text) TO authenticated;

-- Who joined with my code: first name only, when, and whether they already worked an event.
CREATE OR REPLACE FUNCTION public.my_referrals()
RETURNS TABLE(first_name text, joined_at timestamptz, approved boolean, worked boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  RETURN QUERY
  SELECT split_part(coalesce(nullif(btrim(p.full_name), ''), 'Alguém'), ' ', 1), p.referred_at, p.status = 'approved',
    EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.checked_in_at IS NOT NULL)
  FROM public.profiles p WHERE p.referred_by = auth.uid()
  ORDER BY p.referred_at DESC
  LIMIT 200;
END $function$;
REVOKE EXECUTE ON FUNCTION public.my_referrals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_referrals() TO authenticated;

-- Public page of a live job: what a friend needs to decide, without the exact address.
CREATE OR REPLACE FUNCTION public.public_job(_job uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE j public.jobs; c public.companies;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR j.status NOT IN ('published', 'filled') OR j.approval <> 'aprovada' OR coalesce(j.is_demo, false) THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.companies WHERE id = j.company_id;
  RETURN jsonb_build_object(
    'id', j.id, 'title', j.title, 'company', c.name, 'logo_url', c.logo_url, 'venue_name', j.venue_name,
    'city', j.city, 'state', j.state, 'starts_at', j.starts_at, 'ends_at', j.ends_at, 'pay_amount', j.pay_amount,
    'description', j.description, 'requirements', j.requirements, 'benefits', j.benefits,
    'open', j.status = 'published' AND j.starts_at > now() AND (j.application_deadline IS NULL OR j.application_deadline > now()),
    'roles', coalesce((SELECT jsonb_agg(jsonb_build_object('label', r.label, 'pay', r.pay_amount, 'positions', r.positions,
        'filled', (SELECT count(*) FROM public.bookings b WHERE b.job_role_id = r.id AND b.status <> 'cancelled')) ORDER BY r.pay_amount DESC)
      FROM public.job_roles r WHERE r.job_id = j.id), '[]'::jsonb));
END $function$;
REVOKE EXECUTE ON FUNCTION public.public_job(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.public_job(uuid) TO anon, authenticated;
