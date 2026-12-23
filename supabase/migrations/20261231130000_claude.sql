-- Claude on the web and phone (December 2026): a rider signs Claude in to their CrankHog account, and the `claude`
-- Edge Function (supabase/functions/claude) runs CrankHog's own tools for it against their synced records.
--
-- Claude never gets a CrankHog session. A session can read everything the rider can, their saved AI and Strava keys
-- included; what Claude gets is a random token that opens the function's tools and nothing else. Only hashes of the
-- tokens are kept, only the function (service_role) can use one, and the rider can cut any of them off here.
--
-- Nothing here gives the function a Garmin Connect activity: claude_pull leaves `db:garminActivities` out whatever it's
-- asked for (Garmin's agreement), and claude_push writes none.

-- What the rider chose, and the zone their days are in.
create table public.claude_prefs (
  user_id   uuid        primary key references auth.users (id) on delete cascade,
  -- Whether Claude may change things, or only read.
  changes   boolean     not null default false,
  zone      text        not null default 'UTC' check (char_length(zone) between 1 and 64),
  -- Calls today (UTC), so one conversation gone wrong can't run all day.
  calls_day date,
  calls     integer     not null default 0
);

-- One Claude signed in.
create table public.claude_links (
  id                uuid        primary key default gen_random_uuid(),
  user_id           uuid        not null references auth.users (id) on delete cascade,
  client            text        not null check (client in ('claude', 'claude-code')),
  access_hash       text        not null unique check (access_hash ~ '^[0-9a-f]{64}$'),
  access_expires_at timestamptz not null,
  refresh_hash      text        not null unique check (refresh_hash ~ '^[0-9a-f]{64}$'),
  -- The refresh token before this one: good for two minutes more, in case the answer that replaced it was lost.
  old_refresh_hash  text        unique check (old_refresh_hash ~ '^[0-9a-f]{64}$'),
  rotated_at        timestamptz,
  created_at        timestamptz not null default now(),
  last_used_at      timestamptz
);

create index claude_links_user on public.claude_links (user_id);

-- A rider's yes, on its way to being a link: a code Claude swaps within five minutes, once.
create table public.claude_codes (
  code_hash    text        primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id      uuid        not null references auth.users (id) on delete cascade,
  client       text        not null check (client in ('claude', 'claude-code')),
  redirect_uri text        not null check (char_length(redirect_uri) <= 300),
  challenge    text        not null check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  created_at   timestamptz not null default now()
);

alter table public.claude_prefs enable row level security;
alter table public.claude_links enable row level security;
alter table public.claude_codes enable row level security;
revoke all on public.claude_prefs, public.claude_links, public.claude_codes from public, anon, authenticated;

-- For the Edge Function (service_role) --------------------------------------------------------

create function public.claude_approve(p_user uuid, p_code_hash text, p_client text, p_redirect text, p_challenge text, p_changes boolean, p_zone text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.claude_codes where created_at < now() - interval '5 minutes' or user_id = p_user;
  insert into public.claude_codes (code_hash, user_id, client, redirect_uri, challenge) values (p_code_hash, p_user, p_client, p_redirect, p_challenge);
  insert into public.claude_prefs (user_id, changes, zone) values (p_user, p_changes, p_zone)
  on conflict (user_id) do update set changes = excluded.changes, zone = excluded.zone;
end $$;

-- The yes behind a code, used up whether or not what comes with it is right.
create function public.claude_redeem(p_code_hash text)
returns table (user_id uuid, client text, redirect_uri text, challenge text)
language sql security definer set search_path = '' as $$
  delete from public.claude_codes c
   where c.code_hash = p_code_hash and c.created_at > now() - interval '5 minutes'
  returning c.user_id, c.client, c.redirect_uri, c.challenge;
$$;

-- A link made. The oldest go past ten: a rider who keeps adding Claude again leaves dead ones behind.
create function public.claude_link(p_user uuid, p_client text, p_access_hash text, p_access_expires timestamptz, p_refresh_hash text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.claude_links (user_id, client, access_hash, access_expires_at, refresh_hash) values (p_user, p_client, p_access_hash, p_access_expires, p_refresh_hash);
  delete from public.claude_links where id in (
    select l.id from public.claude_links l where l.user_id = p_user order by coalesce(l.last_used_at, l.created_at) desc offset 10);
end $$;

-- New tokens for a refresh token: false when it's no good. One used long since means someone else has it (or had):
-- that link goes.
create function public.claude_refresh(p_refresh_hash text, p_access_hash text, p_access_expires timestamptz, p_new_refresh_hash text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.claude_links l
     set access_hash = p_access_hash, access_expires_at = p_access_expires, refresh_hash = p_new_refresh_hash,
         old_refresh_hash = p_refresh_hash,
         rotated_at = case when l.refresh_hash = p_refresh_hash then now() else l.rotated_at end
   where l.refresh_hash = p_refresh_hash or (l.old_refresh_hash = p_refresh_hash and l.rotated_at > now() - interval '2 minutes');
  if found then
    return true;
  end if;
  delete from public.claude_links where old_refresh_hash = p_refresh_hash;
  return false;
end $$;

-- Whose call this is, counted; no row for a token that's run out or cut off. `over`: the day's calls are used up.
create function public.claude_use(p_access_hash text, p_daily integer)
returns table (user_id uuid, changes boolean, zone text, over boolean)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  update public.claude_links l set last_used_at = now()
   where l.access_hash = p_access_hash and l.access_expires_at > now()
  returning l.user_id into uid;
  if uid is null then
    return;
  end if;
  return query
    update public.claude_prefs p
       set calls = case when p.calls_day = current_date then p.calls + 1 else 1 end, calls_day = current_date
     where p.user_id = uid
    returning p.user_id, p.changes, p.zone, p.calls > p_daily;
end $$;

-- The rider's records of `p_kinds` past `p_since`, oldest change first: the app's data, never keys, files or Garmin's.
create function public.claude_pull(p_user uuid, p_since bigint, p_limit integer, p_kinds text[])
returns table (scope text, kind text, key text, data jsonb, blob_path text, deleted boolean, hash text, changed_at timestamptz, device_id text, rev bigint)
language sql stable security definer set search_path = '' as $$
  select r.scope, r.kind, r.key, r.data, r.blob_path, r.deleted, r.hash, r.changed_at, r.device_id, r.rev
    from public.records r
   where r.user_id = p_user and r.scope = 'data' and r.rev > p_since
     and r.kind = any (p_kinds) and (r.kind like 'db:%' or r.kind = 'settings') and r.kind <> 'db:garminActivities'
   order by r.rev
   limit least(greatest(p_limit, 1), 500);
$$;

-- What a call changed, all of it or none, from a passing device ('claude-…'). A newer change already here stands
-- (records_before_write). Returns how many went in.
create function public.claude_push(p_user uuid, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'claude: too much to change at once' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) r
     where r.value ->> 'kind' is null or r.value ->> 'device_id' not like 'claude-%'
        or r.value ->> 'kind' not in ('db:workouts', 'db:ftpHistory', 'db:profile', 'db:kv', 'db:schedule', 'db:plans', 'db:activities', 'db:dayMarks', 'db:sessionWorkouts')) then
    raise exception 'claude: not a record Claude may change' using errcode = '42501';
  end if;
  -- what the rider lets go to an AI provider, or see their Garmin or WHOOP data, is theirs alone to say
  -- ('ai.consent.…', 'garmin.consent.…', 'whoop.consent.…'). No tool writes these; here none can
  if exists (select 1 from jsonb_array_elements(p_rows) r where r.value ->> 'kind' = 'db:kv' and r.value ->> 'key' ~ '(^|[.])consent([.]|$)') then
    raise exception 'claude: a rider''s consent is not Claude''s to change' using errcode = '42501';
  end if;
  insert into public.records (user_id, scope, kind, key, data, blob_path, deleted, hash, changed_at, device_id)
  select p_user, 'data', r.value ->> 'kind', r.value ->> 'key', nullif(r.value -> 'data', 'null'::jsonb), r.value ->> 'blob_path', coalesce((r.value ->> 'deleted')::boolean, false), r.value ->> 'hash',
         -- a server's clock, so never later than now
         least((r.value ->> 'changed_at')::timestamptz, now() + interval '1 minute'), r.value ->> 'device_id'
    from jsonb_array_elements(p_rows) r
  on conflict (user_id, kind, key) do update
    set data = excluded.data, blob_path = excluded.blob_path, deleted = excluded.deleted, hash = excluded.hash, changed_at = excluded.changed_at, device_id = excluded.device_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- The rider's WHOOP days from `p_from` on, or null when WHOOP isn't connected. The tools show them only with Let my
-- coach see WHOOP data on, as everywhere.
create function public.claude_whoop(p_user uuid, p_from date)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_agg(jsonb_build_object('day', to_char(h.day, 'YYYY-MM-DD'), 'data', h.data) order by h.day)
                     from public.whoop_health h where h.user_id = p_user and h.day >= p_from), '[]'::jsonb)
    from public.whoop_links l
   where l.user_id = p_user;
$$;

-- For the rider's apps --------------------------------------------------------------------------

create function public.claude_mine()
returns table (id uuid, client text, created_at timestamptz, last_used_at timestamptz, changes boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.client, l.created_at, l.last_used_at, p.changes
    from public.claude_links l join public.claude_prefs p on p.user_id = l.user_id
   where l.user_id = (select auth.uid())
   order by l.created_at desc;
$$;

create function public.claude_set_changes(p_on boolean)
returns void
language sql security definer set search_path = '' as $$
  update public.claude_prefs set changes = p_on where user_id = (select auth.uid());
$$;

-- The zone the rider's device is in, kept as they travel. Nothing for a rider without Claude.
create function public.claude_set_zone(p_zone text)
returns void
language sql security definer set search_path = '' as $$
  update public.claude_prefs set zone = p_zone where user_id = (select auth.uid()) and zone <> p_zone;
$$;

create function public.claude_unlink(p_id uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from public.claude_links where id = p_id and user_id = (select auth.uid());
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke execute on function public.claude_approve(uuid, text, text, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.claude_redeem(text) from public, anon, authenticated;
revoke execute on function public.claude_link(uuid, text, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.claude_refresh(text, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.claude_use(text, integer) from public, anon, authenticated;
revoke execute on function public.claude_pull(uuid, bigint, integer, text[]) from public, anon, authenticated;
revoke execute on function public.claude_push(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.claude_whoop(uuid, date) from public, anon, authenticated;
revoke execute on function public.claude_mine() from public, anon;
revoke execute on function public.claude_set_changes(boolean) from public, anon;
revoke execute on function public.claude_set_zone(text) from public, anon;
revoke execute on function public.claude_unlink(uuid) from public, anon;

grant execute on function public.claude_approve(uuid, text, text, text, text, boolean, text) to service_role;
grant execute on function public.claude_redeem(text) to service_role;
grant execute on function public.claude_link(uuid, text, text, timestamptz, text) to service_role;
grant execute on function public.claude_refresh(text, text, timestamptz, text) to service_role;
grant execute on function public.claude_use(text, integer) to service_role;
grant execute on function public.claude_pull(uuid, bigint, integer, text[]) to service_role;
grant execute on function public.claude_push(uuid, jsonb) to service_role;
grant execute on function public.claude_whoop(uuid, date) to service_role;
grant execute on function public.claude_mine() to authenticated;
grant execute on function public.claude_set_changes(boolean) to authenticated;
grant execute on function public.claude_set_zone(text) to authenticated;
grant execute on function public.claude_unlink(uuid) to authenticated;
