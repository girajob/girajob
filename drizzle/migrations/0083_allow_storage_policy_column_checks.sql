-- PostgreSQL checks referenced-column privileges for all applicable storage policies,
-- even when reading media rather than document attachments. RLS remains unchanged.
GRANT SELECT (file_path, request_id) ON public.support_messages TO anon, authenticated;
GRANT SELECT (id, user_id) ON public.support_requests TO anon, authenticated;
GRANT SELECT (file_path, payment_id) ON public.payment_messages TO anon, authenticated;
NOTIFY pgrst, 'reload schema';