-- Garmin health from the day the rider connected, in their own time zone (December 2026).
--
-- *_garmin_fixes.sql kept a health day only from the UTC date of connected_at on, but a day is the device's local
-- date. A rider west of UTC who connected in the evening (at UTC−8, at 21:25 on the 12th, which was already the 13th in
-- UTC) lost the rest of that day: weigh-ins typed that evening were thrown away as from before they connected.
--
-- The webhook now places each reading itself where Garmin's push lets it (supabase/functions/garmin-oauth/handler.ts
-- `healthRows`): a reading with a time of its own (a weigh-in, a blood pressure) counts from that moment, and a day's
-- summary with the device's offset from the rider's own date when they connected. For a summary with neither, this
-- check is the only one, and it can't know the time zone, so it keeps a day's grace: Garmin's Starter tier only pushes
-- what's recorded after the rider connects anyway.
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
    insert into public.garmin_health as h (user_id, day, data)
    values (uid, (r ->> 'day')::date, r - 'day')
    on conflict (user_id, day) do update
      set data = h.data || excluded.data,
          seq = nextval('public.garmin_health_seq'),
          received_at = now()
      where h.data is distinct from h.data || excluded.data;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $$;

revoke execute on function public.garmin_put_health(text, jsonb) from public, anon, authenticated;
grant execute on function public.garmin_put_health(text, jsonb) to service_role;
