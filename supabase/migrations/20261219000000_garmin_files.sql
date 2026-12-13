-- Garmin Connect's ride files (December 2026): for each outdoor ride (and multisport, whose file holds a
-- triathlon's bike), Garmin pushes a one-time link to its FIT file; the garmin-oauth Edge Function
-- fetches it into the rider's own storage folder as 'garmin/<activity id>.fit' and keeps it 30 days, long
-- enough for their device to read a race's pace by grade from it (renderer community/race-pace.ts keeps
-- only that summary). Disconnecting, deregistering or taking back the activities permission deletes them
-- (the function does, through Storage's API: Storage refuses deletes from SQL). This only lets the
-- function find whose files a Garmin user's are.

create function public.garmin_user_of(p_garmin_user text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.garmin_links where garmin_user_id = p_garmin_user;
$$;

revoke execute on function public.garmin_user_of(text) from public, anon, authenticated;
grant execute on function public.garmin_user_of(text) to service_role;
