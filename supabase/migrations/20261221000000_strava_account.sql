-- Strava through the rider's CrankHog account (December 2026). The Mac app keeps its Strava tokens itself
-- (src/main/integrations/strava.ts); the web and iPhone apps have no main process to keep a token safe in,
-- so a rider signed in to CrankHog there connects through the strava-oauth Edge Function
-- (supabase/functions/strava-oauth), which keeps the tokens here and uploads their rides for them.
--
-- Only the Edge Function reads and writes (as service_role, through the functions below). A rider reads
-- whether they're connected and the name Strava gave; never the tokens. Those are in Vault as
-- 'strava/<user_id>/access' and '.../refresh', which get_my_secrets can't reach (it only reads names
-- starting '<user_id>/'), so no app ever holds them.
--
-- A sign-in works as Garmin Connect's does (*_garmin_fixes.sql): the callback parks the tokens under the
-- sign-in with a one-time claim (only its hash is kept), handed to the browser that finished on Strava's
-- page, and the app finishes under its own session (strava_finish): the account links only when that
-- session is the one that started it, so a consent link sent to someone else can't connect their Strava
-- to the sender's CrankHog.
--
-- Disconnecting tells Strava (the function revokes first) and deletes the tokens. Deleting the account
-- deletes them too (the row goes with auth.users; a trigger takes the tokens out of Vault).

-- The connection ----------------------------------------------------------------------------

create table public.strava_links (
  user_id            uuid        primary key references auth.users (id) on delete cascade,
  -- Strava's id for the athlete and the name it gave, shown back to the rider ("Connected as …").
  athlete_id         bigint      check (athlete_id > 0),
  athlete_name       text        check (char_length(athlete_name) <= 200),
  access_expires_at  timestamptz,
  -- Strava may hand a new refresh token on a refresh, so refreshes take turns (strava_lock_refresh), each call with
  -- an owner of its own, so one call never lets go of another's turn.
  refresh_lock_until timestamptz,
  refresh_lock_owner text        check (char_length(refresh_lock_owner) <= 64),
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.strava_links enable row level security;
revoke all on public.strava_links from public, anon, authenticated;

-- A sign-in under way. Gone once finished, and after an hour either way.
create table public.strava_pending (
  state             text        primary key check (char_length(state) between 20 and 200),
  user_id           uuid        not null references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  -- Which app started it, for the landing page: the web app gets the claim back in its address, the
  -- iPhone app's rider types it.
  client            text        check (client in ('web', 'ios')),
  taken_at          timestamptz,
  athlete_id        bigint      check (athlete_id > 0),
  athlete_name      text        check (char_length(athlete_name) <= 200),
  access_expires_at timestamptz,
  claim_hash        text        unique check (claim_hash ~ '^[0-9a-f]{64}$'),
  parked_at         timestamptz
);

alter table public.strava_pending enable row level security;
revoke all on public.strava_pending from public, anon, authenticated;

-- How much each rider asked of Strava today. CrankHog's Strava app shares one set of limits among all its
-- riders (Strava's 15-minute and daily caps), so one rider's app can't use them all up.
create table public.strava_usage (
  user_id  uuid    not null references auth.users (id) on delete cascade,
  day      date    not null,
  kind     text    not null check (kind in ('upload', 'status')),
  n        integer not null default 0,
  primary key (user_id, day, kind)
);

alter table public.strava_usage enable row level security;
revoke all on public.strava_usage from public, anon, authenticated;

-- And how much of them the web and iPhone apps' riders asked for all together, by 15 minutes and by day (Strava's own
-- windows): the account path keeps to a share of the app's limits, leaving the rest for the Mac apps' own uploads.
create table public.strava_app_usage (
  bucket text        primary key check (char_length(bucket) <= 80),
  n      integer     not null default 0,
  at     timestamptz not null default now()
);

alter table public.strava_app_usage enable row level security;
revoke all on public.strava_app_usage from public, anon, authenticated;

-- Helpers -----------------------------------------------------------------------------------

create function public.strava_put_secret(p_name text, p_value text)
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

create function public.strava_links_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('strava/' || old.user_id::text || '/access', 'strava/' || old.user_id::text || '/refresh');
  return old;
end $$;

create trigger strava_links_after_delete
  after delete on public.strava_links
  for each row execute function public.strava_links_after_delete();

-- A sign-in's parked tokens are in Vault as 'strava/pending/<state>/…' until it's finished or forgotten.
create function public.strava_pending_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('strava/pending/' || old.state || '/access', 'strava/pending/' || old.state || '/refresh');
  return old;
end $$;

create trigger strava_pending_after_delete
  after delete on public.strava_pending
  for each row execute function public.strava_pending_after_delete();

-- Sign-ins over an hour old go, finished or not, with any tokens parked under them, and counts from before
-- yesterday. A parked sign-in nobody finished is never revoked at Strava: Strava keeps one connection per athlete per
-- app, so revoking it could end a connection the athlete already has (their Mac's, or this account's); it holds one of
-- the app's places until the athlete connects again or removes CrankHog on Strava.
create function public.strava_prune()
returns void
language sql security definer set search_path = '' as $$
  delete from public.strava_pending where created_at < now() - interval '1 hour';
  delete from public.strava_usage where day < (now() at time zone 'utc')::date - 1;
  delete from public.strava_app_usage where at < now() - interval '2 days';
$$;

-- For the Edge Function (service_role) --------------------------------------------------------

-- One more of `p_kind` for the rider today (UTC), if they're under `p_max`: false once they've had that many.
create function public.strava_count(p_user uuid, p_kind text, p_max integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  had integer;
begin
  insert into public.strava_usage as u (user_id, day, kind, n) values (p_user, today, p_kind, 1)
  on conflict (user_id, day, kind) do update set n = u.n + 1 where u.n < p_max
  returning n into had;
  return had is not null;
end $$;

-- One more of `p_kind` for all of the account path's riders together, if that stays under `p_per_15m` in Strava's
-- current 15 minutes and `p_per_day` today (UTC): false once either is reached.
create function public.strava_count_app(p_kind text, p_per_15m integer, p_per_day integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  q text := p_kind || ':15m:' || floor(extract(epoch from now()) / 900)::bigint::text;
  d text := p_kind || ':day:' || ((now() at time zone 'utc')::date)::text;
  nq integer;
  nd integer;
begin
  insert into public.strava_app_usage (bucket) values (q), (d) on conflict (bucket) do nothing;
  select n into nq from public.strava_app_usage where bucket = q for update;
  select n into nd from public.strava_app_usage where bucket = d for update;
  if nq >= p_per_15m or nd >= p_per_day then
    return false;
  end if;
  update public.strava_app_usage set n = n + 1 where bucket in (q, d);
  return true;
end $$;

-- A sign-in starting. 'too-many': ten in the last hour is plenty.
create function public.strava_begin(p_user uuid, p_state text, p_client text default null)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.strava_prune();
  if (select count(*) from public.strava_pending where user_id = p_user) >= 10 then
    return 'too-many';
  end if;
  insert into public.strava_pending (state, user_id, client) values (p_state, p_user, p_client);
  return 'ok';
end $$;

-- The sign-in a callback finishes, used up (once): nothing for one older than 30 minutes or taken already.
create function public.strava_take(p_state text)
returns table (user_id uuid, client text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    update public.strava_pending p
       set taken_at = now()
     where p.state = p_state and p.taken_at is null and p.created_at > now() - interval '30 minutes'
    returning p.user_id, p.client;
end $$;

-- The tokens a callback got, parked under its sign-in with the claim's hash, for strava_finish.
create function public.strava_park(
  p_state text, p_athlete_id bigint, p_athlete_name text, p_claim_hash text,
  p_access text, p_refresh text, p_access_expires timestamptz
)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.strava_pending
     set athlete_id = p_athlete_id, athlete_name = left(p_athlete_name, 200), claim_hash = p_claim_hash,
         access_expires_at = p_access_expires, parked_at = now()
   where state = p_state and taken_at is not null and parked_at is null;
  if not found then
    raise exception 'strava: no sign-in to park';
  end if;
  perform public.strava_put_secret('strava/pending/' || p_state || '/access', p_access);
  perform public.strava_put_secret('strava/pending/' || p_state || '/refresh', p_refresh);
end $$;

-- The rider's app finishing a sign-in with the claim its browser was given: 'ok', 'mismatch' (started by
-- another CrankHog account: the sign-in is dropped, its tokens forgotten, never revoked) or 'expired'.
create function public.strava_finish(p_user uuid, p_claim_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.strava_pending%rowtype;
  access text;
  refresh text;
begin
  perform public.strava_prune();
  select * into p from public.strava_pending
   where claim_hash = p_claim_hash and parked_at > now() - interval '30 minutes'
   for update;
  if not found then
    return 'expired';
  end if;
  if p.user_id <> p_user then
    delete from public.strava_pending where state = p.state;
    return 'mismatch';
  end if;
  select s.decrypted_secret into access from vault.decrypted_secrets s where s.name = 'strava/pending/' || p.state || '/access';
  select s.decrypted_secret into refresh from vault.decrypted_secrets s where s.name = 'strava/pending/' || p.state || '/refresh';
  if access is null or refresh is null then
    delete from public.strava_pending where state = p.state;
    return 'expired';
  end if;
  perform public.strava_put_secret('strava/' || p_user::text || '/access', access);
  perform public.strava_put_secret('strava/' || p_user::text || '/refresh', refresh);
  insert into public.strava_links (user_id, athlete_id, athlete_name, access_expires_at)
  values (p_user, p.athlete_id, p.athlete_name, p.access_expires_at)
  on conflict (user_id) do update
    set athlete_id = excluded.athlete_id,
        athlete_name = excluded.athlete_name,
        access_expires_at = excluded.access_expires_at,
        connected_at = case when public.strava_links.athlete_id = excluded.athlete_id then public.strava_links.connected_at else now() end,
        refresh_lock_until = null,
        refresh_lock_owner = null,
        updated_at = now();
  delete from public.strava_pending where state = p.state;
  return 'ok';
end $$;

create function public.strava_tokens(p_user uuid)
returns table (athlete_id bigint, athlete_name text, access text, refresh text, access_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.athlete_id, l.athlete_name,
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'strava/' || l.user_id::text || '/access'),
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'strava/' || l.user_id::text || '/refresh'),
         l.access_expires_at
    from public.strava_links l
   where l.user_id = p_user;
$$;

-- Tokens Strava gave on a refresh made with `p_previous`, kept only if that's still the refresh token on file: the
-- newest pair Strava handed out is never written over by an older one. False when it wasn't kept (or the rider
-- isn't connected any more).
create function public.strava_save_tokens(p_user uuid, p_access text, p_refresh text, p_access_expires timestamptz, p_previous text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  current text;
begin
  perform 1 from public.strava_links where user_id = p_user for update;
  if not found then
    return false;
  end if;
  select s.decrypted_secret into current from vault.decrypted_secrets s where s.name = 'strava/' || p_user::text || '/refresh';
  if current is distinct from p_previous then
    return false;
  end if;
  perform public.strava_put_secret('strava/' || p_user::text || '/access', p_access);
  perform public.strava_put_secret('strava/' || p_user::text || '/refresh', p_refresh);
  update public.strava_links set access_expires_at = p_access_expires, updated_at = now() where user_id = p_user;
  return true;
end $$;

-- The rider's refresh to do, for up to `p_seconds`, as `p_owner`: false while another call holds it.
create function public.strava_lock_refresh(p_user uuid, p_seconds integer, p_owner text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.strava_links
     set refresh_lock_until = now() + make_interval(secs => least(greatest(p_seconds, 1), 120)), refresh_lock_owner = p_owner
   where user_id = p_user and (refresh_lock_until is null or refresh_lock_until < now());
  return found;
end $$;

-- Lets the lock go, only if it's still this owner's (one that ran out may be another call's now).
create function public.strava_unlock_refresh(p_user uuid, p_owner text)
returns void
language sql security definer set search_path = '' as $$
  update public.strava_links set refresh_lock_until = null, refresh_lock_owner = null where user_id = p_user and refresh_lock_owner = p_owner;
$$;

-- The rider disconnected (after Strava was told), or Strava refused their tokens for good. The trigger empties Vault.
create function public.strava_unlink(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.strava_pending where user_id = p_user;
  delete from public.strava_links where user_id = p_user;
end $$;

-- For the rider's apps --------------------------------------------------------------------------

-- Whether this rider is connected through their account, and as whom; no row when they aren't.
create function public.strava_status()
returns table (connected boolean, athlete_name text, connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select true, l.athlete_name, l.connected_at
    from public.strava_links l
   where l.user_id = (select auth.uid());
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke execute on function public.strava_put_secret(text, text) from public, anon, authenticated;
revoke execute on function public.strava_links_after_delete() from public, anon, authenticated;
revoke execute on function public.strava_pending_after_delete() from public, anon, authenticated;
revoke execute on function public.strava_prune() from public, anon, authenticated;
revoke execute on function public.strava_count(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.strava_count_app(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.strava_begin(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.strava_take(text) from public, anon, authenticated;
revoke execute on function public.strava_park(text, bigint, text, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.strava_finish(uuid, text) from public, anon, authenticated;
revoke execute on function public.strava_tokens(uuid) from public, anon, authenticated;
revoke execute on function public.strava_save_tokens(uuid, text, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.strava_lock_refresh(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.strava_unlock_refresh(uuid, text) from public, anon, authenticated;
revoke execute on function public.strava_unlink(uuid) from public, anon, authenticated;
revoke execute on function public.strava_status() from public, anon;

grant execute on function public.strava_count(uuid, text, integer) to service_role;
grant execute on function public.strava_count_app(text, integer, integer) to service_role;
grant execute on function public.strava_begin(uuid, text, text) to service_role;
grant execute on function public.strava_take(text) to service_role;
grant execute on function public.strava_park(text, bigint, text, text, text, text, timestamptz) to service_role;
grant execute on function public.strava_finish(uuid, text) to service_role;
grant execute on function public.strava_tokens(uuid) to service_role;
grant execute on function public.strava_save_tokens(uuid, text, text, timestamptz, text) to service_role;
grant execute on function public.strava_lock_refresh(uuid, integer, text) to service_role;
grant execute on function public.strava_unlock_refresh(uuid, text) to service_role;
grant execute on function public.strava_unlink(uuid) to service_role;
grant execute on function public.strava_status() to authenticated;
