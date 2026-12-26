-- Sync goes by the server's clock, not each device's.
--
-- Until now a write was newer or older by the time its own device gave it. A device a day ahead stamped its changes
-- with tomorrow, and the server then refused every other device's change to that record until tomorrow came. A device
-- a day behind had its own changes refused, though it made them after seeing the ones already here.
--
-- Three things put that right:
--
--   1. No change is later than the moment it got here. A stamp from the future counts as now, so it can't hold
--      anything back. This needs nothing of the app: every version already installed gets it.
--   2. An app may say which rev of the record its change was made on (base_rev). When that's the rev here, nothing
--      came in between, so the change goes in whatever any clock says. Times only settle real conflicts.
--   3. An app may ask what time it is here (sync_clock), and give its stamps by this clock.
--
-- An app that says neither (every version before this) is taken as before, by its own stamp, with 1.

-- Said by an app as it writes, and never read back: the trigger takes it off as a change goes in over a record. On an
-- INSERT it has to stay: an upsert runs the INSERT trigger first, and what that leaves is what the UPDATE is given, so
-- taking it off there would take it off every upsert. A new record keeps the one it came with, which counts for nothing
-- (the trigger only listens to a base_rev that differs from the row's own).
--
-- After a rider deletes their cloud data their revs start again from 1, so a device that still remembers old ones could
-- match a new record's by chance. Accepted: it takes a wiped account signed in to again from a device that slept through it.
alter table public.records add column base_rev bigint;

create or replace function public.records_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- the time now, not the transaction's start: the row is locked, so this is never before the last write to it
  at   timestamptz := clock_timestamp();
  held timestamptz;
begin
  new.changed_at := least(new.changed_at, at);
  if tg_op = 'UPDATE' then
    -- a stamp from before this migration may still be ahead: it's no later than when it got here
    held := least(old.changed_at, old.updated_at);
    if new.changed_at < held then
      -- Last writer wins: an older change never overwrites a newer one, unless it was made on that very one.
      -- (An update that doesn't say its base_rev carries the row's own, which is not a word from the app.)
      if new.base_rev is distinct from old.rev or new.base_rev is not distinct from old.base_rev then
        return null;
      end if;
      new.changed_at := held;
    end if;
    new.base_rev := null;
  end if;
  insert into public.record_revs as r (user_id, rev) values (new.user_id, 1)
    on conflict (user_id) do update set rev = r.rev + 1
    returning r.rev into new.rev;
  new.updated_at := at;
  return new;
end $$;

-- The time here, epoch ms.
create function public.sync_clock() returns bigint
language sql volatile set search_path = '' as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

-- Keys and tokens go by the same rules. Dropped and made again for the new argument: with both kinds here, a call from
-- an app that doesn't give it would fit two functions.
drop function public.put_my_secret(text, text, timestamptz, text);
create function public.put_my_secret(p_name text, p_value text, p_changed_at timestamptz, p_device_id text, p_base_rev bigint default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  vname text;
  sid uuid;
  at timestamptz := least(p_changed_at, clock_timestamp());
  held timestamptz;
  held_rev bigint;
  r bigint;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9._-]{0,99}$' then
    raise exception 'bad secret name' using errcode = '22023';
  end if;
  if p_value is null or octet_length(p_value) > 65536 then
    raise exception 'bad secret value' using errcode = '22023';
  end if;
  select least(changed_at, updated_at), rev into held, held_rev
    from public.records where user_id = uid and kind = 'secret' and key = p_name for update;
  if held > at then
    if p_base_rev is distinct from held_rev then
      return null; -- a newer change is already in; keep it
    end if;
    at := held;
  end if;
  vname := uid::text || '/' || p_name;
  select id into sid from vault.secrets where name = vname;
  if sid is null then
    perform vault.create_secret(p_value, vname);
  else
    perform vault.update_secret(sid, p_value);
  end if;
  insert into public.records (user_id, scope, kind, key, changed_at, device_id)
  values (uid, 'secrets', 'secret', p_name, at, p_device_id)
  on conflict (user_id, kind, key) do update
    set deleted = false, data = null, hash = null, changed_at = excluded.changed_at, device_id = excluded.device_id
  returning rev into r;
  return r;
end $$;

drop function public.delete_my_secret(text, timestamptz, text);
create function public.delete_my_secret(p_name text, p_changed_at timestamptz, p_device_id text, p_base_rev bigint default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  at timestamptz := least(p_changed_at, clock_timestamp());
  held timestamptz;
  held_rev bigint;
  r bigint;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9._-]{0,99}$' then
    raise exception 'bad secret name' using errcode = '22023';
  end if;
  select least(changed_at, updated_at), rev into held, held_rev
    from public.records where user_id = uid and kind = 'secret' and key = p_name for update;
  if held > at then
    if p_base_rev is distinct from held_rev then
      return null;
    end if;
    at := held;
  end if;
  delete from vault.secrets where name = uid::text || '/' || p_name;
  insert into public.records (user_id, scope, kind, key, deleted, changed_at, device_id)
  values (uid, 'secrets', 'secret', p_name, true, at, p_device_id)
  on conflict (user_id, kind, key) do update
    set deleted = true, data = null, hash = null, changed_at = excluded.changed_at, device_id = excluded.device_id
  returning rev into r;
  return r;
end $$;

revoke execute on function public.sync_clock() from public, anon;
revoke execute on function public.put_my_secret(text, text, timestamptz, text, bigint) from public, anon;
revoke execute on function public.delete_my_secret(text, timestamptz, text, bigint) from public, anon;

grant execute on function public.sync_clock() to authenticated;
grant execute on function public.put_my_secret(text, text, timestamptz, text, bigint) to authenticated;
grant execute on function public.delete_my_secret(text, timestamptz, text, bigint) to authenticated;

-- PostgREST learns the new column and functions at once, not on its next look
notify pgrst, 'reload schema';
