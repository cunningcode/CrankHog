-- CrankHog Hogbucks (December 2026): the Big Hog's size unlocks (silly-bighog).
--
-- - When the community's total fed to the Big Hog (hogbucks_big_hog, from
--   *_hogbucks_bets.sql) reaches set sizes, everyone unlocks something. The
--   sizes are rows here, so they can be tuned (hogbucks_bighog_unlocks;
--   `update public.hogbucks_bighog_unlocks set at_total = ... where id = ...`),
--   and the database alone decides when each is reached: a trigger on the
--   Big Hog's total marks it the moment the total passes it, and reading the
--   unlocks marks any a lowered size has passed since.
--   - `statue` (50,000, the Big Hog's "proper hog" size): a golden hog statue
--     on every road, for everyone, from then on (drawn by the app: the Pixel
--     Road and the 3D view, still, gold, behind the riders).
--   - `hogday-1`, `hogday-2`, `hogday-3` (250,000, 1,000,000 and 5,000,000, its
--     big, huge and colossal sizes): a Hog Day weekend each, the UTC Saturday
--     and Sunday after the size is reached (the next Saturday, a week on when
--     it's reached on a Saturday, so everyone hears first), when side earnings
--     pay double: hog of the week, a crew race finish and the FTP jackpot.
-- - The doubling is the database's own, and new Hogbucks by design, so it
--   only ever doubles side earnings from the rider's own training: hog of the
--   week (`side`, `hogweek:`), a crew race finish (`side`, `race:`) and the FTP
--   jackpot (`ftp`, `ftp:`, from their own test), the trigger matching each by
--   kind and ref. Never a `win`, a tip, a dare's winnings or anything else paid
--   from another rider, and never minutes. A trigger on the ledger adds a
--   second row, the same kind and amount, for each of those that falls in a
--   Hog Day weekend (a jackpot's test ride or a race's workout on it, hog of
--   the week for the week it ends), never `earned` (the lifetime meter is
--   minutes trained only), paying off what's owed first, and once
--   (`hogday:<ref>`). It follows the first row, so it passes the same gates
--   and limits that earning does (it only exists once that row went in), and
--   its own ref is outside them (the race finish's once a month counts
--   `race:` rows, never `hogday:race:`). A jackpot's double carries the ride,
--   so deleting the ride takes both back.
-- - No function another migration defines is redefined here; the helpers are
--   named after this one (hogbucks_bighog_*).
-- Run once over the schema; it can run again safely.

-- what it builds on: the Big Hog (bets PR) and paying what's owed first (the earning)
do $$ begin
  perform 'public.hogbucks_big_hog_add(bigint)'::regprocedure;
  perform 'public.hogbucks_pay_owed(uuid, integer, timestamptz, text)'::regprocedure;
end $$;

create table if not exists public.hogbucks_bighog_unlocks (
  -- persisted key: never rename
  id         text        primary key check (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  kind       text        not null check (kind in ('statue', 'hogday')),
  -- the community total it unlocks at (tunable)
  at_total   bigint      not null check (at_total > 0),
  -- when the database saw the total reach it; null until then
  reached_at timestamptz,
  -- a Hog Day's weekend: the UTC Saturday it starts
  weekend    date
);

-- the sizes (core/hogbucks/big-hog-unlocks.ts DEFAULT_UNLOCKS, a test keeps them the same); tuned ones are kept
insert into public.hogbucks_bighog_unlocks (id, kind, at_total) values
  ('statue', 'statue', 50000),
  ('hogday-1', 'hogday', 250000),
  ('hogday-2', 'hogday', 1000000),
  ('hogday-3', 'hogday', 5000000)
on conflict (id) do nothing;

alter table public.hogbucks_bighog_unlocks enable row level security;
revoke all on public.hogbucks_bighog_unlocks from public, anon, authenticated;

/** The UTC Saturday after `p_at`'s day (a week on when it is a Saturday): a Hog Day weekend's start. */
create or replace function public.hogbucks_bighog_saturday(p_at timestamptz) returns date
language sql stable set search_path = '' as $$
  select d + case when 6 - extract(isodow from d)::integer <= 0 then 13 - extract(isodow from d)::integer else 6 - extract(isodow from d)::integer end
  from (select (p_at at time zone 'utc')::date as d) x
$$;

/**
 * Marks every size the total has reached: now, with a Hog Day's weekend the next Saturday no other Hog Day has (two
 * sizes passed in one week make two weekends, a week apart). One at a time (its own lock, taken after the Big Hog's row).
 */
create or replace function public.hogbucks_bighog_mark(p_total bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u record;
  sat date;
begin
  if not exists (select 1 from public.hogbucks_bighog_unlocks x where x.reached_at is null and x.at_total <= p_total) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.bighog'), 0);
  for u in
    select x.id, x.kind from public.hogbucks_bighog_unlocks x
      where x.reached_at is null and x.at_total <= p_total
      order by x.at_total, x.id
  loop
    sat := null;
    if u.kind = 'hogday' then
      sat := public.hogbucks_bighog_saturday(now());
      while exists (select 1 from public.hogbucks_bighog_unlocks y where y.weekend = sat) loop
        sat := sat + 7;
      end loop;
    end if;
    update public.hogbucks_bighog_unlocks set reached_at = now(), weekend = sat where id = u.id and reached_at is null;
  end loop;
end $$;

/** As the Big Hog's total grows, the sizes it passes are reached. */
create or replace function public.hogbucks_bighog_after_feed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.total > old.total then
    perform public.hogbucks_bighog_mark(new.total);
  end if;
  return null;
end $$;

drop trigger if exists hogbucks_bighog_after_feed on public.hogbucks_big_hog;
create trigger hogbucks_bighog_after_feed after update of total on public.hogbucks_big_hog
  for each row execute function public.hogbucks_bighog_after_feed();

/** Whether a Hog Day weekend covers this side earning: its day (a jackpot's ride, a race's workout), or hog of the week's week. */
create or replace function public.hogbucks_bighog_hogday(p_ref text, p_dated timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_dated is not null and exists (
    select 1 from public.hogbucks_bighog_unlocks u
    where u.kind = 'hogday' and u.weekend is not null
      and case when p_ref like 'hogweek:%'
               -- the week it was for, Monday to Sunday: its Saturday
               then u.weekend = (p_dated at time zone 'utc')::date + 5
               else (p_dated at time zone 'utc')::date between u.weekend and u.weekend + 1 end)
$$;

/** The three side earnings from a rider's own training that a Hog Day doubles, by kind and ref: nothing else, ever. */
create or replace function public.hogbucks_bighog_doubles(p_kind text, p_ref text, p_amount integer, p_earned boolean) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_amount > 0 and not p_earned and (
    (p_kind = 'side' and (p_ref like 'hogweek:%' or p_ref like 'race:%'))
    or (p_kind = 'ftp' and p_ref like 'ftp:%')), false)
$$;

/**
 * Hog Day pays side earnings twice: a second row of the same kind and amount for hog of the week or a race finish
 * (`side`) or the FTP jackpot (`ftp`) in a Hog Day weekend, never in the lifetime meter, once, paying off what the
 * rider owes first. It runs inside the paying function, which holds the rider's lock (and takes it again to be sure).
 */
create or replace function public.hogbucks_bighog_double() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.hogbucks_bighog_doubles(new.kind, new.ref, new.amount, new.earned) or not public.hogbucks_bighog_hogday(new.ref, new.dated) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(new.user_id::text));
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, ref, detail)
    values (new.user_id, new.kind, new.amount, false, new.dated, 'hogday:' || new.ref,
            coalesce(new.detail, '{}'::jsonb) || jsonb_build_object('hogday', true))
    on conflict (user_id, ref) do nothing;
  if found then
    perform public.hogbucks_pay_owed(new.user_id, new.amount, new.dated, 'hogday:' || new.ref);
  end if;
  return null;
end $$;

drop trigger if exists hogbucks_bighog_double on public.hogbucks_ledger;
create trigger hogbucks_bighog_double after insert on public.hogbucks_ledger
  for each row when (new.kind in ('side', 'ftp') and new.amount > 0 and not new.earned
                     and (new.ref like 'hogweek:%' or new.ref like 'race:%' or new.ref like 'ftp:%'))
  execute function public.hogbucks_bighog_double();

/** The Big Hog's sizes and what each unlocks, for everyone: the community's total, and when each was reached. */
create or replace function public.hogbucks_bighog_unlocks() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t bigint;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select h.total into t from public.hogbucks_big_hog h;
  -- a size tuned down below the total is reached as it's read
  perform public.hogbucks_bighog_mark(coalesce(t, 0));
  return jsonb_build_object(
    'total', coalesce(t, 0),
    'unlocks', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'at_total', u.at_total, 'reached_at', u.reached_at, 'weekend', u.weekend) order by u.at_total)
                         from public.hogbucks_bighog_unlocks u), '[]'::jsonb));
end $$;

revoke execute on function public.hogbucks_bighog_saturday(timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_mark(bigint) from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_after_feed() from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_hogday(text, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_double() from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_doubles(text, text, integer, boolean) from public, anon, authenticated;
revoke execute on function public.hogbucks_bighog_unlocks() from public, anon;
grant execute on function public.hogbucks_bighog_unlocks() to authenticated;
