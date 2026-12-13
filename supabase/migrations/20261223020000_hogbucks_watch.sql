-- CrankHog Hogbucks (December 2026): gifts and pranks while a friend rides.
--
-- - A friend watching a ride live (*_watch_along.sql) can send the rider a gift
--   or a prank from the tray on the Watch page, paying in Hogbucks
--   (core/hogbucks/tray.ts): a water bottle (10, to the rider), a tip of any
--   amount from 1 to 1,000 (to the rider), a coach compliment, a cowbell,
--   confetti, a banana peel, a rubber chicken, fog, disco, a coach swap, a
--   mustache. Nothing here changes the trainer (dares come later).
-- - hogbucks_send bounds every send itself, whatever the app says:
--   - the watcher is a guest of the rider's room as it is now (watch_guest:
--     friends, nobody kept apart or banned, joined this ride's room), and the
--     rider is riding now (their stamp fresh), so nobody pays for a ride that
--     has ended;
--   - the rider's Dares (Settings → Community → Watching you ride) aren't Off.
--     The rider's app tells the database its mode (hogbucks_watch_mode) when the
--     setting changes and each time a room opens; a new room forgets it until
--     the app says it again (watch_set below), so a rider on an app too old to
--     play gifts is never sent one (it would be paid for and never seen);
--   - the item is on the tray (`active`, a gift, prank or tip), its price is
--     the list's (the price the watcher saw has to be the list's, or nothing
--     is charged and they're told the new one), and a tip is 1 to 1,000;
--   - one send every two seconds a watcher, and 300 a day, counted from the
--     ledger under the watcher's lock;
--   - each tap carries a key: the same key again (a double tap, a retry, a
--     slow network) sends nothing more and says what it sent (`send:<key>`);
--   - under the watcher's lock (and the rider's, for a tip, taken in a fixed
--     order): nothing while their piggy bank is below zero or a deleted workout
--     is still owed for, and never below zero by sending;
--   - it charges the watcher (kind `send`), and for a tip or the bottle credits
--     the rider (kind `tip`, never in the lifetime meter), paying off anything
--     the rider owes first (hogbucks_pay_owed); pranks and the compliment are
--     spent, with no one paid;
--   - tips can't pool Hogbucks into one account from made-up friends (the room
--     and "riding now" are the rider's own to make): a rider takes at most 1,500
--     a UTC day in tips, the bottle included, counted from the ledger under the
--     rider's lock; and only a sender with 1,000 earned on their lifetime meter
--     (minutes trained, `earned` rows) and an account a week old may tip or send
--     the bottle (pranks and the compliment are anyone's);
--   - nobody pays for a send that wouldn't play: a coach compliment is refused
--     within 30 seconds of the last one anyone sent that rider (their coach
--     says one at a time), and a coach swap once the rider has had three in
--     this ride (counted by the room's key, kept in each send's detail as
--     `room`, a hash of it, never the key itself); both counted under the
--     rider's lock;
--   - a mustache is the rider's for 24 hours (hogbucks_owned, `prank-mustache`,
--     until, and who drew it, `by`), one a day from each sender to each rider
--     (so it can't be drawn straight back on after a shave for half the shave's
--     price), and they can pay 300 to shave it off early: `mustache-shave`, an
--     item they buy through hogbucks_buy, which ends it. One drawn by someone
--     they've since blocked (or who's banned) comes off free:
--     hogbucks_shave_blocked;
--   - then it tells the room, in its stands (where only the database speaks),
--     event `gift`: { id, from, item, amount }.
-- - hogbucks_buy refuses tray items (they're sent, never bought), and sells the
--   shave only while there's a mustache to shave.
-- - For the bets and dares PRs: tips are spendable in the shop but never on a
--   bet, so a ring of accounts can't feed one bettor. hogbucks_wagerable(user)
--   is what a rider may stake: the piggy bank less everything they took from
--   other riders in the last 30 days (tips, and the bets' `win` and the dares'
--   `dare_won` rows, so winnings can't be staked again at once), never below
--   zero. Internal: a bet's function calls it under the rider's lock; no app
--   can.
-- Run once over the schema; it can run again safely.

-- The rider's Dares ---------------------------------------------------------------------------

-- null: the rider's app hasn't said yet (or a new room has forgotten it), so nothing is sent; written only through
-- hogbucks_watch_mode and watch_set, never the table (no column grant)
alter table public.profiles add column if not exists watch_dares text;
alter table public.profiles drop constraint if exists profiles_watch_dares_check;
alter table public.profiles add constraint profiles_watch_dares_check check (watch_dares is null or watch_dares in ('off', 'pranks', 'wave', 'anytime'));

/** The rider's Dares, as their app has them (core/hogbucks/tray.ts DareMode): Off refuses every gift and prank. */
create or replace function public.hogbucks_watch_mode(p_mode text) returns void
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
  update public.profiles set watch_dares = p_mode where user_id = me;
end $$;

/**
 * As in *_watch_along.sql, and a new room (a ride starting, someone blocked) forgets the rider's Dares until their app
 * says them again (hogbucks_watch_mode, right after): an app from before gifts never says them, so it's never sent one.
 */
create or replace function public.watch_set(p_open boolean, p_new boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_open is null then
    update public.profiles set watch_open = false, watch_key = null, watch_dares = null where user_id = me;
    delete from public.watch_guests where rider = me;
    return null;
  end if;
  update public.profiles
    set watch_open = p_open,
        watch_dares = case when coalesce(p_new, false) or watch_key is null then null else watch_dares end,
        watch_key = case when coalesce(p_new, false) or watch_key is null
                         then replace(gen_random_uuid()::text, '-', '')
                         else watch_key end
    where user_id = me;
  if coalesce(p_new, false) then
    delete from public.watch_guests where rider = me;
  end if;
  return public.watch_topic(me);
end $$;

-- The tray's prices ---------------------------------------------------------------------------

-- rebuilt as what it already allows, the kinds already in use, and this migration's own, so a re-run never drops a later migration's kinds
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.hogbucks_prices'::regclass and c.conname = 'hogbucks_prices_kind_check'
    union select p.kind from public.hogbucks_prices p
    union select unnest(array['wear', 'keep', 'use', 'timed', 'burn', 'gift', 'prank', 'tip', 'shave'])
  ) x;
  alter table public.hogbucks_prices drop constraint if exists hogbucks_prices_kind_check;
  execute format('alter table public.hogbucks_prices add constraint hogbucks_prices_kind_check check (kind in (%s))', kinds);
end
$$;

-- `active`: on the tray (drawn and working, core/hogbucks/tray.ts `ready`; a test keeps them the same). The mustache's
-- `days` is how long it stays. The shave is the rider's to buy, while they have a mustache.
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('gift-bottle', 10, 'gift', null, true, false),
  ('gift-tip', null, 'tip', null, true, false),
  ('gift-compliment', 20, 'gift', null, true, false),
  ('prank-cowbell', 5, 'prank', null, true, false),
  ('prank-confetti', 15, 'prank', null, true, false),
  ('prank-banana', 20, 'prank', null, true, false),
  ('prank-chicken', 25, 'prank', null, true, false),
  ('prank-fog', 40, 'prank', null, true, false),
  ('prank-disco', 60, 'prank', null, true, false),
  ('prank-swap', 80, 'prank', null, true, false),
  ('prank-mustache', 150, 'prank', 1, true, false),
  ('mustache-shave', 300, 'shave', null, true, false)
on conflict (item) do nothing;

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
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);
end
$$;

-- a watcher's sends of the last day, for the pace and the daily count; a rider's tips, for the day's cap and what
-- they may wager
create index if not exists hogbucks_ledger_sends on public.hogbucks_ledger (user_id, at) where kind = 'send';
create index if not exists hogbucks_ledger_tips on public.hogbucks_ledger (user_id, at) where kind = 'tip';
-- everyone's sends to one rider, for the compliment's gap and the ride's coach swaps
create index if not exists hogbucks_ledger_sent_to on public.hogbucks_ledger ((detail ->> 'rider'), at) where kind = 'send';

-- who drew a mustache (prank-mustache rows only): one drawn by someone the rider has since blocked comes off free
alter table public.hogbucks_owned add column if not exists by uuid references auth.users (id) on delete set null;

/** What a rider may stake (the bets and dares PRs): the piggy bank less the tips, wins and dare winnings they took in the last 30 days, never below zero. */
create or replace function public.hogbucks_wagerable(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select greatest(0, public.hogbucks_balance(p_user) - coalesce((select sum(l.amount::bigint) from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind in ('tip', 'win', 'dare_won') and l.at > now() - interval '30 days'), 0))
$$;

-- Sending ------------------------------------------------------------------------------------

/**
 * Sends the rider `p_rider` a gift or a prank from the tray, once per tap (`p_key`: the same key again sends nothing
 * more and says what it sent). `p_amount` is a tip's amount, or the price the watcher saw for anything else (null
 * takes the list's). Refused, in words, unless the watcher is in the rider's room, the rider is riding with Dares not
 * Off, the item is on the tray, the pace allows, nothing is owed, and the piggy bank has it. Says what it sent and
 * what's left: { id, item, amount, balance }.
 */
create or replace function public.hogbucks_send(p_rider uuid, p_item text, p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.hogbucks_prices;
  done public.hogbucks_ledger;
  dares text;
  cost integer;
  bal bigint;
  owes integer;
  last_at timestamptz;
  today integer;
  sid uuid := gen_random_uuid();
  to_rider boolean;
  rider_name text;
  meter bigint;
  taken bigint;
  utc_day timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  room text;
  rider_lock boolean;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a send.' using errcode = '22023';
  end if;
  -- this tap went through already (its answer lost on the way, say): say what it sent, and send nothing more, even if
  -- the ride has ended since. Looked at again under the lock below, for the same tap arriving twice at once.
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'send:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'id', 'item', done.detail ->> 'item', 'amount', -done.amount,
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  if p_rider is null or not public.watch_guest(p_rider) then
    -- a refusal in words (the app takes 42501 for being signed out)
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  select * into p from public.hogbucks_prices where item = p_item and active and kind in ('gift', 'prank', 'tip');
  if not found then
    raise exception 'That isn''t on the tray.' using errcode = '22023';
  end if;
  if p.kind = 'tip' then
    if p_amount is null or p_amount < 1 or p_amount > 1000 then
      raise exception 'A tip is 1 to 1,000.' using errcode = '22023';
    end if;
    cost := p_amount;
  else
    if p.price is null then
      raise exception 'That isn''t on the tray.' using errcode = '22023';
    end if;
    -- never charged more (or less) than the watcher was shown: a price tuned since they read it is said, not taken
    if p_amount is not null and p_amount <> p.price then
      raise exception 'That costs % now.', to_char(p.price, 'FM999,999,999') using errcode = '22023';
    end if;
    cost := p.price;
  end if;
  to_rider := p.kind = 'tip' or p.item = 'gift-bottle';
  -- what's counted across everyone sending to this rider (tips, the compliment's gap, the ride's coach swaps)
  rider_lock := to_rider or p.item in ('gift-compliment', 'prank-swap');

  -- the watcher's lock, and for what's counted per rider theirs too, always in the same order, so two friends sending to
  -- each other at once can't wait on each other
  if rider_lock then
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(least(me::text, p_rider::text)));
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(greatest(me::text, p_rider::text)));
  else
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  end if;

  select * into done from public.hogbucks_ledger where user_id = me and ref = 'send:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'id', 'item', done.detail ->> 'item', 'amount', -done.amount,
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;

  select pr.watch_dares into dares from public.profiles pr where pr.user_id = p_rider;
  if dares is null or dares = 'off' then
    raise exception 'They''ve turned gifts and pranks off.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles pr where pr.user_id = p_rider and pr.riding_at > now() - interval '25 minutes') then
    raise exception 'They''re not riding right now.' using errcode = 'P0001';
  end if;

  select max(l.at), count(*) into last_at, today from public.hogbucks_ledger l
    where l.user_id = me and l.kind = 'send' and l.at > now() - interval '1 day';
  if last_at is not null and last_at > now() - interval '2 seconds' then
    raise exception 'Slow down a little.' using errcode = '54000';
  end if;
  if today >= 300 then
    raise exception 'That''s a lot of sending for one day. Try again tomorrow.' using errcode = '54000';
  end if;
  -- the room as it is now, by a hash of its key (the key itself stays out of the ledger)
  select coalesce(nullif(btrim(pr.display_name), ''), 'They'), left(md5(coalesce(pr.watch_key, '')), 16) into rider_name, room
    from public.profiles pr where pr.user_id = p_rider;
  -- nobody pays for what wouldn't play: their coach says one compliment at a time, and a ride takes three coach swaps
  if p.item = 'gift-compliment' and exists (select 1 from public.hogbucks_ledger l
      where l.kind = 'send' and l.detail ->> 'rider' = p_rider::text and l.at > now() - interval '30 seconds' and l.detail ->> 'item' = 'gift-compliment') then
    raise exception 'Their coach is still passing on the last one. Try again in a few seconds.' using errcode = '54000';
  end if;
  if p.item = 'prank-swap' and (select count(*) from public.hogbucks_ledger l
      where l.kind = 'send' and l.detail ->> 'rider' = p_rider::text and l.detail ->> 'item' = 'prank-swap' and l.detail ->> 'room' = room
        and l.at > now() - interval '1 day') >= 3 then
    raise exception 'They''ve had all the coach swaps one ride can take.' using errcode = 'P0001';
  end if;
  -- tips (the bottle too) only from a sender who's trained for it, on an account a week old: made-up friends can't
  -- pool Hogbucks into one account
  if to_rider then
    select coalesce(sum(l.amount::bigint), 0) into meter from public.hogbucks_ledger l where l.user_id = me and l.earned;
    if meter < 1000 then
      raise exception 'Tips open once you''ve earned 1,000 Hogbucks training.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from auth.users u where u.id = me and u.created_at <= now() - interval '7 days') then
      raise exception 'Tips open once your account is a week old.' using errcode = 'P0001';
    end if;
  end if;
  -- one mustache a day from each sender to each rider: never straight back on after a shave
  if p.item = 'prank-mustache' and exists (select 1 from public.hogbucks_ledger l
      where l.user_id = me and l.kind = 'send' and l.at >= utc_day and l.detail ->> 'item' = 'prank-mustache' and l.detail ->> 'rider' = p_rider::text) then
    raise exception 'You''ve drawn on % once today already.', rider_name using errcode = 'P0001';
  end if;

  perform public.hogbucks_wallet(me);
  -- the hungry hog eats first, as for buying, so the balance checked is the one that's really there
  perform public.hogbucks_feed_hog(me);
  bal := public.hogbucks_balance(me);
  if bal < 0 then
    raise exception 'You lost a dare. Earn it back before you send anything.' using errcode = '22023';
  end if;
  select w.owed into owes from public.hogbucks_wallets w where w.user_id = me;
  if coalesce(owes, 0) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off first.', to_char(owes, 'FM999,999,999') using errcode = '22023';
  end if;
  if bal < cost then
    raise exception '% to go.', to_char(cost - bal, 'FM999,999,999') using errcode = '22023';
  end if;
  -- at most 1,500 in tips a UTC day to any one rider, the bottle included (counted under the rider's lock)
  if to_rider then
    select coalesce(sum(l.amount::bigint), 0) into taken from public.hogbucks_ledger l where l.user_id = p_rider and l.kind = 'tip' and l.at >= utc_day;
    if taken >= 1500 then
      raise exception '% has had all the tips they can take today.', rider_name using errcode = 'P0001';
    end if;
    if taken + cost > 1500 then
      raise exception '% can take % more in tips today.', rider_name, to_char(1500 - taken, 'FM999,999,999') using errcode = 'P0001';
    end if;
  end if;

  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'send', -cost, 'send:' || p_key, jsonb_build_object('id', sid, 'item', p.item, 'rider', p_rider, 'amount', cost, 'room', room));
  if to_rider then
    perform public.hogbucks_wallet(p_rider);
    insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
      values (p_rider, 'tip', cost, 'tip:' || me || ':' || p_key, jsonb_build_object('id', sid, 'item', p.item, 'from', me));
    -- what the rider owes from a deleted workout comes out of it first, as from a workout
    perform public.hogbucks_pay_owed(p_rider, cost, now(), 'tip:' || me || ':' || p_key);
  end if;
  if p.item = 'prank-mustache' then
    insert into public.hogbucks_owned (user_id, item, uses, until, by)
      values (p_rider, p.item, 0, now() + make_interval(days => coalesce(p.days, 1)), me)
      on conflict (user_id, item) do update set
        until = greatest(coalesce(public.hogbucks_owned.until, now()), now() + make_interval(days => coalesce(p.days, 1))),
        bought_at = now(),
        by = excluded.by;
  end if;

  perform realtime.send(jsonb_build_object('id', sid, 'from', me, 'item', p.item, 'amount', cost),
    'gift', public.watch_topic(p_rider) || ':stands', true);
  return jsonb_build_object('id', sid, 'item', p.item, 'amount', cost, 'balance', bal - cost);
end $$;

-- Buying -------------------------------------------------------------------------------------

/**
 * As in *_hogbucks_shop.sql, and: what's on the tray is sent (hogbucks_send), never bought; the shave
 * (`mustache-shave`) is sold only while the rider has a mustache, and buying it ends the mustache at once.
 */
create or replace function public.hogbucks_buy(p_item text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.hogbucks_prices;
  bal bigint;
  o public.hogbucks_owned;
  done public.hogbucks_ledger;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a purchase.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  -- this tap went through already: say so, and buy nothing more
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'buy:' || p_item || ':' || p_key;
  if found then
    return jsonb_build_object('item', p_item, 'price', -done.amount, 'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  perform public.hogbucks_feed_hog(me);
  select * into p from public.hogbucks_prices where item = p_item and active;
  if not found or p.price is null or p.kind not in ('wear', 'keep', 'use', 'timed', 'shave') then
    raise exception 'That isn''t for sale.' using errcode = '22023';
  end if;
  if p.kind = 'shave' and not exists (select 1 from public.hogbucks_owned x where x.user_id = me and x.item = 'prank-mustache' and x.until > now()) then
    raise exception 'There''s no mustache to shave.' using errcode = '22023';
  end if;
  select * into o from public.hogbucks_owned where user_id = me and item = p_item;
  if found and p.kind in ('wear', 'keep') then
    raise exception 'That''s already yours.' using errcode = '23505';
  end if;
  bal := public.hogbucks_balance(me);
  if bal < 0 then
    raise exception 'You lost a dare. Earn it back before you buy anything.' using errcode = '22023';
  end if;
  -- what a deleted workout still owes isn't the rider's to spend: the next workouts pay it off first
  if (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off, then you can buy again.',
      to_char((select w.owed from public.hogbucks_wallets w where w.user_id = me), 'FM999,999,999') using errcode = '22023';
  end if;
  if bal < p.price then
    raise exception '% to go.', to_char(p.price - bal, 'FM999,999,999') using errcode = '22023';
  end if;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'buy', -p.price, 'buy:' || p_item || ':' || p_key, jsonb_build_object('item', p_item, 'price', p.price));
  if p.kind = 'shave' then
    update public.hogbucks_owned set until = now() where user_id = me and item = 'prank-mustache';
    return jsonb_build_object('item', p_item, 'price', p.price, 'balance', bal - p.price);
  end if;
  insert into public.hogbucks_owned (user_id, item, uses, until)
    values (me, p_item,
      case when p.kind = 'use' then 1 else 0 end,
      case when p.kind = 'timed' then now() + make_interval(days => p.days) end)
    on conflict (user_id, item) do update set
      uses = public.hogbucks_owned.uses + case when p.kind = 'use' then 1 else 0 end,
      until = case when p.kind = 'timed' then greatest(coalesce(public.hogbucks_owned.until, now()), now()) + make_interval(days => p.days) else public.hogbucks_owned.until end,
      bought_at = now();
  return jsonb_build_object('item', p_item, 'price', p.price, 'balance', bal - p.price);
end $$;

/**
 * Ends the rider's mustache for free when whoever drew it is someone they've since blocked, or who's banned
 * (kept_apart): a block shouldn't leave them wearing it, or paying to be rid of it. True when it came off.
 */
create or replace function public.hogbucks_shave_blocked() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  update public.hogbucks_owned o set until = now()
    where o.user_id = me and o.item = 'prank-mustache' and o.until > now() and o.by is not null and public.kept_apart(me, o.by);
  return found;
end $$;

-- Who may call what ---------------------------------------------------------------------------

revoke execute on function public.hogbucks_watch_mode(text) from public, anon;
revoke execute on function public.hogbucks_send(uuid, text, integer, text) from public, anon;
revoke execute on function public.watch_set(boolean, boolean) from public, anon;
revoke execute on function public.hogbucks_buy(text, text) from public, anon;
revoke execute on function public.hogbucks_shave_blocked() from public, anon;
revoke execute on function public.hogbucks_wagerable(uuid) from public, anon, authenticated;
grant execute on function public.hogbucks_shave_blocked() to authenticated;
grant execute on function public.hogbucks_watch_mode(text) to authenticated;
grant execute on function public.hogbucks_send(uuid, text, integer, text) to authenticated;
grant execute on function public.watch_set(boolean, boolean) to authenticated;
grant execute on function public.hogbucks_buy(text, text) to authenticated;
