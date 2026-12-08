CREATE FUNCTION public.cpf_is_valid(_cpf text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare s1 int := 0; s2 int := 0; d1 int; d2 int; i int;
begin
  if _cpf is null or _cpf !~ '^[0-9]{11}$' then return false; end if;
  if _cpf = repeat(substr(_cpf,1,1), 11) then return false; end if;
  for i in 1..9 loop
    s1 := s1 + substr(_cpf,i,1)::int * (11 - i);
    s2 := s2 + substr(_cpf,i,1)::int * (12 - i);
  end loop;
  d1 := (s1 * 10) % 11; if d1 = 10 then d1 := 0; end if;
  s2 := s2 + d1 * 2;
  d2 := (s2 * 10) % 11; if d2 = 10 then d2 := 0; end if;
  return d1 = substr(_cpf,10,1)::int and d2 = substr(_cpf,11,1)::int;
end $function$;

ALTER TABLE public.profiles ADD COLUMN cpf text;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_cpf_valid CHECK (cpf IS NULL OR public.cpf_is_valid(cpf));
COMMENT ON COLUMN public.profiles.cpf IS 'Personal data. Never select it in applicant lists or public reads; it only leaves through attendance_list.';

CREATE FUNCTION public.attendance_list(_job uuid, _job_role uuid DEFAULT NULL, _full_cpf boolean DEFAULT false)
 RETURNS TABLE(booking_id uuid, name text, job_role_id uuid, role_label text, cpf text, entry_at timestamptz, exit_at timestamptz, entry_method text, entry_document text, entry_distance_m integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j public.jobs; v_full boolean := coalesce(_full_cpf, false); n integer;
begin
  select * into j from public.jobs where id = _job;
  if not found or auth.uid() is null or not (public.owns_company(j.company_id) or public.has_role(auth.uid(),'admin')) then
    raise exception 'Sem permissão';
  end if;
  if v_full then
    select count(*) into n from public.bookings b
      where b.job_id = _job and b.status <> 'cancelled' and (_job_role is null or b.job_role_id = _job_role);
    perform public.write_audit('attendance_full_cpf', 'job', _job, jsonb_build_object('job_role_id', _job_role, 'people', n));
  end if;
  return query
  select b.id, coalesce(p.full_name, 'Profissional'), b.job_role_id, b.role_label,
    case when p.cpf is null then 'não informado'
         when v_full then substr(p.cpf,1,3) || '.' || substr(p.cpf,4,3) || '.' || substr(p.cpf,7,3) || '-' || substr(p.cpf,10,2)
         else '***.' || substr(p.cpf,4,3) || '.' || substr(p.cpf,7,3) || '-**' end,
    coalesce(i.at, b.checked_in_at), coalesce(o.at, b.checked_out_at), i.method, i.document_type, i.distance_m
  from public.bookings b
  join public.profiles p on p.id = b.professional_id
  left join lateral (select c.at, c.method, c.document_type, c.distance_m from public.checkins c where c.booking_id = b.id and c.kind = 'entrada' order by c.at limit 1) i on true
  left join lateral (select c.at from public.checkins c where c.booking_id = b.id and c.kind = 'saida' order by c.at desc limit 1) o on true
  where b.job_id = _job and b.status <> 'cancelled' and (_job_role is null or b.job_role_id = _job_role)
  order by b.role_label nulls last, 2, b.id;
end $function$;
REVOKE EXECUTE ON FUNCTION public.attendance_list(uuid, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.attendance_list(uuid, uuid, boolean) TO authenticated;