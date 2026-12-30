-- The coach's reply, kept until the app has it (supabase/functions/ai). A phone that locks, or a page that's closed,
-- drops the connection a reply is coming down. The function now finishes a coach chat reply anyway and leaves it here,
-- and the app picks it up when it's back. One row per question asked from the web or iPhone app: under way, done, or
-- dropped (the app has it, or the rider pressed Stop). The reply goes the moment the app has it, and every row is
-- gone a day after it was asked. Only the Edge Function reaches it (service_role), always for the rider whose session it checked.
-- Safe to run again (if not exists, or replace).

create table if not exists public.ai_replies (
  user_id  uuid        not null references auth.users (id) on delete cascade,
  id       text        not null check (length(id) between 6 and 64),
  state    text        not null default 'running' check (state in ('running', 'done', 'dropped')),
  reply    jsonb,
  asked_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists ai_replies_asked_at on public.ai_replies (asked_at);

alter table public.ai_replies enable row level security;
revoke all on public.ai_replies from public, anon, authenticated;

-- A reply under way. False when it's already been stopped (the Stop got here first) or asked before. Everyone's rows over
-- a day old go as it starts.
create or replace function public.ai_reply_start(p_user uuid, p_id text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.ai_replies where asked_at < now() - interval '1 day';
  insert into public.ai_replies (user_id, id) values (p_user, p_id) on conflict (user_id, id) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- The reply (or why there's none), unless the rider stopped it or the app has had it.
create or replace function public.ai_reply_done(p_user uuid, p_id text, p_reply jsonb)
returns void
language sql security definer set search_path = '' as $$
  update public.ai_replies set state = 'done', reply = p_reply where user_id = p_user and id = p_id and state = 'running';
$$;

-- Where a reply has got to: its state, the reply once done, and how many seconds ago it was asked. Null for none.
create or replace function public.ai_reply_get(p_user uuid, p_id text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', state, 'reply', reply, 'age', extract(epoch from now() - asked_at)::integer)
  from public.ai_replies where user_id = p_user and id = p_id and asked_at >= now() - interval '1 day';
$$;

-- Had by the app, or stopped: the reply goes, and the row stays (empty) so a call still starting or running knows.
create or replace function public.ai_reply_drop(p_user uuid, p_id text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.ai_replies (user_id, id, state) values (p_user, p_id, 'dropped')
  on conflict (user_id, id) do update set state = 'dropped', reply = null;
$$;

revoke execute on function public.ai_reply_start(uuid, text) from public, anon, authenticated;
revoke execute on function public.ai_reply_done(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.ai_reply_get(uuid, text) from public, anon, authenticated;
revoke execute on function public.ai_reply_drop(uuid, text) from public, anon, authenticated;

grant execute on function public.ai_reply_start(uuid, text) to service_role;
grant execute on function public.ai_reply_done(uuid, text, jsonb) to service_role;
grant execute on function public.ai_reply_get(uuid, text) to service_role;
grant execute on function public.ai_reply_drop(uuid, text) to service_role;
