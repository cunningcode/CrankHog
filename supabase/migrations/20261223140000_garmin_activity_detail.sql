-- A Garmin activity in full (December 2026, Ray's call: "bring in all of it").
--
-- The garmin-oauth Edge Function now keeps more of each activity than its summary (handler-detail.ts):
-- - its samples (heart rate, power, speed, cadence, elevation, distance, air temperature, moving time and the GPS
--   track) as a streams file in the rider's own storage, 'garmin/detail/<activity id>.json.gz';
-- - what only its FIT file holds (laps in full, pool lengths, running dynamics, Garmin's own time in zones), read once
--   when the file comes, as 'garmin/detail/<activity id>.fit.json.gz'. FIT files now come for every kind of activity
--   recorded on a device, not only outdoor rides and multisports, and are still deleted after 30 days.
-- Those two files stay as long as the rider is connected with the activities permission, like the activity's row:
-- disconnecting, deregistering, taking back the permission or deleting the account deletes them (the function does,
-- through Storage's API; the hourly sweep catches any left behind, by this listing).
-- Run once over the schema; it can run again safely.

-- garmin_files lists every file the function stores, so the sweep can find them: now the detail files too, which
-- are kept while the rider is connected ('linked') rather than for 30 days ('days').
alter table public.garmin_files add column if not exists keep text not null default 'days';
alter table public.garmin_files drop constraint if exists garmin_files_keep_check;
alter table public.garmin_files add constraint garmin_files_keep_check check (keep in ('days', 'linked'));
alter table public.garmin_files drop constraint if exists garmin_files_path_check;
alter table public.garmin_files add constraint garmin_files_path_check
  check (path ~ '^[0-9a-f-]{36}/garmin/([0-9A-Za-z_-]{1,40}\.fit|detail/[0-9A-Za-z_-]{1,40}(\.fit)?\.json\.gz)$');

-- Lists a detail file before the function stores it, kept while the rider stays connected. Only a path in the
-- rider's own folder.
create or replace function public.garmin_detail_kept(p_user uuid, p_path text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_path is null or split_part(p_path, '/', 1) <> p_user::text or p_path !~ '^[0-9a-f-]{36}/garmin/detail/' then
    raise exception 'Not this rider''s detail file.' using errcode = '22023';
  end if;
  insert into public.garmin_files (user_id, path, keep) values (p_user, p_path, 'linked')
  on conflict (path) do update set stored_at = now(), user_id = excluded.user_id, keep = 'linked';
end $$;

-- Files to delete: FIT files past their 30 days, every file of a rider who isn't connected or took back activities,
-- and a detail file stored before the rider's connection began (left by an earlier one whose drop failed, or an
-- account switch: its row went with that connection) (replacing *_garmin_fixes.sql's, which let every file go at 30
-- days).
create or replace function public.garmin_files_due(p_limit integer)
returns table (path text)
language sql stable security definer set search_path = '' as $$
  select f.path
    from public.garmin_files f
    left join public.garmin_links l on l.user_id = f.user_id
   where (f.keep = 'days' and f.stored_at < now() - interval '30 days')
      or l.user_id is null
      or not ('ACTIVITY_EXPORT' = any (l.permissions))
      or (f.keep = 'linked' and f.stored_at < l.connected_at)
   order by f.stored_at
   limit least(greatest(p_limit, 1), 1000);
$$;

-- A multisport's legs that are here already (their summaries name the parent), with their starts, so the numbers in
-- the parent's FIT file go onto each leg's row.
create or replace function public.garmin_legs_of(p_garmin_user text, p_parent text)
returns table (activity_id text, start double precision)
language sql stable security definer set search_path = '' as $$
  select a.activity_id, extract(epoch from a.started_at)::double precision
    from public.garmin_activities a
    join public.garmin_links l on l.user_id = a.user_id
   where l.garmin_user_id = p_garmin_user
     and a.data ->> 'parentId' = p_parent
   order by a.started_at
   limit 20;
$$;

revoke execute on function public.garmin_detail_kept(uuid, text) from public, anon, authenticated;
revoke execute on function public.garmin_files_due(integer) from public, anon, authenticated;
revoke execute on function public.garmin_legs_of(text, text) from public, anon, authenticated;
grant execute on function public.garmin_detail_kept(uuid, text) to service_role;
grant execute on function public.garmin_files_due(integer) to service_role;
grant execute on function public.garmin_legs_of(text, text) to service_role;
