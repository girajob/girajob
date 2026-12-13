-- Minha equipe: last time the person worked for the company, no-shows and late arrivals (> 15 min) with it; "trabalhos com
-- você" now counts only events the person entered (no-shows no longer count). Notes and removing favorites through RPCs so
-- managers with 'vagas' can use them (company_favorites RLS stays owner-only).
DROP FUNCTION IF EXISTS public.my_team(uuid, date);
CREATE OR REPLACE FUNCTION public.my_team(_company uuid, _date date DEFAULT NULL::date)
 RETURNS TABLE(professional_id uuid, full_name text, avatar_url text, is_favorite boolean, note text, teams jsonb, roles text[], avg_rating numeric, jobs_with_company bigint, free_on_date boolean,
   last_worked_at timestamptz, no_shows bigint, lates bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  WITH people AS (
    SELECT f.professional_id AS pid FROM public.company_favorites f WHERE f.company_id = _company
    UNION
    SELECT m.professional_id FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id WHERE t.company_id = _company
  )
  SELECT p.id, coalesce(p.full_name, 'Profissional'), p.avatar_url, fav.professional_id IS NOT NULL, fav.note,
    coalesce((SELECT jsonb_agg(jsonb_build_object('team_id', t.id, 'name', t.name, 'role_label', m.role_label) ORDER BY t.name)
                FROM public.company_team_members m JOIN public.company_teams t ON t.id = m.team_id
               WHERE t.company_id = _company AND m.professional_id = p.id), '[]'::jsonb),
    coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories_map cm
                JOIN public.professional_categories c ON c.id = cm.category_id WHERE cm.professional_id = p.id), '{}'::text[]),
    public.pro_rating_for(p.id, _company),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id AND b.checked_in_at IS NOT NULL AND b.ends_at <= now()),
    CASE WHEN _date IS NULL THEN NULL ELSE
      NOT EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
                   WHERE a.professional_id = p.id AND a.status IN ('applied','in_review','approved','hired')
                     AND NOT EXISTS (SELECT 1 FROM public.waitlist w WHERE w.application_id = a.id AND w.status IN ('aguardando','chamado'))
                     AND (j.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date)
      AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = p.id AND b.status = 'confirmed'
                     AND (b.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = _date) END,
    (SELECT max(b.starts_at) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id AND b.checked_in_at IS NOT NULL),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id AND b.no_show_at IS NOT NULL),
    (SELECT count(*) FROM public.bookings b WHERE b.company_id = _company AND b.professional_id = p.id
        AND coalesce(b.arrived_at, b.checked_in_at) > b.starts_at + interval '15 minutes')
  FROM people x JOIN public.profiles p ON p.id = x.pid
  LEFT JOIN public.company_favorites fav ON fav.company_id = _company AND fav.professional_id = p.id
  ORDER BY 2;
END $function$;
REVOKE ALL ON FUNCTION public.my_team(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_team(uuid, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_favorite_note(_company uuid, _professional uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.company_favorites SET note = nullif(left(btrim(coalesce(_note, '')), 500), '')
   WHERE company_id = _company AND professional_id = _professional;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta pessoa não está nos favoritos'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.remove_favorite(_company uuid, _professional uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  DELETE FROM public.company_favorites WHERE company_id = _company AND professional_id = _professional;
END $$;
REVOKE ALL ON FUNCTION public.set_favorite_note(uuid, uuid, text), public.remove_favorite(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_favorite_note(uuid, uuid, text), public.remove_favorite(uuid, uuid) TO authenticated;
