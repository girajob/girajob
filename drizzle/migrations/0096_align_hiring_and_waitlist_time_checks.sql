DO $patch$
DECLARE body text; old_check text; new_check text; fn text;
BEGIN
 FOREACH fn IN ARRAY ARRAY['confirm_hire(uuid)','accept_waitlist_call(uuid)','call_waitlist_internal(uuid,uuid,timestamp with time zone)'] LOOP
  body := pg_get_functiondef(('public.'||fn)::regprocedure);
  IF fn = 'confirm_hire(uuid)' THEN
   old_check := 'EXISTS(SELECT 1 FROM public.bookings b WHERE b.professional_id=a.professional_id AND b.status=''confirmed'' AND tstzrange(b.starts_at,b.ends_at,''[)'') && tstzrange(s,j.ends_at,''[)''))';
   new_check := 'public.application_day_conflict(a.professional_id, j.id, a.id) IS NOT NULL';
  ELSIF fn = 'accept_waitlist_call(uuid)' THEN
   old_check := 'EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = a.professional_id AND b.status = ''confirmed'' AND tstzrange(b.starts_at, b.ends_at, ''[)'') && tstzrange(s, j.ends_at, ''[)''))';
   new_check := 'public.application_day_conflict(a.professional_id, j.id, a.id) IS NOT NULL';
  ELSE
   old_check := 'EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = w.professional_id AND b.status = ''confirmed''
                           AND tstzrange(b.starts_at, b.ends_at, ''[)'') && tstzrange(s, j.ends_at, ''[)''))';
   new_check := 'public.application_day_conflict(w.professional_id, j.id, a.id) IS NOT NULL';
  END IF;
  IF position(old_check in body)=0 THEN RAISE EXCEPTION 'Expected legacy check missing in %', fn; END IF;
  EXECUTE replace(body, old_check, new_check);
 END LOOP;
END $patch$;
NOTIFY pgrst, 'reload schema';