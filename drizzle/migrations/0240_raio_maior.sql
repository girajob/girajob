-- The worker can choose a bigger radius (100 or 200 km) or type their own, from 1 to 500 km (was only 5, 10, 20 or 50).
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_max_distance_allowed;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_max_distance_allowed CHECK (max_distance_km IS NULL OR max_distance_km BETWEEN 1 AND 500);
