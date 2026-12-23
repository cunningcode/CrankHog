-- The rider's max heart rate from WHOOP (December 2026, Ray: "I feel like it should be from garmin/whoop"): what their
-- heart-rate zones hang on when there's no Garmin's of their own (src/core/metrics/hr-zones5.ts).
--
-- The whoop-oauth Edge Function reads it from WHOOP's body measurements, which hold height and weight too: only the max
-- heart rate is kept, one number with the connection, so it goes with it on a disconnect or the account's deletion.
-- Riders who connected before WHOOP was asked for it (the read:body_measurement scope) have none until they connect again.

alter table public.whoop_links add column max_hr smallint check (max_hr between 120 and 230);

-- Another WHOOP in place of the one before (whoop_finish): the old one's max isn't this one's.
create function public.whoop_links_other_member() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.max_hr := null;
  return new;
end $$;

create trigger whoop_links_other_member
  before update of whoop_user_id on public.whoop_links
  for each row when (old.whoop_user_id is distinct from new.whoop_user_id)
  execute function public.whoop_links_other_member();

-- The max WHOOP gave just now, or null when it gives none (the rider left it out on WHOOP's page). `p_whoop_user` is
-- whose it is: nothing is kept if the rider disconnected, or connected another WHOOP, while it was being read.
create function public.whoop_put_max_hr(p_user uuid, p_whoop_user bigint, p_max integer)
returns void
language sql security definer set search_path = '' as $$
  update public.whoop_links set max_hr = p_max, updated_at = now()
   where user_id = p_user and whoop_user_id = p_whoop_user and max_hr is distinct from p_max;
$$;

-- As before (*_whoop.sql), with the max heart rate: a new column needs the function made again.
drop function public.whoop_status();
create function public.whoop_status()
returns table (connected boolean, refused boolean, connected_at timestamptz, max_hr integer)
language sql stable security definer set search_path = '' as $$
  select true, l.refused_at is not null, l.connected_at, l.max_hr::integer
    from public.whoop_links l
   where l.user_id = (select auth.uid());
$$;

revoke execute on function public.whoop_links_other_member() from public, anon, authenticated;
revoke execute on function public.whoop_put_max_hr(uuid, bigint, integer) from public, anon, authenticated;
revoke execute on function public.whoop_status() from public, anon;
grant execute on function public.whoop_put_max_hr(uuid, bigint, integer) to service_role;
grant execute on function public.whoop_status() to authenticated;
