-- Body Battery's highest and lowest of the day, kept across pushes (December 2026).
--
-- The webhook now reads Garmin's stress details for Body Battery's level (supabase/functions/garmin-oauth/handler.ts
-- `bodyBattery`): the level on waking and the highest and lowest it read. Garmin may send a day in more than one
-- summary, each covering only part of it, so a later one must never lower the day's highest or raise its lowest:
-- `bbHigh` keeps the greater of what's kept and what's new, `bbLow` the lesser. Every other number is as before, the
-- newer one over the older. And a day the table won't take is left out on its own (it used to fail the whole push,
-- every day in it). Otherwise the function is *_garmin_health_since.sql's.

-- A day's numbers merged: the new over the old, but the day's Body Battery highest and lowest only ever widen.
-- A value that isn't a number is taken as missing (greatest and least skip nulls).
create or replace function public.garmin_merge_health(p_old jsonb, p_new jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select p_old || p_new || jsonb_strip_nulls(jsonb_build_object(
    'bbHigh', greatest(
      case when jsonb_typeof(p_old -> 'bbHigh') = 'number' then (p_old ->> 'bbHigh')::numeric end,
      case when jsonb_typeof(p_new -> 'bbHigh') = 'number' then (p_new ->> 'bbHigh')::numeric end),
    'bbLow', least(
      case when jsonb_typeof(p_old -> 'bbLow') = 'number' then (p_old ->> 'bbLow')::numeric end,
      case when jsonb_typeof(p_new -> 'bbLow') = 'number' then (p_new ->> 'bbLow')::numeric end)))
$$;

revoke execute on function public.garmin_merge_health(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.garmin_merge_health(jsonb, jsonb) to service_role;

create or replace function public.garmin_put_health(p_garmin_user text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  perms text[];
  since timestamptz;
  r jsonb;
  k integer;
  n integer := 0;
begin
  select user_id, permissions, connected_at into uid, perms, since from public.garmin_links where garmin_user_id = p_garmin_user;
  if uid is null or not ('HEALTH_EXPORT' = any (perms)) or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    continue when jsonb_typeof(r) <> 'object' or coalesce(r ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$';
    -- the UTC date less a day: any time zone's date at that moment is on or after it
    continue when (r ->> 'day')::date < (since at time zone 'UTC')::date - 1;
    -- one day the table won't take (over the size check, say) is left out, never the rest of the push with it
    begin
      insert into public.garmin_health as h (user_id, day, data)
      values (uid, (r ->> 'day')::date, r - 'day')
      on conflict (user_id, day) do update
        set data = public.garmin_merge_health(h.data, excluded.data),
            seq = nextval('public.garmin_health_seq'),
            received_at = now()
        where h.data is distinct from public.garmin_merge_health(h.data, excluded.data);
      get diagnostics k = row_count;
      n := n + k;
    exception when others then
      raise warning 'garmin_put_health: a day left out (%)', sqlstate;
    end;
  end loop;
  return n;
end $$;

revoke execute on function public.garmin_put_health(text, jsonb) from public, anon, authenticated;
grant execute on function public.garmin_put_health(text, jsonb) to service_role;
