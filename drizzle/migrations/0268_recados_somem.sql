-- Recados na tela do profissional: só do evento em andamento ou que terminou há menos de 24 h.
-- Os recados continuam guardados para a empresa (painel da vaga) e para o admin.
CREATE OR REPLACE FUNCTION public.my_messages()
 RETURNS TABLE(id uuid, job_id uuid, job_title text, job_starts_at timestamp with time zone, company_name text, company_logo text, kind text, priority text, place text, body text, sender_name text, created_at timestamp with time zone, read_at timestamp with time zone, response text, response_note text, responded_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT m.id, m.job_id, j.title, j.starts_at, c.name, c.logo_url, m.kind, m.priority, m.place, m.body, m.sender_name, m.created_at,
         m.read_at, m.response, m.response_note, m.responded_at
  FROM public.job_messages m JOIN public.jobs j ON j.id = m.job_id JOIN public.companies c ON c.id = m.company_id
  WHERE m.professional_id = auth.uid() AND j.ends_at > now() - interval '24 hours'
  ORDER BY m.created_at DESC LIMIT 200;
$function$;
