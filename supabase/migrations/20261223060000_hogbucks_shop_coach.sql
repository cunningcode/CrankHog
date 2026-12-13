-- CrankHog Hogbucks (December 2026): the shop's coach and profile shelves.
-- Runs after *_hogbucks_shop.sql (the price list and what a rider owns).
--
-- - Flair: a title under the rider's name, a frame round their face, the way
--   their wave looks, and a gold name for 30 days. The rider wears a title, a
--   frame and a wave style they own (hogbucks_wear, hogbucks_flair); a gold
--   name is on while it runs. Friends and crew-mates see flair only through
--   the database: friends_now (every friend), crew_avatars (everyone in the
--   crew, with their avatar) and waves_since (whoever waved) carry it,
--   worked out by hogbucks_flair_of from what the rider owns now
--   (hogbucks_owned), never from anything their app wrote. A gold name shows
--   only until its time runs out; anything a report holds back shows none.
-- - Sticker packs: a pack's stickers (hogbucks_stickers) can be posted to a
--   smack board only by a rider who owns the pack (post_to_crew); everyone in
--   the crew sees them. The 22 stickers from before are everyone's.
-- - Bribe your coach (hogbucks_bribe): the coach takes 500 to skip today's
--   workout and tells every crew the rider is in, as an app line on the
--   smack board (kind `bribe`: which coach, what was skipped, the day; no
--   words of the rider's own). The rider's app takes the workout off the
--   calendar.
-- - Coach roast (hogbucks_roast): the rider's coach roasts a friend in the
--   middle of the friend's next ride, and the friend sees who paid. Only the
--   coach's id and the number of a canned line go (core/hogbucks/roasts.ts),
--   so nothing anyone typed reaches the friend. Friends only, never anyone
--   kept apart or banned, never from a rider a report holds back, never to a
--   friend whose Dares are Off or Pranks and gifts only (hogbucks_roast_mode,
--   kept in hogbucks_roast_prefs); three waiting for one friend at a time and
--   twenty a day; a week to play. The friend's app reads them
--   (hogbucks_roasts_waiting) and says when one has played
--   (hogbucks_roast_played). One that never plays (a week gone, unfriended,
--   blocked: a block or an unfriending drops them for good) is given back,
--   Hogbucks as kind `refund` or the roast bought in the shop it spent, by a
--   sweep when the sender sends again or their app asks after a sync
--   (hogbucks_roasts_back). The bribe goes once a day.
-- - The bribe and the roast are use items: each spends one the rider bought,
--   or buys one at the list price there and then (hogbucks_take_use), once
--   per tap (its key), with the shop's own refusals: never below zero, nothing
--   while the piggy bank is below zero or a deleted workout is owed for. The
--   hype man, the coach's outfits and rides are bought in the shop and used
--   on the rider's own device (hogbucks_use spends a hype man for one ride).
-- Run once over the schema; it can run again safely.

-- What a rider owns now ------------------------------------------------------------------------

/** Whether the rider owns `p_item` now: kept for good, a use left, or still running. */
create or replace function public.hogbucks_owns(p_user uuid, p_item text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_item is not null and exists (
    select 1 from public.hogbucks_owned o
    join public.hogbucks_prices p on p.item = o.item
    where o.user_id = p_user and o.item = p_item
      and case p.kind when 'use' then o.uses > 0 when 'timed' then o.until is not null and o.until > now() else true end
  )
$$;

-- Flair --------------------------------------------------------------------------------------

create table if not exists public.hogbucks_flair (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  title      text        references public.hogbucks_prices (item) check (title is null or title like 'title-%'),
  frame      text        references public.hogbucks_prices (item) check (frame is null or frame like 'frame-%'),
  wave       text        references public.hogbucks_prices (item) check (wave is null or wave like 'wave-%'),
  updated_at timestamptz not null default now()
);
alter table public.hogbucks_flair enable row level security;
revoke all on public.hogbucks_flair from public, anon, authenticated;

/**
 * What friends see of a rider's flair, from what they own now: the title, frame and wave style they wear, and when
 * their gold name runs out. Null when there's none.
 */
create or replace function public.hogbucks_flair_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select nullif(jsonb_strip_nulls(jsonb_build_object(
    'title', case when public.hogbucks_owns(p_user, f.title) then f.title end,
    'frame', case when public.hogbucks_owns(p_user, f.frame) then f.frame end,
    'wave', case when public.hogbucks_owns(p_user, f.wave) then f.wave end,
    'gold', (select to_char(o.until at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.hogbucks_owned o
             where o.user_id = p_user and o.item = 'gold-name' and o.until > now())
  )), '{}'::jsonb)
  from (select p_user as id) u
  left join public.hogbucks_flair f on f.user_id = u.id
$$;

/** A document friends read (an avatar), with the database's flair in it in place of anything the rider's app put there. */
create or replace function public.hogbucks_with_flair(p_doc jsonb, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when x.fl is not null then coalesce(p_doc - 'flair', '{}'::jsonb) || jsonb_build_object('flair', x.fl)
    when p_doc is null then null
    else p_doc - 'flair'
  end
  from (select public.hogbucks_flair_of(p_user) as fl) x
$$;

/** The rider's own flair as friends see it. */
create or replace function public.hogbucks_my_flair() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return public.hogbucks_flair_of(me);
end $$;

/**
 * Wears a title, a frame or a wave style the rider owns (`p_slot` title, frame or wave), or takes it off (`p_item`
 * null). Says what friends see now.
 */
create or replace function public.hogbucks_wear(p_slot text, p_item text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_slot is null or p_slot not in ('title', 'frame', 'wave') then
    raise exception 'Not something to wear.' using errcode = '22023';
  end if;
  if p_item is not null then
    if p_item not like p_slot || '-%' or not exists (select 1 from public.hogbucks_prices p where p.item = p_item) then
      raise exception 'That isn''t a %.', case p_slot when 'wave' then 'wave style' else p_slot end using errcode = '22023';
    end if;
    if not public.hogbucks_owns(me, p_item) then
      raise exception 'That isn''t yours yet. It''s in the shop.' using errcode = '22023';
    end if;
  end if;
  insert into public.hogbucks_flair (user_id) values (me) on conflict (user_id) do nothing;
  update public.hogbucks_flair set
    title = case when p_slot = 'title' then p_item else title end,
    frame = case when p_slot = 'frame' then p_item else frame end,
    wave = case when p_slot = 'wave' then p_item else wave end,
    updated_at = now()
  where user_id = me;
  return public.hogbucks_flair_of(me);
end $$;

-- Where friends see it ---------------------------------------------------------------------------

-- friends_now gains flair (dropped first: a new column in what it returns; older apps read the columns they know by
-- name). As before (*_watch_along.sql) otherwise.
drop function if exists public.friends_now();
create function public.friends_now()
returns table (user_id uuid, status text, riding_at timestamptz, hills jsonb, seen_at timestamptz, watch_open boolean, flair jsonb)
language sql stable security definer set search_path = '' as $$
  select p.user_id, case when h.hb then null else p.status end, p.riding_at, p.card -> 'hills', p.seen_at,
         p.watch_open and p.watch_key is not null,
         case when h.hb then null else public.hogbucks_flair_of(p.user_id) end
  from public.profiles p
  cross join lateral (select public.held_back('rider', p.user_id) as hb) h
  where p.user_id <> (select auth.uid()) and public.are_friends((select auth.uid()), p.user_id)
$$;

/** As before (*_crew_race_lists.sql), each avatar carrying its rider's flair; a rider a report holds back has neither. */
create or replace function public.crew_avatars(p_crew uuid)
returns table (user_id uuid, avatar jsonb)
language sql stable security definer set search_path = '' as $$
  select m.user_id,
         case when m.user_id <> (select auth.uid()) and public.held_back('rider', m.user_id) then null
              else public.hogbucks_with_flair(p.avatar, m.user_id) end
  from public.crew_members m
  join public.profiles p on p.user_id = m.user_id
  where m.crew_id = p_crew and m.status = 'member'
    and public.in_crew(p_crew, (select auth.uid())) and not public.is_banned((select auth.uid()))
    and not public.is_banned(m.user_id)
    and (m.user_id = (select auth.uid()) or not public.kept_apart((select auth.uid()), m.user_id))
$$;

/** As before (*_avatars_and_waves.sql), the sender's avatar carrying their flair (their wave style); none when held back. */
create or replace function public.waves_since(p_since timestamptz)
returns table (id uuid, from_user uuid, display_name text, avatar jsonb, back boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.id, w.from_user,
         case when public.held_back('rider', w.from_user) then 'Rider' else p.display_name end,
         case when public.held_back('rider', w.from_user) then p.avatar - 'flair' else public.hogbucks_with_flair(p.avatar, w.from_user) end,
         w.back, w.created_at
  from public.waves w
  join public.profiles p on p.user_id = w.from_user
  where w.to_user = (select auth.uid())
    -- to the millisecond, as the app keeps times: the newest one seen doesn't come back
    and date_trunc('milliseconds', w.created_at) > greatest(p_since, now() - interval '30 minutes')
    and public.are_friends(w.from_user, w.to_user)
  order by w.created_at
  limit 20
$$;

-- Sticker packs ----------------------------------------------------------------------------------

-- each pack's stickers (core/crew-race/stickers.ts): sticker ids are persisted keys
create table if not exists public.hogbucks_stickers (
  sticker text primary key check (sticker ~ '^[a-z][a-z-]{1,39}$'),
  item    text not null references public.hogbucks_prices (item)
);
alter table public.hogbucks_stickers enable row level security;
revoke all on public.hogbucks_stickers from public, anon, authenticated;

insert into public.hogbucks_stickers (sticker, item) values
  ('hog-coin', 'stickers-1'),
  ('piggy-bank', 'stickers-1'),
  ('boar-head', 'stickers-1'),
  ('lightning', 'stickers-1'),
  ('golden-toilet', 'stickers-1'),
  ('coin-fire', 'stickers-1')
on conflict (sticker) do update set item = excluded.item;

/**
 * As before (*_crew_races.sql): posts to the crew's smack board. A pack's sticker only from a rider who owns the pack;
 * the stickers everyone has, as ever.
 */
create or replace function public.post_to_crew(p_crew uuid, p_id uuid, p_body text, p_sticker text, p_picture boolean, p_mentions uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  post uuid := coalesce(p_id, gen_random_uuid());
begin
  if not public.in_crew(p_crew, me) then
    raise exception 'You''re not in that crew.';
  end if;
  if p_sticker is not null and exists (select 1 from public.hogbucks_stickers s where s.sticker = p_sticker and not public.hogbucks_owns(me, s.item)) then
    raise exception 'That sticker comes in a pack from the shop.' using errcode = '22023';
  end if;
  perform public.count_towards_limit(me, 'crew_post', 200);
  insert into public.crew_posts (id, crew_id, author, kind, body, sticker, picture, mentions)
    values (post, p_crew, me, 'post', nullif(trim(p_body), ''), p_sticker,
            case when p_picture then me::text || '/crew/' || post::text || '.jpg' end,
            coalesce((select array_agg(distinct u) from unnest(coalesce(p_mentions, '{}')) u
                        where u <> me and public.in_crew(p_crew, u) and not public.kept_apart(me, u)), '{}'));
  return post;
end $$;

-- Use items: spend one, or buy one there and then ---------------------------------------------

/**
 * Spends one of a use item the rider has, or buys one at the list price and spends it (kind `buy`, once for the
 * tap's key), with the shop's refusals. The caller holds the rider's lock and has checked the key is fresh.
 */
create or replace function public.hogbucks_take_use(p_user uuid, p_item text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.hogbucks_prices;
  bal bigint;
begin
  update public.hogbucks_owned set uses = uses - 1 where user_id = p_user and item = p_item and uses > 0;
  if found then
    insert into public.hogbucks_use_keys (user_id, key, item) values (p_user, p_key, p_item);
    return jsonb_build_object('paid', 0, 'balance', public.hogbucks_balance(p_user));
  end if;
  perform public.hogbucks_feed_hog(p_user);
  select * into p from public.hogbucks_prices where item = p_item and active;
  if not found or p.price is null or p.kind <> 'use' then
    raise exception 'That isn''t for sale.' using errcode = '22023';
  end if;
  bal := public.hogbucks_balance(p_user);
  if bal < 0 then
    raise exception 'You lost a dare. Earn it back before you buy anything.' using errcode = '22023';
  end if;
  if (select w.owed from public.hogbucks_wallets w where w.user_id = p_user) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off, then you can buy again.',
      to_char((select w.owed from public.hogbucks_wallets w where w.user_id = p_user), 'FM999,999,999') using errcode = '22023';
  end if;
  if bal < p.price then
    raise exception '% to go.', to_char(p.price - bal, 'FM999,999,999') using errcode = '22023';
  end if;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (p_user, 'buy', -p.price, 'buy:' || p_item || ':' || p_key, jsonb_build_object('item', p_item, 'price', p.price, 'used', true));
  insert into public.hogbucks_owned (user_id, item, uses) values (p_user, p_item, 0)
    on conflict (user_id, item) do update set bought_at = now();
  insert into public.hogbucks_use_keys (user_id, key, item) values (p_user, p_key, p_item);
  delete from public.hogbucks_use_keys where user_id = p_user and at < now() - interval '30 days';
  return jsonb_build_object('paid', p.price, 'balance', bal - p.price);
end $$;

-- Bribe your coach -----------------------------------------------------------------------------

-- the smack board's kinds gain `bribe`: every kind an earlier migration added stays (the bets' and the dares' lines
-- among them), whatever order they ran in, so this rebuilds the check from the kinds it already allows
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.crew_posts'::regclass and c.conname = 'crew_posts_kind_check'
    union select p.kind from public.crew_posts p
    union select unnest(array['post', 'joined', 'bet', 'took', 'result', 'bookie', 'square', 'bribe'])
  ) x;
  alter table public.crew_posts drop constraint if exists crew_posts_kind_check;
  execute format('alter table public.crew_posts add constraint crew_posts_kind_check check (kind in (%s))', kinds);
end $$;

/**
 * The coach takes a bribe to skip today's workout (`p_what`: what kind of workout it was, core/hogbucks/coach-shop.ts),
 * once per tap (`p_key`), and tells every crew the rider is in. `p_coach` is the coach's id, for the crew's app to name
 * them (a build without that coach says "Their coach"). Says what it cost, what's left and how many crews were told.
 */
create or replace function public.hogbucks_bribe(p_what text, p_coach text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  took jsonb;
  c uuid;
  n integer := 0;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a bribe.' using errcode = '22023';
  end if;
  if p_what is null or p_what not in ('intervals', 'endurance', 'recovery', 'long-ride', 'ftp-test', 'ride', 'run', 'swim', 'strength', 'workout') then
    raise exception 'Not something the coach can skip.' using errcode = '22023';
  end if;
  if p_coach is not null and p_coach !~ '^[a-z0-9-]{1,60}$' then
    raise exception 'Not a coach.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  -- this tap went through already: the coach took it then
  if exists (select 1 from public.hogbucks_use_keys k where k.user_id = me and k.key = p_key) then
    return jsonb_build_object('paid', 0, 'balance', public.hogbucks_balance(me), 'crews', 0, 'again', true);
  end if;
  -- one a day (UTC): a second would be charged with no line for the crew (crew_line keeps one each)
  if exists (select 1 from public.hogbucks_use_keys k where k.user_id = me and k.item = 'coach-bribe'
               and k.at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') then
    raise exception 'Your coach already took a bribe today.' using errcode = '22023';
  end if;
  took := public.hogbucks_take_use(me, 'coach-bribe', p_key);
  if not public.is_banned(me) then
    for c in select m.crew_id from public.crew_members m where m.user_id = me and m.status = 'member' loop
      perform public.crew_line(c, me, 'bribe', jsonb_strip_nulls(jsonb_build_object(
        'what', p_what, 'coach', p_coach, 'day', to_char(now() at time zone 'utc', 'YYYY-MM-DD'))));
      n := n + 1;
    end loop;
  end if;
  return took || jsonb_build_object('crews', n);
end $$;

-- Coach roast --------------------------------------------------------------------------------

create table if not exists public.hogbucks_roasts (
  id          uuid        primary key default gen_random_uuid(),
  from_user   uuid        not null references auth.users (id) on delete cascade,
  to_user     uuid        not null references auth.users (id) on delete cascade,
  -- the sender's coach, for the friend's app to name and draw (a build without it uses the friend's own)
  coach       text        check (coach is null or coach ~ '^[a-z0-9-]{1,60}$'),
  -- which canned line (core/hogbucks/roasts.ts): nothing anyone typed
  line        integer     not null check (line between 0 and 999),
  created_at  timestamptz not null default now(),
  played_at   timestamptz,
  check (from_user <> to_user)
);
-- what it cost (0: a roast bought in the shop was spent), and when it was dropped unplayed (a week gone, unfriended,
-- blocked, banned) and given back
alter table public.hogbucks_roasts add column if not exists paid integer not null default 0 check (paid >= 0);
alter table public.hogbucks_roasts add column if not exists dropped_at timestamptz;
alter table public.hogbucks_roasts add column if not exists refunded_at timestamptz;
create index if not exists hogbucks_roasts_to on public.hogbucks_roasts (to_user, created_at desc);
create index if not exists hogbucks_roasts_from on public.hogbucks_roasts (from_user, created_at desc);
alter table public.hogbucks_roasts enable row level security;
revoke all on public.hogbucks_roasts from public, anon, authenticated;

-- whether a rider takes roasts: their Dares (Settings → Community → Watching you ride) as their app last said, kept
-- for good (profiles.watch_dares is only kept while a room is open); none said yet is the default, After I wave
create table if not exists public.hogbucks_roast_prefs (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  mode       text        not null check (mode in ('off', 'pranks', 'wave', 'anytime')),
  updated_at timestamptz not null default now()
);
alter table public.hogbucks_roast_prefs enable row level security;
revoke all on public.hogbucks_roast_prefs from public, anon, authenticated;

-- a refund: an unplayed roast given back (kind `refund`), every kind an earlier migration added kept, whatever order
-- they ran in
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_ledger'::regclass and c.conname = 'hogbucks_ledger_kind_check'
    union select l.kind from public.hogbucks_ledger l
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip', 'refund'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);
end $$;

/** The rider's Dares, for the roasts they take (the app says it as it changes and after signing in). */
create or replace function public.hogbucks_roast_mode(p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('off', 'pranks', 'wave', 'anytime') then
    raise exception 'Not a mode.' using errcode = '22023';
  end if;
  insert into public.hogbucks_roast_prefs (user_id, mode) values (me, p_mode)
    on conflict (user_id) do update set mode = excluded.mode, updated_at = now();
end $$;

/**
 * Drops the rider's roasts that can't play any more (a week gone unplayed, or no longer friends, or the friend banned)
 * and gives back every dropped one not yet given back: the Hogbucks it cost (kind `refund`, paying off anything owed
 * first, as anything that comes in does), or the roast bought in the shop it spent. The caller holds the rider's lock.
 */
create or replace function public.hogbucks_roast_sweep(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.hogbucks_roasts;
begin
  update public.hogbucks_roasts x set dropped_at = now()
    where x.from_user = p_user and x.played_at is null and x.dropped_at is null
      and (x.created_at < now() - interval '7 days' or not public.are_friends(x.from_user, x.to_user) or public.is_banned(x.to_user));
  for r in select * from public.hogbucks_roasts x where x.from_user = p_user and x.dropped_at is not null and x.played_at is null and x.refunded_at is null loop
    if r.paid > 0 then
      insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
        values (p_user, 'refund', r.paid, 'refund:roast:' || r.id, jsonb_build_object('item', 'coach-roast', 'roast', r.id))
        on conflict (user_id, ref) do nothing;
      if found then
        perform public.hogbucks_pay_owed(p_user, r.paid, now(), 'refund:roast:' || r.id);
      end if;
    else
      insert into public.hogbucks_owned (user_id, item, uses) values (p_user, 'coach-roast', 1)
        on conflict (user_id, item) do update set uses = public.hogbucks_owned.uses + 1;
    end if;
    update public.hogbucks_roasts set refunded_at = now() where id = r.id;
  end loop;
  delete from public.hogbucks_roasts x
    where x.from_user = p_user and (x.played_at is not null or x.refunded_at is not null) and x.created_at < now() - interval '14 days';
end $$;

/**
 * Gives back the rider's roasts that can't play any more (hogbucks_roast_sweep); the app asks after each sync, as it
 * reads the shop. Says how many came back.
 */
create or replace function public.hogbucks_roasts_back() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  before integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  select count(*) into before from public.hogbucks_roasts x where x.from_user = me and x.refunded_at is not null;
  perform public.hogbucks_roast_sweep(me);
  return (select count(*) from public.hogbucks_roasts x where x.from_user = me and x.refunded_at is not null) - before;
end $$;

/** A block or an unfriending drops the roasts waiting between the two for good (an unblock never brings them back). */
create or replace function public.hogbucks_roasts_apart() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a uuid;
  b uuid;
begin
  if tg_table_name = 'blocks' then
    a := new.blocker;
    b := new.blocked;
  else
    a := old.requester;
    b := old.addressee;
  end if;
  update public.hogbucks_roasts set dropped_at = now()
    where played_at is null and dropped_at is null and ((from_user = a and to_user = b) or (from_user = b and to_user = a));
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists hogbucks_roasts_on_block on public.blocks;
create trigger hogbucks_roasts_on_block after insert on public.blocks for each row execute function public.hogbucks_roasts_apart();
drop trigger if exists hogbucks_roasts_on_unfriend on public.friendships;
create trigger hogbucks_roasts_on_unfriend after delete on public.friendships for each row execute function public.hogbucks_roasts_apart();

/**
 * The rider's coach roasts a friend in the middle of the friend's next ride, once per tap (`p_key`): one of the canned
 * lines (`p_line`) in the rider's coach's voice (`p_coach`). Friends only, never anyone kept apart, never while a
 * report holds the rider back (they'd be "Rider", unnamed), never a friend whose Dares are Off or Pranks and gifts only;
 * three waiting for one friend at a time and twenty a day. One that never plays comes back (hogbucks_roast_sweep).
 * Says what it cost and what's left.
 */
create or replace function public.hogbucks_roast(p_friend uuid, p_coach text, p_line integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  took jsonb;
  mode text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a roast.' using errcode = '22023';
  end if;
  if p_line is null or p_line < 0 or p_line > 999 then
    raise exception 'Not a line the coach knows.' using errcode = '22023';
  end if;
  if p_coach is not null and p_coach !~ '^[a-z0-9-]{1,60}$' then
    raise exception 'Not a coach.' using errcode = '22023';
  end if;
  if public.is_banned(me) then
    raise exception 'Your Community account was closed for breaking the Community terms.' using errcode = '22023';
  end if;
  if public.held_back('rider', me) then
    raise exception 'Your coach can''t roast anyone while a report about you is looked at.' using errcode = '22023';
  end if;
  if p_friend is null or p_friend = me or not public.are_friends(me, p_friend) or public.is_banned(p_friend) then
    raise exception 'Your coach only roasts your friends.' using errcode = '22023';
  end if;
  mode := coalesce((select x.mode from public.hogbucks_roast_prefs x where x.user_id = p_friend), (select pr.watch_dares from public.profiles pr where pr.user_id = p_friend));
  if mode in ('off', 'pranks') then
    raise exception 'They''ve turned dares off, and roasts with them.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  if exists (select 1 from public.hogbucks_use_keys k where k.user_id = me and k.key = p_key) then
    return jsonb_build_object('paid', 0, 'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  perform public.hogbucks_roast_sweep(me);
  if (select count(*) from public.hogbucks_roasts r where r.from_user = me and r.to_user = p_friend and r.played_at is null and r.dropped_at is null) >= 3 then
    raise exception 'Three roasts are already waiting for their next ride.' using errcode = '22023';
  end if;
  if (select count(*) from public.hogbucks_roasts r where r.from_user = me and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s a lot of roasting for one day. Try again tomorrow.' using errcode = '22023';
  end if;
  took := public.hogbucks_take_use(me, 'coach-roast', p_key);
  insert into public.hogbucks_roasts (from_user, to_user, coach, line, paid) values (me, p_friend, p_coach, p_line, (took ->> 'paid')::integer);
  return took;
end $$;

/**
 * Roasts waiting for this rider's next ride, oldest first, with who paid for each: only from friends, never from anyone
 * banned or held back by a report, never one dropped.
 */
create or replace function public.hogbucks_roasts_waiting()
returns table (id uuid, from_user uuid, display_name text, coach text, line integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
    select r.id, r.from_user, p.display_name, r.coach, r.line, r.created_at
    from public.hogbucks_roasts r
    join public.profiles p on p.user_id = r.from_user
    where r.to_user = me and r.played_at is null and r.dropped_at is null and r.created_at > now() - interval '7 days'
      and public.are_friends(r.from_user, me) and not public.is_banned(r.from_user) and not public.held_back('rider', r.from_user)
    order by r.created_at
    limit 5;
end $$;

-- (said nothing back before: a function can't change its result in place)
drop function if exists public.hogbucks_roast_played(uuid);

/** A roast has played on this rider's ride: true when it was still theirs to play (a waiting one from a friend). */
create function public.hogbucks_roast_played(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.hogbucks_roasts r set played_at = now()
    where r.id = p_id and r.to_user = me and r.played_at is null and r.dropped_at is null
      and r.created_at > now() - interval '7 days' and public.are_friends(r.from_user, me);
  return found;
end $$;

-- Who may call what ---------------------------------------------------------------------------

revoke execute on function public.hogbucks_owns(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_flair_of(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_with_flair(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_take_use(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_roast_sweep(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_roasts_apart() from public, anon, authenticated;
revoke execute on function public.hogbucks_roast_mode(text) from public, anon;
revoke execute on function public.hogbucks_roasts_back() from public, anon;
revoke execute on function public.hogbucks_my_flair() from public, anon;
revoke execute on function public.hogbucks_wear(text, text) from public, anon;
revoke execute on function public.friends_now() from public, anon;
revoke execute on function public.crew_avatars(uuid) from public, anon;
revoke execute on function public.waves_since(timestamptz) from public, anon;
revoke execute on function public.post_to_crew(uuid, uuid, text, text, boolean, uuid[]) from public, anon;
revoke execute on function public.hogbucks_bribe(text, text, text) from public, anon;
revoke execute on function public.hogbucks_roast(uuid, text, integer, text) from public, anon;
revoke execute on function public.hogbucks_roasts_waiting() from public, anon;
revoke execute on function public.hogbucks_roast_played(uuid) from public, anon;
grant execute on function public.hogbucks_my_flair() to authenticated;
grant execute on function public.hogbucks_wear(text, text) to authenticated;
grant execute on function public.friends_now() to authenticated;
grant execute on function public.crew_avatars(uuid) to authenticated;
grant execute on function public.waves_since(timestamptz) to authenticated;
grant execute on function public.post_to_crew(uuid, uuid, text, text, boolean, uuid[]) to authenticated;
grant execute on function public.hogbucks_bribe(text, text, text) to authenticated;
grant execute on function public.hogbucks_roast(uuid, text, integer, text) to authenticated;
grant execute on function public.hogbucks_roasts_waiting() to authenticated;
grant execute on function public.hogbucks_roast_played(uuid) to authenticated;
grant execute on function public.hogbucks_roast_mode(text) to authenticated;
grant execute on function public.hogbucks_roasts_back() to authenticated;
