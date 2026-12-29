-- Garmin activities whose moving time says nothing (December 2026).
--
-- - Garmin's moving time only grows while the device covers ground. A strength
--   session's comes as 0, an indoor ride's with no speed sensor too, and 46
--   minutes of pickleball's as 2. The apps and Hogbucks took it as how long the
--   activity was: 0 minutes on the calendar, no heart-rate load, no Hogbucks,
--   and nothing for friends.
-- - garmin_activities leaves such a moving time out from now on, whoever writes
--   the row, so everything reading it falls back on the timer's time
--   (`durationS`), as it does for an activity whose details haven't come.
-- - The rows already here are put right, each with a new `seq`, so every device
--   reads them again at its next sync, an app from before this too.
-- Run once over the schema; it can run again safely.

/**
 * Whether an activity's moving time is how long it was: not when it's 0, nor for what's done on the spot (the same
 * types as ON_THE_SPOT in src/core/sport/garmin-activity.ts; a test holds the two the same).
 */
create or replace function public.garmin_moving_counts(p_data jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_data -> 'movingS') = 'number' and (p_data ->> 'movingS')::numeric > 0, false)
     and coalesce(p_data ->> 'type', '') !~ '(STRENGTH|HIIT|CARDIO|FITNESS_EQUIPMENT|ELLIPTICAL|STAIR|YOGA|PILATES|BREATHWORK|MEDITATION|SQUASH|TENNIS|PADEL|PADDELBALL|PICKLEBALL|BADMINTON|RACQUETBALL|RACKET|CLIMBING|BOULDERING|BOXING|MARTIAL_ARTS|JUMP_ROPE|DANCE)'
$$;

create or replace function public.garmin_activity_time() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data ? 'movingS' and not public.garmin_moving_counts(new.data) then
    new.data := new.data - 'movingS';
  end if;
  return new;
end $$;

create or replace trigger garmin_activity_time before insert or update on public.garmin_activities
  for each row execute function public.garmin_activity_time();

revoke execute on function public.garmin_moving_counts(jsonb), public.garmin_activity_time() from public, anon, authenticated;

-- The trigger takes the moving time out; the new `seq` has every device read the row again.
update public.garmin_activities
   set seq = nextval('public.garmin_activity_seq')
 where data ? 'movingS' and not public.garmin_moving_counts(data);
