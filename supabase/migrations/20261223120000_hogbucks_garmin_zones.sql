-- Hogbucks by Garmin's heart-rate zones (December 2026, Ray's call: every heart-rate zone the way Garmin does it).
--
-- A workout paid for its seconds in the rider's seven Friel zones (by LTHR, 1 to 7 a minute). It now pays for its
-- seconds in Garmin's five, by percent of max heart rate (Zones 1 to 5 from 50, 60, 70, 80 and 90 %; under Zone 1 pays
-- as Zone 1), or by the edges the rider's own Garmin puts in its FIT files: Zone 1 1 a minute, Zone 2 2, Zone 3 3,
-- Zone 4 5 and Zone 5 7 (hogbucks_config.rates5). Rides without heart rate pay by Coggan power, its Zones 5 to 7 as
-- Zone 5.
--
-- - hogbucks_earn takes both payloads. A 2.3.0 app sends seven zones and its LTHR (p_lthr): paid exactly as before, at
--   `rates`, under Friel's ceiling and caps. A newer app sends five zones and p_max, the max heart rate it worked them
--   out from (120 to 230 bpm, anything else refused): no second pays above the zone the record's own max heart rate
--   reaches against p_max (90 % is Zone 5), or its max power against its FTP (Coggan's 5 to 7 as Zone 5), and Zone 2
--   at most with neither; Zone 5 at most an hour and at most half the workout's paid time, the rest paid as Zone 4.
--   The paid row says which (`detail.zones`, 5 or 7, with `paid_s` as long, and `max` or `lthr`). Everything else
--   (time paying once, twins, the start, the carry, what's owed, Garmin's credit and moves) is as
--   *_hogbucks_garmin.sql has it. What was paid stays paid: nothing pays again.
-- - A defaulted p_max added to the old function would make a second overload PostgREST can't choose between, so the
--   five-argument hogbucks_earn is dropped and the one six-argument function made, with the same grants; the old
--   named-argument calls resolve to it.
-- - Zone minutes between riders (a head to head, a bounty, hog of the week: hogbucks_measure) put every row on the
--   five-zone scale (hogbucks_zone_min_shared: 1, 2, 3, 5, 7, and a seven-zone row's Friel zones where they fall on
--   Garmin's, 2, 3, 5, 5, 6, 7, 7), so a rider still on 2.3.0 and one on a newer app compare fairly. A called shot,
--   a rider against their own call, keeps each row's own scale (hogbucks_zone_min: 1 to 7, or 1, 2, 3, 5, 7).
-- - The year in review's zones are five: a seven-zone row's 5a, 5b and 5c count as Zone 5.
-- - hogbucks_me returns `rates5` beside `rates`.
-- Run once over the schema; it can run again safely.

-- Hogbucks a minute in each of the five zones (`rates`, the seven zones', stays for 2.3.0 apps)
alter table public.hogbucks_config add column if not exists rates5 integer[] not null default '{1,2,3,5,7}' check (array_length(rates5, 1) = 5);
-- and every one of the five a number: a null would make a workout's pay null
alter table public.hogbucks_config drop constraint if exists hogbucks_config_rates5_numbers;
alter table public.hogbucks_config add constraint hogbucks_config_rates5_numbers check (array_position(rates5, null) is null and 0 <= all (rates5));

-- Five zones -----------------------------------------------------------------------------------------------------------

/** Garmin's zone (1–5) of a heart rate against a max heart rate: Zones 2 to 5 from 60, 70, 80 and 90 %, Zone 1 below. */
create or replace function public.hogbucks_hr_zone5(p_bpm numeric, p_max numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when p_bpm is null or p_max is null or p_max <= 0 then 0
    when p_bpm / p_max < 0.6 then 1 when p_bpm / p_max < 0.7 then 2 when p_bpm / p_max < 0.8 then 3
    when p_bpm / p_max < 0.9 then 4 else 5 end
$$;

/** Coggan's power zone of watts against an FTP as one of the five: Zones 1 to 4 as they are, 5 to 7 as Zone 5. */
create or replace function public.hogbucks_power_zone5(p_w numeric, p_ftp numeric) returns integer
language sql immutable set search_path = '' as $$
  select least(public.hogbucks_power_zone(p_w, p_ftp), 5)
$$;

/**
 * A paid workout's zone minutes: each zone's paid seconds (`detail.paid_s`, after the caps) times the rate it pays by
 * default, over 60: 1 to 7 for a seven-zone row (from 2.3.0 apps, Zone 3 counting three a minute, as the bets always
 * counted), 1, 2, 3, 5 and 7 for a five-zone one; never the rates as tuned. 0 with none.
 */
create or replace function public.hogbucks_zone_min(p_detail jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum(public.hogbucks_num(x.v) * case when n.len = 5 then (array[1, 2, 3, 5, 7])[x.i::integer] else x.i end), 0) / 60.0
    from (select case when jsonb_typeof(p_detail -> 'paid_s') = 'array' then p_detail -> 'paid_s' else '[]'::jsonb end as a) s
    cross join lateral (select jsonb_array_length(s.a) as len) n
    cross join lateral jsonb_array_elements(s.a) with ordinality x(v, i)
$$;

/**
 * Zone minutes for comparing riders (a head to head, a bounty, hog of the week: hogbucks_measure), every row on the
 * five-zone scale, so a minute counts the same whichever app paid it: a five-zone row as hogbucks_zone_min weighs it
 * (1, 2, 3, 5, 7), a seven-zone row (2.3.0's Friel zones) by where its zones fall on Garmin's. Friel's bands, as a share
 * of LTHR (Z1 under 81 %, Z2 81 to 89, Z3 90 to 93, Z4 94 to 99, Z5a 100 to 102, Z5b 103 to 106, Z5c over), sit at about
 * these shares of max heart rate with LTHR at 0.89 of max, about where it falls for most riders (Ray's 177 of 199):
 * Z1 under 72 % (mostly easy riding from 60 to 72: Garmin's Zone 2, 2), Z2 72 to 79 (Zone 3, 3), Z3 80 to 83 and Z4
 * 84 to 88 (Zone 4, 5), Z5a 89 to 91 (astride 90, between Zones 4 and 5: 6), Z5b and Z5c over 91 (Zone 5, 7).
 * A called shot keeps each row's own scale (hogbucks_zone_min): it's a rider against their own call, never another.
 */
create or replace function public.hogbucks_zone_min_shared(p_detail jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum(public.hogbucks_num(x.v) * case when n.len = 5 then (array[1, 2, 3, 5, 7])[x.i::integer]
                                                     else (array[2, 3, 5, 5, 6, 7, 7])[x.i::integer] end), 0) / 60.0
    from (select case when jsonb_typeof(p_detail -> 'paid_s') = 'array' then p_detail -> 'paid_s' else '[]'::jsonb end as a) s
    cross join lateral (select jsonb_array_length(s.a) as len) n
    cross join lateral jsonb_array_elements(s.a) with ordinality x(v, i)
    where n.len in (5, 7)
$$;

-- Paying ---------------------------------------------------------------------------------------------------------------

-- the five-argument function from *_hogbucks.sql and *_hogbucks_garmin.sql: a defaulted sixth argument beside it would be
-- an overload PostgREST can't pick between
drop function if exists public.hogbucks_earn(text, text, integer[], text, integer);

/**
 * As in *_hogbucks_garmin.sql, and it takes both payloads: five zones (Garmin's, by percent of max heart rate) with
 * `p_max`, the max heart rate the device worked them out from (120 to 230 bpm), paid at `rates5`; or seven (Friel's,
 * from 2.3.0 apps) with `p_lthr`, paid exactly as before. `p_kind` is the cloud record's kind ('db:rides',
 * 'db:activities' or 'db:garminActivities', paid from the server's garmin_activities row), `p_key` its key. Says what
 * it paid (and what of it went to what's owed), or why it paid nothing:
 * { paid, kept, ref } or { paid: 0, reason } with reason
 * 'paid' (already), 'before' (the start), 'early' (not over yet, by the database's clock), 'twin' (with the other's
 * ref), 'gone', 'simulated', 'empty' (no moving time), 'short' (under a minute) or 'long' (over 36 hours).
 */
create or replace function public.hogbucks_earn(p_kind text, p_key text, p_zone_s integer[], p_basis text default null, p_lthr integer default null,
                                                 p_max integer default null)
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
  -- five zones (Garmin's) or seven (Friel's, from 2.3.0 apps)
  nz integer;
  z numeric[];
  rates integer[];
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
  nz := array_length(p_zone_s, 1);
  if nz is null or nz not in (5, 7) then
    raise exception 'Five zones, please.' using errcode = '22023';
  end if;
  -- five zones hang on the max heart rate they were worked out from
  if nz = 5 and (p_max is null or p_max not between 120 and 230) then
    raise exception 'Not a max heart rate.' using errcode = '22023';
  end if;
  if p_basis is not null and p_basis !~ '^[a-z][a-z0-9-]{0,23}$' then
    raise exception 'Not a basis.' using errcode = '22023';
  end if;
  z := array_fill(0::numeric, array[nz]);
  for i in 1..nz loop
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
    for i in 1..nz loop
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
    for i in 1..nz loop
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
    -- five zones: its max heart rate as a share of the max the zones were worked out from (90 % is Zone 5)
    top := greatest(top, case when nz = 5 then public.hogbucks_hr_zone5(max_hr, p_max)
                              else public.hogbucks_hr_zone(max_hr, least(greatest(coalesce(p_lthr, 165), 100), 220)) end);
  end if;
  if coalesce(watts, 0) > 0 then
    -- an activity's power has no FTP with it: its normalized watts half again stand in for the hardest it went, up to
    -- seven zones' 5a, as before, and five zones' Zone 4 (Zone 5 is 5a and over: power with no FTP never reaches it on
    -- its own); five zones take Coggan's 5 to 7 as Zone 5
    top := greatest(top, case when ftp is null then (case when nz = 5 then 4 else 5 end) when nz = 5 then public.hogbucks_power_zone5(watts, ftp)
                              else public.hogbucks_power_zone(watts, ftp) end);
  end if;
  if top = 0 then
    top := 2;
  end if;
  for i in (top + 1)..nz loop
    if z[i] > 0 then
      adjusted := true;
      z[top] := z[top] + z[i];
      z[i] := 0;
    end if;
  end loop;
  if nz = 5 then
    -- what no body holds: Zone 5 (90 % of max and over) at most an hour, and at most half the workout's paid time;
    -- the rest pays as Zone 4
    if z[5] > 3600 then
      adjusted := true;
      z[4] := z[4] + z[5] - 3600;
      z[5] := 3600;
    end if;
    excess := z[5] - 0.5 * total;
    if excess > 0 then
      adjusted := true;
      z[5] := z[5] - excess;
      z[4] := z[4] + excess;
    end if;
  else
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
  end if;

  rates := case when nz = 5 then c.rates5 else c.rates end;
  for i in 1..nz loop
    milli := milli + z[i] * rates[i] * 1000 / 60;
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
        'zones', nz, 'lthr', case when nz = 7 then p_lthr end, 'max', case when nz = 5 then p_max end,
        'rates', to_jsonb(rates), 'adjusted', adjusted, 'snap', snap, 'credit', credit));
  withheld := public.hogbucks_pay_owed(me, paid, started, v_ref);
  perform public.hogbucks_unfeed_hog(me, started);
  return jsonb_build_object('paid', paid, 'kept', paid - withheld, 'ref', v_ref, 'adjusted', adjusted);
end $$;

-- What the bets measure ------------------------------------------------------------------------------------------------

/**
 * As in *_hogbucks_bets.sql, but zone minutes are on the five-zone scale whichever app paid the row
 * (hogbucks_zone_min_shared: a five-zone row 1, 2, 3, 5, 7; a seven-zone row 2, 3, 5, 5, 6, 7, 7), so riders on 2.3.0
 * and on a newer app compare fairly in a head to head, a bounty and hog of the week.
 *
 * One rider's measure over [p_from, p_to), from their paid workouts that still stand (a deleted workout's taken back):
 * zone minutes (each zone's paid seconds times its weight, over 60), days trained (UTC days with 10 paid minutes or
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
           public.hogbucks_zone_min_shared(l.detail) as zone_min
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

/**
 * As in *_hogbucks_bets.sql, but a called shot's zone minutes weigh each zone as hogbucks_measure does
 * (hogbucks_zone_min: a five-zone row's Zone 4 counts 5 and Zone 5 counts 7).
 *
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
        got := public.hogbucks_zone_min(ride.detail);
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

-- The year in review and the piggy bank --------------------------------------------------------------------------------

/**
 * As in *_hogbucks_social.sql, but the zones are Garmin's five: a seven-zone row (from 2.3.0 apps) counts its Zones
 * 5a, 5b and 5c as Zone 5, the rest as they are.
 *
 * A rider's Hogbucks year for the year in review (`p_year`, January 1 to December 31, UTC, as the meter's year): what
 * they earned from minutes, the seconds paid in each of the five zones (each paid workout's own `paid_s`, after the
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
    from generate_series(1, 5) g(i)
    left join (
      select least(z.i, 5) as i, round(sum(public.hogbucks_num(z.v)))::bigint as s
        from public.hogbucks_ledger l
        cross join lateral jsonb_array_elements(case when jsonb_typeof(l.detail -> 'paid_s') = 'array' then l.detail -> 'paid_s' else '[]'::jsonb end)
          with ordinality z(v, i)
        where l.user_id = p_user and l.kind = 'earn' and l.dated >= y0 and l.dated < y1
          and not public.hogbucks_taken_back(p_user, l.ref)
        group by least(z.i, 5)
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

/**
 * As in *_hogbucks_dares.sql, and `rates5`: what a minute in each of the five zones pays (`rates` stays, the seven
 * zones' rates, for 2.3.0 apps).
 *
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
    'rates5', to_jsonb(c.rates5),
    'ftp_per_watt', c.ftp_per_watt,
    'held', (select coalesce(sum(-l.amount::bigint), 0) from public.hogbucks_ledger l
      where l.user_id = me and l.kind in ('stake', 'pool')
        and exists (select 1 from public.hogbucks_dares x where x.id::text = l.detail ->> 'dare' and x.status in ('pool', 'held', 'running')))
  );
end $$;

-- Who may call what ----------------------------------------------------------------------------------------------------

revoke execute on function public.hogbucks_hr_zone5(numeric, numeric) from public, anon, authenticated;
revoke execute on function public.hogbucks_power_zone5(numeric, numeric) from public, anon, authenticated;
revoke execute on function public.hogbucks_zone_min(jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_zone_min_shared(jsonb) from public, anon, authenticated;
revoke execute on function public.hogbucks_measure(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.hogbucks_earn(text, text, integer[], text, integer, integer) from public, anon;
revoke execute on function public.hogbucks_settle(uuid) from public, anon;
revoke execute on function public.hogbucks_social_year(uuid, integer) from public, anon;
revoke execute on function public.hogbucks_me(boolean) from public, anon;
grant execute on function public.hogbucks_earn(text, text, integer[], text, integer, integer) to authenticated;
grant execute on function public.hogbucks_settle(uuid) to authenticated;
grant execute on function public.hogbucks_social_year(uuid, integer) to authenticated;
grant execute on function public.hogbucks_me(boolean) to authenticated;
