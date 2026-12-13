-- CrankHog Hogbucks (December 2026): bets, the crew pot and side earnings.
--
-- - Bets in Hogbucks, settled by the database alone from what it can see, so
--   nobody can award themselves a win (hogbucks_bets, hogbucks_bet_riders):
--   - a head to head between two friends (hogbucks_challenge): most zone
--     minutes, most days trained, the longest ride, from the time it's taken
--     to the end of the UTC week; or beat the challenger's best 20-minute power
--     of the last 90 days by then;
--   - a bounty (hogbucks_post_bounty, Ray's tweak: a head to head anyone in
--     the crew enters by putting up the same stake): next UTC week's most zone
--     minutes or kilojoules, entries until the week starts, the winner takes
--     every stake (a tie splits it, the odd Hogbucks left go to the crew pot);
--   - call your shot (hogbucks_call_shot): before a workout, call its zone
--     minutes (counted only on a workout paid by heart rate, which ERG doesn't
--     fix) or an outdoor ride's average power (ERG doesn't exist outdoors);
--     the first workout that starts within a day of the call decides it,
--     paid by then or later, deleted or not. It's for pride: nobody stakes
--     against it, so landing it (within 3 %) gives the stake back with a
--     "called it" line on the crew's smack board and wire, and a miss burns it
--     (into the crew's pot when it was called in a crew, else to the Big Hog).
--     It never pays more than the stake: a workout's zone seconds are the
--     rider's own device's word.
--   What each measures comes only from the ledger's own paid workouts
--   (hogbucks_measure), as they were when they were paid, never the record
--   read again later (a ride deleted, edited and restored pays again with a
--   fresh snapshot, at no gain over a new ride, which the physical bounds
--   already allow for): zone minutes are the seconds each workout was paid for in each zone
--   (`detail.paid_s`, after the database's own caps), Zone 3 counting three a
--   minute, whatever the rates are tuned to; days trained are UTC days with 10
--   paid minutes in all; the longest ride is a ride's paid time; the 20-minute
--   power and kilojoules are what hogbucks_earn kept from the record as it
--   paid it (`detail.snap`, *_hogbucks.sql: the best 20 minutes under the
--   ride's maximum and 600 W, the work under 600 W for the time paid); a
--   workout paid before that was kept is unmeasured, never 0 and never read
--   from the record. Late uploads count for two days after a window ends
--   (SETTLE_GRACE), then it settles.
-- - The crew book in Hogbucks (Ray's tweak: a dollar figure stays, settled
--   outside the app as before, and is never on the iPhone): crew_bets has a
--   currency. A Hogbucks bet goes through the same pricing and rules
--   (crew_check_bet), never names either party (a rider's own split is their
--   own word, so nobody is paid in Hogbucks by what they report about
--   themselves), and the database grades it from the field and the results
--   and pays it (hogbucks_settle_race), the way core/crew-race/book.ts grades
--   a dollar bet, once results are final (a week after race day). The bookie
--   takes Hogbucks bets only once they say so (set_book_hogbucks), and then
--   pays 5,000 at most on a bet and owes 10,000 at most on any one rider in
--   Hogbucks. Older apps see dollar bets only
--   (crew_race_bets); this one reads both (crew_book_bets).
-- - Stakes are held when a bet is made or taken (ledger kind `stake`), under
--   both riders' locks in a fixed order (least uid first), never below zero,
--   never while the piggy bank is below zero or a deleted workout is still
--   owed for, never from tips or what was won from other riders in the last
--   30 days (hogbucks_wagerable, from *_hogbucks_watch.sql), only by a rider
--   who could tip (1,000 on the lifetime meter and an account a week old, so
--   made-up friends can't pool Hogbucks through bets either), and 1,000 at
--   most a bet (Ray: no cap on what's held at once); the other side of a
--   Hogbucks book bet, or an offer's taker, risks 5,000 at most. A bet whose
--   owner's account goes before it settles, or a Hogbucks book bet cancelled
--   or cleared, gives every stake back (triggers); a crew going leaves its
--   bounties to settle as they would.
-- - Stakes given back are `refund` rows, and what a rider takes from other
--   riders is a `win` row, never in the lifetime meter, at most 1,500 a UTC
--   day across bets and dares together (the dares' `dare_won` rows count too;
--   past it, the rest goes back to whoever staked it). The house hog
--   (hogbucks_set_house, the rider's choice): 5 % of what they win goes to the
--   Big Hog.
-- - The Big Hog (hogbucks_big_hog_feed): any amount, fed by everyone and by the
--   house hog; one total for the whole community (hogbucks_big_hog).
-- - The crew pot (hogbucks_crew_pot): a crew's own balance, fed by dues (any
--   crew-mate, hogbucks_crew_dues) and missed stakes. Only the captain spends
--   it, on crew things from the price list (kind `crew`: the banner's
--   upgrades, hogbucks_crew_buy).
-- - Hog of the week: the crew-mate with the most zone minutes in the last UTC
--   week (among those who show their meter, Share my rides with heart rate,
--   the card's `meter`, and could tip) earns 150 and the crown on the banner,
--   settled lazily when the crew is read (hogbucks_crew), from the Wednesday
--   after (two days for late uploads); paid once a week however many crews
--   they top, and only in a crew where three or more who could tip trained
--   10 paid minutes that week.
-- - Crew race finish (hogbucks_race_finish): 500 for finishing the crew's
--   race, once results are final (a week after race day), once a month at
--   most, for a race set a week or more before it started with another rider
--   in it who could tip, by a rider who could tip, and only with a paid
--   workout on race day at least half the bike split and 45 minutes (or the
--   kind's own minimum) long; the smack board says so, with the bike split
--   the rider gave (nothing of the workout's, which crew-mates who aren't
--   friends would read).
-- - The hype train (hogbucks_hype_chip, the tray's gift-hype): watchers in the
--   room chip Hogbucks into a pot while the rider rides a workout (only those
--   who may tip: 1,000 earned and an account a week old); if the rider's paid
--   ride that was going when the train began lasted the workout's length, the
--   pot is theirs (as tips, so not wagerable for 30 days, within what's left of
--   the UTC day's 1,500 in tips), otherwise every chip goes back
--   (hogbucks_hype_settle).
-- Run once over the schema; it can run again safely.

-- PR 3's rule for what can go on a bet (tips can't): the migration stops here without it
do $$ begin perform 'public.hogbucks_wagerable(uuid)'::regprocedure; end $$;

-- Kinds: every kind an earlier migration added stays, whatever order they ran in ---------------

do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_ledger'::regclass and c.conname = 'hogbucks_ledger_kind_check'
    union select l.kind from public.hogbucks_ledger l
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip',
                              'stake', 'refund', 'win', 'bighog', 'dues', 'side'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);

  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_prices'::regclass and c.conname = 'hogbucks_prices_kind_check'
    union select p.kind from public.hogbucks_prices p
    union select unnest(array['wear', 'keep', 'use', 'timed', 'burn', 'gift', 'prank', 'tip', 'shave', 'crew', 'hype'])
  ) x;
  alter table public.hogbucks_prices drop constraint if exists hogbucks_prices_kind_check;
  execute format('alter table public.hogbucks_prices add constraint hogbucks_prices_kind_check check (kind in (%s))', kinds);

  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.crew_posts'::regclass and c.conname = 'crew_posts_kind_check'
    union select p.kind from public.crew_posts p
    union select unnest(array['post', 'joined', 'bet', 'took', 'result', 'bookie', 'square',
                              'hogbet', 'hogtook', 'bounty', 'called', 'hogweek', 'finish', 'dues', 'upgrade'])
  ) x;
  alter table public.crew_posts drop constraint if exists crew_posts_kind_check;
  execute format('alter table public.crew_posts add constraint crew_posts_kind_check check (kind in (%s))', kinds);
end $$;

-- What the crew pot buys (core/hogbucks/crew-pot.ts; 5,000 in the spec, half again by Ray's price plan) and the hype
-- train (core/hogbucks/hype.ts): `active` is the app's `ready`, a test keeps them the same. Bought from the crew pot by
-- its captain (hogbucks_crew_buy) or chipped in from the watch tray (hogbucks_hype_chip), never through hogbucks_buy.
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('crew-banner', 7500, 'crew', null, true, false),
  ('crew-boar', 7500, 'crew', null, true, false),
  ('crew-jersey', 7500, 'crew', null, true, false),
  ('gift-hype', null, 'hype', null, true, false)
on conflict (item) do update set price = excluded.price, kind = excluded.kind, days = excluded.days, active = excluded.active, secret = excluded.secret;

-- Tables -----------------------------------------------------------------------------------------

-- the house hog: 5 % of what the rider wins goes to the Big Hog (their choice, off until they pick it)
alter table public.hogbucks_wallets add column if not exists house boolean not null default false;

-- the Big Hog: one total for the whole community, fed by anyone and by the house hog
create table if not exists public.hogbucks_big_hog (
  id         boolean     primary key default true check (id),
  total      bigint      not null default 0 check (total >= 0),
  feeds      bigint      not null default 0 check (feeds >= 0),
  updated_at timestamptz not null default now()
);
insert into public.hogbucks_big_hog (id) values (true) on conflict (id) do nothing;
-- missed stakes with no crew to take them, given to the Big Hog once each
create table if not exists public.hogbucks_bighog_missed (
  ref    text        primary key,
  amount integer     not null check (amount > 0),
  at     timestamptz not null default now()
);

-- head to heads, bounties and called shots
create table if not exists public.hogbucks_bets (
  id         uuid        primary key default gen_random_uuid(),
  kind       text        not null check (kind in ('h2h', 'bounty', 'call')),
  -- zone: zone minutes; days: days trained; longest: the longest ride; ftp20: 20-minute power; kj: kilojoules;
  -- power: an outdoor ride's average power (a call)
  metric     text        not null check (metric in ('zone', 'days', 'longest', 'ftp20', 'kj', 'power')),
  owner      uuid        not null references public.profiles (user_id) on delete cascade,
  -- a bounty's crew, or the crew a shot was called in (its pot takes a miss); a crew going leaves its bets to settle
  crew_id    uuid        references public.crews (id) on delete set null,
  stake      integer     not null check (stake between 1 and 1000),
  -- ftp20: the challenger's mark, W; a call: what was called
  target     numeric     check (target is null or target between 0 and 100000),
  -- the window measured: a head to head from when it's taken, a bounty next UTC week, a call the next day
  starts_at  timestamptz not null,
  ends_at    timestamptz not null check (ends_at > starts_at),
  -- asked (a head to head waiting for its friend), open (a bounty taking entries), on, settled, void (all back),
  -- declined, cancelled
  status     text        not null check (status in ('asked', 'open', 'on', 'settled', 'void', 'declined', 'cancelled')),
  -- one per tap: the same key again says what it made
  tap        text        not null check (tap ~ '^[A-Za-z0-9-]{8,64}$'),
  -- how it came out: scores, who won, the workout that decided a call
  result     jsonb       check (result is null or octet_length(result::text) <= 4096),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (owner, tap)
);
create index if not exists hogbucks_bets_crew on public.hogbucks_bets (crew_id, created_at desc) where crew_id is not null;
create index if not exists hogbucks_bets_due on public.hogbucks_bets (ends_at) where status in ('asked', 'open', 'on');
-- (a database that ran a draft of this file has its bets go with their crew)
alter table public.hogbucks_bets drop constraint if exists hogbucks_bets_crew_id_fkey;
alter table public.hogbucks_bets add constraint hogbucks_bets_crew_id_fkey foreign key (crew_id) references public.crews (id) on delete set null;
-- what a rider took from other riders today: the shared daily cap
create index if not exists hogbucks_ledger_win on public.hogbucks_ledger (user_id, at) where kind = 'win';

create table if not exists public.hogbucks_bet_riders (
  bet_id    uuid        not null references public.hogbucks_bets (id) on delete cascade,
  user_id   uuid        not null references public.profiles (user_id) on delete cascade,
  -- asked: a head to head's friend, not yet in; in: their stake is held
  status    text        not null check (status in ('asked', 'in', 'declined')),
  joined_at timestamptz,
  score     numeric,
  payout    integer,
  primary key (bet_id, user_id)
);
create index if not exists hogbucks_bet_riders_user on public.hogbucks_bet_riders (user_id);

-- a crew's pot: dues, missed stakes and what the captain spent, one row each; the balance is their sum
create table if not exists public.hogbucks_crew_pot (
  id      bigint      generated always as identity primary key,
  crew_id uuid        not null references public.crews (id) on delete cascade,
  at      timestamptz not null default now(),
  kind    text        not null check (kind in ('dues', 'missed', 'spend')),
  amount  integer     not null,
  user_id uuid        references public.profiles (user_id) on delete set null,
  ref     text        not null check (char_length(ref) between 1 and 200),
  detail  jsonb       check (detail is null or octet_length(detail::text) <= 2048),
  unique (crew_id, ref)
);

-- what a crew's captain bought from its pot
create table if not exists public.hogbucks_crew_owned (
  crew_id   uuid        not null references public.crews (id) on delete cascade,
  item      text        not null references public.hogbucks_prices (item),
  bought_at timestamptz not null default now(),
  bought_by uuid        references public.profiles (user_id) on delete set null,
  primary key (crew_id, item)
);

-- hog of the week, once a week per crew: who topped it (several on a tie), worked out from the Wednesday after
create table if not exists public.hogbucks_hog_week (
  crew_id uuid        not null references public.crews (id) on delete cascade,
  -- the Monday the UTC week began
  week    date        not null,
  winners uuid[]      not null default '{}',
  at      timestamptz not null default now(),
  primary key (crew_id, week)
);

-- the hype train: a pot for one ride, chipped into by watchers in the room
create table if not exists public.hogbucks_hype (
  id         uuid        primary key default gen_random_uuid(),
  rider      uuid        not null references public.profiles (user_id) on delete cascade,
  -- the room's key when it began (a new key each ride)
  room       text        not null,
  -- the workout's length as the first watcher saw it (the room's hello), s
  length_s   integer     not null check (length_s between 300 and 43200),
  started_at timestamptz not null default now(),
  status     text        not null default 'on' check (status in ('on', 'paid', 'back')),
  settled_at timestamptz,
  result     jsonb       check (result is null or octet_length(result::text) <= 2048),
  unique (rider, room)
);
create table if not exists public.hogbucks_hype_chips (
  hype_id uuid        not null references public.hogbucks_hype (id) on delete cascade,
  user_id uuid        not null references public.profiles (user_id) on delete cascade,
  tap     text        not null check (tap ~ '^[A-Za-z0-9-]{8,64}$'),
  amount  integer     not null check (amount between 1 and 1000),
  at      timestamptz not null default now(),
  primary key (hype_id, user_id, tap)
);

-- the crew book in Hogbucks
alter table public.crew_bets add column if not exists currency text not null default 'usd';
alter table public.crew_bets drop constraint if exists crew_bets_currency_check;
alter table public.crew_bets add constraint crew_bets_currency_check check (currency in ('usd', 'hog'));
-- a dollar bet is $1 to $100 as before; a Hogbucks bet 1 to 1,000
alter table public.crew_bets drop constraint if exists crew_bets_stake_check;
alter table public.crew_bets add constraint crew_bets_stake_check check (stake between 1 and 1000 and (currency = 'hog' or stake <= 100));
-- what the other side holds for a Hogbucks bet: the bet's winnings at its odds
alter table public.crew_bets add column if not exists held integer check (held is null or held >= 0);
-- one per tap (Hogbucks bets): the same key again says what it placed
alter table public.crew_bets add column if not exists tap text check (tap is null or tap ~ '^[A-Za-z0-9-]{8,64}$');
create unique index if not exists crew_bets_tap on public.crew_bets (bettor, tap) where tap is not null;
-- when the database paid a Hogbucks bet out, and how it came out
alter table public.crew_bets add column if not exists hog_settled_at timestamptz;
alter table public.crew_bets add column if not exists hog_outcome text check (hog_outcome is null or hog_outcome in ('won', 'lost', 'push', 'void'));
-- what the winner of a Hogbucks bet was paid (the `win` row) and what they'd have won without the day's cap
alter table public.crew_bets add column if not exists hog_paid integer check (hog_paid is null or hog_paid >= 0);
alter table public.crew_bets add column if not exists hog_wanted integer check (hog_wanted is null or hog_wanted >= 0);
-- the bookie who said they'll take Hogbucks bets (the book takes them while that's still the bookie)
alter table public.crew_races add column if not exists hog_bookie uuid references public.profiles (user_id) on delete set null;

alter table public.hogbucks_big_hog enable row level security;
alter table public.hogbucks_bighog_missed enable row level security;
revoke all on public.hogbucks_bighog_missed from public, anon, authenticated;
alter table public.hogbucks_bets enable row level security;
alter table public.hogbucks_bet_riders enable row level security;
alter table public.hogbucks_crew_pot enable row level security;
alter table public.hogbucks_crew_owned enable row level security;
alter table public.hogbucks_hog_week enable row level security;
alter table public.hogbucks_hype enable row level security;
alter table public.hogbucks_hype_chips enable row level security;
revoke all on public.hogbucks_big_hog, public.hogbucks_bets, public.hogbucks_bet_riders, public.hogbucks_crew_pot,
  public.hogbucks_crew_owned, public.hogbucks_hog_week, public.hogbucks_hype, public.hogbucks_hype_chips
  from public, anon, authenticated;

-- Holding and paying ------------------------------------------------------------------------------

/** Takes each rider's Hogbucks lock once, least uid first, so two functions locking the same riders never cross. */
create or replace function public.hogbucks_lock(p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u text;
begin
  for u in select distinct x::text from unnest(p_users) x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(u));
  end loop;
end $$;

/**
 * A hold's refusal where it isn't a bet (the hype train, `hype`; a crew's pot, `dues`), in words with no betting word
 * in them, as the iPhone shows them: `p_code` is hogbucks_stake_problem's reason, `p_n` the number it names.
 */
create or replace function public.hogbucks_hold_words(p_for text, p_code text, p_n bigint) returns text
language sql immutable set search_path = '' as $$
  select case p_code
    when 'small' then 'Put in at least 1.'
    when 'earned' then case when p_for = 'hype' then 'The hype train opens once you''ve earned 1,000 Hogbucks training.'
                            else 'The crew pot opens once you''ve earned 1,000 Hogbucks training.' end
    when 'young' then case when p_for = 'hype' then 'The hype train opens once your account is a week old.'
                           else 'The crew pot opens once your account is a week old.' end
    when 'below' then 'Your piggy bank is below zero. Earn it back first.'
    when 'owed' then format('You owe %s from a deleted workout. Your next workouts pay it off first.', to_char(p_n, 'FM999,999,999'))
    when 'tips' then case when p_for = 'hype'
                          then format('You can put %s on a hype train right now; tips and what came from other riders in the last 30 days don''t count.', to_char(greatest(p_n, 0), 'FM999,999,999'))
                          else format('You can put %s in the crew pot right now; tips and what came from other riders in the last 30 days don''t count.', to_char(greatest(p_n, 0), 'FM999,999,999')) end
    when 'short' then format('%s to go.', to_char(p_n, 'FM999,999,999'))
  end
$$;

/**
 * Why `p_user` can't put `p_amount` on a bet (`p_for` `bet`), a hype train (`hype`) or a crew's pot (`dues`), in words,
 * or null when they can: only a rider who could tip, never while the piggy bank is below zero or a deleted workout is
 * still owed for, never below zero, never from tips or what came from other riders lately. `p_you` words it to the
 * rider asking; otherwise it's about the other side. Only a bet's words name a bet. The caller holds the rider's lock.
 */
drop function if exists public.hogbucks_stake_problem(uuid, integer, boolean);
create or replace function public.hogbucks_stake_problem(p_user uuid, p_amount integer, p_you boolean, p_for text default 'bet') returns text
language plpgsql security definer set search_path = '' as $$
declare
  bal bigint;
  owes integer;
  can bigint;
  code text;
  n bigint;
begin
  if p_amount is null or p_amount < 1 then
    code := 'small';
  else
    perform public.hogbucks_wallet(p_user);
    -- the hungry hog eats first, as for buying, so the balance checked is the one that's really there
    perform public.hogbucks_feed_hog(p_user);
    bal := public.hogbucks_balance(p_user);
    select w.owed into owes from public.hogbucks_wallets w where w.user_id = p_user;
    can := public.hogbucks_wagerable(p_user);
    -- as for tips (*_hogbucks_watch.sql): only a rider who's trained for it, on an account a week old
    if (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user and l.earned) < 1000 then
      code := 'earned';
    elsif not exists (select 1 from auth.users u where u.id = p_user and u.created_at <= now() - interval '7 days') then
      code := 'young';
    elsif bal < 0 then
      code := 'below';
    elsif coalesce(owes, 0) > 0 then
      code := 'owed';
      n := owes;
    elsif can < p_amount then
      code := case when bal >= p_amount then 'tips' else 'short' end;
      n := case when bal >= p_amount then greatest(can, 0) else p_amount - bal end;
    else
      return null;
    end if;
  end if;
  if coalesce(p_for, 'bet') <> 'bet' then
    return public.hogbucks_hold_words(p_for, code, n);
  end if;
  return case code
    when 'small' then 'A stake is at least 1.'
    when 'earned' then case when p_you then 'Bets open once you''ve earned 1,000 Hogbucks training.' else 'They can''t bet until they''ve earned 1,000 Hogbucks training.' end
    when 'young' then case when p_you then 'Bets open once your account is a week old.' else 'They can''t bet until their account is a week old.' end
    when 'below' then case when p_you then 'You lost a dare. Earn it back before you bet anything.' else 'They lost a dare, so they can''t bet until they earn it back.' end
    when 'owed' then case when p_you then format('You owe %s from a deleted workout. Your next workouts pay it off first.', to_char(n, 'FM999,999,999'))
                          else 'They owe Hogbucks from a deleted workout, so they can''t bet right now.' end
    when 'tips' then case when p_you then format('Tips and what you''ve won in the last 30 days can''t go on a bet. You''ve got %s you can stake.', to_char(n, 'FM999,999,999'))
                          else 'They don''t have that much to stake.' end
    when 'short' then case when p_you then format('%s to go.', to_char(n, 'FM999,999,999')) else 'They don''t have that much to stake.' end
  end;
end $$;

/**
 * Holds a stake (a `stake` row under `p_ref`, once; `p_kind` `dues` for what goes to a crew's pot for good), or refuses
 * in words. The caller holds the rider's lock.
 */
create or replace function public.hogbucks_hold(p_user uuid, p_amount integer, p_ref text, p_detail jsonb, p_you boolean, p_refusal text default null,
                                                 p_kind text default 'stake')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  problem text;
begin
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = p_user and l.ref = p_ref) then
    return;
  end if;
  -- a hype train's chip and a crew's dues are refused in their own words, never a bet's (the iPhone shows them)
  problem := public.hogbucks_stake_problem(p_user, p_amount, p_you,
                                           case when p_kind = 'dues' then 'dues' when p_ref like 'stake:hype:%' then 'hype' else 'bet' end);
  if problem is not null then
    raise exception '%', coalesce(p_refusal, problem) using errcode = 'P0001';
  end if;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values (p_user, p_kind, -p_amount, p_ref, p_detail);
end $$;

/** Adds to the Big Hog's total. */
create or replace function public.hogbucks_big_hog_add(p_amount bigint) returns void
language sql security definer set search_path = '' as $$
  update public.hogbucks_big_hog set total = total + greatest(p_amount, 0), feeds = feeds + 1, updated_at = now() where id
$$;

/**
 * Pays `p_amount` back or out to a rider (a `refund` or a `win`, never in the lifetime meter), once under `p_ref`,
 * paying off anything they owe first. A win's `p_profit` (what came on top of their own stake) feeds the Big Hog 5 %
 * when the rider picked the house hog, never taking them below zero. Riders whose account has gone are skipped. The
 * caller holds the rider's lock. Returns what was paid (0 when it was paid already).
 */
drop function if exists public.hogbucks_pay(uuid, text, integer, integer, text, jsonb);

/** Whether a rider could tip, and so bet or count for a crew's rewards: 1,000 on the lifetime meter and a week-old account. */
create or replace function public.hogbucks_bets_may(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = p_user and l.earned) >= 1000
     and exists (select 1 from auth.users u where u.id = p_user and u.created_at <= now() - interval '7 days')
$$;

/** What a rider took from other riders today (UTC): bets' `win` and the dares' `dare_won` rows, the one shared cap. */
create or replace function public.hogbucks_bets_won_today(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind in ('win', 'dare_won') and l.at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
$$;

/** What a Hogbucks stake wins at American odds, whole Hogbucks rounded down, in exact arithmetic (the app's hogProfit). */
create or replace function public.hogbucks_hog_profit(p_stake integer, p_odds integer) returns integer
language sql immutable set search_path = '' as $$
  select case when p_stake is null or p_odds is null or abs(p_odds) < 100 then 0
              when p_odds > 0 then floor(p_stake::numeric * p_odds / 100)
              else floor(p_stake::numeric * 100 / abs(p_odds)) end::integer
$$;

/**
 * Gives a rider Hogbucks of their own back (a `refund`, never in the meter), once under `p_ref`, paying off what they
 * owe first. Riders whose account has gone are skipped. Under the rider's lock (it takes it; callers hold it
 * already). Returns what it gave.
 */
create or replace function public.hogbucks_pay_back(p_user uuid, p_amount integer, p_ref text, p_detail jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if p_amount is null or p_amount <= 0 or p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    return 0;
  end if;
  -- the rider's own lock (hogbucks_lock's keys; held already by every caller, so this only makes sure)
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user::text));
  perform public.hogbucks_wallet(p_user);
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref, detail) values (p_user, 'refund', p_amount, false, p_ref, p_detail)
    on conflict (user_id, ref) do nothing;
  if not found then
    return 0;
  end if;
  perform public.hogbucks_pay_owed(p_user, p_amount, now(), p_ref);
  return p_amount;
end $$;

/**
 * Pays a rider what they won from other riders (a `win`, never in the meter), once under `p_ref`, as far as the shared
 * cap allows: 1,500 a UTC day from other riders, bets and dares together. Pays off what they owe first; the house hog
 * takes 5 % when they picked it, never taking them below zero. Returns what it paid (what it paid before, asked again);
 * the caller gives the rest back to whoever staked it. Under the winner's lock (it takes it; callers hold it already).
 */
create or replace function public.hogbucks_pay_win(p_user uuid, p_amount integer, p_ref text, p_detail jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  give integer;
  cut integer;
  was integer;
begin
  if p_amount is null or p_amount <= 0 or p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    return 0;
  end if;
  -- the winner's own lock, the dares' too (hogbucks_lock's keys): the shared cap is read and written under it, so
  -- neither side can race it (every caller holds it already; this only makes sure)
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user::text));
  select l.amount into was from public.hogbucks_ledger l where l.user_id = p_user and l.ref = p_ref;
  if found then
    return was;
  end if;
  give := least(p_amount, greatest(0, 1500 - public.hogbucks_bets_won_today(p_user)))::integer;
  if give <= 0 then
    return 0;
  end if;
  perform public.hogbucks_wallet(p_user);
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref, detail) values (p_user, 'win', give, false, p_ref, p_detail);
  perform public.hogbucks_pay_owed(p_user, give, now(), p_ref);
  if (select w.house from public.hogbucks_wallets w where w.user_id = p_user) then
    cut := least(floor(give * 0.05)::integer, greatest(public.hogbucks_balance(p_user), 0)::integer);
    if cut > 0 then
      insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
        values (p_user, 'bighog', -cut, 'house:' || p_ref, jsonb_build_object('house', true, 'from', p_ref))
        on conflict (user_id, ref) do nothing;
      if found then
        perform public.hogbucks_big_hog_add(cut);
      end if;
    end if;
  end if;
  return give;
end $$;

/** Puts Hogbucks in a crew's pot, once under `p_ref`. */
create or replace function public.hogbucks_pot_add(p_crew uuid, p_kind text, p_amount integer, p_user uuid, p_ref text, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_amount = 0 then
    return;
  end if;
  -- never into a crew that has gone: the caller sends it elsewhere first, or refuses
  if not exists (select 1 from public.crews c where c.id = p_crew) then
    raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
  end if;
  insert into public.hogbucks_crew_pot (crew_id, kind, amount, user_id, ref, detail) values (p_crew, p_kind, p_amount, p_user, p_ref, p_detail)
    on conflict (crew_id, ref) do nothing;
end $$;

/**
 * Takes a crew's row for share without ever waiting on it: 'held', 'busy' while something else holds it (a crew being
 * deleted, whose triggers then want riders' locks the caller already holds: waiting would be a deadlock the deletion
 * could lose), or 'gone'. Every lock on a crew's row in this file goes through here.
 */
create or replace function public.hogbucks_bets_crew_take(p_crew uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform 1 from public.crews c where c.id = p_crew for share skip locked;
  if found then
    return 'held';
  end if;
  return case when exists (select 1 from public.crews c where c.id = p_crew) then 'busy' else 'gone' end;
end $$;

/** A missed stake: into the crew's pot when it has one still, otherwise to the Big Hog. */
create or replace function public.hogbucks_missed(p_crew uuid, p_amount integer, p_user uuid, p_ref text, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_amount is null or p_amount <= 0 then
    return;
  end if;
  -- the caller took the crew's row before the bet's (settle does); a crew being deleted right now is skipped, not waited on
  if p_crew is not null and public.hogbucks_bets_crew_take(p_crew) = 'held' then
    perform public.hogbucks_pot_add(p_crew, 'missed', p_amount, p_user, p_ref, p_detail);
  else
    -- the stake already left the piggy bank as it was held: only the Big Hog's total grows, once per ref
    if not exists (select 1 from public.hogbucks_bighog_missed m where m.ref = p_ref) then
      insert into public.hogbucks_bighog_missed (ref, amount) values (p_ref, p_amount) on conflict do nothing;
      perform public.hogbucks_big_hog_add(p_amount);
    end if;
  end if;
end $$;

/** A crew's pot. */
create or replace function public.hogbucks_pot_balance(p_crew uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount::bigint), 0) from public.hogbucks_crew_pot p where p.crew_id = p_crew
$$;

/** A paid workout's record, from its ledger ref (workout:<kind>:<key>[#n]): db:rides or db:activities, and its key. */
create or replace function public.hogbucks_workout_of(p_ref text, out kind text, out key text)
language sql immutable set search_path = '' as $$
  select split_part(x.b, ':', 2) || ':' || split_part(x.b, ':', 3),
         substr(x.b, char_length(split_part(x.b, ':', 1) || split_part(x.b, ':', 2) || split_part(x.b, ':', 3)) + 4)
  from (select split_part(p_ref, '#', 1) as b) x
$$;

-- What the database can measure ---------------------------------------------------------------------

/**
 * One rider's measure over [p_from, p_to), from their paid workouts that still stand (a deleted workout's taken back):
 * zone minutes (each zone's paid seconds times its number, over 60), days trained (UTC days with 10 paid minutes or
 * more), the longest ride (minutes paid), kilojoules (a ride's work, never past 600 W for its length) or the best
 * 20-minute power (a paid ride's own curve at 1,200 s, never past its maximum or 600 W). The records read are the
 * rider's own, bounded by what's physically possible, as the earning is.
 */
create or replace function public.hogbucks_measure(p_user uuid, p_metric text, p_from timestamptz, p_to timestamptz) returns numeric
language sql stable security definer set search_path = '' as $$
  with paid as (
    select l.ref, l.dated,
           case when jsonb_typeof(l.detail -> 'snap') = 'object' then l.detail -> 'snap' end as snap,
           (public.hogbucks_workout_of(l.ref)).kind as kind,
           (select coalesce(sum(public.hogbucks_num(x.v)), 0) from jsonb_array_elements(case when jsonb_typeof(l.detail -> 'paid_s') = 'array' then l.detail -> 'paid_s' else '[]'::jsonb end) x(v)) as paid_s,
           (select coalesce(sum(public.hogbucks_num(x.v) * x.i), 0) from jsonb_array_elements(case when jsonb_typeof(l.detail -> 'paid_s') = 'array' then l.detail -> 'paid_s' else '[]'::jsonb end) with ordinality x(v, i)) / 60.0 as zone_min
    from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind = 'earn' and l.dated >= p_from and l.dated < p_to
      and not public.hogbucks_taken_back(p_user, l.ref)
  )
  select case p_metric
    when 'zone' then (select coalesce(round(sum(zone_min), 1), 0) from paid)
    when 'secs' then (select coalesce(sum(paid_s), 0) from paid)
    -- a day counts with 10 paid minutes in all
    when 'days' then (select count(*) from (select (dated at time zone 'utc')::date as d from paid group by 1 having sum(paid_s) >= 600) x)
    -- a ride: a CrankHog ride by its ref, or what the earn kept of an activity's kind
    when 'longest' then (select coalesce(round(max(paid_s) / 60.0, 1), 0) from paid where kind = 'db:rides' or snap ->> 'ride' = 'true')
    -- what the earn kept as it paid: a workout paid before that is unmeasured, never 0
    when 'kj' then (select coalesce(round(sum(public.hogbucks_num(snap -> 'kj'))), 0) from paid
                    where (kind = 'db:rides' or snap ->> 'ride' = 'true') and public.hogbucks_num(snap -> 'kj') is not null)
    when 'ftp20' then (select coalesce(max(public.hogbucks_num(snap -> 'p1200')), 0) from paid where public.hogbucks_num(snap -> 'p1200') is not null)
    else 0 end
$$;

-- late uploads count for two days after a window ends
create or replace function public.hogbucks_settle_grace() returns interval
language sql immutable set search_path = '' as $$ select interval '2 days' $$;

/** The end of the UTC week `p_at` is in (Monday 00:00 UTC), or of the next one when fewer than three days are left. */
create or replace function public.hogbucks_week_end(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case when e - p_at < interval '3 days' then e + interval '7 days' else e end
  from (select (date_trunc('week', p_at at time zone 'utc') + interval '7 days') at time zone 'utc' as e) x
$$;

/** A rider's name as `p_viewer` may see it: "Rider" while a report holds them back, nothing when they're kept apart. */
create or replace function public.hogbucks_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when p.user_id <> (select auth.uid()) and public.held_back('rider', p.user_id) then 'Rider' else p.display_name end
  from public.profiles p where p.user_id = p_user
$$;

-- Bets between riders ------------------------------------------------------------------------------

/** No more than 20 bets made a day by one rider (head to heads, bounties, called shots). */
create or replace function public.hogbucks_bets_pace(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.hogbucks_bets b where b.owner = p_user and b.created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s a lot of bets for one day. Try again tomorrow.' using errcode = '54000';
  end if;
end $$;

/** A stake within the caps: 1 to 1,000 a bet (Ray: no cap on what's held at once). */
create or replace function public.hogbucks_check_stake(p_stake integer) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_stake is null or p_stake < 1 or p_stake > 1000 then
    raise exception 'A bet is 1 to 1,000 Hogbucks.' using errcode = '22023';
  end if;
end $$;

/**
 * Challenges a friend to a head to head (`p_metric`: zone, days, longest or ftp20) for `p_stake` each, once per tap
 * (`p_key`). The challenger's stake is held now; the friend's when they take it, and the window runs from then to the
 * end of the UTC week. For ftp20 the mark is the challenger's best 20-minute power of the last 90 days, which the
 * friend has to beat.
 */
create or replace function public.hogbucks_challenge(p_other uuid, p_metric text, p_stake integer, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  bet uuid;
  mark numeric;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a bet.' using errcode = '22023';
  end if;
  select b.id into bet from public.hogbucks_bets b where b.owner = me and b.tap = p_key;
  if bet is not null then
    return bet;
  end if;
  if p_metric is null or p_metric not in ('zone', 'days', 'longest', 'ftp20') then
    raise exception 'That isn''t a head to head CrankHog can judge.' using errcode = '22023';
  end if;
  perform public.hogbucks_check_stake(p_stake);
  if p_other is null or p_other = me or not public.are_friends(me, p_other) or public.is_banned(p_other) then
    raise exception 'You can only challenge a friend.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_lock(array[me]);
  perform public.hogbucks_bets_pace(me);
  if p_metric = 'ftp20' then
    mark := public.hogbucks_measure(me, 'ftp20', now() - interval '90 days', now());
    if coalesce(mark, 0) <= 0 then
      raise exception 'You need a 20-minute power from a ride CrankHog paid for in the last 90 days.' using errcode = 'P0001';
    end if;
  end if;
  bet := gen_random_uuid();
  perform public.hogbucks_hold(me, p_stake, 'stake:bet:' || bet, jsonb_build_object('bet', bet, 'kind', 'h2h'), true);
  insert into public.hogbucks_bets (id, kind, metric, owner, stake, target, starts_at, ends_at, status, tap)
    values (bet, 'h2h', p_metric, me, p_stake, mark, now(), public.hogbucks_week_end(now()), 'asked', p_key);
  insert into public.hogbucks_bet_riders (bet_id, user_id, status, joined_at) values (bet, me, 'in', now()), (bet, p_other, 'asked', null);
  return bet;
end $$;

/** The friend takes a head to head (their stake held, the window starting now) or turns it down (the stake goes back). */
create or replace function public.hogbucks_answer_challenge(p_bet uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  b public.hogbucks_bets;
  mine text;
begin
  select * into b from public.hogbucks_bets x where x.id = p_bet;
  select r.status into mine from public.hogbucks_bet_riders r where r.bet_id = p_bet and r.user_id = me;
  if b.id is null or mine is null or b.kind <> 'h2h' then
    raise exception 'That bet isn''t there any more.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_lock(array[b.owner, me]);
  -- skipped while a deletion's trigger or a settle holds it, rather than waiting on it in the wrong order
  select * into b from public.hogbucks_bets x where x.id = p_bet for update skip locked;
  if not found and exists (select 1 from public.hogbucks_bets x where x.id = p_bet) then
    raise exception 'That challenge is being settled or changed right now. Try again in a moment.' using errcode = 'P0001';
  end if;
  select r.status into mine from public.hogbucks_bet_riders r where r.bet_id = p_bet and r.user_id = me;
  -- answered already: the same answer again changes nothing
  if (mine = 'in' and coalesce(p_accept, false)) or (mine = 'declined' and not coalesce(p_accept, false)) then
    return;
  end if;
  if b.status <> 'asked' or mine <> 'asked' then
    raise exception 'That bet isn''t waiting for you any more.' using errcode = 'P0001';
  end if;
  if not coalesce(p_accept, false) then
    update public.hogbucks_bet_riders set status = 'declined' where bet_id = p_bet and user_id = me;
    update public.hogbucks_bets set status = 'declined', settled_at = now() where id = p_bet;
    perform public.hogbucks_pay_back(b.owner, b.stake, 'back:bet:' || b.id || ':' || b.owner, jsonb_build_object('bet', b.id, 'why', 'declined'));
    return;
  end if;
  if now() >= b.ends_at - interval '1 day' then
    raise exception 'That challenge ran out before it was taken.' using errcode = 'P0001';
  end if;
  if not public.are_friends(me, b.owner) then
    raise exception 'That bet isn''t there any more.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_hold(me, b.stake, 'stake:bet:' || b.id, jsonb_build_object('bet', b.id, 'kind', 'h2h'), true);
  update public.hogbucks_bet_riders set status = 'in', joined_at = now() where bet_id = p_bet and user_id = me;
  update public.hogbucks_bets set status = 'on', starts_at = now(), ends_at = public.hogbucks_week_end(now()) where id = p_bet;
end $$;

/**
 * Posts a bounty in a crew (Ray's tweak: a head to head anyone in the crew enters by putting up the same stake): next
 * UTC week's most zone minutes (`zone`) or kilojoules (`kj`), entries until the week starts. The poster's stake is held.
 */
create or replace function public.hogbucks_post_bounty(p_crew uuid, p_metric text, p_stake integer, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  bet uuid;
  starts timestamptz := (date_trunc('week', now() at time zone 'utc') + interval '7 days') at time zone 'utc';
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a bet.' using errcode = '22023';
  end if;
  select b.id into bet from public.hogbucks_bets b where b.owner = me and b.tap = p_key;
  if bet is not null then
    return bet;
  end if;
  if p_metric is null or p_metric not in ('zone', 'kj') then
    raise exception 'A bounty is on zone minutes or kilojoules.' using errcode = '22023';
  end if;
  perform public.hogbucks_check_stake(p_stake);
  if p_crew is null or not public.in_crew(p_crew, me) then
    raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_lock(array[me]);
  perform public.hogbucks_bets_pace(me);
  bet := gen_random_uuid();
  perform public.hogbucks_hold(me, p_stake, 'stake:bet:' || bet, jsonb_build_object('bet', bet, 'kind', 'bounty'), true);
  insert into public.hogbucks_bets (id, kind, metric, owner, crew_id, stake, starts_at, ends_at, status, tap)
    values (bet, 'bounty', p_metric, me, p_crew, p_stake, starts, starts + interval '7 days', 'open', p_key);
  insert into public.hogbucks_bet_riders (bet_id, user_id, status, joined_at) values (bet, me, 'in', now());
  perform public.crew_line(p_crew, me, 'bounty', jsonb_build_object('bet', bet, 'metric', p_metric, 'stake', p_stake, 'what', 'posted'));
  return bet;
end $$;

/** Enters a crew-mate's bounty with the same stake, before its week starts (twenty at most). */
create or replace function public.hogbucks_enter_bounty(p_bet uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  b public.hogbucks_bets;
begin
  -- the rider's own lock, then the bet's row, as cancelling and settling take them: nobody's stake lands on a bet that
  -- was called off or settled meanwhile, and twenty is twenty
  perform public.hogbucks_lock(array[me]);
  -- skipped while a deletion's trigger or a settle holds it, rather than waiting on it in the wrong order
  select * into b from public.hogbucks_bets x where x.id = p_bet for update skip locked;
  if not found and exists (select 1 from public.hogbucks_bets x where x.id = p_bet) then
    raise exception 'That bounty is being settled or changed right now. Try again in a moment.' using errcode = 'P0001';
  end if;
  if b.id is null or b.kind <> 'bounty' or b.crew_id is null or not public.in_crew(b.crew_id, me) then
    raise exception 'That bounty isn''t there any more.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hogbucks_bet_riders r where r.bet_id = p_bet and r.user_id = me and r.status = 'in') then
    return;
  end if;
  if b.status <> 'open' or now() >= b.starts_at then
    raise exception 'Entries closed when the week started.' using errcode = 'P0001';
  end if;
  if public.kept_apart(me, b.owner) then
    raise exception 'That bounty isn''t there any more.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.hogbucks_bet_riders r where r.bet_id = p_bet and r.status = 'in') >= 20 then
    raise exception 'That bounty is full.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_hold(me, b.stake, 'stake:bet:' || b.id, jsonb_build_object('bet', b.id, 'kind', 'bounty'), true);
  insert into public.hogbucks_bet_riders (bet_id, user_id, status, joined_at) values (p_bet, me, 'in', now())
    on conflict (bet_id, user_id) do update set status = 'in', joined_at = now();
  perform public.crew_line(b.crew_id, me, 'bounty', jsonb_build_object('bet', b.id, 'metric', b.metric, 'stake', b.stake, 'what', 'entered'));
end $$;

/**
 * Calls a shot before a workout: its zone minutes (`zone`, counted only on a workout paid by heart rate) or an
 * outdoor ride's average power (`power`, W). The first workout starting in the next day decides it. In a crew
 * (`p_crew`), the smack board hears how it went and a miss goes to the crew's pot.
 */
create or replace function public.hogbucks_call_shot(p_metric text, p_value numeric, p_stake integer, p_crew uuid, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  bet uuid;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a bet.' using errcode = '22023';
  end if;
  select b.id into bet from public.hogbucks_bets b where b.owner = me and b.tap = p_key;
  if bet is not null then
    return bet;
  end if;
  if p_metric is null or p_metric not in ('zone', 'power') then
    raise exception 'Call zone minutes or an outdoor ride''s average power.' using errcode = '22023';
  end if;
  if p_value is null or (p_metric = 'zone' and p_value not between 10 and 5000) or (p_metric = 'power' and p_value not between 30 and 600) then
    raise exception 'That isn''t a call CrankHog can judge.' using errcode = '22023';
  end if;
  perform public.hogbucks_check_stake(p_stake);
  if p_crew is not null and not public.in_crew(p_crew, me) then
    raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
  end if;
  -- under the rider's lock: one shot waiting at a time (the first workout after it decides it), and the day's pace
  perform public.hogbucks_lock(array[me]);
  if exists (select 1 from public.hogbucks_bets b where b.owner = me and b.kind = 'call' and b.status = 'on') then
    raise exception 'You''ve already called a shot. Ride it first.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_bets_pace(me);
  bet := gen_random_uuid();
  perform public.hogbucks_hold(me, p_stake, 'stake:bet:' || bet, jsonb_build_object('bet', bet, 'kind', 'call'), true);
  insert into public.hogbucks_bets (id, kind, metric, owner, crew_id, stake, target, starts_at, ends_at, status, tap)
    values (bet, 'call', p_metric, me, p_crew, p_stake, round(p_value, 1), now(), now() + interval '1 day', 'on', p_key);
  insert into public.hogbucks_bet_riders (bet_id, user_id, status, joined_at) values (bet, me, 'in', now());
  return bet;
end $$;

/** Takes back a head to head nobody has taken yet, or a bounty nobody else has entered: the stake goes back. */
create or replace function public.hogbucks_cancel_bet(p_bet uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  b public.hogbucks_bets;
begin
  perform public.hogbucks_lock(array[me]);
  -- skipped while a deletion's trigger or a settle holds it, rather than waiting on it in the wrong order
  select * into b from public.hogbucks_bets x where x.id = p_bet and x.owner = me for update skip locked;
  if not found and exists (select 1 from public.hogbucks_bets x where x.id = p_bet and x.owner = me) then
    raise exception 'That one is being settled or changed right now. Try again in a moment.' using errcode = 'P0001';
  end if;
  if b.id is null or b.status = 'cancelled' then
    return;
  end if;
  if not (b.status = 'asked' or (b.status = 'open' and not exists (select 1 from public.hogbucks_bet_riders r where r.bet_id = p_bet and r.user_id <> me and r.status = 'in'))) then
    raise exception 'Someone''s in that bet now, so it stands.' using errcode = 'P0001';
  end if;
  update public.hogbucks_bets set status = 'cancelled', settled_at = now() where id = p_bet;
  perform public.hogbucks_pay_back(me, b.stake, 'back:bet:' || b.id || ':' || me, jsonb_build_object('bet', b.id, 'why', 'cancelled'));
end $$;

/** Gives every stake in a bet back (it didn't happen). The caller holds the riders' locks. */
create or replace function public.hogbucks_void_bet(p_bet uuid, p_why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.hogbucks_bets;
  r record;
begin
  select * into b from public.hogbucks_bets x where x.id = p_bet for update skip locked;
  if not found or b.status not in ('asked', 'open', 'on') then
    return;
  end if;
  for r in select x.user_id from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in' loop
    perform public.hogbucks_pay_back(r.user_id, b.stake, 'back:bet:' || b.id || ':' || r.user_id, jsonb_build_object('bet', b.id, 'why', p_why));
  end loop;
  update public.hogbucks_bets set status = 'void', settled_at = now(), result = jsonb_build_object('why', p_why) where id = p_bet;
end $$;

/**
 * Settles a head to head, bounty or called shot once the database can (its window over, and two days for late
 * uploads; a call once its workout is paid, or a day and the grace with none). Anyone may ask; nothing the asker says
 * counts. Idempotent: a settled bet is left as it is. Says how it stands.
 */
create or replace function public.hogbucks_settle(p_bet uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b public.hogbucks_bets;
  riders uuid[];
  r record;
  best numeric;
  winners uuid[];
  losers uuid[];
  pot integer;
  share integer;
  odd integer;
  got numeric;
  won boolean;
  ride record;
  scores jsonb := '{}'::jsonb;
  n integer;
  paid integer;
  excess integer := 0;
  paid_all integer := 0;
  in_crew boolean;
  back_left integer;
  each_back integer;
  i integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into b from public.hogbucks_bets x where x.id = p_bet;
  if b.id is null then
    return 'gone';
  end if;
  if b.status not in ('asked', 'open', 'on') then
    return b.status;
  end if;
  -- every rider's lock, least uid first, then the bet's row, as entering and cancelling take them
  select coalesce(array_agg(x.user_id), '{}') into riders from public.hogbucks_bet_riders x where x.bet_id = p_bet;
  perform public.hogbucks_lock(riders || b.owner);
  -- the crew's row before the bet's, the order a crew going takes them in, each skipped while something else (a
  -- deletion and its triggers, another settle) holds it: 'busy', and the next ask settles it
  if b.crew_id is not null and public.hogbucks_bets_crew_take(b.crew_id) = 'busy' then
    return 'busy';
  end if;
  select * into b from public.hogbucks_bets x where x.id = p_bet for update skip locked;
  if not found then
    return case when exists (select 1 from public.hogbucks_bets x where x.id = p_bet) then 'busy' else 'gone' end;
  end if;
  if b.status not in ('asked', 'open', 'on') then
    return b.status;
  end if;

  -- a challenge nobody took, or a bounty nobody else entered, by the time it would have run: all back
  if b.status = 'asked' and now() >= b.ends_at - interval '1 day' then
    update public.hogbucks_bet_riders set status = 'declined' where bet_id = p_bet and status = 'asked';
    perform public.hogbucks_void_bet(p_bet, 'not taken');
    return 'void';
  end if;
  if b.status = 'open' and now() >= b.starts_at then
    if (select count(*) from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in') < 2 then
      perform public.hogbucks_void_bet(p_bet, 'nobody entered');
      return 'void';
    end if;
    update public.hogbucks_bets set status = 'on' where id = p_bet;
    b.status := 'on';
  end if;
  if b.status <> 'on' then
    return b.status;
  end if;

  if b.kind = 'call' then
    -- the first paid workout that started after the call and within its day decides it, standing or taken back since,
    -- judged by what its earn kept as it paid (never the record, which the rider could rewrite since)
    select l.ref, l.detail, l.dated, (public.hogbucks_workout_of(l.ref)).kind as kind,
           case when jsonb_typeof(l.detail -> 'snap') = 'object' then l.detail -> 'snap' end as snap
      into ride
      from public.hogbucks_ledger l
      where l.user_id = b.owner and l.kind = 'earn' and l.dated >= b.starts_at and l.dated < b.ends_at
      order by l.dated, l.id
      limit 1;
    if ride.ref is null then
      if now() >= b.ends_at + public.hogbucks_settle_grace() then
        perform public.hogbucks_void_bet(p_bet, 'no workout');
        return 'void';
      end if;
      return 'on';
    end if;
    got := null;
    if b.metric = 'zone' then
      -- paid by heart rate (the strap's seconds, or intervals.icu's time in zones), on a record that had heart rate
      if coalesce(ride.detail ->> 'basis', '') in ('hr', 'zones') and coalesce(public.hogbucks_num(ride.snap -> 'avg_hr'), 0) > 0 then
        select coalesce(sum(public.hogbucks_num(x.v) * x.i), 0) / 60.0 into got
          from jsonb_array_elements(case when jsonb_typeof(ride.detail -> 'paid_s') = 'array' then ride.detail -> 'paid_s' else '[]'::jsonb end) with ordinality x(v, i);
      end if;
    elsif ride.kind = 'db:activities' and ride.snap ->> 'ride' = 'true' and ride.snap ->> 'outdoor' = 'true' then
      -- an outdoor ride's average power (ERG doesn't exist outdoors)
      got := public.hogbucks_num(ride.snap -> 'avg_w');
    end if;
    if got is null then
      -- the first workout couldn't be judged (no heart rate for a zone call, not an outdoor ride for a power call):
      -- the call is off, never a miss
      perform public.hogbucks_void_bet(p_bet, 'not judged');
      update public.hogbucks_bets set result = coalesce(result, '{}'::jsonb) || jsonb_build_object('counted', false, 'ride', split_part(ride.ref, '#', 1)) where id = p_bet;
      return 'void';
    end if;
    won := b.target > 0 and abs(got - b.target) <= 0.03 * b.target;
    -- a call made in a crew the owner has since left: a miss feeds the Big Hog, and that crew hears nothing
    in_crew := b.crew_id is not null and exists (select 1 from public.crew_members m where m.crew_id = b.crew_id and m.user_id = b.owner and m.status = 'member');
    update public.hogbucks_bet_riders set score = round(coalesce(got, 0), 1), payout = case when won then b.stake else 0 end
      where bet_id = p_bet and user_id = b.owner;
    update public.hogbucks_bets set status = 'settled', settled_at = now(),
        result = jsonb_build_object('got', round(coalesce(got, 0), 1), 'counted', got is not null, 'won', won, 'ride', split_part(ride.ref, '#', 1),
                                    'to', case when won then null when in_crew then 'pot' else 'bighog' end)
      where id = p_bet;
    if won then
      -- for pride: the stake back, and the crew hears it
      perform public.hogbucks_pay_back(b.owner, b.stake, 'back:bet:' || b.id || ':' || b.owner, jsonb_build_object('bet', b.id, 'why', 'called it'));
    else
      perform public.hogbucks_missed(case when in_crew then b.crew_id end, b.stake, b.owner, 'missed:' || b.id, jsonb_build_object('bet', b.id));
    end if;
    if in_crew and exists (select 1 from public.crews c where c.id = b.crew_id) then
      perform public.crew_line(b.crew_id, b.owner, 'called',
        jsonb_build_object('bet', b.id, 'metric', b.metric, 'target', b.target, 'got', round(coalesce(got, 0), 1), 'counted', got is not null, 'won', won));
    end if;
    return 'settled';
  end if;

  -- head to heads and bounties: once the window and the grace are over
  if now() < b.ends_at + public.hogbucks_settle_grace() then
    return 'on';
  end if;
  select count(*) into n from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in';
  if n < 2 then
    perform public.hogbucks_void_bet(p_bet, 'not enough riders');
    return 'void';
  end if;
  for r in select x.user_id from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in' loop
    got := public.hogbucks_measure(r.user_id, b.metric, b.starts_at, b.ends_at);
    update public.hogbucks_bet_riders set score = got where bet_id = p_bet and user_id = r.user_id;
    scores := scores || jsonb_build_object(r.user_id::text, got);
  end loop;
  if b.kind = 'h2h' and b.metric = 'ftp20' then
    -- the friend has to beat the challenger's mark; anything else is the challenger's
    select x.user_id, x.score into r from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in' and x.user_id <> b.owner;
    winners := case when r.score > b.target then array[r.user_id] else array[b.owner] end;
  else
    select max(x.score) into best from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in';
    select coalesce(array_agg(x.user_id order by x.user_id), '{}') into winners from public.hogbucks_bet_riders x where x.bet_id = p_bet and x.status = 'in' and x.score = best;
    -- nobody did anything, or everyone tied: all back
    if coalesce(best, 0) <= 0 or cardinality(winners) = n then
      perform public.hogbucks_void_bet(p_bet, case when coalesce(best, 0) <= 0 then 'nobody trained' else 'a tie' end);
      update public.hogbucks_bets set result = coalesce(result, '{}'::jsonb) || jsonb_build_object('scores', scores) where id = p_bet;
      return 'void';
    end if;
  end if;
  select coalesce(array_agg(x.user_id order by x.user_id), '{}') into losers from public.hogbucks_bet_riders x
    where x.bet_id = p_bet and x.status = 'in' and not (x.user_id = any (winners));
  pot := n * b.stake;
  share := pot / cardinality(winners);
  odd := pot - share * cardinality(winners);
  -- each winner: their own stake back, and their share of the losers' stakes as far as the day's cap allows
  for r in select unnest(winners) as user_id loop
    perform public.hogbucks_pay_back(r.user_id, b.stake, 'back:bet:' || b.id || ':' || r.user_id, jsonb_build_object('bet', b.id, 'why', 'won'));
    paid := public.hogbucks_pay_win(r.user_id, share - b.stake, 'win:bet:' || b.id || ':' || r.user_id, jsonb_build_object('bet', b.id, 'kind', b.kind));
    excess := excess + (share - b.stake - paid);
    paid_all := paid_all + b.stake + paid;
    update public.hogbucks_bet_riders set payout = b.stake + paid where bet_id = p_bet and user_id = r.user_id;
  end loop;
  -- past the cap, the rest goes back to whoever staked it, evenly (their stakes were the same)
  if excess > 0 and cardinality(losers) > 0 then
    each_back := least(excess / cardinality(losers), b.stake);
    back_left := excess - each_back * cardinality(losers);
    for i in 1..cardinality(losers) loop
      perform public.hogbucks_pay_back(losers[i], each_back, 'back:cap:bet:' || b.id || ':' || losers[i], jsonb_build_object('bet', b.id, 'why', 'cap'));
    end loop;
    -- what's left over (never more than a loser staked comes back to them) goes where a split's odd Hogbucks go
    if back_left > 0 then
      perform public.hogbucks_missed(b.crew_id, back_left, null, 'capodd:' || b.id, jsonb_build_object('bet', b.id));
    end if;
  end if;
  update public.hogbucks_bet_riders set payout = coalesce(payout, 0) where bet_id = p_bet and status = 'in';
  -- a split's odd Hogbucks go to the crew's pot (or the Big Hog, with no crew)
  if odd > 0 then
    perform public.hogbucks_missed(b.crew_id, odd, null, 'odd:' || b.id, jsonb_build_object('bet', b.id));
  end if;
  -- what each winner was owed on top of their stake (`want`), beside what the ledger paid them (bet_riders.payout)
  update public.hogbucks_bets set status = 'settled', settled_at = now(),
      result = jsonb_build_object('scores', scores, 'winners', to_jsonb(winners), 'want', share - b.stake, 'capped', excess > 0) where id = p_bet;
  if b.kind = 'bounty' and b.crew_id is not null and exists (select 1 from public.crews c where c.id = b.crew_id) then
    -- the line says what the winners were paid, not the pot: past the day's cap, the rest went back
    perform public.crew_line(b.crew_id, winners[1], 'bounty', jsonb_build_object('bet', b.id, 'metric', b.metric, 'stake', b.stake, 'what', 'won', 'pot', pot,
      'paid', paid_all, 'capped', excess > 0, 'winners', to_jsonb(winners)));
  end if;
  return 'settled';
end $$;

/** A bet going away before it settled (its owner's account): every stake still held goes back. */
create or replace function public.hogbucks_bets_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if old.status in ('asked', 'open', 'on') then
    -- every rider's lock, least uid first, before anything moves; an error stops the delete rather than strand a stake
    perform public.hogbucks_lock(array(select x.user_id from public.hogbucks_bet_riders x where x.bet_id = old.id));
    for r in select x.user_id from public.hogbucks_bet_riders x where x.bet_id = old.id and x.status = 'in' loop
      perform public.hogbucks_pay_back(r.user_id, old.stake, 'back:bet:' || old.id || ':' || r.user_id, jsonb_build_object('bet', old.id, 'why', 'gone'));
    end loop;
  end if;
  return old;
end $$;

drop trigger if exists hogbucks_bets_before_delete on public.hogbucks_bets;
create trigger hogbucks_bets_before_delete before delete on public.hogbucks_bets
  for each row execute function public.hogbucks_bets_before_delete();

/**
 * The rider's bets, for the piggy bank: what they can stake (tips can't go on a bet), what's held, the house hog, and
 * every head to head, bounty and called shot they're in or asked to (settled ones for 30 days), with who's in and how
 * it came out; `due` lists the ones that may settle now, and `races` the crew races whose Hogbucks bets may (the app
 * asks hogbucks_settle and hogbucks_settle_race for each, one at a time).
 */
create or replace function public.hogbucks_my_bets() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
begin
  perform public.hogbucks_wallet(me);
  return jsonb_build_object(
    'wagerable', public.hogbucks_wagerable(me),
    'house', (select w.house from public.hogbucks_wallets w where w.user_id = me),
    'held', coalesce((select sum(b.stake) from public.hogbucks_bets b join public.hogbucks_bet_riders r on r.bet_id = b.id
                       where r.user_id = me and r.status = 'in' and b.status in ('asked', 'open', 'on')), 0)
          + coalesce((select sum(case when c.bettor = me then c.stake else coalesce(c.held, 0) end) from public.crew_bets c
                       where c.currency = 'hog' and c.hog_settled_at is null and me in (c.bettor, c.counter)), 0)
          + coalesce((select sum(h.amount) from public.hogbucks_hype_chips h join public.hogbucks_hype y on y.id = h.hype_id
                       where h.user_id = me and y.status = 'on'), 0),
    'bets', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', b.id, 'kind', b.kind, 'metric', b.metric, 'owner', b.owner, 'crew', b.crew_id, 'stake', b.stake, 'target', b.target,
          'starts_at', b.starts_at, 'ends_at', b.ends_at, 'status', b.status, 'result', b.result - 'scores', 'created_at', b.created_at, 'settled_at', b.settled_at,
          -- a score (zone minutes, kilojoules: effort) only for the rider themselves and their friends; the rest see the order
          'riders', (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', public.hogbucks_name(x.user_id), 'status', x.status,
                                                                    'score', case when public.are_friends(me, x.user_id) then x.score end,
                                                                    'rank', case when b.status = 'settled' then (select 1 + count(*) from public.hogbucks_bet_riders y where y.bet_id = b.id and y.status = 'in' and y.score > x.score) end,
                                                                    'payout', x.payout) order by x.joined_at nulls last), '[]'::jsonb)
                     from public.hogbucks_bet_riders x where x.bet_id = b.id and (x.user_id = me or not public.kept_apart(me, x.user_id))))
          order by b.created_at desc)
      from public.hogbucks_bets b
      where exists (select 1 from public.hogbucks_bet_riders r where r.bet_id = b.id and r.user_id = me and r.status in ('asked', 'in'))
        and (b.status in ('asked', 'open', 'on') or b.settled_at > now() - interval '30 days')), '[]'::jsonb),
    'due', coalesce((
      select jsonb_agg(b.id) from public.hogbucks_bets b
      where b.status in ('asked', 'open', 'on')
        and exists (select 1 from public.hogbucks_bet_riders r where r.bet_id = b.id and r.user_id = me and r.status in ('asked', 'in'))
        and ((b.status = 'asked' and now() >= b.ends_at - interval '1 day')
          or (b.status = 'open' and now() >= b.starts_at)
          or (b.kind = 'call' and exists (select 1 from public.hogbucks_ledger l where l.user_id = b.owner and l.kind = 'earn' and l.dated >= b.starts_at and l.dated < b.ends_at))
          or now() >= b.ends_at + public.hogbucks_settle_grace())), '[]'::jsonb),
    'races', coalesce((
      select jsonb_agg(distinct c.race_id) from public.crew_bets c join public.crew_races x on x.id = c.race_id
      where c.currency = 'hog' and c.hog_settled_at is null and me in (c.bettor, c.counter) and (now() at time zone 'utc')::date >= x.race_on + 8), '[]'::jsonb),
    'hype', coalesce((
      select jsonb_agg(distinct y.id) from public.hogbucks_hype y
      where y.status = 'on' and (y.rider = me or exists (select 1 from public.hogbucks_hype_chips h where h.hype_id = y.id and h.user_id = me))), '[]'::jsonb)
  );
end $$;

/** The house hog: 5 % of what the rider wins goes to the Big Hog, while they want it. */
create or replace function public.hogbucks_set_house(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform public.hogbucks_wallet(me);
  update public.hogbucks_wallets set house = coalesce(p_on, false) where user_id = me;
end $$;

-- The Big Hog --------------------------------------------------------------------------------------

/** Feeds the Big Hog any amount, once per tap (`p_key`). Like buying, never below zero, never while owed. */
create or replace function public.hogbucks_big_hog_feed(p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  bal bigint;
  owes integer;
  done public.hogbucks_ledger;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000000 then
    raise exception 'Feed it at least 1.' using errcode = '22023';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a feed.' using errcode = '22023';
  end if;
  perform public.hogbucks_lock(array[me]);
  select * into done from public.hogbucks_ledger l where l.user_id = me and l.ref = 'bighog:' || p_key;
  if found then
    return jsonb_build_object('fed', -done.amount, 'balance', public.hogbucks_balance(me), 'total', (select h.total from public.hogbucks_big_hog h), 'again', true);
  end if;
  perform public.hogbucks_wallet(me);
  perform public.hogbucks_feed_hog(me);
  select w.owed into owes from public.hogbucks_wallets w where w.user_id = me;
  if coalesce(owes, 0) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off first.', to_char(owes, 'FM999,999,999') using errcode = '22023';
  end if;
  bal := public.hogbucks_balance(me);
  if bal < p_amount then
    raise exception 'You only have % to feed it.', to_char(greatest(bal, 0), 'FM999,999,999') using errcode = '22023';
  end if;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values (me, 'bighog', -p_amount, 'bighog:' || p_key, jsonb_build_object('amount', p_amount));
  perform public.hogbucks_big_hog_add(p_amount);
  return jsonb_build_object('fed', p_amount, 'balance', bal - p_amount, 'total', (select h.total from public.hogbucks_big_hog h));
end $$;

/** The Big Hog: what everyone has fed it (its size), how many times, and what this rider gave. */
create or replace function public.hogbucks_big_hog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return (select jsonb_build_object('total', h.total, 'feeds', h.feeds,
            'mine', coalesce((select -sum(l.amount::bigint) from public.hogbucks_ledger l where l.user_id = me and l.kind = 'bighog'), 0))
          from public.hogbucks_big_hog h);
end $$;

-- The crew pot -------------------------------------------------------------------------------------

/** Chips into a crew's pot (1 to 1,000), once per tap. Never from tips, never below zero, never while owed. */
create or replace function public.hogbucks_crew_dues(p_crew uuid, p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  v_ref text := 'dues:' || p_crew || ':' || p_key;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a payment.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000 then
    raise exception 'Chip in 1 to 1,000.' using errcode = '22023';
  end if;
  if p_crew is null or not public.in_crew(p_crew, me) then
    raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_lock(array[me]);
  -- the crew's row held: dues never land on a crew deleted meanwhile, and never wait on one being deleted
  case public.hogbucks_bets_crew_take(p_crew)
    when 'gone' then
      raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
    when 'busy' then
      raise exception 'That crew is busy right now. Try again in a moment.' using errcode = 'P0001';
    else
      null;
  end case;
  if not exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.ref = v_ref) then
    -- held as a stake is, and the crew's for good
    perform public.hogbucks_hold(me, p_amount, v_ref, jsonb_build_object('crew', p_crew), true, null, 'dues');
    perform public.hogbucks_pot_add(p_crew, 'dues', p_amount, me, 'dues:' || me || ':' || p_key, null);
    perform public.crew_line(p_crew, me, 'dues', jsonb_build_object('amount', p_amount, 'key', p_key));
  end if;
  return jsonb_build_object('pot', public.hogbucks_pot_balance(p_crew), 'balance', public.hogbucks_balance(me));
end $$;

/** The captain buys a crew thing (kind `crew` on the price list) from the pot, once each. */
create or replace function public.hogbucks_crew_buy(p_crew uuid, p_item text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  p public.hogbucks_prices;
  pot bigint;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a purchase.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.crews c where c.id = p_crew and c.owner = me) then
    raise exception 'Only the captain spends the crew pot.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.crewpot'), hashtext(p_crew::text));
  if exists (select 1 from public.hogbucks_crew_pot x where x.crew_id = p_crew and x.ref = 'spend:' || p_item) then
    return jsonb_build_object('item', p_item, 'pot', public.hogbucks_pot_balance(p_crew), 'again', true);
  end if;
  select * into p from public.hogbucks_prices x where x.item = p_item and x.kind = 'crew' and x.active;
  if not found or p.price is null then
    raise exception 'That isn''t for sale.' using errcode = '22023';
  end if;
  pot := public.hogbucks_pot_balance(p_crew);
  if pot < p.price then
    raise exception 'The pot needs % more.', to_char(p.price - pot, 'FM999,999,999') using errcode = '22023';
  end if;
  perform public.hogbucks_pot_add(p_crew, 'spend', -p.price, me, 'spend:' || p_item, jsonb_build_object('item', p_item, 'key', p_key));
  insert into public.hogbucks_crew_owned (crew_id, item, bought_by) values (p_crew, p_item, me) on conflict do nothing;
  perform public.crew_line(p_crew, me, 'upgrade', jsonb_build_object('item', p_item, 'price', p.price));
  return jsonb_build_object('item', p_item, 'price', p.price, 'pot', pot - p.price);
end $$;

/**
 * Hog of the week for a crew: the last UTC week, from the Wednesday after (two days for late uploads), worked out once.
 * Among crew-mates who show their meter (sharing rides with heart rate), the most zone minutes wins 150, paid once a
 * week however many crews they top, and only in a crew where three or more trained that week; a tie crowns both.
 */
create or replace function public.hogbucks_hog_week_settle(p_crew uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_week date := ((date_trunc('week', now() at time zone 'utc') - interval '7 days'))::date;
  wk_from timestamptz;
  wk_to timestamptz;
  best numeric;
  winners uuid[];
  trained integer;
  u uuid;
begin
  if now() < (date_trunc('week', now() at time zone 'utc') + interval '2 days') at time zone 'utc' then
    v_week := v_week - 7;
  end if;
  wk_from := v_week::timestamp at time zone 'utc';
  wk_to := wk_from + interval '7 days';
  -- no backpay: never a week from before Hogbucks began
  if wk_to <= (select c.epoch from public.hogbucks_config c) then
    return;
  end if;
  if exists (select 1 from public.hogbucks_hog_week h where h.crew_id = p_crew and h.week = v_week) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogweek'), hashtext(p_crew::text));
  if exists (select 1 from public.hogbucks_hog_week h where h.crew_id = p_crew and h.week = v_week) then
    return;
  end if;
  with scores as (
    select m.user_id, public.hogbucks_measure(m.user_id, 'zone', wk_from, wk_to) as zm,
           public.hogbucks_measure(m.user_id, 'secs', wk_from, wk_to) as secs,
           public.hogbucks_bets_may(m.user_id) as may,
           (p.share_rides and coalesce(p.card ->> 'meter', 'false') = 'true' and not public.held_back('rider', m.user_id) and not public.is_banned(m.user_id)
            and public.hogbucks_bets_may(m.user_id)) as shows
    from public.crew_members m join public.profiles p on p.user_id = m.user_id
    where m.crew_id = p_crew and m.status = 'member'
  )
  -- three who could tip, each with 10 paid minutes that week: made-up crew-mates can't make one
  select (select count(*) from scores where may and secs >= 600),
         (select max(zm) from scores where shows and secs >= 600),
         (select coalesce(array_agg(user_id order by user_id), '{}') from scores
            where shows and secs >= 600 and zm > 0 and zm = (select max(zm) from scores where shows and secs >= 600))
    into trained, best, winners;
  if trained < 3 or coalesce(best, 0) <= 0 then
    winners := '{}';
  end if;
  insert into public.hogbucks_hog_week (crew_id, week, winners) values (p_crew, v_week, winners) on conflict do nothing;
  if not found then
    return;
  end if;
  foreach u in array winners loop
    perform public.hogbucks_lock(array[u]);
    perform public.hogbucks_wallet(u);
    insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, ref, detail)
      values (u, 'side', 150, false, wk_from, 'hogweek:' || v_week, jsonb_build_object('crew', p_crew, 'week', v_week))
      on conflict (user_id, ref) do nothing;
    if found then
      perform public.hogbucks_pay_owed(u, 150, wk_from, 'hogweek:' || v_week);
    end if;
  end loop;
  if cardinality(winners) > 0 then
    perform public.crew_line(p_crew, winners[1], 'hogweek', jsonb_build_object('week', v_week, 'winners', to_jsonb(winners)));
  end if;
end $$;

/**
 * A crew's Hogbucks, for a member: the pot and what came in and went out, what the captain bought, the hog of the week
 * (worked out here when it's due) and the bounties. The crowned and the upgrades show everywhere, the iPhone too.
 */
create or replace function public.hogbucks_crew(p_crew uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
begin
  if p_crew is null or not public.in_crew(p_crew, me) then
    raise exception 'That crew isn''t there any more.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_hog_week_settle(p_crew);
  return jsonb_build_object(
    'pot', public.hogbucks_pot_balance(p_crew),
    'owned', coalesce((select jsonb_agg(jsonb_build_object('item', o.item, 'bought_at', o.bought_at) order by o.bought_at) from public.hogbucks_crew_owned o where o.crew_id = p_crew), '[]'::jsonb),
    'hog_week', (select jsonb_build_object('week', h.week, 'winners', coalesce((select jsonb_agg(x) from unnest(h.winners) x where x = me or not public.kept_apart(me, x)), '[]'::jsonb))
                 from public.hogbucks_hog_week h where h.crew_id = p_crew order by h.week desc limit 1),
    'pot_rows', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'kind', x.kind, 'amount', x.amount, 'user_id', x.user_id,
                                                              'name', case when x.user_id is null then null else public.hogbucks_name(x.user_id) end,
                                                              'item', x.detail ->> 'item') order by x.at desc)
                          from (select * from public.hogbucks_crew_pot y where y.crew_id = p_crew and (y.user_id is null or y.user_id = me or not public.kept_apart(me, y.user_id)) order by y.at desc limit 30) x), '[]'::jsonb),
    'bounties', coalesce((select jsonb_agg(jsonb_build_object(
          'id', b.id, 'metric', b.metric, 'owner', b.owner, 'stake', b.stake, 'starts_at', b.starts_at, 'ends_at', b.ends_at, 'status', b.status, 'result', b.result - 'scores',
          -- a score only for the rider themselves and their friends: crew-mates who aren't friends see the order alone
          'riders', (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', public.hogbucks_name(x.user_id),
                                                                    'score', case when public.are_friends(me, x.user_id) then x.score end,
                                                                    'rank', case when b.status = 'settled' then (select 1 + count(*) from public.hogbucks_bet_riders y where y.bet_id = b.id and y.status = 'in' and y.score > x.score) end,
                                                                    'payout', x.payout) order by x.joined_at), '[]'::jsonb)
                     from public.hogbucks_bet_riders x where x.bet_id = b.id and x.status = 'in' and (x.user_id = me or not public.kept_apart(me, x.user_id))))
          order by b.created_at desc)
        from public.hogbucks_bets b
        where b.crew_id = p_crew and b.kind = 'bounty' and (b.owner = me or not public.kept_apart(me, b.owner))
          and (b.status in ('open', 'on') or b.settled_at > now() - interval '14 days')), '[]'::jsonb)
  );
end $$;

-- Crew race finish ---------------------------------------------------------------------------------


/**
 * 500 for finishing the crew's race, once results are final (a week after race day): a finish this rider gave, backed by
 * a workout CrankHog paid for that started on race day (a day either way for time zones) and lasted at least half the
 * bike split and 45 minutes, or the kind's own minimum when that's more; a race set a week or more before it started,
 * with another rider in it who could tip; by a rider who could tip; once a month at most. The smack board says so with
 * the bike split they gave, nothing of the workout's (crew-mates who aren't friends read it). Says what it paid, or why not.
 */
drop function if exists public.hogbucks_race_finish(uuid, text[]);
create or replace function public.hogbucks_race_finish(p_race uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  crew uuid := public.race_crew(p_race);
  r public.crew_races;
  e public.crew_race_entries;
  v_ref text := 'race:' || p_race;
  w record;
  least_s integer;
  details jsonb;
begin
  select * into r from public.crew_races x where x.id = p_race;
  select * into e from public.crew_race_entries x where x.race_id = p_race and x.user_id = me;
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.ref = v_ref) then
    return jsonb_build_object('paid', 0, 'reason', 'paid');
  end if;
  if e.user_id is null or e.result_status is distinct from 'finished' or e.result_s is null then
    return jsonb_build_object('paid', 0, 'reason', 'no-finish');
  end if;
  -- results can change until a week after race day
  if (now() at time zone 'utc')::date < r.race_on + 8 then
    return jsonb_build_object('paid', 0, 'reason', 'not-final');
  end if;
  if r.created_at > r.starts_at - interval '7 days' then
    return jsonb_build_object('paid', 0, 'reason', 'late-race');
  end if;
  if r.starts_at < (select c.epoch from public.hogbucks_config c) then
    return jsonb_build_object('paid', 0, 'reason', 'before');
  end if;
  -- only riders who could tip count: made-up friends can't make a race
  if not public.hogbucks_bets_may(me) then
    return jsonb_build_object('paid', 0, 'reason', 'new');
  end if;
  if not exists (select 1 from public.crew_race_entries x where x.race_id = p_race and x.user_id <> me and public.hogbucks_bets_may(x.user_id)) then
    return jsonb_build_object('paid', 0, 'reason', 'alone');
  end if;
  -- the workout that backs it: paid, standing, on race day, half the split and 45 minutes (or the kind's minimum)
  least_s := greatest(2700, case r.kind when 'road' then 3600 when 'gran-fondo' then 7200 when 'gravel' then 5400 when 'time-trial' then 1200
                                         when 'tri-sprint' then 1800 when 'tri-olympic' then 3600 when 'tri-70.3' then 7200 when 'tri-full' then 14400
                                         else 2700 end, ceil(0.5 * e.result_s)::integer);
  select l.ref, l.dated into w
    from public.hogbucks_ledger l
    where l.user_id = me and l.kind = 'earn' and not public.hogbucks_taken_back(me, l.ref)
      and l.dated >= (r.race_on - 1)::timestamp at time zone 'utc' and l.dated < (r.race_on + 2)::timestamp at time zone 'utc'
      and extract(epoch from (upper(l.span) - lower(l.span))) >= least_s
    order by abs(extract(epoch from (upper(l.span) - lower(l.span))) - e.result_s), l.id
    limit 1;
  if w.ref is null then
    return jsonb_build_object('paid', 0, 'reason', 'no-workout');
  end if;
  perform public.hogbucks_lock(array[me]);
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.ref = v_ref) then
    return jsonb_build_object('paid', 0, 'reason', 'paid');
  end if;
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'side' and l.ref like 'race:%' and l.at > now() - interval '30 days') then
    return jsonb_build_object('paid', 0, 'reason', 'month');
  end if;
  perform public.hogbucks_wallet(me);
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, ref, detail)
    values (me, 'side', 500, false, w.dated, v_ref, jsonb_build_object('race', p_race, 'crew', crew, 'name', r.name));
  perform public.hogbucks_pay_owed(me, 500, w.dated, v_ref);
  details := jsonb_build_object('race', p_race, 'name', r.name, 'kind', r.kind, 'seconds', e.result_s);
  perform public.crew_line(crew, me, 'finish', details);
  return jsonb_build_object('paid', 500, 'details', details);
end $$;

/**
 * As in *_crew_captains.sql, and a rider in one of the crew's bounties still to settle stays until it's settled: a
 * captain can't take out whoever's ahead.
 */
create or replace function public.remove_from_crew(p_crew uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  st text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- the crew's row held, as make_crew_captain holds it, so a hand-over can't cross a removal; "no key" so a join's
  -- foreign-key check on it (under the crew's join lock) isn't blocked, and the two can't deadlock
  perform 1 from public.crews x where x.id = p_crew and x.owner = me for no key update;
  if not found then
    raise exception 'Only the captain can take someone out of the crew.';
  end if;
  if p_user = me then
    raise exception 'Hand the captaincy on first, or leave the crew.';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.crew_join'), hashtext(p_crew::text));
  select m.status into st from public.crew_members m where m.crew_id = p_crew and m.user_id = p_user for update;
  if st is null then
    return;
  end if;
  if st = 'invited' then
    delete from public.crew_members where crew_id = p_crew and user_id = p_user and status = 'invited';
    return;
  end if;
  if exists (
    select 1 from public.crew_races r
    join public.crew_bets b on b.race_id = r.id
    where r.crew_id = p_crew and b.counter is not null and current_date <= r.race_on + 31
      and (b.bettor = p_user or b.counter = p_user
           or exists (select 1 from jsonb_array_elements(b.legs) l where l ->> 'rider' = p_user::text or l ->> 'other' = p_user::text))
  ) then
    raise exception 'They have bets on the crew''s race, so they stay in the crew until a month after race day.';
  end if;
  if exists (select 1 from public.hogbucks_bets b join public.hogbucks_bet_riders x on x.bet_id = b.id
             where b.crew_id = p_crew and b.kind = 'bounty' and b.status in ('open', 'on') and x.user_id = p_user and x.status = 'in') then
    raise exception 'They''re in one of the crew''s bounties, so they stay in the crew until it''s settled.';
  end if;
  delete from public.crew_members where crew_id = p_crew and user_id = p_user;
  insert into public.crew_removals (crew_id, user_id, removed_by) values (p_crew, p_user, me)
    on conflict (crew_id, user_id) do update set removed_by = excluded.removed_by, removed_at = now();
end $$;

-- The crew book in Hogbucks ------------------------------------------------------------------------

/** The bookie says the book takes Hogbucks bets (or stops: bets already taken stand). Before the start. */
create or replace function public.set_book_hogbucks(p_race uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  crew uuid := public.race_crew(p_race);
begin
  perform pg_advisory_xact_lock(hashtext('crankhog.book'), hashtext(p_race::text));
  if not exists (select 1 from public.crew_races r where r.id = p_race and r.bookie = me and r.bookie_status = 'accepted') then
    raise exception 'Only the bookie says what the book takes.' using errcode = 'P0001';
  end if;
  if coalesce(public.crew_betting_closed(p_race), true) then
    raise exception 'Betting closed when the race started.' using errcode = 'P0001';
  end if;
  update public.crew_races set hog_bookie = case when coalesce(p_on, false) then me end where id = p_race;
end $$;

/**
 * Places a bet before the race starts, in dollars (play money, $1 to $100, settled outside the app) or in Hogbucks
 * (1 to 1,000, held now and paid by the database when the result comes in), with the bookie or offered to the crew.
 * Priced by the database as before (crew_check_bet), with the book's caps: $500 a bet and $1,000 on any one rider in
 * dollars; 5,000 a bet and 10,000 on any one rider in Hogbucks, and only once the bookie has said the book takes them.
 * A Hogbucks bet never names the bettor or the bookie. Once per tap (`p_key`, Hogbucks bets). It goes on the smack board.
 */
create or replace function public.place_bet(p_race uuid, p_via text, p_legs jsonb, p_odds integer, p_stake integer, p_currency text, p_key text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  crew uuid := public.race_crew(p_race);
  hog boolean := p_currency = 'hog';
  problem text;
  legs jsonb;
  odds integer;
  wins numeric;
  named text;
  owed numeric;
  bet uuid;
  b uuid;
  hb uuid;
  cap_bet numeric := case when p_currency = 'hog' then 5000 else 500 end;
  cap_rider numeric := case when p_currency = 'hog' then 10000 else 1000 end;
begin
  if p_currency is null or p_currency not in ('usd', 'hog') then
    raise exception 'A bet is in dollars or Hogbucks.' using errcode = '22023';
  end if;
  if hog then
    if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
      raise exception 'Not a bet.' using errcode = '22023';
    end if;
    select x.id into bet from public.crew_bets x where x.bettor = me and x.tap = p_key;
    if bet is not null then
      return bet;
    end if;
    if p_stake is null or p_stake not between 1 and 1000 then
      raise exception 'A bet is 1 to 1,000 Hogbucks.' using errcode = '22023';
    end if;
  elsif p_stake is null or p_stake not between 1 and 100 then
    raise exception 'A bet is $1 to $100.';
  end if;
  -- counted before it's priced: a refused bet still counts, so pricing can't be asked for again and again
  perform public.count_towards_limit(me, 'crew_bet', 100);
  -- one at a time per race, so the bookie and the book's bets don't cross
  perform pg_advisory_xact_lock(hashtext('crankhog.book'), hashtext(p_race::text));
  if coalesce(public.crew_betting_closed(p_race), true) then
    raise exception 'Betting closed when the race started.';
  end if;
  select x.problem, x.priced_legs, x.priced_odds into problem, legs, odds
    from public.crew_check_bet(p_race, p_legs, p_odds, me, p_via, null, true) x;
  if problem is not null then
    raise exception '%', problem;
  end if;
  select r.bookie, r.hog_bookie into b, hb from public.crew_races r where r.id = p_race;
  if hog then
    -- a rider's own split is their own word: nobody is paid in Hogbucks by what they report about themselves
    if exists (select 1 from jsonb_array_elements(legs) l where l ->> 'rider' = me::text or l ->> 'other' = me::text
                 or (p_via = 'book' and (l ->> 'rider' = b::text or l ->> 'other' = b::text))) then
      raise exception 'A Hogbucks bet can''t be on you or whoever takes it: your own split is your own word.';
    end if;
    if p_via = 'book' and hb is distinct from b then
      raise exception 'The bookie takes dollar bets only. Offer it to the crew in Hogbucks.';
    end if;
    -- nor by riding slowly: a bookie in the book would win a fastest bet that way
    if p_via = 'book' and exists (select 1 from jsonb_array_elements(legs) l where l ->> 'market' = 'fastest')
       and (select x.center_s from public.crew_book_line(p_race, b) x) is not null then
      raise exception 'The bookie is in the book, so a Hogbucks bet on who’s fastest goes to the crew.';
    end if;
  end if;
  -- whoever takes it (a crew-mate or the book) has to risk something: 1 at -150 wins nothing, so nobody could take it
  if hog and public.hogbucks_hog_profit(p_stake, odds) < 1 then
    raise exception 'Stake more: at these odds, whoever takes it would risk nothing.';
  end if;
  -- a Hogbucks bet's other side, the book's or an offer's taker, risks 5,000 at most, in exact whole Hogbucks
  if hog and public.hogbucks_hog_profit(p_stake, odds) > 5000 then
    raise exception 'A Hogbucks bet can win 5,000 at most. Stake less.';
  end if;
  if p_via = 'book' then
    wins := case when hog then public.hogbucks_hog_profit(p_stake, odds) else p_stake * (public.crew_decimal(odds) - 1) end;
    if wins > cap_bet then
      raise exception '%', case when hog then 'The book pays 5,000 Hogbucks at most on a bet. Stake less, or offer it to the crew.'
                                else 'The book pays $500 at most on a bet. Stake less, or offer it to the crew.' end;
    end if;
    -- what the book could owe on each rider this bet names, with it, in this currency
    for named in select distinct v from jsonb_array_elements(legs) l, lateral (values (l ->> 'rider'), (l ->> 'other')) as n(v) where v is not null loop
      select coalesce(sum(x.stake * (public.crew_decimal(x.odds) - 1)), 0) into owed
        from public.crew_bets x
        where x.race_id = p_race and x.via = 'book' and x.currency = p_currency
          and exists (select 1 from jsonb_array_elements(x.legs) xl where xl ->> 'rider' = named or xl ->> 'other' = named);
      if owed + wins > cap_rider then
        raise exception 'The book has taken all it will on one of those riders. Offer it to the crew.';
      end if;
    end loop;
  end if;
  bet := gen_random_uuid();
  if hog then
    perform public.hogbucks_lock(array[me, case when p_via = 'book' then b end]);
    perform public.hogbucks_hold(me, p_stake, 'stake:crewbet:' || bet || ':' || me, jsonb_build_object('race', p_race, 'bet', bet), true);
    if p_via = 'book' and wins > 0 then
      perform public.hogbucks_hold(b, wins::integer, 'stake:crewbet:' || bet || ':' || b, jsonb_build_object('race', p_race, 'bet', bet), false,
        'The book can''t cover that in Hogbucks right now. Offer it to the crew.');
    end if;
  end if;
  insert into public.crew_bets (id, race_id, bettor, counter, via, legs, odds, stake, taken_at, currency, held, tap)
    values (bet, p_race, me, case when p_via = 'book' then b end, p_via, legs, odds, p_stake, case when p_via = 'book' then now() end,
            p_currency, case when hog and p_via = 'book' then wins::integer end, case when hog then p_key end);
  perform public.crew_line(crew, me, case when hog then 'hogbet' else 'bet' end,
    jsonb_build_object('race', p_race, 'bet', bet, 'via', p_via, 'legs', legs, 'odds', odds, 'stake', p_stake) || case when hog then jsonb_build_object('currency', 'hog') else '{}'::jsonb end);
  return bet;
end $$;

/** As before (an app from before Hogbucks): a dollar bet. */
create or replace function public.place_bet(p_race uuid, p_via text, p_legs jsonb, p_odds integer, p_stake integer)
returns uuid
language sql security definer set search_path = '' as $$
  select public.place_bet(p_race, p_via, p_legs, p_odds, p_stake, 'usd', null)
$$;

/**
 * Takes the other side of a crew-mate's offer, at its odds, before betting closes. A Hogbucks offer holds the taker's
 * side (the bet's winnings at its odds) and never names the taker. Taking it again changes nothing.
 */
create or replace function public.take_bet(p_bet uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  b public.crew_bets;
  crew uuid;
  problem text;
  wins integer;
begin
  select * into b from public.crew_bets where id = p_bet;
  if b.id is null then
    raise exception 'That bet isn''t there any more.';
  end if;
  crew := public.race_crew(b.race_id);
  perform pg_advisory_xact_lock(hashtext('crankhog.book'), hashtext(b.race_id::text));
  select * into b from public.crew_bets where id = p_bet;
  if b.id is null then
    raise exception 'That bet isn''t there any more.';
  end if;
  if b.counter = me then
    return;
  end if;
  if b.via <> 'offer' or b.counter is not null then
    raise exception 'Someone took that bet already.';
  end if;
  if public.kept_apart(me, b.bettor) then
    raise exception 'That bet isn''t there any more.';
  end if;
  if coalesce(public.crew_betting_closed(b.race_id), true) then
    raise exception 'Betting closed when the race started.';
  end if;
  problem := public.crew_bet_problem(b.race_id, b.legs, b.odds, b.bettor, 'offer', me, false);
  if problem is not null then
    raise exception '%', problem;
  end if;
  if b.currency = 'hog' then
    if exists (select 1 from jsonb_array_elements(b.legs) l where l ->> 'rider' = me::text or l ->> 'other' = me::text) then
      raise exception 'A Hogbucks bet can''t be on you or whoever takes it: your own split is your own word.';
    end if;
    -- nor by riding slowly: a taker in the book would win a fastest bet that way
    if exists (select 1 from jsonb_array_elements(b.legs) l where l ->> 'market' = 'fastest')
       and (select x.center_s from public.crew_book_line(b.race_id, me) x) is not null then
      raise exception 'You’re in the book yourself, so you can’t take a Hogbucks bet on who’s fastest.';
    end if;
    wins := public.hogbucks_hog_profit(b.stake, b.odds);
    -- each side risks something: a side that would hold nothing would skip every check (an offer from before the rule)
    if wins < 1 then
      raise exception 'At these odds, whoever takes it would risk nothing, so it can''t be taken.';
    end if;
    perform public.hogbucks_lock(array[b.bettor, me]);
    perform public.hogbucks_hold(me, wins, 'stake:crewbet:' || b.id || ':' || me, jsonb_build_object('race', b.race_id, 'bet', b.id), true);
    update public.crew_bets set counter = me, taken_at = now(), held = wins where id = p_bet;
    perform public.crew_line(crew, me, 'hogtook', jsonb_build_object('race', b.race_id, 'bet', b.id, 'bettor', b.bettor, 'legs', b.legs, 'odds', b.odds, 'stake', b.stake, 'currency', 'hog'));
    return;
  end if;
  update public.crew_bets set counter = me, taken_at = now() where id = p_bet;
  perform public.crew_line(crew, me, 'took', jsonb_build_object('race', b.race_id, 'bet', b.id, 'bettor', b.bettor, 'legs', b.legs, 'odds', b.odds, 'stake', b.stake));
end $$;

/** A Hogbucks bet going away before it was paid (cancelled, the race cleared, an account deleted): stakes go back. */
create or replace function public.crew_bets_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.currency = 'hog' and old.hog_settled_at is null then
    -- both riders' locks, least uid first, before anything moves; an error stops the delete rather than strand a stake
    perform public.hogbucks_lock(array[old.bettor, old.counter]);
    perform public.hogbucks_pay_back(old.bettor, old.stake, 'back:crewbet:' || old.id || ':' || old.bettor, jsonb_build_object('bet', old.id, 'race', old.race_id, 'why', 'gone'));
    if old.counter is not null and coalesce(old.held, 0) > 0 then
      perform public.hogbucks_pay_back(old.counter, old.held, 'back:crewbet:' || old.id || ':' || old.counter, jsonb_build_object('bet', old.id, 'race', old.race_id, 'why', 'gone'));
    end if;
  end if;
  return old;
end $$;

drop trigger if exists crew_bets_before_delete on public.crew_bets;
create trigger crew_bets_before_delete before delete on public.crew_bets
  for each row execute function public.crew_bets_before_delete();

/** As before, for an app from before Hogbucks: the race's dollar bets only. */
create or replace function public.crew_race_bets(p_race uuid)
returns table (id uuid, bettor uuid, counter uuid, via text, legs jsonb, odds integer, stake integer, created_at timestamptz, taken_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, b.bettor, b.counter, b.via, b.legs, b.odds, b.stake, b.created_at, b.taken_at
  from public.crew_bets b
  join public.crew_races r on r.id = b.race_id
  where b.race_id = p_race and b.currency = 'usd'
    and public.in_crew(r.crew_id, (select auth.uid())) and not public.is_banned((select auth.uid()))
    and (b.bettor = (select auth.uid()) or not public.kept_apart((select auth.uid()), b.bettor))
    and (b.counter is null or b.counter = (select auth.uid()) or not public.kept_apart((select auth.uid()), b.counter))
  order by b.created_at
$$;

/** The race's bets in both currencies, with how each Hogbucks bet was paid (and what the day's cap cut it from), and whether the book takes Hogbucks. */
drop function if exists public.crew_book_bets(uuid);
create or replace function public.crew_book_bets(p_race uuid)
returns table (id uuid, bettor uuid, counter uuid, via text, legs jsonb, odds integer, stake integer, created_at timestamptz, taken_at timestamptz,
               currency text, held integer, hog_outcome text, hog_settled_at timestamptz, hog_book boolean, hog_paid integer, hog_wanted integer)
language sql stable security definer set search_path = '' as $$
  select b.id, b.bettor, b.counter, b.via, b.legs, b.odds, b.stake, b.created_at, b.taken_at,
         b.currency, b.held, b.hog_outcome, b.hog_settled_at, r.hog_bookie is not null and r.hog_bookie = r.bookie and r.bookie_status = 'accepted', b.hog_paid, b.hog_wanted
  from public.crew_bets b
  join public.crew_races r on r.id = b.race_id
  where b.race_id = p_race
    and public.in_crew(r.crew_id, (select auth.uid())) and not public.is_banned((select auth.uid()))
    and (b.bettor = (select auth.uid()) or not public.kept_apart((select auth.uid()), b.bettor))
    and (b.counter is null or b.counter = (select auth.uid()) or not public.kept_apart((select auth.uid()), b.counter))
  order by b.created_at
$$;

/** Whether the book takes Hogbucks bets now (its bookie said so). */
create or replace function public.crew_book_hogbucks(p_race uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.hog_bookie is not null and r.hog_bookie = r.bookie and r.bookie_status = 'accepted'
  from public.crew_races r where r.id = p_race and public.in_crew(r.crew_id, (select auth.uid()))
$$;

/**
 * As before, and only for dollar bets: whoever is owed marks a crew-mate's debt settled outside the app (Hogbucks bets
 * settle themselves).
 */
create or replace function public.mark_square(p_race uuid, p_payer uuid, p_amount numeric, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  crew uuid := public.race_crew(p_race);
  most numeric;
begin
  if not p_on then
    delete from public.crew_squares where race_id = p_race and payer = p_payer and payee = me;
    return;
  end if;
  if p_payer is null or p_payer = me or p_amount is null or p_amount <= 0 or not public.in_crew(crew, p_payer) or public.kept_apart(me, p_payer) then
    raise exception 'That isn''t a debt to settle.';
  end if;
  select sum(b.stake * greatest(1, b.odds / 100.0)) into most
    from public.crew_bets b
    where b.race_id = p_race and b.counter is not null and b.currency = 'usd'
      and ((b.bettor = p_payer and b.counter = me) or (b.bettor = me and b.counter = p_payer));
  if most is null or p_amount > most then
    raise exception 'That isn''t a debt to settle.';
  end if;
  perform public.count_towards_limit(me, 'crew_square', 100);
  insert into public.crew_squares (race_id, payer, payee, amount) values (p_race, p_payer, me, round(p_amount, 2))
    on conflict (race_id, payer, payee) do update set amount = excluded.amount, at = now();
  perform public.crew_line(crew, me, 'square', jsonb_build_object('race', p_race, 'payer', p_payer, 'amount', round(p_amount, 2)));
end $$;

/**
 * A rider's split for grading: 'out' (didn't finish or start; from a week after race day, a missing one counts as not
 * starting), the seconds, or null while it isn't in.
 */
create or replace function public.crew_split(p_race uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when e.result_status in ('dnf', 'dns') then 'out'
              when e.result_status = 'finished' and e.result_s is not null then e.result_s::text
              when (now() at time zone 'utc')::date >= r.race_on + 8 then 'out'
              else null end
  from public.crew_races r
  left join public.crew_race_entries e on e.race_id = r.id and e.user_id = p_user
  where r.id = p_race
$$;

/** Won when `a` is strictly faster than `b`, a push when they're level. */
create or replace function public.crew_faster(a numeric, b numeric) returns text
language sql immutable set search_path = '' as $$
  select case when a < b then 'won' when a > b then 'lost' else 'push' end
$$;

/**
 * How one leg came out for a bet's two sides, as core/crew-race/book.ts gradeLegFor has it: a party who didn't finish
 * loses a leg naming them; once the field is closed, a leg naming a rider outside it is void, and so is a fastest leg
 * when the bettor or the other side is inside it; then the leg itself.
 */
create or replace function public.crew_grade_leg(p_race uuid, p_leg jsonb, p_bettor uuid, p_counter uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  market text := p_leg ->> 'market';
  rider uuid := (p_leg ->> 'rider')::uuid;
  other uuid := case when p_leg ->> 'market' = 'h2h' then (p_leg ->> 'other')::uuid end;
  closed boolean;
  bettor_out boolean;
  counter_out boolean;
  mine text;
  theirs text;
  best numeric;
  pending boolean;
begin
  closed := exists (select 1 from public.crew_races r where r.id = p_race and r.field_closed_at is not null);
  bettor_out := coalesce((p_bettor = rider or p_bettor = other) and public.crew_split(p_race, p_bettor) = 'out', false);
  counter_out := coalesce(p_counter is not null and (p_counter = rider or p_counter = other) and public.crew_split(p_race, p_counter) = 'out', false);
  if bettor_out and counter_out then
    return 'void';
  end if;
  if bettor_out then
    return 'lost';
  end if;
  if counter_out then
    return 'won';
  end if;
  if closed and (not exists (select 1 from public.crew_race_field f where f.race_id = p_race and f.user_id = rider)
                 or (other is not null and not exists (select 1 from public.crew_race_field f where f.race_id = p_race and f.user_id = other))) then
    return 'void';
  end if;
  -- a fastest leg from a party in the field, either side, is off: they'd decide it by how they rode (or said they did)
  if market = 'fastest' and closed and exists (select 1 from public.crew_race_field f where f.race_id = p_race and f.user_id in (p_bettor, p_counter)) then
    return 'void';
  end if;
  mine := public.crew_split(p_race, rider);
  if mine is null then
    return 'pending';
  end if;
  if mine = 'out' then
    return 'void';
  end if;
  if market = 'ou' then
    return case when p_leg ->> 'side' = 'under' then public.crew_faster(mine::numeric, (p_leg ->> 'lineS')::numeric)
                else public.crew_faster((p_leg ->> 'lineS')::numeric, mine::numeric) end;
  elsif market = 'h2h' then
    theirs := public.crew_split(p_race, other);
    if theirs is null then
      return 'pending';
    end if;
    if theirs = 'out' then
      return 'void';
    end if;
    return public.crew_faster(mine::numeric, theirs::numeric);
  end if;
  -- the fastest bike split waits for everyone in the field
  select bool_or(public.crew_split(p_race, f.user_id) is null),
         min(case when public.crew_split(p_race, f.user_id) <> 'out' then public.crew_split(p_race, f.user_id)::numeric end)
    into pending, best
    from public.crew_race_field f where f.race_id = p_race and f.user_id <> rider;
  if coalesce(pending, false) then
    return 'pending';
  end if;
  if best is null then
    return 'won';
  end if;
  return public.crew_faster(mine::numeric, best);
end $$;

/**
 * Grades and pays the race's Hogbucks bets that can be (book.ts gradeBet): an offer nobody took is void once betting
 * closed; a lost leg loses the bet; otherwise it waits for every leg, and the legs that won set the odds (a pushed or
 * void leg drops out of a parlay). Won: the bettor gets their stake and the winnings at those odds, the other side
 * the rest of what it held; lost: the other side gets the stake and what it held; push or void: both back. Graded only
 * against the field written down at the start. Anyone in the crew may ask; idempotent. Says how many it paid.
 */
create or replace function public.hogbucks_settle_race(p_race uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  -- refused unless the rider asking is in the race's crew
  crew uuid := public.race_crew(p_race);
  b public.crew_bets;
  outcomes text[];
  o text;
  leg jsonb;
  dec double precision;
  odds integer;
  profit integer;
  paid integer;
  wanted integer;
  done integer := 0;
  outcome text;
begin
  perform pg_advisory_xact_lock(hashtext('crankhog.book'), hashtext(p_race::text));
  -- only once results are final: they can change until a week after race day
  if (now() at time zone 'utc')::date < (select r.race_on + 8 from public.crew_races r where r.id = p_race) then
    return 0;
  end if;
  perform public.crew_close_field(p_race);
  -- every rider who could be paid, locked at once, least uid first
  perform public.hogbucks_lock(array(select u from public.crew_bets x, lateral (values (x.bettor), (x.counter)) v(u)
                                     where x.race_id = p_race and x.currency = 'hog' and x.hog_settled_at is null and u is not null));
  for b in select * from public.crew_bets x where x.race_id = p_race and x.currency = 'hog' and x.hog_settled_at is null order by x.created_at for update skip locked loop
    if b.counter is null then
      outcome := 'void';
    else
      outcomes := array(select public.crew_grade_leg(p_race, l, b.bettor, b.counter) from jsonb_array_elements(b.legs) l);
      outcome := case when 'lost' = any (outcomes) then 'lost'
                      when 'pending' = any (outcomes) then 'pending'
                      when 'won' = any (outcomes) then 'won'
                      when 'push' = any (outcomes) then 'push'
                      else 'void' end;
    end if;
    continue when outcome = 'pending';
    if outcome = 'won' then
      -- the legs that won set the odds: a pushed or void leg drops out of a parlay
      dec := 1;
      for leg, o in select l, outcomes[i] from jsonb_array_elements(b.legs) with ordinality x(l, i) loop
        if o = 'won' then
          dec := dec * public.crew_decimal((leg ->> 'odds')::numeric);
        end if;
      end loop;
      odds := case when jsonb_array_length(b.legs) = 1 then b.odds else public.crew_american_from_decimal(dec) end;
      profit := least(public.hogbucks_hog_profit(b.stake, odds), coalesce(b.held, 0));
      -- the bettor's stake back, and what they won as far as the day's cap allows; the rest back to the other side
      perform public.hogbucks_pay_back(b.bettor, b.stake, 'back:crewbet:' || b.id || ':' || b.bettor, jsonb_build_object('bet', b.id, 'race', p_race, 'why', 'won'));
      paid := public.hogbucks_pay_win(b.bettor, profit, 'win:crewbet:' || b.id || ':' || b.bettor, jsonb_build_object('bet', b.id, 'race', p_race));
      wanted := profit;
      perform public.hogbucks_pay_back(b.counter, coalesce(b.held, 0) - paid, 'back:crewbet:' || b.id || ':' || b.counter, jsonb_build_object('bet', b.id, 'race', p_race, 'why', 'lost'));
    elsif outcome = 'lost' then
      perform public.hogbucks_pay_back(b.counter, coalesce(b.held, 0), 'back:crewbet:' || b.id || ':' || b.counter, jsonb_build_object('bet', b.id, 'race', p_race, 'why', 'won'));
      paid := public.hogbucks_pay_win(b.counter, b.stake, 'win:crewbet:' || b.id || ':' || b.counter, jsonb_build_object('bet', b.id, 'race', p_race));
      wanted := b.stake;
      perform public.hogbucks_pay_back(b.bettor, b.stake - paid, 'back:cap:crewbet:' || b.id || ':' || b.bettor, jsonb_build_object('bet', b.id, 'race', p_race, 'why', 'cap'));
    else
      perform public.hogbucks_pay_back(b.bettor, b.stake, 'back:crewbet:' || b.id || ':' || b.bettor, jsonb_build_object('bet', b.id, 'race', p_race, 'why', outcome));
      if b.counter is not null then
        perform public.hogbucks_pay_back(b.counter, coalesce(b.held, 0), 'back:crewbet:' || b.id || ':' || b.counter, jsonb_build_object('bet', b.id, 'race', p_race, 'why', outcome));
      end if;
    end if;
    update public.crew_bets set hog_settled_at = now(), hog_outcome = outcome,
        hog_paid = case when outcome in ('won', 'lost') then paid end, hog_wanted = case when outcome in ('won', 'lost') then wanted end
      where id = b.id;
    done := done + 1;
  end loop;
  return done;
end $$;

-- The hype train ------------------------------------------------------------------------------------

/**
 * A watcher chips into the rider's hype train (1 to 1,000 a chip, 1,000 in the pot at most), once per tap: in the
 * rider's room, the rider riding a workout (`p_length_s`, its length as the room's hello gave it; the first chip sets
 * it), their Dares not Off. Held like a stake, never from tips, never below zero or while owed. Tells the room.
 */
create or replace function public.hogbucks_hype_chip(p_rider uuid, p_amount integer, p_length_s integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.crew_me();
  v_room text;
  dares text;
  h public.hogbucks_hype;
  pot integer;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a send.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000 then
    raise exception 'Chip in 1 to 1,000.' using errcode = '22023';
  end if;
  if exists (select 1 from public.hogbucks_hype_chips c where c.user_id = me and c.tap = p_key) then
    select y.* into h from public.hogbucks_hype y join public.hogbucks_hype_chips c on c.hype_id = y.id where c.user_id = me and c.tap = p_key;
    return jsonb_build_object('hype', h.id, 'pot', (select sum(c.amount) from public.hogbucks_hype_chips c where c.hype_id = h.id), 'again', true);
  end if;
  if p_rider is null or p_rider = me or not public.watch_guest(p_rider) then
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  select pr.watch_key, pr.watch_dares into v_room, dares from public.profiles pr
    where pr.user_id = p_rider and pr.riding_at > now() - interval '25 minutes';
  if v_room is null then
    raise exception 'They''re not riding right now.' using errcode = 'P0001';
  end if;
  if dares is null or dares = 'off' then
    raise exception 'They''ve turned gifts and pranks off.' using errcode = 'P0001';
  end if;
  -- as for tips (*_hogbucks_watch.sql): only from a sender who's trained for it, on an account a week old
  if (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = me and l.earned) < 1000 then
    raise exception 'The hype train opens once you''ve earned 1,000 Hogbucks training.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = me and u.created_at <= now() - interval '7 days') then
    raise exception 'The hype train opens once your account is a week old.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_lock(array[me, p_rider]);
  select * into h from public.hogbucks_hype y where y.rider = p_rider and y.room = v_room;
  if h.id is null then
    if p_length_s is null or p_length_s not between 300 and 43200 then
      raise exception 'The hype train needs a workout to finish.' using errcode = 'P0001';
    end if;
    insert into public.hogbucks_hype (rider, room, length_s) values (p_rider, v_room, p_length_s)
      on conflict (rider, room) do nothing;
    select * into h from public.hogbucks_hype y where y.rider = p_rider and y.room = v_room;
  end if;
  if h.status <> 'on' then
    raise exception 'That hype train has left.' using errcode = 'P0001';
  end if;
  pot := coalesce((select sum(c.amount) from public.hogbucks_hype_chips c where c.hype_id = h.id), 0);
  if pot + p_amount > 1000 then
    raise exception 'The hype train holds 1,000 at most. % more fits.', to_char(greatest(1000 - pot, 0), 'FM999,999') using errcode = 'P0001';
  end if;
  perform public.hogbucks_hold(me, p_amount, 'stake:hype:' || h.id || ':' || p_key, jsonb_build_object('hype', h.id, 'rider', p_rider), true);
  insert into public.hogbucks_hype_chips (hype_id, user_id, tap, amount) values (h.id, me, p_key, p_amount);
  perform realtime.send(jsonb_build_object('id', gen_random_uuid(), 'from', me, 'item', 'gift-hype', 'amount', p_amount, 'pot', pot + p_amount, 'length_s', h.length_s),
    'gift', public.watch_topic(p_rider) || ':stands', true);
  return jsonb_build_object('hype', h.id, 'pot', pot + p_amount, 'balance', public.hogbucks_balance(me));
end $$;

/**
 * Settles a hype train once its ride is over (the room changed, the rider stopped riding, or a day and a half went by):
 * the rider's paid ride that was going when it began, at least the workout's length (a minute's give), pays them the
 * pot as tips (what's left of the day's 1,500 in tips; the rest goes back to the newest chips first); anything else
 * gives every chip back. Waits while the ride isn't paid yet. Anyone in it may ask; idempotent.
 */
create or replace function public.hogbucks_hype_settle(p_hype uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  h public.hogbucks_hype;
  over boolean;
  ride record;
  pot integer;
  v_left integer;
  c record;
  give integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into h from public.hogbucks_hype y where y.id = p_hype;
  if h.id is null then
    return 'gone';
  end if;
  if h.status <> 'on' then
    return h.status;
  end if;
  over := now() > h.started_at + interval '36 hours'
       or not exists (select 1 from public.profiles p where p.user_id = h.rider and p.watch_key = h.room and p.riding_at > now() - interval '25 minutes');
  if not over then
    return 'on';
  end if;
  perform public.hogbucks_lock(array(select x.user_id from public.hogbucks_hype_chips x where x.hype_id = p_hype) || h.rider);
  select * into h from public.hogbucks_hype y where y.id = p_hype for update skip locked;
  if not found then
    return case when exists (select 1 from public.hogbucks_hype y where y.id = p_hype) then 'busy' else 'gone' end;
  end if;
  if h.status <> 'on' then
    return h.status;
  end if;
  -- the ride that was going when the train began: paid, standing, its time covering the train's start (five minutes'
  -- give either side), at least the workout long
  select l.ref, extract(epoch from (upper(l.span) - lower(l.span))) as long_s into ride
    from public.hogbucks_ledger l
    where l.user_id = h.rider and l.kind = 'earn' and (public.hogbucks_workout_of(l.ref)).kind = 'db:rides'
      and not public.hogbucks_taken_back(h.rider, l.ref)
      and lower(l.span) - interval '5 minutes' <= h.started_at and upper(l.span) + interval '5 minutes' >= h.started_at
    order by lower(l.span) desc limit 1;
  if ride.ref is null and now() <= h.started_at + interval '36 hours' then
    -- not paid yet (the ride syncs and pays after it ends)
    return 'on';
  end if;
  pot := coalesce((select sum(x.amount) from public.hogbucks_hype_chips x where x.hype_id = p_hype), 0);
  if ride.ref is not null and ride.long_s >= h.length_s - 60 then
    -- at most 1,500 in tips a UTC day (*_hogbucks_watch.sql)
    v_left := greatest(0, 1500 - coalesce((select sum(l.amount) from public.hogbucks_ledger l where l.user_id = h.rider and l.kind = 'tip'
      and l.at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), 0))::integer;
    give := least(pot, v_left);
    if give > 0 then
      perform public.hogbucks_wallet(h.rider);
      insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref, detail)
        values (h.rider, 'tip', give, false, 'tip:hype:' || h.id, jsonb_build_object('item', 'gift-hype', 'hype', h.id))
        on conflict (user_id, ref) do nothing;
      if found then
        perform public.hogbucks_pay_owed(h.rider, give, now(), 'tip:hype:' || h.id);
      end if;
    end if;
    -- past the day's tips: back to the newest chips first
    pot := pot - give;
    for c in select x.user_id, x.tap, x.amount from public.hogbucks_hype_chips x where x.hype_id = p_hype order by x.at desc loop
      exit when pot <= 0;
      perform public.hogbucks_pay_back(c.user_id, least(c.amount, pot), 'back:hype:' || h.id || ':' || c.tap, jsonb_build_object('hype', h.id, 'why', 'tips'));
      pot := pot - least(c.amount, pot);
    end loop;
    update public.hogbucks_hype set status = 'paid', settled_at = now(), result = jsonb_build_object('paid', give, 'ride', split_part(ride.ref, '#', 1)) where id = p_hype;
    return 'paid';
  end if;
  for c in select x.user_id, x.tap, x.amount from public.hogbucks_hype_chips x where x.hype_id = p_hype loop
    perform public.hogbucks_pay_back(c.user_id, c.amount, 'back:hype:' || h.id || ':' || c.tap, jsonb_build_object('hype', h.id, 'why', 'unfinished'));
  end loop;
  update public.hogbucks_hype set status = 'back', settled_at = now(), result = jsonb_build_object('ride', split_part(ride.ref, '#', 1)) where id = p_hype;
  return 'back';
end $$;

/** A hype train going away before it settled (the rider's account): every chip goes back. */
create or replace function public.hogbucks_hype_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  if old.status = 'on' then
    -- every watcher's lock, least uid first, before anything moves; an error stops the delete rather than strand a chip
    perform public.hogbucks_lock(array(select x.user_id from public.hogbucks_hype_chips x where x.hype_id = old.id));
    for c in select x.user_id, x.tap, x.amount from public.hogbucks_hype_chips x where x.hype_id = old.id loop
      perform public.hogbucks_pay_back(c.user_id, c.amount, 'back:hype:' || old.id || ':' || c.tap, jsonb_build_object('hype', old.id, 'why', 'gone'));
    end loop;
  end if;
  return old;
end $$;

drop trigger if exists hogbucks_hype_before_delete on public.hogbucks_hype;
create trigger hogbucks_hype_before_delete before delete on public.hogbucks_hype
  for each row execute function public.hogbucks_hype_before_delete();

/** The rider's hype train on this ride, for the ride screen: the pot and the workout's length, or null. */
create or replace function public.hogbucks_my_hype() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return (select jsonb_build_object('hype', y.id, 'length_s', y.length_s, 'started_at', y.started_at,
                                    'pot', coalesce((select sum(c.amount) from public.hogbucks_hype_chips c where c.hype_id = y.id), 0),
                                    'riders', (select count(distinct c.user_id) from public.hogbucks_hype_chips c where c.hype_id = y.id))
          from public.hogbucks_hype y join public.profiles p on p.user_id = y.rider and p.watch_key = y.room
          where y.rider = me and y.status = 'on');
end $$;

-- Who may call what -------------------------------------------------------------------------------

revoke execute on function public.hogbucks_lock(uuid[]) from public, anon, authenticated;
revoke execute on function public.hogbucks_stake_problem(uuid, integer, boolean, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_hold_words(text, text, bigint) from public, anon, authenticated;
drop function if exists public.hogbucks_hold(uuid, integer, text, jsonb, boolean, text);
revoke execute on function public.hogbucks_hold(uuid, integer, text, jsonb, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_big_hog_add(bigint) from public, anon, authenticated;
revoke execute on function public.hogbucks_bets_may(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_bets_won_today(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_hog_profit(integer, integer) from public, anon, authenticated;
revoke execute on function public.hogbucks_pay_back(uuid, integer, text, jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_pay_win(uuid, integer, text, jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_missed(uuid, integer, uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_bets_crew_take(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_pot_add(uuid, text, integer, uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_pot_balance(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_workout_of(text) from public, anon, authenticated;
revoke execute on function public.hogbucks_measure(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_settle_grace() from public, anon, authenticated;
revoke execute on function public.hogbucks_week_end(timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_name(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_bets_pace(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_check_stake(integer) from public, anon, authenticated;
revoke execute on function public.hogbucks_void_bet(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_bets_before_delete() from public, anon, authenticated;
revoke execute on function public.hogbucks_hog_week_settle(uuid) from public, anon, authenticated;
revoke execute on function public.crew_bets_before_delete() from public, anon, authenticated;
revoke execute on function public.crew_split(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.crew_faster(numeric, numeric) from public, anon, authenticated;
revoke execute on function public.crew_grade_leg(uuid, jsonb, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_hype_before_delete() from public, anon, authenticated;

revoke execute on function public.hogbucks_challenge(uuid, text, integer, text) from public, anon;
revoke execute on function public.hogbucks_answer_challenge(uuid, boolean) from public, anon;
revoke execute on function public.hogbucks_post_bounty(uuid, text, integer, text) from public, anon;
revoke execute on function public.hogbucks_enter_bounty(uuid) from public, anon;
revoke execute on function public.hogbucks_call_shot(text, numeric, integer, uuid, text) from public, anon;
revoke execute on function public.hogbucks_cancel_bet(uuid) from public, anon;
revoke execute on function public.hogbucks_settle(uuid) from public, anon;
revoke execute on function public.hogbucks_my_bets() from public, anon;
revoke execute on function public.hogbucks_set_house(boolean) from public, anon;
revoke execute on function public.hogbucks_big_hog_feed(integer, text) from public, anon;
revoke execute on function public.hogbucks_big_hog() from public, anon;
revoke execute on function public.hogbucks_crew_dues(uuid, integer, text) from public, anon;
revoke execute on function public.hogbucks_crew_buy(uuid, text, text) from public, anon;
revoke execute on function public.hogbucks_crew(uuid) from public, anon;
revoke execute on function public.hogbucks_race_finish(uuid) from public, anon;
revoke execute on function public.set_book_hogbucks(uuid, boolean) from public, anon;
revoke execute on function public.place_bet(uuid, text, jsonb, integer, integer, text, text) from public, anon;
revoke execute on function public.place_bet(uuid, text, jsonb, integer, integer) from public, anon;
revoke execute on function public.remove_from_crew(uuid, uuid) from public, anon;
revoke execute on function public.take_bet(uuid) from public, anon;
revoke execute on function public.crew_race_bets(uuid) from public, anon;
revoke execute on function public.crew_book_bets(uuid) from public, anon;
revoke execute on function public.crew_book_hogbucks(uuid) from public, anon;
revoke execute on function public.mark_square(uuid, uuid, numeric, boolean) from public, anon;
revoke execute on function public.hogbucks_settle_race(uuid) from public, anon;
revoke execute on function public.hogbucks_hype_chip(uuid, integer, integer, text) from public, anon;
revoke execute on function public.hogbucks_hype_settle(uuid) from public, anon;
revoke execute on function public.hogbucks_my_hype() from public, anon;

grant execute on function public.hogbucks_challenge(uuid, text, integer, text) to authenticated;
grant execute on function public.hogbucks_answer_challenge(uuid, boolean) to authenticated;
grant execute on function public.hogbucks_post_bounty(uuid, text, integer, text) to authenticated;
grant execute on function public.hogbucks_enter_bounty(uuid) to authenticated;
grant execute on function public.hogbucks_call_shot(text, numeric, integer, uuid, text) to authenticated;
grant execute on function public.hogbucks_cancel_bet(uuid) to authenticated;
grant execute on function public.hogbucks_settle(uuid) to authenticated;
grant execute on function public.hogbucks_my_bets() to authenticated;
grant execute on function public.hogbucks_set_house(boolean) to authenticated;
grant execute on function public.hogbucks_big_hog_feed(integer, text) to authenticated;
grant execute on function public.hogbucks_big_hog() to authenticated;
grant execute on function public.hogbucks_crew_dues(uuid, integer, text) to authenticated;
grant execute on function public.hogbucks_crew_buy(uuid, text, text) to authenticated;
grant execute on function public.hogbucks_crew(uuid) to authenticated;
grant execute on function public.hogbucks_race_finish(uuid) to authenticated;
grant execute on function public.set_book_hogbucks(uuid, boolean) to authenticated;
grant execute on function public.place_bet(uuid, text, jsonb, integer, integer, text, text) to authenticated;
grant execute on function public.place_bet(uuid, text, jsonb, integer, integer) to authenticated;
grant execute on function public.remove_from_crew(uuid, uuid) to authenticated;
grant execute on function public.take_bet(uuid) to authenticated;
grant execute on function public.crew_race_bets(uuid) to authenticated;
grant execute on function public.crew_book_bets(uuid) to authenticated;
grant execute on function public.crew_book_hogbucks(uuid) to authenticated;
grant execute on function public.mark_square(uuid, uuid, numeric, boolean) to authenticated;
grant execute on function public.hogbucks_settle_race(uuid) to authenticated;
grant execute on function public.hogbucks_hype_chip(uuid, integer, integer, text) to authenticated;
grant execute on function public.hogbucks_hype_settle(uuid) to authenticated;
grant execute on function public.hogbucks_my_hype() to authenticated;
