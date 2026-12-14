-- CrankHog usage stats (December 2026): how signed-in riders use the app, so updates go where riders are.
--
-- - usage_events: one row per thing a rider did, tied to their account. The apps send screens opened and a short list
--   of actions (src/core/usage/usage-events.ts) in batches through usage_track; the database adds watch-alongs itself
--   (triggers below). Never a ride's power, heart rate, speed, distance or route, never words anyone wrote, never a
--   name: an event is a name, a few short ids or numbers, the platform, the app's version and a random id for each
--   time the app opens.
-- - usage_prefs: the rider's switch (Settings → Account, "Share how you use CrankHog"). A rider counts only once an
--   app with the switch has asked (usage_on writes the row, on by default: usage_default_on) and while it's on, so
--   riders on versions without the switch are never counted, by the apps, the triggers or the reports. Turning it off
--   deletes the rider's events and leaves them out of every report.
-- - Kept 400 days (a nightly sweep), and deleted with the account (on delete cascade).
-- - Only the project owner reads them: the stats schema's views (bottom) and the tables grant nothing to anon or
--   authenticated, and the API never serves the stats schema. Read them in the SQL editor:
--
--     select * from stats.overview;
--
--   docs/CLOUD.md (Usage stats) lists every view.
--
-- Hogbucks, dares, the shop and what riders wear were already kept by the tables that run them (hogbucks_ledger,
-- hogbucks_dares, hogbucks_owned, profiles.avatar); the views read those directly, for counted riders only. Run once
-- over the schema; it can run again safely.

-- The events ---------------------------------------------------------------------------------------------------------

create table if not exists public.usage_events (
  id       bigint      generated always as identity primary key,
  user_id  uuid        not null references auth.users (id) on delete cascade,
  -- when it happened, by the app's clock (never more than 3 days back: older events are dropped)
  at       timestamptz not null default now(),
  -- when the database took it, by its own clock: what the daily cap counts, so no app can dodge it
  received timestamptz not null default now(),
  -- 'screen', 'ride.start', 'watch.join'…: lowercase words with dots
  name     text        not null check (name ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$' and char_length(name) <= 40),
  -- a few short ids, numbers or yes/no: { screen: '/community', tab: 'crews' }
  props    jsonb       not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and octet_length(props::text) <= 512),
  -- null for what the database recorded itself
  platform text        check (platform is null or platform in ('mac', 'web', 'iphone')),
  version  text        check (version is null or version ~ '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}([-+][0-9A-Za-z.-]{1,20})?$'),
  -- a random id for each time the app opens (and each account signed in on it), so a sitting's length can be told
  session  text        check (session is null or session ~ '^[A-Za-z0-9-]{8,40}$')
);
alter table public.usage_events add column if not exists received timestamptz not null default now();
create index if not exists usage_events_user_at on public.usage_events (user_id, at);
create index if not exists usage_events_user_received on public.usage_events (user_id, received);
create index if not exists usage_events_name_at on public.usage_events (name, at);
create index if not exists usage_events_at on public.usage_events (at);

alter table public.usage_events enable row level security;
revoke all on public.usage_events from public, anon, authenticated;

create table if not exists public.usage_prefs (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  off        boolean     not null default false,
  changed_at timestamptz not null default now()
);
alter table public.usage_prefs enable row level security;
revoke all on public.usage_prefs from public, anon, authenticated;

-- Internals ----------------------------------------------------------------------------------------------------------

drop function if exists public.usage_is_off(uuid);
-- usage_log gained its time (p_at): the three-argument form would make every call ambiguous
drop function if exists public.usage_log(uuid, text, jsonb);

/** The switch's default for a rider whose app asks for the first time (Ray's call, December 2026: on). */
create or replace function public.usage_default_on() returns boolean
language sql immutable set search_path = '' as $$
  select true
$$;

/** Whether a rider counts: an app with the switch has asked, and it's on. Riders on older versions never do. */
create or replace function public.usage_counted(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usage_prefs u where u.user_id = p_user and not u.off)
$$;

/**
 * Props as the table keeps them, or null when they aren't props: an object of at most eight keys (lowercase words), each
 * a string of at most 60 characters (no spaces at either end), a finite number, or yes/no.
 */
create or replace function public.usage_clean_props(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v jsonb;
  n integer := 0;
begin
  if p is null then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or octet_length(p::text) > 512 then
    return null;
  end if;
  for k, v in select * from jsonb_each(p) loop
    n := n + 1;
    if n > 8 or k !~ '^[a-z][a-z0-9_]{0,23}$' then
      return null;
    end if;
    if jsonb_typeof(v) = 'string' then
      if char_length(v #>> '{}') not between 1 and 60 or (v #>> '{}') ~ '^\s|\s$' then
        return null;
      end if;
    elsif jsonb_typeof(v) not in ('number', 'boolean') then
      return null;
    end if;
  end loop;
  return p;
end $$;

/** Records something the database saw a counted rider do, when it happened (now, unless said). Never fails what called it. */
create or replace function public.usage_log(p_user uuid, p_name text, p_props jsonb default '{}'::jsonb, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or not public.usage_counted(p_user) then
    return;
  end if;
  insert into public.usage_events (user_id, at, name, props) values (p_user, coalesce(p_at, now()), p_name, coalesce(public.usage_clean_props(p_props), '{}'::jsonb));
exception when others then
  raise warning 'crankhog: usage event % not kept: %', p_name, sqlerrm;
end $$;

-- What the apps call -------------------------------------------------------------------------------------------------

/**
 * A batch of the rider's own events from one app: at most 50 (a bigger batch is refused whole), each { name, at (ms),
 * props }. An event that isn't one (a bad name or props, or a name only the database writes, watch.*) is skipped, never
 * an error, and so is one more than 3 days old. 1,000 events a rider a day at most, counted by when the database took
 * them, one call at a time per rider. Returns how many were kept, or -1 when the rider doesn't count (switched off, or
 * never asked), so their app stops sending.
 */
create or replace function public.usage_track(p_platform text, p_version text, p_session text, p_events jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  e jsonb;
  props jsonb;
  t timestamptz;
  kept integer := 0;
  room integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.usage_counted(me) then
    return -1;
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 50 then
    return 0;
  end if;
  if p_platform is null or p_platform not in ('mac', 'web', 'iphone') then
    return 0;
  end if;
  if p_version is not null and p_version !~ '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}([-+][0-9A-Za-z.-]{1,20})?$' then
    p_version := null;
  end if;
  if p_session is not null and p_session !~ '^[A-Za-z0-9-]{8,40}$' then
    p_session := null;
  end if;
  -- one batch at a time per rider, so two at once can't both see room
  perform pg_advisory_xact_lock(hashtext('crankhog.usage'), hashtext(me::text));
  select 1000 - count(*) into room from public.usage_events u where u.user_id = me and u.received > now() - interval '1 day';
  for e in select value from jsonb_array_elements(p_events) loop
    exit when room <= 0;
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'name') <> 'string'
       or (e ->> 'name') !~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$' or char_length(e ->> 'name') > 40
       or (e ->> 'name') like 'watch.%' then
      continue;
    end if;
    props := public.usage_clean_props(e -> 'props');
    if props is null then
      continue;
    end if;
    -- the app's own clock, for a batch that waited offline; older than 3 days is dropped, a clock running fast is now
    t := now();
    if jsonb_typeof(e -> 'at') = 'number' then
      begin
        t := to_timestamp((e ->> 'at')::double precision / 1000);
      exception when others then
        t := now();
      end;
      if t < now() - interval '3 days' then
        continue;
      end if;
      if t > now() then
        t := now();
      end if;
    end if;
    insert into public.usage_events (user_id, at, name, props, platform, version, session)
      values (me, t, e ->> 'name', props, p_platform, p_version, p_session);
    kept := kept + 1;
    room := room - 1;
  end loop;
  return kept;
end $$;

/**
 * Whether the rider shares usage stats. The first time an app with the switch asks, it writes the rider's row with the
 * default (on), so from then on they count; riders whose apps never ask never do.
 */
create or replace function public.usage_on() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.usage_prefs (user_id, off) values (me, not public.usage_default_on()) on conflict (user_id) do nothing;
  return public.usage_counted(me);
end $$;

/** Turns the rider's usage stats on or off, for every device; off deletes what was recorded. */
create or replace function public.usage_set(p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  turn_on boolean := coalesce(p_on, true);
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.usage_prefs (user_id, off, changed_at) values (me, not turn_on, now())
    on conflict (user_id) do update set off = excluded.off, changed_at = now();
  if not turn_on then
    delete from public.usage_events where user_id = me;
  end if;
  return turn_on;
end $$;

-- Watch-alongs, from the database's own rows -------------------------------------------------------------------------
-- watch_guests keeps only who is watching now (a guest's row goes when they leave, the ride ends or a day has passed),
-- and watch_cheers keeps two days, so neither can say whether riders watch each other week to week. These record each
-- visit, how long it lasted and each cheer's kind, never who was watched or what was said. A stay runs from joining to
-- the last "here" (every ten seconds while the page is open), and its watch.left is dated then, the last time the
-- watcher was seen, not when the row happened to go. Coming back within a minute of that (a reload, a dropped
-- connection) is the same visit: no second join, and the new stay's time is added to the last one.

/** A stay ended: a watch.left dated when the watcher was last seen, or more time on the last one when it ended within a minute of this stay's start. */
create or replace function public.usage_watch_left(p_watcher uuid, p_joined timestamptz, p_seen timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- "here" before the join is a join that never said here: seen at the join
  last_seen timestamptz := greatest(p_seen, p_joined);
  stayed integer := greatest(0, floor(extract(epoch from last_seen - p_joined)))::integer;
  prev bigint;
begin
  if not public.usage_counted(p_watcher) then
    return;
  end if;
  select e.id into prev from public.usage_events e
    where e.user_id = p_watcher and e.name = 'watch.left' and e.at between p_joined - interval '60 seconds' and p_joined
    order by e.at desc limit 1;
  if prev is null then
    perform public.usage_log(p_watcher, 'watch.left', jsonb_build_object('s', stayed), last_seen);
  else
    update public.usage_events e
      set at = last_seen, props = jsonb_build_object('s', stayed + case when jsonb_typeof(e.props -> 's') = 'number' then (e.props ->> 's')::numeric::integer else 0 end)
      where e.id = prev;
  end if;
exception when others then
  raise warning 'crankhog: watch stay not kept: %', sqlerrm;
end $$;

create or replace function public.usage_watch_guests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and new.joined_at is distinct from old.joined_at) then
    perform public.usage_watch_left(old.watcher, old.joined_at, old.seen_at);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.joined_at is distinct from old.joined_at) then
    -- a join within a minute of when they were last seen is the same visit (the stay just ended above, or an earlier one)
    if not exists (
      select 1 from public.usage_events e
      where e.user_id = new.watcher and e.name = 'watch.left' and e.at between new.joined_at - interval '60 seconds' and new.joined_at
    ) then
      perform public.usage_log(new.watcher, 'watch.join', '{}'::jsonb, new.joined_at);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists usage_watch_guests on public.watch_guests;
-- an update only counts when it's a join again (watch_join sets joined_at; the ten-second "here" never does)
create trigger usage_watch_guests after insert or delete or update of joined_at on public.watch_guests
  for each row execute function public.usage_watch_guests();

create or replace function public.usage_watch_cheers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.usage_log(new.from_user, 'watch.cheer', jsonb_build_object('kind', case when new.emote is not null then 'emote' else 'words' end));
  return null;
end $$;

drop trigger if exists usage_watch_cheers on public.watch_cheers;
create trigger usage_watch_cheers after insert on public.watch_cheers
  for each row execute function public.usage_watch_cheers();

-- Kept 400 days ------------------------------------------------------------------------------------------------------

create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'usage-sweep') then
    perform cron.unschedule('usage-sweep');
  end if;
end $$;
select cron.schedule('usage-sweep', '41 4 * * *', $$delete from public.usage_events where at < now() - interval '400 days'$$);

-- The reports --------------------------------------------------------------------------------------------------------
-- Counts only, never a rider's name or id, and only of counted riders (stats.counted): a rider who switched usage stats
-- off, or whose app never had the switch, is in none of them, whatever table a view reads (the one number about them is
-- how many switched off). Usage events start the day this migration ran; Hogbucks, dares, the shop and what riders wear
-- go back to the start of those tables. Each view reads only as far back as it shows (30 days to half a year; spending,
-- the shop and what's worn are all time), so none scans the whole table. A prop is read as a number only where it is
-- one, so an odd event can never break a view.

create schema if not exists stats;
revoke all on schema stats from public, anon, authenticated;

-- the reports are dropped and made again (a later version's columns can't be replaced in place); the riders they count
-- are replaced in place, since later migrations' views (*_usage_admin.sql) stand on them
drop view if exists stats.overview, stats.daily, stats.versions, stats.sittings, stats.screens, stats.events, stats.event_props,
  stats.hogbucks_weekly, stats.spending, stats.shop, stats.worn, stats.dares, stats.watch, stats.coaches;

/** The Hogbucks ledger's kinds that are a rider spending by choice: what "spent" and "spenders" mean in every report. */
create or replace function stats.spend_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['buy', 'burn', 'send', 'stake', 'pool', 'dues', 'bighog']
$$;

/** The riders the reports count: an app with the switch asked, and it's on. */
create or replace view stats.counted with (security_invoker = true) as
select user_id from public.usage_prefs where not off;

/** The events of counted riders: every report on events reads them through this. */
create or replace view stats.counted_events with (security_invoker = true) as
select e.* from public.usage_events e join stats.counted c using (user_id);

/** The headline numbers. */
create view stats.overview with (security_invoker = true) as
select
  -- every account, as a number only, and how many of them count
  (select count(*) from auth.users) as accounts,
  (select count(*) from stats.counted) as riders,
  -- the one number about riders who switched it off: how many
  (select count(*) from public.usage_prefs where off) as stats_off,
  (select count(*) from auth.users u join stats.counted c on c.user_id = u.id where u.created_at > now() - interval '30 days') as new_30d,
  (select count(distinct user_id) from stats.counted_events where at > now() - interval '1 day') as active_1d,
  (select count(distinct user_id) from stats.counted_events where at > now() - interval '7 days') as active_7d,
  (select count(distinct user_id) from stats.counted_events where at > now() - interval '30 days') as active_30d,
  (select count(*) from public.hogbucks_wallets w join stats.counted c using (user_id)) as hogbucks_wallets,
  (select count(distinct l.user_id) from public.hogbucks_ledger l join stats.counted c using (user_id)
     where l.amount < 0 and l.kind = any (stats.spend_kinds()) and l.at > now() - interval '30 days') as spenders_30d,
  (select count(*) from public.hogbucks_owned o join stats.counted c using (user_id)) as items_owned,
  (select count(*) from public.hogbucks_dares d
     where d.sent_at > now() - interval '30 days'
       and exists (select 1 from stats.counted c where c.user_id = d.rider)
       and (d.sender is null or exists (select 1 from stats.counted c where c.user_id = d.sender))) as dares_30d,
  (select count(distinct user_id) from stats.counted_events where name = 'watch.join' and at > now() - interval '30 days') as watchers_30d,
  (select count(*) from stats.counted_events where name = 'watch.cheer' and at > now() - interval '30 days') as cheers_30d;

/** Riders and events a day, by platform. */
create view stats.daily with (security_invoker = true) as
select
  date_trunc('day', at)::date as day,
  count(distinct user_id) as riders,
  count(distinct user_id) filter (where platform = 'mac') as mac,
  count(distinct user_id) filter (where platform = 'web') as web,
  count(distinct user_id) filter (where platform = 'iphone') as iphone,
  count(distinct session) as sittings,
  count(*) filter (where name = 'screen') as screens,
  count(*) as events
from stats.counted_events
where at > now() - interval '90 days'
group by 1
order by 1 desc;

/** Which versions riders are on: each platform's versions seen in the last 30 days, newest first. Counts only: no "last seen", which for a version one rider is on would say when they last used the app. */
create view stats.versions with (security_invoker = true) as
with latest as (
  select distinct on (user_id, platform) user_id, platform, version, at
  from stats.counted_events
  where platform is not null and at > now() - interval '30 days'
  order by user_id, platform, at desc
)
select platform, version, count(*) as riders
from latest
group by platform, version
order by platform, string_to_array(regexp_replace(coalesce(version, '0'), '[-+].*$', ''), '.')::integer[] desc;

/** How long a sitting lasts (first to last event of a launch), by platform, over 30 days. */
create view stats.sittings with (security_invoker = true) as
with s as (
  select platform, session, extract(epoch from max(at) - min(at)) / 60 as minutes, count(*) filter (where name = 'screen') as screens
  from stats.counted_events
  where session is not null and at > now() - interval '30 days'
  group by platform, session
)
select platform, count(*) as sittings,
  round((percentile_cont(0.5) within group (order by minutes))::numeric, 1) as median_minutes,
  round((percentile_cont(0.9) within group (order by minutes))::numeric, 1) as p90_minutes,
  round(avg(screens), 1) as avg_screens
from s
group by platform
order by sittings desc;

/** Screens and tabs: how many riders opened each, and how often. */
create view stats.screens with (security_invoker = true) as
select
  props ->> 'screen' as screen,
  case when jsonb_typeof(props -> 'tab') = 'string' then props ->> 'tab' end as tab,
  count(distinct user_id) filter (where at > now() - interval '7 days') as riders_7d,
  count(*) filter (where at > now() - interval '7 days') as visits_7d,
  count(distinct user_id) filter (where at > now() - interval '30 days') as riders_30d,
  count(*) filter (where at > now() - interval '30 days') as visits_30d
from stats.counted_events
where name = 'screen' and jsonb_typeof(props -> 'screen') = 'string' and at > now() - interval '30 days'
group by 1, 2
order by riders_30d desc, visits_30d desc;

/** Every event by name (the apps' and the database's), last 7 and 30 days. */
create view stats.events with (security_invoker = true) as
select
  name,
  count(distinct user_id) filter (where at > now() - interval '7 days') as riders_7d,
  count(*) filter (where at > now() - interval '7 days') as events_7d,
  count(distinct user_id) filter (where at > now() - interval '30 days') as riders_30d,
  count(*) filter (where at > now() - interval '30 days') as events_30d,
  max(at) as last_at
from stats.counted_events
where at > now() - interval '30 days'
group by name
order by riders_30d desc, events_30d desc;

/** An event's props, counted: which ride views, which slots, which coaches… (`where name = 'ride.start'`). Words and yes/no only. */
create view stats.event_props with (security_invoker = true) as
select e.name, p.key, p.value #>> '{}' as value,
  count(distinct e.user_id) as riders_30d,
  count(*) as events_30d
from stats.counted_events e, jsonb_each(e.props) p
where e.at > now() - interval '30 days' and e.name <> 'screen' and jsonb_typeof(p.value) in ('string', 'boolean')
group by 1, 2, 3
order by 1, 2, events_30d desc;

/** Hogbucks in and out each week, by kind of entry (earn, buy, send, stake, burn…). */
create view stats.hogbucks_weekly with (security_invoker = true) as
select
  date_trunc('week', l.at)::date as week,
  l.kind,
  count(distinct l.user_id) as riders,
  count(*) as entries,
  sum(l.amount) as hogbucks
from public.hogbucks_ledger l join stats.counted c using (user_id)
where l.at > now() - interval '26 weeks'
group by 1, 2
order by 1 desc, abs(sum(l.amount)) desc;

/** What Hogbucks were spent on, by item: the shop, gifts and pranks sent, dares staked. */
create view stats.spending with (security_invoker = true) as
select
  l.detail ->> 'item' as item,
  l.kind,
  count(distinct l.user_id) as riders,
  count(*) as times,
  -sum(l.amount) as hogbucks,
  count(*) filter (where l.at > now() - interval '30 days') as times_30d,
  max(l.at) as last_at
from public.hogbucks_ledger l join stats.counted c using (user_id)
where l.amount < 0 and jsonb_typeof(l.detail -> 'item') = 'string'
group by 1, 2
order by riders desc, times desc;

/**
 * The shop's items: price, owners now, buys, and how many riders looked at each in the shop in 30 days. Each table is
 * read once and grouped by item, not looked up item by item, so it doesn't slow down as the ledger grows.
 */
create view stats.shop with (security_invoker = true) as
with owned as (
  select o.item, count(*) as owners
  from public.hogbucks_owned o join stats.counted c using (user_id)
  group by o.item
),
bought as (
  select l.detail ->> 'item' as item, count(*) as buys
  from public.hogbucks_ledger l join stats.counted c using (user_id)
  where l.kind = 'buy' and jsonb_typeof(l.detail -> 'item') = 'string'
  group by 1
),
looked as (
  select props ->> 'item' as item, count(distinct user_id) as lookers_30d
  from stats.counted_events
  where name = 'shop.look' and jsonb_typeof(props -> 'item') = 'string' and at > now() - interval '30 days'
  group by 1
)
select p.item, p.price, coalesce(o.owners, 0) as owners, coalesce(b.buys, 0) as buys, coalesce(k.lookers_30d, 0) as lookers_30d
from public.hogbucks_prices p
left join owned o on o.item = p.item
left join bought b on b.item = p.item
left join looked k on k.item = p.item
order by owners desc, buys desc, lookers_30d desc, p.item;

/** What riders wear now, slot by slot (their profile's avatar). */
create view stats.worn with (security_invoker = true) as
select o.key as slot, o.value #>> '{}' as item, count(*) as riders
from public.profiles p
join stats.counted c on c.user_id = p.user_id,
jsonb_each(case when jsonb_typeof(p.avatar -> 'outfit') = 'object' then p.avatar -> 'outfit' else '{}'::jsonb end) o
where jsonb_typeof(o.value) = 'string'
group by 1, 2
union all
select 'petHat', p.avatar ->> 'petHat', count(*)
from public.profiles p join stats.counted c on c.user_id = p.user_id
where jsonb_typeof(p.avatar -> 'petHat') = 'string'
group by 2
order by 1, 3 desc;

/** Dares each week between counted riders: what was sent, how they went, and how many riders sent and got them. */
create view stats.dares with (security_invoker = true) as
select
  date_trunc('week', d.sent_at)::date as week,
  d.item,
  d.status,
  count(*) as dares,
  count(*) filter (where d.double) as doubles,
  count(distinct d.sender) as senders,
  count(distinct d.rider) as riders_dared,
  sum(d.stake) as staked
from public.hogbucks_dares d
where d.sent_at > now() - interval '26 weeks'
  and exists (select 1 from stats.counted c where c.user_id = d.rider)
  and (d.sender is null or exists (select 1 from stats.counted c where c.user_id = d.sender))
group by 1, 2, 3
order by 1 desc, dares desc;

/** Watch-alongs each week: visits, watchers, how long they stayed, cheers. */
create view stats.watch with (security_invoker = true) as
select
  date_trunc('week', at)::date as week,
  count(*) filter (where name = 'watch.join') as joins,
  count(distinct user_id) filter (where name = 'watch.join') as watchers,
  round((percentile_cont(0.5) within group (order by case when jsonb_typeof(props -> 's') = 'number' then (props ->> 's')::numeric end)
    filter (where name = 'watch.left') / 60)::numeric, 1) as median_minutes,
  count(*) filter (where name = 'watch.cheer') as cheers,
  count(distinct user_id) filter (where name = 'watch.cheer') as cheerers
from stats.counted_events
where name in ('watch.join', 'watch.left', 'watch.cheer') and at > now() - interval '26 weeks'
group by 1
order by 1 desc;

/** Coaches: how many riders have each as their coach now (as their app said at its last opening, 30 days), and how many talk to it. */
create view stats.coaches with (security_invoker = true) as
with picked as (
  select distinct on (user_id) user_id, props ->> 'coach' as coach
  from stats.counted_events
  where name = 'app.open' and jsonb_typeof(props -> 'coach') = 'string' and at > now() - interval '30 days'
  order by user_id, at desc
),
talked as (
  select props ->> 'coach' as coach, count(distinct user_id) as riders, count(*) as messages
  from stats.counted_events
  where name = 'coach.chat' and jsonb_typeof(props -> 'coach') = 'string' and at > now() - interval '30 days'
  group by 1
)
select coalesce(p.coach, t.coach) as coach, coalesce(p.riders, 0) as riders, coalesce(t.riders, 0) as chatters_30d, coalesce(t.messages, 0) as messages_30d
from (select coach, count(*) as riders from picked group by coach) p
full join talked t on t.coach = p.coach
order by riders desc, messages_30d desc;

-- Who may call what --------------------------------------------------------------------------------------------------

revoke all on all tables in schema stats from public, anon, authenticated;
revoke execute on function stats.spend_kinds() from public, anon, authenticated;
revoke execute on function public.usage_default_on() from public, anon, authenticated;
revoke execute on function public.usage_counted(uuid) from public, anon, authenticated;
revoke execute on function public.usage_clean_props(jsonb) from public, anon, authenticated;
revoke execute on function public.usage_log(uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function public.usage_watch_left(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.usage_watch_guests() from public, anon, authenticated;
revoke execute on function public.usage_watch_cheers() from public, anon, authenticated;
revoke execute on function public.usage_track(text, text, text, jsonb) from public, anon;
revoke execute on function public.usage_on() from public, anon;
revoke execute on function public.usage_set(boolean) from public, anon;
grant execute on function public.usage_track(text, text, text, jsonb) to authenticated;
grant execute on function public.usage_on() to authenticated;
grant execute on function public.usage_set(boolean) to authenticated;
