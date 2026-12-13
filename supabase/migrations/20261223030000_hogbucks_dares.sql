-- CrankHog Hogbucks (December 2026): dares while a friend rides.
--
-- - A friend watching a ride live (*_watch_along.sql) dares the rider from the
--   tray on the Watch page (core/hogbucks/dares.ts): a lightning bolt, a
--   headwind, a surprise wall, Sir Loin hitchhiking, a mosquito swarm or the
--   paparazzi, each for its price; a double dare for twice it. Stakes are
--   even: as the dare lands the database holds the same stake from both. The
--   rider rides it; pass and they keep the sender's stake (and their own back),
--   fail and the sender gets theirs back plus the same again from the rider.
--   Winnings are their own rows (`dare_won`, never `earned`: the lifetime meter
--   is minutes trained only), stakes come back as `stake_back`, and what's lost
--   goes as `dare_lost` against the stake that came back. A stake is held only
--   from a piggy bank that has it, with nothing owed for a deleted workout, and
--   what a deleted workout comes to owe meanwhile (`owed`) is paid off from what
--   each party has coming back net of what they lost, after the loss: a dare
--   never takes a balance below zero.
-- - hogbucks_dare bounds every dare itself, whatever the app says:
--   - the sender is a guest of the rider's room as it is now (watch_guest),
--     and the rider is riding now with Dares at After I wave or Anytime (Off and
--     Pranks and gifts only refuse); After I wave needs the room opened by the
--     rider's first wave, and everything the rider's app knows about now (the
--     room opened, shields up, the dare budget, the dares that fit how they're
--     riding) it tells the database for this room (hogbucks_dare_gate), so a
--     new room forgets it until it's told again, and an app that never says
--     can't be dared;
--   - nobody dares in their first 20 seconds in the room (its join time), and
--     two minutes go between one sender's dares to one rider;
--   - one dare runs at a time with three waiting at most, and the forced effort
--     of the rider's dares in any ten minutes stays inside their budget (0 to 3
--     minutes, 60 s by default);
--   - the price is the list's (the price the sender saw must be the list's);
--   - made-up friends can't pool Hogbucks through dares, whichever side "loses":
--     both sides of a staked dare (the sender, and the rider, who stakes as
--     much) need 1,000 earned on their lifetime meter and an account a week old
--     (a rider short of it still gets gifts and pranks, never a staked dare; the
--     same for a storm's watchers and its rider), and nobody takes more than 1,500
--     a UTC day from other riders, dares and bets together (`dare_won` and
--     the bets PR's `win` rows: one shared cap; past it a dare's stakes go back
--     instead; a transfer guard only: nothing about it touches what anyone
--     earns by riding, which has no daily cap, Ray's call);
--   - both stakes come from what each may wager (hogbucks_wagerable, from
--     *_hogbucks_watch.sql: what isn't freshly taken from others), under
--     both riders' locks in a fixed order, nothing while either owes for a
--     deleted workout or is below zero; a dare the rider can't cover can't be
--     sent ("Dana can't cover this one");
--   - one per tap key (`dare:<key>` on the sender's stake): the same key again
--     sends nothing more and says what it sent;
--   - the rider's counters (bought in the shop, used up here): a lightning rod
--     sends the next bolt straight back (the sender loses their stake to the
--     rider), an umbrella blocks one headwind (both stakes back);
--   - then it tells the room, in its stands, event `dare`.
-- - The rider's app runs the dare and says how it went (hogbucks_dare_start as
--   its warning begins, hogbucks_dare_result after); only the rider can, and
--   only inside the dare's own time: a pass no earlier than its warning and
--   effort after it started (a second's give), nothing after two minutes past
--   its end. A fail (the rider ended it, or the ride) any time after it started;
--   called off (a safety stop, a double dare not accepted) any time before it's
--   settled, stakes back. No word within two minutes of its end, or a dare left
--   waiting seven minutes, and both stakes go back: settled lazily here and in
--   hogbucks_me, so nothing needs a schedule.
-- - The tailwind: a kind gift (30) that changes the trainer, so it runs in the
--   same line as the dares (one change at a time), spent like a gift (`send`),
--   and given back if it never plays.
-- - The thunderstorm: watchers chip in (hogbucks_storm, `pool` rows); at 200 the
--   rider's even 200 is held, and it rains with three bolts in a minute, each
--   judged like a bolt and worth a third (67, 67, 66), payouts split by what
--   each watcher put in (largest remainder). A pool that never fills goes back.
-- - The dares table is read only through these functions (hogbucks_dares_mine).
-- - As a ride ends, its dares make a highlight on the rider's crews' wires when
--   there's something to tell (hogbucks_dare_wire: "Dana grounded three bolts."),
--   counted from the dares table itself, once a ride, only while the rider
--   shares rides and isn't held back.
-- - A deleted account never strands anyone's stake: a dare whose rider goes
--   (the row goes with them) gives every other stake back first (a trigger), a
--   dare whose sender went is called off, and a storm whose pool lost a
--   watcher's chip-in plays for nothing, everything back.
-- - Locks: every lock a function waits on is taken first (every party's, least
--   first); a dare's row is never waited on: every path that settles or reports
--   on one (the start, the result, the settle, settling what's been left too
--   long, a storm's chip-in) takes it only if no other call holds it
--   (hogbucks_dare_take, `for update skip locked`), so a deletion holding the
--   rows never waits on a settle and a settle never blocks on a deletion. A row
--   held elsewhere is `status: 'busy'` (a chip-in's refusal in words), never an
--   error, and the app asks again a little later. Settling what's been left too
--   long comes after the locks and only tries its people's; nothing waits after
--   it. A deleted rider's dares lock all their people at once, least first.
-- Run once over the schema; it can run again safely.

-- PR 3 defines what may be wagered: fail loudly without it
do $$ begin perform 'public.hogbucks_wagerable(uuid)'::regprocedure; end $$;

-- What the rider's app says about dares, for the room it said it for -----------------------------------------------

-- written only through hogbucks_dare_gate (no column grant). `watch_dare_room` is a hash of the room's key when it was
-- said: a new room (watch_set) leaves it stale, so nothing is dared until the app says it again
alter table public.profiles add column if not exists watch_dare_room text;
alter table public.profiles add column if not exists watch_dare_open boolean not null default false;
alter table public.profiles add column if not exists watch_dare_shield boolean not null default false;
alter table public.profiles add column if not exists watch_dare_budget integer not null default 60;
alter table public.profiles add column if not exists watch_dare_offer text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_watch_dare_budget_check;
alter table public.profiles add constraint profiles_watch_dare_budget_check check (watch_dare_budget between 0 and 180);

-- The list ----------------------------------------------------------------------------------------------------------

-- Kinds: every kind another migration added stays, whatever order they ran in (the bets PR's too) ------------------

-- each check rebuilt as what it already allows, the kinds already in use, and this migration's own
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_prices'::regclass and c.conname = 'hogbucks_prices_kind_check'
    union select p.kind from public.hogbucks_prices p
    union select unnest(array['wear', 'keep', 'use', 'timed', 'burn', 'gift', 'prank', 'tip', 'shave', 'dare', 'tailwind', 'pool'])
  ) x;
  alter table public.hogbucks_prices drop constraint if exists hogbucks_prices_kind_check;
  execute format('alter table public.hogbucks_prices add constraint hogbucks_prices_kind_check check (kind in (%s))', kinds);

  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_ledger'::regclass and c.conname = 'hogbucks_ledger_kind_check'
    union select l.kind from public.hogbucks_ledger l
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip',
                              'stake', 'stake_back', 'dare_won', 'dare_lost', 'pool'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);

  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.crew_posts'::regclass and c.conname = 'crew_posts_kind_check'
    union select p.kind from public.crew_posts p
    union select unnest(array['post', 'joined', 'bet', 'took', 'result', 'bookie', 'square', 'dares'])
  ) x;
  alter table public.crew_posts drop constraint if exists crew_posts_kind_check;
  execute format('alter table public.crew_posts add constraint crew_posts_kind_check check (kind in (%s))', kinds);
end $$;


-- `active`: on the tray (drawn and working, core/hogbucks/dares.ts `ready`; a test keeps them the same). The counters
-- (counter-rod, counter-umbrella) are shop items, in *_hogbucks_shop.sql's seed.
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('dare-bolt', 50, 'dare', null, true, false),
  ('dare-headwind', 75, 'dare', null, true, false),
  ('dare-wall', 120, 'dare', null, true, false),
  ('dare-hitch', 150, 'dare', null, true, false),
  ('dare-mosquito', 60, 'dare', null, true, false),
  ('dare-paparazzi', 60, 'dare', null, true, false),
  ('gift-tailwind', 30, 'tailwind', null, true, false),
  ('counter-storm', 200, 'pool', null, true, false)
on conflict (item) do nothing;


-- a winner's dare winnings of the day, for the cap
-- (dares and bets share the cap: dare_won and the bets PR's win rows)
drop index if exists public.hogbucks_ledger_dare_won;
create index hogbucks_ledger_dare_won on public.hogbucks_ledger (user_id, at) where kind in ('dare_won', 'win');

-- The dares -------------------------------------------------------------------------------------------------------

create table if not exists public.hogbucks_dares (
  id          uuid        primary key default gen_random_uuid(),
  rider       uuid        not null references auth.users (id) on delete cascade,
  -- null: the storm, which the watchers pooled (hogbucks_dare_pool)
  sender      uuid        references auth.users (id) on delete set null,
  item        text        not null references public.hogbucks_prices (item),
  -- each side's stake (twice the price for a double dare); the tailwind's price, spent
  stake       integer     not null check (stake >= 0),
  double      boolean     not null default false,
  -- pool: a storm filling; held: waiting its turn; running: warned of and being ridden; the rest settled
  status      text        not null default 'held'
              check (status in ('pool', 'held', 'running', 'passed', 'failed', 'void', 'declined', 'expired', 'reflected', 'blocked', 'played')),
  -- its forced effort (the budget) and how long it plays from its warning to its end, s
  effort_s    integer     not null check (effort_s between 0 and 600),
  play_s      integer     not null check (play_s between 0 and 600),
  sent_at     timestamptz not null default now(),
  started_at  timestamptz,
  ends_at     timestamptz,
  settled_at  timestamptz,
  -- how the rider's app said it went (a storm's three bolts as 'p'/'f', e.g. 'pfp'). There is no letter for a void
  -- bolt: a storm with a bolt that had no readings to judge it by is called off whole ('void', every stake back), so a
  -- storm's result is always ^[pf]{3}$ or 'void' (what anyone counting bolts, the social boards included, can rely on)
  result      text        check (result is null or result ~ '^(pass|fail|void|declined|[pf]{3})$'),
  -- a hash of the room's key it was sent in (never the key)
  room        text,
  -- what was paid: { won, capped, counter }
  detail      jsonb       check (detail is null or octet_length(detail::text) <= 2048)
);
create index if not exists hogbucks_dares_rider on public.hogbucks_dares (rider, sent_at desc);
create index if not exists hogbucks_dares_sender on public.hogbucks_dares (sender, rider, sent_at desc);
create index if not exists hogbucks_dares_open on public.hogbucks_dares (rider) where status in ('pool', 'held', 'running');

-- who chipped into a storm, and how much
create table if not exists public.hogbucks_dare_pool (
  dare     uuid        not null references public.hogbucks_dares (id) on delete cascade,
  user_id  uuid        not null references auth.users (id) on delete cascade,
  amount   integer     not null check (amount > 0),
  at       timestamptz not null default now(),
  primary key (dare, user_id)
);

alter table public.hogbucks_dares enable row level security;
alter table public.hogbucks_dare_pool enable row level security;
revoke all on public.hogbucks_dares from public, anon, authenticated;
revoke all on public.hogbucks_dare_pool from public, anon, authenticated;

-- Internals ---------------------------------------------------------------------------------------------------------

/** Takes the Hogbucks lock of every rider given, least first, so two settlements can never wait on each other. */
create or replace function public.hogbucks_lock_all(p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u text;
begin
  for u in select distinct x::text from unnest(p_users) x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(u));
  end loop;
end $$;

/**
 * What a rider has taken from other riders today (UTC), dares and bets together (`dare_won`, and the bets PR's `win`):
 * the one shared cap of 1,500 a day. A database without bets simply has no `win` rows.
 */
create or replace function public.hogbucks_dare_won_today(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind in ('dare_won', 'win') and l.at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
$$;

/**
 * Splits `p_total` among chip-ins by what each put in: largest remainder, ties to whoever put in more, then the first
 * listed (core/hogbucks/dares.ts splitByShare does the same), so it always adds up.
 */
create or replace function public.hogbucks_split(p_total integer, p_ids uuid[], p_amounts integer[])
returns table (id uuid, part integer)
language sql immutable security definer set search_path = '' as $$
  with s as (
    select u.id, u.a, u.ord, case when sum(u.a) over () > 0 then (greatest(p_total, 0)::numeric * u.a) / sum(u.a) over () else 0 end as exact
      from unnest(p_ids, p_amounts) with ordinality as u (id, a, ord)
  ), f as (
    select s.id, s.a, s.ord, floor(s.exact)::integer as fl, s.exact - floor(s.exact) as rem from s
  ), r as (
    select f.id, f.fl, row_number() over (order by f.rem desc, f.a desc, f.ord) as rk from f
  )
  select r.id, r.fl + case when r.rk <= greatest(p_total, 0) - (select coalesce(sum(f.fl), 0) from f) then 1 else 0 end from r
$$;

/**
 * A row in, once (the same ref again does nothing), and with `p_owed` what comes in pays off what's owed first. A
 * settlement passes false and pays off what's owed from each party's net once all its rows are in (a stake coming back
 * to a loser is theirs to lose first), so no balance is ever taken below zero.
 */
drop function if exists public.hogbucks_dare_row(uuid, text, integer, text, jsonb);
create or replace function public.hogbucks_dare_row(p_user uuid, p_kind text, p_amount integer, p_ref text, p_detail jsonb, p_owed boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_amount = 0 then
    return;
  end if;
  perform public.hogbucks_wallet(p_user);
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (p_user, p_kind, p_amount, p_ref, p_detail)
    on conflict (user_id, ref) do nothing;
  if found and p_amount > 0 and coalesce(p_owed, true) then
    perform public.hogbucks_pay_owed(p_user, p_amount, now(), p_ref);
  end if;
end $$;

/**
 * Settles a dare (its row locked by the caller, who holds every party's lock): `p_status` passed, failed, reflected
 * (the rod: as a pass), or one of the ways it's called off (stakes back). A storm's `p_result` says each bolt. Every
 * stake comes back as `stake_back`; then the loser pays the winner what the winner may still win today (`dare_won`,
 * never `earned`), the rest of the stake staying with the loser. Returns { won, capped }.
 */
create or replace function public.hogbucks_dare_settle(p_id uuid, p_status text, p_result text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.hogbucks_dares;
  winner uuid;
  loser uuid;
  w integer := 0;
  capped boolean := false;
  third integer;
  passed_part integer := 0;
  failed_part integer := 0;
  rider_won integer;
  crowd_won integer := 0;
  c record;
  ids uuid[];
  amts integer[];
  i integer;
  out jsonb;
  parties uuid[];
begin
  -- the row only if no other call holds it (hogbucks_dare_take; whoever calls this holds it already)
  if not public.hogbucks_dare_take(p_id) then
    return case when exists (select 1 from public.hogbucks_dares x where x.id = p_id) then jsonb_build_object('status', 'busy') else '{}'::jsonb end;
  end if;
  select * into d from public.hogbucks_dares where id = p_id;
  if not found or d.status not in ('pool', 'held', 'running') then
    return coalesce(d.detail, '{}'::jsonb);
  end if;
  -- a sender whose account has gone took their stake with them: nobody can win it, so it's called off (the rider's back)
  if d.item not in ('counter-storm', 'gift-tailwind') and d.sender is null and p_status in ('passed', 'failed', 'reflected') then
    p_status := 'void';
    p_result := 'void';
  end if;
  -- a storm whose pool lost a watcher's chip-in (their account gone) can't pay out from the whole stake: it plays for nothing
  if d.item = 'counter-storm' and d.status <> 'pool' and p_status in ('passed', 'failed')
     and coalesce((select sum(p.amount) from public.hogbucks_dare_pool p where p.dare = d.id), 0) <> d.stake then
    p_status := 'void';
    -- kept as called off, never as the bolts it would have been (the social boards count a storm's p's)
    p_result := 'void';
  end if;

  -- the tailwind: spent as it played; given back if it never did
  if d.item = 'gift-tailwind' then
    if p_status in ('passed', 'failed', 'played') then
      update public.hogbucks_dares set status = 'played', settled_at = now(), result = p_result, detail = '{"won":0}' where id = p_id;
    else
      perform public.hogbucks_dare_row(d.sender, 'stake_back', d.stake, 'back:' || d.id || ':' || d.sender, jsonb_build_object('dare', d.id, 'item', d.item));
      update public.hogbucks_dares set status = p_status, settled_at = now(), result = p_result, detail = '{"won":0}' where id = p_id;
    end if;
    return '{"won":0}'::jsonb;
  end if;

  -- every stake back
  if d.item = 'counter-storm' then
    for c in select p.user_id, p.amount from public.hogbucks_dare_pool p where p.dare = d.id loop
      perform public.hogbucks_dare_row(c.user_id, 'stake_back', c.amount, 'back:' || d.id || ':' || c.user_id, jsonb_build_object('dare', d.id, 'item', d.item), false);
    end loop;
  else
    perform public.hogbucks_dare_row(d.sender, 'stake_back', d.stake, 'back:' || d.id || ':' || d.sender, jsonb_build_object('dare', d.id, 'item', d.item), false);
  end if;
  if d.status <> 'pool' then
    perform public.hogbucks_dare_row(d.rider, 'stake_back', d.stake, 'back:' || d.id || ':' || d.rider, jsonb_build_object('dare', d.id, 'item', d.item), false);
  end if;

  if d.item = 'counter-storm' and p_status in ('passed', 'failed') and p_result ~ '^[pf]{3}$' then
    -- each bolt a third of the stake: 67, 67, 66 for 200
    for i in 1..3 loop
      third := d.stake / 3 + case when i <= d.stake % 3 then 1 else 0 end;
      if substr(p_result, i, 1) = 'p' then passed_part := passed_part + third; else failed_part := failed_part + third; end if;
    end loop;
    select array_agg(p.user_id order by p.at, p.user_id), array_agg(p.amount order by p.at, p.user_id) into ids, amts
      from public.hogbucks_dare_pool p where p.dare = d.id;
    -- the rider wins the passed thirds from the pool, as far as today's cap goes, taken from each by what they put in
    rider_won := least(passed_part, greatest(0, 1500 - public.hogbucks_dare_won_today(d.rider)))::integer;
    capped := rider_won < passed_part;
    if rider_won > 0 then
      perform public.hogbucks_dare_row(d.rider, 'dare_won', rider_won, 'won:' || d.id || ':' || d.rider, jsonb_build_object('dare', d.id, 'item', d.item), false);
      for c in select s.id, s.part from public.hogbucks_split(rider_won, ids, amts) s where s.part > 0 loop
        perform public.hogbucks_dare_row(c.id, 'dare_lost', -c.part, 'lost:' || d.id || ':' || c.id, jsonb_build_object('dare', d.id, 'item', d.item, 'to', d.rider), false);
      end loop;
    end if;
    -- the watchers win the failed thirds from the rider, split the same way, each as far as their own cap goes
    for c in select s.id, s.part from public.hogbucks_split(failed_part, ids, amts) s where s.part > 0 loop
      w := least(c.part, greatest(0, 1500 - public.hogbucks_dare_won_today(c.id)))::integer;
      if w < c.part then capped := true; end if;
      if w > 0 then
        perform public.hogbucks_dare_row(c.id, 'dare_won', w, 'won:' || d.id || ':' || c.id, jsonb_build_object('dare', d.id, 'item', d.item), false);
        crowd_won := crowd_won + w;
      end if;
    end loop;
    if crowd_won > 0 then
      perform public.hogbucks_dare_row(d.rider, 'dare_lost', -crowd_won, 'lost:' || d.id || ':' || d.rider, jsonb_build_object('dare', d.id, 'item', d.item), false);
    end if;
    out := jsonb_build_object('won', rider_won, 'lost', crowd_won, 'capped', capped);
  elsif p_status in ('passed', 'failed', 'reflected') and d.item <> 'counter-storm' then
    winner := case when p_status = 'failed' then d.sender else d.rider end;
    loser := case when p_status = 'failed' then d.rider else d.sender end;
    w := least(d.stake, greatest(0, 1500 - public.hogbucks_dare_won_today(winner)))::integer;
    capped := w < d.stake;
    if w > 0 and winner is not null and loser is not null then
      perform public.hogbucks_dare_row(winner, 'dare_won', w, 'won:' || d.id, jsonb_build_object('dare', d.id, 'item', d.item, 'from', loser), false);
      perform public.hogbucks_dare_row(loser, 'dare_lost', -w, 'lost:' || d.id, jsonb_build_object('dare', d.id, 'item', d.item, 'to', winner), false);
    end if;
    out := jsonb_build_object('won', case when p_status = 'failed' then -w else w end, 'capped', capped);
  else
    out := jsonb_build_object('won', 0);
  end if;

  -- what each party has coming back, net of what they lost, pays off what they owe first (a loser's returning stake is
  -- theirs to lose before it repays anything, so no balance goes below zero)
  parties := array_append(array_append(coalesce((select array_agg(p.user_id) from public.hogbucks_dare_pool p where p.dare = d.id), '{}'), d.rider), d.sender);
  for c in
    select l.user_id, sum(l.amount)::integer as net from public.hogbucks_ledger l
      where l.user_id = any (parties)
        and (l.ref in ('won:' || d.id, 'lost:' || d.id) or l.ref like 'back:' || d.id || ':%' or l.ref like 'won:' || d.id || ':%' or l.ref like 'lost:' || d.id || ':%')
      group by l.user_id
  loop
    if c.net > 0 then
      perform public.hogbucks_pay_owed(c.user_id, c.net, now(), 'settle:' || d.id || ':' || c.user_id);
    end if;
  end loop;

  update public.hogbucks_dares set status = p_status, settled_at = now(), result = coalesce(p_result, result),
    detail = coalesce(public.hogbucks_dares.detail, '{}'::jsonb) || out where id = p_id;
  return out;
end $$;

/** Tries a rider's Hogbucks lock without waiting: true when this transaction has it now. */
create or replace function public.hogbucks_try_lock(p_user text) returns boolean
language sql volatile security definer set search_path = '' as $$
  select pg_try_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user))
$$;

/**
 * The dare's row, locked for this call, only if no other call holds it (`for update skip locked`): false when it's busy
 * (its rider's account being deleted, which holds the row as its trigger runs, or another call settling it) or gone.
 * Every path that settles or reports on a dare takes its row this way: a deletion holding the rows never waits on a
 * settle, and a settle never blocks on a deletion. Busy is said as `status: 'busy'`, never an error; the app asks again
 * a little later. A row this call already holds is taken again at once.
 */
create or replace function public.hogbucks_dare_take(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform 1 from public.hogbucks_dares where id = p_id for update skip locked;
  return found;
end $$;

/** Left too long: waiting seven minutes, no word two minutes past its end, a storm pool unfilled after twenty minutes. */
create or replace function public.hogbucks_dare_stale(p_status text, p_sent timestamptz, p_ends timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_status = 'held' and p_sent < now() - interval '7 minutes')
      or (p_status = 'running' and p_ends < now() - interval '2 minutes')
      or (p_status = 'pool' and p_sent < now() - interval '20 minutes')
$$;

/**
 * Settles what's been left too long, for a rider (as the rider, the sender or a storm's watcher): a dare waiting seven
 * minutes, one with no word two minutes past its end, a storm pool that hasn't filled in twenty minutes; all stakes back.
 * Called by the dare functions and hogbucks_me, so nothing needs a schedule.
 */
create or replace function public.hogbucks_dares_tidy(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  u text;
  got boolean;
  parties uuid[];
begin
  for d in
    select x.id from public.hogbucks_dares x
      where x.status in ('pool', 'held', 'running')
        and (x.rider = p_user or x.sender = p_user or exists (select 1 from public.hogbucks_dare_pool p where p.dare = x.id and p.user_id = p_user))
        and public.hogbucks_dare_stale(x.status, x.sent_at, x.ends_at)
  loop
    -- never wait on anything here: the dare's row only if nobody holds it (skip locked), then its people as they are now
    -- (read again, under that row lock), each lock only tried; a dare whose row or people are busy is left for a later
    -- call. Callers take every lock they wait on before this, so nothing blocking ever follows a lock taken here.
    continue when not public.hogbucks_dare_take(d.id);
    select array_append(array_append(coalesce((select array_agg(p.user_id) from public.hogbucks_dare_pool p where p.dare = x.id), '{}'), x.rider), x.sender)
      into parties from public.hogbucks_dares x where x.id = d.id;
    got := true;
    for u in select distinct y::text from unnest(parties) y where y is not null order by 1 loop
      if not public.hogbucks_try_lock(u) then
        got := false;
        exit;
      end if;
    end loop;
    continue when not got;
    -- still left too long, now it's all locked (someone may have settled or started it meanwhile)
    perform 1 from public.hogbucks_dares x where x.id = d.id and x.status in ('pool', 'held', 'running')
      and public.hogbucks_dare_stale(x.status, x.sent_at, x.ends_at);
    if found then
      perform public.hogbucks_dare_settle(d.id, 'expired');
    end if;
  end loop;
end $$;

/**
 * A dare row going (only ever with its rider's account, which takes the row with it) gives everyone else their stake
 * back first: the sender's (or the tailwind's price), and each storm watcher's chip-in, whose pool rows are still there
 * as this runs. On its first firing for the rider it locks everyone in all of that rider's open dares at once, least
 * first, before anything is paid; nothing is caught, so a failure stops the delete rather than strand anyone's Hogbucks.
 */
create or replace function public.hogbucks_dares_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  if old.status not in ('pool', 'held', 'running') then
    return old;
  end if;
  -- on its first firing for this rider, everyone in any of their open dares, locked once, least first (never one dare's
  -- people and then another's, out of order)
  if current_setting('crankhog.dares_gone', true) is distinct from old.rider::text then
    perform set_config('crankhog.dares_gone', old.rider::text, true);
    perform public.hogbucks_lock_all(array(
      select x.sender from public.hogbucks_dares x
        where x.rider = old.rider and x.status in ('pool', 'held', 'running') and x.sender is not null and x.sender <> old.rider
      union
      select p.user_id from public.hogbucks_dare_pool p join public.hogbucks_dares x on x.id = p.dare
        where x.rider = old.rider and x.status in ('pool', 'held', 'running') and p.user_id <> old.rider));
  end if;
  if old.item = 'counter-storm' then
    for c in select p.user_id, p.amount from public.hogbucks_dare_pool p where p.dare = old.id and p.user_id <> old.rider loop
      perform public.hogbucks_dare_row(c.user_id, 'stake_back', c.amount, 'back:' || old.id || ':' || c.user_id, jsonb_build_object('dare', old.id, 'item', old.item));
    end loop;
  elsif old.sender is not null and old.sender <> old.rider then
    perform public.hogbucks_dare_row(old.sender, 'stake_back', old.stake, 'back:' || old.id || ':' || old.sender, jsonb_build_object('dare', old.id, 'item', old.item));
  end if;
  return old;
end $$;

drop trigger if exists hogbucks_dares_before_delete on public.hogbucks_dares;
create trigger hogbucks_dares_before_delete before delete on public.hogbucks_dares
  for each row execute function public.hogbucks_dares_before_delete();

/** Whether a rider meets the bar for staked dares, on either side: 1,000 earned on their meter and an account a week old. */
create or replace function public.hogbucks_dare_bar(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user and l.earned) >= 1000
     and exists (select 1 from auth.users u where u.id = p_user and u.created_at <= now() - interval '7 days')
$$;

/** The rider being dared meets the same bar as a sender (they'd stake as much), or the dare is refused, in words. */
create or replace function public.hogbucks_dare_rider_ok(p_rider uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.hogbucks_dare_bar(p_rider) then
    -- never why (their meter and account's age are theirs)
    raise exception '% can''t take staked dares yet. Gifts and pranks still land.', p_name using errcode = 'P0001';
  end if;
end $$;

/** A sender may dare or chip in: 1,000 earned on their meter (minutes trained) and an account a week old. */
create or replace function public.hogbucks_dare_sender_ok(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user and l.earned) < 1000 then
    raise exception 'Dares open once you''ve earned 1,000 Hogbucks training.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user and u.created_at <= now() - interval '7 days') then
    raise exception 'Dares open once your account is a week old.' using errcode = 'P0001';
  end if;
end $$;

/**
 * Whether the rider takes this from this sender now, as their app last said for this room: riding, Dares not Off or
 * gifts only, the room opened by a wave (After I wave), shields down, the item fitting how they ride, the sender past
 * their first 20 seconds in the room. Raises the refusal in words. Returns the room's hash and the rider's name.
 */
create or replace function public.hogbucks_dare_takes(p_rider uuid, p_sender uuid, p_item text, p_kind text, out room text, out rider_name text)
language plpgsql security definer set search_path = '' as $$
declare
  pr public.profiles;
  joined timestamptz;
begin
  select * into pr from public.profiles where user_id = p_rider;
  rider_name := coalesce(nullif(btrim(pr.display_name), ''), 'They');
  room := left(md5(coalesce(pr.watch_key, '')), 16);
  if pr.watch_dares is null or pr.watch_dares = 'off' then
    raise exception 'They''ve turned dares off.' using errcode = 'P0001';
  end if;
  if pr.riding_at is null or pr.riding_at <= now() - interval '25 minutes' then
    raise exception 'They''re not riding right now.' using errcode = 'P0001';
  end if;
  if pr.watch_dare_room is distinct from room then
    raise exception 'Their app can''t take dares right now.' using errcode = 'P0001';
  end if;
  if p_kind <> 'tailwind' then
    if pr.watch_dares = 'pranks' then
      raise exception '% takes gifts and pranks, not dares.', rider_name using errcode = 'P0001';
    end if;
    if pr.watch_dares = 'wave' and not pr.watch_dare_open then
      raise exception 'Dares open once % waves.', rider_name using errcode = 'P0001';
    end if;
    if pr.watch_dare_shield then
      raise exception '%''s shields are up.', rider_name using errcode = 'P0001';
    end if;
  end if;
  if not (p_item = any (pr.watch_dare_offer)) then
    raise exception 'That doesn''t fit how % is riding right now.', rider_name using errcode = 'P0001';
  end if;
  -- nobody dares in their first 20 seconds: their cloud is on screen before anything happens
  select g.joined_at into joined from public.watch_guests g where g.rider = p_rider and g.watcher = p_sender;
  if joined is null or joined > now() - interval '20 seconds' then
    raise exception 'Give it a few seconds: nobody dares in their first 20.' using errcode = '54000';
  end if;
end $$;

-- The rider's side ----------------------------------------------------------------------------------------------------

/**
 * What the rider's app knows about dares now, for the room as it is: whether their wave has opened it (After I wave),
 * shields up, their dare budget (s in any ten minutes) and the line items that fit how they're riding. Said as each room
 * opens and whenever any of it changes; a new room forgets it.
 */
create or replace function public.hogbucks_dare_gate(p_open boolean, p_shield boolean, p_budget integer, p_offer text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_budget is null or p_budget < 0 or p_budget > 180 or p_offer is null or array_length(p_offer, 1) > 20
     or exists (select 1 from unnest(p_offer) x where x !~ '^[a-z][a-z0-9-]{1,39}$') then
    raise exception 'Not a dare state.' using errcode = '22023';
  end if;
  update public.profiles
    set watch_dare_room = left(md5(coalesce(watch_key, '')), 16),
        watch_dare_open = coalesce(p_open, false),
        watch_dare_shield = coalesce(p_shield, false),
        watch_dare_budget = p_budget,
        watch_dare_offer = p_offer
    where user_id = me;
end $$;

/** The rider's app starts a dare's warning (for a double dare, the rider's wave accepting it): its clock starts now. */
create or replace function public.hogbucks_dare_start(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.hogbucks_dares;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- what's waited on first (the rider's lock: one dare at a time, whatever two calls at once say; then the dare's row),
  -- then what's been left too long (tidy never waits), then the dare as it is now
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  if not exists (select 1 from public.hogbucks_dares where id = p_id and rider = me) then
    raise exception 'That isn''t one of your dares.' using errcode = '22023';
  end if;
  -- its row only if no other call holds it (hogbucks_dare_take): busy, never waited on; the app asks again
  if not public.hogbucks_dare_take(p_id) then
    return jsonb_build_object('id', p_id, 'status', 'busy');
  end if;
  perform public.hogbucks_dares_tidy(me);
  select * into d from public.hogbucks_dares where id = p_id;
  if d.status = 'running' then
    return jsonb_build_object('id', d.id, 'ends_at', d.ends_at, 'again', true);
  end if;
  if d.status <> 'held' then
    raise exception 'That dare is over.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hogbucks_dares x where x.rider = me and x.status = 'running') then
    raise exception 'One dare at a time.' using errcode = 'P0001';
  end if;
  update public.hogbucks_dares set status = 'running', started_at = now(), ends_at = now() + make_interval(secs => play_s)
    where id = p_id returning * into d;
  return jsonb_build_object('id', d.id, 'ends_at', d.ends_at);
end $$;

/**
 * How a dare went, from the rider's app: 'pass', 'fail', 'void' (called off for safety: stakes back) or 'declined' (a
 * double dare not accepted), or a storm's three bolts ('pfp'). Only inside the dare's own time (see the header). Says
 * what was paid: { status, won, capped }.
 */
create or replace function public.hogbucks_dare_result(p_id uuid, p_result text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.hogbucks_dares;
  parties uuid[];
  status text;
  paid jsonb;
  strikes integer[] := '{5,27,49}';
  i integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- a storm's bolts are 'p' or 'f' only: one with no readings calls the whole storm off ('void'), never a letter of its own
  if p_result is null or p_result !~ '^(pass|fail|void|declined|[pf]{3})$' then
    raise exception 'Not a result.' using errcode = '22023';
  end if;
  select * into d from public.hogbucks_dares where id = p_id and rider = me;
  if not found then
    raise exception 'That isn''t one of your dares.' using errcode = '22023';
  end if;
  -- a storm ended early (the rider, or their ride) is failed: every bolt, as an app that only says 'fail' means
  if d.item = 'counter-storm' and p_result = 'fail' then
    p_result := 'fff';
  end if;
  -- what's waited on first (every party's lock, least first, then the dare's row), then what's been left too long (tidy
  -- never waits), then the dare as it is now
  select array_agg(p.user_id) into parties from public.hogbucks_dare_pool p where p.dare = d.id;
  perform public.hogbucks_lock_all(array_append(array_append(coalesce(parties, '{}'), d.rider), d.sender));
  -- its row only if no other call holds it (hogbucks_dare_take: its rider's account going, another call settling it):
  -- busy, never waited on and nothing paid; the app asks again a little later
  if not public.hogbucks_dare_take(p_id) then
    return jsonb_build_object('status', 'busy', 'won', 0, 'lost', 0, 'capped', false);
  end if;
  perform public.hogbucks_dares_tidy(me);
  select * into d from public.hogbucks_dares where id = p_id;
  if d.status not in ('held', 'running') then
    return coalesce(d.detail, '{}'::jsonb) || jsonb_build_object('status', d.status, 'again', true);
  end if;
  if p_result in ('void', 'declined') then
    status := case when p_result = 'declined' then 'declined' else 'void' end;
  elsif d.status <> 'running' then
    raise exception 'That dare hasn''t started.' using errcode = 'P0001';
  elsif now() > d.ends_at + interval '2 minutes' then
    -- too late: as if no word came
    status := 'expired';
  elsif d.item = 'counter-storm' then
    if p_result !~ '^[pf]{3}$' then
      raise exception 'A storm is three bolts.' using errcode = '22023';
    end if;
    -- a bolt can only have been ridden once its ten seconds are over (after the storm's three seconds gathering)
    for i in 1..3 loop
      if substr(p_result, i, 1) = 'p' and now() < d.started_at + make_interval(secs => 3 + strikes[i] + 10 - 1) then
        raise exception 'Too soon.' using errcode = 'P0001';
      end if;
    end loop;
    status := case when p_result ~ 'p' then 'passed' else 'failed' end;
  elsif p_result ~ '^[pf]{3}$' then
    raise exception 'Not a result.' using errcode = '22023';
  elsif p_result = 'pass' then
    -- ridden: no earlier than its warning and effort after it started, a second's give for the clocks
    if now() < d.ends_at - interval '1 second' then
      raise exception 'Too soon.' using errcode = 'P0001';
    end if;
    status := 'passed';
  else
    -- failed: ended early by the rider (or their ride), or ridden and missed
    status := 'failed';
  end if;
  paid := public.hogbucks_dare_settle(d.id, status, case when status = 'expired' then null else p_result end);
  if paid ->> 'status' = 'busy' then
    return paid || jsonb_build_object('won', 0, 'lost', 0, 'capped', false);
  end if;
  -- as it was settled (a dare whose sender, or a storm watcher, has gone since is called off)
  return paid || jsonb_build_object('status', (select x.status from public.hogbucks_dares x where x.id = d.id));
end $$;

-- The watcher's side --------------------------------------------------------------------------------------------------

/**
 * Dares the rider `p_rider` (or sends the tailwind), once per tap (`p_key`): `p_stake` is the stake the sender saw (the
 * price, twice it for a double). Refused, in words, unless every rule in the header holds. Says what it sent and what's
 * left: { id, item, stake, double, balance, counter, capped }.
 */
create or replace function public.hogbucks_dare(p_rider uuid, p_item text, p_double boolean, p_stake integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.hogbucks_prices;
  done public.hogbucks_ledger;
  taken record;
  stake integer;
  dbl boolean := coalesce(p_double, false);
  bal bigint;
  did uuid := gen_random_uuid();
  effort integer;
  play integer;
  counter text;
  status text := 'held';
  paid jsonb := '{}'::jsonb;
  capped boolean;
  used integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a dare.' using errcode = '22023';
  end if;
  -- this tap went through already: say what it sent, and send nothing more
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'dare:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'item', done.detail ->> 'item', 'stake', -done.amount,
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  if p_rider is null or p_rider = me or not public.watch_guest(p_rider) then
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  select * into p from public.hogbucks_prices where item = p_item and active and kind in ('dare', 'tailwind');
  if not found or p.price is null then
    raise exception 'That isn''t on the tray.' using errcode = '22023';
  end if;
  if p.kind = 'tailwind' and dbl then
    raise exception 'A tailwind is a gift, not a dare.' using errcode = '22023';
  end if;
  stake := p.price * case when dbl then 2 else 1 end;
  if p_stake is not null and p_stake <> stake then
    raise exception 'That costs % now.', to_char(stake, 'FM999,999,999') using errcode = '22023';
  end if;
  effort := case p_item when 'dare-bolt' then 10 when 'dare-headwind' then 30 when 'dare-wall' then 20 when 'dare-hitch' then 60
    when 'dare-mosquito' then 20 when 'dare-paparazzi' then 15 else 0 end;
  play := case when p.kind = 'tailwind' then 30 else 3 + effort end;
  if p.kind = 'dare' then
    perform public.hogbucks_dare_sender_ok(me);
  end if;

  -- both riders' locks first (least first), then what's been left too long (tidy never waits: nothing blocks after it)
  perform public.hogbucks_lock_all(array[me, p_rider]);
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'dare:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'item', done.detail ->> 'item', 'stake', -done.amount,
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  perform public.hogbucks_dares_tidy(p_rider);
  perform public.hogbucks_dares_tidy(me);

  select * into taken from public.hogbucks_dare_takes(p_rider, me, p_item, p.kind);
  -- the rider stakes as much as the sender: they meet the same bar, or a made-up friend could lose to the main account
  if p.kind = 'dare' then
    perform public.hogbucks_dare_rider_ok(p_rider, taken.rider_name);
  end if;
  -- two minutes between one sender's dares to one rider (and between their tailwinds)
  if exists (select 1 from public.hogbucks_dares x where x.sender = me and x.rider = p_rider and (x.item = 'gift-tailwind') = (p.kind = 'tailwind')
      and x.sent_at > now() - interval '2 minutes' and x.status not in ('void', 'declined', 'expired')) then
    raise exception 'One every two minutes from each of you.' using errcode = '54000';
  end if;
  -- one running and three waiting at most
  if (select count(*) from public.hogbucks_dares x where x.rider = p_rider and x.status = 'held') >= 3 then
    raise exception '%''s queue is full.', taken.rider_name using errcode = 'P0001';
  end if;
  -- the forced effort of their dares in any ten minutes, inside their budget
  if effort > 0 then
    select coalesce(sum(x.effort_s), 0) into used from public.hogbucks_dares x
      where x.rider = p_rider and coalesce(x.started_at, x.sent_at) > now() - interval '10 minutes'
        and x.status in ('held', 'running', 'passed', 'failed');
    if used + effort > (select pr.watch_dare_budget from public.profiles pr where pr.user_id = p_rider) then
      raise exception '%''s dare budget is used up for now.', taken.rider_name using errcode = 'P0001';
    end if;
  end if;

  perform public.hogbucks_wallet(me);
  perform public.hogbucks_feed_hog(me);
  bal := public.hogbucks_balance(me);
  if bal < 0 then
    raise exception 'You lost a dare. Earn it back before you send anything.' using errcode = '22023';
  end if;
  if (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off first.',
      to_char((select w.owed from public.hogbucks_wallets w where w.user_id = me), 'FM999,999,999') using errcode = '22023';
  end if;

  if p.kind = 'tailwind' then
    if bal < stake then
      raise exception '% to go.', to_char(stake - bal, 'FM999,999,999') using errcode = '22023';
    end if;
    insert into public.hogbucks_dares (id, rider, sender, item, stake, effort_s, play_s, room)
      values (did, p_rider, me, p_item, stake, 0, play, taken.room);
    insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
      values (me, 'send', -stake, 'dare:' || p_key, jsonb_build_object('dare', did, 'item', p_item, 'rider', p_rider, 'amount', stake));
    perform realtime.send(jsonb_build_object('id', did, 'from', me, 'item', p_item, 'stake', stake, 'double', false),
      'dare', public.watch_topic(p_rider) || ':stands', true);
    return jsonb_build_object('id', did, 'item', p_item, 'stake', stake, 'double', false, 'balance', bal - stake);
  end if;

  -- staked from what may be wagered (never tips): the sender's, and the rider's even stake to cover it
  if public.hogbucks_wagerable(me) < stake then
    raise exception '% to go (tips can''t be staked).', to_char(stake - public.hogbucks_wagerable(me), 'FM999,999,999') using errcode = '22023';
  end if;
  perform public.hogbucks_wallet(p_rider);
  perform public.hogbucks_feed_hog(p_rider);
  if public.hogbucks_balance(p_rider) < 0 or (select w.owed from public.hogbucks_wallets w where w.user_id = p_rider) > 0
     or public.hogbucks_wagerable(p_rider) < stake then
    raise exception '% can''t cover this one.', taken.rider_name using errcode = 'P0001';
  end if;
  capped := public.hogbucks_dare_won_today(p_rider) >= 1500 or public.hogbucks_dare_won_today(me) >= 1500;

  insert into public.hogbucks_dares (id, rider, sender, item, stake, double, effort_s, play_s, room)
    values (did, p_rider, me, p_item, stake, dbl, effort, play, taken.room);
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'stake', -stake, 'dare:' || p_key, jsonb_build_object('dare', did, 'item', p_item, 'rider', p_rider, 'double', dbl));
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (p_rider, 'stake', -stake, 'stake:' || did, jsonb_build_object('dare', did, 'item', p_item, 'from', me, 'double', dbl));

  -- the rider's counters, used up here: the rod sends a bolt back, the umbrella blocks a headwind
  if p_item = 'dare-bolt' and exists (select 1 from public.hogbucks_owned o where o.user_id = p_rider and o.item = 'counter-rod' and o.uses > 0) then
    update public.hogbucks_owned set uses = uses - 1 where user_id = p_rider and item = 'counter-rod';
    counter := 'rod';
    status := 'reflected';
  elsif p_item = 'dare-headwind' and exists (select 1 from public.hogbucks_owned o where o.user_id = p_rider and o.item = 'counter-umbrella' and o.uses > 0) then
    update public.hogbucks_owned set uses = uses - 1 where user_id = p_rider and item = 'counter-umbrella';
    counter := 'umbrella';
    status := 'blocked';
  end if;
  if counter is not null then
    update public.hogbucks_dares set detail = jsonb_build_object('counter', counter) where id = did;
    paid := public.hogbucks_dare_settle(did, status);
  end if;

  perform realtime.send(jsonb_build_object('id', did, 'from', me, 'item', p_item, 'stake', stake, 'double', dbl, 'counter', counter, 'capped', capped),
    'dare', public.watch_topic(p_rider) || ':stands', true);
  return jsonb_build_object('id', did, 'item', p_item, 'stake', stake, 'double', dbl, 'counter', counter, 'capped', capped,
    'won', paid -> 'won', 'balance', public.hogbucks_balance(me));
end $$;

/**
 * Chips `p_amount` into the rider's thunderstorm, once per tap (`p_key`): 10 at least, and no more than the pool still
 * needs. At 200 the rider's even 200 is held (they must cover it) and it joins the line. Says { id, pooled, full }.
 */
create or replace function public.hogbucks_storm(p_rider uuid, p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  done public.hogbucks_ledger;
  taken record;
  s public.hogbucks_dares;
  pooled integer;
  crowd uuid[];
  used integer;
  pool_id uuid;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a chip-in.' using errcode = '22023';
  end if;
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'pool:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'amount', -done.amount, 'again', true);
  end if;
  if p_rider is null or p_rider = me or not public.watch_guest(p_rider) then
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.hogbucks_prices where item = 'counter-storm' and active) then
    raise exception 'That isn''t on the tray.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 10 or p_amount > 200 then
    raise exception 'Chip in 10 to 200.' using errcode = '22023';
  end if;
  perform public.hogbucks_dare_sender_ok(me);

  -- what's waited on first: the chip-in's and the rider's locks (a full pool settles none of the others' here, but
  -- holds the rider's stake), then the rider's open pool's row; then what's been left too long (tidy never waits)
  perform public.hogbucks_lock_all(array[me, p_rider]);
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'pool:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'amount', -done.amount, 'again', true);
  end if;
  -- the open pool's row only if no other call holds it (hogbucks_dare_take: the rider's account going, a settle): a
  -- refusal in words, nothing moved, never waited on
  select x.id into pool_id from public.hogbucks_dares x where x.rider = p_rider and x.item = 'counter-storm' and x.status = 'pool' order by x.sent_at limit 1;
  if pool_id is not null and not public.hogbucks_dare_take(pool_id) then
    raise exception 'The storm''s busy. Try again in a moment.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_dares_tidy(p_rider);
  select * into taken from public.hogbucks_dare_takes(p_rider, me, 'counter-storm', 'pool');
  -- the rider stakes the storm's 200 as it fills: they meet the bar, or no pool starts at all
  perform public.hogbucks_dare_rider_ok(p_rider, taken.rider_name);
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'pool' and l.at > now() - interval '2 seconds') then
    raise exception 'Slow down a little.' using errcode = '54000';
  end if;

  -- the open pool (row locked above; tidy may just have let a stale one go)
  select * into s from public.hogbucks_dares where rider = p_rider and item = 'counter-storm' and status = 'pool' order by sent_at limit 1;
  if not found then
    insert into public.hogbucks_dares (rider, sender, item, stake, status, effort_s, play_s, room)
      values (p_rider, null, 'counter-storm', 200, 'pool', 30, 63, taken.room) returning * into s;
  end if;
  pooled := coalesce((select sum(p.amount) from public.hogbucks_dare_pool p where p.dare = s.id), 0);
  if p_amount > 200 - pooled then
    raise exception 'The storm needs only % more.', 200 - pooled using errcode = '22023';
  end if;

  perform public.hogbucks_wallet(me);
  perform public.hogbucks_feed_hog(me);
  if public.hogbucks_balance(me) < 0 or (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'Earn it back before you chip in.' using errcode = '22023';
  end if;
  if public.hogbucks_wagerable(me) < p_amount then
    raise exception '% to go (tips can''t be staked).', to_char(p_amount - public.hogbucks_wagerable(me), 'FM999,999,999') using errcode = '22023';
  end if;

  -- the chip-in that fills it: the rider must cover the storm's 200, and it must fit the queue and the budget
  if pooled + p_amount = 200 then
    perform public.hogbucks_wallet(p_rider);
    perform public.hogbucks_feed_hog(p_rider);
    if public.hogbucks_balance(p_rider) < 0 or (select w.owed from public.hogbucks_wallets w where w.user_id = p_rider) > 0
       or public.hogbucks_wagerable(p_rider) < 200 then
      raise exception '% can''t cover this one.', taken.rider_name using errcode = 'P0001';
    end if;
    if (select count(*) from public.hogbucks_dares x where x.rider = p_rider and x.status = 'held') >= 3 then
      raise exception '%''s queue is full.', taken.rider_name using errcode = 'P0001';
    end if;
    select coalesce(sum(x.effort_s), 0) into used from public.hogbucks_dares x
      where x.rider = p_rider and coalesce(x.started_at, x.sent_at) > now() - interval '10 minutes' and x.status in ('held', 'running', 'passed', 'failed');
    if used + 30 > (select pr.watch_dare_budget from public.profiles pr where pr.user_id = p_rider) then
      raise exception '%''s dare budget is used up for now.', taken.rider_name using errcode = 'P0001';
    end if;
  end if;

  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'pool', -p_amount, 'pool:' || p_key, jsonb_build_object('dare', s.id, 'item', 'counter-storm', 'rider', p_rider));
  insert into public.hogbucks_dare_pool (dare, user_id, amount) values (s.id, me, p_amount)
    on conflict (dare, user_id) do update set amount = public.hogbucks_dare_pool.amount + excluded.amount;
  pooled := pooled + p_amount;

  if pooled = 200 then
    insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
      values (p_rider, 'stake', -200, 'stake:' || s.id, jsonb_build_object('dare', s.id, 'item', 'counter-storm'));
    update public.hogbucks_dares set status = 'held', sent_at = now() where id = s.id;
    select array_agg(p.user_id order by p.at, p.user_id) into crowd from public.hogbucks_dare_pool p where p.dare = s.id;
    perform realtime.send(jsonb_build_object('id', s.id, 'from', null, 'item', 'counter-storm', 'stake', 200, 'double', false, 'crowd', to_jsonb(crowd)),
      'dare', public.watch_topic(p_rider) || ':stands', true);
  else
    perform realtime.send(jsonb_build_object('id', s.id, 'from', me, 'amount', p_amount, 'pooled', pooled),
      'storm', public.watch_topic(p_rider) || ':stands', true);
  end if;
  return jsonb_build_object('id', s.id, 'amount', p_amount, 'pooled', pooled, 'full', pooled = 200);
end $$;

-- The crew wire ---------------------------------------------------------------------------------------------------


/**
 * The rider's app, as a ride ends: a highlight of the ride's dares on each of their crews' wires (crew_line, kind
 * `dares`: "Dana grounded three bolts."), counted here from the dares themselves, never from what the app says; only
 * when there's something to tell (two bolts beaten, three dares beaten, or three taken and most lost), once a ride.
 */
create or replace function public.hogbucks_dare_wire() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r text;
  bolts integer;
  passed integer;
  failed integer;
  c record;
  told boolean := false;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform public.hogbucks_dares_tidy(me);
  -- crew-mates who aren't friends read the wire: only for a rider who shares their rides and isn't held back
  if not exists (select 1 from public.profiles pr where pr.user_id = me and pr.share_rides) or public.held_back('rider', me) then
    return jsonb_build_object('told', false);
  end if;
  select x.room into r from public.hogbucks_dares x where x.rider = me and x.settled_at > now() - interval '12 hours' and x.room is not null
    order by x.sent_at desc limit 1;
  -- once a ride (its room): never again as the counts change
  if r is null or exists (select 1 from public.crew_posts cp where cp.author = me and cp.kind = 'dares' and cp.data ->> 'room' = r) then
    return jsonb_build_object('told', false);
  end if;
  select
    count(*) filter (where x.item = 'dare-bolt' and x.status in ('passed', 'reflected'))
      + coalesce(sum(length(regexp_replace(coalesce(x.result, ''), '[^p]', '', 'g'))) filter (where x.item = 'counter-storm' and x.result ~ '^[pf]{3}$'), 0),
    count(*) filter (where x.status in ('passed', 'reflected')),
    count(*) filter (where x.status = 'failed')
    into bolts, passed, failed
    -- (boar chases make their own highlight, *_hogbucks_boars.sql hogbucks_boar_wire: never counted twice)
    from public.hogbucks_dares x where x.rider = me and x.room = r and x.item <> 'gift-tailwind' and x.item not like 'boar-%';
  if bolts >= 2 or passed >= 3 or (passed + failed >= 3 and failed > passed) then
    for c in select m.crew_id from public.crew_members m where m.user_id = me and m.status = 'member' loop
      perform public.crew_line(c.crew_id, me, 'dares', jsonb_build_object('room', r, 'bolts', bolts, 'passed', passed, 'failed', failed));
      told := true;
    end loop;
  end if;
  return jsonb_build_object('told', told, 'bolts', bolts, 'passed', passed, 'failed', failed);
end $$;

-- Reading ---------------------------------------------------------------------------------------------------------

/**
 * The rider's own dares since `p_since` (as the rider, the sender, or a storm's watcher): for the coach's context and
 * the piggy bank. Never anyone else's.
 */
create or replace function public.hogbucks_dares_mine(p_since timestamptz)
returns table (id uuid, at timestamptz, role text, other uuid, item text, stake integer, double boolean, status text, won integer, capped boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform public.hogbucks_dares_tidy(me);
  return query
    select x.id, x.sent_at, case when x.rider = me then 'rider' else 'sender' end,
      case when x.rider = me then x.sender else x.rider end, x.item, x.stake, x.double, x.status,
      coalesce((select sum(l.amount)::integer from public.hogbucks_ledger l where l.user_id = me and l.kind in ('dare_won', 'dare_lost')
        and l.detail ->> 'dare' = x.id::text), 0),
      coalesce((x.detail ->> 'capped')::boolean, false)
    from public.hogbucks_dares x
    where (x.rider = me or x.sender = me or exists (select 1 from public.hogbucks_dare_pool p where p.dare = x.id and p.user_id = me))
      and x.sent_at >= coalesce(p_since, now() - interval '1 day')
    order by x.sent_at desc
    limit 100;
end $$;

/**
 * As in *_hogbucks.sql, and: dares left too long are settled first (stakes back), and `held` says what's staked on dares
 * not yet settled.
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
  -- the rider's own lock first, then what's been left too long (tidy never waits)
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  perform public.hogbucks_dares_tidy(me);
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
    'ftp_per_watt', c.ftp_per_watt,
    'held', (select coalesce(sum(-l.amount::bigint), 0) from public.hogbucks_ledger l
      where l.user_id = me and l.kind in ('stake', 'pool')
        and exists (select 1 from public.hogbucks_dares x where x.id::text = l.detail ->> 'dare' and x.status in ('pool', 'held', 'running')))
  );
end $$;

-- Who may call what ---------------------------------------------------------------------------------------------------

revoke execute on function public.hogbucks_lock_all(uuid[]) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_won_today(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_split(integer, uuid[], integer[]) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_row(uuid, text, integer, text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_settle(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_dares_tidy(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_sender_ok(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_bar(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_rider_ok(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_stale(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_try_lock(text) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_take(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dares_before_delete() from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_takes(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_gate(boolean, boolean, integer, text[]) from public, anon;
revoke execute on function public.hogbucks_dare_start(uuid) from public, anon;
revoke execute on function public.hogbucks_dare_result(uuid, text) from public, anon;
revoke execute on function public.hogbucks_dare(uuid, text, boolean, integer, text) from public, anon;
revoke execute on function public.hogbucks_storm(uuid, integer, text) from public, anon;
revoke execute on function public.hogbucks_dares_mine(timestamptz) from public, anon;
revoke execute on function public.hogbucks_dare_wire() from public, anon;
grant execute on function public.hogbucks_dare_wire() to authenticated;
revoke execute on function public.hogbucks_me(boolean) from public, anon;
grant execute on function public.hogbucks_dare_gate(boolean, boolean, integer, text[]) to authenticated;
grant execute on function public.hogbucks_dare_start(uuid) to authenticated;
grant execute on function public.hogbucks_dare_result(uuid, text) to authenticated;
grant execute on function public.hogbucks_dare(uuid, text, boolean, integer, text) to authenticated;
grant execute on function public.hogbucks_storm(uuid, integer, text) to authenticated;
grant execute on function public.hogbucks_dares_mine(timestamptz) to authenticated;
grant execute on function public.hogbucks_me(boolean) to authenticated;
