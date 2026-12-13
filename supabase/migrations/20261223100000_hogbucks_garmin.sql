-- Hogbucks from Garmin Connect, and no workout paying twice (December 2026, Ray's call).
--
-- Garmin's rows sync as their own record kind (db:garminActivities, keys garmin-<activityId>) and take the place of
-- intervals.icu's copy of the same activity (that copy is marked deleted). Before this, the earn paid only db:rides
-- and db:activities, so a rider on Garmin Connect earned nothing for an outdoor workout.
--
-- - A Garmin row pays like any workout, but from what CrankHog's server kept of it (garmin_activities, written by the
--   webhook from Garmin's own push), never the rider's copy: its start, its moving time (else its duration), its
--   heart rate and its power. The rider's synced row must still stand (a CrankHog ride or a FIT file of the same
--   activity takes its place on the devices, and then it never pays). A multisport's parent never pays; its legs do.
--   What it paid is credited "Garmin <device>" (detail.credit), as Garmin's brand rules ask.
-- - Time pays once across every kind: the overlap check reads every standing earn row's span, whatever its kind, so a
--   Garmin row and an intervals.icu copy (or a CrankHog ride, or a FIT file) of the same time are twins, the second
--   refused while the first stands.
-- - The swap: when intervals.icu's copy that was paid is marked deleted because Garmin's row took its place (a Garmin
--   activity on the server, not a multisport's parent, covering more than half of the paid time, whose synced row
--   isn't deleted, with no payment of its own), its payment moves to the Garmin row (hogbucks_moves) instead of being
--   taken back: the Garmin row counts as paid, nothing is clawed back or paid again, and deleting the Garmin row
--   later (disconnecting, or a CrankHog ride turning up) takes it back as its own.
-- - Disconnecting deletes the Garmin rows (garmin_drop_activities) and takes back what they paid, moved payments
--   too; the intervals.icu copies a full sync brings back then pay again under their next ref (…#2), paying off
--   first what the take-back left owed. Net: one payment a workout.
-- Run once over the schema; it can run again safely.

-- An intervals.icu payment Garmin's row took over: from its earn row's ref to the Garmin row's base ref.
create table if not exists public.hogbucks_moves (
  user_id  uuid        not null references auth.users (id) on delete cascade,
  from_ref text        not null check (char_length(from_ref) between 1 and 1200),
  to_ref   text        not null check (char_length(to_ref) between 1 and 1200),
  credit   text        check (char_length(credit) <= 120),
  at       timestamptz not null default now(),
  primary key (user_id, from_ref)
);
create index if not exists hogbucks_moves_to on public.hogbucks_moves (user_id, to_ref);
alter table public.hogbucks_moves enable row level security;
revoke all on public.hogbucks_moves from public, anon, authenticated;

/** "Garmin Forerunner 965", or "Garmin": a Garmin device credited as core/sport/garmin-activity.ts garminCredit does. */
create or replace function public.hogbucks_garmin_credit(p_device text) returns text
language sql immutable set search_path = '' as $$
  select case
    when nullif(btrim(p_device), '') is null or btrim(p_device) ~* '^unknown$' then 'Garmin'
    when btrim(p_device) ~* '^garmin([^a-z0-9]|$)' then btrim('Garmin ' || regexp_replace(btrim(p_device), '^garmin\s*', '', 'i'))
    else 'Garmin ' || left(btrim(p_device), 100)
  end
$$;

/** Whether a paid earn row's payment moved to a Garmin row. */
create or replace function public.hogbucks_moved(p_user uuid, p_ref text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hogbucks_moves m where m.user_id = p_user and m.from_ref = p_ref)
$$;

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
    select l.id, l.at, l.kind, l.amount, l.earned, l.dated, l.ref,
           -- a payment Garmin's row took over says so: its workout and Garmin's credit
           case when m.to_ref is null then l.detail
             else coalesce(l.detail, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('moved', m.to_ref, 'credit', m.credit)) end
      from public.hogbucks_ledger l
      left join public.hogbucks_moves m on m.user_id = l.user_id and m.from_ref = l.ref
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
      group by split_part(l.ref, '#', 1)
    union all
    -- a Garmin row whose payment came over from intervals.icu's copy counts as paid while that payment stands
    select m.to_ref, case when bool_or(not public.hogbucks_taken_back(me, m.from_ref)) then 'paid' else 'back' end
      from public.hogbucks_moves m join public.hogbucks_ledger l on l.user_id = m.user_id and l.ref = m.from_ref
      where m.user_id = me and l.dated >= p_since
      group by m.to_ref;
end $$;


/**
 * Pays a workout for its seconds in each of the seven zones. `p_kind` is the cloud record's kind ('db:rides',
 * 'db:activities' or 'db:garminActivities', paid from the server's garmin_activities row), `p_key` its key, `p_lthr` the LTHR the device worked the zones out with. Says what it paid (and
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
  g jsonb;
  g_start timestamptz;
  credit text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_kind not in ('db:rides', 'db:activities', 'db:garminActivities') or p_key is null or char_length(p_key) not between 1 and 200 or position('#' in p_key) > 0 then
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
  if exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.kind = 'earn' and split_part(l.ref, '#', 1) = base_ref and not public.hogbucks_taken_back(me, l.ref) and not public.hogbucks_moved(me, l.ref))
     -- or intervals.icu's copy's payment moved here when this Garmin row took its place
     or exists (select 1 from public.hogbucks_moves m where m.user_id = me and m.to_ref = base_ref and not public.hogbucks_taken_back(me, m.from_ref)) then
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
  -- a Garmin row as an activity (what older builds put up) never pays: only as Garmin's own kind, from the server
  if p_kind = 'db:activities' and p_key like 'garmin-%' then
    return jsonb_build_object('paid', 0, 'reason', 'gone', 'ref', base_ref);
  end if;
  if p_kind = 'db:garminActivities' then
    -- what Garmin itself pushed, kept by CrankHog's server, never the rider's copy
    select a.data, a.started_at into g, g_start from public.garmin_activities a
      where a.user_id = me and p_key = 'garmin-' || a.activity_id;
    if g is null or coalesce(g ->> 'parent', 'false') = 'true' then
      return jsonb_build_object('paid', 0, 'reason', 'gone', 'ref', base_ref);
    end if;
    start_ms := extract(epoch from g_start) * 1000;
    moving := coalesce(public.hogbucks_num(g -> 'movingS'), public.hogbucks_num(g -> 'durationS'));
    -- the numbers the zones are bounded by, from Garmin's push; what the rider set (its group, indoor) from their row
    rec := (rec - 'maxHr' - 'avgHr' - 'npW' - 'avgW' - 'maxPower')
      || jsonb_strip_nulls(jsonb_build_object('maxHr', g -> 'maxHr', 'avgHr', g -> 'avgHr', 'npW', g -> 'npW', 'avgW', g -> 'avgW'));
    if coalesce(g ->> 'type', '') ~ '(INDOOR|VIRTUAL|TREADMILL|LAP_SWIMMING)' then
      rec := rec || '{"indoor": true}'::jsonb;
    end if;
    credit := public.hogbucks_garmin_credit(g ->> 'device');
  else
    start_ms := public.hogbucks_num(rec -> 'startedAt');
    moving := public.hogbucks_num(rec -> 'movingS');
  end if;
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
    -- every kind: a Garmin row, intervals.icu's copy, a FIT file and a CrankHog ride of the same time are twins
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
    'outdoor', case when p_kind <> 'db:rides' then coalesce(rec ->> 'indoor', 'true') = 'false' end,
    'p1200', round(p1200),
    'max_w', round(max_w),
    'kj', round(kj),
    'avg_hr', case when public.hogbucks_num(rec -> 'avgHr') > 0 then round(least(public.hogbucks_num(rec -> 'avgHr'), 250)) end,
    'avg_w', case when p_kind <> 'db:rides' and public.hogbucks_num(rec -> 'avgW') > 0 then round(least(public.hogbucks_num(rec -> 'avgW'), 600)) end));
  carry := w.carry_milli + floor(milli)::integer;
  paid := carry / 1000;
  update public.hogbucks_wallets set carry_milli = carry % 1000 where user_id = me;
  insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, span, ref, detail)
    values (me, 'earn', paid, true, started, tstzrange(started, ending), v_ref,
      jsonb_build_object('zone_s', to_jsonb(p_zone_s), 'paid_s', to_jsonb(array(select round(x) from unnest(z) x)), 'basis', p_basis,
        'lthr', p_lthr, 'rates', to_jsonb(c.rates), 'adjusted', adjusted, 'snap', snap, 'credit', credit));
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
  target text;
  target_credit text;
begin
  perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(p_user::text));
  for e in
    select * from public.hogbucks_ledger l
      where l.user_id = p_user and l.amount > 0
        and ((l.kind = 'earn' and split_part(l.ref, '#', 1) = 'workout:' || p_kind || ':' || p_key and not public.hogbucks_moved(p_user, l.ref))
          -- a payment that moved here from intervals.icu's copy goes with this Garmin row
          or (l.kind = 'earn' and exists (select 1 from public.hogbucks_moves m where m.user_id = p_user and m.from_ref = l.ref and m.to_ref = 'workout:' || p_kind || ':' || p_key))
          or (p_kind = 'db:rides' and l.kind = 'ftp' and l.detail ->> 'ride' = p_key))
        and not public.hogbucks_taken_back(p_user, l.ref)
  loop
    -- the swap: intervals.icu's copy deleted because Garmin's row of the same activity took its place. The payment
    -- moves to the Garmin row (one Garmin pushed to the server, not a multisport's parent, covering over half the paid
    -- time, whose synced row isn't deleted, paid nothing of its own and took no other payment), never back and again
    target := null;
    if p_kind = 'db:activities' and e.kind = 'earn' and e.span is not null and split_part(e.ref, '#', 1) = 'workout:db:activities:' || p_key then
      select 'workout:db:garminActivities:garmin-' || a.activity_id, public.hogbucks_garmin_credit(a.data ->> 'device')
        into target, target_credit
        from public.garmin_activities a
        where a.user_id = p_user and coalesce(a.data ->> 'parent', 'false') <> 'true'
          and extract(epoch from (
                least(upper(e.span), a.started_at + make_interval(secs => coalesce(public.hogbucks_num(a.data -> 'movingS'), public.hogbucks_num(a.data -> 'durationS'), 0)))
                - greatest(lower(e.span), a.started_at))) > 0.5 * extract(epoch from (upper(e.span) - lower(e.span)))
          and not exists (select 1 from public.records r where r.user_id = p_user and r.scope = 'data' and r.kind = 'db:garminActivities' and r.key = 'garmin-' || a.activity_id and r.deleted)
          and not exists (select 1 from public.hogbucks_ledger o where o.user_id = p_user and o.kind = 'earn' and split_part(o.ref, '#', 1) = 'workout:db:garminActivities:garmin-' || a.activity_id and not public.hogbucks_taken_back(p_user, o.ref))
          and not exists (select 1 from public.hogbucks_moves o where o.user_id = p_user and o.to_ref = 'workout:db:garminActivities:garmin-' || a.activity_id and not public.hogbucks_taken_back(p_user, o.from_ref))
        order by abs(extract(epoch from (a.started_at - lower(e.span))))
        limit 1;
    end if;
    if target is not null then
      insert into public.hogbucks_moves (user_id, from_ref, to_ref, credit) values (p_user, e.ref, target, target_credit)
        on conflict (user_id, from_ref) do nothing;
      continue;
    end if;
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
  for each row when (new.deleted and not old.deleted and new.kind in ('db:rides', 'db:activities', 'db:garminActivities'))
  execute function public.hogbucks_records_after_delete();

revoke execute on function public.hogbucks_garmin_credit(text) from public, anon, authenticated;
revoke execute on function public.hogbucks_moved(uuid, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_clawback(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hogbucks_records_after_delete() from public, anon, authenticated;
revoke execute on function public.hogbucks_ledger_page(bigint, integer) from public, anon;
revoke execute on function public.hogbucks_paid_refs(timestamptz) from public, anon;
revoke execute on function public.hogbucks_earn(text, text, integer[], text, integer) from public, anon;
grant execute on function public.hogbucks_ledger_page(bigint, integer) to authenticated;
grant execute on function public.hogbucks_paid_refs(timestamptz) to authenticated;
grant execute on function public.hogbucks_earn(text, text, integer[], text, integer) to authenticated;
