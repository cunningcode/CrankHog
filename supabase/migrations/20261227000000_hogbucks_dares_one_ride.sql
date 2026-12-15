-- Dares open after one ride in CrankHog (Ray, 15 December 2026: "dont make it a 1000 hogbuck cliff for the dares,
-- just make it a single ride in crankhog").
--
-- Both sides of a staked dare (the sender, and the rider, who stakes as much), a boar chase and a chip into the
-- thunderstorm needed 1,000 earned on the lifetime meter and an account a week old (*_hogbucks_dares.sql,
-- *_hogbucks_boars.sql). Now each needs one CrankHog ride the database has paid for: an `earn` row for a `db:rides`
-- record (a ride recorded here, or a FIT file imported into History) that was never taken back. Gifts and pranks were
-- never behind the bar and still aren't. The rest of the guard against made-up friends pooling Hogbucks stands: stakes
-- only from what may be wagered (never tips or the last 30 days' winnings), and 1,500 a UTC day at most taken from other
-- riders. Tips, bets, a crew's dues and hype trains keep their own bar (hogbucks_stake_problem, hogbucks_send).
--
-- hogbucks_me says `rode`, so the tray and the rider's app can say so before anything's sent. Every function here keeps
-- its name and arguments, so the chases and dares calling them are unchanged.

/** Whether a rider has a CrankHog ride the database paid for and never took back. */
create or replace function public.hogbucks_rode_here(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.hogbucks_ledger l
     where l.user_id = p_user and l.kind = 'earn' and l.ref like 'workout:db:rides:%'
       and not public.hogbucks_taken_back(p_user, l.ref))
$$;

/** Whether a rider meets the bar for staked dares, on either side: one CrankHog ride. */
create or replace function public.hogbucks_dare_bar(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.hogbucks_rode_here(p_user)
$$;

/** A sender may dare, start a chase or chip into the storm: one CrankHog ride. */
create or replace function public.hogbucks_dare_sender_ok(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.hogbucks_rode_here(p_user) then
    raise exception 'Dares open after your first ride in CrankHog.' using errcode = 'P0001';
  end if;
end $$;

-- hogbucks_dare_rider_ok (*_hogbucks_dares.sql) reads hogbucks_dare_bar, so the rider's side follows unchanged.

/** As in *_hogbucks_pet_growth.sql, and `rode`: whether the rider has a CrankHog ride paid (dares open with it). */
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
        and exists (select 1 from public.hogbucks_dares x where x.id::text = l.detail ->> 'dare' and x.status in ('pool', 'held', 'running'))),
    'pet_fed', (select coalesce(jsonb_object_agg(f.pet, f.fed), '{}'::jsonb) from public.hogbucks_pet_fed f where f.user_id = me and f.fed > 0),
    'rode', public.hogbucks_rode_here(me)
  );
end $$;

revoke execute on function public.hogbucks_rode_here(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_bar(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_dare_sender_ok(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_me(boolean) from public, anon;
grant execute on function public.hogbucks_me(boolean) to authenticated;
