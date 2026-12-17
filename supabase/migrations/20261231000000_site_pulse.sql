-- crankhog.app's home page shows the community live (December 2026, Ray's ask:
-- "make the crankhog home page epic, a live thing"). The site is public and
-- nobody on it is signed in, so it gets counts and nothing else: no ids, names,
-- faces, places or numbers of any one rider.
--
-- site_pulse() is the one thing anon may call here. It counts:
--   riding_now   riders whose "Riding now" stamp is fresh (25 minutes, the
--                app's own rule) and who share their rides; never anyone banned
--   on_now       riders on CrankHog now ("On CrankHog", seen in 5 minutes),
--                only those who show it (their device clears the stamp otherwise)
--   rides_today  rides shared today, UTC, and their hours and kilometres
--   riders_week  riders with a shared ride in the last 7 days
-- Everything here is already readable by a rider's friends; only the totals go out.
-- The answer is cached by the site for a minute, so this is cheap enough to leave open.

create or replace function public.site_pulse()
returns table (riding_now integer, on_now integer, rides_today integer, hours_today real, km_today real, riders_week integer)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::integer from public.profiles p
       where p.riding_at > now() - interval '25 minutes' and p.share_rides
         and not exists (select 1 from public.community_bans b where b.user_id = p.user_id)),
    (select count(*)::integer from public.profiles p
       where (p.seen_at > now() - interval '5 minutes' or p.riding_at > now() - interval '25 minutes')
         and not exists (select 1 from public.community_bans b where b.user_id = p.user_id)),
    (select count(*)::integer from public.activities a where a.started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    (select coalesce(sum(a.moving_s), 0)::real / 3600 from public.activities a where a.started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    (select coalesce(sum(a.distance_m), 0)::real / 1000 from public.activities a where a.started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    (select count(distinct a.user_id)::integer from public.activities a where a.started_at >= now() - interval '7 days')
$$;

revoke execute on function public.site_pulse() from public;
grant execute on function public.site_pulse() to anon, authenticated;
