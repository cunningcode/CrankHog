-- CrankHog Community: finding riders by name (December 2026).
--
-- - A rider can be found by name (profiles.findable): Settings → Community,
--   on by default in the app from this version on. Profiles from before start
--   unfindable and stay so until the rider's app (with the switch in it) says
--   otherwise, so nobody on an older version, with no way to turn it off,
--   turns up in a search.
-- - search_riders(q) finds riders with a word in their name starting with each
--   word of q, for a rider with a profile of their own (one in Community): anyone findable, and this rider's own friends, requests either
--   way and crew-mates whatever their switch says. Each comes with their name
--   and photo only (what a friend request already shows), where they stand with
--   this rider, how many friends they share, and whether they share a crew.
--   Nobody kept apart either way, banned, held back by a report or still called
--   "Rider" comes up. Twenty at most, people this rider knows first; 300
--   searches a day (rider_search in community_limits), so it's no way to list
--   everyone.
-- - ask_rider(id) asks one of them to be friends: the same request and answers
--   as add_friend, counted with crew-mate asks (friend_ask, fifty new requests
--   a day), and 'not_found' for anyone who can't be found by name and isn't in
--   a crew with this rider, so it says nothing about who exists.
-- Run once over the schema; it can run again safely.

alter table public.profiles add column if not exists findable boolean not null default false;
grant insert (findable), update (findable) on public.profiles to authenticated;

alter table public.community_limits drop constraint if exists community_limits_what_check;
alter table public.community_limits add constraint community_limits_what_check
  check (what in ('crew', 'crew_invite', 'challenge', 'challenge_invite', 'duel', 'cheer', 'gift', 'wave', 'crew_post', 'crew_bet', 'crew_race', 'crew_list', 'crew_square', 'crew_join', 'friend_ask', 'rider_search'));

create or replace function public.count_towards_limit(p_user uuid, p_what text, p_cap integer, p_n integer default 1)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_n <= 0 then
    return;
  end if;
  -- one at a time per rider, so two at once can't both squeeze under the cap
  perform pg_advisory_xact_lock(hashtext('crankhog.limits'), hashtext(p_user::text));
  delete from public.community_limits where user_id = p_user and at < now() - interval '2 days';
  if coalesce((select sum(l.n) from public.community_limits l where l.user_id = p_user and l.what = p_what and l.at > now() - interval '1 day'), 0) + p_n > p_cap then
    raise exception '%', case p_what
      when 'crew' then 'You''ve started ten crews today. Try again tomorrow.'
      when 'challenge' then 'You''ve set ten challenges today. Try again tomorrow.'
      when 'duel' then 'You''ve started ten duels today. Try again tomorrow.'
      when 'cheer' then 'That''s a lot of cheers for one day. Try again tomorrow.'
      when 'gift' then 'That''s a lot of workouts sent for one day. Try again tomorrow.'
      when 'wave' then 'That''s a lot of waving for one day. Try again tomorrow.'
      when 'crew_post' then 'That''s a lot of posts for one day. Try again tomorrow.'
      when 'crew_bet' then 'That''s a lot of bets for one day. Try again tomorrow.'
      when 'crew_race' then 'That''s a lot of races set for one day. Try again tomorrow.'
      when 'crew_list' then 'That''s a lot added to the lists for one day. Try again tomorrow.'
      when 'crew_square' then 'That''s a lot of settling up for one day. Try again tomorrow.'
      when 'crew_join' then 'That''s a lot of crew codes tried for one day. Try again tomorrow.'
      when 'friend_ask' then 'That''s a lot of friend requests for one day. Try again tomorrow.'
      when 'rider_search' then 'That''s a lot of searching for one day. Try again tomorrow.'
      else 'That''s a lot of invitations for one day. Try again tomorrow.' end
      using errcode = '54000';
  end if;
  insert into public.community_limits (user_id, what, n) values (p_user, p_what, p_n);
end $$;

/**
 * Riders whose name has a word starting with each word of the search (up to
 * four words, two letters or more in all), with where they stand with this
 * rider: 'friend', 'incoming' (they asked), 'outgoing' (this rider asked) or
 * 'none'. Too short a search, or one by an account with no profile (never in
 * Community), finds nobody and isn't counted.
 */
create or replace function public.search_riders(p_query text)
returns table (user_id uuid, display_name text, photo text, relation text, friends_in_common integer, shares_crew boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  words text[];
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  words := array(
    select w from regexp_split_to_table(lower(trim(left(coalesce(p_query, ''), 60))), '\s+') as w
    where w <> '' limit 4
  );
  -- only a rider in Community searches it, as only one there is found: no profile, no names
  if char_length(array_to_string(words, '')) < 2 or public.is_banned(me)
     or not exists (select 1 from public.profiles p where p.user_id = me) then
    return;
  end if;
  perform public.count_towards_limit(me, 'rider_search', 300);
  return query
  with mine as (
    select case when f.requester = me then f.addressee else f.requester end as other, f.status, f.requester = me as mine_asked
    from public.friendships f
    where f.requester = me or f.addressee = me
  ),
  named as (
    select p.user_id, p.display_name, p.photo, p.findable
    from public.profiles p
    where p.user_id <> me
      and p.display_name <> 'Rider'
      -- each word starts a word of the name; anything but a letter or digit is matched as itself
      and (select bool_and(p.display_name ~* ('\m' || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g'))) from unnest(words) as w)
  ),
  found as (
    select n.user_id, n.display_name, n.photo,
           case when m.status = 'accepted' then 'friend' when m.mine_asked then 'outgoing' when m.status is not null then 'incoming' else 'none' end as relation,
           public.share_a_crew(me, n.user_id) as crew,
           n.findable
    from named n
    left join mine m on m.other = n.user_id
    where not public.is_banned(n.user_id)
      and not public.kept_apart(me, n.user_id)
      and not public.held_back('rider', n.user_id)
  )
  select fd.user_id, fd.display_name, fd.photo, fd.relation,
         (select count(*)::int
            from public.friendships g
            join mine k on k.status = 'accepted'
              and ((g.requester = fd.user_id and g.addressee = k.other) or (g.addressee = fd.user_id and g.requester = k.other))
           where g.status = 'accepted'),
         fd.crew
  from found fd
  where fd.findable or fd.relation <> 'none' or fd.crew
  order by (fd.relation = 'friend') desc, (fd.relation <> 'none') desc, fd.crew desc, 5 desc, lower(fd.display_name), fd.user_id
  limit 20;
end $$;

/**
 * Asks a rider found by name to be friends. The same answers as add_friend:
 * 'not_found' for anyone who can't be found by name (or is held back by a
 * report) and isn't in a crew with this rider, or is kept apart from them.
 */
create or replace function public.ask_rider(p_other uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing public.friendships;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where user_id = me) then
    return 'no_profile';
  end if;
  if public.is_banned(me) then
    return 'banned';
  end if;
  if p_other is null then
    return 'not_found';
  end if;
  if p_other = me then
    return 'self';
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_other and p.findable and not public.held_back('rider', p_other))
     and not public.share_a_crew(me, p_other) then
    return 'not_found';
  end if;
  if exists (select 1 from public.blocks where blocker = me and blocked = p_other) then
    return 'blocked';
  end if;
  if public.kept_apart(me, p_other) then
    return 'not_found';
  end if;
  -- one ask at a time per pair, as ask_crewmate takes it
  perform pg_advisory_xact_lock(hashtext('crankhog.friend'), hashtext(least(me, p_other)::text || greatest(me, p_other)::text));
  select * into existing from public.friendships f
    where (f.requester = me and f.addressee = p_other) or (f.requester = p_other and f.addressee = me);
  if found then
    if existing.status = 'accepted' then
      return 'already';
    end if;
    if existing.requester = p_other then
      update public.friendships set status = 'accepted', accepted_at = now()
        where requester = p_other and addressee = me;
      return 'accepted';
    end if;
    return 'pending';
  end if;
  -- only a new request counts; one made at the same moment by add_friend (which doesn't take the lock) wins
  begin
    perform public.count_towards_limit(me, 'friend_ask', 50);
    insert into public.friendships (requester, addressee) values (me, p_other);
  exception when unique_violation then
    return 'pending';
  end;
  return 'requested';
end $$;

revoke execute on function public.search_riders(text) from public, anon;
revoke execute on function public.ask_rider(uuid) from public, anon;
grant execute on function public.search_riders(text) to authenticated;
grant execute on function public.ask_rider(uuid) to authenticated;
