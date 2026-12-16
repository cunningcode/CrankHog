-- CrankHog community (December 2026): ride with friends.
--
-- - Friends riding at the same time show up beside each other on the Pixel
--   Road and in 3D, as their own avatars, with their first name and watts
--   over their heads
--   (core/community/ride-with-friends.ts). Whatever each is riding: it's
--   company, not a race on one course.
-- - A riding app calls ride_with_friends every few seconds (BEAT_MS) with its
--   watts (null when the rider doesn't share them) and whether it's paused,
--   and hears back, in the same call, which friends are out too: those whose
--   last beat is under 15 seconds old (FRESH_MS). One row a rider in
--   ride_ghosts, written only here.
-- - Only a rider who is out themselves hears anyone's watts: nobody sees
--   friends' watts without riding too. Friends only (are_friends: nobody kept
--   apart or banned), and a rider a report holds back is "Rider".
-- - Before a ride, friends_riding_with_friends says who is out now, by name
--   only, never their watts or whether they're paused: the Ride page and a
--   workout's dialog say "Will and Sam are riding now", so a rider knows whom
--   they'd ride beside, as "Riding now" already tells friends.
-- - A ride's end, its box unticked, or Settings → Community → Ride with friends
--   off sends p_on false, which takes the row away. A row an app never got to
--   take away (a crash, a Mac asleep on the trainer) stops counting after 15
--   seconds and goes within the hour.
-- Run once over the schema; it can run again safely.

create table if not exists public.ride_ghosts (
  user_id uuid        primary key references auth.users (id) on delete cascade,
  watts   smallint    check (watts is null or watts between 0 and 3000),
  paused  boolean     not null default false,
  at      timestamptz not null default now()
);
alter table public.ride_ghosts enable row level security;
-- read and written only through ride_with_friends
revoke all on public.ride_ghosts from public, anon, authenticated;

/**
 * This rider is out riding (p_on), at p_watts (null: not shared, or no reading), paused or not; or, with p_on false,
 * isn't any more. Returns the friends out riding now, newest beat first, at most twelve; none unless p_on.
 */
create or replace function public.ride_with_friends(p_on boolean, p_watts integer, p_paused boolean)
returns table (user_id uuid, display_name text, watts integer, paused boolean, at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- rows a crash left behind
  delete from public.ride_ghosts g where g.at < now() - interval '1 hour';
  if not coalesce(p_on, false) or public.is_banned(me) then
    delete from public.ride_ghosts g where g.user_id = me;
    return;
  end if;
  insert into public.ride_ghosts as g (user_id, watts, paused, at)
    values (me, case when p_watts between 0 and 3000 then p_watts end, coalesce(p_paused, false), now())
    on conflict on constraint ride_ghosts_pkey do update
      set watts = excluded.watts, paused = excluded.paused, at = excluded.at
      -- at most a beat a second: a faster app is answered but not written
      where g.at < now() - interval '1 second';
  return query
    select g.user_id,
           case when public.held_back('rider', g.user_id) then 'Rider' else p.display_name end,
           g.watts::integer, g.paused, g.at
    from public.ride_ghosts g
    join public.profiles p on p.user_id = g.user_id
    where g.user_id <> me
      and g.at > now() - interval '15 seconds'
      and public.are_friends(me, g.user_id)
    order by g.at desc, g.user_id
    limit 12;
end $$;

/** Who of this rider's friends is out riding with friends now: names only, newest beat first, at most twelve. */
create or replace function public.friends_riding_with_friends()
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select g.user_id, case when public.held_back('rider', g.user_id) then 'Rider' else p.display_name end
  from public.ride_ghosts g
  join public.profiles p on p.user_id = g.user_id
  where (select auth.uid()) is not null
    and g.user_id <> (select auth.uid())
    and g.at > now() - interval '15 seconds'
    and public.are_friends((select auth.uid()), g.user_id)
  order by g.at desc, g.user_id
  limit 12
$$;

revoke execute on function public.ride_with_friends(boolean, integer, boolean) from public, anon;
grant execute on function public.ride_with_friends(boolean, integer, boolean) to authenticated;
revoke execute on function public.friends_riding_with_friends() from public, anon;
grant execute on function public.friends_riding_with_friends() to authenticated;
