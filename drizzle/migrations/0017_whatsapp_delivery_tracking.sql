alter table public.notification_deliveries
  add column if not exists provider_message_id text,
  add column if not exists provider_status text,
  add column if not exists provider_status_at timestamptz,
  add column if not exists provider_events jsonb not null default '{}'::jsonb;
create index notification_deliveries_provider_idx on public.notification_deliveries(provider_message_id) where provider_message_id is not null;

create table public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  delivery_id text not null unique,
  event text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  attempts int not null default 0,
  last_attempt_at timestamptz
);
grant select on public.whatsapp_webhook_events to authenticated;
grant all on public.whatsapp_webhook_events to service_role;
alter table public.whatsapp_webhook_events enable row level security;
create policy "admin reads whatsapp events" on public.whatsapp_webhook_events for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create index whatsapp_webhook_events_pending_idx on public.whatsapp_webhook_events(last_attempt_at nulls first, received_at) where processed_at is null;

create function public.whatsapp_status_rank(_s text) returns int language sql immutable as $$
  select case _s when 'accepted' then 1 when 'sent' then 2 when 'delivered' then 3 when 'read' then 4 else 0 end
$$;

create function public.process_whatsapp_events(_limit int default 20) returns int
language plpgsql security definer set search_path = public as $$
declare e record; st jsonb; d public.notification_deliveries; unmatched boolean; n int := 0; ts timestamptz; val jsonb; s text;
begin
  for e in select * from public.whatsapp_webhook_events where processed_at is null
           order by last_attempt_at nulls first, received_at limit greatest(1, least(_limit, 100)) for update skip locked loop
    begin
      unmatched := false;
      val := e.payload #> '{entry,0,changes,0,value}';
      if e.event = 'whatsapp.status' then
        for st in select * from jsonb_array_elements(coalesce(val->'statuses', '[]'::jsonb)) loop
          select * into d from public.notification_deliveries where provider_message_id = st->>'id' and channel = 'whatsapp' limit 1 for update;
          if not found then unmatched := true; continue; end if;
          s := st->>'status';
          ts := case when (st->>'timestamp') ~ '^\d+$' then to_timestamp((st->>'timestamp')::bigint) else e.received_at end;
          if not (d.provider_events ? s) then
            update public.notification_deliveries set provider_events = provider_events || jsonb_build_object(s, ts) where id = d.id;
          end if;
          if s = 'failed' then
            if public.whatsapp_status_rank(d.provider_status) < 3 then
              update public.notification_deliveries set status = 'falhou', provider_status = 'failed', provider_status_at = ts,
                error = left(coalesce((st->'errors')::text, 'failed'), 1000) where id = d.id;
            end if;
          elsif d.provider_status is distinct from 'failed' and public.whatsapp_status_rank(s) > public.whatsapp_status_rank(d.provider_status) then
            update public.notification_deliveries set provider_status = s, provider_status_at = ts where id = d.id;
          end if;
        end loop;
      elsif e.event = 'whatsapp.account_update' then
        insert into public.platform_settings(key, value)
        values ('whatsapp_account_state', jsonb_build_object('event', val->>'event', 'ban', val #>> '{ban_info,waba_ban_state}', 'at', e.received_at))
        on conflict (key) do update set value = excluded.value, updated_at = now();
      end if;
      if unmatched and e.received_at > now() - interval '1 day' then
        update public.whatsapp_webhook_events set last_attempt_at = now(), attempts = attempts + 1 where id = e.id;
      else
        update public.whatsapp_webhook_events set processed_at = now(), last_attempt_at = now(), attempts = attempts + 1,
          processing_error = case when unmatched then 'status sem envio correspondente' end where id = e.id;
        n := n + 1;
      end if;
    exception when others then
      update public.whatsapp_webhook_events set last_attempt_at = now(), attempts = attempts + 1, processing_error = left(sqlerrm, 500) where id = e.id;
    end;
  end loop;
  return n;
end $$;
revoke execute on function public.process_whatsapp_events(int) from public, anon, authenticated;
grant execute on function public.process_whatsapp_events(int) to service_role;