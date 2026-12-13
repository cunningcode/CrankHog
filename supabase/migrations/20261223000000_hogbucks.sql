-- CrankHog Hogbucks (December 2026, Ray's design): an earned currency.
--
-- - Every workout pays Hogbucks for its minutes, more for the harder zones (the
--   rider's seven Friel heart-rate zones, 1 to 7 a minute; rides without heart
--   rate by Coggan power zones; anything else at the Zone 2 rate). The rider's
--   own device works out the seconds in each zone (core/hogbucks/earn.ts) and
--   asks for them to be paid (hogbucks_earn).
-- - Everything a device sends, and every record it points at, is the rider's
--   own writing, so the database bounds what it pays by what's physically
--   possible, whatever it's told:
--   - the workout is one of the rider's own synced records (a ride or an
--     activity, never a simulated ride), dated on or after their start, over
--     by now (a few minutes' give for clocks), at least a minute and no longer
--     than 36 hours, and paid for no more seconds than it was long (a minute's
--     rounding over is scaled back to its length, more is refused);
--   - time pays once: the part of a workout that overlaps time already paid
--     (another workout, from another device or app) pays nothing, and one
--     that's mostly overlap is the same workout twice (a twin), refused until
--     the other is taken back; so no day can pay more than 24 hours;
--   - no second pays above the zone the record's own maximum heart rate (or
--     power, against the ride's own FTP) reaches, and a workout with neither
--     heart rate nor power pays at most the Zone 2 rate;
--   - the top zones are capped as no body can hold more: Zone 5c at most 30
--     minutes a workout, Zones 5b and 5c together at most 40 % of it; seconds
--     past a cap pay at the zone below.
--   There's no daily earning cap (Ray's call: ultras count in full).
--   Fractions of a Hogbuck carry over to the next workout.
-- - Nobody earns for a workout from before their start: the later of when
--   Hogbucks began (hogbucks_config.epoch) and when their account was made.
--   No backpay and no welcome floor (Ray's call: everyone starts from zero).
--   A workout dated after the start pays whenever it arrives, so connecting
--   intervals.icu later still pays what was done since.
-- - The ledger is append-only: a balance is the sum of its rows. Rows from
--   minutes are `earned` and add up to the lifetime meter, which spending
--   never touches; everything else only moves the piggy bank.
-- - Deleting a workout (its record marked deleted) takes back what it paid,
--   through a trigger that never fails the rider's sync: from the meter in
--   full, and from the piggy bank too, but never below zero (Ray's rule: only a
--   lost dare goes negative). What the piggy bank couldn't give back is owed
--   (`owed`), and whatever comes in next (a workout, the FTP jackpot, the
--   hog's refund) pays it off before anything reaches the piggy bank, so
--   deleting a workout and adding it back (or a copy of it) never makes
--   Hogbucks out of nothing. A record restored under the same key
--   pays again under a new ref (`…#2`).
-- - The FTP jackpot (hogbucks_ftp): a test that raises the rider's FTP pays 10
--   for every watt past the highest yet, but only a test on a real, paid ride
--   of the same day, measured from that ride's own FTP before it, at most 30 W
--   or 10 % a test (whichever is more), never past 600 W; and it's taken back
--   with the ride.
-- - The hungry hog (Ray's rule): after 14 days with no workout it eats 1, then
--   2, 4, 8… a day, until a day's bite is 1 % of what the piggy bank held when
--   it woke, then 1 % a day, stopping once it has eaten half of that. A
--   workout puts it back to sleep, and one that turns up later, dated before
--   it woke, gives back what it ate since. Worked out when the rider's wallet
--   is read (hogbucks_me), so no schedule is needed.
-- - Tables are read and written only through these security-definer
--   functions. A rider reads only their own piggy bank. Friends see the meter
--   (hogbucks_card), never the balance, and only while the rider shares rides,
--   shows their awards and totals, shows heart rate (the card says `meter`:
--   minutes beside the meter would give the effort away) and isn't held back.
-- Run once over the schema; it can run again safely.

create table if not exists public.hogbucks_config (
  id            boolean     primary key default true check (id),
  -- when Hogbucks began: nobody earns for a workout from before it
  epoch         timestamptz not null default now(),
  -- Hogbucks a minute in each of the seven zones
  rates         integer[]   not null default '{1,2,3,4,5,6,7}' check (array_length(rates, 1) = 7),
  -- Hogbucks for each watt an FTP test adds past the rider's highest
  ftp_per_watt  integer     not null default 10 check (ftp_per_watt >= 0)
);
insert into public.hogbucks_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.hogbucks_wallets (
  user_id      uuid        primary key references auth.users (id) on delete cascade,
  -- the later of the epoch and when the account was made
  started_at   timestamptz not null,
  -- thousandths of a Hogbuck not yet paid, carried to the next workout
  carry_milli  integer     not null default 0 check (carry_milli between 0 and 999),
  -- what a deleted workout took back that the piggy bank didn't have: the next workouts pay it off first
  owed         integer     not null default 0 check (owed >= 0),
  -- the highest FTP the jackpot has paid up to
  ftp_paid_w   integer,
  -- the hungry hog: the day it woke and what the piggy bank held then
  hungry_from  date,
  hungry_base  integer
);
alter table public.hogbucks_wallets add column if not exists owed integer not null default 0 check (owed >= 0);

create table if not exists public.hogbucks_ledger (
  id       bigint      generated always as identity primary key,
  user_id  uuid        not null references auth.users (id) on delete cascade,
  at       timestamptz not null default now(),
  kind     text        not null,
  amount   integer     not null,
  -- counts in the lifetime meter (minutes trained, never spending)
  earned   boolean     not null default false,
  -- the day the workout was, for this year's number and the hungry hog
  dated    timestamptz,
  -- the time a paid workout covered (earn rows only): time pays once
  span     tstzrange,
  -- what it's for, so each thing happens once: workout:<kind>:<key>[#n], clawback:…, floor:…, repay:…, ftp:<key>, hungry:<day>, fed:<day>
  ref      text        not null check (char_length(ref) between 1 and 1200),
  detail   jsonb       check (detail is null or octet_length(detail::text) <= 4096),
  unique (user_id, ref)
);
-- rebuilt as what it already allows, the kinds already in use, and this migration's own, so a re-run never drops a later migration's kinds
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_ledger'::regclass and c.conname = 'hogbucks_ledger_kind_check'
    union select l.kind from public.hogbucks_ledger l
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);
end
$$;

create index if not exists hogbucks_ledger_user on public.hogbucks_ledger (user_id, id desc);
create index if not exists hogbucks_ledger_earned on public.hogbucks_ledger (user_id, dated) where kind = 'earn';

alter table public.hogbucks_config enable row level security;
alter table public.hogbucks_wallets enable row level security;
alter table public.hogbucks_ledger enable row level security;
revoke all on public.hogbucks_config from public, anon, authenticated;
revoke all on public.hogbucks_wallets from public, anon, authenticated;
revoke all on public.hogbucks_ledger from public, anon, authenticated;

-- The wallet ----------------------------------------------------------------------------------

-- (drafts of this file had other shapes for these; a function can't change its result in place)
drop function if exists public.hogbucks_balance(uuid);
drop function if exists public.hogbucks_paid_refs(timestamptz);

/** The rider's wallet, made the first time it's asked for. */
create or replace function public.hogbucks_wallet(p_user uuid) returns public.hogbucks_wallets
language plpgsql security definer set search_path = '' as $$
declare
  w public.hogbucks_wallets;
begin
  select * into w from public.hogbucks_wallets where user_id = p_user;
  if found then
    return w;
  end if;
  insert into public.hogbucks_wallets (user_id, started_at)
    select p_user, greatest((select c.epoch from public.hogbucks_config c), coalesce(u.created_at, now()))
      from auth.users u where u.id = p_user
    on conflict (user_id) do nothing;
  select * into w from public.hogbucks_wallets where user_id = p_user;
  return w;
end $$;

create or replace function public.hogbucks_balance(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user
$$;

/** Whether a paid workout's row has been taken back since (its record deleted). */
create or replace function public.hogbucks_taken_back(p_user uuid, p_ref text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hogbucks_ledger c where c.user_id = p_user and c.ref = 'clawback:' || p_ref)
$$;

/**
 * Pays off what the rider owes from `p_amount` coming in (under `p_ref`): what's withheld goes back as a `repay` row
 * and comes off `owed`. Returns what was withheld. The caller holds the rider's lock.
 */
create or replace function public.hogbucks_pay_owed(p_user uuid, p_amount integer, p_dated timestamptz, p_ref text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  withheld integer;
begin
  select least(w.owed, greatest(p_amount, 0)) into withheld from public.hogbucks_wallets w where w.user_id = p_user;
  if coalesce(withheld, 0) <= 0 then
    return 0;
  end if;
  -- the row first: what's owed comes down only for a repayment that went in (one under the same ref already did)
  insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref)
    values (p_user, 'repay', -withheld, p_dated, 'repay:' || p_ref)
    on conflict (user_id, ref) do nothing;
  if not found then
    return 0;
  end if;
  update public.hogbucks_wallets set owed = owed - withheld where user_id = p_user;
  return withheld;
end $$;

/** The day of the rider's latest paid workout, or their start when they have none. */
create or replace function public.hogbucks_last_workout(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select max(l.dated) from public.hogbucks_ledger l
      where l.user_id = p_user and l.kind = 'earn' and not public.hogbucks_taken_back(p_user, l.ref)),
    (select w.started_at from public.hogbucks_wallets w where w.user_id = p_user)
  )::date
$$;

/**
 * The hungry hog, brought up to today. It wakes on the 15th day after the last workout, with what the piggy bank
 * held then as its base, and eats 1, 2, 4… a day up to 1 % of the base, then 1 % a day, until it has eaten half.
 */
create or replace function public.hogbucks_feed_hog(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.hogbucks_wallets;
  wake date;
  today date := (now() at time zone 'utc')::date;
  d date;
  n integer;
  base integer;
  step integer;
  bite bigint;
  eaten bigint;
  bal bigint;
begin
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user::text));
  w := public.hogbucks_wallet(p_user);
  wake := public.hogbucks_last_workout(p_user) + 15;
  if wake > today then
    -- awake no longer: a workout put it back to sleep
    if w.hungry_from is not null then
      update public.hogbucks_wallets set hungry_from = null, hungry_base = null where user_id = p_user;
    end if;
    return;
  end if;
  if w.hungry_from is distinct from wake then
    -- it wakes now, and remembers what the piggy bank held as it did
    base := least(greatest(public.hogbucks_balance(p_user), 0), 2000000000)::integer;
    update public.hogbucks_wallets set hungry_from = wake, hungry_base = base where user_id = p_user;
  else
    base := coalesce(w.hungry_base, 0);
  end if;
  if base <= 0 then
    return;
  end if;
  step := greatest(1, round(base * 0.01)::integer);
  eaten := coalesce((select -sum(l.amount::bigint) from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind = 'hungry' and l.dated::date >= wake), 0);
  d := greatest(wake, coalesce((select max(l.dated)::date + 1 from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind = 'hungry' and l.dated::date >= wake), wake));
  while d <= today loop
    n := d - wake;
    bite := least(case when n >= 30 then step else least(power(2, n)::integer, step) end, base / 2 - eaten);
    bal := public.hogbucks_balance(p_user);
    bite := least(bite, bal);
    exit when bite <= 0;
    insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref, detail)
      values (p_user, 'hungry', -bite::integer, d::timestamptz, 'hungry:' || d, jsonb_build_object('base', base))
      on conflict (user_id, ref) do nothing;
    eaten := eaten + bite;
    d := d + 1;
  end loop;
end $$;

/** Gives back what the hungry hog ate after a workout that has just turned up: days it shouldn't have been awake. */
create or replace function public.hogbucks_unfeed_hog(p_user uuid, p_dated timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select l.amount, l.dated from public.hogbucks_ledger l
      where l.user_id = p_user and l.kind = 'hungry' and l.dated::date < p_dated::date + 15 and l.dated::date > p_dated::date
        and not exists (select 1 from public.hogbucks_ledger f where f.user_id = p_user and f.ref = 'fed:' || l.dated::date)
  loop
    insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref)
      values (p_user, 'fed', -r.amount, r.dated, 'fed:' || r.dated::date)
      on conflict (user_id, ref) do nothing;
    -- what's owed comes out of it first, as from a workout
    perform public.hogbucks_pay_owed(p_user, -r.amount, r.dated, 'fed:' || r.dated::date);
  end loop;
end $$;

/**
 * The rider's own Hogbucks: the piggy bank, the lifetime meter, this year's, the start, what's owed, the hog, and the
 * rates. With `p_feed` (the default) the hungry hog has its meal first; the earn pass reads without it, pays, then
 * reads with it, so a workout that has just come in is paid before the hog decides it's hungry.
 */
create or replace function public.hogbucks_me(p_feed boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.hogbucks_wallets;
  c public.hogbucks_config;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if coalesce(p_feed, true) then
    perform public.hogbucks_feed_hog(me);
  end if;
  w := public.hogbucks_wallet(me);
  select * into c from public.hogbucks_config;
  return jsonb_build_object(
    'started_at', w.started_at,
    'balance', public.hogbucks_balance(me),
    'earned', (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = me and l.earned),
    'earned_year', (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l
      where l.user_id = me and l.earned and l.dated >= date_trunc('year', now() at time zone 'utc') at time zone 'utc'),
    'owed', w.owed,
    'last_workout', public.hogbucks_last_workout(me),
    'hungry_from', w.hungry_from,
    'hungry_base', w.hungry_base,
    'carry_milli', w.carry_milli,
    'ftp_paid_w', w.ftp_paid_w,
    'rates', to_jsonb(c.rates),
    'ftp_per_watt', c.ftp_per_watt
  );
end $$;

/** The piggy bank's list, newest first, a page at a time (rows older than `p_before`, when given). */
create or replace function public.hogbucks_ledger_page(p_before bigint default null, p_limit integer default 50)
returns table (id bigint, at timestamptz, kind text, amount integer, earned boolean, dated timestamptz, ref text, detail jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
    select l.id, l.at, l.kind, l.amount, l.earned, l.dated, l.ref, l.detail
      from public.hogbucks_ledger l
      where l.user_id = me and (p_before is null or l.id < p_before)
      order by l.id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

/**
 * The workouts paid since `p_since`, each as its base ref (workout:<kind>:<key>) and whether it stands ('paid') or
 * was taken back ('back'): the device asks for what's left, and asks again for one taken back and restored.
 */
create or replace function public.hogbucks_paid_refs(p_since timestamptz)
returns table (ref text, status text)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
    select split_part(l.ref, '#', 1), case when bool_or(not public.hogbucks_taken_back(me, l.ref)) then 'paid' else 'back' end
      from public.hogbucks_ledger l
      where l.user_id = me and l.kind = 'earn' and l.dated >= p_since
      group by split_part(l.ref, '#', 1);
end $$;

-- Earning -------------------------------------------------------------------------------------

/** Friel's zone (1–7) of a heart rate against an LTHR, as core/metrics/zones.ts has them. */
create or replace function public.hogbucks_hr_zone(p_bpm numeric, p_lthr numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when p_bpm is null or p_lthr is null or p_lthr <= 0 then 0
    when p_bpm / p_lthr < 0.81 then 1 when p_bpm / p_lthr < 0.90 then 2 when p_bpm / p_lthr < 0.94 then 3
    when p_bpm / p_lthr < 1.00 then 4 when p_bpm / p_lthr < 1.03 then 5 when p_bpm / p_lthr < 1.07 then 6 else 7 end
$$;

/** Coggan's power zone (1–7) of watts against an FTP. */
create or replace function public.hogbucks_power_zone(p_w numeric, p_ftp numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when p_w is null or p_ftp is null or p_ftp <= 0 then 0
    when p_w / p_ftp < 0.56 then 1 when p_w / p_ftp < 0.76 then 2 when p_w / p_ftp < 0.91 then 3
    when p_w / p_ftp < 1.06 then 4 when p_w / p_ftp < 1.21 then 5 when p_w / p_ftp < 1.51 then 6 else 7 end
$$;

/** A number from a record's JSON, or null when it isn't one. */
create or replace function public.hogbucks_num(p jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end
$$;

/**
 * Pays a workout for its seconds in each of the seven zones. `p_kind` is the cloud record's kind ('db:rides' or
 * 'db:activities'), `p_key` its key, `p_lthr` the LTHR the device worked the zones out with. Says what it paid (and
 * what of it went to what's owed), or why it paid nothing: { paid, kept, ref } or { paid: 0, reason } with reason
 * 'paid' (already), 'before' (the start), 'early' (not over yet, by the database's clock), 'twin' (with the other's
 * ref), 'gone', 'simulated', 'empty' (no moving time), 'short' (under a minute) or 'long' (over 36 hours).
 */
create or replace function public.hogbucks_earn(p_kind text, p_key text, p_zone_s integer[], p_basis text default null, p_lthr integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.hogbucks_wallets;
  c public.hogbucks_config;
  rec jsonb;
  base_ref text := 'workout:' || p_kind || ':' || p_key;
  v_ref text;
  tries integer;
  start_ms numeric;
  moving numeric;
  started timestamptz;
  ending timestamptz;
  covered numeric;
  twin text;
  factor numeric;
  total numeric := 0;
  z numeric[] := array[0, 0, 0, 0, 0, 0, 0];
  top integer := 0;
  max_hr numeric;
  avg_hr numeric;
  watts numeric;
  ftp numeric;
  excess numeric;
  adjusted boolean := false;
  milli numeric := 0;
  carry integer;
  paid integer;
  withheld integer;
  i integer;
  snap jsonb;
  p1200 numeric;
  max_w numeric;
  kj numeric;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_kind not in ('db:rides', 'db:activities') or p_key is null or char_length(p_key) not between 1 and 200 or position('#' in p_key) > 0 then
    raise exception 'Not a workout.' using errcode = '22023';
  end if;
  if p_zone_s is null or array_length(p_zone_s, 1) is distinct from 7 then
    raise exception 'Seven zones, please.' using errcode = '22023';
  end if;
  if p_basis is not null and p_basis !~ '^[a-z][a-z0-9-]{0,23}$' then
    raise exception 'Not a basis.' using errcode = '22023';
  end if;
  for i in 1..7 loop
    if p_zone_s[i] is null or p_zone_s[i] < 0 then
      raise exception 'Not a time in a zone.' using errcode = '22023';
    end if;
    z[i] := p_zone_s[i];
    total := total + p_zone_s[i];
  end loop;

  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  w := public.hogbucks_wallet(me);
  select * into c from public.hogbucks_config;

  -- once ever, unless taken back since (a restored record pays again under the next ref)
  select count(*) into tries from public.hogbucks_ledger l where l.user_id = me and l.kind = 'earn' and split_part(l.ref, '#', 1) = base_ref;
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'earn' and split_part(l.ref, '#', 1) = base_ref and not public.hogbucks_taken_back(me, l.ref)) then
    return jsonb_build_object('paid', 0, 'reason', 'paid', 'ref', base_ref);
  end if;
  v_ref := case when tries = 0 then base_ref else base_ref || '#' || (tries + 1) end;

  select r.data into rec from public.records r
    where r.user_id = me and r.scope = 'data' and r.kind = p_kind and r.key = p_key and not r.deleted;
  if rec is null then
    return jsonb_build_object('paid', 0, 'reason', 'gone', 'ref', base_ref);
  end if;
  if coalesce(rec ->> 'simulated', 'false') = 'true' then
    return jsonb_build_object('paid', 0, 'reason', 'simulated', 'ref', base_ref);
  end if;
  start_ms := public.hogbucks_num(rec -> 'startedAt');
  moving := public.hogbucks_num(rec -> 'movingS');
  if start_ms is null or moving is null then
    return jsonb_build_object('paid', 0, 'reason', 'gone', 'ref', base_ref);
  end if;
  if moving <= 0 then
    return jsonb_build_object('paid', 0, 'reason', 'empty', 'ref', base_ref);
  end if;
  -- under a minute: the minute's rounding allowance would be most of it
  if moving < 60 then
    return jsonb_build_object('paid', 0, 'reason', 'short', 'ref', base_ref);
  end if;
  if moving > 36 * 3600 then
    return jsonb_build_object('paid', 0, 'reason', 'long', 'ref', base_ref);
  end if;
  started := to_timestamp(start_ms / 1000.0);
  ending := started + make_interval(secs => moving);
  if started < w.started_at then
    return jsonb_build_object('paid', 0, 'reason', 'before', 'ref', base_ref);
  end if;
  -- over by now, with five minutes' give for a device clock that runs ahead
  if ending > now() + interval '5 minutes' then
    return jsonb_build_object('paid', 0, 'reason', 'early', 'ref', base_ref);
  end if;
  -- a minute's give for rounding is scaled back to the workout's length (never paid); more than that is refused
  if total > moving + 60 then
    raise exception 'More time in zones than the workout was long.' using errcode = '22023';
  end if;
  if total > moving then
    adjusted := true;
    -- `factor` holds the claimed total while each zone comes down by the one fraction moving / claimed
    factor := total;
    total := 0;
    for i in 1..7 loop
      z[i] := floor(z[i] * moving / factor);
      total := total + z[i];
    end loop;
  end if;

  -- time pays once: what overlaps time already paid pays nothing, and mostly overlap is a twin
  select coalesce(sum(extract(epoch from (least(upper(l.span), ending) - greatest(lower(l.span), started)))), 0),
         (array_agg(split_part(l.ref, '#', 1) order by upper(l.span) - lower(l.span) desc))[1]
    into covered, twin
    from public.hogbucks_ledger l
    where l.user_id = me and l.kind = 'earn' and l.span && tstzrange(started, ending) and not public.hogbucks_taken_back(me, l.ref);
  if covered > 0.5 * moving then
    return jsonb_build_object('paid', 0, 'reason', 'twin', 'ref', base_ref, 'twin', twin);
  end if;
  factor := greatest(0, 1 - covered / moving);
  if total > 0 and factor < 1 then
    adjusted := true;
    total := 0;
    for i in 1..7 loop
      -- one fraction, not a factor worked out first: 3,600 s of which 3,000 uncovered is exactly 3,000
      z[i] := floor(z[i] * (moving - covered) / moving);
      total := total + z[i];
    end loop;
  end if;

  -- no second above the zone the record itself reaches; Zone 2 at most with neither heart rate nor power
  max_hr := coalesce(public.hogbucks_num(rec -> 'maxHr'), public.hogbucks_num(rec -> 'avgHr'));
  avg_hr := public.hogbucks_num(rec -> 'avgHr');
  if p_kind = 'db:rides' then
    watts := public.hogbucks_num(rec -> 'maxPower');
    ftp := public.hogbucks_num(rec #> '{athlete,ftpW}');
  else
    watts := coalesce(public.hogbucks_num(rec -> 'npW'), public.hogbucks_num(rec -> 'avgW')) * 1.5;
    ftp := null;
  end if;
  if coalesce(max_hr, 0) > 0 then
    top := greatest(top, public.hogbucks_hr_zone(max_hr, least(greatest(coalesce(p_lthr, 165), 100), 220)));
  end if;
  if coalesce(watts, 0) > 0 then
    -- an activity's power has no FTP with it: its normalized watts half again stand in for the hardest it went
    top := greatest(top, case when ftp is not null then public.hogbucks_power_zone(watts, ftp) else 5 end);
  end if;
  if top = 0 then
    top := 2;
  end if;
  for i in (top + 1)..7 loop
    if z[i] > 0 then
      adjusted := true;
      z[top] := z[top] + z[i];
      z[i] := 0;
    end if;
  end loop;
  -- what no body holds: Zone 5c at most 30 minutes, Zones 5b and 5c together at most 40 % of the workout
  if z[7] > 1800 then
    adjusted := true;
    z[6] := z[6] + z[7] - 1800;
    z[7] := 1800;
  end if;
  excess := z[6] + z[7] - 0.4 * total;
  if excess > 0 then
    adjusted := true;
    if z[6] >= excess then
      z[6] := z[6] - excess;
    else
      z[7] := z[7] - (excess - z[6]);
      z[6] := 0;
    end if;
    z[5] := z[5] + excess;
  end if;

  for i in 1..7 loop
    milli := milli + z[i] * c.rates[i] * 1000 / 60;
  end loop;

  -- what the bets PR measures (*_hogbucks_bets.sql), kept from this very record as it's paid, each bounded: the record
  -- is the rider's to rewrite afterwards, so a bet never reads it again. The best 20 minutes never over the ride's own
  -- maximum or 600 W (and only on a ride that long), the work its share for the time paid, never over 600 W for it
  -- (least() passes over a null, so every missing number is kept missing by hand: unmeasured, never the bound)
  if p_kind = 'db:rides' then
    max_w := public.hogbucks_num(rec -> 'maxPower');
    max_w := case when max_w > 0 then least(max_w, 3000) end;
    select max(public.hogbucks_num(m -> 'watts')) into p1200
      from jsonb_array_elements(case when jsonb_typeof(rec -> 'mmp') = 'array' then rec -> 'mmp' else '[]'::jsonb end) m
      where public.hogbucks_num(m -> 'durationS') = 1200;
    p1200 := case when p1200 > 0 and moving >= 1200 and max_w > 0 then least(p1200, max_w, 600) end;
    kj := public.hogbucks_num(rec -> 'kj');
  else
    kj := public.hogbucks_num(rec -> 'avgW') * moving / 1000.0;
  end if;
  -- the work counts only for the time paid (what overlaps time already paid counts once, there): its share of the
  -- ride, and never over 600 W for those seconds
  kj := case when kj >= 0 then least(kj * factor, 0.6 * greatest(moving - covered, 0)) end;
  snap := jsonb_strip_nulls(jsonb_build_object(
    'ride', p_kind = 'db:rides' or coalesce(rec ->> 'group', '') = 'ride',
    'outdoor', case when p_kind = 'db:activities' then coalesce(rec ->> 'indoor', 'true') = 'false' end,
    'p1200', round(p1200),
    'max_w', round(max_w),
    'kj', round(kj),
    'avg_hr', case when public.hogbucks_num(rec -> 'avgHr') > 0 then round(least(public.hogbucks_num(rec -> 'avgHr'), 250)) end,
    'avg_w', case when p_kind = 'db:activities' and public.hogbucks_num(rec -> 'avgW') > 0 then round(least(public.hogbucks_num(rec -> 'avgW'), 600)) end));
  carry := w.carry_milli + floor(milli)::integer;
  paid := carry / 1000;
  update public.hogbucks_wallets set carry_milli = carry % 1000 where user_id = me;
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, span, ref, detail)
    values (me, 'earn', paid, true, started, tstzrange(started, ending), v_ref,
      jsonb_build_object('zone_s', to_jsonb(p_zone_s), 'paid_s', to_jsonb(array(select round(x) from unnest(z) x)), 'basis', p_basis,
        'lthr', p_lthr, 'rates', to_jsonb(c.rates), 'adjusted', adjusted, 'snap', snap));
  withheld := public.hogbucks_pay_owed(me, paid, started, v_ref);
  perform public.hogbucks_unfeed_hog(me, started);
  return jsonb_build_object('paid', paid, 'kept', paid - withheld, 'ref', v_ref, 'adjusted', adjusted);
end $$;

/**
 * Takes back what a deleted workout paid: the meter loses all of it, and the piggy bank too, down to zero but never
 * below (where it was already below zero, it stays where it was). What it couldn't give back is owed, and the next
 * workouts pay it off. A deleted ride takes its FTP jackpot back the same way.
 */
create or replace function public.hogbucks_clawback(p_user uuid, p_kind text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.hogbucks_ledger;
  bal bigint;
  short integer;
begin
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user::text));
  for e in
    select * from public.hogbucks_ledger l
      where l.user_id = p_user and l.amount > 0
        and ((l.kind = 'earn' and split_part(l.ref, '#', 1) = 'workout:' || p_kind || ':' || p_key)
          or (p_kind = 'db:rides' and l.kind = 'ftp' and l.detail ->> 'ride' = p_key))
        and not public.hogbucks_taken_back(p_user, l.ref)
  loop
    bal := public.hogbucks_balance(p_user);
    insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, ref)
      values (p_user, 'clawback', -e.amount, e.kind = 'earn', e.dated, 'clawback:' || e.ref);
    short := greatest(0, e.amount - greatest(bal, 0))::integer;
    if short > 0 then
      insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref)
        values (p_user, 'floor', short, e.dated, 'floor:' || e.ref);
      update public.hogbucks_wallets set owed = owed + short where user_id = p_user;
    end if;
  end loop;
end $$;

/** After a record is marked deleted: take back what it paid. It never fails the rider's sync. */
create or replace function public.hogbucks_records_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.hogbucks_clawback(new.user_id, new.kind, new.key);
  exception when others then
    raise warning 'hogbucks clawback for % % failed: %', new.kind, new.key, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists hogbucks_clawback on public.records;
create trigger hogbucks_clawback after update of deleted on public.records
  for each row when (new.deleted and not old.deleted and new.kind in ('db:rides', 'db:activities'))
  execute function public.hogbucks_records_after_delete();

/**
 * The FTP jackpot for an FTP test (`p_key`, its ftpHistory record). Only a test (source test-…) on a real ride
 * (`rideId`: the rider's own, not simulated, already paid, on the same day), with the FTP the ride itself recorded
 * (its ftpTest), at most 600 W. It pays ftp_per_watt for each watt past the highest yet, measured from the ride's own
 * FTP before it, at most 30 W or 10 % (whichever is more) a test; the mark moves up by what was paid.
 */
create or replace function public.hogbucks_ftp(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.hogbucks_wallets;
  c public.hogbucks_config;
  rec jsonb;
  ride jsonb;
  ride_key text;
  watts integer;
  at_ms numeric;
  ride_ms numeric;
  before_w integer;
  tested numeric;
  mark integer;
  gain integer;
  paid integer := 0;
  v_ref text := 'ftp:' || p_key;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or char_length(p_key) not between 1 and 200 then
    raise exception 'Not an FTP.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  w := public.hogbucks_wallet(me);
  select * into c from public.hogbucks_config;
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.ref = v_ref) then
    return jsonb_build_object('paid', 0, 'reason', 'paid');
  end if;
  select r.data into rec from public.records r
    where r.user_id = me and r.scope = 'data' and r.kind = 'db:ftpHistory' and r.key = p_key and not r.deleted;
  if rec is null then
    return jsonb_build_object('paid', 0, 'reason', 'gone');
  end if;
  watts := round(public.hogbucks_num(rec -> 'ftpW'))::integer;
  at_ms := public.hogbucks_num(rec -> 'date');
  ride_key := rec ->> 'rideId';
  if watts is null or at_ms is null or coalesce(rec ->> 'source', '') not like 'test-%' or ride_key is null then
    return jsonb_build_object('paid', 0, 'reason', 'not-a-test');
  end if;
  if watts > 600 then
    return jsonb_build_object('paid', 0, 'reason', 'not-a-test');
  end if;
  select r.data into ride from public.records r
    where r.user_id = me and r.scope = 'data' and r.kind = 'db:rides' and r.key = ride_key and not r.deleted;
  ride_ms := public.hogbucks_num(ride -> 'startedAt');
  if ride is null or coalesce(ride ->> 'simulated', 'false') = 'true' or ride_ms is null or abs(ride_ms - at_ms) > 36 * 3600 * 1000 then
    return jsonb_build_object('paid', 0, 'reason', 'not-a-test');
  end if;
  tested := public.hogbucks_num(ride #> '{ftpTest,ftpW}');
  if tested is not null and abs(tested - watts) > 1 then
    return jsonb_build_object('paid', 0, 'reason', 'not-a-test');
  end if;
  if to_timestamp(ride_ms / 1000.0) < w.started_at then
    return jsonb_build_object('paid', 0, 'reason', 'before');
  end if;
  -- the test's ride must have been paid (and not taken back): the jackpot never comes before the ride's own pay
  if not exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'earn' and split_part(l.ref, '#', 1) = 'workout:db:rides:' || ride_key and not public.hogbucks_taken_back(me, l.ref)) then
    return jsonb_build_object('paid', 0, 'reason', 'unpaid');
  end if;
  before_w := round(public.hogbucks_num(ride #> '{athlete,ftpW}'))::integer;
  mark := greatest(coalesce(w.ftp_paid_w, 0), coalesce(before_w, watts));
  gain := least(greatest(watts - mark, 0), greatest(30, ceil(mark * 0.1)::integer));
  paid := gain * c.ftp_per_watt;
  update public.hogbucks_wallets set ftp_paid_w = mark + gain where user_id = me;
  insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref, detail)
    values (me, 'ftp', paid, to_timestamp(ride_ms / 1000.0), v_ref, jsonb_build_object('from', mark, 'to', mark + gain, 'tested', watts, 'ride', ride_key));
  -- what's owed comes out of it first, as from a workout
  perform public.hogbucks_pay_owed(me, paid, to_timestamp(ride_ms / 1000.0), v_ref);
  return jsonb_build_object('paid', paid, 'from', mark, 'to', mark + gain);
end $$;

-- What friends see ----------------------------------------------------------------------------

/**
 * A friend's lifetime meter and this year's, for their profile: never the piggy bank, and only while they share rides
 * with friends, show their awards and totals (a card), let the card show the meter (it says `meter` only while they
 * share heart rate: the meter beside their minutes would give their effort away), and aren't held back by a report.
 * The month they started earning, not the day (the day is when their account was made).
 */
create or replace function public.hogbucks_card(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.hogbucks_wallets;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if me <> p_user and not (
    public.shares_rides(p_user)
    and exists (select 1 from public.profiles p where p.user_id = p_user and p.card is not null and coalesce(p.card ->> 'meter', 'false') = 'true')
    and not public.held_back('rider', p_user)
  ) then
    return null;
  end if;
  select * into w from public.hogbucks_wallets where user_id = p_user;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'started_month', to_char(w.started_at at time zone 'utc', 'YYYY-MM'),
    'earned', (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user and l.earned),
    'earned_year', (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l
      where l.user_id = p_user and l.earned and l.dated >= date_trunc('year', now() at time zone 'utc') at time zone 'utc')
  );
end $$;

-- Who may call what ---------------------------------------------------------------------------

drop function if exists public.hogbucks_me();
drop function if exists public.hogbucks_earn(text, text, integer[], text);
revoke execute on function public.hogbucks_wallet(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_balance(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_taken_back(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_pay_owed(uuid, integer, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_last_workout(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_feed_hog(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_unfeed_hog(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_clawback(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_records_after_delete() from public, anon, authenticated;
revoke execute on function public.hogbucks_hr_zone(numeric, numeric) from public, anon, authenticated;
revoke execute on function public.hogbucks_power_zone(numeric, numeric) from public, anon, authenticated;
revoke execute on function public.hogbucks_num(jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_me(boolean) from public, anon;
revoke execute on function public.hogbucks_ledger_page(bigint, integer) from public, anon;
revoke execute on function public.hogbucks_paid_refs(timestamptz) from public, anon;
revoke execute on function public.hogbucks_earn(text, text, integer[], text, integer) from public, anon;
revoke execute on function public.hogbucks_ftp(text) from public, anon;
revoke execute on function public.hogbucks_card(uuid) from public, anon;
grant execute on function public.hogbucks_me(boolean) to authenticated;
grant execute on function public.hogbucks_ledger_page(bigint, integer) to authenticated;
grant execute on function public.hogbucks_paid_refs(timestamptz) to authenticated;
grant execute on function public.hogbucks_earn(text, text, integer[], text, integer) to authenticated;
grant execute on function public.hogbucks_ftp(text) to authenticated;
grant execute on function public.hogbucks_card(uuid) to authenticated;
