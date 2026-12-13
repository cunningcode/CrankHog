-- CrankHog Hogbucks (December 2026): boar chases, another kind of dare.
--
-- - A friend watching a ride live (*_watch_along.sql) sends a boar from the tray
--   (core/hogbucks/boars.ts): a piglet (40, 45 s at 75 % of FTP), the wild boar
--   (100, 60 s at 90 %), a razorback (200, 75 s at 105 %) or the Hogfather (500,
--   30 s at 120 % then 60 s at 90 %), a double for twice the stake. It's a dare
--   row like any other (*_hogbucks_dares.sql's hogbucks_dares), so everything the
--   dares hold to holds here, through the dares' own functions, never copies of
--   them: the rider riding with dares open (hogbucks_dare_takes: Off and Pranks
--   and gifts only refuse, After I wave needs their wave, shields up refuse, the
--   chase must be in what the rider's app said fits, nobody in their first 20
--   seconds); a sender with 1,000 trained and a week-old account
--   (hogbucks_dare_sender_ok), and the same of the rider being chased, since
--   anyone who can lose a stake could be someone's sock caught on purpose
--   (hogbucks_dare_rider_ok); two minutes between one sender's dares (chases
--   count with dares), one running and three waiting, the forced effort of
--   chases and dares together inside the rider's budget; even stakes from what
--   each may wager (hogbucks_wagerable, never tips), both held under both
--   riders' locks in a fixed order (hogbucks_lock_all), nothing while either
--   owes or is below zero, and a chase the rider can't cover can't be sent; one
--   per tap key (`boar:<key>` on the sender's stake); winnings `dare_won`,
--   never `earned`, at most 1,500 a day (a transfer guard only, never on riding).
-- - The rider's app runs the chase and says how it went through the dares' own
--   hogbucks_dare_start and hogbucks_dare_result (hogbucks_boar_result calls it
--   and says what was really paid; a stampede's escape or catch it settles
--   itself under the same rules, since the dares' settle calls off a dare with
--   no sender): escaped is a pass, at the end; caught is a fail, any time after
--   it started; called off (distress, a safety line, a pause, a stop, shields
--   that guard the body) gives every stake back, as does no word within two
--   minutes of its end (hogbucks_dares_tidy). Results are `pass`, `fail` or
--   `void`, never a letter anything else counts.
-- - Every boar has a name, picked here as it lands from its size's list (the
--   same lists as boars.ts BOAR_NAMES) and kept on the row (`detail.boar`), for
--   the highlights: escape the same boar three times (since its sibling last
--   came) and the next time it brings its bigger brother or sister instead
--   ("Gary's brother, Gareth": `of` and `rel`), a little faster on the app.
-- - The bacon decoy (the shop's Dares shelf, `counter-decoy`, used up here): the
--   next single boar chases a rasher off the road instead; both stakes back
--   (`blocked`, detail.counter `decoy`), as the umbrella's headwind.
-- - The stampede: watchers chip in (hogbucks_boar_stampede, ledger `pool` rows
--   and the dares' hogbucks_dare_pool); at 300 the rider's even 300 is held, and
--   three or four boars of mixed sizes chase them for a minute at 95 % of FTP
--   (`detail.herd`), payouts split by what each watcher put in (the dares'
--   hogbucks_split, largest remainder), each watcher's winnings within their own
--   day's cap. A pool that never fills goes back. Its row has no sender, so the
--   dares' settle gives the rider's stake back and pays nobody: a trigger on the
--   row's settling (hogbucks_boar_herd_settle) gives every chip-in back and pays
--   the split, whichever way it settled (a result, called off, expired), so the
--   chip-ins can never be stranded. A pool short of the stake (a watcher who
--   deleted their account took their chip-in with them) plays for nothing, as a
--   storm's does: called off, everything back. A row deleted while
--   it's open (the rider's account gone) gives every chip-in back first
--   (hogbucks_boar_herd_gone, which on its first firing takes the locks of
--   everyone else in the rider's open dares at once, least first, so the per-row
--   refunds that follow, its own and the dares', never wait out of order).
-- - Boars escaped and caught are worked out here from settled chases, never from
--   the app's word (hogbucks_boar_counts: escaped counts every boar of a chase
--   ridden out, a stampede's three or four; caught counts the chases a boar
--   caught the rider in), with bolts grounded (as the dares' wire counts them:
--   bolts ridden or sent back by the rod, and a storm's bolts ridden) and those
--   the rod sent back, read by the rider and, through hogbucks_card's own rule
--   (shares rides, shows the card's meter, not held back), by friends; 25 boars
--   escaped earns Boar Whisperer, 10 bolts grounded Lightning Rod: the coach and
--   profile shelves' earned-only titles (*_hogbucks_shop_coach.sql), wired as
--   social's Arsonist is: price rows never for sale (`keep`, not active, no
--   price), owned the moment the counts reach them (a trigger on any dare
--   settling, hogbucks_boar_titles), so hogbucks_owns and hogbucks_wear take
--   them as they take a bought title.
-- - As a ride ends, its chases make a highlight on the rider's crews' wires
--   (hogbucks_boar_wire, kind `boars`: "Jack escaped Gary the razorback."),
--   counted from the rows themselves, once a ride, and only for a rider who
--   shares their rides and isn't held back (crew-mates who aren't friends read
--   the wire), as the dares' highlight does (which leaves chases to this one).
-- Run once over the schema; it can run again safely.

-- the dares define the dare table, its settling and its rules: fail loudly without them
do $$ begin
  perform 'public.hogbucks_dare_settle(uuid, text, text)'::regprocedure;
  perform 'public.hogbucks_dare_take(uuid)'::regprocedure;
  perform 'public.hogbucks_dare_row(uuid, text, integer, text, jsonb, boolean)'::regprocedure;
  perform 'public.hogbucks_dare_result(uuid, text)'::regprocedure;
  perform 'public.hogbucks_dare_takes(uuid, uuid, text, text)'::regprocedure;
  perform 'public.hogbucks_wagerable(uuid)'::regprocedure;
end $$;

-- Kinds: every kind another migration added stays, whatever order they ran in -------------------------------------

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
    union select unnest(array['boar', 'herd'])
  ) x;
  alter table public.hogbucks_prices drop constraint if exists hogbucks_prices_kind_check;
  execute format('alter table public.hogbucks_prices add constraint hogbucks_prices_kind_check check (kind in (%s))', kinds);

  select string_agg(quote_literal(k), ', ' order by k) into kinds from (
    select m[1] as k
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_-]+)''', 'g') m
      where c.conrelid = 'public.crew_posts'::regclass and c.conname = 'crew_posts_kind_check'
    union select p.kind from public.crew_posts p
    union select unnest(array['boars'])
  ) x;
  alter table public.crew_posts drop constraint if exists crew_posts_kind_check;
  execute format('alter table public.crew_posts add constraint crew_posts_kind_check check (kind in (%s))', kinds);
end $$;

-- The list ----------------------------------------------------------------------------------------------------------

-- `active`: on the tray (drawn and working, core/hogbucks/boars.ts `ready`; a test keeps them the same). The bacon decoy
-- is a shop item, in *_hogbucks_shop.sql's seed.
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('boar-piglet', 40, 'boar', null, true, false),
  ('boar-wild', 100, 'boar', null, true, false),
  ('boar-razor', 200, 'boar', null, true, false),
  ('boar-father', 500, 'boar', null, true, false),
  ('boar-stampede', 300, 'herd', null, true, false)
on conflict (item) do nothing;

-- the earned-only titles (core/hogbucks/flair.ts EARNED_TITLES), as social's Arsonist: kept for good once owned, never
-- for sale (not active, no price), only ever owned by earning them (hogbucks_boar_titles)
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('title-whisperer', null, 'keep', null, false, false),
  ('title-lightning', null, 'keep', null, false, false)
on conflict (item) do update set price = excluded.price, kind = excluded.kind, active = excluded.active, secret = excluded.secret;

-- a rider's chases, for the names' memory and the trophy counts
create index if not exists hogbucks_dares_boars on public.hogbucks_dares (rider, status) where item like 'boar-%';

-- Internals ---------------------------------------------------------------------------------------------------------

/**
 * The boar a chase of `p_size` brings for `p_rider`: one of its size's names, picked by `p_seed` (the dare's id), or,
 * once the rider has escaped that boar three times since its sibling last came, its bigger brother or sister. The same
 * lists as core/hogbucks/boars.ts BOAR_NAMES (a test keeps them the same). { size, name[, of, rel] }.
 */
create or replace function public.hogbucks_boar_pick(p_rider uuid, p_size text, p_seed text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  roster jsonb := case p_size
    when 'piglet' then '[["Kevin","Keith","brother"],["Pippa","Penelope","sister"],["Wiggles","Waggles","brother"],["Tiny Tim","Big Tim","brother"]]'
    when 'wild' then '[["Gary","Gareth","brother"],["Linda","Belinda","sister"],["Doug","Douglas","brother"],["Brenda","Glenda","sister"]]'
    when 'razorback' then '[["Big Tusk Tony","Bigger Tusk Terry","brother"],["Spike","Butch","brother"],["Scarface Steve","Scarface Stella","sister"],["Mad Margaret","Madder Maud","sister"]]'
    else '[["Sir Oinksalot","Lord Oinksalot","brother"],["Don Snortleone","Donna Snortleone","sister"],["Big Daddy Tusk","Grandpa Tusk","brother"]]'
  end::jsonb;
  n integer;
  pick jsonb;
  since timestamptz;
  escapes integer;
begin
  n := jsonb_array_length(roster);
  pick := roster -> (((hashtext(coalesce(p_seed, ''))::bigint % n) + n) % n)::integer;
  -- when its sibling last came (and was ridden either way): the count starts again from there
  select max(x.sent_at) into since from public.hogbucks_dares x
    where x.rider = p_rider and x.item like 'boar-%' and x.status in ('passed', 'failed')
      and x.detail -> 'boar' ->> 'size' = p_size and x.detail -> 'boar' ->> 'of' = pick ->> 0;
  select count(*) into escapes from public.hogbucks_dares x
    where x.rider = p_rider and x.item like 'boar-%' and x.status = 'passed'
      and x.detail -> 'boar' ->> 'size' = p_size and x.detail -> 'boar' ->> 'name' = pick ->> 0
      and x.detail -> 'boar' ->> 'of' is null
      and x.sent_at > coalesce(since, '-infinity'::timestamptz);
  if escapes >= 3 then
    return jsonb_build_object('size', p_size, 'name', pick ->> 1, 'of', pick ->> 0, 'rel', pick ->> 2);
  end if;
  return jsonb_build_object('size', p_size, 'name', pick ->> 0);
end $$;

/** A stampede's boars, picked by `p_seed`: three or four of mixed sizes, the lead (a wild boar) first, every name different. */
create or replace function public.hogbucks_boar_herd(p_seed text) returns jsonb
language plpgsql immutable security definer set search_path = '' as $$
declare
  h bigint := hashtext(coalesce(p_seed, ''))::bigint;
  sizes text[];
  out jsonb := '[]'::jsonb;
  i integer;
  pick jsonb;
  roster jsonb;
begin
  sizes := case when ((h % 2) + 2) % 2 = 0 then array['wild', 'razorback', 'piglet'] else array['wild', 'razorback', 'piglet', 'piglet'] end;
  for i in 1..array_length(sizes, 1) loop
    roster := case sizes[i]
      when 'piglet' then '["Kevin","Pippa","Wiggles","Tiny Tim"]'
      when 'wild' then '["Gary","Linda","Doug","Brenda"]'
      else '["Big Tusk Tony","Spike","Scarface Steve","Mad Margaret"]'
    end::jsonb;
    -- two piglets take neighbouring names, so never the same one
    pick := roster -> ((((h + i) % 4) + 4) % 4)::integer;
    out := out || jsonb_build_array(jsonb_build_object('size', sizes[i], 'name', pick #>> '{}'));
  end loop;
  return out;
end $$;

/**
 * A stampede settling (its row going from pool, held or running to anything else, however it got there: the rider's
 * result through the dares' settle, called off, expired by the dares' tidy): every watcher's chip-in back, then, ridden,
 * the split. Escaped: the rider wins the stake from the watchers, as far as their day's cap goes, taken from each by
 * what they put in. Caught: each watcher wins their share of the rider's stake, as far as their own cap goes. The rider's
 * own stake came back in the dares' settle. Its callers hold every party's lock (the dares' result and tidy take the
 * pool's). What was paid goes on the row's detail ({ won, capped }, `herd_paid`).
 */
create or replace function public.hogbucks_boar_herd_settle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  ids uuid[];
  amts integer[];
  rider_won integer := 0;
  crowd_won integer := 0;
  w integer;
  capped boolean := false;
  pooled integer := 0;
  stake integer := 0;
begin
  if coalesce((new.detail ->> 'herd_paid')::boolean, false) then
    return null;
  end if;
  for c in select p.user_id, p.amount from public.hogbucks_dare_pool p where p.dare = new.id loop
    perform public.hogbucks_dare_row(c.user_id, 'stake_back', c.amount, 'back:' || new.id || ':' || c.user_id, jsonb_build_object('dare', new.id, 'item', new.item), false);
  end loop;
  if old.status = 'running' and new.status in ('passed', 'failed') then
    select array_agg(p.user_id order by p.at, p.user_id), array_agg(p.amount order by p.at, p.user_id), coalesce(sum(p.amount), 0) into ids, amts, pooled
      from public.hogbucks_dare_pool p where p.dare = new.id;
    -- a pool short of the stake (a watcher's account deleted took their chip-in) pays nothing: hogbucks_boar_result calls
    -- it off first, so this never pays one whatever settled it
    stake := case when pooled = new.stake then new.stake else 0 end;
    if new.status = 'passed' then
      rider_won := least(stake, greatest(0, 1500 - public.hogbucks_dare_won_today(new.rider)))::integer;
      capped := rider_won < stake;
      if rider_won > 0 then
        perform public.hogbucks_dare_row(new.rider, 'dare_won', rider_won, 'won:' || new.id || ':' || new.rider, jsonb_build_object('dare', new.id, 'item', new.item), false);
        for c in select s.id, s.part from public.hogbucks_split(rider_won, ids, amts) s where s.part > 0 loop
          perform public.hogbucks_dare_row(c.id, 'dare_lost', -c.part, 'lost:' || new.id || ':' || c.id, jsonb_build_object('dare', new.id, 'item', new.item, 'to', new.rider), false);
        end loop;
      end if;
    else
      for c in select s.id, s.part from public.hogbucks_split(stake, ids, amts) s where s.part > 0 loop
        w := least(c.part, greatest(0, 1500 - public.hogbucks_dare_won_today(c.id)))::integer;
        if w < c.part then capped := true; end if;
        if w > 0 then
          perform public.hogbucks_dare_row(c.id, 'dare_won', w, 'won:' || new.id || ':' || c.id, jsonb_build_object('dare', new.id, 'item', new.item), false);
          crowd_won := crowd_won + w;
        end if;
      end loop;
      if crowd_won > 0 then
        perform public.hogbucks_dare_row(new.rider, 'dare_lost', -crowd_won, 'lost:' || new.id || ':' || new.rider, jsonb_build_object('dare', new.id, 'item', new.item), false);
      end if;
    end if;
  end if;
  -- what each party has coming back, net of what they lost, pays off what they owe first, as the dares' settle does (a
  -- loser's returning stake is theirs to lose first, so no balance goes below zero; the same ref as the dares' settle, so
  -- the rider's net is never paid off twice)
  for c in
    select l.user_id, sum(l.amount)::integer as net from public.hogbucks_ledger l
      where l.user_id in (select p.user_id from public.hogbucks_dare_pool p where p.dare = new.id union select new.rider)
        and (l.ref like 'back:' || new.id || ':%' or l.ref like 'won:' || new.id || ':%' or l.ref like 'lost:' || new.id || ':%')
      group by l.user_id
  loop
    if c.net > 0 then
      perform public.hogbucks_pay_owed(c.user_id, c.net, now(), 'settle:' || new.id || ':' || c.user_id);
    end if;
  end loop;
  -- (an update of the detail alone: the trigger only wakes for one that sets the status)
  update public.hogbucks_dares set detail = coalesce(public.hogbucks_dares.detail, '{}'::jsonb)
      || jsonb_build_object('won', case when new.status = 'passed' then rider_won when new.status = 'failed' then -crowd_won else 0 end, 'capped', capped, 'herd_paid', true)
    where id = new.id;
  return null;
end $$;

drop trigger if exists hogbucks_boar_herd_settled on public.hogbucks_dares;
create trigger hogbucks_boar_herd_settled
  after update of status on public.hogbucks_dares
  for each row
  when (new.item = 'boar-stampede' and old.status in ('pool', 'held', 'running') and new.status not in ('pool', 'held', 'running'))
  execute function public.hogbucks_boar_herd_settle();

/**
 * A dare row deleted while it's still open (only ever with its rider's account, which takes their rows with it). On its
 * first firing in the transaction, the locks of everyone else in that rider's open dares and chases (senders, storm and
 * stampede watchers; never the rider, whose account is going and who is paid nothing back) are taken at once, least
 * first (hogbucks_lock_all), so the refunds row by row after it
 * (a stampede's here, the rest in the dares' own hogbucks_dares_before_delete, which fires after this one) never take
 * a lock out of order. Then a stampede gives every watcher's chip-in back, before the pool's rows go with it. Errors
 * are never swallowed: a refund that fails stops the delete.
 */
create or replace function public.hogbucks_boar_herd_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  if current_setting('crankhog.boars_gone', true) is distinct from old.rider::text then
    perform public.hogbucks_lock_all((
      select array_agg(u) from (
        select x.sender as u from public.hogbucks_dares x where x.rider = old.rider and x.status in ('pool', 'held', 'running') and x.sender is not null
        union select p.user_id from public.hogbucks_dare_pool p join public.hogbucks_dares x on x.id = p.dare
          where x.rider = old.rider and x.status in ('pool', 'held', 'running')
      ) parties where u <> old.rider));
    perform set_config('crankhog.boars_gone', old.rider::text, true);
  end if;
  if old.item = 'boar-stampede' then
    for c in select p.user_id, p.amount from public.hogbucks_dare_pool p where p.dare = old.id and p.user_id <> old.rider loop
      perform public.hogbucks_dare_row(c.user_id, 'stake_back', c.amount, 'back:' || old.id || ':' || c.user_id, jsonb_build_object('dare', old.id, 'item', old.item));
    end loop;
  end if;
  return old;
end $$;

-- named to fire before the dares' own (triggers of a kind fire in name order)
drop trigger if exists hogbucks_boar_herd_gone on public.hogbucks_dares;
create trigger hogbucks_boar_herd_gone
  before delete on public.hogbucks_dares
  for each row
  when (old.status in ('pool', 'held', 'running'))
  execute function public.hogbucks_boar_herd_gone();

/**
 * A rider's boars and bolts from settled dares only: boars escaped (every boar of a chase ridden out, a stampede's whole
 * herd), chases a boar caught them in, bolts grounded (ridden or sent back by the rod, and a storm's ridden bolts, as
 * the dares' crew wire counts them) and those the rod sent back.
 */
create or replace function public.hogbucks_boar_tally(p_user uuid, out escaped integer, out caught integer, out grounded integer, out rodded integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  select
    coalesce(sum(case when x.item = 'boar-stampede' then greatest(1, coalesce(jsonb_array_length(x.detail -> 'herd'), 1)) else 1 end) filter (where x.status = 'passed'), 0),
    count(*) filter (where x.status = 'failed')
    into escaped, caught
    from public.hogbucks_dares x where x.rider = p_user and x.item like 'boar-%' and x.status in ('passed', 'failed');
  select
    count(*) filter (where x.item = 'dare-bolt' and x.status in ('passed', 'reflected'))
      + coalesce(sum(length(regexp_replace(coalesce(x.result, ''), '[^p]', '', 'g'))) filter (where x.item = 'counter-storm' and x.result ~ '^[pf]{3}$'), 0),
    count(*) filter (where x.item = 'dare-bolt' and x.status = 'reflected')
    into grounded, rodded
    from public.hogbucks_dares x where x.rider = p_user and x.item in ('dare-bolt', 'counter-storm') and x.status in ('passed', 'failed', 'reflected');
end $$;

/** The earned titles a rider's counts give them, theirs for good once earned: 25 boars escaped, 10 bolts grounded. */
create or replace function public.hogbucks_boar_titles(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t record;
begin
  if p_user is null then
    return;
  end if;
  select * into t from public.hogbucks_boar_tally(p_user);
  if t.escaped >= 25 then
    insert into public.hogbucks_owned (user_id, item) values (p_user, 'title-whisperer') on conflict (user_id, item) do nothing;
  end if;
  if t.grounded >= 10 then
    insert into public.hogbucks_owned (user_id, item) values (p_user, 'title-lightning') on conflict (user_id, item) do nothing;
  end if;
end $$;

/** A chase, a bolt or a storm settling: the rider may have earned a title. It never fails the settle (as the Arsonist's). */
create or replace function public.hogbucks_boar_titles_settled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.hogbucks_boar_titles(new.rider);
  exception when others then
    raise warning 'hogbucks boar titles for % failed: %', new.rider, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists hogbucks_boar_titles_settled on public.hogbucks_dares;
create trigger hogbucks_boar_titles_settled
  after update of status on public.hogbucks_dares
  for each row
  when ((new.item like 'boar-%' or new.item in ('dare-bolt', 'counter-storm')) and new.status in ('passed', 'failed', 'reflected')
    and old.status in ('pool', 'held', 'running'))
  execute function public.hogbucks_boar_titles_settled();

-- anyone already past a title as this runs (bolts settled before it) has it now
do $$
declare
  r uuid;
begin
  for r in select distinct x.rider from public.hogbucks_dares x where x.status in ('passed', 'failed', 'reflected') loop
    perform public.hogbucks_boar_titles(r);
  end loop;
end $$;

-- The watcher's side --------------------------------------------------------------------------------------------------

/**
 * Sends the rider `p_rider` a boar (`p_item`), once per tap (`p_key`): `p_stake` the stake the sender saw (the price,
 * twice it for a double). Refused, in words, unless every rule in the header holds. Says what it sent and what's left:
 * { id, item, stake, double, boar, counter, capped, balance }.
 */
create or replace function public.hogbucks_boar(p_rider uuid, p_item text, p_double boolean, p_stake integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.hogbucks_prices;
  done public.hogbucks_ledger;
  taken record;
  stake integer;
  dbl boolean := coalesce(p_double, false);
  did uuid := gen_random_uuid();
  effort integer;
  sz text;
  tag jsonb;
  counter text;
  capped boolean;
  used integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a chase.' using errcode = '22023';
  end if;
  -- this tap went through already: say what it sent, and send nothing more
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'boar:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'item', done.detail ->> 'item', 'stake', -done.amount,
      'boar', (select x.detail -> 'boar' from public.hogbucks_dares x where x.id::text = done.detail ->> 'dare'),
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  if p_rider is null or p_rider = me or not public.watch_guest(p_rider) then
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  select * into p from public.hogbucks_prices where item = p_item and active and kind = 'boar';
  if not found or p.price is null then
    raise exception 'That isn''t on the tray.' using errcode = '22023';
  end if;
  stake := p.price * case when dbl then 2 else 1 end;
  if p_stake is not null and p_stake <> stake then
    raise exception 'That costs % now.', to_char(stake, 'FM999,999,999') using errcode = '22023';
  end if;
  effort := case p_item when 'boar-piglet' then 45 when 'boar-wild' then 60 when 'boar-razor' then 75 else 90 end;
  sz := case p_item when 'boar-piglet' then 'piglet' when 'boar-wild' then 'wild' when 'boar-razor' then 'razorback' else 'hogfather' end;
  perform public.hogbucks_dare_sender_ok(me);

  perform public.hogbucks_lock_all(array[me, p_rider]);
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'boar:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'item', done.detail ->> 'item', 'stake', -done.amount,
      'boar', (select x.detail -> 'boar' from public.hogbucks_dares x where x.id::text = done.detail ->> 'dare'),
      'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  perform public.hogbucks_dares_tidy(p_rider);
  perform public.hogbucks_dares_tidy(me);

  select * into taken from public.hogbucks_dare_takes(p_rider, me, p_item, 'boar');
  perform public.hogbucks_dare_rider_ok(p_rider, taken.rider_name);
  -- two minutes between one sender's dares to one rider, chases and dares together
  if exists (select 1 from public.hogbucks_dares x where x.sender = me and x.rider = p_rider and x.item <> 'gift-tailwind'
      and x.sent_at > now() - interval '2 minutes' and x.status not in ('void', 'declined', 'expired')) then
    raise exception 'One every two minutes from each of you.' using errcode = '54000';
  end if;
  -- one running and three waiting at most
  if (select count(*) from public.hogbucks_dares x where x.rider = p_rider and x.status = 'held') >= 3 then
    raise exception '%''s queue is full.', taken.rider_name using errcode = 'P0001';
  end if;
  -- the forced effort of their dares and chases in any ten minutes, inside their budget
  select coalesce(sum(x.effort_s), 0) into used from public.hogbucks_dares x
    where x.rider = p_rider and coalesce(x.started_at, x.sent_at) > now() - interval '10 minutes'
      and x.status in ('held', 'running', 'passed', 'failed');
  if used + effort > (select pr.watch_dare_budget from public.profiles pr where pr.user_id = p_rider) then
    raise exception '%''s dare budget is used up for now.', taken.rider_name using errcode = 'P0001';
  end if;

  perform public.hogbucks_wallet(me);
  perform public.hogbucks_feed_hog(me);
  if public.hogbucks_balance(me) < 0 then
    raise exception 'You lost a dare. Earn it back before you send anything.' using errcode = '22023';
  end if;
  if (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off first.',
      to_char((select w.owed from public.hogbucks_wallets w where w.user_id = me), 'FM999,999,999') using errcode = '22023';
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

  tag := public.hogbucks_boar_pick(p_rider, sz, did::text);
  insert into public.hogbucks_dares (id, rider, sender, item, stake, double, effort_s, play_s, room, detail)
    values (did, p_rider, me, p_item, stake, dbl, effort, 3 + effort, taken.room, jsonb_build_object('boar', tag));
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'stake', -stake, 'boar:' || p_key, jsonb_build_object('dare', did, 'item', p_item, 'rider', p_rider, 'double', dbl));
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (p_rider, 'stake', -stake, 'stake:' || did, jsonb_build_object('dare', did, 'item', p_item, 'from', me, 'double', dbl));

  -- the rider's bacon decoy, used up here: the boar chases a rasher off the road, both stakes back
  if exists (select 1 from public.hogbucks_owned o where o.user_id = p_rider and o.item = 'counter-decoy' and o.uses > 0) then
    update public.hogbucks_owned set uses = uses - 1 where user_id = p_rider and item = 'counter-decoy';
    counter := 'decoy';
    update public.hogbucks_dares set detail = detail || jsonb_build_object('counter', counter) where id = did;
    perform public.hogbucks_dare_settle(did, 'blocked');
  end if;

  perform realtime.send(jsonb_build_object('id', did, 'from', me, 'item', p_item, 'stake', stake, 'double', dbl, 'counter', counter, 'capped', capped, 'boar', tag),
    'dare', public.watch_topic(p_rider) || ':stands', true);
  return jsonb_build_object('id', did, 'item', p_item, 'stake', stake, 'double', dbl, 'boar', tag, 'counter', counter, 'capped', capped,
    'balance', public.hogbucks_balance(me));
end $$;

/**
 * Chips `p_amount` into the rider's stampede, once per tap (`p_key`): 10 at least, and no more than the pool still
 * needs. At 300 the rider's even 300 is held (they must cover it) and it joins the line with its three or four boars.
 * Says { id, amount, pooled, full }.
 */
create or replace function public.hogbucks_boar_stampede(p_rider uuid, p_amount integer, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  done public.hogbucks_ledger;
  taken record;
  s public.hogbucks_dares;
  pooled integer;
  crowd uuid[];
  herd jsonb;
  used integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a chip-in.' using errcode = '22023';
  end if;
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'herd:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'amount', -done.amount, 'again', true);
  end if;
  if p_rider is null or p_rider = me or not public.watch_guest(p_rider) then
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.hogbucks_prices where item = 'boar-stampede' and active) then
    raise exception 'That isn''t on the tray.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 10 or p_amount > 300 then
    raise exception 'Chip in 10 to 300.' using errcode = '22023';
  end if;
  perform public.hogbucks_dare_sender_ok(me);

  -- a chip-in that fills the pool settles none of the others' Hogbucks, only holds the rider's stake
  perform public.hogbucks_lock_all(array[me, p_rider]);
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'herd:' || p_key;
  if found then
    return jsonb_build_object('id', done.detail ->> 'dare', 'amount', -done.amount, 'again', true);
  end if;
  perform public.hogbucks_dares_tidy(p_rider);
  select * into taken from public.hogbucks_dare_takes(p_rider, me, 'boar-stampede', 'herd');
  perform public.hogbucks_dare_rider_ok(p_rider, taken.rider_name);
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'pool' and l.at > now() - interval '2 seconds') then
    raise exception 'Slow down a little.' using errcode = '54000';
  end if;

  -- the pool's row only if no other call holds it (the dares' hogbucks_dare_take): refused in words, nothing taken
  select * into s from public.hogbucks_dares where rider = p_rider and item = 'boar-stampede' and status = 'pool' order by sent_at limit 1;
  if found and not public.hogbucks_dare_take(s.id) then
    raise exception 'The stampede''s busy. Try again in a moment.' using errcode = 'P0001';
  end if;
  if not found then
    insert into public.hogbucks_dares (rider, sender, item, stake, status, effort_s, play_s, room)
      values (p_rider, null, 'boar-stampede', 300, 'pool', 60, 63, taken.room) returning * into s;
  end if;
  pooled := coalesce((select sum(p.amount) from public.hogbucks_dare_pool p where p.dare = s.id), 0);
  if p_amount > 300 - pooled then
    raise exception 'The stampede needs only % more.', 300 - pooled using errcode = '22023';
  end if;

  perform public.hogbucks_wallet(me);
  perform public.hogbucks_feed_hog(me);
  if public.hogbucks_balance(me) < 0 or (select w.owed from public.hogbucks_wallets w where w.user_id = me) > 0 then
    raise exception 'Earn it back before you chip in.' using errcode = '22023';
  end if;
  if public.hogbucks_wagerable(me) < p_amount then
    raise exception '% to go (tips can''t be staked).', to_char(p_amount - public.hogbucks_wagerable(me), 'FM999,999,999') using errcode = '22023';
  end if;

  -- the chip-in that fills it: the rider must cover the stampede's 300, and it must fit the queue and the budget
  if pooled + p_amount = 300 then
    perform public.hogbucks_wallet(p_rider);
    perform public.hogbucks_feed_hog(p_rider);
    if public.hogbucks_balance(p_rider) < 0 or (select w.owed from public.hogbucks_wallets w where w.user_id = p_rider) > 0
       or public.hogbucks_wagerable(p_rider) < 300 then
      raise exception '% can''t cover this one.', taken.rider_name using errcode = 'P0001';
    end if;
    if (select count(*) from public.hogbucks_dares x where x.rider = p_rider and x.status = 'held') >= 3 then
      raise exception '%''s queue is full.', taken.rider_name using errcode = 'P0001';
    end if;
    select coalesce(sum(x.effort_s), 0) into used from public.hogbucks_dares x
      where x.rider = p_rider and coalesce(x.started_at, x.sent_at) > now() - interval '10 minutes' and x.status in ('held', 'running', 'passed', 'failed');
    if used + 60 > (select pr.watch_dare_budget from public.profiles pr where pr.user_id = p_rider) then
      raise exception '%''s dare budget is used up for now.', taken.rider_name using errcode = 'P0001';
    end if;
  end if;

  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'pool', -p_amount, 'herd:' || p_key, jsonb_build_object('dare', s.id, 'item', 'boar-stampede', 'rider', p_rider));
  insert into public.hogbucks_dare_pool (dare, user_id, amount) values (s.id, me, p_amount)
    on conflict (dare, user_id) do update set amount = public.hogbucks_dare_pool.amount + excluded.amount;
  pooled := pooled + p_amount;

  if pooled = 300 then
    herd := public.hogbucks_boar_herd(s.id::text);
    insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
      values (p_rider, 'stake', -300, 'stake:' || s.id, jsonb_build_object('dare', s.id, 'item', 'boar-stampede'));
    update public.hogbucks_dares set status = 'held', sent_at = now(), detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object('herd', herd) where id = s.id;
    select array_agg(p.user_id order by p.at, p.user_id) into crowd from public.hogbucks_dare_pool p where p.dare = s.id;
    perform realtime.send(jsonb_build_object('id', s.id, 'from', null, 'item', 'boar-stampede', 'stake', 300, 'double', false, 'crowd', to_jsonb(crowd), 'herd', herd),
      'dare', public.watch_topic(p_rider) || ':stands', true);
  else
    perform realtime.send(jsonb_build_object('id', s.id, 'from', me, 'amount', p_amount, 'pooled', pooled),
      'stampede', public.watch_topic(p_rider) || ':stands', true);
  end if;
  return jsonb_build_object('id', s.id, 'amount', p_amount, 'pooled', pooled, 'full', pooled = 300);
end $$;

-- The rider's side ----------------------------------------------------------------------------------------------------

/**
 * How a chase went, from the rider's app ('pass' escaped, 'fail' caught, 'void' called off, 'declined' a double nobody
 * took), then what was really paid the rider on it, from the ledger: { status, won, capped, boar, herd }. A boar's goes
 * through the dares' own hogbucks_dare_result. A stampede's escape or catch is settled here instead, under the same
 * rules (only the rider, only once it started, an escape no earlier than its end with a second's give, nothing two
 * minutes past it, which is expired): the dares' settle calls off any dare with no sender (a sender's account gone),
 * and a stampede has none by design. Here the rider's own stake comes back and the row is marked, and the trigger
 * (hogbucks_boar_herd_settle) gives the chip-ins back and pays the split. Called off or left too long, a stampede goes
 * through the dares' functions like any dare.
 */
create or replace function public.hogbucks_boar_result(p_id uuid, p_result text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.hogbucks_dares;
  parties uuid[];
  st text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_result is null or p_result not in ('pass', 'fail', 'void', 'declined') then
    raise exception 'Not a result.' using errcode = '22023';
  end if;
  select * into d from public.hogbucks_dares x where x.id = p_id and x.rider = me and x.item like 'boar-%';
  if not found then
    raise exception 'That isn''t one of your chases.' using errcode = '22023';
  end if;
  if d.item = 'boar-stampede' and p_result in ('pass', 'fail') then
    -- every lock it waits on first (each party's, least first), then the row only if no other call holds it (the dares'
    -- hogbucks_dare_take: busy, never waited on, and the app asks again), then the tidy, which never waits
    select array_agg(p.user_id) into parties from public.hogbucks_dare_pool p where p.dare = d.id;
    perform public.hogbucks_lock_all(array_append(coalesce(parties, '{}'), d.rider));
    if not public.hogbucks_dare_take(p_id) then
      return jsonb_build_object('id', p_id, 'status', 'busy');
    end if;
    perform public.hogbucks_dares_tidy(me);
    select * into d from public.hogbucks_dares where id = p_id;
    if d.status not in ('held', 'running') then
      return coalesce(d.detail, '{}'::jsonb) || jsonb_build_object('status', d.status, 'again', true, 'won',
        coalesce((select sum(l.amount)::integer from public.hogbucks_ledger l where l.user_id = me and l.kind in ('dare_won', 'dare_lost') and l.detail ->> 'dare' = p_id::text), 0));
    end if;
    if d.status <> 'running' then
      raise exception 'That dare hasn''t started.' using errcode = 'P0001';
    end if;
    if now() > d.ends_at + interval '2 minutes' then
      -- too late: as if no word came
      perform public.hogbucks_dare_settle(d.id, 'expired');
      st := 'expired';
    elsif p_result = 'pass' and now() < d.ends_at - interval '1 second' then
      raise exception 'Too soon.' using errcode = 'P0001';
    elsif coalesce((select sum(p.amount) from public.hogbucks_dare_pool p where p.dare = d.id), 0) <> d.stake then
      -- a pool short of the stake (a watcher's account gone with their chip-in) plays for nothing, as a storm's: everything
      -- back through the dares' settle, `void`
      perform public.hogbucks_dare_settle(d.id, 'void', 'void');
      st := 'void';
    else
      -- (what they owe is paid from their net once every row is in, in the trigger)
      perform public.hogbucks_dare_row(d.rider, 'stake_back', d.stake, 'back:' || d.id || ':' || d.rider, jsonb_build_object('dare', d.id, 'item', d.item), false);
      st := case when p_result = 'pass' then 'passed' else 'failed' end;
      update public.hogbucks_dares set status = st, settled_at = now(), result = p_result where id = d.id;
    end if;
  else
    st := public.hogbucks_dare_result(p_id, p_result) ->> 'status';
  end if;
  select * into d from public.hogbucks_dares where id = p_id;
  return jsonb_build_object(
    'status', st,
    'won', coalesce((select sum(l.amount)::integer from public.hogbucks_ledger l
      where l.user_id = me and l.kind in ('dare_won', 'dare_lost') and l.detail ->> 'dare' = p_id::text), 0),
    'capped', coalesce((d.detail ->> 'capped')::boolean, false),
    'boar', d.detail -> 'boar',
    'herd', d.detail -> 'herd');
end $$;

/**
 * As a ride ends: a highlight of the ride's chases on each of the rider's crews' wires (crew_line, kind `boars`:
 * "Jack escaped Gary the razorback."), counted here from the chases themselves, never from what the app says: the boars
 * escaped (a stampede's every boar) and the chases caught in, in the ride's room; once a ride.
 */
create or replace function public.hogbucks_boar_wire() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r text;
  escaped jsonb;
  caught jsonb;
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
  select x.room into r from public.hogbucks_dares x
    where x.rider = me and x.item like 'boar-%' and x.settled_at > now() - interval '12 hours' and x.room is not null
    order by x.sent_at desc limit 1;
  -- once a ride (its room): never again as more chases settle
  if r is null or exists (select 1 from public.crew_posts cp where cp.author = me and cp.kind = 'boars' and cp.data ->> 'room' = r) then
    return jsonb_build_object('told', false);
  end if;
  select coalesce(jsonb_agg(b order by x.sent_at), '[]'::jsonb) into escaped
    from public.hogbucks_dares x,
      lateral jsonb_array_elements(case when x.item = 'boar-stampede' then coalesce(x.detail -> 'herd', '[]'::jsonb) else jsonb_build_array(x.detail -> 'boar') end) b
    where x.rider = me and x.room = r and x.item like 'boar-%' and x.status = 'passed' and jsonb_typeof(b) = 'object';
  select coalesce(jsonb_agg(coalesce(case when x.item = 'boar-stampede' then x.detail -> 'herd' -> 0 else x.detail -> 'boar' end, 'null'::jsonb) order by x.sent_at), '[]'::jsonb) into caught
    from public.hogbucks_dares x
    where x.rider = me and x.room = r and x.item like 'boar-%' and x.status = 'failed';
  if jsonb_array_length(escaped) + jsonb_array_length(caught) = 0 then
    return jsonb_build_object('told', false);
  end if;
  for c in select m.crew_id from public.crew_members m where m.user_id = me and m.status = 'member' loop
    perform public.crew_line(c.crew_id, me, 'boars', jsonb_build_object('room', r, 'escaped', escaped, 'caught', caught));
    told := true;
  end loop;
  return jsonb_build_object('told', told, 'escaped', jsonb_array_length(escaped), 'caught', jsonb_array_length(caught));
end $$;

-- Reading ---------------------------------------------------------------------------------------------------------

/**
 * A rider's boar trophies and bolt counts, from settled dares only: boars escaped (every boar of a chase ridden out),
 * chases caught in, bolts grounded (ridden or sent back by the rod, and a storm's ridden bolts, as the dares' wire counts
 * them) and those the rod sent back, with the titles they earn. The rider's own, or a friend's only where hogbucks_card
 * would show their meter (null otherwise).
 */
create or replace function public.hogbucks_boar_counts(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t record;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_user is null or (p_user <> me and public.hogbucks_card(p_user) is null) then
    return null;
  end if;
  select * into t from public.hogbucks_boar_tally(p_user);
  return jsonb_build_object('escaped', t.escaped, 'caught', t.caught, 'grounded', t.grounded, 'rodded', t.rodded,
    'whisperer', t.escaped >= 25, 'lightning', t.grounded >= 10);
end $$;

/** The rider's own chases since `p_since` (as the rider, the sender, or a stampede's watcher), with each boar: for the coach and the recap. */
create or replace function public.hogbucks_boars_mine(p_since timestamptz)
returns table (id uuid, at timestamptz, role text, other uuid, item text, status text, won integer, boar jsonb, herd jsonb)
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
      case when x.rider = me then x.sender else x.rider end, x.item, x.status,
      coalesce((select sum(l.amount)::integer from public.hogbucks_ledger l where l.user_id = me and l.kind in ('dare_won', 'dare_lost')
        and l.detail ->> 'dare' = x.id::text), 0),
      x.detail -> 'boar', x.detail -> 'herd'
    from public.hogbucks_dares x
    where x.item like 'boar-%'
      and (x.rider = me or x.sender = me or exists (select 1 from public.hogbucks_dare_pool p where p.dare = x.id and p.user_id = me))
      and x.sent_at >= coalesce(p_since, now() - interval '1 day')
    order by x.sent_at desc
    limit 100;
end $$;

-- Who may call what ---------------------------------------------------------------------------------------------------

revoke execute on function public.hogbucks_boar_pick(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_herd(text) from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_herd_settle() from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_herd_gone() from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_tally(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_titles(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_boar_titles_settled() from public, anon, authenticated;
revoke execute on function public.hogbucks_boar(uuid, text, boolean, integer, text) from public, anon;
revoke execute on function public.hogbucks_boar_stampede(uuid, integer, text) from public, anon;
revoke execute on function public.hogbucks_boar_result(uuid, text) from public, anon;
revoke execute on function public.hogbucks_boar_wire() from public, anon;
revoke execute on function public.hogbucks_boar_counts(uuid) from public, anon;
revoke execute on function public.hogbucks_boars_mine(timestamptz) from public, anon;
grant execute on function public.hogbucks_boar(uuid, text, boolean, integer, text) to authenticated;
grant execute on function public.hogbucks_boar_stampede(uuid, integer, text) to authenticated;
grant execute on function public.hogbucks_boar_result(uuid, text) to authenticated;
grant execute on function public.hogbucks_boar_wire() to authenticated;
grant execute on function public.hogbucks_boar_counts(uuid) to authenticated;
grant execute on function public.hogbucks_boars_mine(timestamptz) to authenticated;
