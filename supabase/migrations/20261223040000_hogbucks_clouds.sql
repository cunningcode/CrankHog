-- CrankHog Hogbucks (December 2026): Your cloud, what a friend watches a ride from.
--
-- - The shop's `cloud` shelf (core/hogbucks/sky.ts): five rides (a storm cloud,
--   a hot tub, a blimp, a UFO, a floating throne) and four entrances (lightning,
--   a parachute, a rocket, a blue rainbow), each kept for good (kind `keep`).
--   Their prices are rows in *_hogbucks_shop.sql, bought through hogbucks_buy.
-- - A watcher who owns one sits in it instead of a plain cloud, and arrives by
--   their entrance, on the rider's screen and everyone else's in the room. The
--   choice is the watcher's own (a synced kv record on their devices); their app
--   tells the room each time it says it's here: watch_here takes what they have
--   on (p_ride, p_entrance) and passes on, in the room's stands where only the
--   database speaks, only what that watcher owns (hogbucks_owned). Anything else
--   (not theirs, not a ride, a newer app's item) goes as nothing, so nobody can
--   show off a ride they haven't bought, whatever their app says.
-- - watch_guests keeps each guest's ride as it was last stamped, so a
--   newcomer's first "here" carries what everyone already in the room rides
--   (`sky`), and they see it before those watchers next say they're here.
-- - watch_here's two-argument form is replaced by this one, whose new arguments
--   default to none: an app from before Your cloud calls it as it always did.
-- Run once over the schema; it can run again safely.

-- the guest's ride, as watch_here last stamped it (written only by watch_here, never the table)
alter table public.watch_guests add column if not exists ride text;
alter table public.watch_guests drop constraint if exists watch_guests_ride_check;
alter table public.watch_guests add constraint watch_guests_ride_check check (ride is null or ride ~ '^cloud-[a-z0-9-]{1,32}$');

drop function if exists public.watch_here(uuid, boolean);

/**
 * As in *_watch_along.sql: tells the room this rider is here (`p_on`, about every 30 s while watching) or has gone, in
 * its stands; quietly nothing for someone who isn't a guest of the room as it is now, and "here" at most every ten
 * seconds; the first "here" after joining says so (`first`). And with Hogbucks' Your cloud: what they watch from
 * (`p_ride`, a `cloud-` item) and arrive by (`p_entrance`, an `entrance-` item), passed on only when they own it; on a
 * first "here", what everyone already in the room rides (`sky`).
 */
create or replace function public.watch_here(p_rider uuid, p_on boolean, p_ride text default null, p_entrance text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  first boolean := false;
  sent int;
  v_ride text;
  v_entrance text;
  v_sky jsonb;
begin
  if me is null or not public.watch_guest(p_rider) then
    return;
  end if;
  if coalesce(p_on, false) then
    -- only what they own: anything else goes as nothing (a plain cloud, floating in)
    if p_ride ~ '^cloud-[a-z0-9-]{1,32}$' and exists (select 1 from public.hogbucks_owned o where o.user_id = me and o.item = p_ride) then
      v_ride := p_ride;
    end if;
    if p_entrance ~ '^entrance-[a-z0-9-]{1,32}$' and exists (select 1 from public.hogbucks_owned o where o.user_id = me and o.item = p_entrance) then
      v_entrance := p_entrance;
    end if;
    select g.seen_at < g.joined_at into first from public.watch_guests g where g.rider = p_rider and g.watcher = me;
    update public.watch_guests set seen_at = now(), ride = v_ride
      where rider = p_rider and watcher = me and seen_at < now() - interval '10 seconds';
    get diagnostics sent = row_count;
    if sent = 0 then
      return;
    end if;
    if coalesce(first, false) then
      -- everyone else in the room as it is now who rides something, heard from lately
      select jsonb_agg(jsonb_build_object('from', g.watcher, 'ride', g.ride) order by g.joined_at) into v_sky
        from public.watch_guests g join public.profiles p on p.user_id = g.rider
        where g.rider = p_rider and g.watcher <> me and g.key = p.watch_key and g.ride is not null
          and g.seen_at > now() - interval '75 seconds';
    end if;
  else
    delete from public.watch_guests where rider = p_rider and watcher = me;
  end if;
  perform realtime.send(
    jsonb_strip_nulls(jsonb_build_object('from', me, 'on', coalesce(p_on, false), 'first', coalesce(first, false), 'ride', v_ride, 'entrance', v_entrance, 'sky', v_sky)),
    'here', public.watch_topic(p_rider) || ':stands', true);
end $$;

revoke execute on function public.watch_here(uuid, boolean, text, text) from public, anon;
grant execute on function public.watch_here(uuid, boolean, text, text) to authenticated;
