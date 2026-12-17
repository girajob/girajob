-- Every worker gets an approximate position, so nearby notices reach them.
-- Before: the position was saved only when the worker tapped "Usar minha localização" in the sign-up, so many workers had
-- none and never got "Anunciar perto do evento" substitute calls (and "vagas novas" only by exact city name).
-- Now: the sign-up looks the CEP/address up on the map (client side, rounded to ~1 km); when that is missing, this trigger
-- copies the city's position (city_position, the same used for jobs without a point). A city change without a new point
-- also refreshes it. Workers already registered get it now.
-- The substitute announcement also reaches workers who still have no position when they live in the event's city.

CREATE OR REPLACE FUNCTION public.profiles_fill_area()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pos record;
BEGIN
  -- Keep a position the worker (or the sign-up) just set, or one that still matches the city.
  IF NEW.approx_lat IS NOT NULL AND (TG_OP = 'INSERT'
     OR (NEW.city IS NOT DISTINCT FROM OLD.city AND NEW.state IS NOT DISTINCT FROM OLD.state)
     OR NEW.approx_lat IS DISTINCT FROM OLD.approx_lat) THEN
    RETURN NEW;
  END IF;
  IF coalesce(btrim(NEW.city), '') = '' OR coalesce(btrim(NEW.state), '') = '' THEN RETURN NEW; END IF;
  SELECT * INTO pos FROM public.city_position(NEW.city, NEW.state);
  -- A city without known position clears an old point from another city (the city name is used instead).
  NEW.approx_lat := pos.lat; NEW.approx_lng := pos.lng;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS profiles_fill_area ON public.profiles;
CREATE TRIGGER profiles_fill_area BEFORE INSERT OR UPDATE OF city, state, approx_lat, approx_lng ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_fill_area();

-- Workers registered without a position: their city's position.
UPDATE public.profiles p SET approx_lat = c.lat, approx_lng = c.lng
FROM (SELECT p2.id, (public.city_position(p2.city, p2.state)).* FROM public.profiles p2
       WHERE p2.approx_lat IS NULL AND coalesce(btrim(p2.city), '') <> '' AND coalesce(btrim(p2.state), '') <> '') c
WHERE p.id = c.id AND c.lat IS NOT NULL;

-- Substitute announcement: workers with no position at all still get it when they live in the event's city.
DO $$
DECLARE def text; a text; b text;
BEGIN
  def := pg_get_functiondef('public.call_substitutes(uuid, uuid, uuid[], integer, timestamp with time zone, text, boolean, boolean)'::regprocedure);
  a := '      WHERE pr.status = ''approved'' AND pr.approx_lat IS NOT NULL AND pr.approx_lng IS NOT NULL';
  b := '        AND public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng) <= 20000';
  IF position(a IN def) = 0 OR position(b IN def) = 0 THEN RAISE EXCEPTION 'call_substitutes: trecho não encontrado'; END IF;
  def := replace(def, a, '      WHERE pr.status = ''approved''');
  def := replace(def, b, '        AND (CASE WHEN pr.approx_lat IS NOT NULL AND pr.approx_lng IS NOT NULL
               THEN public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng) <= 20000
               ELSE public.category_key(coalesce(pr.city, '''')) = public.category_key(coalesce(j.city, ''''))
                    AND upper(coalesce(pr.state, '''')) = upper(coalesce(j.state, '''')) END)');
  def := replace(def, '      ORDER BY public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng)',
                      '      ORDER BY public.distance_m(pr.approx_lat, pr.approx_lng, j.approx_lat, j.approx_lng) NULLS LAST');
  EXECUTE def;
END $$;
