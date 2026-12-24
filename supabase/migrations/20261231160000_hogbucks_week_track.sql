-- Home's velodrome: the Hogbucks each rider earned this week, over their head
-- on the track (features/home/Velodrome.tsx). The rider's own and every
-- friend's they may see, under the lifetime meter's switches
-- (hogbucks_social_sees, *_hogbucks_social.sql): sharing rides with friends,
-- the card showing the meter, not held back, not banned. Only Hogbucks earned
-- from minutes trained (`earned` rows, the meter's), from the start of the
-- rider's own week (Monday 00:00 on their clock, which the app sends) to now.
-- Never a balance. Run once over the schema; it can run again safely.

/**
 * The rider and the friends whose Hogbucks they may see, each with what they earned from `p_from` to now, the same
 * shape as hogbucks_social_boards (`meter` the number). `p_from` must be within the last eight days.
 */
create or replace function public.hogbucks_week_track(p_from timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_from is null or p_from > now() or p_from < now() - interval '8 days' then
    raise exception 'Not this week.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'period', 'week',
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'meter', public.hogbucks_social_earned(r.user_id, p_from, null)) order by r.user_id)
      from (
        select me as user_id
        union
        select case when f.requester = me then f.addressee else f.requester end
          from public.friendships f where f.status = 'accepted' and me in (f.requester, f.addressee)
      ) r
      where public.hogbucks_social_sees(r.user_id)
        and exists (select 1 from public.hogbucks_wallets w where w.user_id = r.user_id)
    ), '[]'::jsonb)
  );
end $$;

revoke execute on function public.hogbucks_week_track(timestamptz) from public, anon;
grant execute on function public.hogbucks_week_track(timestamptz) to authenticated;
