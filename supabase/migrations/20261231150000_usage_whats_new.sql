-- CrankHog's usage stats, kept up with what's been added (December 2026, after *_usage_admin.sql and *_workout_links.sql;
-- Ray: "make sure the admin data tracking constantly updates to include new stuff we put in").
--
-- - stats.connections: how many counted riders have each service connected to their account (Garmin Connect, Strava,
--   WHOOP, intervals.icu, Claude, other workout apps, friend alerts and texts, the AI set up for them). Counts only,
--   from the tables that hold the links: never an id, a name, a number or a token. A new *_links or *_keys table must
--   be counted here, in a new migration with the view replaced (tests/unit/usage-coverage.test.ts checks).
-- - usage_report: gains 'connections', and its caps no longer cut off what's new. The screens stopped at 60 while
--   riders already open 70, and the props stopped at 400 in the order of their names, so as choices grew the last ones
--   (what's put on in the wardrobe) would have gone missing. Each prop of each event now keeps its own 100 most picked.
-- Run once over the schema; it can run again safely.

drop view if exists stats.connections;

/** Services connected now, by counted riders; new_30d is null where the database keeps no date for one. */
create view stats.connections with (security_invoker = true) as
with service (service, dated) as (
  values ('garmin', true), ('strava', true), ('whoop', true), ('whoop-morning', false), ('intervals', true), ('claude', true), ('claude-code', true),
    ('workouts', true), ('alerts-web', true), ('alerts-iphone', true), ('texts', true), ('ai-hosted', false)
),
link (service, user_id, since) as (
  select 'garmin', user_id, connected_at from public.garmin_links
  union all select 'strava', user_id, connected_at from public.strava_links
  union all select 'whoop', user_id, connected_at from public.whoop_links where refused_at is null
  union all select 'whoop-morning', user_id, null from public.whoop_links where refused_at is null and (morning_notify or morning_text)
  union all select 'intervals', user_id, connected_at from public.intervals_links where refused_at is null
  union all select client, user_id, created_at from public.claude_links
  union all select 'workouts', user_id, created_at from public.workout_keys
  union all select case kind when 'apns' then 'alerts-iphone' else 'alerts-web' end, user_id, created_at from public.push_devices
  union all select 'texts', user_id, verified_at from public.ride_texts where texts_on and phone is not null and verified_at is not null
  union all select 'ai-hosted', user_id, null from public.ai_plans where status in ('active', 'trialing', 'past_due')
),
-- a rider with two devices or two Claudes is one rider, connected since the first
one as (
  select l.service, l.user_id, min(l.since) as since
  from link l join stats.counted c using (user_id)
  group by l.service, l.user_id
)
select s.service, count(o.user_id) as riders,
  case when s.dated then count(o.user_id) filter (where o.since > now() - interval '30 days') end as new_30d
from service s left join one o on o.service = s.service
group by s.service, s.dated
order by riders desc, s.service;

/** The admin page's report; null for anyone who isn't an admin. */
create or replace function public.usage_report() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.usage_is_admin() then
    return null;
  end if;
  return jsonb_build_object(
    'at', now(),
    'overview', (select to_jsonb(o) from stats.overview o),
    'not_counted', (select count(*) from auth.users u where not exists (select 1 from stats.counted c where c.user_id = u.id)),
    'daily', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb) from stats.daily d where d.day > (now() - interval '60 days')::date),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) from (select * from stats.versions limit 100) v),
    'sittings', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from stats.sittings s),
    'screens', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from (select * from stats.screens limit 300) s),
    'events', (select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from (select * from stats.events limit 100) e),
    'coaches', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from (select * from stats.coaches limit 100) c),
    'props', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'key', p.key, 'value', p.value, 'riders_30d', p.riders_30d, 'events_30d', p.events_30d)), '[]'::jsonb) from (
      select * from (select e.*, row_number() over (partition by e.name, e.key order by e.events_30d desc, e.value) as place from stats.event_props e) ranked
      where ranked.place <= 100 order by ranked.place, ranked.name, ranked.key limit 4000) p),
    'connections', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from stats.connections c),
    'rides', (select to_jsonb(r) from stats.rides_30d r),
    'hogbucks_weekly', (select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from stats.hogbucks_weekly h where h.week > (now() - interval '12 weeks')::date),
    'hogbucks_30d', (select to_jsonb(h) from stats.hogbucks_30d h),
    'spending', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from (select * from stats.spending limit 300) s),
    'shop', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from stats.shop s where s.owners > 0 or s.buys > 0 or s.lookers_30d > 0),
    'worn', (select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) from stats.worn w),
    'dares', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from stats.dares d where d.week > (now() - interval '12 weeks')::date),
    'watch', (select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) from stats.watch w where w.week > (now() - interval '12 weeks')::date)
  );
end $$;

revoke all on all tables in schema stats from public, anon, authenticated;
revoke execute on function public.usage_report() from public, anon;
grant execute on function public.usage_report() to authenticated;
