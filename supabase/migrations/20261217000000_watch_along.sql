-- CrankHog community (December 2026): watch a friend ride, live.
--
-- - A rider who lets friends watch (Settings → Community, on by default) gets a
--   room for each ride: a private Realtime channel named watch:<rider>:<key>,
--   the key new each ride (watch_set), so nobody can listen in by guessing a
--   name, and a ride's room is never the next one's. The rider's own app sends
--   the ride into it (Broadcast, about every two seconds and only while someone
--   is watching), and is the only one who may send into it (watch_send).
-- - A friend gets the room's name from watch_join, which says no unless they're
--   friends (are_friends: nobody kept apart, nobody banned), the rider lets
--   friends watch, and the room is open (the corner button closes it to anyone
--   new for the rest of the ride; whoever is in stays). Joining is written down
--   (watch_guests), and only a guest of the room as it is now reads it
--   (watch_read).
-- - Everything a watcher says goes through the database, never straight into
--   a channel, so whoever reads it knows who really said it: watch_here (I'm
--   here, I've gone) and watch_cheer (a cheer of up to 120 characters, or an
--   emote). The database passes it on in the room's stands, a second channel
--   (watch:<rider>:<key>:stands) that no app may send into, so not even the
--   rider can put words in a watcher's mouth. Cheers are kept two days in
--   watch_cheers, so they can be reported (kind watch_cheer) and the moderator
--   sees them; then they go.
-- - At launch with no ride on, an app shuts a room it never got to close
--   (watch_reset), unless the account is riding now on another device.
-- - A block or a ban takes effect on the next thing the blocked rider says, and
--   the rider's app gives the room a new key at once (watch_set with p_new), so
--   the blocked rider is left in a room nobody uses.
-- - friends_now() says whether each friend can be watched now (watch_open).
-- - In the dashboard, Realtime → Settings → "Allow public access" should be off
--   (docs/CLOUD.md); the keyed names keep rooms private even while it's on.
-- Run once over the schema; it can run again safely.

alter table public.profiles add column if not exists watch_open boolean not null default false;
alter table public.profiles add column if not exists watch_key text;
-- written only through watch_set, never the table: no column grant

create table if not exists public.watch_guests (
  rider     uuid        not null references auth.users (id) on delete cascade,
  watcher   uuid        not null references auth.users (id) on delete cascade,
  key       text        not null,
  joined_at timestamptz not null default now(),
  -- the last time they said they were here (watch_here), at most every ten seconds
  seen_at   timestamptz not null default now(),
  primary key (rider, watcher)
);

create table if not exists public.watch_cheers (
  id         uuid        primary key default gen_random_uuid(),
  rider      uuid        not null references auth.users (id) on delete cascade,
  from_user  uuid        not null references auth.users (id) on delete cascade,
  body       text        check (body is null or char_length(body) between 1 and 120),
  emote      text        check (emote is null or emote ~ '^[a-z][a-z-]{1,23}$'),
  created_at timestamptz not null default now(),
  check ((body is null) <> (emote is null))
);

create index if not exists watch_cheers_recent on public.watch_cheers (from_user, created_at);
create index if not exists watch_cheers_old on public.watch_cheers (created_at);

alter table public.watch_guests enable row level security;
alter table public.watch_cheers enable row level security;
revoke all on public.watch_guests from public, anon, authenticated;
revoke all on public.watch_cheers from public, anon, authenticated;

-- Reports and limits ----------------------------------------------------------------------

alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check
  check (kind in ('ride', 'comment', 'rider', 'cheer', 'gift', 'crew', 'challenge', 'crew_post', 'crew_race', 'crew_list_item', 'watch_cheer'));

alter table public.community_limits drop constraint if exists community_limits_what_check;
alter table public.community_limits add constraint community_limits_what_check
  check (what in ('crew', 'crew_invite', 'challenge', 'challenge_invite', 'duel', 'cheer', 'gift', 'wave', 'crew_post', 'crew_bet', 'crew_race', 'crew_list', 'crew_square', 'crew_join', 'friend_ask', 'rider_search', 'watch_join', 'watch_cheer'));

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
      when 'watch_join' then 'That''s a lot of rides watched for one day. Try again tomorrow.'
      when 'watch_cheer' then 'That''s a lot of cheering for one day. Try again tomorrow.'
      else 'That''s a lot of invitations for one day. Try again tomorrow.' end
      using errcode = '54000';
  end if;
  insert into public.community_limits (user_id, what, n) values (p_user, p_what, p_n);
end $$;

-- Who may watch whom ------------------------------------------------------------------------

/**
 * The rider a room's name is for, its key, and whether it's the room's stands (where the database alone speaks for
 * watchers); nulls for any other channel's name.
 */
create or replace function public.watch_room_of(p_topic text, out rider uuid, out key text, out stands boolean)
language plpgsql immutable set search_path = '' as $$
begin
  if p_topic ~ '^watch:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[A-Za-z0-9]{16,40}(:stands)?$' then
    rider := split_part(p_topic, ':', 2)::uuid;
    key := split_part(p_topic, ':', 3);
    stands := p_topic like '%:stands';
  end if;
end $$;

/** The name of a rider's room as it is now, or null while they don't let friends watch. */
create or replace function public.watch_topic(p_rider uuid) returns text
language sql stable security definer set search_path = '' as $$
  select 'watch:' || p.user_id::text || ':' || p.watch_key from public.profiles p where p.user_id = p_rider and p.watch_key is not null
$$;

/** True when this rider may stay in `p_rider`'s room: friends, nobody kept apart, and the rider still lets friends watch. */
create or replace function public.may_watch(p_rider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and p_rider <> (select auth.uid())
    and public.are_friends((select auth.uid()), p_rider)
    and exists (select 1 from public.profiles p where p.user_id = p_rider and p.watch_key is not null)
$$;

/** True when this rider joined `p_rider`'s room as it is now (watch_join) and may still be in it. */
create or replace function public.watch_guest(p_rider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.may_watch(p_rider) and exists (
    select 1 from public.watch_guests g join public.profiles p on p.user_id = g.rider
    where g.rider = p_rider and g.watcher = (select auth.uid()) and g.key = p.watch_key
  )
$$;

/** Who may read a room (Realtime asks once, as each rider joins it): its rider, and its guests as it is now. */
create or replace function public.watch_may_read(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
begin
  select * into r from public.watch_room_of(p_topic);
  if r.rider is null then
    return false;
  end if;
  if r.rider = (select auth.uid()) then
    return true;
  end if;
  return public.watch_guest(r.rider) and exists (select 1 from public.profiles p where p.user_id = r.rider and p.watch_key = r.key);
end $$;

/**
 * Only the rider sends into their room: the ride, a high five, a boot, the room closing. Nobody sends into its stands:
 * only the database does (realtime.send), for watchers.
 */
create or replace function public.watch_may_send(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
begin
  select * into r from public.watch_room_of(p_topic);
  return r.rider is not null and r.rider = (select auth.uid()) and not r.stands;
end $$;

drop policy if exists watch_read on realtime.messages;
create policy watch_read on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.watch_may_read((select realtime.topic())));

drop policy if exists watch_send on realtime.messages;
create policy watch_send on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'broadcast' and public.watch_may_send((select realtime.topic())));

-- The rider ---------------------------------------------------------------------------------

/**
 * The rider's room for this ride. `p_open` null: friends can't watch at all (Settings → Community, or the terms not
 * agreed), and the room goes. Otherwise open to friends or closed to anyone new (`p_open`), with a new key when
 * `p_new` (a ride starting, or someone blocked mid-ride) or when there's none. Returns the room's name, or null.
 */
create or replace function public.watch_set(p_open boolean, p_new boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_open is null then
    update public.profiles set watch_open = false, watch_key = null where user_id = me;
    delete from public.watch_guests where rider = me;
    return null;
  end if;
  update public.profiles
    set watch_open = p_open,
        watch_key = case when coalesce(p_new, false) or watch_key is null
                         then replace(gen_random_uuid()::text, '-', '')
                         else watch_key end
    where user_id = me;
  if coalesce(p_new, false) then
    delete from public.watch_guests where rider = me;
  end if;
  return public.watch_topic(me);
end $$;

/**
 * At launch with no ride on: shuts a room the app never got to close (a crash, a quit mid-ride, a Mac asleep on the
 * trainer), or with `p_off` takes it away, unless this account is riding now (its stamp fresh, core/community/riding.ts
 * RIDING_STALE_MS), which would be another of its devices mid-ride.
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
  if exists (select 1 from public.profiles p where p.user_id = me and p.riding_at > now() - interval '25 minutes') then
    return;
  end if;
  if coalesce(p_off, false) then
    update public.profiles set watch_open = false, watch_key = null where user_id = me;
    delete from public.watch_guests where rider = me;
  else
    update public.profiles set watch_open = false where user_id = me and watch_open;
  end if;
end $$;

-- Watchers ----------------------------------------------------------------------------------

/**
 * Joins a friend's room: its name, or null with why not ('closed', 'off'; a friend who isn't one any more, or anyone
 * kept apart, gets 'off' too, so it says nothing about blocks). Counted, 200 a day.
 */
create or replace function public.watch_join(p_rider uuid, out topic text, out refused text)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.may_watch(p_rider) then
    refused := 'off';
    return;
  end if;
  select * into p from public.profiles where user_id = p_rider;
  -- someone already in may come back through a closed door (a dropped connection, a page reloaded)
  if not p.watch_open and not exists (select 1 from public.watch_guests g where g.rider = p_rider and g.watcher = me and g.key = p.watch_key) then
    refused := 'closed';
    return;
  end if;
  perform public.count_towards_limit(me, 'watch_join', 200);
  delete from public.watch_guests where joined_at < now() - interval '1 day';
  insert into public.watch_guests (rider, watcher, key, seen_at) values (p_rider, me, p.watch_key, now() - interval '1 minute')
    on conflict (rider, watcher) do update set key = excluded.key, joined_at = now(), seen_at = now() - interval '1 minute';
  topic := 'watch:' || p_rider::text || ':' || p.watch_key;
end $$;

/**
 * Tells the room this rider is here (`p_on`, about every 30 s while watching) or has gone, in its stands. Quietly does
 * nothing for someone who isn't a guest of the room as it is now, and says "here" at most every ten seconds. The first
 * "here" after joining says so (`first`), so the rider's app sends the ride's hello again even to a watcher it still
 * had on the sky (one back from a page that closed without saying goodbye).
 */
create or replace function public.watch_here(p_rider uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  first boolean := false;
  sent int;
begin
  if me is null or not public.watch_guest(p_rider) then
    return;
  end if;
  if coalesce(p_on, false) then
    select g.seen_at < g.joined_at into first from public.watch_guests g where g.rider = p_rider and g.watcher = me;
    update public.watch_guests set seen_at = now()
      where rider = p_rider and watcher = me and seen_at < now() - interval '10 seconds';
    get diagnostics sent = row_count;
    if sent = 0 then
      return;
    end if;
  else
    delete from public.watch_guests where rider = p_rider and watcher = me;
  end if;
  perform realtime.send(jsonb_build_object('from', me, 'on', coalesce(p_on, false), 'first', coalesce(first, false)), 'here', public.watch_topic(p_rider) || ':stands', true);
end $$;

/**
 * A cheer (up to 120 characters) or an emote for the rider, from a guest of their room. One a second, 600 a day;
 * kept two days. Returns its id, which a report names.
 */
create or replace function public.watch_cheer(p_rider uuid, p_body text, p_emote text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b text := nullif(btrim(coalesce(p_body, '')), '');
  e text := nullif(btrim(coalesce(p_emote, '')), '');
  cid uuid;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.watch_guest(p_rider) then
    -- a refusal in words (the app takes 42501 for being signed out)
    raise exception 'You''re not watching that ride any more.' using errcode = 'P0001';
  end if;
  if (b is null) = (e is null) then
    raise exception 'A cheer is words or an emote.' using errcode = '22023';
  end if;
  if b is not null and char_length(b) > 120 then
    raise exception 'Keep a cheer to 120 characters.' using errcode = '22023';
  end if;
  -- one at a time per rider, so the pace holds
  perform pg_advisory_xact_lock(hashtext('crankhog.watch'), hashtext(me::text));
  if exists (select 1 from public.watch_cheers where from_user = me and created_at > now() - interval '1 second') then
    raise exception 'Slow down a little.' using errcode = '54000';
  end if;
  perform public.count_towards_limit(me, 'watch_cheer', 600);
  delete from public.watch_cheers where created_at < now() - interval '2 days';
  insert into public.watch_cheers (rider, from_user, body, emote) values (p_rider, me, b, e) returning id into cid;
  perform realtime.send(
    jsonb_strip_nulls(jsonb_build_object('id', cid, 'from', me, 'body', b, 'emote', e)),
    'cheer', public.watch_topic(p_rider) || ':stands', true);
  return cid;
end $$;

-- friends_now gains watch_open: whether a friend's ride can be watched now (dropped first: a new column in what it
-- returns; older apps read the columns they know by name)
drop function if exists public.friends_now();
create function public.friends_now()
returns table (user_id uuid, status text, riding_at timestamptz, hills jsonb, seen_at timestamptz, watch_open boolean)
language sql stable security definer set search_path = '' as $$
  select p.user_id, case when public.held_back('rider', p.user_id) then null else p.status end, p.riding_at, p.card -> 'hills', p.seen_at,
         p.watch_open and p.watch_key is not null
  from public.profiles p
  where p.user_id <> (select auth.uid()) and public.are_friends((select auth.uid()), p.user_id)
$$;

-- Reports -----------------------------------------------------------------------------------

/** As before (*_crew_race_fixes.sql), and live cheers (watch_cheer). */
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

/** As before (*_crew_race_fixes.sql), and a live cheer taken down is deleted. */
create or replace function public.moderate(p_report uuid, p_action text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
begin
  select * into r from public.reports where id = p_report;
  if not found then
    return 'No report with that id.';
  end if;
  if p_action not in ('remove', 'dismiss', 'ban') then
    raise exception 'The action is remove, dismiss or ban.';
  end if;
  if p_action = 'dismiss' then
    update public.reports set status = 'dismissed', resolved_at = now()
      where kind = r.kind and target_id = r.target_id and status <> 'dismissed';
    return 'Dismissed: it shows again.';
  end if;
  if r.kind = 'comment' then
    delete from public.comments where id = r.target_id;
  elsif r.kind = 'cheer' then
    delete from public.cheers where id = r.target_id;
  elsif r.kind = 'gift' then
    delete from public.gifts where id = r.target_id;
  elsif r.kind = 'crew' then
    update public.crews set name = 'Crew' where id = r.target_id;
  elsif r.kind = 'challenge' then
    update public.custom_challenges set title = 'Challenge' where id = r.target_id;
  elsif r.kind = 'crew_post' then
    delete from public.crew_posts where id = r.target_id;
  elsif r.kind = 'crew_race' then
    update public.crew_races set name = 'Race', info = null,
      bike_course = case when bike_course is null then null else jsonb_set(bike_course, '{name}', '"Bike course"') end,
      run_course = case when run_course is null then null else jsonb_set(run_course, '{name}', '"Run course"') end,
      swim_course = case when swim_course is null then null else jsonb_set(swim_course, '{name}', '"Swim course"') end
      where id = r.target_id;
  elsif r.kind = 'watch_cheer' then
    delete from public.watch_cheers where id = r.target_id;
  elsif r.kind = 'crew_list_item' then
    delete from public.crew_race_list_items where id = r.target_id;
  elsif r.kind = 'rider' then
    update public.profiles set display_name = 'Rider', photo = null, status = null, card = card - 'race' - 'coach' - 'wrapped' where user_id = r.rider;
    update public.crew_race_entries set card = card #- '{line,note}' #- '{coach,note}' where user_id = r.rider and card is not null;
  end if;
  -- it stays down, even if an earlier report of it was dismissed; a crew or challenge shows again under its plain name
  update public.reports
    set status = 'removed', resolved_at = now()
    where kind = r.kind and target_id = r.target_id and status <> 'removed';
  if p_action = 'ban' and r.rider is not null then
    perform public.ban_rider(r.rider, 'report ' || r.id);
    return 'Taken down, and the rider is out of Community.';
  end if;
  return 'Taken down.';
end $$;

-- Who may call what -------------------------------------------------------------------------

revoke execute on function public.watch_room_of(text) from public, anon;
revoke execute on function public.watch_topic(uuid) from public, anon, authenticated;
revoke execute on function public.may_watch(uuid) from public, anon, authenticated;
revoke execute on function public.watch_guest(uuid) from public, anon, authenticated;
-- the Realtime policies call these as the rider joining or sending
revoke execute on function public.watch_may_read(text) from public, anon;
revoke execute on function public.watch_may_send(text) from public, anon;
grant execute on function public.watch_room_of(text) to authenticated;
grant execute on function public.watch_may_read(text) to authenticated;
grant execute on function public.watch_may_send(text) to authenticated;

revoke execute on function public.watch_set(boolean, boolean) from public, anon;
revoke execute on function public.watch_reset(boolean) from public, anon;
revoke execute on function public.watch_join(uuid) from public, anon;
revoke execute on function public.watch_here(uuid, boolean) from public, anon;
revoke execute on function public.watch_cheer(uuid, text, text) from public, anon;
revoke execute on function public.friends_now() from public, anon;
grant execute on function public.watch_set(boolean, boolean) to authenticated;
grant execute on function public.watch_reset(boolean) to authenticated;
grant execute on function public.watch_join(uuid) to authenticated;
grant execute on function public.watch_here(uuid, boolean) to authenticated;
grant execute on function public.watch_cheer(uuid, text, text) to authenticated;
grant execute on function public.friends_now() to authenticated;
