-- CrankHog community (December 2026): who's riding beside the friend being watched.
--
-- - The Watch page draws the friends riding with the rider being watched beside
--   them, as that rider's own road does (Ride with friends): Ray watching Jax
--   sees Will too when Jax and Will are out together.
-- - riding_beside says who: names only, never their watts or whether they're
--   paused, as friends_riding_with_friends does for someone not riding (watts
--   are still only for friends who are out too, or watching that rider).
-- - Only while the rider being watched is out with friends themselves, and only
--   riders who are friends with both of them (are_friends: nobody kept apart or
--   banned), so nobody learns of a friend's friend they don't know.
-- Run once over the schema; it can run again safely.

/**
 * Who is out riding beside p_rider now, as this friend of theirs may see: friends of both, newest beat first, at most
 * twelve. Nobody unless p_rider is this rider's friend and out riding with friends themselves.
 */
create or replace function public.riding_beside(p_rider uuid)
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select g.user_id, case when public.held_back('rider', g.user_id) then 'Rider' else p.display_name end
  from public.ride_ghosts g
  join public.profiles p on p.user_id = g.user_id
  where (select auth.uid()) is not null
    and g.user_id <> (select auth.uid())
    and g.user_id <> p_rider
    and g.at > now() - interval '15 seconds'
    and public.are_friends((select auth.uid()), p_rider)
    and exists (select 1 from public.ride_ghosts r where r.user_id = p_rider and r.at > now() - interval '15 seconds')
    and public.are_friends((select auth.uid()), g.user_id)
    and public.are_friends(p_rider, g.user_id)
  order by g.at desc, g.user_id
  limit 12
$$;

revoke execute on function public.riding_beside(uuid) from public, anon;
grant execute on function public.riding_beside(uuid) to authenticated;
