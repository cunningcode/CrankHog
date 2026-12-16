-- AI set up for you, three plans (supabase/functions/billing, supabase/functions/ai; after *_ai_hosted.sql):
-- Standard, Plus and Max, each by the month or the year, at cost: a month's AI is what the payment brought in once
-- Paddle's fee and the tax are taken, never more than the plan's price less the fee (the ai function's planMicro).
-- Each Paddle price says which it is in its custom data (`crankhog`: standard, plus or max; `cycle`: month, year or
-- extra), and the plan is kept with the subscription.
--   ai_plans          gains the plan, its cycle and its price, and when a cancellation or pause set in Paddle ends it
--   ai_hosted_month   a yearly plan's AI runs a month at a time, from the day it started; spend and holds are counted
--                     against that month (ai_hosted_state's period_start), as a monthly plan's are against its period
--   ai_hosted_paid    what each subscription payment brought in (Paddle's earnings), by billing period: a month's AI is
--                     no more than that (a discount, a price set for a country, or tax taking a bigger fee)
--   ai_hosted_extras  extra months bought (one-time purchases at the plan's monthly price), one row per Paddle
--                     transaction, so one delivered twice adds once, credited at what they brought in
--   ai_hosted_bank    what's left of them: it keeps from month to month and is used only once the month's own AI is
--                     (a call's hold takes from the month first, the bank after; settling gives back to the bank first)
--   billing_checkouts gains the price a checkout is for
-- A refund or chargeback Paddle approves takes its share back, once per adjustment (ai_hosted_refund).
-- Hosted never ran *_ai_hosted.sql before this (nothing real is in it), so its functions are replaced here, and their
-- arguments and columns change. Run it after that one. Running that one again afterwards fails (its functions' return
-- types differ) and, as one script, changes nothing. This one is safe to run again (if not exists, or replace).

alter table public.ai_plans add column if not exists plan text;
alter table public.ai_plans add column if not exists cycle text;
-- the price in cents (US dollars, as every price is set in Paddle)
alter table public.ai_plans add column if not exists price_cents integer;
-- a cancellation or pause set to take effect (Paddle's scheduled_change): nothing's sold that would outlast it
alter table public.ai_plans add column if not exists ends_at timestamptz;

-- the part of a hold taken from the bank (the rest is on the month)
alter table public.ai_hosted_holds add column if not exists bank bigint not null default 0;

create table if not exists public.ai_hosted_paid (
  txn              text        primary key,
  subscription_id  text        not null,
  -- the billing period it paid for (a year's for a yearly plan)
  period_start     timestamptz not null,
  micro_usd        bigint      not null check (micro_usd >= 0),
  -- refunded or charged back since
  taken_micro      bigint      not null default 0,
  -- what the rider paid, tax and all, in the transaction's currency: a partial refund's share is reckoned against it
  total_cents      bigint,
  currency         text,
  paid_at          timestamptz not null default now()
);
create index if not exists ai_hosted_paid_period on public.ai_hosted_paid (subscription_id, period_start);

create table if not exists public.ai_hosted_extras (
  txn          text        primary key,
  user_id      uuid        not null references auth.users (id) on delete cascade,
  micro_usd    bigint      not null check (micro_usd > 0),
  taken_micro  bigint      not null default 0,
  total_cents  bigint,
  currency     text,
  bought_at    timestamptz not null default now()
);
create index if not exists ai_hosted_extras_user on public.ai_hosted_extras (user_id);

create table if not exists public.ai_hosted_bank (
  user_id     uuid    primary key references auth.users (id) on delete cascade,
  micro_usd   bigint  not null default 0 check (micro_usd >= 0),
  -- a month of the plan's extra AI as last bought, so the app can say how many months are in the bank
  unit_micro  bigint
);

-- columns this file's drafts' tables lacked (never on hosted; a local stack may have them)
alter table public.ai_hosted_extras add column if not exists taken_micro bigint not null default 0;
alter table public.ai_hosted_extras add column if not exists total_cents bigint;
alter table public.ai_hosted_extras add column if not exists currency text;
alter table public.ai_hosted_bank add column if not exists unit_micro bigint;

alter table public.ai_hosted_paid enable row level security;
alter table public.ai_hosted_extras enable row level security;
alter table public.ai_hosted_bank enable row level security;
revoke all on public.ai_hosted_paid from public, anon, authenticated;
revoke all on public.ai_hosted_extras from public, anon, authenticated;
revoke all on public.ai_hosted_bank from public, anon, authenticated;

-- the price a checkout is for: one for another plan isn't handed out again
alter table public.billing_checkouts add column if not exists price_id text;

-- *_ai_hosted.sql's, and this file's drafts' (never on hosted), whose arguments or columns differ
drop function if exists public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz);
drop function if exists public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz, text, text, integer);
drop function if exists public.ai_hosted_extra_add(uuid, text, bigint);
drop function if exists public.billing_checkout_recent(uuid);
drop function if exists public.billing_checkout_put(uuid, text, text);
drop function if exists public.ai_hosted_state(uuid);
drop function if exists public.ai_hosted_reserve(uuid, timestamptz, bigint, bigint, integer);

-- A Paddle subscription event for the rider, with the plan its price names (null where it isn't one of CrankHog's:
-- untagged, another currency, a one-time price) and when a scheduled cancellation or pause ends it. What became of it:
--   kept                the rider's plan is as it says now
--   duplicate           taken before (the same event id)
--   stale               older than what's kept
--   other-subscription  another subscription ending or pausing while the one in use is paid up: it changes nothing
--   unknown-price       a new subscription, paid, for a price that isn't one of CrankHog's plans: it turns nothing on
--                       (the billing function logs it; the subscription is Ray's to look into)
--   second-subscription a new subscription, paid, while another is kept paid up or past due: the kept one stays (the
--                       billing function cancels the new one and logs it for Ray)
-- The refusals (stale, other-subscription, unknown-price, second-subscription) don't take up the event, so Paddle can
-- send it again once something's fixed (a price's tags, say) and it's taken then.
--   no-user             no such rider (an account since deleted): the billing function cancels the subscription
--   bad                 not something this keeps
-- A new subscription takes its own plan, never a kept one's; the same subscription keeps its plan where an event
-- doesn't name one.
create or replace function public.ai_plan_set(
  p_user uuid, p_status text, p_period_start timestamptz, p_period_end timestamptz,
  p_customer text, p_subscription text, p_event text, p_event_at timestamptz,
  p_plan text, p_cycle text, p_price_cents integer, p_ends_at timestamptz
)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  kept public.ai_plans%rowtype;
  had boolean;
  fresh boolean;
  paid boolean := p_status in ('active', 'past_due');
  known boolean := p_plan in ('standard', 'plus', 'max') and p_cycle in ('month', 'year') and coalesce(p_price_cents, 0) > 0;
begin
  if p_user is null or p_event is null or p_event_at is null or p_subscription is null
     or p_status is null or p_status not in ('active', 'trialing', 'past_due', 'paused', 'canceled') then
    return 'bad';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    return 'no-user';
  end if;
  select * into kept from public.ai_plans where user_id = p_user for update;
  had := found;
  if had then
    if kept.event_at > p_event_at then
      return 'stale';
    end if;
    if kept.subscription_id is not null and kept.subscription_id <> p_subscription
       and kept.status in ('active', 'past_due') and not paid then
      return 'other-subscription';
    end if;
  end if;
  fresh := not had or kept.subscription_id is distinct from p_subscription;
  if fresh and p_status in ('active', 'past_due', 'trialing') then
    if not known then
      return 'unknown-price';
    end if;
    if had and kept.subscription_id is not null and kept.status in ('active', 'past_due') then
      return 'second-subscription';
    end if;
  end if;
  insert into public.billing_events (id) values (p_event) on conflict (id) do nothing;
  if not found then
    return 'duplicate';
  end if;
  -- events a long time back are no longer needed to spot a repeat (Paddle retries for days, not months)
  delete from public.billing_events where received_at < now() - interval '90 days';
  -- another account's hold on this subscription (a rider who deleted their account and came back) goes first
  update public.ai_plans set subscription_id = null where subscription_id = p_subscription and user_id <> p_user;
  insert into public.ai_plans as p (user_id, status, period_start, period_end, past_due_at, customer_id, subscription_id, event_at, updated_at, plan, cycle, price_cents, ends_at)
  values (
    p_user, p_status, p_period_start, p_period_end, case when p_status = 'past_due' then p_event_at end, p_customer, p_subscription, p_event_at, now(),
    case when known then p_plan end, case when known then p_cycle end, case when known then p_price_cents end, p_ends_at
  )
  on conflict (user_id) do update set
    status = excluded.status,
    period_start = coalesce(excluded.period_start, p.period_start),
    period_end = coalesce(excluded.period_end, p.period_end),
    -- the grace counts from when it first went past due, not from each retry's event
    past_due_at = case when excluded.status <> 'past_due' then null when p.status = 'past_due' then coalesce(p.past_due_at, excluded.past_due_at) else excluded.past_due_at end,
    customer_id = coalesce(excluded.customer_id, p.customer_id),
    subscription_id = excluded.subscription_id,
    event_at = excluded.event_at,
    updated_at = now(),
    plan = case when fresh then excluded.plan else coalesce(excluded.plan, p.plan) end,
    cycle = case when fresh then excluded.cycle else coalesce(excluded.cycle, p.cycle) end,
    price_cents = case when fresh then excluded.price_cents else coalesce(excluded.price_cents, p.price_cents) end,
    ends_at = excluded.ends_at;
  return 'kept';
end $$;

-- The month of a plan that `p_at` falls in. A monthly plan's is its billing period. A yearly plan's is one of the
-- period's twelve months, counted in UTC from its start (Jan 31 + 1 month is Feb 28, as Postgres adds months), the
-- twelfth running to the period's end. With no period, the calendar month.
create or replace function public.ai_hosted_month(p_start timestamptz, p_end timestamptz, p_cycle text, p_at timestamptz)
returns table (month_start timestamptz, month_end timestamptz)
language plpgsql stable set search_path = '' as $$
declare
  n integer := 0;
  s timestamp := p_start at time zone 'utc';
  a timestamp := p_at at time zone 'utc';
begin
  if p_start is null then
    month_start := date_trunc('month', a) at time zone 'utc';
    month_end := (date_trunc('month', a) + interval '1 month') at time zone 'utc';
  elsif p_cycle = 'year' then
    while n < 11 and s + make_interval(months => n + 1) <= a loop
      n := n + 1;
    end loop;
    month_start := (s + make_interval(months => n)) at time zone 'utc';
    month_end := case when n = 11 and p_end is not null then p_end else (s + make_interval(months => n + 1)) at time zone 'utc' end;
  else
    month_start := p_start;
    month_end := coalesce(p_end, (s + interval '1 month') at time zone 'utc');
  end if;
  return next;
end $$;

-- The rider's plan, this month's spend and what's in the bank: whether CrankHog runs AI for them, and on which models.
--   active      paid up; past due too for three days while Paddle tries the card again
--   small_only  past due: the small model only, meanwhile
--   period_start, period_end  this month of the plan (see ai_hosted_month): spend and holds are counted against it
--   plan, cycle, price_cents  the plan as Paddle last told it (null from before plans: the ai function takes the
--                             cheapest)
--   paid_usd    what this billing period's payments brought in, refunds taken off, or null before Paddle says
--   ends_at     when a cancellation or pause set in Paddle ends it, or null
--   bank_usd    extra months bought and not used yet, in millionths of a dollar; bank_unit one month of them
-- Never null: no plan is a row of nothing (and the bank, which outlasts a plan).
create or replace function public.ai_hosted_state(p_user uuid)
returns table (
  active boolean, small_only boolean, status text, period_start timestamptz, period_end timestamptz,
  customer_id text, subscription_id text, micro_usd bigint, small_usd bigint,
  plan text, cycle text, price_cents integer, paid_usd bigint, ends_at timestamptz, bank_usd bigint, bank_unit bigint
)
language sql stable security definer set search_path = '' as $$
  with plan as (
    select p.*, m.month_start, m.month_end
    from public.ai_plans p
    cross join lateral public.ai_hosted_month(p.period_start, p.period_end, p.cycle, now()) m
    where p.user_id = p_user
  )
  select
    coalesce(plan.status = 'active' or (plan.status = 'past_due' and plan.past_due_at > now() - interval '3 days'), false),
    coalesce(plan.status = 'past_due', false),
    plan.status,
    plan.month_start,
    plan.month_end,
    plan.customer_id,
    plan.subscription_id,
    coalesce(s.micro_usd, 0),
    coalesce(s.small_usd, 0),
    plan.plan,
    plan.cycle,
    plan.price_cents,
    (select sum(x.micro_usd - x.taken_micro) from public.ai_hosted_paid x where x.subscription_id = plan.subscription_id and x.period_start = plan.period_start)::bigint,
    plan.ends_at,
    coalesce(b.micro_usd, 0),
    b.unit_micro
  from (select 1) as one
  left join plan on true
  left join public.ai_hosted_spend s on s.user_id = p_user and s.period_start = plan.month_start
  left join public.ai_hosted_bank b on b.user_id = p_user;
$$;

-- Holds `p_micro` (what the call may cost at most) before the call goes: on the month as far as `p_month_ceiling`
-- allows, the rest from the bank, if there's that much in it, and fewer than `p_max_holds` calls are under way.
-- `reason`: ok (with the hold's id), busy, or over; `micro_usd` the month's spend and `bank_usd` the bank after.
-- A hold more than ten minutes old is let go of here, its cost kept: a call that never settled is paid in full.
create or replace function public.ai_hosted_reserve(p_user uuid, p_period_start timestamptz, p_micro bigint, p_month_ceiling bigint, p_max_holds integer)
returns table (hold uuid, reason text, micro_usd bigint, bank_usd bigint)
language plpgsql security definer set search_path = '' as $$
declare
  cur bigint;
  bank bigint;
  n integer;
  h uuid;
  cost bigint := greatest(coalesce(p_micro, 0), 0);
  on_month bigint;
  on_bank bigint;
begin
  if p_user is null or p_period_start is null or p_month_ceiling is null then
    return query select null::uuid, 'over'::text, 0::bigint, 0::bigint;
    return;
  end if;
  insert into public.ai_hosted_spend (user_id, period_start) values (p_user, p_period_start) on conflict do nothing;
  insert into public.ai_hosted_bank (user_id) values (p_user) on conflict do nothing;
  -- one at a time per rider, so calls at once each see the others' holds (the bank row is the rider's lock: a hold
  -- may take from it whichever month it's in)
  select b.micro_usd into bank from public.ai_hosted_bank b where b.user_id = p_user for update;
  select s.micro_usd into cur from public.ai_hosted_spend s where s.user_id = p_user and s.period_start = p_period_start for update;
  delete from public.ai_hosted_holds where user_id = p_user and made_at < now() - interval '10 minutes';
  select count(*) into n from public.ai_hosted_holds where user_id = p_user;
  if n >= coalesce(p_max_holds, 1) then
    return query select null::uuid, 'busy'::text, cur, bank;
    return;
  end if;
  on_month := least(cost, greatest(p_month_ceiling - cur, 0));
  on_bank := cost - on_month;
  if on_bank > bank then
    return query select null::uuid, 'over'::text, cur, bank;
    return;
  end if;
  update public.ai_hosted_spend s set micro_usd = s.micro_usd + on_month, calls = s.calls + 1 where s.user_id = p_user and s.period_start = p_period_start;
  update public.ai_hosted_bank b set micro_usd = b.micro_usd - on_bank where b.user_id = p_user;
  insert into public.ai_hosted_holds (user_id, period_start, micro, bank) values (p_user, p_period_start, cost, on_bank) returning id into h;
  -- months long gone go as it counts
  delete from public.ai_hosted_spend where user_id = p_user and ai_hosted_spend.period_start < p_period_start - interval '70 days';
  return query select h, 'ok'::text, cur + on_month, bank - on_bank;
end $$;

-- A call done: its hold swapped for what it cost (`p_small`: on the small model). What it held over the cost goes back
-- to the bank first (so the month is used before the bank), then the month; a cost over the hold goes on the month.
-- A hold already let go of keeps its cost as it was.
create or replace function public.ai_hosted_settle(p_hold uuid, p_micro bigint, p_small boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  h public.ai_hosted_holds%rowtype;
  cost bigint := greatest(coalesce(p_micro, 0), 0);
  back bigint;
  to_bank bigint;
begin
  delete from public.ai_hosted_holds where id = p_hold returning * into h;
  if not found then
    return;
  end if;
  back := h.micro - cost;
  to_bank := least(greatest(back, 0), h.bank);
  if to_bank > 0 then
    update public.ai_hosted_bank b set micro_usd = b.micro_usd + to_bank where b.user_id = h.user_id;
  end if;
  update public.ai_hosted_spend s set
    micro_usd = greatest(s.micro_usd - (back - to_bank), 0),
    small_usd = s.small_usd + case when p_small then cost else 0 end
  where s.user_id = h.user_id and s.period_start = h.period_start;
end $$;

-- A subscription payment done: what it brought in for its billing period, once per transaction. 'kept', 'duplicate'
-- or 'bad'. Payments more than 400 days old go as it counts (a yearly plan's lasts a year).
create or replace function public.ai_hosted_paid_add(p_subscription text, p_txn text, p_period_start timestamptz, p_micro bigint, p_total_cents bigint, p_currency text)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_subscription is null or p_txn is null or p_period_start is null or p_micro is null or p_micro < 0 then
    return 'bad';
  end if;
  insert into public.ai_hosted_paid (txn, subscription_id, period_start, micro_usd, total_cents, currency)
  values (p_txn, p_subscription, p_period_start, p_micro, p_total_cents, p_currency)
  on conflict (txn) do nothing;
  if not found then
    return 'duplicate';
  end if;
  delete from public.ai_hosted_paid where paid_at < now() - interval '400 days';
  return 'kept';
end $$;

-- An extra month bought (a completed one-time Paddle transaction): `p_micro` into the rider's bank, once per
-- transaction, `p_unit` being one month of it. 'kept', 'duplicate', 'no-user' or 'bad'.
create or replace function public.ai_hosted_extra_add(p_user uuid, p_txn text, p_micro bigint, p_unit bigint, p_total_cents bigint, p_currency text)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_txn is null or coalesce(p_micro, 0) <= 0 then
    return 'bad';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    return 'no-user';
  end if;
  insert into public.ai_hosted_extras (txn, user_id, micro_usd, total_cents, currency) values (p_txn, p_user, p_micro, p_total_cents, p_currency)
  on conflict (txn) do nothing;
  if not found then
    return 'duplicate';
  end if;
  insert into public.ai_hosted_bank as b (user_id, micro_usd, unit_micro) values (p_user, p_micro, nullif(p_unit, 0))
  on conflict (user_id) do update set micro_usd = b.micro_usd + excluded.micro_usd, unit_micro = coalesce(excluded.unit_micro, b.unit_micro);
  return 'kept';
end $$;

-- A refund or chargeback Paddle approved (adjustment `p_adjustment`, once) of `p_cents` in `p_currency` on
-- transaction `p_txn`: that share of what it brought in comes back off (all of it where the total paid isn't known
-- in that currency). From an extra month, out of the bank (never below nothing: what was used is used); from a
-- subscription payment, off that billing period's AI. 'extra', 'payment', 'duplicate', 'bad', or 'none' (not one of
-- these, or not here yet: nothing taken, and the adjustment isn't taken up, so Paddle can send it again).
create or replace function public.ai_hosted_refund(p_txn text, p_adjustment text, p_cents bigint, p_currency text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  e public.ai_hosted_extras%rowtype;
  q public.ai_hosted_paid%rowtype;
  take bigint;
  share numeric;
begin
  if p_txn is null or p_adjustment is null or coalesce(p_cents, 0) <= 0 then
    return 'bad';
  end if;
  select * into e from public.ai_hosted_extras where txn = p_txn for update;
  if found then
    insert into public.billing_events (id) values (p_adjustment) on conflict (id) do nothing;
    if not found then
      return 'duplicate';
    end if;
    share := case when e.total_cents > 0 and e.currency = p_currency then least(p_cents::numeric / e.total_cents, 1) else 1 end;
    take := least(e.micro_usd - e.taken_micro, ceil(e.micro_usd * share)::bigint);
    update public.ai_hosted_extras set taken_micro = taken_micro + take where txn = p_txn;
    update public.ai_hosted_bank b set micro_usd = greatest(b.micro_usd - take, 0) where b.user_id = e.user_id;
    return 'extra';
  end if;
  select * into q from public.ai_hosted_paid where txn = p_txn for update;
  if found then
    insert into public.billing_events (id) values (p_adjustment) on conflict (id) do nothing;
    if not found then
      return 'duplicate';
    end if;
    share := case when q.total_cents > 0 and q.currency = p_currency then least(p_cents::numeric / q.total_cents, 1) else 1 end;
    take := least(q.micro_usd - q.taken_micro, ceil(q.micro_usd * share)::bigint);
    update public.ai_hosted_paid set taken_micro = taken_micro + take where txn = p_txn;
    return 'payment';
  end if;
  return 'none';
end $$;

-- The rider's checkout from the last half hour (with the price it's for), to hand out again rather than make another.
create or replace function public.billing_checkout_recent(p_user uuid)
returns table (txn text, url text, price_id text)
language sql stable security definer set search_path = '' as $$
  select c.txn, c.url, c.price_id from public.billing_checkouts c where c.user_id = p_user and c.made_at > now() - interval '30 minutes';
$$;

create or replace function public.billing_checkout_put(p_user uuid, p_txn text, p_url text, p_price text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.billing_checkouts (user_id, txn, url, price_id, made_at) values (p_user, p_txn, p_url, p_price, now())
  on conflict (user_id) do update set txn = excluded.txn, url = excluded.url, price_id = excluded.price_id, made_at = excluded.made_at;
$$;

revoke execute on function public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz, text, text, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.ai_hosted_month(timestamptz, timestamptz, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.ai_hosted_state(uuid) from public, anon, authenticated;
revoke execute on function public.ai_hosted_reserve(uuid, timestamptz, bigint, bigint, integer) from public, anon, authenticated;
revoke execute on function public.ai_hosted_settle(uuid, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.ai_hosted_paid_add(text, text, timestamptz, bigint, bigint, text) from public, anon, authenticated;
revoke execute on function public.ai_hosted_extra_add(uuid, text, bigint, bigint, bigint, text) from public, anon, authenticated;
revoke execute on function public.ai_hosted_refund(text, text, bigint, text) from public, anon, authenticated;
revoke execute on function public.billing_checkout_recent(uuid) from public, anon, authenticated;
revoke execute on function public.billing_checkout_put(uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.ai_plan_set(uuid, text, timestamptz, timestamptz, text, text, text, timestamptz, text, text, integer, timestamptz) to service_role;
grant execute on function public.ai_hosted_month(timestamptz, timestamptz, text, timestamptz) to service_role;
grant execute on function public.ai_hosted_state(uuid) to service_role;
grant execute on function public.ai_hosted_reserve(uuid, timestamptz, bigint, bigint, integer) to service_role;
grant execute on function public.ai_hosted_settle(uuid, bigint, boolean) to service_role;
grant execute on function public.ai_hosted_paid_add(text, text, timestamptz, bigint, bigint, text) to service_role;
grant execute on function public.ai_hosted_extra_add(uuid, text, bigint, bigint, bigint, text) to service_role;
grant execute on function public.ai_hosted_refund(text, text, bigint, text) to service_role;
grant execute on function public.billing_checkout_recent(uuid) to service_role;
grant execute on function public.billing_checkout_put(uuid, text, text, text) to service_role;
