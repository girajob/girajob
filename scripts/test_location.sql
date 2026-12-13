\set ON_ERROR_STOP 0
set session_replication_role = replica;
update public.profiles set city='São Miguel Arcanjo', state='SP', approx_lat=-23.88, approx_lng=-47.99 where id='00000000-0000-0000-0000-0000000000b1';
update public.jobs set city='São Miguel Arcanjo', state='SP', approx_lat=null, approx_lng=null, starts_at=now()+interval '2 hours', ends_at=now()+interval '5 hours', status='published', approval='aprovada' where id='00000000-0000-0000-0000-0000000000f1';
delete from public.job_checkin_points where job_id='00000000-0000-0000-0000-0000000000f1';
set session_replication_role = origin;
-- 1) trigger fills the city position when approx is missing
update public.jobs set approx_lat=null where id='00000000-0000-0000-0000-0000000000f1';
select '1 sem ponto vira cidade' t, approx_lat, approx_lng from public.jobs where id='00000000-0000-0000-0000-0000000000f1';
-- 2) map (worker) sees it
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select '2 mapa' t, count(*) from public.jobs_in_area(-24.5,-23.5,-48.5,-47.5);
reset role;
-- 3) company marks exact point; set_job_area afterwards must not move it
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select public.set_job_location('00000000-0000-0000-0000-0000000000f1', -23.8812345, -47.9954321);
select public.set_job_area('00000000-0000-0000-0000-0000000000f1', -10, -10);
reset role;
select '3 ponto exato mantido' t, j.approx_lat, j.approx_lng, p.checkin_lat from public.jobs j join public.job_checkin_points p on p.job_id=j.id where j.id='00000000-0000-0000-0000-0000000000f1';
-- 4) city edit with an exact point keeps the point (form refuses far pins)
update public.jobs set city='Pilar do Sul' where id='00000000-0000-0000-0000-0000000000f1';
select '4 cidade mudou com ponto' t, approx_lat from public.jobs where id='00000000-0000-0000-0000-0000000000f1';
update public.jobs set city='São Miguel Arcanjo' where id='00000000-0000-0000-0000-0000000000f1';
-- 5) a worker in another city cannot set the point
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select public.set_job_location('00000000-0000-0000-0000-0000000000f1', 0, 0);
select public.set_job_area('00000000-0000-0000-0000-0000000000f1', 0, 0);
reset role;
-- 6) checkin point never readable by a non-hired worker
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',false) \g /dev/null
select '6 ponto exato visível p/ outro' t, count(*) from public.job_checkin_points where job_id='00000000-0000-0000-0000-0000000000f1';
reset role;
