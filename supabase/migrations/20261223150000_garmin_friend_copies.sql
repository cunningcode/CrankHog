-- Friends see a rider's Garmin activities in full (December 2026, Ray: "it should be showing all data to friends
-- (visibility can be edited in settings)"). Before, friends got a Garmin ride as its totals only (kind 'synced').
--
-- The rider's own device builds a friend copy of each Garmin activity (core/community/garmin-share.ts) from the
-- server's private detail files, applying Settings → Community (Share my rides, the share options, Rides from Garmin,
-- Show my routes to friends, Hide where I start and finish: the first and last 500 m of the track cut off on the
-- device before it goes up), and puts it in its own folder as '<user_id>/community/garmin-<start ms>.json.gz'. Friends
-- read exactly the copies named by rows they can see, never the private 'garmin/detail/' files:
-- - a Garmin ride is a row of public.activities of its own kind, 'garmin' (a feed card with kudos and comments), its
--   copy in streams_path, read through the community rides policy (*_community_rides.sql) as a CrankHog ride's charts;
-- - a run, a swim or anything else goes in public.sport_shares, below, with a policy of its own: never in activities,
--   whose every row counts as a ride in the boards, challenges, duels and crew hours (ride_total, and older builds sum
--   them on the device too).
-- Crew-mates who aren't friends, watchers, the coach and Claude never get them.
--
-- The copies come down when Rides from Garmin is turned off or the route switch is (the device), and when the rider
-- disconnects, deregisters, loses the activities permission (garmin_drop_activities, and garmin-oauth deletes the
-- files) or deletes their account (the app deletes the whole folder). The hourly sweep deletes any copy left with no
-- row or whose rider isn't connected (garmin_friend_copies_due).
--
-- And every Garmin file is now kept as long as the rider is connected (Ray: "shouldnt everything be kept as long as we
-- are connected? we dont just want things dissapearing?"): an activity's FIT file too, every sport, rides included,
-- which went after 30 days before. Disconnecting, deregistering, losing the activities permission and deleting the
-- account still delete everything.
--
-- Run once over the schema; it can run again safely.

-- Rides ----------------------------------------------------------------------------------------------------------------

-- a Garmin ride's row goes up under the id its totals had (core/community/activity.ts syncedRideId), so it takes their
-- place, and the database and app find it to take down by that id, never by its name
alter table public.activities drop constraint if exists activities_garmin_id;
alter table public.activities add constraint activities_garmin_id
  check (kind <> 'garmin' or ride_id ~ '^garmin-[0-9]{1,16}$');

-- What a Garmin ride's copy and card were made under (core/community/garmin-share.ts garminShapeOf: a bit for each
-- thing it shows, the copy's layout over them), so a switch turned off finds every one showing more than the rider
-- allows now, whichever device made it and whenever. Null on anything else (the guard below sees to it).
alter table public.activities add column if not exists garmin_shape smallint;
alter table public.activities drop constraint if exists activities_garmin_shape;
alter table public.activities add constraint activities_garmin_shape check (garmin_shape is null or garmin_shape >= 0);

-- An older build still puts a Garmin ride up as its totals ('synced'): that never takes the place of the full row, so
-- the page and the copy stay. And a Garmin row, full or totals, goes up only for an activity the server holds
-- (garmin_share_ok, below): while the rider is connected with the activities permission, so a device that hasn't heard of
-- a disconnect or a lost permission yet can't put one back, and only one Garmin really sent, so nobody makes one up and
-- has it credited to Garmin. (CrankHog's own ride ids start 'r' or 'fit-', never 'garmin-'.) A row it won't take is
-- skipped, never an error, so the rest of a batch goes up.
create or replace function public.activities_garmin_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'garmin' then
    new.garmin_shape := null;
  end if;
  if tg_op = 'UPDATE' and old.kind = 'garmin' and new.kind = 'synced' then
    return null;
  end if;
  if (new.kind = 'garmin' or new.ride_id like 'garmin-%') and not public.garmin_share_ok(new.user_id, new.ride_id) then
    return null;
  end if;
  -- never beside one of the rider's other sports under the same id (a run edited into a ride leaves that table first)
  if new.kind = 'garmin' and exists (select 1 from public.sport_shares s where s.user_id = new.user_id and s.share_id = new.ride_id) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists activities_garmin_guard on public.activities;
create trigger activities_garmin_guard before insert or update on public.activities
  for each row execute function public.activities_garmin_guard();

-- Other sports ---------------------------------------------------------------------------------------------------------

-- A Garmin run, swim or other activity as friends see it listed (its page is the copy at `path`). Only the rider writes
-- their own; friends read them as they read rides (share_rides on, not kept apart).
create table if not exists public.sport_shares (
  id          uuid        not null default gen_random_uuid() unique,
  user_id     uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  share_id    text        not null check (share_id ~ '^garmin-[0-9]{1,16}$'),
  started_at  timestamptz not null,
  name        text        not null check (char_length(name) between 1 and 120),
  sport       text        not null check (sport in ('run', 'swim', 'other')),
  moving_s    integer     not null check (moving_s >= 0),
  distance_m  real        not null default 0 check (distance_m >= 0),
  climb_m     real        check (climb_m is null or climb_m >= 0),
  path        text,
  -- what its copy was made under, as activities.garmin_shape
  garmin_shape smallint,
  updated_at  timestamptz not null default now(),
  primary key (user_id, share_id),
  -- only its own rider's copy of it
  constraint sport_shares_own_copy check (path is null or path = user_id::text || '/community/' || share_id || '.json.gz')
);

-- (a sport_shares from an earlier draft of this file gets the column too)
alter table public.sport_shares add column if not exists garmin_shape smallint;
alter table public.sport_shares drop constraint if exists sport_shares_garmin_shape;
alter table public.sport_shares add constraint sport_shares_garmin_shape check (garmin_shape is null or garmin_shape >= 0);
create index if not exists sport_shares_by_time on public.sport_shares (started_at desc);
-- the Storage policies and the sweep look copies up by path
create index if not exists sport_shares_path on public.sport_shares (path) where path is not null;
create index if not exists activities_streams_path on public.activities (streams_path) where streams_path is not null;
-- and the guards look the server's activities up by start
create index if not exists garmin_activities_started on public.garmin_activities (user_id, started_at);
alter table public.sport_shares enable row level security;

drop policy if exists sport_shares_read on public.sport_shares;
create policy sport_shares_read on public.sport_shares for select to authenticated
  using (user_id = (select auth.uid()) or public.shares_rides(user_id));
drop policy if exists sport_shares_write on public.sport_shares;
create policy sport_shares_write on public.sport_shares for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.sport_shares from public, anon, authenticated;
grant select, insert, update, delete on public.sport_shares to authenticated;

-- Whether the rider is connected with the activities permission and the server holds a Garmin activity of theirs
-- starting at the id's very millisecond (the app's startedAt is Garmin's start in seconds, times 1000).
create or replace function public.garmin_share_ok(p_user uuid, p_id text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_id ~ '^garmin-[0-9]{1,16}$'
     and exists (select 1 from public.garmin_links l where l.user_id = p_user and 'ACTIVITY_EXPORT' = any (l.permissions))
     and exists (
       select 1 from public.garmin_activities g
        where g.user_id = p_user and g.started_at = to_timestamp(substring(p_id from 8)::bigint / 1000.0)
     );
$$;

-- What friends see a run, swim or other activity called, made here from what Garmin sent (its type and device, as
-- "Trail running · Garmin Forerunner 265"), never the rider's own words: the page holds nothing a rider wrote, so it
-- isn't something to report.
create or replace function public.garmin_share_name(p_user uuid, p_id text)
returns text
language sql stable security definer set search_path = '' as $$
  select left(
           initcap(left(t, 1)) || lower(substr(t, 2)) || ' · ' ||
           case when d is null or d = '' or lower(d) = 'unknown' then 'Garmin'
                when d ~* '^garmin\y' then trim('Garmin ' || regexp_replace(d, '^garmin\s*', '', 'i'))
                else 'Garmin ' || d end,
           120)
    from (
      select replace(regexp_replace(coalesce(nullif(g.data ->> 'type', ''), 'ACTIVITY'), '_V2$', ''), '_', ' ') as t,
             trim(regexp_replace(coalesce(g.data ->> 'device', ''), '[[:cntrl:]]', '', 'g')) as d
        from public.garmin_activities g
       where g.user_id = p_user and g.started_at = to_timestamp(substring(p_id from 8)::bigint / 1000.0)
       -- a multisport's parent starts with its first leg: the leg names it
       order by coalesce(g.data ->> 'parent', 'false') = 'true', g.activity_id
       limit 1
    ) x;
$$;

-- as the rides' guard; its name made here; and never under a ride's id (a reported ride's copy stays held back)
create or replace function public.sport_shares_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.garmin_share_ok(new.user_id, new.share_id) then
    return null;
  end if;
  if exists (select 1 from public.activities a where a.user_id = new.user_id and a.ride_id = new.share_id) then
    return null;
  end if;
  new.name := coalesce(public.garmin_share_name(new.user_id, new.share_id), 'Activity · Garmin');
  return new;
end $$;

drop trigger if exists sport_shares_guard on public.sport_shares;
create trigger sport_shares_guard before insert or update on public.sport_shares
  for each row execute function public.sport_shares_guard();

-- the sport_shares policy applies inside: only the copies of shares the reader can see
drop policy if exists crankhog_friends_read_shared_sports on storage.objects;
create policy crankhog_friends_read_shared_sports on storage.objects
  for select to authenticated
  using (bucket_id = 'crankhog' and exists (select 1 from public.sport_shares s where s.path = storage.objects.name));

-- Keeping the files ------------------------------------------------------------------------------------------------------

-- A FIT file is listed like the detail files, kept while the rider is connected ('linked'), and the ones listed for
-- 30 days ('days') before are kept the same way from now on. Only a path in the rider's own folder.
alter table public.garmin_files alter column keep set default 'linked';
update public.garmin_files set keep = 'linked' where keep <> 'linked';

drop function if exists public.garmin_file_kept(uuid, text);
create function public.garmin_file_kept(p_user uuid, p_path text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_path is null or split_part(p_path, '/', 1) <> p_user::text or p_path !~ '^[0-9a-f-]{36}/garmin/[0-9A-Za-z_-]{1,40}\.fit$' then
    raise exception 'Not this rider''s activity file.' using errcode = '22023';
  end if;
  insert into public.garmin_files (user_id, path, keep) values (p_user, p_path, 'linked')
  on conflict (path) do update set stored_at = now(), user_id = excluded.user_id, keep = 'linked';
end $$;

-- When the rider allowed activities again after taking them back (however the permissions change, a trigger stamps
-- it; null until then, when connecting is the start). A file stored before then belongs to before the permission lapsed,
-- whose deleting may have failed, so it's due.
alter table public.garmin_links add column if not exists activities_since timestamptz;

create or replace function public.garmin_links_activities_since()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if 'ACTIVITY_EXPORT' = any (coalesce(new.permissions, '{}')) and not ('ACTIVITY_EXPORT' = any (coalesce(old.permissions, '{}'))) then
    new.activities_since := now();
  end if;
  return new;
end $$;

drop trigger if exists garmin_links_activities_since on public.garmin_links;
create trigger garmin_links_activities_since before update of permissions on public.garmin_links
  for each row execute function public.garmin_links_activities_since();

-- Files to delete (replacing *_garmin_activity_detail.sql's, which let FIT files go at 30 days): every file of a rider
-- who isn't connected or took back activities, and any stored before the rider's connection began or they last allowed
-- activities again (left by an earlier connection or permission whose drop failed, or an account switch).
create or replace function public.garmin_files_due(p_limit integer)
returns table (path text)
language sql stable security definer set search_path = '' as $$
  select f.path
    from public.garmin_files f
    left join public.garmin_links l on l.user_id = f.user_id
   where l.user_id is null
      or not ('ACTIVITY_EXPORT' = any (l.permissions))
      or f.stored_at < greatest(l.connected_at, l.activities_since)
   order by f.stored_at
   limit least(greatest(p_limit, 1), 1000);
$$;

-- Taking them down ------------------------------------------------------------------------------------------------------

-- As *_garmin_fixes.sql's, and the friend copies' rows too: a Garmin ride in full or as its totals, and every other
-- sport (garmin-oauth deletes the files themselves, as it deletes the rider's Garmin files).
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
  -- what friends saw, found by its id (core/community/activity.ts GARMIN_RIDE_PREFIX), never its name
  delete from public.activities where user_id = p_user and kind in ('synced', 'garmin') and ride_id like 'garmin-%';
  delete from public.sport_shares where user_id = p_user;
end $$;

-- Friend copies to delete: one no row names (taken down, or left by a device that stopped halfway; an hour's grace for
-- a copy whose row is still going up), and every copy of a rider who isn't connected with the activities permission.
create or replace function public.garmin_friend_copies_due(p_limit integer)
returns table (path text)
language sql stable security definer set search_path = '' as $$
  select o.name
    from storage.objects o
    left join public.garmin_links l
      on l.user_id::text = split_part(o.name, '/', 1) and 'ACTIVITY_EXPORT' = any (l.permissions)
   where o.bucket_id = 'crankhog'
     and o.name ~ '^[0-9a-f-]{36}/community/garmin-[0-9]{1,16}\.json\.gz$'
     and (l.user_id is null
          or (coalesce(o.updated_at, o.created_at) < now() - interval '1 hour'
              and not exists (select 1 from public.activities a where a.streams_path = o.name)
              and not exists (select 1 from public.sport_shares s where s.path = o.name)))
   order by o.name
   limit least(greatest(p_limit, 1), 1000);
$$;

revoke execute on function public.activities_garmin_guard() from public, anon, authenticated;
revoke execute on function public.sport_shares_guard() from public, anon, authenticated;
revoke execute on function public.garmin_links_activities_since() from public, anon, authenticated;
revoke execute on function public.garmin_share_ok(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_share_name(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_drop_activities(uuid) from public, anon, authenticated;
revoke execute on function public.garmin_friend_copies_due(integer) from public, anon, authenticated;
revoke execute on function public.garmin_file_kept(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_files_due(integer) from public, anon, authenticated;
grant execute on function public.garmin_file_kept(uuid, text) to service_role;
grant execute on function public.garmin_files_due(integer) to service_role;
grant execute on function public.garmin_friend_copies_due(integer) to service_role;
