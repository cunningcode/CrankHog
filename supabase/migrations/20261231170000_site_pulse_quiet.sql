-- crankhog.app's live home page (site_pulse, 20261231000000) goes on the real
-- home page. On a quiet day today's rides, hours and kilometres could describe
-- one or two riders, and anyone who knows who rode could read their numbers off
-- the page. So today's three totals come back null until at least 3 riders have
-- a shared ride today (UTC), and the site hides them. Same columns as before, so
-- older copies of the page keep working (they show a dash).

create or replace function public.site_pulse()
returns table (riding_now integer, on_now integer, rides_today integer, hours_today real, km_today real, riders_week integer)
language sql stable security definer set search_path = '' as $$
  with today as (
    select count(*)::integer as rides,
           count(distinct a.user_id)::integer as riders,
           coalesce(sum(a.moving_s), 0)::real / 3600 as hours,
           coalesce(sum(a.distance_m), 0)::real / 1000 as km
      from public.activities a
     where a.started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
  )
  select
    (select count(*)::integer from public.profiles p
       where p.riding_at > now() - interval '25 minutes' and p.share_rides
         and not exists (select 1 from public.community_bans b where b.user_id = p.user_id)),
    (select count(*)::integer from public.profiles p
       where (p.seen_at > now() - interval '5 minutes' or p.riding_at > now() - interval '25 minutes')
         and not exists (select 1 from public.community_bans b where b.user_id = p.user_id)),
    (select case when t.riders >= 3 then t.rides end from today t),
    (select case when t.riders >= 3 then t.hours end from today t),
    (select case when t.riders >= 3 then t.km end from today t),
    (select count(distinct a.user_id)::integer from public.activities a where a.started_at >= now() - interval '7 days')
$$;

revoke execute on function public.site_pulse() from public;
grant execute on function public.site_pulse() to anon, authenticated;
