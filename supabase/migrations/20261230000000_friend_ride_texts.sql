-- CrankHog community (December 2026): a text, or a push notification, when a
-- friend starts riding.
--
-- - Push notifications (free): each device that turns on "Notify me when
--   friends ride" registers itself in push_devices: a browser's Web Push
--   subscription (the web app, on iPhone once it's on the Home Screen), or an
--   APNs token (the iPhone app). The texts function sends both, from the same
--   trigger, under the same rules as the texts below but with no cost ceiling.
--   A device that's gone (the push service says so) is deleted. The Mac app
--   needs none of this: it notices friends starting while it's open.
--
-- - A rider who wants them gives a mobile number in Settings → Community →
--   Texts when friends ride, proves it with a 6-digit code texted to it, and
--   from then on gets one text when a friend starts riding: "CrankHog: Jo just
--   started riding." The texts go out through the `texts` Edge Function
--   (supabase/functions/texts/, Twilio), which alone sends anything.
-- - A ride's start is the moment its rider's "Riding now" stamp
--   (profiles.riding_at) goes on after being off or stale (25 minutes, as
--   readers trust it). A trigger asks the function, with the rider's id only,
--   through `texts.ride_url` in Vault (<project>/functions/v1/texts/ride/<TEXTS_SECRET>);
--   until that's set, nothing goes. The function asks ride_texts_due for whom
--   to text, which records each text as it hands it out, so a text is only
--   ever given once.
-- - Who gets one: riders with a proven number and texts on, who are friends
--   with the rider (are_friends: nobody kept apart or banned), never about a
--   rider a report holds back or who turned "Text my friends when I start" off
--   (on unless they say not), only while the rider shares rides (the stamp
--   needs that too). Never between 9 PM and 7 AM on the friend's own clock,
--   at most one about the same rider every 6 hours, and 10 a day to anyone.
-- - The number is never readable by any app: the rider's own app sees its last
--   four digits. It goes to Twilio to be texted, and nowhere else. Forget my
--   number deletes the row; so does deleting the account. A number Twilio says
--   replied STOP is switched off here too (ride_texts_stopped).
-- - Cost has a ceiling: `texts.daily_cap` in Vault (default 300) caps every
--   text sent, codes included, in any 24 hours; a rider can ask for 5 codes a
--   day, one a minute, with 5 tries at each.
-- Run once over the schema; it can run again safely.

create extension if not exists pg_net with schema extensions;

create table if not exists public.ride_texts (
  user_id      uuid        primary key references auth.users (id) on delete cascade,
  -- the proven number, E.164 (+15552345678); null until a code proves one
  phone        text        check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at  timestamptz,
  texts_on     boolean     not null default false,
  -- texts to this rider's friends when they start riding: on unless they say not
  tell_friends boolean     not null default true,
  -- the rider's own clock, for the quiet hours
  time_zone    text        not null default 'UTC',
  -- a code waiting to be typed: the number it went to and its hash (sha-256 of the user id and the code)
  code_phone   text        check (code_phone is null or code_phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash    text,
  code_until   timestamptz,
  code_tries   smallint    not null default 0,
  code_sent_at timestamptz,
  codes_day    date,
  codes_today  smallint    not null default 0,
  -- Twilio said this number replied STOP
  stopped_at   timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.ride_texts enable row level security;
revoke all on public.ride_texts from public, anon, authenticated;

-- every text handed out, codes included: the limits and the cost ceiling read it
create table if not exists public.ride_texts_sent (
  id      bigint      generated always as identity primary key,
  to_user uuid        not null references auth.users (id) on delete cascade,
  about   uuid        references auth.users (id) on delete cascade,
  kind    text        not null check (kind in ('code', 'ride', 'push')),
  at      timestamptz not null default now()
);
create index if not exists ride_texts_sent_at on public.ride_texts_sent (at);
create index if not exists ride_texts_sent_to on public.ride_texts_sent (to_user, at);
alter table public.ride_texts_sent enable row level security;
revoke all on public.ride_texts_sent from public, anon, authenticated;

/** The most texts of any kind in 24 hours, from Vault (`texts.daily_cap`), else 300. */
create or replace function public.ride_texts_cap()
returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = 'texts.daily_cap';
  if v ~ '^[0-9]{1,6}$' then
    return v::integer;
  end if;
  return 300;
end $$;

create or replace function public.ride_texts_room()
returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.ride_texts_sent s where s.kind <> 'push' and s.at > now() - interval '24 hours') < public.ride_texts_cap()
$$;

-- The rider's own app ----------------------------------------------------------------------------------

/** This rider's texts: the number's last four digits, whether texts are on, whether a code is waiting. */
create or replace function public.ride_texts_me()
returns table (phone_end text, verified boolean, texts_on boolean, tell_friends boolean, code_waiting boolean, stopped boolean)
language sql stable security definer set search_path = '' as $$
  select right(t.phone, 4), t.verified_at is not null and t.phone is not null, t.texts_on, t.tell_friends,
         t.code_hash is not null and t.code_until > now(), t.stopped_at is not null
  from public.ride_texts t
  where t.user_id = (select auth.uid())
$$;

/**
 * Turns texts on or off (on only with a proven number; after a STOP, Twilio itself keeps refusing until the
 * rider texts START), and whether friends get a text when this rider starts. Null leaves a field as it is.
 * `p_zone` is the rider's IANA zone.
 */
create or replace function public.ride_texts_set(p_on boolean, p_tell boolean, p_zone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  zone text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  zone := case when p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone) then p_zone end;
  insert into public.ride_texts as t (user_id, tell_friends, time_zone)
    values (me, coalesce(p_tell, true), coalesce(zone, 'UTC'))
    on conflict on constraint ride_texts_pkey do update
      set texts_on = case when p_on is null then t.texts_on else p_on and t.phone is not null and t.verified_at is not null end,
          stopped_at = case when p_on then null else t.stopped_at end,
          tell_friends = coalesce(p_tell, t.tell_friends),
          time_zone = coalesce(zone, t.time_zone),
          updated_at = now();
  if p_on and not exists (select 1 from public.ride_texts t where t.user_id = me and t.verified_at is not null and t.phone is not null) then
    raise exception 'Add your number first.' using errcode = 'P0001';
  end if;
end $$;

/** Forgets this rider's number, and with it their texts. Whether friends hear when they start stays. */
create or replace function public.ride_texts_forget()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.ride_texts t
    set phone = null, verified_at = null, texts_on = false, code_phone = null, code_hash = null, code_until = null,
        code_tries = 0, stopped_at = null, updated_at = now()
    where t.user_id = me;
end $$;

-- The texts function (service role only) ---------------------------------------------------------------

/**
 * A code for p_user to `p_phone`: kept as its hash for 10 minutes. Returns null when it may go, or the words
 * saying why not (a minute between codes, 5 a day, CrankHog's daily ceiling). Records the text it allows.
 */
create or replace function public.ride_texts_code_begin(p_user uuid, p_phone text, p_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  t public.ride_texts;
begin
  -- US and Canadian numbers only: the toll-free number texts nowhere else, and no SMS pumping abroad
  if p_phone is null or p_phone !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    return 'That doesn’t look like a US or Canadian mobile number.';
  end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    return 'Something went wrong. Try again.';
  end if;
  insert into public.ride_texts (user_id) values (p_user) on conflict do nothing;
  select * into t from public.ride_texts r where r.user_id = p_user for update;
  if t.code_sent_at > now() - interval '1 minute' then
    return 'A code is on its way. Wait a minute before asking for another.';
  end if;
  if t.codes_day = (now() at time zone 'utc')::date and t.codes_today >= 5 then
    return 'That’s five codes today. Try again tomorrow.';
  end if;
  if not public.ride_texts_room() then
    return 'CrankHog has sent all the texts it can today. Try again tomorrow.';
  end if;
  update public.ride_texts r
    set code_phone = p_phone, code_hash = p_hash, code_until = now() + interval '10 minutes', code_tries = 0,
        code_sent_at = now(),
        codes_today = case when r.codes_day = (now() at time zone 'utc')::date then r.codes_today + 1 else 1 end,
        codes_day = (now() at time zone 'utc')::date,
        updated_at = now()
    where r.user_id = p_user;
  insert into public.ride_texts_sent (to_user, kind) values (p_user, 'code');
  return null;
end $$;

/** A code that didn't go after all (Twilio refused it): the next may go at once. */
create or replace function public.ride_texts_code_failed(p_user uuid)
returns void
language sql security definer set search_path = '' as $$
  update public.ride_texts r set code_hash = null, code_until = null, code_sent_at = null where r.user_id = p_user
$$;

/**
 * Checks a code typed by p_user (as its hash). Right: the number is proven, texts are on, and 'ok' comes back.
 * Otherwise the words to show.
 */
create or replace function public.ride_texts_code_check(p_user uuid, p_hash text, p_zone text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  t public.ride_texts;
  zone text;
begin
  select * into t from public.ride_texts r where r.user_id = p_user for update;
  if t.user_id is null or t.code_hash is null or t.code_until <= now() then
    return 'That code has run out. Ask for a new one.';
  end if;
  if t.code_tries >= 5 then
    return 'Too many tries. Ask for a new code.';
  end if;
  if t.code_hash <> p_hash then
    update public.ride_texts r set code_tries = r.code_tries + 1 where r.user_id = p_user;
    return 'That isn’t the code. Check the text and try again.';
  end if;
  zone := case when p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone) then p_zone end;
  update public.ride_texts r
    set phone = r.code_phone, verified_at = now(), texts_on = true, stopped_at = null,
        time_zone = coalesce(zone, r.time_zone),
        code_phone = null, code_hash = null, code_until = null, code_tries = 0, updated_at = now()
    where r.user_id = p_user;
  return 'ok';
end $$;

/**
 * Whom to text now that p_rider has started riding: each friend's number and the rider's name as friends see it.
 * Each text is recorded as it's handed out, so asking twice never texts twice. Nothing about a rider not riding
 * now, not sharing, held back, banned or who turned it off.
 */
create or replace function public.ride_texts_due(p_rider uuid)
returns table (to_user uuid, phone text, rider_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  rname text;
  room integer;
begin
  select p.display_name into rname
  from public.profiles p
  where p.user_id = p_rider
    and p.share_rides
    and p.riding_at > now() - interval '25 minutes'
    and not public.is_banned(p_rider)
    and not public.held_back('rider', p_rider)
    and coalesce((select t.tell_friends from public.ride_texts t where t.user_id = p_rider), true);
  if not found then
    return;
  end if;
  -- one at a time per rider, so two calls for one start can't both hand the same texts out
  perform pg_advisory_xact_lock(hashtextextended('ride_texts:' || p_rider::text, 0));
  room := public.ride_texts_cap() - (select count(*) from public.ride_texts_sent s where s.kind <> 'push' and s.at > now() - interval '24 hours');
  if room <= 0 then
    return;
  end if;
  return query
    with due as (
      select t.user_id, t.phone
      from public.ride_texts t
      where t.texts_on and t.phone is not null and t.verified_at is not null and t.stopped_at is null
        and t.user_id <> p_rider
        and public.are_friends(t.user_id, p_rider)
        and not public.is_banned(t.user_id)
        and extract(hour from now() at time zone t.time_zone) between 7 and 20
        and not exists (select 1 from public.ride_texts_sent s
                        where s.to_user = t.user_id and s.about = p_rider and s.kind = 'ride' and s.at > now() - interval '6 hours')
        and (select count(*) from public.ride_texts_sent s
             where s.to_user = t.user_id and s.kind = 'ride' and s.at > now() - interval '24 hours') < 10
      order by t.verified_at
      limit room
    ), sent as (
      insert into public.ride_texts_sent (to_user, about, kind)
      select d.user_id, p_rider, 'ride' from due d
      returning ride_texts_sent.to_user
    )
    select d.user_id, d.phone, coalesce(rname, 'Rider') from due d join sent s on s.to_user = d.user_id;
end $$;

/** Twilio says this number replied STOP: no more texts to it until the rider turns them on again. */
create or replace function public.ride_texts_stopped(p_phone text)
returns void
language sql security definer set search_path = '' as $$
  update public.ride_texts t set texts_on = false, stopped_at = now(), updated_at = now() where t.phone = p_phone
$$;


-- Push notifications -----------------------------------------------------------------------------------

create table if not exists public.push_devices (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users (id) on delete cascade,
  -- 'web': a Web Push subscription (endpoint, p256dh, auth); 'apns': an iPhone app's device token (endpoint)
  kind       text        not null check (kind in ('web', 'apns')),
  endpoint   text        not null unique check (length(endpoint) <= 1024),
  p256dh     text        check (p256dh is null or p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth       text        check (auth is null or auth ~ '^[A-Za-z0-9_-]{16,32}$'),
  -- an APNs token from a development build, found when production refuses it
  sandbox    boolean     not null default false,
  -- the device's own clock, for the quiet hours
  time_zone  text        not null default 'UTC',
  created_at timestamptz not null default now(),
  check (kind = 'apns' or (p256dh is not null and auth is not null)),
  check (kind <> 'web' or endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com|push\.services\.mozilla\.com)/'),
  check (kind <> 'apns' or endpoint ~ '^[0-9a-f]{64,200}$')
);
create index if not exists push_devices_user on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;

/** This device wants a notification when a friend starts riding (an endpoint already here moves to this rider). */
create or replace function public.push_register(p_kind text, p_endpoint text, p_p256dh text, p_auth text, p_zone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  zone text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  zone := case when p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone) then p_zone end;
  insert into public.push_devices as d (user_id, kind, endpoint, p256dh, auth, time_zone)
    values (me, p_kind, p_endpoint, p_p256dh, p_auth, coalesce(zone, 'UTC'))
    on conflict (endpoint) do update
      set user_id = me, kind = excluded.kind, p256dh = excluded.p256dh, auth = excluded.auth,
          time_zone = excluded.time_zone, sandbox = case when d.user_id = me then d.sandbox else false end;
  -- ten devices a rider at most: the oldest go
  delete from public.push_devices d
  where d.user_id = me
    and d.id not in (select x.id from public.push_devices x where x.user_id = me order by x.created_at desc limit 10);
end $$;

/** This device doesn't want them any more, or another account is signing in on it: whoever holds the endpoint is that device. */
create or replace function public.push_unregister(p_endpoint text)
returns void
language sql security definer set search_path = '' as $$
  -- whoever is signed in on the device now: the endpoint is the device's own (it signs another account out of it)
  delete from public.push_devices d where d.endpoint = p_endpoint and (select auth.uid()) is not null
$$;

/** Whether this device is registered for this rider. */
create or replace function public.push_registered(p_endpoint text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.push_devices d where d.endpoint = p_endpoint and d.user_id = (select auth.uid()))
$$;

/**
 * Which devices to notify now that p_rider has started riding, under the texts' rules (friends only, nobody held
 * back or banned, Text my friends when I start, quiet hours on each device's clock, one about the same rider every
 * 6 hours and 10 a day to anyone, counting texts and pushes together). Each friend's push is recorded as it's handed
 * out. Never counts against the texts' cost ceiling.
 */
create or replace function public.ride_push_due(p_rider uuid)
returns table (endpoint text, kind text, p256dh text, auth text, sandbox boolean, rider_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  rname text;
begin
  select p.display_name into rname
  from public.profiles p
  where p.user_id = p_rider
    and p.share_rides
    and p.riding_at > now() - interval '25 minutes'
    and not public.is_banned(p_rider)
    and not public.held_back('rider', p_rider)
    and coalesce((select t.tell_friends from public.ride_texts t where t.user_id = p_rider), true);
  if not found then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ride_push:' || p_rider::text, 0));
  return query
    with friends as (
      select distinct d.user_id
      from public.push_devices d
      where d.user_id <> p_rider
        and public.are_friends(d.user_id, p_rider)
        and not public.is_banned(d.user_id)
        and extract(hour from now() at time zone d.time_zone) between 7 and 20
        and not exists (select 1 from public.ride_texts_sent s
                        where s.to_user = d.user_id and s.about = p_rider and s.kind in ('ride', 'push') and s.at > now() - interval '6 hours')
        and (select count(*) from public.ride_texts_sent s
             where s.to_user = d.user_id and s.kind in ('ride', 'push') and s.at > now() - interval '24 hours') < 10
    ), sent as (
      insert into public.ride_texts_sent (to_user, about, kind)
      select f.user_id, p_rider, 'push' from friends f
      returning ride_texts_sent.to_user
    )
    select d.endpoint, d.kind, d.p256dh, d.auth, d.sandbox, coalesce(rname, 'Rider')
    from public.push_devices d
    join sent s on s.to_user = d.user_id
    where extract(hour from now() at time zone d.time_zone) between 7 and 20;
end $$;

/**
 * The Mac app's own notes (no push service reaches it): given the friends it saw start riding, the ones the
 * caller may hear about now by ride_push_due's rules (friends only, the rider sharing with Tell my friends when
 * I start on, quiet hours on the caller's clock, one about a rider every 6 hours and 10 a day across texts and
 * notes), each recorded as a 'push' send so this Mac, the caller's phone and their texts share the limits.
 */
create or replace function public.ride_alert_claim(p_riders uuid[], p_zone text)
returns table (rider uuid, rider_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  zone text;
  r uuid;
  rname text;
  room int;
begin
  if me is null or p_riders is null then
    return;
  end if;
  zone := coalesce(case when p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone) then p_zone end, 'UTC');
  if extract(hour from now() at time zone zone) not between 7 and 20 then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ride_alert:' || me::text, 0));
  for r in select distinct x.id from unnest(p_riders[1:20]) as x(id) where x.id is not null and x.id <> me loop
    select count(*) into room from public.ride_texts_sent s
      where s.to_user = me and s.kind in ('ride', 'push') and s.at > now() - interval '24 hours';
    exit when room >= 10;
    select p.display_name into rname
    from public.profiles p
    where p.user_id = r
      and p.share_rides
      and p.riding_at > now() - interval '25 minutes'
      and not public.is_banned(r)
      and not public.held_back('rider', r)
      and coalesce((select t.tell_friends from public.ride_texts t where t.user_id = r), true)
      and public.are_friends(me, r)
      and not public.is_banned(me);
    continue when not found;
    -- the same lock ride_push_due takes, so a note from the server and this one never both go
    perform pg_advisory_xact_lock(hashtextextended('ride_push:' || r::text, 0));
    continue when exists (select 1 from public.ride_texts_sent s
                          where s.to_user = me and s.about = r and s.kind in ('ride', 'push') and s.at > now() - interval '6 hours');
    insert into public.ride_texts_sent (to_user, about, kind) values (me, r, 'push');
    rider := r;
    rider_name := coalesce(rname, 'Rider');
    return next;
  end loop;
end $$;

/** A push service says this device is gone. */
create or replace function public.push_gone(p_endpoint text)
returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices d where d.endpoint = p_endpoint
$$;

/** An APNs token production refused but the sandbox took: a development build's. */
create or replace function public.push_sandbox(p_endpoint text)
returns void
language sql security definer set search_path = '' as $$
  update public.push_devices d set sandbox = true where d.endpoint = p_endpoint and d.kind = 'apns'
$$;

-- The trigger -----------------------------------------------------------------------------------------

/** A rider's "Riding now" stamp went on after being off or stale: ask the function to text their friends. */
create or replace function public.ride_texts_on_ride()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  if new.riding_at is null
     or (old.riding_at is not null and old.riding_at > new.riding_at - interval '25 minutes') then
    return new;
  end if;
  begin
    -- nobody to text or notify: no call at all
    if not exists (select 1 from public.ride_texts t where t.texts_on and t.user_id <> new.user_id)
       and not exists (select 1 from public.push_devices d where d.user_id <> new.user_id) then
      return new;
    end if;
    select decrypted_secret into target from vault.decrypted_secrets where name = 'texts.ride_url';
    if target is null or target !~ '^https://' then
      return new;
    end if;
    perform net.http_post(
      url := target,
      body := jsonb_build_object('rider', new.user_id),
      headers := jsonb_build_object('Content-Type', 'application/json')
    );
  exception when others then
    raise warning 'crankhog: ride texts not asked for: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists ride_texts_on_ride on public.profiles;
create trigger ride_texts_on_ride
  after update of riding_at on public.profiles
  for each row execute function public.ride_texts_on_ride();

-- Old records: a week of sends is all the limits read ---------------------------------------------------

create extension if not exists pg_cron;
select cron.schedule('ride-texts-sweep', '41 4 * * *', $$delete from public.ride_texts_sent where at < now() - interval '7 days'$$);

-- Grants ----------------------------------------------------------------------------------------------

revoke execute on function public.ride_texts_cap() from public, anon, authenticated;
revoke execute on function public.ride_texts_room() from public, anon, authenticated;
revoke execute on function public.ride_texts_code_begin(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.ride_texts_code_failed(uuid) from public, anon, authenticated;
revoke execute on function public.ride_texts_code_check(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.ride_texts_due(uuid) from public, anon, authenticated;
revoke execute on function public.ride_texts_stopped(text) from public, anon, authenticated;
revoke execute on function public.ride_texts_on_ride() from public, anon, authenticated;
revoke execute on function public.ride_push_due(uuid) from public, anon, authenticated;
revoke execute on function public.push_gone(text) from public, anon, authenticated;
revoke execute on function public.push_sandbox(text) from public, anon, authenticated;

revoke execute on function public.ride_texts_me() from public, anon;
grant execute on function public.ride_texts_me() to authenticated;
revoke execute on function public.ride_texts_set(boolean, boolean, text) from public, anon;
grant execute on function public.ride_texts_set(boolean, boolean, text) to authenticated;
revoke execute on function public.ride_texts_forget() from public, anon;
grant execute on function public.ride_texts_forget() to authenticated;
revoke execute on function public.push_register(text, text, text, text, text) from public, anon;
grant execute on function public.push_register(text, text, text, text, text) to authenticated;
revoke execute on function public.push_unregister(text) from public, anon;
grant execute on function public.push_unregister(text) to authenticated;
revoke execute on function public.push_registered(text) from public, anon;
grant execute on function public.push_registered(text) to authenticated;
revoke execute on function public.ride_alert_claim(uuid[], text) from public, anon;
grant execute on function public.ride_alert_claim(uuid[], text) to authenticated;
