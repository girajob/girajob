ALTER POLICY "settings readable" ON public.platform_settings TO authenticated USING (key IN ('theme', 'support_whatsapp') OR (select public.has_role((select auth.uid()), 'admin')));
ALTER POLICY "reviews readable" ON public.reviews TO authenticated USING (reviewer_id = (select auth.uid()) OR reviewee_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')) OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = reviews.booking_id AND public.company_member_any(b.company_id)));
ALTER POLICY "companies readable" ON public.companies TO authenticated USING (owner_id = (select auth.uid()) OR (seller_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'seller'))) OR public.company_member_any(id) OR (select public.has_role((select auth.uid()), 'admin')));

-- This invoker view is a return type, not a way around company access rules.
CREATE VIEW public.company_display_info WITH (security_invoker = true) AS SELECT id, name, logo_url FROM public.companies;
GRANT SELECT ON public.company_display_info TO authenticated, service_role;
-- Computed relationship returns only display fields after checking access to the actual job.
CREATE FUNCTION public.company_display_info(_job public.jobs)
RETURNS SETOF public.company_display_info ROWS 1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT c.id, c.name, c.logo_url FROM public.companies c
 JOIN public.jobs j ON j.company_id = c.id
 WHERE j.id = _job.id AND auth.uid() IS NOT NULL AND (
   public.has_role(auth.uid(), 'admin') OR public.company_member_any(c.id)
   OR (j.status <> 'draft' AND NOT public.blocked_by_company(c.id))
   OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id = j.id AND b.professional_id = auth.uid())
 )
$$;
REVOKE ALL ON FUNCTION public.company_display_info(public.jobs) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_display_info(public.jobs) TO authenticated, service_role;

CREATE FUNCTION public.can_read_linked_media(_bucket text, _path text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
 IF _bucket NOT IN ('media','avatars','banners') THEN RETURN false; END IF;
 -- Public job imagery only, not arbitrary objects in a bucket.
 IF EXISTS (SELECT 1 FROM public.jobs j JOIN public.companies c ON c.id=j.company_id
   WHERE j.status IN ('published','filled') AND j.approval='aprovada' AND NOT j.is_demo
     AND NOT c.blocked AND NOT public.blocked_by_company(c.id)
     AND ((j.banner_url=_path AND _bucket IN ('media','banners')) OR (c.logo_url=_path AND _bucket IN ('media','avatars')))) THEN RETURN true; END IF;
 IF auth.uid() IS NULL THEN RETURN false; END IF;
 RETURN EXISTS (SELECT 1 FROM public.jobs j WHERE j.banner_url=_path AND _bucket IN ('media','banners')
    AND (public.company_member_any(j.company_id) OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.job_id=j.id AND b.professional_id=auth.uid())))
 OR EXISTS (SELECT 1 FROM public.companies c WHERE c.logo_url=_path AND _bucket IN ('media','avatars')
    AND (public.company_member_any(c.id) OR c.seller_id=auth.uid() OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.company_id=c.id AND b.professional_id=auth.uid())))
 OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.avatar_url=_path AND _bucket IN ('media','avatars') AND (
    p.id=auth.uid()
    OR EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id=a.job_id WHERE a.professional_id=p.id AND public.company_member_any(j.company_id))
    OR EXISTS (SELECT 1 FROM public.company_favorites f WHERE f.professional_id=p.id AND public.company_member_any(f.company_id))
    OR EXISTS (SELECT 1 FROM public.company_team_members m JOIN public.company_teams t ON t.id=m.team_id WHERE m.professional_id=p.id AND public.company_member_any(t.company_id))
 ));
END $$;
REVOKE ALL ON FUNCTION public.can_read_linked_media(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_linked_media(text,text) TO anon, authenticated, service_role;
ALTER POLICY "media bucket read" ON storage.objects TO anon, authenticated USING (
 bucket_id='media' AND (
 (storage.foldername(name))[1]=(select auth.uid())::text
 OR CASE WHEN (select auth.uid()) IS NOT NULL THEN (select public.has_role((select auth.uid()), 'admin')) ELSE false END
 OR public.can_read_linked_media(bucket_id,name)));
ALTER POLICY "media public read" ON storage.objects TO anon, authenticated USING (
 bucket_id IN ('avatars','banners') AND (
 (storage.foldername(name))[1]=(select auth.uid())::text
 OR CASE WHEN (select auth.uid()) IS NOT NULL THEN (select public.has_role((select auth.uid()), 'admin')) ELSE false END
 OR public.can_read_linked_media(bucket_id,name)));
NOTIFY pgrst, 'reload schema';