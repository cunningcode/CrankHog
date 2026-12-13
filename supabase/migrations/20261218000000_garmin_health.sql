-- Garmin Connect's sleep and recovery (December 2026, Garmin's Health API): each night's sleep, the
-- overnight HRV, the day's resting heart rate, stress and Body Battery, and VO2 max, pushed by Garmin to
-- the garmin-oauth Edge Function, which keeps a few numbers a day here (never the minute-by-minute
-- data). The rider's devices read them for the readiness card on Home and, only with "Let my coach see
-- Garmin data" on, for the coach (core/health/readiness.ts). Friends never see them.
--
-- Only with the rider's Health permission on Garmin's consent page (HEALTH_EXPORT). Taking it back, or
-- disconnecting, deletes them; so does deleting the account (the rows go with auth.users).

create sequence public.garmin_health_seq;

create table public.garmin_health (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  -- The day Garmin Connect shows it on (a night's sleep on the morning it ended).
  day         date        not null,
  data        jsonb       not null check (octet_length(data::text) <= 4096),
  seq         bigint      not null default nextval('public.garmin_health_seq'),
  received_at timestamptz not null default now(),
  primary key (user_id, day)
);

create index garmin_health_by_seq on public.garmin_health (user_id, seq);

alter table public.garmin_health enable row level security;

create policy garmin_health_own on public.garmin_health
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.garmin_health from public, anon, authenticated;
grant select on public.garmin_health to authenticated;

create function public.garmin_drop_health(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_health where user_id = p_user;
end $$;

-- Disconnecting now takes the sleep and recovery too (replacing *_garmin.sql's).
create or replace function public.garmin_forget(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.garmin_drop_activities(p_user);
  perform public.garmin_drop_health(p_user);
  delete from public.garmin_pending where user_id = p_user;
  delete from public.garmin_links where user_id = p_user;
end $$;

-- A permission taken back takes what it covered (replacing *_garmin.sql's): activities, and now health.
create or replace function public.garmin_set_permissions(p_garmin_user text, p_permissions text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[] := coalesce(p_permissions, '{}');
begin
  update public.garmin_links
     set permissions = perms, updated_at = now()
   where garmin_user_id = p_garmin_user
  returning user_id into uid;
  if uid is null then
    return;
  end if;
  if not ('ACTIVITY_EXPORT' = any (perms)) then
    perform public.garmin_drop_activities(uid);
  end if;
  if not ('HEALTH_EXPORT' = any (perms)) then
    perform public.garmin_drop_health(uid);
  end if;
end $$;

-- Days of sleep and recovery Garmin pushed for one of its users: each row `{ day: 'YYYY-MM-DD', … }` with
-- only the numbers that came, merged into the day's, one row at a time (a push carries a day's sleep, HRV
-- and dailies, and one upsert can't touch a day twice). Nothing without the Health permission.
create function public.garmin_put_health(p_garmin_user text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[];
  r jsonb;
  k integer;
  n integer := 0;
begin
  select user_id, permissions into uid, perms from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is null or not ('HEALTH_EXPORT' = any (perms)) or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    continue when jsonb_typeof(r) <> 'object' or coalesce(r ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$';
    insert into public.garmin_health as h (user_id, day, data)
    values (uid, (r ->> 'day')::date, r - 'day')
    on conflict (user_id, day) do update
      set data = h.data || excluded.data,
          seq = nextval('public.garmin_health_seq'),
          received_at = now()
      where h.data is distinct from h.data || excluded.data;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $$;

revoke execute on function public.garmin_drop_health(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_put_health(text, jsonb) from public, anon, authenticated;
revoke execute on function public.garmin_forget(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_set_permissions(text, text[]) from public, anon, authenticated;
grant execute on function public.garmin_put_health(text, jsonb) to service_role;
grant execute on function public.garmin_set_permissions(text, text[]) to service_role;
