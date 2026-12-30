-- Friends' runs, swims, gym sessions and everything else, treated as their rides are (December 2026; Will):
--   1. kudos, reactions and comments on them (sport_shares rows);
--   2. sessions a rider logged themselves (the Gym page, typed in, a FIT file), for those who turn it on
--      (Settings → Community → Sessions I log myself, community.shareSessions).
-- An app from before this goes on as it was: it never asks for the new table, and reads comments by the ride's id.

-- 1. Kudos and reactions, one table: a rider gives each kind once -------------------------------

create table public.sport_kudos (
  sport_id   uuid        not null references public.sport_shares (id) on delete cascade,
  user_id    uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  kind       text        not null default 'kudos' check (kind in ('kudos', 'fire', 'strong', 'hog', 'chapeau')),
  created_at timestamptz not null default now(),
  primary key (sport_id, user_id, kind)
);
create index sport_kudos_by_rider on public.sport_kudos (user_id);

alter table public.sport_kudos enable row level security;

-- as on rides: on sessions you can see (sport_shares' own policy applies inside), never from someone kept apart from you
create policy sport_kudos_read on public.sport_kudos for select to authenticated
  using (
    exists (select 1 from public.sport_shares s where s.id = sport_kudos.sport_id)
    and (user_id = (select auth.uid()) or not public.kept_apart((select auth.uid()), user_id))
  );
create policy sport_kudos_give on public.sport_kudos for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_banned((select auth.uid()))
    and exists (select 1 from public.sport_shares s where s.id = sport_kudos.sport_id)
  );
create policy sport_kudos_take_back on public.sport_kudos for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.sport_kudos from public, anon, authenticated;
grant select, insert, delete on public.sport_kudos to authenticated;

-- Comments stay in one table, so reporting, moderating and banning work on them as they are: each is on a ride or on a
-- session of another sport.
alter table public.comments alter column activity_id drop not null;
alter table public.comments add column sport_id uuid references public.sport_shares (id) on delete cascade;
alter table public.comments add constraint comments_on_one check (num_nonnulls(activity_id, sport_id) = 1);
create index comments_by_sport on public.comments (sport_id, created_at) where sport_id is not null;

drop policy comments_read on public.comments;
create policy comments_read on public.comments for select to authenticated
  using (
    (
      exists (select 1 from public.activities a where a.id = comments.activity_id)
      or exists (select 1 from public.sport_shares s where s.id = comments.sport_id)
    )
    and (
      user_id = (select auth.uid())
      or (not public.kept_apart((select auth.uid()), user_id) and not public.held_back('comment', id))
    )
  );

drop policy comments_write on public.comments;
create policy comments_write on public.comments for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_banned((select auth.uid()))
    and (
      exists (select 1 from public.activities a where a.id = comments.activity_id)
      or exists (select 1 from public.sport_shares s where s.id = comments.sport_id)
    )
  );

-- your own comment, or any comment on your own ride or session
drop policy comments_delete on public.comments;
create policy comments_delete on public.comments for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.activities a where a.id = comments.activity_id and a.user_id = (select auth.uid()))
    or exists (select 1 from public.sport_shares s where s.id = comments.sport_id and s.user_id = (select auth.uid()))
  );

-- As they were (*_hogbucks_shop_silly.sql, *_community_profiles.sql), and on the other sports too.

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
      left join public.activities a on a.id = c.activity_id
      left join public.sport_shares s on s.id = c.sport_id
      where c.id = new.target_id and public.are_friends(me, coalesce(a.user_id, s.user_id));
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
  elsif new.kind = 'hog_name' then
    -- a named star or hill (Hogbucks): a friend of its owner sees it
    select n.user_id, case n.kind when 'star' then 'Named star: ' else 'Named hill: ' end || n.name
        || coalesce(E'\nClimb: ' || n.course || ' ' || n.climb, '')
      into owner, body
      from public.hogbucks_names n
      where n.id = new.target_id and public.are_friends(me, n.user_id);
  elsif new.kind = 'hog_board' then
    -- a billboard on the reporter's own road (Hogbucks)
    select b.owner, 'Billboard on a friend''s road: ' || b.words
      into owner, body
      from public.hogbucks_boards b
      where b.id = new.target_id and b.friend = me;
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
          or exists (select 1 from public.comments c
                       left join public.activities a on a.id = c.activity_id
                       left join public.sport_shares s on s.id = c.sport_id
                     where c.user_id = p.user_id and public.are_friends(me, coalesce(a.user_id, s.user_id)))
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

create or replace function public.block_rider(p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_other is null or p_other = me or not exists (select 1 from auth.users where id = p_other) then
    return;
  end if;
  insert into public.blocks (blocker, blocked) values (me, p_other) on conflict do nothing;
  delete from public.friendships
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  delete from public.comments c using public.activities a
    where a.id = c.activity_id and a.user_id = me and c.user_id = p_other;
  delete from public.kudos k using public.activities a
    where a.id = k.activity_id and a.user_id = me and k.user_id = p_other;
  delete from public.reactions r using public.activities a
    where a.id = r.activity_id and a.user_id = me and r.user_id = p_other;
  -- the same on this rider's other sports
  delete from public.comments c using public.sport_shares s
    where s.id = c.sport_id and s.user_id = me and c.user_id = p_other;
  delete from public.sport_kudos k using public.sport_shares s
    where s.id = k.sport_id and s.user_id = me and k.user_id = p_other;
  delete from public.cheers where (from_user = p_other and to_user = me) or (from_user = me and to_user = p_other);
  delete from public.gifts where (from_user = p_other and to_user = me) or (from_user = me and to_user = p_other);
  delete from public.duels where (challenger = me and opponent = p_other) or (challenger = p_other and opponent = me);
  -- an invitation either of them sent the other goes; crews they're both in stay (each is hidden from the other there)
  delete from public.crew_members where user_id = me and status = 'invited' and invited_by = p_other;
  delete from public.crew_members where user_id = p_other and status = 'invited' and invited_by = me;
end $$;

create or replace function public.ban_rider(p_user uuid, p_reason text default null, p_on boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  if not p_on then
    delete from public.community_bans where user_id = p_user;
    return;
  end if;
  insert into public.community_bans (user_id, reason) values (p_user, p_reason)
    on conflict (user_id) do update set reason = excluded.reason;
  delete from public.friendships where p_user in (requester, addressee);
  delete from public.comments where user_id = p_user;
  delete from public.kudos where user_id = p_user;
  delete from public.reactions where user_id = p_user;
  delete from public.sport_kudos where user_id = p_user;
  delete from public.cheers where p_user in (from_user, to_user);
  delete from public.gifts where p_user in (from_user, to_user);
  delete from public.duels where p_user in (challenger, opponent);
  update public.profiles set status = null where user_id = p_user;
  -- their crews pass to someone else, or end
  for c in select id from public.crews where owner = p_user loop
    delete from public.crew_members where crew_id = c.id and user_id = p_user;
    update public.crews set owner = coalesce(
      (select m.user_id from public.crew_members m where m.crew_id = c.id and m.status = 'member' order by m.joined_at nulls last limit 1),
      owner)
      where id = c.id;
    delete from public.crews where id = c.id and owner = p_user;
  end loop;
  delete from public.crew_members where user_id = p_user;
  delete from public.custom_challenges where owner = p_user;
  delete from public.custom_challenge_members where user_id = p_user;
end $$;

-- the kudos awards count every sport's
create or replace function public.kudos_counts(p_other uuid default null)
returns table (given integer, received integer, recruits integer)
language sql stable security definer set search_path = '' as $$
  with k as (
    select k.user_id as giver, a.user_id as owner from public.kudos k join public.activities a on a.id = k.activity_id
      where (select auth.uid()) in (k.user_id, a.user_id)
    union all
    select k.user_id, s.user_id from public.sport_kudos k join public.sport_shares s on s.id = k.sport_id
      where k.kind = 'kudos' and (select auth.uid()) in (k.user_id, s.user_id)
  )
  select
    (select count(*)::int from k where k.giver = (select auth.uid()) and (p_other is null or k.owner = p_other) and k.owner <> (select auth.uid())),
    (select count(*)::int from k where k.owner = (select auth.uid()) and (p_other is null or k.giver = p_other) and k.giver <> (select auth.uid())),
    (select count(*)::int from public.profiles r where r.referred_by = (select auth.uid()))
  where p_other is null or public.are_friends((select auth.uid()), p_other)
$$;

-- 2. Sessions a rider logged themselves ---------------------------------------------------------

-- 'own-' and the activity's id on the rider's devices, beside Garmin's. Totals only: no copy, so no path.
alter table public.sport_shares drop constraint if exists sport_shares_share_id_check;
alter table public.sport_shares add constraint sport_shares_share_id_check check (share_id ~ '^(garmin-[0-9]{1,16}|own-[0-9A-Za-z_-]{1,64})$');
alter table public.sport_shares drop constraint if exists sport_shares_own_totals;
alter table public.sport_shares add constraint sport_shares_own_totals check (share_id not like 'own-%' or (path is null and garmin_shape is null and moving_s <= 86400));

-- The names a logged session can go by (src/core/community/session-share.ts SESSION_NAMES, checked by its test). Never the rider's own words:
-- these cards can't be reported one by one, so nothing written may reach a friend through them.
create function public.session_name(p_name text, p_sport text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when p_name in ('Run', 'Swim', 'Workout', 'Strength training', 'Cardio', 'Yoga', 'Pilates', 'Mobility', 'Stretching', 'Squash', 'Tennis', 'Padel', 'Pickleball', 'Badminton', 'Basketball', 'Soccer', 'Hockey', 'Golf', 'Boxing', 'Climbing', 'Hiking', 'Walking', 'Rowing', 'Elliptical', 'Skiing', 'Snowboarding', 'Skating', 'Surfing', 'Kayaking', 'Dancing') then p_name
    when p_sport = 'run' then 'Run'
    when p_sport = 'swim' then 'Swim'
    else 'Workout'
  end
$$;

create or replace function public.sport_shares_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.share_id like 'own-%' then
    -- nothing from Garmin to check it against; its name is one of ours
    new.name := public.session_name(new.name, new.sport);
    return new;
  end if;
  if not public.garmin_share_ok(new.user_id, new.share_id) then
    return null;
  end if;
  if exists (select 1 from public.activities a where a.user_id = new.user_id and a.ride_id = new.share_id) then
    return null;
  end if;
  new.name := coalesce(public.garmin_share_name(new.user_id, new.share_id), 'Activity · Garmin');
  return new;
end $$;

-- disconnecting Garmin takes down what came from Garmin, and leaves what the rider logged
create or replace function public.garmin_drop_activities(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.garmin_activities where user_id = p_user;
  update public.records
     set deleted = true, data = null, hash = null, blob_path = null,
         changed_at = greatest(now(), changed_at + interval '1 millisecond'), device_id = 'garmin-connect'
   where user_id = p_user and not deleted
     and (kind = 'db:garminActivities' or (kind = 'db:activities' and key like 'garmin-%'));
  -- what friends saw, found by its id (core/community/activity.ts GARMIN_RIDE_PREFIX), never its name
  delete from public.activities where user_id = p_user and kind in ('synced', 'garmin') and ride_id like 'garmin-%';
  delete from public.sport_shares where user_id = p_user and share_id like 'garmin-%';
end $$;

revoke execute on function public.session_name(text, text) from public, anon, authenticated;

-- 3. Every sport in Community is the rider's choice, off until they turn it on (Ray, 30 Dec 2026) ----------------------
-- Their runs, swims and the rest go in friends' feed and on their boards only with Settings → Community → Every sport in
-- Community on, which their app puts on their profile. Off (and for every app from before it), they stay on the profile.
-- Friends can't read each other's profile rows, so each share carries it (in_feed), kept by the database alone.
alter table public.profiles add column if not exists every_sport boolean not null default false;
grant insert (every_sport), update (every_sport) on public.profiles to authenticated;
alter table public.sport_shares add column if not exists in_feed boolean not null default false;
create index if not exists sport_shares_in_feed on public.sport_shares (started_at desc) where in_feed;

create or replace function public.sport_shares_in_feed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.in_feed := coalesce((select p.every_sport from public.profiles p where p.user_id = new.user_id), false);
  return new;
end $$;
-- named to run before sport_shares_guard (triggers go in name order), which may skip the row altogether
drop trigger if exists sport_shares_a_in_feed on public.sport_shares;
create trigger sport_shares_a_in_feed before insert or update on public.sport_shares
  for each row execute function public.sport_shares_in_feed();

create or replace function public.profiles_every_sport() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.sport_shares set in_feed = new.every_sport where user_id = new.user_id and in_feed is distinct from new.every_sport;
  return null;
end $$;
drop trigger if exists profiles_every_sport on public.profiles;
create trigger profiles_every_sport after update of every_sport on public.profiles
  for each row when (old.every_sport is distinct from new.every_sport) execute function public.profiles_every_sport();

revoke execute on function public.sport_shares_in_feed() from public, anon, authenticated;
revoke execute on function public.profiles_every_sport() from public, anon, authenticated;
