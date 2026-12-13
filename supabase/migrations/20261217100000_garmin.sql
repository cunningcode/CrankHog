-- Garmin Connect (December 2026). A rider with a CrankHog account connects their Garmin account in
-- Settings → Connections; Garmin then pushes each activity they record to the garmin-oauth Edge Function
-- (supabase/functions/garmin-oauth), which keeps a summary of it here for the rider's devices to read
-- (src/renderer/src/plan/garmin-activities.ts). Never the GPS track or the samples: only the numbers in
-- core/sport/garmin-activity.ts `GarminSummary`.
--
-- Only the Edge Function writes (as service_role, through the functions below). A rider reads their own
-- activities and whether they're connected; never the tokens. Those are in Vault as
-- 'garmin/<user_id>/access' and '.../refresh', which get_my_secrets can't reach (it only reads names
-- starting '<user_id>/'), so no app ever holds them (crankhog.app/privacy/#garmin).
--
-- Disconnecting (here, or in Garmin Connect, which pushes a deregistration) deletes the tokens, every
-- Garmin activity kept here, and the rider's synced copies of them: their records are marked deleted, so
-- each device removes them on its next sync. Taking back the activities permission does the same for
-- the activities. Deleting the account deletes all of it (the rows go with auth.users; a trigger takes
-- the tokens out of Vault).

-- The connection ----------------------------------------------------------------------------

create table public.garmin_links (
  user_id            uuid        primary key references auth.users (id) on delete cascade,
  -- Garmin's id for the rider: the same for every app they connect, and in every push.
  garmin_user_id     text        not null unique check (char_length(garmin_user_id) between 1 and 100),
  -- What the rider let CrankHog have, from Garmin's consent page: ACTIVITY_EXPORT, WORKOUT_IMPORT, COURSE_IMPORT…
  permissions        text[]      not null default '{}',
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.garmin_links enable row level security;
revoke all on public.garmin_links from public, anon, authenticated;

-- A sign-in under way: the PKCE verifier, kept here so it never leaves the server. Gone once used, and
-- after an hour unused.
create table public.garmin_pending (
  state      text        primary key check (char_length(state) between 20 and 200),
  user_id    uuid        not null references auth.users (id) on delete cascade,
  verifier   text        not null check (char_length(verifier) between 43 and 128),
  created_at timestamptz not null default now()
);

alter table public.garmin_pending enable row level security;
revoke all on public.garmin_pending from public, anon, authenticated;

-- The activities ----------------------------------------------------------------------------

create sequence public.garmin_activity_seq;

create table public.garmin_activities (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  -- Garmin Connect's id for the activity.
  activity_id text        not null check (activity_id ~ '^[0-9A-Za-z_-]{1,40}$'),
  started_at  timestamptz not null,
  data        jsonb       not null check (octet_length(data::text) <= 8192),
  -- Taken again whenever a row changes, so a device reading `seq > cursor` gets every new or changed row.
  seq         bigint      not null default nextval('public.garmin_activity_seq'),
  received_at timestamptz not null default now(),
  primary key (user_id, activity_id)
);

create index garmin_activities_seq on public.garmin_activities (user_id, seq);

alter table public.garmin_activities enable row level security;

create policy garmin_activities_own on public.garmin_activities
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.garmin_activities from public, anon, authenticated;
grant select on public.garmin_activities to authenticated;

-- Helpers -----------------------------------------------------------------------------------

create function public.garmin_put_secret(p_name text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  sid uuid;
begin
  select id into sid from vault.secrets where name = p_name;
  if sid is null then
    perform vault.create_secret(p_value, p_name);
  else
    perform vault.update_secret(sid, p_value);
  end if;
end $$;

-- The rider's Garmin activities go, here and (marked deleted) in their synced copies.
create function public.garmin_drop_activities(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_activities where user_id = p_user;
  update public.records
     set deleted = true, data = null, hash = null, blob_path = null,
         changed_at = greatest(now(), changed_at + interval '1 millisecond'), device_id = 'garmin-connect'
   where user_id = p_user and kind = 'db:activities' and key like 'garmin-%' and not deleted;
end $$;

-- The connection, its tokens and its activities go. The trigger below empties Vault.
create function public.garmin_forget(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.garmin_drop_activities(p_user);
  delete from public.garmin_pending where user_id = p_user;
  delete from public.garmin_links where user_id = p_user;
end $$;

create function public.garmin_links_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('garmin/' || old.user_id::text || '/access', 'garmin/' || old.user_id::text || '/refresh');
  return old;
end $$;

create trigger garmin_links_after_delete
  after delete on public.garmin_links
  for each row execute function public.garmin_links_after_delete();

-- For the Edge Function (service_role) --------------------------------------------------------

create function public.garmin_begin(p_user uuid, p_state text, p_verifier text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_pending where created_at < now() - interval '1 hour';
  insert into public.garmin_pending (state, user_id, verifier) values (p_state, p_user, p_verifier);
end $$;

-- The sign-in a callback finishes, used up; nothing for one older than 30 minutes.
create function public.garmin_take(p_state text)
returns table (user_id uuid, verifier text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    delete from public.garmin_pending p
     where p.state = p_state and p.created_at > now() - interval '30 minutes'
    returning p.user_id, p.verifier;
end $$;

-- Links the rider to their Garmin account and keeps the tokens. 'taken': that Garmin account is
-- another CrankHog account's, and stays so until it's disconnected there.
create function public.garmin_link(
  p_user uuid, p_garmin_user text, p_permissions text[],
  p_access text, p_refresh text, p_access_expires timestamptz, p_refresh_expires timestamptz
)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  was text;
begin
  if exists (select 1 from public.garmin_links where garmin_user_id = p_garmin_user and user_id <> p_user) then
    return 'taken';
  end if;
  select garmin_user_id into was from public.garmin_links where user_id = p_user;
  -- another Garmin account in place of the one before: the old one's activities go with it
  if was is not null and was <> p_garmin_user then
    perform public.garmin_drop_activities(p_user);
  end if;
  perform public.garmin_put_secret('garmin/' || p_user::text || '/access', p_access);
  perform public.garmin_put_secret('garmin/' || p_user::text || '/refresh', p_refresh);
  insert into public.garmin_links (user_id, garmin_user_id, permissions, access_expires_at, refresh_expires_at)
  values (p_user, p_garmin_user, coalesce(p_permissions, '{}'), p_access_expires, p_refresh_expires)
  on conflict (user_id) do update
    set garmin_user_id = excluded.garmin_user_id,
        permissions = excluded.permissions,
        access_expires_at = excluded.access_expires_at,
        refresh_expires_at = excluded.refresh_expires_at,
        connected_at = case when public.garmin_links.garmin_user_id = excluded.garmin_user_id then public.garmin_links.connected_at else now() end,
        updated_at = now();
  return 'ok';
end $$;

-- Tokens Garmin gave on a refresh (each refresh brings a new refresh token).
create function public.garmin_save_tokens(p_user uuid, p_access text, p_refresh text, p_access_expires timestamptz, p_refresh_expires timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.garmin_links where user_id = p_user) then
    return;
  end if;
  perform public.garmin_put_secret('garmin/' || p_user::text || '/access', p_access);
  perform public.garmin_put_secret('garmin/' || p_user::text || '/refresh', p_refresh);
  update public.garmin_links
     set access_expires_at = p_access_expires, refresh_expires_at = p_refresh_expires, updated_at = now()
   where user_id = p_user;
end $$;

create function public.garmin_tokens(p_user uuid)
returns table (garmin_user_id text, access text, refresh text, access_expires_at timestamptz, refresh_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.garmin_user_id,
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'garmin/' || l.user_id::text || '/access'),
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'garmin/' || l.user_id::text || '/refresh'),
         l.access_expires_at, l.refresh_expires_at
    from public.garmin_links l
   where l.user_id = p_user;
$$;

-- The rider disconnected in CrankHog (after Garmin was told).
create function public.garmin_unlink(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.garmin_forget(p_user);
end $$;

-- Garmin says the rider removed CrankHog in Garmin Connect (or CrankHog's own disconnect reached it).
create function public.garmin_deregister(p_garmin_user text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  select user_id into uid from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is not null then
    perform public.garmin_forget(uid);
  end if;
end $$;

-- The rider changed what CrankHog may have in Garmin Connect. Without the activities permission, the
-- activities go.
create function public.garmin_set_permissions(p_garmin_user text, p_permissions text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  update public.garmin_links
     set permissions = coalesce(p_permissions, '{}'), updated_at = now()
   where garmin_user_id = p_garmin_user
  returning user_id into uid;
  if uid is not null and not ('ACTIVITY_EXPORT' = any (coalesce(p_permissions, '{}'))) then
    perform public.garmin_drop_activities(uid);
  end if;
end $$;

-- Activities Garmin pushed for one of its users: each row the webhook's summary of one activity (only its
-- non-null fields, so a details push adds to a summary and never blanks it). Nothing for a Garmin user
-- who isn't connected, or who took the activities permission back. Returns how many rows changed.
create function public.garmin_put_activities(p_garmin_user text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[];
  n integer;
begin
  select user_id, permissions into uid, perms from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is null or not ('ACTIVITY_EXPORT' = any (perms)) or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  insert into public.garmin_activities as a (user_id, activity_id, started_at, data)
  select uid, r ->> 'activityId', to_timestamp((r ->> 'start')::double precision), r
    from jsonb_array_elements(p_rows) as r
   where jsonb_typeof(r) = 'object'
     and (r ->> 'activityId') ~ '^[0-9A-Za-z_-]{1,40}$'
     and jsonb_typeof(r -> 'start') = 'number'
  on conflict (user_id, activity_id) do update
    set data = a.data || excluded.data,
        started_at = excluded.started_at,
        seq = nextval('public.garmin_activity_seq'),
        received_at = now()
    where a.data is distinct from a.data || excluded.data;
  get diagnostics n = row_count;
  return n;
end $$;

-- For the rider's apps --------------------------------------------------------------------------

-- Whether this rider is connected, and what they allowed; no row when they aren't.
create function public.garmin_status()
returns table (connected boolean, permissions text[], connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select true, l.permissions, l.connected_at
    from public.garmin_links l
   where l.user_id = (select auth.uid());
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke execute on function public.garmin_put_secret(text, text) from public, anon, authenticated;
revoke execute on function public.garmin_drop_activities(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_forget(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_links_after_delete() from public, anon, authenticated;
revoke execute on function public.garmin_begin(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.garmin_take(text) from public, anon, authenticated;
revoke execute on function public.garmin_link(uuid, text, text[], text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.garmin_save_tokens(uuid, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.garmin_tokens(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_unlink(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_deregister(text) from public, anon, authenticated;
revoke execute on function public.garmin_set_permissions(text, text[]) from public, anon, authenticated;
revoke execute on function public.garmin_put_activities(text, jsonb) from public, anon, authenticated;
revoke execute on function public.garmin_status() from public, anon;

grant execute on function public.garmin_begin(uuid, text, text) to service_role;
grant execute on function public.garmin_take(text) to service_role;
grant execute on function public.garmin_link(uuid, text, text[], text, text, timestamptz, timestamptz) to service_role;
grant execute on function public.garmin_save_tokens(uuid, text, text, timestamptz, timestamptz) to service_role;
grant execute on function public.garmin_tokens(uuid) to service_role;
grant execute on function public.garmin_unlink(uuid) to service_role;
grant execute on function public.garmin_deregister(text) to service_role;
grant execute on function public.garmin_set_permissions(text, text[]) to service_role;
grant execute on function public.garmin_put_activities(text, jsonb) to service_role;
grant execute on function public.garmin_status() to authenticated;
