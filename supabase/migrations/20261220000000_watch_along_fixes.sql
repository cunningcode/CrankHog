-- CrankHog community (December 2026): watching a ride live, the review's leftovers.
--
-- - A rider watching a friend's ride can report someone else watching it whom
--   they aren't friends with, from that watcher's cloud (reports_before_insert:
--   two guests of the same room; the rider reporting one of their own guests
--   was already covered, as friends).
-- - watch_reset leaves the room alone while anyone has said they're watching in
--   the last two minutes, as well as while the account is riding: a long pause
--   lets "Riding now" lapse (core/community/riding.ts), and another device's
--   launch then closed the door on a ride still going.
-- - *_watch_along.sql runs again over itself, but not over a database that ran
--   an early draft of it (watch_room_of gained an out column since): such a
--   database (a local stack, never hosted) wants `npx supabase@3.4.0 db reset`.
-- Run once over the schema; it can run again safely.

/** As in *_watch_along.sql, and a co-watcher can be reported from their cloud. */
create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  owner uuid;
  body text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  new.reporter := me;
  new.status := 'open';
  new.created_at := now();
  new.resolved_at := null;
  -- one at a time per reporter, so the daily limit holds
  perform pg_advisory_xact_lock(hashtext('crankhog.reports'), hashtext(me::text));
  if exists (select 1 from public.reports where reporter = me and kind = new.kind and target_id = new.target_id and status = 'open') then
    return null;
  end if;
  if (select count(*) from public.reports where reporter = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'That''s a lot of reports for one day. Email crankhogapp@gmail.com instead.';
  end if;

  if new.kind = 'ride' then
    select a.user_id, 'Ride: ' || a.name || coalesce(E'\nNotes: ' || (a.detail ->> 'notes'), '')
        || coalesce(E'\nCoach shout-out: ' || (a.extras #>> '{shoutout,text}'), '')
      into owner, body
      from public.activities a
      where a.id = new.target_id and public.are_friends(me, a.user_id);
  elsif new.kind = 'comment' then
    select c.user_id, c.body
      into owner, body
      from public.comments c
      join public.activities a on a.id = c.activity_id
      where c.id = new.target_id and public.are_friends(me, a.user_id);
  elsif new.kind = 'cheer' then
    select c.from_user, 'Cheer: ' || c.body
      into owner, body
      from public.cheers c
      where c.id = new.target_id and c.to_user = me;
  elsif new.kind = 'gift' then
    -- the description, step names and cues are in the file, and the ride shows and speaks them
    select g.from_user, 'Gifted workout: ' || g.name || coalesce(E'\nNote: ' || g.note, '')
        || coalesce(E'\nThe workout file (its first 1,500 characters):\n' || left(g.workout ->> 'zwo', 1500), '')
      into owner, body
      from public.gifts g
      where g.id = new.target_id and g.to_user = me;
  elsif new.kind = 'crew' then
    select c.owner, 'Crew name: ' || c.name
      into owner, body
      from public.crews c
      where c.id = new.target_id and public.in_crew(c.id, me, true);
  elsif new.kind = 'challenge' then
    select c.owner, 'Challenge name: ' || c.title
      into owner, body
      from public.custom_challenges c
      where c.id = new.target_id and public.in_challenge(c.id, me, true);
  elsif new.kind = 'crew_post' then
    -- the picture's path: the moderator opens it in the Storage browser
    -- the picture's path and eTag: the moderator opens it in the Storage browser, and a picture swapped since is a new report
    select p.author, 'Smack board post: ' || coalesce(p.body, '(no words)') || coalesce(E'\nSticker: ' || p.sticker, '')
        || coalesce(E'\nPicture: crankhog/' || p.picture
                    || coalesce(' (eTag ' || (select o.metadata ->> 'eTag' from storage.objects o where o.bucket_id = 'crankhog' and o.name = p.picture) || ')', ''), '')
      into owner, body
      from public.crew_posts p
      where p.id = new.target_id and p.kind = 'post' and public.in_crew(p.crew_id, me);
  elsif new.kind = 'crew_race' then
    select r.set_by, 'Crew race: ' || r.name || coalesce(E'\nRace facts: ' || left(r.info::text, 1500), '')
        || coalesce(E'\nCourses: ' || nullif(concat_ws(' / ', r.swim_course ->> 'name', r.bike_course ->> 'name', r.run_course ->> 'name'), ''), '')
      into owner, body
      from public.crew_races r
      where r.id = new.target_id and public.in_crew(r.crew_id, me);
  elsif new.kind = 'watch_cheer' then
    -- a live cheer: the rider it was said to, or a friend of theirs who was watching too
    select c.from_user, 'Live cheer: ' || coalesce(c.body, '(emote) ' || c.emote)
      into owner, body
      from public.watch_cheers c
      where c.id = new.target_id and (c.rider = me or public.are_friends(me, c.rider));
  elsif new.kind = 'crew_list_item' then
    select i.author, case i.list when 'week' then 'Race week list: ' else 'Packing list: ' end || i.body
      into owner, body
      from public.crew_race_list_items i
      join public.crew_races r on r.id = i.race_id
      where i.id = new.target_id and public.in_crew(r.crew_id, me);
  else
    -- a friend, a request either way, someone you blocked, someone whose comment you can see, or a crew-mate
    -- the photo's fingerprint, so a new photo isn't taken for the one the moderator already found fine
    select p.user_id, 'Name: ' || p.display_name || case when p.photo is not null then E'\nPhoto: yes (' || left(md5(p.photo), 8) || ')' else E'\nPhoto: none' end
        || coalesce(E'\nStatus: ' || p.status, '') || coalesce(E'\nRace: ' || (p.card #>> '{race,name}'), '')
        || coalesce(E'\nCoach: ' || (p.card #>> '{coach,name}'), '')
        -- only the notes the reporter could see: shared cards in races of their own crews
        || coalesce(E'\nCoach''s notes on their race lines: '
                    || (select string_agg(concat_ws(' / ', e.card #>> '{line,note}', e.card #>> '{coach,note}'), ' / ')
                          from public.crew_race_entries e join public.crew_races cr on cr.id = e.race_id
                          where e.user_id = p.user_id and e.shares and public.in_crew(cr.crew_id, me)
                            and public.in_crew(cr.crew_id, p.user_id) and not public.held_back('rider', p.user_id)
                            and coalesce(e.card #>> '{line,note}', e.card #>> '{coach,note}') is not null), '')
      into owner, body
      from public.profiles p
      where p.user_id = new.target_id
        and (
          exists (select 1 from public.friendships f where (f.requester = me and f.addressee = p.user_id) or (f.requester = p.user_id and f.addressee = me))
          or exists (select 1 from public.blocks b where b.blocker = me and b.blocked = p.user_id)
          or exists (select 1 from public.comments c join public.activities a on a.id = c.activity_id
                     where c.user_id = p.user_id and public.are_friends(me, a.user_id))
          or exists (select 1 from public.crew_members x join public.crew_members y on y.crew_id = x.crew_id
                     where x.user_id = me and y.user_id = p.user_id)
          or exists (select 1 from public.custom_challenge_members x join public.custom_challenge_members y on y.challenge_id = x.challenge_id
                     where x.user_id = me and y.user_id = p.user_id)
          -- watching the same friend's ride, friends or not (their cloud's menu), or one watching the reporter's own
          or exists (select 1 from public.watch_guests x join public.watch_guests y on y.rider = x.rider
                     where x.watcher = me and y.watcher = p.user_id)
          or exists (select 1 from public.watch_guests g where g.rider = me and g.watcher = p.user_id)
        );
  end if;
  if owner is null or owner = me then
    raise exception 'That isn''t there to report any more.';
  end if;
  -- only now, once it's something this rider can see: already taken down for good needs no new report
  if exists (select 1 from public.reports where kind = new.kind and target_id = new.target_id and status = 'removed') then
    return null;
  end if;
  -- the moderator already found this, as it is now, fine
  if exists (select 1 from public.reports where reporter = me and kind = new.kind and target_id = new.target_id
               and status = 'dismissed' and content = left(body, 2000)) then
    return null;
  end if;
  new.rider := owner;
  new.content := left(body, 2000);
  return new;
end $$;

/**
 * As in *_watch_along.sql, and the room stays while anyone has said they're watching in the last two minutes: a long
 * pause lets the riding stamp lapse, and the ride's still going.
 */
create or replace function public.watch_reset(p_off boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.user_id = me and p.riding_at > now() - interval '25 minutes')
     or exists (select 1 from public.watch_guests g where g.rider = me and g.seen_at > now() - interval '2 minutes') then
    return;
  end if;
  if coalesce(p_off, false) then
    update public.profiles set watch_open = false, watch_key = null where user_id = me;
    delete from public.watch_guests where rider = me;
  else
    update public.profiles set watch_open = false where user_id = me and watch_open;
  end if;
end $$;

revoke execute on function public.reports_before_insert() from public, anon, authenticated;
revoke execute on function public.watch_reset(boolean) from public, anon;
grant execute on function public.watch_reset(boolean) to authenticated;
