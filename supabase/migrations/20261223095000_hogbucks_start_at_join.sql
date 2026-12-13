-- Hogbucks count from the day the rider made their account (Ray, 13 December
-- 2026: "the app should count all hogbucks from the day of first joining
-- crankhog / creating their account"). Until now a rider's start was the later
-- of when Hogbucks began (hogbucks_config.epoch) and when their account was
-- made, so everyone who joined before 2.3.0 started from zero on its day.
-- - A wallet starts when the account was made, and every wallet already made
--   moves back to it (never forward). The earn pass reads the start from
--   hogbucks_me, so the apps already out pay every workout since the account on
--   their next pass, each once, under every check hogbucks_earn makes as before.
--   An FTP test since the account pays its jackpot once its ride is paid.
-- - The epoch keeps one job: the hungry hog never counts days from before
--   Hogbucks began. It counts from the latest paid workout, the start or the
--   epoch, whichever is latest, so nobody's hog wakes over a fortnight that
--   came before there were Hogbucks to keep it fed.
-- Run once over the schema; it can run again safely.

/** The rider's wallet, made the first time it's asked for, starting when their account was made. */
create or replace function public.hogbucks_wallet(p_user uuid) returns public.hogbucks_wallets
language plpgsql security definer set search_path = '' as $$
declare
  w public.hogbucks_wallets;
begin
  select * into w from public.hogbucks_wallets where user_id = p_user;
  if found then
    return w;
  end if;
  insert into public.hogbucks_wallets (user_id, started_at)
    select p_user, coalesce(u.created_at, now())
      from auth.users u where u.id = p_user
    on conflict (user_id) do nothing;
  select * into w from public.hogbucks_wallets where user_id = p_user;
  return w;
end $$;

-- every wallet already made starts when its account was made
update public.hogbucks_wallets w set started_at = u.created_at
  from auth.users u
  where u.id = w.user_id and u.created_at < w.started_at;

/**
 * The day the hungry hog counts from: the rider's latest paid workout, or their start when they have none, and never
 * a day before Hogbucks began.
 */
create or replace function public.hogbucks_last_workout(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce(
      (select max(l.dated) from public.hogbucks_ledger l
        where l.user_id = p_user and l.kind = 'earn' and not public.hogbucks_taken_back(p_user, l.ref)),
      (select w.started_at from public.hogbucks_wallets w where w.user_id = p_user)
    ),
    (select c.epoch from public.hogbucks_config c)
  )::date
$$;

revoke execute on function public.hogbucks_wallet(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_last_workout(uuid) from public, anon, authenticated;
