-- CrankHog Hogbucks (December 2026): the shop.
--
-- - One price list (hogbucks_prices), so prices can be tuned without shipping an
--   app (Ray's plan: under 1,000 as the mockup had them, 1,000 to 10,000 half
--   again, over 10,000 doubled). The app's catalogue (core/hogbucks/shop.ts) is
--   checked against it by a test.
-- - Buying never takes the piggy bank below zero, and nothing can be bought
--   while it's below zero (Ray's rule: only a lost dare takes a rider negative,
--   and they earn it back before buying anything), nor while a deleted workout
--   is still owed for (what's owed isn't theirs to spend): hogbucks_buy.
-- - Only what's drawn and working is for sale (`active`, the app's `ready`; a
--   test keeps them the same), so nothing undrawn can be bought by calling the
--   function directly. Secret items (`secret`) stay out of the price list, so
--   the list doesn't give the secret away.
-- - What a rider owns is hogbucks_owned: kept for good (wear, keep), uses left
--   (use: hogbucks_use spends one, once per tap), or running until a time
--   (timed: buying again adds the days on).
-- - The burn pile takes any amount for nothing (hogbucks_burn); like any
--   spending it can't go below zero.
-- - Every purchase is a ledger row (kinds buy and burn), so the piggy bank's
--   list says where the Hogbucks went. The price is always the list's, never
--   the device's, and the balance is checked under the rider's lock. Each tap
--   carries its own key (`p_key`): the same key twice (a double tap, a retry,
--   a slow network) buys once and says what that bought.
-- Run once over the schema; it can run again safely.

create table if not exists public.hogbucks_prices (
  item   text    primary key check (item ~ '^[a-z][a-z0-9-]{1,39}$'),
  -- null: any amount (the burn pile)
  price  integer check (price is null or price >= 0),
  kind   text    not null check (kind in ('wear', 'keep', 'use', 'timed', 'burn')),
  days   integer check (days is null or days between 1 and 366),
  -- for sale: drawn and working in the app (core/hogbucks/shop.ts `ready`)
  active boolean not null default true,
  -- left out of the price list (found, not shown)
  secret boolean not null default false
);
alter table public.hogbucks_prices add column if not exists secret boolean not null default false;

insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('bike-penny', 6000, 'wear', null, true, false),
  ('bike-tandem', 9000, 'wear', null, true, false),
  ('bike-bmx', 3750, 'wear', null, true, false),
  ('bike-cruiser', 4500, 'wear', null, true, false),
  ('bike-recumbent', 5250, 'wear', null, true, false),
  ('bike-unicycle', 7500, 'wear', null, true, false),
  ('bike-cart', 4500, 'wear', null, true, false),
  ('bike-chair', 5250, 'wear', null, true, false),
  ('bike-bigwheel', 3750, 'wear', null, true, false),
  ('bike-mower', 9000, 'wear', null, true, false),
  ('bike-horse', 12000, 'wear', null, true, false),
  ('bike-hover', 13500, 'wear', null, true, false),
  ('bike-rocket', 24000, 'wear', null, true, false),
  ('bike-tub', 10500, 'wear', null, true, false),
  ('bike-rickshaw', 13500, 'wear', null, true, false),
  ('bike-gold', 50000, 'wear', null, true, false),
  ('bike-warhog', 250000, 'wear', null, true, false),
  ('kit-tourist', 3750, 'wear', null, true, false),
  ('kit-farmer', 3750, 'wear', null, true, false),
  ('kit-suit', 3750, 'wear', null, true, false),
  ('kit-banana', 2250, 'wear', null, true, false),
  ('kit-hotdog', 2250, 'wear', null, true, false),
  ('kit-dino', 4500, 'wear', null, true, false),
  ('kit-astro', 6000, 'wear', null, true, false),
  ('kit-jester', 3750, 'wear', null, true, false),
  ('kit-hogsuit', 4500, 'wear', null, true, false),
  ('kit-chef', 3000, 'wear', null, true, false),
  ('kit-lifeguard', 2700, 'wear', null, true, false),
  ('kit-cape', 900, 'wear', null, true, false),
  ('kit-duckhat', 400, 'wear', null, true, false),
  ('kit-propeller', 500, 'wear', null, true, false),
  ('kit-googly', 300, 'wear', null, true, false),
  ('kit-foamfinger', 600, 'wear', null, true, false),
  ('body-clav', 6767, 'wear', null, true, true),
  ('body-skeleton', 7500, 'wear', null, true, false),
  ('body-hog', 12000, 'wear', null, true, false),
  ('cloud-storm', 500, 'keep', null, true, false),
  ('cloud-tub', 3000, 'keep', null, true, false),
  ('cloud-blimp', 3750, 'keep', null, true, false),
  ('cloud-ufo', 6000, 'keep', null, true, false),
  ('cloud-throne', 11250, 'keep', null, true, false),
  ('entrance-lightning', 600, 'keep', null, true, false),
  ('entrance-parachute', 600, 'keep', null, true, false),
  ('entrance-rocket', 600, 'keep', null, true, false),
  ('entrance-rainbow', 600, 'keep', null, true, false),
  ('road-snow', 800, 'keep', null, true, false),
  ('road-rain', 800, 'keep', null, true, false),
  ('road-fog', 800, 'keep', null, true, false),
  ('road-sandstorm', 800, 'keep', null, true, false),
  ('road-meteors', 800, 'keep', null, true, false),
  ('road-sunset', 1500, 'keep', null, true, false),
  ('road-crowd', 2250, 'keep', null, true, false),
  ('road-mariachi', 1800, 'keep', null, true, false),
  ('road-fireworks', 600, 'keep', null, true, false),
  ('road-moon', 3000, 'keep', null, true, false),
  ('coach-bribe', 500, 'use', null, true, false),
  ('coach-tracksuit', 500, 'keep', null, true, false),
  ('coach-toga', 500, 'keep', null, true, false),
  ('coach-santa', 500, 'keep', null, true, false),
  ('coach-lifeguard', 500, 'keep', null, true, false),
  ('coach-golfcart', 2250, 'keep', null, true, false),
  ('coach-hotdogcart', 2250, 'keep', null, true, false),
  ('coach-segway', 2250, 'keep', null, true, false),
  ('coach-hype', 100, 'use', null, true, false),
  ('coach-roast', 200, 'use', null, true, false),
  ('title-duke', 1500, 'keep', null, true, false),
  ('title-certified', 1500, 'keep', null, true, false),
  ('title-sir', 1500, 'keep', null, true, false),
  ('frame-gold', 2250, 'keep', null, true, false),
  ('frame-wood', 2250, 'keep', null, true, false),
  ('frame-fire', 2250, 'keep', null, true, false),
  ('gold-name', 3000, 'timed', 30, true, false),
  ('wave-dab', 400, 'keep', null, true, false),
  ('wave-salute', 400, 'keep', null, true, false),
  ('wave-flex', 400, 'keep', null, true, false),
  ('wave-moonwalk', 400, 'keep', null, true, false),
  ('wave-fingerguns', 400, 'keep', null, true, false),
  ('stickers-1', 300, 'keep', null, true, false),
  ('pet-treat', 50, 'use', null, true, false),
  ('pet-tricks', 800, 'keep', null, true, false),
  ('pet-hat', 300, 'keep', null, true, false),
  ('counter-rod', 150, 'use', null, true, false),
  ('counter-umbrella', 100, 'use', null, true, false),
  ('counter-decoy', 200, 'use', null, true, false),
  ('burn', null, 'burn', null, true, false),
  ('big-hog', null, 'burn', null, true, false),
  ('well', 25, 'use', null, true, false),
  ('star', 15000, 'keep', null, true, false),
  ('statue', 100000, 'keep', null, true, false),
  ('billboard', 500, 'timed', 7, true, false),
  ('hill', 3000, 'keep', null, true, false),
  ('toilet', 30000, 'keep', null, true, false)
on conflict (item) do nothing;

create table if not exists public.hogbucks_owned (
  user_id   uuid        not null references auth.users (id) on delete cascade,
  item      text        not null references public.hogbucks_prices (item),
  bought_at timestamptz not null default now(),
  uses      integer     not null default 0 check (uses >= 0),
  until     timestamptz,
  primary key (user_id, item)
);

-- each use spent, by its tap's key: the same tap twice spends one
create table if not exists public.hogbucks_use_keys (
  user_id uuid        not null references auth.users (id) on delete cascade,
  key     text        not null check (key ~ '^[A-Za-z0-9-]{8,64}$'),
  item    text        not null,
  at      timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.hogbucks_use_keys enable row level security;
revoke all on public.hogbucks_use_keys from public, anon, authenticated;

alter table public.hogbucks_prices enable row level security;
alter table public.hogbucks_owned enable row level security;
revoke all on public.hogbucks_prices from public, anon, authenticated;
revoke all on public.hogbucks_owned from public, anon, authenticated;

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
    union select unnest(array['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn'])
  ) x;
  alter table public.hogbucks_ledger drop constraint if exists hogbucks_ledger_kind_check;
  execute format('alter table public.hogbucks_ledger add constraint hogbucks_ledger_kind_check check (kind in (%s))', kinds);
end
$$;

/** The price list, for the shop. */
create or replace function public.hogbucks_price_list()
returns table (item text, price integer, kind text, days integer)
language sql stable security definer set search_path = '' as $$
  select p.item, p.price, p.kind, p.days from public.hogbucks_prices p where p.active and not p.secret order by p.item
$$;

/** What the rider owns. */
create or replace function public.hogbucks_owned_list()
returns table (item text, bought_at timestamptz, uses integer, until timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query select o.item, o.bought_at, o.uses, o.until from public.hogbucks_owned o where o.user_id = me;
end $$;

/**
 * Buys one of an item at the list price, once per tap (`p_key`, the device's key for it: the same key again says what
 * it bought). Refused while the piggy bank is below zero, when it would go below zero, and for something kept for good
 * that the rider already has. Says what it cost and what's left.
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
  if not found or p.price is null or p.kind = 'burn' then
    raise exception 'That isn''t for sale.' using errcode = '22023';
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
 * Spends one use of an item (a pet treat at the start of a ride, the hype man for one ride), once per tap (`p_key`: the
 * same key again spends nothing more and says it was spent). False when there's none left.
 */
create or replace function public.hogbucks_use(p_item text, p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a use.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  if exists (select 1 from public.hogbucks_use_keys k where k.user_id = me and k.key = p_key) then
    return true;
  end if;
  update public.hogbucks_owned set uses = uses - 1 where user_id = me and item = p_item and uses > 0;
  if not found then
    return false;
  end if;
  insert into public.hogbucks_use_keys (user_id, key, item) values (me, p_key, p_item);
  delete from public.hogbucks_use_keys where user_id = me and at < now() - interval '30 days';
  return true;
end $$;

/** The burn pile: any amount, gone, for nothing, once per tap (`p_key`). Never below zero. */
create or replace function public.hogbucks_burn(p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  bal bigint;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000000 then
    raise exception 'Burn at least 1.' using errcode = '22023';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a burn.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  -- this tap went through already: say what it burned then
  if exists (select 1 from public.hogbucks_ledger where user_id = me and ref = 'burn:' || p_key) then
    return jsonb_build_object('burned', (select -l.amount from public.hogbucks_ledger l where l.user_id = me and l.ref = 'burn:' || p_key),
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  if (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off first.',
      to_char((select w.owed from public.hogbucks_wallets w where w.user_id = me), 'FM999,999,999') using errcode = '22023';
  end if;
  bal := public.hogbucks_balance(me);
  if bal < p_amount then
    raise exception 'You only have % to burn.', to_char(greatest(bal, 0), 'FM999,999,999') using errcode = '22023';
  end if;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'burn', -p_amount, 'burn:' || p_key, jsonb_build_object('amount', p_amount));
  return jsonb_build_object('burned', p_amount, 'balance', bal - p_amount);
end $$;

revoke execute on function public.hogbucks_price_list() from public, anon;
revoke execute on function public.hogbucks_owned_list() from public, anon;
drop function if exists public.hogbucks_buy(text);
drop function if exists public.hogbucks_burn(integer);
revoke execute on function public.hogbucks_buy(text, text) from public, anon;
drop function if exists public.hogbucks_use(text);
revoke execute on function public.hogbucks_use(text, text) from public, anon;
revoke execute on function public.hogbucks_burn(integer, text) from public, anon;
grant execute on function public.hogbucks_price_list() to authenticated;
grant execute on function public.hogbucks_owned_list() to authenticated;
grant execute on function public.hogbucks_buy(text, text) to authenticated;
grant execute on function public.hogbucks_use(text, text) to authenticated;
grant execute on function public.hogbucks_burn(integer, text) to authenticated;
