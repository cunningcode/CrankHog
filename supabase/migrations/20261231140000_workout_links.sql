-- Other workout apps (December 2026): a rider gives an app of theirs a link, and it sends the workouts they finish in
-- it to their CrankHog, set by set. They land as ordinary activities with a gym log beside them (core/gym/model.ts),
-- so the calendar, weekly load and their coach have them on every device without the app and CrankHog knowing each
-- other's accounts.
--
-- A link holds a key made here and shown once: only its hash is kept. A key can add workouts, change and take back the
-- ones it sent, and nothing else: it reads nothing, and a rider takes it back in Settings → Connections at any time.
-- The workouts Edge Function (supabase/functions/workouts) checks what comes and calls the functions below as
-- service_role; no app reaches them.
--
-- They're written straight into public.records, as a device of the rider's would, under the device id 'workouts'. So
-- they reach every device by the sync there is, and a row whose device id is another was changed by the rider since:
-- that one is theirs, and sending it again never writes over it or brings back one they removed.

create table public.workout_keys (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users (id) on delete cascade,
  -- What the rider called it: "Pushup Pro".
  name         text        not null check (char_length(name) between 1 and 40),
  key_hash     text        not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  -- Calls this hour, for the limit in workout_key_use.
  hour         timestamptz,
  calls        integer     not null default 0
);

create index workout_keys_user on public.workout_keys (user_id);

alter table public.workout_keys enable row level security;
revoke all on public.workout_keys from public, anon, authenticated;

-- For the rider's apps ------------------------------------------------------------------------

-- A new key, given this once. Null when the rider has ten already.
create function public.workout_key_create(p_name text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := auth.uid();
  key text := 'chw_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if me is null then
    raise exception 'workouts: not signed in';
  end if;
  -- one at a time, so two calls together can't pass the limit
  perform pg_advisory_xact_lock(hashtextextended('workout_keys/' || me::text, 0));
  if (select count(*) from public.workout_keys where user_id = me) >= 10 then
    return null;
  end if;
  insert into public.workout_keys (user_id, name, key_hash)
  values (me, coalesce(nullif(left(btrim(p_name), 40), ''), 'Another app'), encode(sha256(convert_to(key, 'UTF8')), 'hex'));
  return key;
end $$;

create function public.workout_keys_mine()
returns table (id uuid, name text, created_at timestamptz, last_used_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.created_at, k.last_used_at from public.workout_keys k where k.user_id = (select auth.uid()) order by k.created_at;
$$;

-- What it sent stays: it's the rider's training. It can send no more.
create function public.workout_key_remove(p_id uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from public.workout_keys where id = p_id and user_id = (select auth.uid());
$$;

-- For the Edge Function (service_role) ----------------------------------------------------------

-- Whose key it is, counting the call. No row for a key nobody has; 'busy' past 120 calls in an hour.
create function public.workout_key_use(p_hash text)
returns table (user_id uuid, name text, busy boolean)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    update public.workout_keys k
       set calls = case when k.hour = date_trunc('hour', now()) then k.calls + 1 else 1 end,
           hour = date_trunc('hour', now()),
           last_used_at = now()
     where k.key_hash = p_hash
    returning k.user_id, k.name, k.calls > 120;
end $$;

create function public.workouts_write(p_user uuid, p_kind text, p_key text, p_data jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.records as r (user_id, scope, kind, key, data, deleted, hash, changed_at, device_id)
  values (p_user, 'data', p_kind, p_key, p_data, p_data is null, null, now(), 'workouts')
  on conflict (user_id, kind, key) do update
    set data = excluded.data, deleted = excluded.deleted, hash = null, blob_path = null, changed_at = excluded.changed_at, device_id = excluded.device_id
    where r.device_id = 'workouts' and (r.data is distinct from excluded.data or r.deleted is distinct from excluded.deleted);
$$;

-- Workouts as rows, each `{ id, activity, sets }` (sets null for none). What became of each, in order: 'added',
-- 'updated', 'same', 'kept' (the rider changed it in CrankHog, so theirs stays) or 'removed' (they took it out).
create function public.workouts_put(p_user uuid, p_rows jsonb)
returns table (id text, result text)
language plpgsql security definer set search_path = '' as $$
declare
  w    jsonb;
  old  public.records%rowtype;
  sets public.records%rowtype;
  had  boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('workouts/' || p_user::text, 0));
  for w in select value from jsonb_array_elements(p_rows) loop
    id := w ->> 'id';
    select * into old from public.records r where r.user_id = p_user and r.kind = 'db:activities' and r.key = w ->> 'id';
    had := found;
    if had and old.device_id <> 'workouts' then
      result := case when old.deleted then 'removed' else 'kept' end;
      return next;
      continue;
    end if;
    select * into sets from public.records r where r.user_id = p_user and r.kind = 'db:kv' and r.key = 'gym.log.' || (w ->> 'id');
    if had and not old.deleted and old.data = w -> 'activity' and coalesce(sets.data -> 'value', 'null'::jsonb) = coalesce(w -> 'sets', 'null'::jsonb) then
      result := 'same';
    else
      perform public.workouts_write(p_user, 'db:activities', w ->> 'id', w -> 'activity');
      if jsonb_typeof(w -> 'sets') = 'object' then
        perform public.workouts_write(p_user, 'db:kv', 'gym.log.' || (w ->> 'id'), jsonb_build_object('key', 'gym.log.' || (w ->> 'id'), 'value', w -> 'sets'));
      elsif sets.key is not null then
        perform public.workouts_write(p_user, 'db:kv', 'gym.log.' || (w ->> 'id'), null);
      end if;
      result := case when had and not old.deleted then 'updated' else 'added' end;
    end if;
    return next;
  end loop;
end $$;

-- Workouts taken back by the app that sent them; one the rider changed in CrankHog stays. How many went.
create function public.workouts_remove(p_user uuid, p_ids text[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  w text;
  n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('workouts/' || p_user::text, 0));
  foreach w in array p_ids loop
    if exists (select 1 from public.records r where r.user_id = p_user and r.kind = 'db:activities' and r.key = w and r.device_id = 'workouts' and not r.deleted) then
      perform public.workouts_write(p_user, 'db:activities', w, null);
      if exists (select 1 from public.records r where r.user_id = p_user and r.kind = 'db:kv' and r.key = 'gym.log.' || w) then
        perform public.workouts_write(p_user, 'db:kv', 'gym.log.' || w, null);
      end if;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Grants ------------------------------------------------------------------------------------------

revoke execute on function public.workout_key_create(text) from public, anon;
revoke execute on function public.workout_keys_mine() from public, anon;
revoke execute on function public.workout_key_remove(uuid) from public, anon;
revoke execute on function public.workout_key_use(text) from public, anon, authenticated;
revoke execute on function public.workouts_write(uuid, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.workouts_put(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.workouts_remove(uuid, text[]) from public, anon, authenticated;

grant execute on function public.workout_key_create(text) to authenticated;
grant execute on function public.workout_keys_mine() to authenticated;
grant execute on function public.workout_key_remove(uuid) to authenticated;
grant execute on function public.workout_key_use(text) to service_role;
grant execute on function public.workouts_put(uuid, jsonb) to service_role;
grant execute on function public.workouts_remove(uuid, text[]) to service_role;
