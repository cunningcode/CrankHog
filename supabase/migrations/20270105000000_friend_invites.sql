-- Hogbucks for bringing a friend to CrankHog (Will's ask, December 2026).
-- - A rider sends their invite link (their friend code in it). Someone who makes an account and adds them by it within
--   14 days is already their recruit (profiles.referred_by, add_friend, *_community_profiles.sql).
-- - Once the two are friends and the new rider's first workout has been paid, both get Hogbucks, once: the inviter
--   `invite_pays`, the new rider `invited_pays` (hogbucks_config). Signing up pays nothing by itself, so an empty
--   account is worth nothing.
-- - Ten invites a rider can be paid for in 30 days; the rest wait their turn rather than being lost.
-- - Side earnings: in the piggy bank, never in the lifetime meter, and (like tips) not to be staked for 30 days, so
--   made-up accounts can't feed a bettor. What's owed is paid off first.
-- - Each side is paid when their own app asks (hogbucks_invites, after a sync), under their own lock, so nothing waits
--   on another rider's wallet.
-- Recruits from before this count too. Run once over the schema; it can run again safely.

alter table public.hogbucks_config add column if not exists invite_pays integer not null default 250 check (invite_pays >= 0);
alter table public.hogbucks_config add column if not exists invited_pays integer not null default 100 check (invited_pays >= 0);

create index if not exists profiles_referred_by on public.profiles (referred_by) where referred_by is not null;

/** Whether the rider has a paid workout that stands (none of its record deleted since). */
create or replace function public.hogbucks_has_trained(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hogbucks_ledger l
    where l.user_id = p_user and l.kind = 'earn' and l.amount > 0 and not public.hogbucks_taken_back(p_user, l.ref))
$$;

/**
 * This rider's invites, paid up to now: { joined, trained, earned, paid, invite_pays, invited_pays }. `joined` riders
 * came by their link and are friends, `trained` of those have a first workout, `earned` is all that invites have
 * brought in, `paid` what this call did.
 */
create or replace function public.hogbucks_invites() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.hogbucks_config;
  host uuid;
  r record;
  n integer;
  v_paid integer := 0;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into c from public.hogbucks_config;
  if not public.is_banned(me) then
    perform pg_advisory_xact_lock(hashtext('crankhog.hogbucks'), hashtext(me::text));
    perform public.hogbucks_wallet(me);
    -- the new rider's own
    select p.referred_by into host from public.profiles p where p.user_id = me;
    if host is not null and host <> me and c.invited_pays > 0 and public.are_friends(me, host) and public.hogbucks_has_trained(me) then
      insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref, detail)
        values (me, 'side', c.invited_pays, now(), 'invited', jsonb_build_object('friend', host))
        on conflict (user_id, ref) do nothing;
      if found then
        v_paid := v_paid + c.invited_pays;
        perform public.hogbucks_pay_owed(me, c.invited_pays, now(), 'invited');
      end if;
    end if;
    -- the inviter's
    select count(*) into n from public.hogbucks_ledger l
      where l.user_id = me and l.kind = 'side' and l.ref like 'invite:%' and l.at > now() - interval '30 days';
    for r in
      select p.user_id as friend from public.profiles p
        where p.referred_by = me and p.user_id <> me and c.invite_pays > 0
          and not exists (select 1 from public.hogbucks_ledger l where l.user_id = me and l.ref = 'invite:' || p.user_id)
          and not public.is_banned(p.user_id) and public.are_friends(me, p.user_id) and public.hogbucks_has_trained(p.user_id)
        order by p.user_id
        limit greatest(0, 10 - n)
    loop
      insert into public.hogbucks_ledger (user_id, kind, amount, dated, ref, detail)
        values (me, 'side', c.invite_pays, now(), 'invite:' || r.friend, jsonb_build_object('friend', r.friend))
        on conflict (user_id, ref) do nothing;
      if found then
        v_paid := v_paid + c.invite_pays;
        perform public.hogbucks_pay_owed(me, c.invite_pays, now(), 'invite:' || r.friend);
      end if;
    end loop;
  end if;
  return (
    select jsonb_build_object(
        'joined', count(*), 'trained', count(*) filter (where public.hogbucks_has_trained(p.user_id)),
        'earned', (select coalesce(sum(l.amount::bigint), 0) from public.hogbucks_ledger l where l.user_id = me and l.kind = 'side' and l.ref like 'invite:%'),
        'paid', v_paid, 'invite_pays', c.invite_pays, 'invited_pays', c.invited_pays)
      from public.profiles p where p.referred_by = me and p.user_id <> me and public.are_friends(me, p.user_id));
end $$;

/**
 * What a rider may stake: the piggy bank less the tips, wins and dare winnings, and now what invites brought, of the
 * last 30 days, never below zero. As *_hogbucks_watch.sql has it, with invites added.
 */
create or replace function public.hogbucks_wagerable(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select greatest(0, public.hogbucks_balance(p_user) - coalesce((select sum(l.amount::bigint) from public.hogbucks_ledger l
    where l.user_id = p_user and l.at > now() - interval '30 days'
      and (l.kind in ('tip', 'win', 'dare_won') or (l.kind = 'side' and (l.ref = 'invited' or l.ref like 'invite:%')))), 0))
$$;

revoke execute on function public.hogbucks_has_trained(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_wagerable(uuid) from public, anon, authenticated;
revoke execute on function public.hogbucks_invites() from public, anon;
grant execute on function public.hogbucks_invites() to authenticated;
