-- CrankHog Hogbucks (December 2026): the shop's pets and silly shelves, the
-- parts friends see.
--
-- - The items themselves are in the shop's price list (*_hogbucks_shop.sql) and
--   are bought through hogbucks_buy and spent through hogbucks_use like any
--   other: pet treats and the wishing well are used up one at a time, pet
--   tricks, pet hats, a named star, a statue, a named hill and the golden
--   toilet are kept. What's here is what they put where friends can see it.
-- - A named star (in the Pixel Road's night sky) and a named hill (one of a
--   journey's climbs, core/journeys/climbs.ts) are a name the rider writes:
--   hogbucks_names, one of each a rider, set with hogbucks_name_set only while
--   they own the item. The app holds the words to Community's word filter going
--   up and coming down (core/community/filter.ts); here they're held to a
--   length and kept free of control characters.
-- - A statue is where the rider's own stands: a built-in journey and how far
--   along it (hogbucks_statues, hogbucks_statue_set), drawn from their avatar
--   card in bronze.
-- - A billboard on a friend's road is bought here, not through hogbucks_buy,
--   since it names the friend and carries words: hogbucks_board_buy charges the
--   list's price for a week (the `billboard` row's days), once per tap key, and
--   only for a friend nobody has kept apart from the buyer. Buying again for the
--   same friend adds a week and may change the words. hogbucks_buy won't sell
--   one (a trigger on the ledger refuses its row, so it isn't redefined here). A friend who took one of
--   your boards down, or reported one, gets no more from you: it stays down.
--   The friend (or its owner) takes a board down with hogbucks_board_down.
-- - What friends see, the database decides, every time it's read:
--   hogbucks_silly_road (everything on the reader's road: their own and their
--   friends' stars, hill names and statues, and boards friends put on their
--   road) and hogbucks_showcase (a profile's: the toilet, the statue, the star,
--   the hill). Only while the owner really owns the item (hogbucks_owned: kept,
--   or a billboard's week still running), only between friends nobody has kept
--   apart (a block, a ban), and never what a report holds back, except to its
--   owner.
-- - Reports: a star's or a hill's name (`hog_name`) and a billboard
--   (`hog_board`) can be reported, and reports_before_insert and moderate learn
--   them (everything else as their latest left them: reports_before_insert from
--   *_watch_along_fixes.sql, moderate from *_watch_along.sql). Taking a name down
--   deletes it (the rider can name the item again); taking a board down puts it
--   down for good.
-- Run once over the schema; it can run again safely.

-- Names: a star and a hill --------------------------------------------------------------------

create table if not exists public.hogbucks_names (
  -- a report's target: kept while the rider renames it, so a report still holds the new name back
  id      uuid        primary key default gen_random_uuid(),
  user_id uuid        not null references auth.users (id) on delete cascade,
  kind    text        not null check (kind in ('star', 'hill')),
  name    text        not null check (char_length(name) between 1 and 24 and name !~ '[[:cntrl:]]'),
  -- a hill's journey (a built-in one) and climb id (core/journeys/climbs.ts: s<top> or c<foot>-<top>)
  course  text        check (course is null or course ~ '^[a-z0-9-]{1,60}$'),
  climb   text        check (climb is null or climb ~ '^[a-z0-9-]{1,40}$'),
  set_at  timestamptz not null default now(),
  unique (user_id, kind),
  check ((kind = 'hill') = (course is not null and climb is not null))
);
-- a star's name is drawn in the night sky, 20 characters at most (core/hogbucks/silly.ts STAR_NAME_MAX); a hill's 24
alter table public.hogbucks_names drop constraint if exists hogbucks_names_star_length;
alter table public.hogbucks_names add constraint hogbucks_names_star_length check (kind <> 'star' or char_length(name) <= 20);
create index if not exists hogbucks_names_climb on public.hogbucks_names (course, climb) where kind = 'hill';

-- Statues -------------------------------------------------------------------------------------

create table if not exists public.hogbucks_statues (
  user_id uuid        primary key references auth.users (id) on delete cascade,
  course  text        not null check (course ~ '^[a-z0-9-]{1,60}$'),
  -- how far along the journey it stands, m
  at_m    integer     not null check (at_m between 0 and 10000000),
  set_at  timestamptz not null default now()
);

-- Billboards on friends' roads ----------------------------------------------------------------

create table if not exists public.hogbucks_boards (
  id         uuid        primary key default gen_random_uuid(),
  owner      uuid        not null references auth.users (id) on delete cascade,
  friend     uuid        not null references auth.users (id) on delete cascade,
  words      text        not null check (char_length(words) between 1 and 32 and words !~ '[[:cntrl:]]'),
  until      timestamptz not null,
  -- taken down by the friend (or its owner), or by the moderator: it stays down
  down       boolean     not null default false,
  created_at timestamptz not null default now(),
  unique (owner, friend),
  check (owner <> friend)
);
create index if not exists hogbucks_boards_friend on public.hogbucks_boards (friend) where not down;

alter table public.hogbucks_names enable row level security;
alter table public.hogbucks_statues enable row level security;
alter table public.hogbucks_boards enable row level security;
revoke all on public.hogbucks_names from public, anon, authenticated;
revoke all on public.hogbucks_statues from public, anon, authenticated;
revoke all on public.hogbucks_boards from public, anon, authenticated;

-- Who owns what -------------------------------------------------------------------------------

/** Whether `p_user` owns `p_item` now: kept for good, uses left, or a timed item still running. Internal. */
create or replace function public.hogbucks_owns_silly(p_user uuid, p_item text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.hogbucks_owned o join public.hogbucks_prices p on p.item = o.item
    where o.user_id = p_user and o.item = p_item
      and case p.kind when 'use' then o.uses > 0 when 'timed' then o.until > now() else true end
  )
$$;

/** Whether `p_owner`'s things may show to the rider asking: theirs, or a friend's with nobody kept apart or banned. Internal. */
create or replace function public.hogbucks_shows_to(p_owner uuid, p_me uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner = p_me or (public.are_friends(p_me, p_owner) and not public.kept_apart(p_me, p_owner) and not public.is_banned(p_owner))
$$;

-- Setting things up ---------------------------------------------------------------------------

/**
 * Names the rider's star or hill (`p_kind`), only while they own it. A hill names a climb on a built-in journey
 * (`p_course`, `p_climb`); a star needs neither. Says the name as kept. The words go through the app's filter first.
 */
create or replace function public.hogbucks_name_set(p_kind text, p_name text, p_course text default null, p_climb text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  -- a star's name is drawn in the night sky: 20 characters; a hill's 24
  most integer := case when p_kind = 'star' then 20 else 24 end;
  r public.hogbucks_names;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('star', 'hill') then
    raise exception 'Name a star or a hill.' using errcode = '22023';
  end if;
  if not public.hogbucks_owns_silly(me, p_kind) then
    raise exception 'Buy it in the shop first.' using errcode = 'P0001';
  end if;
  if char_length(n) < 1 or char_length(n) > most or n ~ '[[:cntrl:]]' then
    raise exception 'Give it a name of 1 to % characters.', most using errcode = '22023';
  end if;
  if p_kind = 'hill' and (p_course is null or p_course !~ '^[a-z0-9-]{1,60}$' or p_climb is null or p_climb !~ '^[a-z0-9-]{1,40}$') then
    raise exception 'Pick a climb on one of the journeys.' using errcode = '22023';
  end if;
  insert into public.hogbucks_names (user_id, kind, name, course, climb)
    values (me, p_kind, n, case when p_kind = 'hill' then p_course end, case when p_kind = 'hill' then p_climb end)
    on conflict (user_id, kind) do update set name = excluded.name, course = excluded.course, climb = excluded.climb, set_at = now()
    returning * into r;
  return jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'course', r.course, 'climb', r.climb);
end $$;

/** Stands the rider's statue on a built-in journey, `p_at_m` metres along it, only while they own it. */
create or replace function public.hogbucks_statue_set(p_course text, p_at_m integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.hogbucks_owns_silly(me, 'statue') then
    raise exception 'Buy it in the shop first.' using errcode = 'P0001';
  end if;
  if p_course is null or p_course !~ '^[a-z0-9-]{1,60}$' or p_at_m is null or p_at_m < 0 or p_at_m > 10000000 then
    raise exception 'Pick a spot on one of the journeys.' using errcode = '22023';
  end if;
  insert into public.hogbucks_statues (user_id, course, at_m) values (me, p_course, p_at_m)
    on conflict (user_id) do update set course = excluded.course, at_m = excluded.at_m, set_at = now();
  return jsonb_build_object('course', p_course, 'at_m', p_at_m);
end $$;

/**
 * A week of the rider's billboard on a friend's Pixel Road, at the list's price, once per tap (`p_key`: the same key
 * again buys nothing more and says what it bought). Only for a friend nobody has kept apart (a block, a ban), never
 * below zero, nothing while the piggy bank is below zero or a deleted workout is owed for. Buying again for the same
 * friend adds the week on and may change the words; a board they took down or reported stays down. The words go
 * through the app's filter first.
 */
create or replace function public.hogbucks_board_buy(p_friend uuid, p_words text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w text := btrim(regexp_replace(coalesce(p_words, ''), '\s+', ' ', 'g'));
  p public.hogbucks_prices;
  b public.hogbucks_boards;
  bal bigint;
  done public.hogbucks_ledger;
  ends timestamptz;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'Not a purchase.' using errcode = '22023';
  end if;
  -- only the buyer's own lock: nothing moves into the friend's piggy bank
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
  -- this tap went through already: say what it bought then
  select * into done from public.hogbucks_ledger where user_id = me and ref = 'board:' || p_key;
  if found then
    select * into b from public.hogbucks_boards where id = (done.detail ->> 'board')::uuid;
    return jsonb_build_object('id', b.id, 'until', b.until, 'price', -done.amount, 'balance', public.hogbucks_balance(me), 'again', true);
  end if;
  if p_friend is null or p_friend = me or not public.are_friends(me, p_friend) or public.kept_apart(me, p_friend) then
    raise exception 'Billboards go on a friend''s road.' using errcode = 'P0001';
  end if;
  if char_length(w) < 1 or char_length(w) > 32 or w ~ '[[:cntrl:]]' then
    raise exception 'Write 1 to 32 characters for the board.' using errcode = '22023';
  end if;
  select * into b from public.hogbucks_boards where owner = me and friend = p_friend;
  if found and (b.down or public.held_back('hog_board', b.id)) then
    raise exception 'Your last board on their road came down, so it stays down.' using errcode = 'P0001';
  end if;
  perform public.hogbucks_feed_hog(me);
  select * into p from public.hogbucks_prices where item = 'billboard' and active;
  if not found or p.price is null or p.days is null then
    raise exception 'That isn''t for sale.' using errcode = '22023';
  end if;
  bal := public.hogbucks_balance(me);
  if bal < 0 then
    raise exception 'You lost a dare. Earn it back before you buy anything.' using errcode = '22023';
  end if;
  if (select x.owed from public.hogbucks_wallets x where x.user_id = me) > 0 then
    raise exception 'You owe % from a deleted workout. Your next workouts pay it off, then you can buy again.',
      to_char((select x.owed from public.hogbucks_wallets x where x.user_id = me), 'FM999,999,999') using errcode = '22023';
  end if;
  if bal < p.price then
    raise exception '% to go.', to_char(p.price - bal, 'FM999,999,999') using errcode = '22023';
  end if;
  ends := greatest(coalesce(b.until, now()), now()) + make_interval(days => p.days);
  insert into public.hogbucks_boards (owner, friend, words, until) values (me, p_friend, w, ends)
    on conflict (owner, friend) do update set words = excluded.words, until = excluded.until
    returning * into b;
  insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail)
    values (me, 'buy', -p.price, 'board:' || p_key, jsonb_build_object('item', 'billboard', 'price', p.price, 'board', b.id, 'friend', p_friend));
  -- owned while any board of theirs is up: what the road checks
  insert into public.hogbucks_owned (user_id, item, uses, until) values (me, 'billboard', 0, ends)
    on conflict (user_id, item) do update set until = greatest(coalesce(public.hogbucks_owned.until, now()), excluded.until), bought_at = now();
  return jsonb_build_object('id', b.id, 'until', b.until, 'price', p.price, 'balance', bal - p.price);
end $$;

/** Takes a billboard down for good: the friend whose road it's on, or its owner. True when it came down. */
create or replace function public.hogbucks_board_down(p_board uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.hogbucks_boards set down = true where id = p_board and me in (owner, friend) and not down;
  return found;
end $$;

/**
 * hogbucks_buy sells only from the shop's own list, and a billboard isn't one of its things: it names a friend and
 * carries words, so it's bought through hogbucks_board_buy (ref `board:<key>`). Bought through hogbucks_buy it would be
 * paid for and show nowhere, so its row there (ref `buy:billboard:<key>`) is refused here, rolling the purchase back,
 * rather than hogbucks_buy being redefined under the other PRs that touch it.
 */
create or replace function public.hogbucks_ledger_billboard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'buy' and new.ref like 'buy:billboard:%' then
    raise exception 'A billboard goes up from its own panel in the shop, on a friend''s road.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists crankhog_hogbucks_billboard on public.hogbucks_ledger;
create trigger crankhog_hogbucks_billboard
  before insert on public.hogbucks_ledger
  for each row execute function public.hogbucks_ledger_billboard();

-- What friends see ----------------------------------------------------------------------------

/** A name as a friend sees it: the owner's own always; anyone else's while no report holds it back. Internal. */
create or replace function public.hogbucks_name_shows(n public.hogbucks_names, p_me uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select n.user_id = p_me or not public.held_back('hog_name', n.id)
$$;

/**
 * Everything on the reader's road from the shop: their own and their friends' named stars, hill names and statues
 * (with the owner's first name and avatar card, as a profile has them), and the boards friends put on their road.
 * Only what its owner owns now, between friends nobody has kept apart, and never what a report holds back from
 * anyone but its owner.
 */
create or replace function public.hogbucks_silly_road() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'stars', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'user', n.user_id, 'name', n.name, 'mine', n.user_id = me) order by n.set_at)
      from public.hogbucks_names n
      where n.kind = 'star' and public.hogbucks_shows_to(n.user_id, me) and public.hogbucks_owns_silly(n.user_id, 'star')
        and public.hogbucks_name_shows(n, me)), '[]'::jsonb),
    'hills', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'user', n.user_id, 'name', n.name, 'course', n.course, 'climb', n.climb,
        'at', n.set_at, 'mine', n.user_id = me) order by n.set_at)
      from public.hogbucks_names n
      where n.kind = 'hill' and public.hogbucks_shows_to(n.user_id, me) and public.hogbucks_owns_silly(n.user_id, 'hill')
        and public.hogbucks_name_shows(n, me)), '[]'::jsonb),
    'statues', coalesce((
      select jsonb_agg(jsonb_build_object('user', s.user_id, 'course', s.course, 'at_m', s.at_m, 'mine', s.user_id = me,
        'name', case when s.user_id <> me and public.held_back('rider', s.user_id) then 'Rider' else coalesce(p.display_name, 'Rider') end,
        'avatar', case when s.user_id <> me and public.held_back('rider', s.user_id) then null else p.avatar end) order by s.set_at)
      from public.hogbucks_statues s
      left join public.profiles p on p.user_id = s.user_id
      where public.hogbucks_shows_to(s.user_id, me) and public.hogbucks_owns_silly(s.user_id, 'statue')), '[]'::jsonb),
    'boards', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'user', b.owner, 'words', b.words, 'until', b.until,
        'name', case when public.held_back('rider', b.owner) then 'Rider' else coalesce(p.display_name, 'Rider') end,
        'avatar', case when public.held_back('rider', b.owner) then null else p.avatar end) order by b.created_at)
      from public.hogbucks_boards b
      left join public.profiles p on p.user_id = b.owner
      where b.friend = me and not b.down and b.until > now() and public.hogbucks_owns_silly(b.owner, 'billboard')
        and public.are_friends(me, b.owner) and not public.kept_apart(me, b.owner) and not public.is_banned(b.owner)
        and not public.held_back('hog_board', b.id)), '[]'::jsonb)
  );
end $$;

/** The boards the rider has put on friends' roads, and whether each is still up (down: taken down, or held back). */
create or replace function public.hogbucks_boards_mine() returns table (id uuid, friend uuid, friend_name text, words text, until timestamptz, up boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
    select b.id, b.friend,
      case when public.held_back('rider', b.friend) then 'Rider' else coalesce(p.display_name, 'Rider') end,
      b.words, b.until,
      not b.down and b.until > now() and not public.held_back('hog_board', b.id) and public.are_friends(me, b.friend)
        and not public.kept_apart(me, b.friend)
    from public.hogbucks_boards b
    left join public.profiles p on p.user_id = b.friend
    where b.owner = me and b.until > now() - interval '30 days'
    order by b.created_at desc;
end $$;

/**
 * What a profile shows from the shop: the golden toilet in the trophy case, the statue, the star and the hill. The
 * rider's own, or a friend's nobody has kept apart; only what they own now; a name a report holds back, never.
 */
create or replace function public.hogbucks_showcase(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.hogbucks_statues;
  star public.hogbucks_names;
  hill public.hogbucks_names;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_user is null or not public.hogbucks_shows_to(p_user, me) then
    return null;
  end if;
  select * into s from public.hogbucks_statues x where x.user_id = p_user and public.hogbucks_owns_silly(p_user, 'statue');
  select * into star from public.hogbucks_names n where n.user_id = p_user and n.kind = 'star' and public.hogbucks_owns_silly(p_user, 'star') and public.hogbucks_name_shows(n, me);
  select * into hill from public.hogbucks_names n where n.user_id = p_user and n.kind = 'hill' and public.hogbucks_owns_silly(p_user, 'hill') and public.hogbucks_name_shows(n, me);
  return jsonb_build_object(
    'toilet', public.hogbucks_owns_silly(p_user, 'toilet'),
    'statue', case when s.user_id is null then null else jsonb_build_object('course', s.course, 'at_m', s.at_m) end,
    'star', case when star.id is null then null else jsonb_build_object('id', star.id, 'name', star.name) end,
    'hill', case when hill.id is null then null else jsonb_build_object('id', hill.id, 'name', hill.name, 'course', hill.course, 'climb', hill.climb) end
  );
end $$;

-- Reports -------------------------------------------------------------------------------------

-- the kinds every earlier migration added, and these two: read from the constraint as it is, so whatever has been
-- added since this was written stays
do $$
declare
  kinds text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
    where c.conname = 'reports_kind_check' and c.conrelid = 'public.reports'::regclass;
  kinds := array(select distinct unnest(kinds || array['ride', 'comment', 'rider', 'hog_name', 'hog_board']) order by 1);
  alter table public.reports drop constraint if exists reports_kind_check;
  -- written out as a list, as the earlier migrations wrote it, so the next one can read it the same way
  execute format('alter table public.reports add constraint reports_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ') from unnest(kinds) k));
end $$;

/** As before (*_watch_along_fixes.sql, its latest), and a star's or hill's name (hog_name) and a billboard on your road (hog_board). */
create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  owner uuid;
  body text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  new.reporter := me;
  new.status := 'open';
  new.created_at := now();
  new.resolved_at := null;
  -- one at a time per reporter, so the daily limit holds
  perform pg_advisory_xact_lock(hashtext('crankhog.reports'), hashtext(me::text));
  if exists (select 1 from public.reports where reporter = me and kind = new.kind and target_id = new.target_id and status = 'open') then
    return null;
  end if;
  if (select count(*) from public.reports where reporter = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'That''s a lot of reports for one day. Email crankhogapp@gmail.com instead.';
  end if;

  if new.kind = 'ride' then
    select a.user_id, 'Ride: ' || a.name || coalesce(E'\nNotes: ' || (a.detail ->> 'notes'), '')
        || coalesce(E'\nCoach shout-out: ' || (a.extras #>> '{shoutout,text}'), '')
      into owner, body
      from public.activities a
      where a.id = new.target_id and public.are_friends(me, a.user_id);
  elsif new.kind = 'comment' then
    select c.user_id, c.body
      into owner, body
      from public.comments c
      join public.activities a on a.id = c.activity_id
      where c.id = new.target_id and public.are_friends(me, a.user_id);
  elsif new.kind = 'cheer' then
    select c.from_user, 'Cheer: ' || c.body
      into owner, body
      from public.cheers c
      where c.id = new.target_id and c.to_user = me;
  elsif new.kind = 'gift' then
    -- the description, step names and cues are in the file, and the ride shows and speaks them
    select g.from_user, 'Gifted workout: ' || g.name || coalesce(E'\nNote: ' || g.note, '')
        || coalesce(E'\nThe workout file (its first 1,500 characters):\n' || left(g.workout ->> 'zwo', 1500), '')
      into owner, body
      from public.gifts g
      where g.id = new.target_id and g.to_user = me;
  elsif new.kind = 'crew' then
    select c.owner, 'Crew name: ' || c.name
      into owner, body
      from public.crews c
      where c.id = new.target_id and public.in_crew(c.id, me, true);
  elsif new.kind = 'challenge' then
    select c.owner, 'Challenge name: ' || c.title
      into owner, body
      from public.custom_challenges c
      where c.id = new.target_id and public.in_challenge(c.id, me, true);
  elsif new.kind = 'crew_post' then
    -- the picture's path: the moderator opens it in the Storage browser
    -- the picture's path and eTag: the moderator opens it in the Storage browser, and a picture swapped since is a new report
    select p.author, 'Smack board post: ' || coalesce(p.body, '(no words)') || coalesce(E'\nSticker: ' || p.sticker, '')
        || coalesce(E'\nPicture: crankhog/' || p.picture
                    || coalesce(' (eTag ' || (select o.metadata ->> 'eTag' from storage.objects o where o.bucket_id = 'crankhog' and o.name = p.picture) || ')', ''), '')
      into owner, body
      from public.crew_posts p
      where p.id = new.target_id and p.kind = 'post' and public.in_crew(p.crew_id, me);
  elsif new.kind = 'crew_race' then
    select r.set_by, 'Crew race: ' || r.name || coalesce(E'\nRace facts: ' || left(r.info::text, 1500), '')
        || coalesce(E'\nCourses: ' || nullif(concat_ws(' / ', r.swim_course ->> 'name', r.bike_course ->> 'name', r.run_course ->> 'name'), ''), '')
      into owner, body
      from public.crew_races r
      where r.id = new.target_id and public.in_crew(r.crew_id, me);
  elsif new.kind = 'watch_cheer' then
    -- a live cheer: the rider it was said to, or a friend of theirs who was watching too
    select c.from_user, 'Live cheer: ' || coalesce(c.body, '(emote) ' || c.emote)
      into owner, body
      from public.watch_cheers c
      where c.id = new.target_id and (c.rider = me or public.are_friends(me, c.rider));
  elsif new.kind = 'crew_list_item' then
    select i.author, case i.list when 'week' then 'Race week list: ' else 'Packing list: ' end || i.body
      into owner, body
      from public.crew_race_list_items i
      join public.crew_races r on r.id = i.race_id
      where i.id = new.target_id and public.in_crew(r.crew_id, me);
  elsif new.kind = 'hog_name' then
    -- a named star or hill (Hogbucks): a friend of its owner sees it
    select n.user_id, case n.kind when 'star' then 'Named star: ' else 'Named hill: ' end || n.name
        || coalesce(E'\nClimb: ' || n.course || ' ' || n.climb, '')
      into owner, body
      from public.hogbucks_names n
      where n.id = new.target_id and public.are_friends(me, n.user_id);
  elsif new.kind = 'hog_board' then
    -- a billboard on the reporter's own road (Hogbucks)
    select b.owner, 'Billboard on a friend''s road: ' || b.words
      into owner, body
      from public.hogbucks_boards b
      where b.id = new.target_id and b.friend = me;
  else
    -- a friend, a request either way, someone you blocked, someone whose comment you can see, or a crew-mate
    -- the photo's fingerprint, so a new photo isn't taken for the one the moderator already found fine
    select p.user_id, 'Name: ' || p.display_name || case when p.photo is not null then E'\nPhoto: yes (' || left(md5(p.photo), 8) || ')' else E'\nPhoto: none' end
        || coalesce(E'\nStatus: ' || p.status, '') || coalesce(E'\nRace: ' || (p.card #>> '{race,name}'), '')
        || coalesce(E'\nCoach: ' || (p.card #>> '{coach,name}'), '')
        -- only the notes the reporter could see: shared cards in races of their own crews
        || coalesce(E'\nCoach''s notes on their race lines: '
                    || (select string_agg(concat_ws(' / ', e.card #>> '{line,note}', e.card #>> '{coach,note}'), ' / ')
                          from public.crew_race_entries e join public.crew_races cr on cr.id = e.race_id
                          where e.user_id = p.user_id and e.shares and public.in_crew(cr.crew_id, me)
                            and public.in_crew(cr.crew_id, p.user_id) and not public.held_back('rider', p.user_id)
                            and coalesce(e.card #>> '{line,note}', e.card #>> '{coach,note}') is not null), '')
      into owner, body
      from public.profiles p
      where p.user_id = new.target_id
        and (
          exists (select 1 from public.friendships f where (f.requester = me and f.addressee = p.user_id) or (f.requester = p.user_id and f.addressee = me))
          or exists (select 1 from public.blocks b where b.blocker = me and b.blocked = p.user_id)
          or exists (select 1 from public.comments c join public.activities a on a.id = c.activity_id
                     where c.user_id = p.user_id and public.are_friends(me, a.user_id))
          or exists (select 1 from public.crew_members x join public.crew_members y on y.crew_id = x.crew_id
                     where x.user_id = me and y.user_id = p.user_id)
          or exists (select 1 from public.custom_challenge_members x join public.custom_challenge_members y on y.challenge_id = x.challenge_id
                     where x.user_id = me and y.user_id = p.user_id)
          -- watching the same friend's ride, friends or not (their cloud's menu), or one watching the reporter's own
          or exists (select 1 from public.watch_guests x join public.watch_guests y on y.rider = x.rider
                     where x.watcher = me and y.watcher = p.user_id)
          or exists (select 1 from public.watch_guests g where g.rider = me and g.watcher = p.user_id)
        );
  end if;
  if owner is null or owner = me then
    raise exception 'That isn''t there to report any more.';
  end if;
  -- only now, once it's something this rider can see: already taken down for good needs no new report
  if exists (select 1 from public.reports where kind = new.kind and target_id = new.target_id and status = 'removed') then
    return null;
  end if;
  -- the moderator already found this, as it is now, fine
  if exists (select 1 from public.reports where reporter = me and kind = new.kind and target_id = new.target_id
               and status = 'dismissed' and content = left(body, 2000)) then
    return null;
  end if;
  new.rider := owner;
  new.content := left(body, 2000);
  return new;
end $$;

/** As before (*_watch_along.sql), and a star's or hill's name taken down is deleted, a billboard put down for good. */
create or replace function public.moderate(p_report uuid, p_action text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
begin
  select * into r from public.reports where id = p_report;
  if not found then
    return 'No report with that id.';
  end if;
  if p_action not in ('remove', 'dismiss', 'ban') then
    raise exception 'The action is remove, dismiss or ban.';
  end if;
  if p_action = 'dismiss' then
    update public.reports set status = 'dismissed', resolved_at = now()
      where kind = r.kind and target_id = r.target_id and status <> 'dismissed';
    return 'Dismissed: it shows again.';
  end if;
  if r.kind = 'comment' then
    delete from public.comments where id = r.target_id;
  elsif r.kind = 'cheer' then
    delete from public.cheers where id = r.target_id;
  elsif r.kind = 'gift' then
    delete from public.gifts where id = r.target_id;
  elsif r.kind = 'crew' then
    update public.crews set name = 'Crew' where id = r.target_id;
  elsif r.kind = 'challenge' then
    update public.custom_challenges set title = 'Challenge' where id = r.target_id;
  elsif r.kind = 'crew_post' then
    delete from public.crew_posts where id = r.target_id;
  elsif r.kind = 'crew_race' then
    update public.crew_races set name = 'Race', info = null,
      bike_course = case when bike_course is null then null else jsonb_set(bike_course, '{name}', '"Bike course"') end,
      run_course = case when run_course is null then null else jsonb_set(run_course, '{name}', '"Run course"') end,
      swim_course = case when swim_course is null then null else jsonb_set(swim_course, '{name}', '"Swim course"') end
      where id = r.target_id;
  elsif r.kind = 'watch_cheer' then
    delete from public.watch_cheers where id = r.target_id;
  elsif r.kind = 'crew_list_item' then
    delete from public.crew_race_list_items where id = r.target_id;
  elsif r.kind = 'hog_name' then
    delete from public.hogbucks_names where id = r.target_id;
  elsif r.kind = 'hog_board' then
    update public.hogbucks_boards set down = true where id = r.target_id;
  elsif r.kind = 'rider' then
    update public.profiles set display_name = 'Rider', photo = null, status = null, card = card - 'race' - 'coach' - 'wrapped' where user_id = r.rider;
    update public.crew_race_entries set card = card #- '{line,note}' #- '{coach,note}' where user_id = r.rider and card is not null;
  end if;
  -- it stays down, even if an earlier report of it was dismissed; a crew or challenge shows again under its plain name
  update public.reports
    set status = 'removed', resolved_at = now()
    where kind = r.kind and target_id = r.target_id and status <> 'removed';
  if p_action = 'ban' and r.rider is not null then
    perform public.ban_rider(r.rider, 'report ' || r.id);
    return 'Taken down, and the rider is out of Community.';
  end if;
  return 'Taken down.';
end $$;

-- Who may call what ---------------------------------------------------------------------------

revoke execute on function public.reports_before_insert() from public, anon, authenticated;
revoke execute on function public.hogbucks_ledger_billboard() from public, anon, authenticated;
revoke execute on function public.hogbucks_owns_silly(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_shows_to(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_name_shows(public.hogbucks_names, uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_name_set(text, text, text, text) from public, anon;
revoke execute on function public.hogbucks_statue_set(text, integer) from public, anon;
revoke execute on function public.hogbucks_board_buy(uuid, text, text) from public, anon;
revoke execute on function public.hogbucks_board_down(uuid) from public, anon;
revoke execute on function public.hogbucks_silly_road() from public, anon;
revoke execute on function public.hogbucks_boards_mine() from public, anon;
revoke execute on function public.hogbucks_showcase(uuid) from public, anon;
grant execute on function public.hogbucks_name_set(text, text, text, text) to authenticated;
grant execute on function public.hogbucks_statue_set(text, integer) to authenticated;
grant execute on function public.hogbucks_board_buy(uuid, text, text) to authenticated;
grant execute on function public.hogbucks_board_down(uuid) to authenticated;
grant execute on function public.hogbucks_silly_road() to authenticated;
grant execute on function public.hogbucks_boards_mine() to authenticated;
grant execute on function public.hogbucks_showcase(uuid) to authenticated;
