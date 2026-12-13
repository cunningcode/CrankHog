-- CrankHog Hogbucks (December 2026): the social pieces. Boards, the year in
-- review, boars on a friend's profile, and the Arsonist title.
--
-- - Everything here is worked out by the database from its own rows (the
--   ledger, the dares table, the boars PR's count), never from anything a
--   rider's app sends, and read only through these security-definer functions.
-- - Who sees whom: the rider always sees their own; a friend's only under the
--   lifetime meter's switches (hogbucks_card in *_hogbucks.sql): they share
--   rides with friends (shares_rides, which also keeps apart anyone blocked or
--   banned), show their card with the meter on (the card's `meter`: only while
--   they share heart rate), and no report holds them back. Never a balance:
--   the piggy bank stays private (Ray's pick, `wallet-visible: private`).
-- - The boards (hogbucks_social_boards, Community → Boards): for the rider and
--   every friend they may see, all time or this year (the meter's year, from
--   January 1, UTC):
--   - the lifetime meter: Hogbucks earned from minutes trained (`earned` rows);
--   - boars escaped: the boars PR's own count (hogbucks_boar_counts in
--     *_hogbucks_boars.sql), read through a guard, so the board stays away
--     until that function exists; over a window (this year, a year in
--     review) the chases settled in it, counted by that function's own rule;
--   - bolts grounded: lightning bolts the rider rode out or sent back with a
--     rod, and a storm's bolts beaten, from the dares table (*_hogbucks_dares.sql
--     counts them the same way for the crew wire), away until it exists;
--   - most burned: what went on the burn pile (`burn` rows);
--   - most generous: Hogbucks spent on friends, as tips, water bottles,
--     compliments, tailwinds (`send` rows of a `gift-*` item) and hype-train
--     chips (the bets PR's `stake` rows for a hype train), less anything that
--     came back (`stake_back`, `refund`).
--   Hog of the week (a crew's) is the bets PR's: settled and read through
--   hogbucks_crew, never worked out here.
-- - The year in review (hogbucks_social_year): one year's Hogbucks earned, the
--   seconds paid in each zone (from each paid workout's own record of what it
--   paid, after the database's caps, leaving out any taken back since), the
--   bolts survived and boars escaped that year, what was burned, and what the
--   rider spent most on (never a secret item, so the year in review never gives
--   a secret away to a friend).
-- - A friend's profile (hogbucks_social_card): the boars they've escaped, under
--   the same switches, beside the meter (the boars PR's count, all time).
-- - The Arsonist title (core/hogbucks/flair.ts): the rider's for good once
--   they've burned 10,000 in all, worked out from their burn rows as each goes
--   in (a trigger, never failing the burn) and kept in hogbucks_owned as
--   `title-arsonist`, a title that's never for sale (no price), so the coach
--   and profile shelves wear it like any title they own.
-- Run once over the schema; it can run again safely.

-- The Arsonist title ---------------------------------------------------------------------------

-- earned, never sold: no price (hogbucks_buy refuses an item without one) and off the price list (not `active`)
insert into public.hogbucks_prices (item, price, kind, days, active, secret) values ('title-arsonist', null, 'keep', null, false, false)
on conflict (item) do update set price = null, kind = 'keep', days = null, active = false, secret = false;

/** As a burn row goes in: the Arsonist title, once the rider has burned 10,000 in all. It never fails the burn. */
create or replace function public.hogbucks_social_arsonist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if (select coalesce(-sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = new.user_id and l.kind = 'burn') >= 10000 then
      insert into public.hogbucks_owned (user_id, item) values (new.user_id, 'title-arsonist') on conflict (user_id, item) do nothing;
    end if;
  exception when others then
    raise warning 'hogbucks arsonist title for % failed: %', new.user_id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists hogbucks_social_arsonist on public.hogbucks_ledger;
create trigger hogbucks_social_arsonist after insert on public.hogbucks_ledger
  for each row when (new.kind = 'burn') execute function public.hogbucks_social_arsonist();

-- anyone already past it as this runs (a second run finds them done)
insert into public.hogbucks_owned (user_id, item)
  select l.user_id, 'title-arsonist' from public.hogbucks_ledger l where l.kind = 'burn'
    group by l.user_id having -sum(l.amount::bigint) >= 10000
on conflict (user_id, item) do nothing;

-- Who sees whom, and the counts ----------------------------------------------------------------

/**
 * Whether the rider asking sees `p_user`'s Hogbucks: their own, or a friend's under the lifetime meter's switches
 * (hogbucks_card): sharing rides with friends, the card showing the meter, not held back by a report.
 */
create or replace function public.hogbucks_social_sees(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and p_user is not null and (
    p_user = (select auth.uid())
    or (public.shares_rides(p_user)
        and exists (select 1 from public.profiles p where p.user_id = p_user and p.card is not null and coalesce(p.card ->> 'meter', 'false') = 'true')
        and not public.held_back('rider', p_user)
        and not public.is_banned(p_user))
  )
$$;

/** Hogbucks earned from minutes (the meter's rows) dated in [p_from, p_to); either end null for open. */
create or replace function public.hogbucks_social_earned(p_user uuid, p_from timestamptz, p_to timestamptz) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l
    where l.user_id = p_user and l.earned and (p_from is null or l.dated >= p_from) and (p_to is null or l.dated < p_to)
$$;

/** Hogbucks set on fire in [p_from, p_to). */
create or replace function public.hogbucks_social_burned(p_user uuid, p_from timestamptz, p_to timestamptz) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(l.amount::bigint), 0) from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind = 'burn' and (p_from is null or l.at >= p_from) and (p_to is null or l.at < p_to)
$$;

/**
 * Hogbucks spent on friends in [p_from, p_to): tips, water bottles, compliments and tailwinds (`send` rows of a gift),
 * and hype-train chips (`stake` rows for a hype train), less what came back (a tailwind that never played, a hype train
 * that didn't pay). Never below zero.
 */
create or replace function public.hogbucks_social_given(p_user uuid, p_from timestamptz, p_to timestamptz) returns bigint
language sql stable security definer set search_path = '' as $$
  select greatest(0, coalesce(-sum(l.amount::bigint), 0)) from public.hogbucks_ledger l
    where l.user_id = p_user and (p_from is null or l.at >= p_from) and (p_to is null or l.at < p_to)
      and ((l.kind in ('send', 'stake_back') and l.detail ->> 'item' like 'gift-%')
        or (l.kind in ('stake', 'refund') and l.detail ? 'hype'))
$$;

/**
 * Lightning bolts the rider beat in [p_from, p_to) (by when each was sent): bolts ridden out or sent back with a rod,
 * and each bolt of a storm beaten, counted as *_hogbucks_dares.sql counts them for the crew wire. Null until the dares
 * table exists.
 */
create or replace function public.hogbucks_social_bolts(p_user uuid, p_from timestamptz, p_to timestamptz) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  n integer;
begin
  if to_regclass('public.hogbucks_dares') is null then
    return null;
  end if;
  select count(*) filter (where x.item = 'dare-bolt' and x.status in ('passed', 'reflected'))
       + coalesce(sum(length(regexp_replace(coalesce(x.result, ''), '[^p]', '', 'g'))) filter (where x.item = 'counter-storm' and x.result ~ '^[pf]{3}$'), 0)
    into n
    from public.hogbucks_dares x
    where x.rider = p_user and x.item in ('dare-bolt', 'counter-storm')
      and (p_from is null or x.sent_at >= p_from) and (p_to is null or x.sent_at < p_to);
  return coalesce(n, 0);
end $$;

/**
 * Boars the rider escaped in [p_from, p_to): all time, the boars PR's own count (hogbucks_boar_counts' `escaped`);
 * over a window, the chases sent in it counted by that function's rule (every boar of a chase ridden out, a stampede's
 * whole herd). Null while hogbucks_boar_counts doesn't exist, so nothing shows a boar count before there are boars.
 */
create or replace function public.hogbucks_social_boars(p_user uuid, p_from timestamptz, p_to timestamptz) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  n integer;
begin
  if to_regprocedure('public.hogbucks_boar_counts(uuid)') is null or to_regclass('public.hogbucks_dares') is null then
    return null;
  end if;
  if p_from is null and p_to is null then
    execute 'select (public.hogbucks_boar_counts($1) ->> ''escaped'')::integer' into n using p_user;
    return coalesce(n, 0);
  end if;
  select coalesce(sum(case when x.item = 'boar-stampede' then greatest(1, coalesce(jsonb_array_length(x.detail -> 'herd'), 1)) else 1 end), 0)
    into n
    from public.hogbucks_dares x
    where x.rider = p_user and x.item like 'boar-%' and x.status = 'passed'
      and (p_from is null or x.sent_at >= p_from) and (p_to is null or x.sent_at < p_to);
  return n;
end $$;

-- The boards -----------------------------------------------------------------------------------

/**
 * The Hogbucks boards (Community → Boards): the rider and every friend whose Hogbucks they may see, with a wallet, each
 * with their number on every board: the meter (earned from minutes), boars escaped, bolts grounded, burned and given.
 * `p_period` 'all' (all time) or 'year' (the meter's year, from January 1, UTC). Boars and bolts are null while this
 * database can't count them yet. Never a balance.
 */
create or replace function public.hogbucks_social_boards(p_period text default 'all') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  since timestamptz;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_period is null or p_period not in ('all', 'year') then
    raise exception 'Not a period.' using errcode = '22023';
  end if;
  since := case when p_period = 'year' then date_trunc('year', now() at time zone 'utc') at time zone 'utc' end;
  return jsonb_build_object(
    'period', p_period,
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object(
          'user_id', r.user_id,
          'meter', public.hogbucks_social_earned(r.user_id, since, null),
          'boars', public.hogbucks_social_boars(r.user_id, since, null),
          'bolts', public.hogbucks_social_bolts(r.user_id, since, null),
          'burned', public.hogbucks_social_burned(r.user_id, since, null),
          'given', public.hogbucks_social_given(r.user_id, since, null)
        ) order by r.user_id)
      from (
        select me as user_id
        union
        select case when f.requester = me then f.addressee else f.requester end
          from public.friendships f where f.status = 'accepted' and me in (f.requester, f.addressee)
      ) r
      where public.hogbucks_social_sees(r.user_id)
        and exists (select 1 from public.hogbucks_wallets w where w.user_id = r.user_id)
    ), '[]'::jsonb)
  );
end $$;

-- The year in review ---------------------------------------------------------------------------

/**
 * A rider's Hogbucks year for the year in review (`p_year`, January 1 to December 31, UTC, as the meter's year): what
 * they earned from minutes, the seconds paid in each of the seven zones (each paid workout's own `paid_s`, after the
 * caps, leaving out any taken back since), bolts survived and boars escaped (null while this database can't count
 * them), what they burned, and the five things they spent most on (never a secret item). The rider's own, or a
 * friend's under the meter's switches; null otherwise, or with no Hogbucks. Never a balance.
 */
create or replace function public.hogbucks_social_year(p_user uuid, p_year integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  y0 timestamptz;
  y1 timestamptz;
  zones jsonb;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_year is null or p_year not between 2026 and 2100 then
    raise exception 'Not a year.' using errcode = '22023';
  end if;
  if not public.hogbucks_social_sees(p_user) or not exists (select 1 from public.hogbucks_wallets w where w.user_id = p_user) then
    return null;
  end if;
  y0 := make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC');
  y1 := make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC');
  select jsonb_agg(coalesce(t.s, 0) order by g.i) into zones
    from generate_series(1, 7) g(i)
    left join (
      select z.i, round(sum(public.hogbucks_num(z.v)))::bigint as s
        from public.hogbucks_ledger l
        cross join lateral jsonb_array_elements(case when jsonb_typeof(l.detail -> 'paid_s') = 'array' then l.detail -> 'paid_s' else '[]'::jsonb end)
          with ordinality z(v, i)
        where l.user_id = p_user and l.kind = 'earn' and l.dated >= y0 and l.dated < y1
          and not public.hogbucks_taken_back(p_user, l.ref)
        group by z.i
    ) t on t.i = g.i;
  return jsonb_build_object(
    'year', p_year,
    'earned', public.hogbucks_social_earned(p_user, y0, y1),
    'zone_s', zones,
    'bolts', public.hogbucks_social_bolts(p_user, y0, y1),
    'boars', public.hogbucks_social_boars(p_user, y0, y1),
    'burned', public.hogbucks_social_burned(p_user, y0, y1),
    'buys', coalesce((
      select jsonb_agg(jsonb_build_object('item', b.item, 'n', b.n, 'spent', b.spent) order by b.spent desc, b.n desc, b.item)
        from (
          select l.detail ->> 'item' as item, count(*)::integer as n, -sum(l.amount::bigint) as spent
            from public.hogbucks_ledger l
            join public.hogbucks_prices p on p.item = l.detail ->> 'item'
            where l.user_id = p_user and l.kind = 'buy' and l.at >= y0 and l.at < y1 and not p.secret
            group by l.detail ->> 'item'
            order by spent desc, n desc, item
            limit 5
        ) b
    ), '[]'::jsonb)
  );
end $$;

-- A friend's profile ---------------------------------------------------------------------------

/**
 * What a profile shows beside the meter (hogbucks_card): the boars the rider has escaped, all time (null while this
 * database can't count them). The rider's own, or a friend's under the meter's switches; null otherwise.
 */
create or replace function public.hogbucks_social_card(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.hogbucks_social_sees(p_user) or not exists (select 1 from public.hogbucks_wallets w where w.user_id = p_user) then
    return null;
  end if;
  return jsonb_build_object('boars', public.hogbucks_social_boars(p_user, null, null));
end $$;

-- Who may call what ----------------------------------------------------------------------------

revoke execute on function public.hogbucks_social_arsonist() from public, anon, authenticated;
revoke execute on function public.hogbucks_social_sees(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_earned(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_burned(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_given(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_bolts(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_boars(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_social_boards(text) from public, anon;
revoke execute on function public.hogbucks_social_year(uuid, integer) from public, anon;
revoke execute on function public.hogbucks_social_card(uuid) from public, anon;
grant execute on function public.hogbucks_social_boards(text) to authenticated;
grant execute on function public.hogbucks_social_year(uuid, integer) to authenticated;
grant execute on function public.hogbucks_social_card(uuid) to authenticated;
