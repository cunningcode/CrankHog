-- AI in the web and iPhone apps (supabase/functions/ai): the function calls the rider's own AI provider with the key
-- kept in their account. The key and the provider and model they chose are the Mac's own Vault secrets
-- (`ai.key.<provider>`, `ai.config`), read and written through get_my_secrets, put_my_secret and delete_my_secret
-- under the rider's own session, so nothing new reaches into Vault. What's new is a count: each rider may make so
-- many calls a UTC day through the function (its AI_DAILY_CALLS, 300 unless set), so a stolen session or a page
-- gone wrong can't run up a rider's provider bill without end. The Mac app calls its provider itself and isn't counted.
-- Safe to run again (if not exists, or replace), as hosted may have run it before a fix.

create table if not exists public.ai_usage (
  user_id  uuid    not null references auth.users (id) on delete cascade,
  day      date    not null,
  n        integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated;

-- For the Edge Function (service_role) --------------------------------------------------------

-- One more call for the rider today (UTC) if they're under `p_max`: how many they've made with it, or null once
-- they've had that many. Days before yesterday go as it counts.
create or replace function public.ai_count_call(p_user uuid, p_max integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  had integer;
begin
  if p_user is null or p_max is null or p_max < 1 then
    return null;
  end if;
  delete from public.ai_usage where user_id = p_user and day < today - 1;
  insert into public.ai_usage as u (user_id, day, n) values (p_user, today, 1)
  on conflict (user_id, day) do update set n = u.n + 1 where u.n < p_max
  returning n into had;
  return had;
end $$;

-- The calls the rider has made today (UTC), for Settings → AI.
create or replace function public.ai_calls_today(p_user uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select n from public.ai_usage where user_id = p_user and day = (now() at time zone 'utc')::date), 0);
$$;

revoke execute on function public.ai_count_call(uuid, integer) from public, anon, authenticated;
revoke execute on function public.ai_calls_today(uuid) from public, anon, authenticated;

grant execute on function public.ai_count_call(uuid, integer) to service_role;
grant execute on function public.ai_calls_today(uuid) to service_role;
