-- WHOOP through the rider's CrankHog account (December 2026): each morning's recovery score, HRV and resting
-- heart rate, the night's sleep and the day's strain, for the readiness card on Home and, only with "Let my
-- coach see WHOOP data" on, for the coach (core/health/readiness.ts). Friends never see them.
--
-- WHOOP's API needs a client secret, so the connection lives in the whoop-oauth Edge Function
-- (supabase/functions/whoop-oauth), which signs the rider in, keeps the tokens here, reads the last few days
-- when WHOOP says something changed (or an app asks) and keeps a few numbers a day.
--
-- Only the Edge Function reads and writes the tokens (as service_role, through the functions below). They're in
-- Vault as 'whoop/<user_id>/access' and '.../refresh', which get_my_secrets can't reach (it only reads names
-- starting '<user_id>/'), so no app ever holds them.
--
-- A sign-in works as Garmin Connect's and Strava's do (*_garmin_fixes.sql, *_strava_account.sql): the callback
-- parks the tokens under the sign-in with a one-time claim (only its hash is kept), and the app finishes under
-- its own session (whoop_finish), only for the account that started it.
--
-- Disconnecting tells WHOOP (the function revokes first), then deletes the tokens and every number. Deleting the
-- account deletes them too (the rows go with auth.users; a trigger takes the tokens out of Vault).

-- The connection ----------------------------------------------------------------------------

create table public.whoop_links (
  user_id            uuid        primary key references auth.users (id) on delete cascade,
  -- WHOOP's id for the member: its webhooks name them by it.
  whoop_user_id      bigint      not null unique check (whoop_user_id > 0),
  access_expires_at  timestamptz,
  -- WHOOP's refresh tokens rotate, so refreshes take turns (whoop_lock_refresh), each call with an owner of its own.
  refresh_lock_until timestamptz,
  refresh_lock_owner text        check (char_length(refresh_lock_owner) <= 64),
  -- WHOOP refused the newest token: the rider must connect again. The days already here stay.
  refused_at         timestamptz,
  -- The last read asked for by an app (whoop_claim_sync), so opening Home never asks WHOOP over and over.
  synced_at          timestamptz,
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.whoop_links enable row level security;
revoke all on public.whoop_links from public, anon, authenticated;

-- A sign-in under way. Gone once finished, and after an hour either way.
create table public.whoop_pending (
  -- eight characters: WHOOP's rule for a state an app makes itself
  state             text        primary key check (state ~ '^[A-Za-z0-9]{8}$'),
  user_id           uuid        not null references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  -- The Mac app's loopback port, for the landing page to hand the claim to.
  ret_port          integer     check (ret_port between 1024 and 65535),
  taken_at          timestamptz,
  whoop_user_id     bigint      check (whoop_user_id > 0),
  access_expires_at timestamptz,
  claim_hash        text        unique check (claim_hash ~ '^[0-9a-f]{64}$'),
  parked_at         timestamptz
);

alter table public.whoop_pending enable row level security;
revoke all on public.whoop_pending from public, anon, authenticated;

-- A few numbers a day ---------------------------------------------------------------------------

create table public.whoop_health (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  -- The morning the night's sleep ended, on the rider's clock then.
  day         date        not null,
  data        jsonb       not null check (octet_length(data::text) <= 2048),
  received_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.whoop_health enable row level security;

create policy whoop_health_own on public.whoop_health
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.whoop_health from public, anon, authenticated;
grant select on public.whoop_health to authenticated;

-- Helpers -----------------------------------------------------------------------------------

create function public.whoop_put_secret(p_name text, p_value text)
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

create function public.whoop_links_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('whoop/' || old.user_id::text || '/access', 'whoop/' || old.user_id::text || '/refresh');
  return old;
end $$;

create trigger whoop_links_after_delete
  after delete on public.whoop_links
  for each row execute function public.whoop_links_after_delete();

-- A sign-in's parked tokens are in Vault as 'whoop/pending/<state>/…' until it's finished or forgotten.
create function public.whoop_pending_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('whoop/pending/' || old.state || '/access', 'whoop/pending/' || old.state || '/refresh');
  return old;
end $$;

create trigger whoop_pending_after_delete
  after delete on public.whoop_pending
  for each row execute function public.whoop_pending_after_delete();

create function public.whoop_prune()
returns void
language sql security definer set search_path = '' as $$
  delete from public.whoop_pending where created_at < now() - interval '1 hour';
$$;

-- For the Edge Function (service_role) --------------------------------------------------------

-- A sign-in starting. 'too-many': ten in the last hour is plenty.
create function public.whoop_begin(p_user uuid, p_state text, p_port integer default null)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.whoop_prune();
  if (select count(*) from public.whoop_pending where user_id = p_user) >= 10 then
    return 'too-many';
  end if;
  insert into public.whoop_pending (state, user_id, ret_port) values (p_state, p_user, p_port);
  return 'ok';
end $$;

-- The sign-in a callback finishes, used up (once): nothing for one older than 30 minutes or taken already.
create function public.whoop_take(p_state text)
returns table (user_id uuid, ret_port integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    update public.whoop_pending p
       set taken_at = now()
     where p.state = p_state and p.taken_at is null and p.created_at > now() - interval '30 minutes'
    returning p.user_id, p.ret_port;
end $$;

-- The tokens a callback got, parked under its sign-in with the claim's hash, for whoop_finish.
create function public.whoop_park(p_state text, p_whoop_user bigint, p_claim_hash text, p_access text, p_refresh text, p_access_expires timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.whoop_pending
     set whoop_user_id = p_whoop_user, claim_hash = p_claim_hash, access_expires_at = p_access_expires, parked_at = now()
   where state = p_state and taken_at is not null and parked_at is null;
  if not found then
    raise exception 'whoop: no sign-in to park';
  end if;
  perform public.whoop_put_secret('whoop/pending/' || p_state || '/access', p_access);
  perform public.whoop_put_secret('whoop/pending/' || p_state || '/refresh', p_refresh);
end $$;

-- The rider's app finishing a sign-in with the claim its browser was given: 'ok', 'taken' (that WHOOP is another
-- CrankHog account's), 'mismatch' (started by another CrankHog account) or 'expired'. A sign-in that didn't link is
-- dropped and its tokens forgotten, never revoked (revoking could end the connection someone already has).
create function public.whoop_finish(p_user uuid, p_claim_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.whoop_pending%rowtype;
  access text;
  refresh text;
begin
  perform public.whoop_prune();
  select * into p from public.whoop_pending
   where claim_hash = p_claim_hash and parked_at > now() - interval '30 minutes'
   for update;
  if not found then
    return 'expired';
  end if;
  if p.user_id <> p_user then
    delete from public.whoop_pending where state = p.state;
    return 'mismatch';
  end if;
  if exists (select 1 from public.whoop_links l where l.whoop_user_id = p.whoop_user_id and l.user_id <> p_user) then
    delete from public.whoop_pending where state = p.state;
    return 'taken';
  end if;
  select s.decrypted_secret into access from vault.decrypted_secrets s where s.name = 'whoop/pending/' || p.state || '/access';
  select s.decrypted_secret into refresh from vault.decrypted_secrets s where s.name = 'whoop/pending/' || p.state || '/refresh';
  if access is null or refresh is null then
    delete from public.whoop_pending where state = p.state;
    return 'expired';
  end if;
  -- another WHOOP in place of the one before: its days go
  delete from public.whoop_health h
   where h.user_id = p_user
     and exists (select 1 from public.whoop_links l where l.user_id = p_user and l.whoop_user_id <> p.whoop_user_id);
  perform public.whoop_put_secret('whoop/' || p_user::text || '/access', access);
  perform public.whoop_put_secret('whoop/' || p_user::text || '/refresh', refresh);
  insert into public.whoop_links (user_id, whoop_user_id, access_expires_at)
  values (p_user, p.whoop_user_id, p.access_expires_at)
  on conflict (user_id) do update
    set whoop_user_id = excluded.whoop_user_id,
        access_expires_at = excluded.access_expires_at,
        connected_at = case when public.whoop_links.whoop_user_id = excluded.whoop_user_id then public.whoop_links.connected_at else now() end,
        refresh_lock_until = null,
        refresh_lock_owner = null,
        refused_at = null,
        synced_at = null,
        updated_at = now();
  delete from public.whoop_pending where state = p.state;
  return 'ok';
end $$;

create function public.whoop_tokens(p_user uuid)
returns table (whoop_user_id bigint, access text, refresh text, access_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.whoop_user_id,
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whoop/' || l.user_id::text || '/access'),
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whoop/' || l.user_id::text || '/refresh'),
         l.access_expires_at
    from public.whoop_links l
   where l.user_id = p_user;
$$;

-- Tokens WHOOP gave on a refresh made with `p_previous`, kept only if that's still the refresh token on file: the
-- newest pair is never written over by an older one. False when it wasn't kept (or the rider isn't connected any more).
create function public.whoop_save_tokens(p_user uuid, p_access text, p_refresh text, p_access_expires timestamptz, p_previous text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  current text;
begin
  perform 1 from public.whoop_links where user_id = p_user for update;
  if not found then
    return false;
  end if;
  select s.decrypted_secret into current from vault.decrypted_secrets s where s.name = 'whoop/' || p_user::text || '/refresh';
  if current is distinct from p_previous then
    return false;
  end if;
  perform public.whoop_put_secret('whoop/' || p_user::text || '/access', p_access);
  perform public.whoop_put_secret('whoop/' || p_user::text || '/refresh', p_refresh);
  update public.whoop_links set access_expires_at = p_access_expires, refused_at = null, updated_at = now() where user_id = p_user;
  return true;
end $$;

-- The rider's refresh to do, for up to `p_seconds`, as `p_owner`: false while another call holds it.
create function public.whoop_lock_refresh(p_user uuid, p_seconds integer, p_owner text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.whoop_links
     set refresh_lock_until = now() + make_interval(secs => least(greatest(p_seconds, 1), 120)), refresh_lock_owner = p_owner
   where user_id = p_user and (refresh_lock_until is null or refresh_lock_until < now());
  return found;
end $$;

-- Lets the lock go, only if it's still this owner's (one that ran out may be another call's now).
create function public.whoop_unlock_refresh(p_user uuid, p_owner text)
returns void
language sql security definer set search_path = '' as $$
  update public.whoop_links set refresh_lock_until = null, refresh_lock_owner = null where user_id = p_user and refresh_lock_owner = p_owner;
$$;

-- WHOOP refused the refresh token `p_previous`: marked only while it's still the newest on file.
create function public.whoop_refused(p_user uuid, p_previous text)
returns void
language sql security definer set search_path = '' as $$
  update public.whoop_links l set refused_at = now(), updated_at = now()
   where l.user_id = p_user
     and (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whoop/' || p_user::text || '/refresh') is not distinct from p_previous;
$$;

-- An app's read of WHOOP to do now: false when one was done under `p_seconds` ago, or the rider isn't connected.
create function public.whoop_claim_sync(p_user uuid, p_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.whoop_links set synced_at = now()
   where user_id = p_user and (synced_at is null or synced_at < now() - make_interval(secs => least(greatest(p_seconds, 1), 86400)));
  return found;
end $$;

-- Which CrankHog account a WHOOP member's webhook is about; null when nobody here has it.
create function public.whoop_user_of(p_whoop_user bigint)
returns uuid
language sql stable security definer set search_path = '' as $$
  select l.user_id from public.whoop_links l where l.whoop_user_id = p_whoop_user;
$$;

-- Every day WHOOP has from `p_from` on, each `{ day: 'YYYY-MM-DD', … }` with only the numbers that came, in place of
-- what was here for those days (a night the rider deleted in WHOOP goes here too). `p_whoop_user` is whose they are:
-- nothing is kept if the rider disconnected, or connected another WHOOP, while they were being read.
create function public.whoop_put_health(p_user uuid, p_whoop_user bigint, p_from date, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
begin
  perform 1 from public.whoop_links where user_id = p_user and whoop_user_id = p_whoop_user for update;
  if not found or p_from is null or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  delete from public.whoop_health h
   where h.user_id = p_user and h.day >= p_from
     and not exists (select 1 from jsonb_array_elements(p_rows) r where r.value ->> 'day' = to_char(h.day, 'YYYY-MM-DD'));
  insert into public.whoop_health as h (user_id, day, data)
  select distinct on (r.value ->> 'day') p_user, (r.value ->> 'day')::date, r.value - 'day'
    from jsonb_array_elements(p_rows) r
   where jsonb_typeof(r.value) = 'object' and coalesce(r.value ->> 'day', '') ~ '^\d{4}-\d{2}-\d{2}$' and (r.value ->> 'day')::date >= p_from
  on conflict (user_id, day) do update
    set data = excluded.data, received_at = now()
    where h.data is distinct from excluded.data;
  get diagnostics n = row_count;
  return n;
end $$;

-- The rider disconnected (after WHOOP was told): everything goes. The trigger empties Vault.
create function public.whoop_unlink(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.whoop_pending where user_id = p_user;
  delete from public.whoop_health where user_id = p_user;
  delete from public.whoop_links where user_id = p_user;
end $$;

-- For the rider's apps --------------------------------------------------------------------------

-- Whether this rider's WHOOP is connected, and whether WHOOP wants them to connect again; no row when it isn't.
create function public.whoop_status()
returns table (connected boolean, refused boolean, connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select true, l.refused_at is not null, l.connected_at
    from public.whoop_links l
   where l.user_id = (select auth.uid());
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke execute on function public.whoop_put_secret(text, text) from public, anon, authenticated;
revoke execute on function public.whoop_links_after_delete() from public, anon, authenticated;
revoke execute on function public.whoop_pending_after_delete() from public, anon, authenticated;
revoke execute on function public.whoop_prune() from public, anon, authenticated;
revoke execute on function public.whoop_begin(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.whoop_take(text) from public, anon, authenticated;
revoke execute on function public.whoop_park(text, bigint, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.whoop_finish(uuid, text) from public, anon, authenticated;
revoke execute on function public.whoop_tokens(uuid) from public, anon, authenticated;
revoke execute on function public.whoop_save_tokens(uuid, text, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.whoop_lock_refresh(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.whoop_unlock_refresh(uuid, text) from public, anon, authenticated;
revoke execute on function public.whoop_refused(uuid, text) from public, anon, authenticated;
revoke execute on function public.whoop_claim_sync(uuid, integer) from public, anon, authenticated;
revoke execute on function public.whoop_user_of(bigint) from public, anon, authenticated;
revoke execute on function public.whoop_put_health(uuid, bigint, date, jsonb) from public, anon, authenticated;
revoke execute on function public.whoop_unlink(uuid) from public, anon, authenticated;
revoke execute on function public.whoop_status() from public, anon;

grant execute on function public.whoop_begin(uuid, text, integer) to service_role;
grant execute on function public.whoop_take(text) to service_role;
grant execute on function public.whoop_park(text, bigint, text, text, text, timestamptz) to service_role;
grant execute on function public.whoop_finish(uuid, text) to service_role;
grant execute on function public.whoop_tokens(uuid) to service_role;
grant execute on function public.whoop_save_tokens(uuid, text, text, timestamptz, text) to service_role;
grant execute on function public.whoop_lock_refresh(uuid, integer, text) to service_role;
grant execute on function public.whoop_unlock_refresh(uuid, text) to service_role;
grant execute on function public.whoop_refused(uuid, text) to service_role;
grant execute on function public.whoop_claim_sync(uuid, integer) to service_role;
grant execute on function public.whoop_user_of(bigint) to service_role;
grant execute on function public.whoop_put_health(uuid, bigint, date, jsonb) to service_role;
grant execute on function public.whoop_unlink(uuid) to service_role;
grant execute on function public.whoop_status() to authenticated;
