-- AI set up for you (supabase/functions/ai, provider `crankhog`; supabase/functions/billing): a rider who doesn't want
-- to make an AI account and paste a key pays CrankHog what the AI costs, through Paddle, and the `ai` function calls
-- Claude with CrankHog's own key. CrankHog itself stays free; this only runs the AI for them.
--   ai_plans           each rider's subscription as Paddle last told it (the billing function's webhook writes it)
--   billing_events     every Paddle event taken, so one delivered twice is taken once
--   billing_checkouts  the rider's latest checkout, handed out again while it's fresh (two tabs never make two)
--   ai_hosted_spend    what the AI cost each rider in each paid month (from the subscription's billing period), in
--                      millionths of a dollar: the allowance is counted against it (the `ai` function's
--                      AI_HOSTED_ALLOWANCE_USD and AI_HOSTED_CEILING_USD)
--   ai_hosted_holds    calls under way: each holds what it may cost before it goes (so calls at once can't run past
--                      the ceiling) and is settled at what Claude says it cost; one never settled keeps its hold
-- Only the functions (service_role) read or write any of it; the app learns its own plan through them.
-- Safe to run again (if not exists, or replace), as hosted may have run it before a fix, and over this file's first
-- version (in review, never run hosted), whose spend was by calendar month and whose functions it replaces.

-- That first version's spend table had no billing period, and its functions other arguments: never real data (hosted
-- never ran it), so they go
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ai_hosted_spend' and column_name = 'month') then
    drop table public.ai_hosted_spend;
  end if;
end $$;
drop function if exists public.ai_hosted_add(uuid, bigint, boolean);
drop function if exists public.ai_plan_set(uuid, text, timestamptz, text, text, text, timestamptz);
-- its return type changes as columns are added, which create or replace can't do
drop function if exists public.ai_hosted_state(uuid);

create table if not exists public.ai_plans (
  user_id          uuid        primary key references auth.users (id) on delete cascade,
  status           text        not null check (status in ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  period_start     timestamptz,
  period_end       timestamptz,
  -- when it went past due: a short grace on the small model from then, while Paddle tries the card again
  past_due_at      timestamptz,
  customer_id      text,
  subscription_id  text        unique,
  -- when the event behind this row happened: an older event arriving late never undoes a newer one
  event_at         timestamptz not null,
  updated_at       timestamptz not null default now()
);

create table if not exists public.billing_events (
  id           text        primary key,
  received_at  timestamptz not null default now()
);

create table if not exists public.billing_checkouts (
  user_id  uuid        primary key references auth.users (id) on delete cascade,
  txn      text        not null,
  url      text        not null,
  made_at  timestamptz not null default now()
);

create table if not exists public.ai_hosted_spend (
  user_id       uuid        not null references auth.users (id) on delete cascade,
  period_start  timestamptz not null,
  -- everything the period's calls cost (holds included until settled), and the part on the small model
  micro_usd     bigint      not null default 0,
  small_usd     bigint      not null default 0,
  calls         integer     not null default 0,
  primary key (user_id, period_start)
);

create table if not exists public.ai_hosted_holds (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users (id) on delete cascade,
  period_start  timestamptz not null,
  micro         bigint      not null,
  made_at       timestamptz not null default now()
);
create index if not exists ai_hosted_holds_user on public.ai_hosted_holds (user_id);

-- columns the first version's table lacked
alter table public.ai_plans add column if not exists period_start timestamptz;
alter table public.ai_plans add column if not exists past_due_at timestamptz;

alter table public.ai_plans enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_checkouts enable row level security;
alter table public.ai_hosted_spend enable row level security;
alter table public.ai_hosted_holds enable row level security;
revoke all on public.ai_plans from public, anon, authenticated;
revoke all on public.billing_events from public, anon, authenticated;
revoke all on public.billing_checkouts from public, anon, authenticated;
revoke all on public.ai_hosted_spend from public, anon, authenticated;
revoke all on public.ai_hosted_holds from public, anon, authenticated;

-- For the functions (service_role) -------------------------------------------------------------------------------

-- A Paddle subscription event for the rider. What became of it:
--   kept                the rider's plan is as it says now
--   duplicate           taken before (the same event id)
--   stale               older than what's kept
--   other-subscription  another subscription ending or pausing while the one in use is paid up: it changes nothing
--   no-user             no such rider (an account since deleted): the billing function cancels the subscription
--   bad                 not something this keeps
create or replace function public.ai_plan_set(
  p_user uuid, p_status text, p_period_start timestamptz, p_period_end timestamptz,
  p_customer text, p_subscription text, p_event text, p_event_at timestamptz
)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  kept public.ai_plans%rowtype;
  paid boolean := p_status in ('active', 'past_due');
begin
  if p_user is null or p_event is null or p_event_at is null or p_subscription is null
     or p_status is null or p_status not in ('active', 'trialing', 'past_due', 'paused', 'canceled') then
    return 'bad';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    return 'no-user';
  end if;
  insert into public.billing_events (id) values (p_event) on conflict (id) do nothing;
  if not found then
    return 'duplicate';
  end if;
  -- events a long time back are no longer needed to spot a repeat (Paddle retries for days, not months)
  delete from public.billing_events where received_at < now() - interval '90 days';
  select * into kept from public.ai_plans where user_id = p_user for update;
  if found then
    if kept.event_at > p_event_at then
      return 'stale';
    end if;
    if kept.subscription_id is not null and kept.subscription_id <> p_subscription
       and kept.status in ('active', 'past_due') and not paid then
      return 'other-subscription';
    end if;
  end if;
  -- another account's hold on this subscription (a rider who deleted their account and came back) goes first
  update public.ai_plans set subscription_id = null where subscription_id = p_subscription and user_id <> p_user;
  insert into public.ai_plans as p (user_id, status, period_start, period_end, past_due_at, customer_id, subscription_id, event_at, updated_at)
  values (p_user, p_status, p_period_start, p_period_end, case when p_status = 'past_due' then p_event_at end, p_customer, p_subscription, p_event_at, now())
  on conflict (user_id) do update set
    status = excluded.status,
    period_start = coalesce(excluded.period_start, p.period_start),
    period_end = coalesce(excluded.period_end, p.period_end),
    -- the grace counts from when it first went past due, not from each retry's event
    past_due_at = case when excluded.status <> 'past_due' then null when p.status = 'past_due' then coalesce(p.past_due_at, excluded.past_due_at) else excluded.past_due_at end,
    customer_id = coalesce(excluded.customer_id, p.customer_id),
    subscription_id = excluded.subscription_id,
    event_at = excluded.event_at,
    updated_at = now();
  return 'kept';
end $$;

-- Whose subscription this is, for an event whose own word on it can't be trusted or is missing.
create or replace function public.ai_plan_owner(p_subscription text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.ai_plans where subscription_id = p_subscription;
$$;

-- The rider's plan and the paid month's spend: whether CrankHog runs AI for them, and on which models.
--   active      paid up; past due too for three days while Paddle tries the card again
--   small_only  past due: the small model only, meanwhile
-- The month is the subscription's billing period (the calendar month where there's none). Never null: no plan is a
-- row of nothing.
create or replace function public.ai_hosted_state(p_user uuid)
returns table (
  active boolean, small_only boolean, status text, period_start timestamptz, period_end timestamptz,
  customer_id text, subscription_id text, micro_usd bigint, small_usd bigint
)
language sql stable security definer set search_path = '' as $$
  with plan as (
    select p.*, coalesce(p.period_start, date_trunc('month', now() at time zone 'utc') at time zone 'utc') as month
    from public.ai_plans p where p.user_id = p_user
  )
  select
    coalesce(plan.status = 'active' or (plan.status = 'past_due' and plan.past_due_at > now() - interval '3 days'), false),
    coalesce(plan.status = 'past_due', false),
    plan.status,
    plan.month,
    plan.period_end,
    plan.customer_id,
    plan.subscription_id,
    coalesce(s.micro_usd, 0),
    coalesce(s.small_usd, 0)
  from (select 1) as one
  left join plan on true
  left join public.ai_hosted_spend s on s.user_id = p_user and s.period_start = plan.month;
$$;

-- Holds `p_micro` (what the call may cost at most) on the rider's month before the call goes, if that stays within
-- `p_ceiling` and fewer than `p_max_holds` calls are under way. `reason`: ok (with the hold's id), busy, or over.
-- A hold more than ten minutes old is let go of here, its cost kept: a call that never settled is paid in full.
create or replace function public.ai_hosted_reserve(p_user uuid, p_period_start timestamptz, p_micro bigint, p_ceiling bigint, p_max_holds integer)
returns table (hold uuid, reason text, micro_usd bigint)
language plpgsql security definer set search_path = '' as $$
declare
  cur bigint;
  n integer;
  h uuid;
  cost bigint := greatest(coalesce(p_micro, 0), 0);
begin
  if p_user is null or p_period_start is null or p_ceiling is null then
    return query select null::uuid, 'over'::text, 0::bigint;
    return;
  end if;
  insert into public.ai_hosted_spend (user_id, period_start) values (p_user, p_period_start) on conflict do nothing;
  -- one at a time per rider and month, so calls at once each see the others' holds
  select s.micro_usd into cur from public.ai_hosted_spend s where s.user_id = p_user and s.period_start = p_period_start for update;
  delete from public.ai_hosted_holds where user_id = p_user and made_at < now() - interval '10 minutes';
  select count(*) into n from public.ai_hosted_holds where user_id = p_user;
  if n >= coalesce(p_max_holds, 1) then
    return query select null::uuid, 'busy'::text, cur;
    return;
  end if;
  if cur + cost > p_ceiling then
    return query select null::uuid, 'over'::text, cur;
    return;
  end if;
  update public.ai_hosted_spend s set micro_usd = s.micro_usd + cost, calls = s.calls + 1 where s.user_id = p_user and s.period_start = p_period_start;
  insert into public.ai_hosted_holds (user_id, period_start, micro) values (p_user, p_period_start, cost) returning id into h;
  -- months long gone go as it counts
  delete from public.ai_hosted_spend where user_id = p_user and ai_hosted_spend.period_start < p_period_start - interval '70 days';
  return query select h, 'ok'::text, cur + cost;
end $$;

-- A call done: its hold swapped for what it cost (`p_small`: on the small model). A hold already let go of keeps
-- its cost as it was.
create or replace function public.ai_hosted_settle(p_hold uuid, p_micro bigint, p_small boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  h public.ai_hosted_holds%rowtype;
  cost bigint := greatest(coalesce(p_micro, 0), 0);
begin
  delete from public.ai_hosted_holds where id = p_hold returning * into h;
  if not found then
    return;
  end if;
  update public.ai_hosted_spend s set
    micro_usd = greatest(s.micro_usd - h.micro + cost, 0),
    small_usd = s.small_usd + case when p_small then cost else 0 end
  where s.user_id = h.user_id and s.period_start = h.period_start;
end $$;

-- The rider's checkout from the last half hour, to hand out again rather than make another.
create or replace function public.billing_checkout_recent(p_user uuid)
returns table (txn text, url text)
language sql stable security definer set search_path = '' as $$
  select c.txn, c.url from public.billing_checkouts c where c.user_id = p_user and c.made_at > now() - interval '30 minutes';
$$;

create or replace function public.billing_checkout_put(p_user uuid, p_txn text, p_url text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.billing_checkouts (user_id, txn, url, made_at) values (p_user, p_txn, p_url, now())
  on conflict (user_id) do update set txn = excluded.txn, url = excluded.url, made_at = excluded.made_at;
$$;

revoke execute on function public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.ai_plan_owner(text) from public, anon, authenticated;
revoke execute on function public.ai_hosted_state(uuid) from public, anon, authenticated;
revoke execute on function public.ai_hosted_reserve(uuid, timestamptz, bigint, bigint, integer) from public, anon, authenticated;
revoke execute on function public.ai_hosted_settle(uuid, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.billing_checkout_recent(uuid) from public, anon, authenticated;
revoke execute on function public.billing_checkout_put(uuid, text, text) from public, anon, authenticated;

grant execute on function public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz) to service_role;
grant execute on function public.ai_plan_owner(text) to service_role;
grant execute on function public.ai_hosted_state(uuid) to service_role;
grant execute on function public.ai_hosted_reserve(uuid, timestamptz, bigint, bigint, integer) to service_role;
grant execute on function public.ai_hosted_settle(uuid, bigint, boolean) to service_role;
grant execute on function public.billing_checkout_recent(uuid) to service_role;
grant execute on function public.billing_checkout_put(uuid, text, text) to service_role;
