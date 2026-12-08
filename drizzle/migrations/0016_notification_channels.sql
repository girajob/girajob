create extension if not exists pg_net with schema extensions;

alter table public.notifications
  add column if not exists kind text,
  add column if not exists urgent boolean not null default false,
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists dispatched_at timestamptz;
update public.notifications set dispatched_at = created_at where dispatched_at is null;
alter table public.notifications add constraint notifications_kind_check
  check (kind is null or kind in ('contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia','empresa_atraso','ocorrencia'));
create index notifications_undispatched_idx on public.notifications(created_at) where dispatched_at is null;
grant all on public.notifications to service_role;
grant select on public.profiles to service_role;

alter table public.profiles
  add column if not exists whatsapp_opt_in boolean not null default false,
  add column if not exists whatsapp_opt_in_at timestamptz;

create function public.stamp_whatsapp_opt_in() returns trigger language plpgsql set search_path = public as $$
begin
  if new.whatsapp_opt_in is distinct from old.whatsapp_opt_in then
    new.whatsapp_opt_in_at := case when new.whatsapp_opt_in then now() else null end;
  else
    new.whatsapp_opt_in_at := old.whatsapp_opt_in_at;
  end if;
  return new;
end $$;
create trigger profiles_whatsapp_opt_in before update on public.profiles for each row execute function public.stamp_whatsapp_opt_in();

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) < 2000),
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  user_agent text,
  created_at timestamptz not null default now()
);
grant select, insert, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
alter table public.push_subscriptions enable row level security;
create policy "own push subscriptions read" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "own push subscriptions insert" on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own push subscriptions delete" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);

create table public.notification_preferences (
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('contratado','confirmar_presenca','chamado_reserva','convite','evento_alterado','vagas_novas','empresa_desistencia','empresa_atraso','ocorrencia')),
  push boolean not null default true,
  whatsapp boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);
grant select, insert, update, delete on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;
alter table public.notification_preferences enable row level security;
create policy "own notification preferences read" on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy "own notification preferences insert" on public.notification_preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own notification preferences update" on public.notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own notification preferences delete" on public.notification_preferences for delete to authenticated using (user_id = (select auth.uid()));

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  channel text not null check (channel in ('push','whatsapp')),
  status text not null check (status in ('enviado','falhou','sem_inscricao')),
  error text,
  sent_at timestamptz not null default now()
);
grant select on public.notification_deliveries to authenticated;
grant all on public.notification_deliveries to service_role;
alter table public.notification_deliveries enable row level security;
create policy "admin reads deliveries" on public.notification_deliveries for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create index notification_deliveries_sent_idx on public.notification_deliveries(sent_at);
create index notification_deliveries_notification_idx on public.notification_deliveries(notification_id);

create function public.save_push_subscription(_endpoint text, _p256dh text, _auth text, _user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre para continuar'; end if;
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), _endpoint, _p256dh, _auth, left(_user_agent, 300))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;
revoke execute on function public.save_push_subscription(text,text,text,text) from public, anon;
grant execute on function public.save_push_subscription(text,text,text,text) to authenticated;

drop function public.notify(uuid,text,text,text);
create function public.notify(_user uuid, _title text, _body text, _link text, _kind text default null, _urgent boolean default false, _data jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications(user_id,title,body,link,kind,urgent,data)
  values (_user,_title,_body,_link,_kind,coalesce(_urgent,false),coalesce(_data,'{}'::jsonb));
$$;
revoke execute on function public.notify(uuid,text,text,text,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.notify(uuid,text,text,text,text,boolean,jsonb) to service_role;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.confirm_hire(uuid)'::regprocedure);
  d := replace(d, $a$'/profissional/agenda');$a$,
    $a$'/profissional/agenda','contratado',false,jsonb_build_object('cargo',coalesce(r.label,j.title),'evento',j.title,'data',to_char(s at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')));$a$);
  if position($a$'contratado'$a$ in d) = 0 then raise exception 'confirm_hire patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.switch_application(uuid,uuid,uuid,text)'::regprocedure);
  d := replace(d, $a$oj.title,'/contratante/vagas/'||oj.id);$a$,
    $a$oj.title,'/contratante/vagas/'||oj.id,'empresa_desistencia',late,jsonb_build_object('cargo',coalesce(old_label,oj.title),'evento',oj.title,'data',to_char(oj.starts_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')));$a$);
  if position($a$'empresa_desistencia'$a$ in d) = 0 then raise exception 'switch_application patch failed'; end if;
  execute d;
end $$;

insert into public.platform_settings(key, value) values ('notify_webhook_urls',
  '["https://project--efd73058-9565-4003-a57b-8d7ba12b44ee.lovable.app/api/public/notifications/send","https://project--efd73058-9565-4003-a57b-8d7ba12b44ee-dev.lovable.app/api/public/notifications/send"]'::jsonb)
on conflict (key) do nothing;

create function public.dispatch_notification() returns trigger language plpgsql security definer set search_path = public as $$
declare u text;
begin
  begin
    for u in select jsonb_array_elements_text(value) from public.platform_settings where key = 'notify_webhook_urls' loop
      perform net.http_post(url := u, body := jsonb_build_object('id', new.id),
        headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 10000);
    end loop;
  exception when others then null;
  end;
  return new;
end $$;
revoke execute on function public.dispatch_notification() from public, anon, authenticated;
create trigger notifications_dispatch after insert on public.notifications for each row execute function public.dispatch_notification();

create function public.admin_notification_stats(_days int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.has_role(auth.uid(),'admin') then raise exception 'Sem permissão'; end if;
  select coalesce(jsonb_object_agg(channel, s), '{}'::jsonb) into r from (
    select channel, jsonb_object_agg(status, n) s from (
      select channel, status, count(*) n from public.notification_deliveries
      where sent_at >= now() - make_interval(days => greatest(1, least(_days, 365))) group by 1, 2
    ) x group by channel
  ) y;
  return r;
end $$;
revoke execute on function public.admin_notification_stats(int) from public, anon;
grant execute on function public.admin_notification_stats(int) to authenticated;