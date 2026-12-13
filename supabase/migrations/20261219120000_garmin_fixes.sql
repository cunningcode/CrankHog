-- Garmin Connect, the review's fixes (December 2026). Runs after *_garmin.sql (on hosted already),
-- *_garmin_health.sql and *_garmin_files.sql, and replaces what they need to.
--
-- - Sign-in: a callback no longer links the account itself. It parks the tokens under the sign-in with a
--   one-time claim (only its hash is kept here), handed to the browser that finished on Garmin's page;
--   the app then asks to finish under its own session (garmin_finish), and the account links only when
--   that session is the one that started it. A consent link sent to someone else can't link their Garmin
--   to the sender's CrankHog.
-- - Refreshes take turns: a per-rider lock with an owner (garmin_lock_refresh), so two calls never spend the
--   same rotating refresh token, and one caller never lets go of another's lock.
-- - A deregistration or permission change Garmin couldn't be asked about is marked (check_due_at), and the
--   hourly sweep asks again until it can.
-- - A sign-in dropped (finished from another account, or left unfinished) tells Garmin to stop sending for a
--   Garmin account nobody here linked (garmin_drop_pending, garmin_prune hand the function the token).
-- - One look-up a push for every Garmin user it names (garmin_links_of), with what each allowed and when
--   they connected; nothing from before connecting is kept, activities or health.
-- - Switching to another Garmin account drops the old one's health too, and says so ('switched').
-- - One Garmin workout per thing sent (garmin_workouts): two devices sending the same session never
--   leave two.
-- - Ride files are listed (garmin_files), so an hourly sweep can delete those past their 30 days, and any
--   of a rider no longer connected, wherever a push never came again (pg_cron, through pg_net, calling
--   the function's /sweep with the URL in Vault as 'garmin.sweep_url'; it answers at once and works after).
-- - Garmin's rows sync as their own record kind (db:garminActivities): disconnecting marks those
--   deleted, and takes down the rider's Garmin totals friends see.

-- Sign-ins ---------------------------------------------------------------------------------------

alter table public.garmin_pending
  add column ret_port          integer check (ret_port between 1024 and 65535),
  add column taken_at          timestamptz,
  add column garmin_user_id    text check (char_length(garmin_user_id) between 1 and 100),
  add column permissions       text[],
  add column access_expires_at timestamptz,
  add column refresh_expires_at timestamptz,
  add column claim_hash        text unique check (claim_hash ~ '^[0-9a-f]{64}$'),
  add column parked_at         timestamptz;

-- A sign-in's parked tokens are in Vault as 'garmin/pending/<state>/…' until it's finished or forgotten.
create function public.garmin_pending_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in ('garmin/pending/' || old.state || '/access', 'garmin/pending/' || old.state || '/refresh');
  return old;
end $$;

create trigger garmin_pending_after_delete
  after delete on public.garmin_pending
  for each row execute function public.garmin_pending_after_delete();

-- Whether a Garmin account has a sign-in parked within the hour other than `p_state`: one about to be finished, whose
-- tokens a DELETE of CrankHog's registration would take too.
create function public.garmin_signing_in(p_garmin_user text, p_state text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.garmin_pending p
     where p.garmin_user_id = p_garmin_user and p.state <> p_state and p.parked_at > now() - interval '1 hour'
  );
$$;

-- Sign-ins over an hour old (the sweep calls this hourly). Those that never reached Garmin, and those whose Garmin account
-- someone here linked, go now. The rest are handed back with their token, still good at an hour or two old, for the
-- function to tell Garmin to stop sending for them first; garmin_drop_states then lets them go. One whose Garmin account
-- has a newer sign-in under way waits for a later sweep.
create function public.garmin_prune()
returns table (state text, access text)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_pending p
   where p.created_at < now() - interval '1 hour'
     and (p.parked_at is null or exists (select 1 from public.garmin_links l where l.garmin_user_id = p.garmin_user_id));
  return query
    select p.state, (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'garmin/pending/' || p.state || '/access')
      from public.garmin_pending p
     where p.created_at < now() - interval '1 hour' and p.parked_at is not null
       and not public.garmin_signing_in(p.garmin_user_id, p.state);
end $$;

-- Sign-ins whose registration the function tried to delete: they go now, parked tokens and all.
create function public.garmin_drop_states(p_states text[])
returns void
language sql security definer set search_path = '' as $$
  delete from public.garmin_pending where state = any (p_states);
$$;

-- A sign-in finished from another CrankHog account ('mismatch'): it goes, with its parked token, whether a CrankHog
-- account here has that Garmin account, and whether another sign-in of it is under way (either way, the function leaves
-- CrankHog's registration at Garmin alone).
create function public.garmin_drop_pending(p_claim_hash text)
returns table (access text, linked boolean, busy boolean)
language plpgsql security definer set search_path = '' as $$
declare
  p public.garmin_pending%rowtype;
begin
  select * into p from public.garmin_pending where claim_hash = p_claim_hash for update;
  if not found then
    return;
  end if;
  access := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'garmin/pending/' || p.state || '/access');
  linked := exists (select 1 from public.garmin_links l where l.garmin_user_id = p.garmin_user_id);
  busy := public.garmin_signing_in(p.garmin_user_id, p.state);
  delete from public.garmin_pending where state = p.state;
  return next;
end $$;

drop function public.garmin_begin(uuid, text, text);

-- A sign-in starting. `p_port`: the Mac app's loopback port, for the landing page to hand the claim to.
-- 'too-many': ten in the last hour is plenty.
create function public.garmin_begin(p_user uuid, p_state text, p_verifier text, p_port integer default null)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  -- old unfinished ones that never reached Garmin go here; parked ones wait for the sweep, which tells Garmin
  delete from public.garmin_pending where created_at < now() - interval '1 hour' and parked_at is null;
  -- ten in the last hour, not ten waiting: abandoned ones the sweep hasn't got to never lock a rider out
  if (select count(*) from public.garmin_pending where user_id = p_user and created_at > now() - interval '1 hour') >= 10 then
    return 'too-many';
  end if;
  insert into public.garmin_pending (state, user_id, verifier, ret_port) values (p_state, p_user, p_verifier, p_port);
  return 'ok';
end $$;

drop function public.garmin_take(text);

-- The sign-in a callback finishes, used up (once): nothing for one older than 30 minutes or taken already.
create function public.garmin_take(p_state text)
returns table (user_id uuid, verifier text, ret_port integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    update public.garmin_pending p
       set taken_at = now()
     where p.state = p_state and p.taken_at is null and p.created_at > now() - interval '30 minutes'
    returning p.user_id, p.verifier, p.ret_port;
end $$;

-- The tokens a callback got, parked under its sign-in with the claim's hash, for garmin_finish.
create function public.garmin_park(
  p_state text, p_garmin_user text, p_permissions text[], p_claim_hash text,
  p_access text, p_refresh text, p_access_expires timestamptz, p_refresh_expires timestamptz
)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.garmin_pending
     set garmin_user_id = p_garmin_user, permissions = coalesce(p_permissions, '{}'), claim_hash = p_claim_hash,
         access_expires_at = p_access_expires, refresh_expires_at = p_refresh_expires, parked_at = now()
   where state = p_state and taken_at is not null and parked_at is null;
  if not found then
    raise exception 'garmin: no sign-in to park';
  end if;
  perform public.garmin_put_secret('garmin/pending/' || p_state || '/access', p_access);
  perform public.garmin_put_secret('garmin/pending/' || p_state || '/refresh', p_refresh);
end $$;

-- The rider's app finishing a sign-in with the claim its browser was given. 'ok' or 'switched' (another
-- Garmin account in place of the one before: its activities and health went), 'taken' (that Garmin account
-- is another CrankHog account's), 'mismatch' (started by another CrankHog account: the sign-in is dropped),
-- or 'expired'.
create function public.garmin_finish(p_user uuid, p_claim_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.garmin_pending%rowtype;
  was text;
  access text;
  refresh text;
begin
  select * into p from public.garmin_pending
   where claim_hash = p_claim_hash and parked_at > now() - interval '30 minutes'
   for update;
  if not found then
    return 'expired';
  end if;
  if p.user_id <> p_user then
    -- left for garmin_drop_pending, which hands the function its token to tell Garmin
    return 'mismatch';
  end if;
  if exists (select 1 from public.garmin_links where garmin_user_id = p.garmin_user_id and user_id <> p_user) then
    delete from public.garmin_pending where state = p.state;
    return 'taken';
  end if;
  select s.decrypted_secret into access from vault.decrypted_secrets s where s.name = 'garmin/pending/' || p.state || '/access';
  select s.decrypted_secret into refresh from vault.decrypted_secrets s where s.name = 'garmin/pending/' || p.state || '/refresh';
  if access is null or refresh is null then
    delete from public.garmin_pending where state = p.state;
    return 'expired';
  end if;
  select garmin_user_id into was from public.garmin_links where user_id = p_user;
  if was is not null and was <> p.garmin_user_id then
    perform public.garmin_drop_activities(p_user);
    perform public.garmin_drop_health(p_user);
    delete from public.garmin_workouts where user_id = p_user;
  end if;
  perform public.garmin_put_secret('garmin/' || p_user::text || '/access', access);
  perform public.garmin_put_secret('garmin/' || p_user::text || '/refresh', refresh);
  insert into public.garmin_links (user_id, garmin_user_id, permissions, access_expires_at, refresh_expires_at)
  values (p_user, p.garmin_user_id, coalesce(p.permissions, '{}'), p.access_expires_at, p.refresh_expires_at)
  on conflict (user_id) do update
    set garmin_user_id = excluded.garmin_user_id,
        permissions = excluded.permissions,
        access_expires_at = excluded.access_expires_at,
        refresh_expires_at = excluded.refresh_expires_at,
        connected_at = case when public.garmin_links.garmin_user_id = excluded.garmin_user_id then public.garmin_links.connected_at else now() end,
        refresh_lock_until = null,
        updated_at = now();
  delete from public.garmin_pending where state = p.state;
  return case when was is not null and was <> p.garmin_user_id then 'switched' else 'ok' end;
end $$;

-- The callback no longer links on its own.
drop function public.garmin_link(uuid, text, text[], text, text, timestamptz, timestamptz);

-- Refreshes take turns ---------------------------------------------------------------------------

alter table public.garmin_links
  add column refresh_lock_until timestamptz,
  add column refresh_lock_owner text,
  -- Garmin couldn't be asked about a deregistration or permission change: the hourly sweep asks again
  add column check_due_at timestamptz;

-- The rider's refresh to do, for up to `p_seconds`, as `p_owner`: false while another call holds it.
create function public.garmin_lock_refresh(p_user uuid, p_seconds integer, p_owner text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.garmin_links
     set refresh_lock_until = now() + make_interval(secs => least(greatest(p_seconds, 1), 120)), refresh_lock_owner = p_owner
   where user_id = p_user and (refresh_lock_until is null or refresh_lock_until < now());
  return found;
end $$;

-- Lets the lock go, only if it's still this owner's (one that ran out may be another caller's now).
create function public.garmin_unlock_refresh(p_user uuid, p_owner text)
returns void
language sql security definer set search_path = '' as $$
  update public.garmin_links set refresh_lock_until = null, refresh_lock_owner = null where user_id = p_user and refresh_lock_owner = p_owner;
$$;

create function public.garmin_mark_check(p_garmin_user text)
returns void
language sql security definer set search_path = '' as $$
  update public.garmin_links set check_due_at = coalesce(check_due_at, now()) where garmin_user_id = p_garmin_user;
$$;

-- Riders to ask Garmin about again, oldest first.
create function public.garmin_checks_due(p_limit integer)
returns table (garmin_user_id text, user_id uuid, permissions text[])
language sql stable security definer set search_path = '' as $$
  select l.garmin_user_id, l.user_id, l.permissions
    from public.garmin_links l
   where l.check_due_at is not null
   order by l.check_due_at
   limit least(greatest(p_limit, 1), 200);
$$;

-- A permission change as before (*_garmin_health.sql), and Garmin's answer clears a check the sweep was due to make.
create or replace function public.garmin_set_permissions(p_garmin_user text, p_permissions text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[] := coalesce(p_permissions, '{}');
begin
  update public.garmin_links
     set permissions = perms, check_due_at = null, updated_at = now()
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

-- Pushes -------------------------------------------------------------------------------------------

-- Every Garmin user a push names that is connected here: whose they are, what they allowed, since when.
create function public.garmin_links_of(p_garmin_users text[])
returns table (garmin_user_id text, user_id uuid, permissions text[], connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.garmin_user_id, l.user_id, l.permissions, l.connected_at
    from public.garmin_links l
   where l.garmin_user_id = any (p_garmin_users[1:1000]);
$$;

-- Activities as before (*_garmin.sql), but nothing that started before the rider connected: Garmin only sends
-- what's recorded after, except an old activity edited by hand, which stays out.
create or replace function public.garmin_put_activities(p_garmin_user text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[];
  since timestamptz;
  n integer;
begin
  select user_id, permissions, connected_at into uid, perms, since from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is null or not ('ACTIVITY_EXPORT' = any (perms)) or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  insert into public.garmin_activities as a (user_id, activity_id, started_at, data)
  select uid, r ->> 'activityId', to_timestamp((r ->> 'start')::double precision), r
    from jsonb_array_elements(p_rows) as r
   where jsonb_typeof(r) = 'object'
     and (r ->> 'activityId') ~ '^[0-9A-Za-z_-]{1,40}$'
     and jsonb_typeof(r -> 'start') = 'number'
     and to_timestamp((r ->> 'start')::double precision) >= since
  on conflict (user_id, activity_id) do update
    set data = a.data || excluded.data,
        started_at = excluded.started_at,
        seq = nextval('public.garmin_activity_seq'),
        received_at = now()
    where a.data is distinct from a.data || excluded.data;
  get diagnostics n = row_count;
  return n;
end $$;

-- Health as before (*_garmin_health.sql), from the day the rider connected on.
create or replace function public.garmin_put_health(p_garmin_user text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[];
  since timestamptz;
  r jsonb;
  k integer;
  n integer := 0;
begin
  select user_id, permissions, connected_at into uid, perms, since from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is null or not ('HEALTH_EXPORT' = any (perms)) or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    continue when jsonb_typeof(r) <> 'object' or coalesce(r ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$';
    continue when (r ->> 'day')::date < since::date;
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

-- Garmin's rows sync as db:garminActivities now (renderer cloud/data-sync.ts PARTITIONS); a copy any build
-- put up as db:activities goes too.
create or replace function public.garmin_drop_activities(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_activities where user_id = p_user;
  update public.records
     set deleted = true, data = null, hash = null, blob_path = null,
         changed_at = greatest(now(), changed_at + interval '1 millisecond'), device_id = 'garmin-connect'
   where user_id = p_user and not deleted
     and (kind = 'db:garminActivities' or (kind = 'db:activities' and key like 'garmin-%'));
  -- the totals friends saw, found by their ride id (core/community/activity.ts GARMIN_RIDE_PREFIX), never their name
  delete from public.activities where user_id = p_user and kind = 'synced' and ride_id like 'garmin-%';
end $$;

-- Workouts sent ------------------------------------------------------------------------------------

-- The Garmin workout each thing the rider sent is there as (`key`: a calendar entry's id, or a multisport
-- day's ids), so sending it again replaces it, whichever device sends.
create table public.garmin_workouts (
  user_id       uuid    not null references auth.users (id) on delete cascade,
  key           text    not null check (char_length(key) between 1 and 400),
  -- null while a first send of the key is under way
  workout_id    bigint,
  sent_at       timestamptz not null default now(),
  -- one send of a key at a time (garmin_claim_workout): who, and until when at most
  sender        text,
  sending_until timestamptz,
  primary key (user_id, key)
);

alter table public.garmin_workouts enable row level security;
revoke all on public.garmin_workouts from public, anon, authenticated;

create function public.garmin_workout_of(p_user uuid, p_key text)
returns bigint
language sql stable security definer set search_path = '' as $$
  select workout_id from public.garmin_workouts where user_id = p_user and key = p_key;
$$;

-- `p_workout` null: nothing there for it any more.
create function public.garmin_set_workout(p_user uuid, p_key text, p_workout bigint)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workout is null then
    delete from public.garmin_workouts where user_id = p_user and key = p_key and sender is null;
    update public.garmin_workouts set workout_id = null where user_id = p_user and key = p_key;
  else
    insert into public.garmin_workouts (user_id, key, workout_id) values (p_user, p_key, p_workout)
    on conflict (user_id, key) do update set workout_id = excluded.workout_id, sent_at = now();
  end if;
end $$;

-- This send of the key, for up to `p_seconds`: false while another send of it is under way (two devices in one second).
create function public.garmin_claim_workout(p_user uuid, p_key text, p_sender text, p_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  until timestamptz := now() + make_interval(secs => least(greatest(p_seconds, 1), 120));
begin
  insert into public.garmin_workouts as w (user_id, key, workout_id, sender, sending_until)
  values (p_user, p_key, null, p_sender, until)
  on conflict (user_id, key) do update set sender = excluded.sender, sending_until = excluded.sending_until
    where w.sending_until is null or w.sending_until < now();
  return found;
end $$;

-- The send is over: the key is free again (and forgotten if nothing came of it).
create function public.garmin_release_workout(p_user uuid, p_key text, p_sender text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_workouts where user_id = p_user and key = p_key and sender = p_sender and workout_id is null;
  update public.garmin_workouts set sender = null, sending_until = null where user_id = p_user and key = p_key and sender = p_sender;
end $$;

-- Ride files ---------------------------------------------------------------------------------------

-- Every ride file the function kept, so the sweep finds those due whether or not a push comes again.
create table public.garmin_files (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  path        text        primary key check (path ~ '^[0-9a-f-]{36}/garmin/[0-9A-Za-z_-]{1,40}\.fit$'),
  stored_at   timestamptz not null default now()
);

create index garmin_files_by_user on public.garmin_files (user_id);

alter table public.garmin_files enable row level security;
revoke all on public.garmin_files from public, anon, authenticated;

create function public.garmin_file_kept(p_user uuid, p_path text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.garmin_files (user_id, path) values (p_user, p_path)
  on conflict (path) do update set stored_at = now(), user_id = excluded.user_id;
$$;

create function public.garmin_files_gone(p_paths text[])
returns void
language sql security definer set search_path = '' as $$
  delete from public.garmin_files where path = any (p_paths);
$$;

-- Files to delete: past their 30 days, or a rider's who isn't connected or took back activities.
create function public.garmin_files_due(p_limit integer)
returns table (path text)
language sql stable security definer set search_path = '' as $$
  select f.path
    from public.garmin_files f
    left join public.garmin_links l on l.user_id = f.user_id
   where f.stored_at < now() - interval '30 days'
      or l.user_id is null
      or not ('ACTIVITY_EXPORT' = any (l.permissions))
   order by f.stored_at
   limit least(greatest(p_limit, 1), 1000);
$$;

-- Forgetting ---------------------------------------------------------------------------------------

-- The connection, its tokens, activities, health, sign-ins and workouts sent go (replacing
-- *_garmin_health.sql's). The ride files go through Storage's API (the function, or the sweep: their
-- rows stay listed until the files are gone).
create or replace function public.garmin_forget(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.garmin_drop_activities(p_user);
  perform public.garmin_drop_health(p_user);
  delete from public.garmin_workouts where user_id = p_user;
  delete from public.garmin_pending where user_id = p_user;
  delete from public.garmin_links where user_id = p_user;
end $$;

-- The hourly sweep ------------------------------------------------------------------------------------

-- Calls the function's sweep: `garmin.sweep_url` in Vault is its URL with the webhook secret
-- (<project>/functions/v1/garmin-oauth/sweep/<GARMIN_WEBHOOK_SECRET>). Nothing until that's set.
create function public.garmin_sweep_call()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  select decrypted_secret into target from vault.decrypted_secrets where name = 'garmin.sweep_url';
  if target is null or target !~ '^https://' then
    return;
  end if;
  perform net.http_post(url := target, body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json'));
exception when others then
  raise warning 'crankhog: garmin sweep not called: %', sqlerrm;
end $$;

create extension if not exists pg_cron;

-- hourly: abandoned sign-ins' tokens are still good when their registration is deleted, and checks come round soon
select cron.schedule('garmin-sweep', '17 * * * *', $$select public.garmin_sweep_call()$$);

-- Grants ---------------------------------------------------------------------------------------------

revoke execute on function public.garmin_pending_after_delete() from public, anon, authenticated;
revoke execute on function public.garmin_prune() from public, anon, authenticated;
revoke execute on function public.garmin_begin(uuid, text, text, integer) from public, anon, authenticated;
revoke execute on function public.garmin_take(text) from public, anon, authenticated;
revoke execute on function public.garmin_park(text, text, text[], text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.garmin_finish(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_drop_pending(text) from public, anon, authenticated;
revoke execute on function public.garmin_signing_in(text, text) from public, anon, authenticated;
revoke execute on function public.garmin_drop_states(text[]) from public, anon, authenticated;
revoke execute on function public.garmin_lock_refresh(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.garmin_unlock_refresh(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_mark_check(text) from public, anon, authenticated;
revoke execute on function public.garmin_checks_due(integer) from public, anon, authenticated;
revoke execute on function public.garmin_set_permissions(text, text[]) from public, anon, authenticated;
revoke execute on function public.garmin_claim_workout(uuid, text, text, integer) from public, anon, authenticated;
revoke execute on function public.garmin_release_workout(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.garmin_links_of(text[]) from public, anon, authenticated;
revoke execute on function public.garmin_put_activities(text, jsonb) from public, anon, authenticated;
revoke execute on function public.garmin_put_health(text, jsonb) from public, anon, authenticated;
revoke execute on function public.garmin_drop_activities(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_workout_of(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_set_workout(uuid, text, bigint) from public, anon, authenticated;
revoke execute on function public.garmin_file_kept(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_files_gone(text[]) from public, anon, authenticated;
revoke execute on function public.garmin_files_due(integer) from public, anon, authenticated;
revoke execute on function public.garmin_forget(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_sweep_call() from public, anon, authenticated;

grant execute on function public.garmin_prune() to service_role;
grant execute on function public.garmin_begin(uuid, text, text, integer) to service_role;
grant execute on function public.garmin_take(text) to service_role;
grant execute on function public.garmin_park(text, text, text[], text, text, text, timestamptz, timestamptz) to service_role;
grant execute on function public.garmin_finish(uuid, text) to service_role;
grant execute on function public.garmin_drop_pending(text) to service_role;
grant execute on function public.garmin_drop_states(text[]) to service_role;
grant execute on function public.garmin_lock_refresh(uuid, integer, text) to service_role;
grant execute on function public.garmin_unlock_refresh(uuid, text) to service_role;
grant execute on function public.garmin_mark_check(text) to service_role;
grant execute on function public.garmin_checks_due(integer) to service_role;
grant execute on function public.garmin_set_permissions(text, text[]) to service_role;
grant execute on function public.garmin_claim_workout(uuid, text, text, integer) to service_role;
grant execute on function public.garmin_release_workout(uuid, text, text) to service_role;
grant execute on function public.garmin_links_of(text[]) to service_role;
grant execute on function public.garmin_put_activities(text, jsonb) to service_role;
grant execute on function public.garmin_put_health(text, jsonb) to service_role;
grant execute on function public.garmin_workout_of(uuid, text) to service_role;
grant execute on function public.garmin_set_workout(uuid, text, bigint) to service_role;
grant execute on function public.garmin_file_kept(uuid, text) to service_role;
grant execute on function public.garmin_files_gone(text[]) to service_role;
grant execute on function public.garmin_files_due(integer) to service_role;
