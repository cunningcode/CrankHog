-- The morning check-in (December 2026): once WHOOP has scored a rider's night, one note a day, "Your recovery is
-- in", that opens Home, where the readiness card keeps today's session or makes it easier. Off until the rider
-- turns it on (Settings → Connections → WHOOP → Morning check-in).
--
-- It goes through the texts function (*_friend_ride_texts.sql, supabase/functions/texts): a notification to each
-- of the rider's own devices registered in push_devices and, if they ask for it, a text to their proven number. A
-- text never says anything about their health; a notification says the recovery score. Once a day, from 5 AM to
-- 11 AM on the rider's own clock, for that morning's recovery only. A text counts against CrankHog's daily ceiling
-- (ride_texts_cap), and a number that replied STOP gets none.
-- Run once over the schema; it can run again safely.

alter table public.whoop_links
  add column if not exists morning_notify boolean not null default false,
  add column if not exists morning_text   boolean not null default false,
  add column if not exists morning_zone   text    not null default 'UTC',
  -- the last morning a check-in went for, on the rider's clock
  add column if not exists morning_day    date;

alter table public.ride_texts_sent drop constraint if exists ride_texts_sent_kind_check;
alter table public.ride_texts_sent add constraint ride_texts_sent_kind_check check (kind in ('code', 'ride', 'push', 'morning'));

-- The rider's own app ----------------------------------------------------------------------------------

/** This rider's morning check-in, and whether there's anywhere to send it: a device registered, a proven number. */
create or replace function public.whoop_morning()
returns table (notify boolean, by_text boolean, devices integer, has_number boolean)
language sql stable security definer set search_path = '' as $$
  select l.morning_notify, l.morning_text,
         (select count(*)::integer from public.push_devices d where d.user_id = l.user_id),
         exists (select 1 from public.ride_texts t where t.user_id = l.user_id and t.phone is not null and t.verified_at is not null and t.stopped_at is null)
    from public.whoop_links l
   where l.user_id = (select auth.uid());
$$;

/** Turns the notification and the text on or off; null leaves one as it is. `p_zone` is the rider's IANA zone. */
create or replace function public.whoop_set_morning(p_notify boolean, p_text boolean, p_zone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  zone text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_text and not exists (select 1 from public.ride_texts t where t.user_id = me and t.phone is not null and t.verified_at is not null and t.stopped_at is null) then
    raise exception 'Add your number first, in Settings → Community.' using errcode = 'P0001';
  end if;
  zone := case when p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone) then p_zone end;
  update public.whoop_links l
     set morning_notify = coalesce(p_notify, l.morning_notify),
         morning_text = coalesce(p_text, l.morning_text),
         morning_zone = coalesce(zone, l.morning_zone),
         updated_at = now()
   where l.user_id = me;
end $$;

-- The texts function (service role only) ---------------------------------------------------------------

/**
 * This morning's check-in for p_user, if one is due: the recovery score, and the number to text (null for no text).
 * Marked as sent as it's handed out, so asking twice never sends twice. The devices come from morning_devices.
 */
create or replace function public.whoop_morning_due(p_user uuid)
returns table (recovery integer, notify boolean, phone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  l public.whoop_links%rowtype;
  today date;
  score integer;
  num text;
begin
  select * into l from public.whoop_links w where w.user_id = p_user for update;
  if not found or not (l.morning_notify or l.morning_text) then
    return;
  end if;
  today := (now() at time zone l.morning_zone)::date;
  if l.morning_day = today or extract(hour from now() at time zone l.morning_zone) not between 5 and 10 then
    return;
  end if;
  select (h.data ->> 'recovery')::integer into score from public.whoop_health h where h.user_id = p_user and h.day = today;
  if score is null then
    return;
  end if;
  if l.morning_text and public.ride_texts_room() then
    select t.phone into num from public.ride_texts t
     where t.user_id = p_user and t.phone is not null and t.verified_at is not null and t.stopped_at is null;
    if num is not null then
      insert into public.ride_texts_sent (to_user, kind) values (p_user, 'morning');
    end if;
  end if;
  update public.whoop_links w set morning_day = today where w.user_id = p_user;
  return query select score, l.morning_notify, num;
end $$;

/** The rider's own devices, for a note to themselves. */
create or replace function public.morning_devices(p_user uuid)
returns table (endpoint text, kind text, p256dh text, auth text, sandbox boolean)
language sql stable security definer set search_path = '' as $$
  select d.endpoint, d.kind, d.p256dh, d.auth, d.sandbox from public.push_devices d where d.user_id = p_user;
$$;

-- The trigger -----------------------------------------------------------------------------------------

/**
 * A recovery came in for a rider with the check-in on: ask the function to send it. The function's address is the
 * friends' texts' own (`texts.ride_url` in Vault), with /morning/ for /ride/, so there's nothing new to set.
 */
create or replace function public.whoop_morning_on_recovery()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  if new.data ->> 'recovery' is null then
    return new;
  end if;
  begin
    if not exists (
      select 1 from public.whoop_links l
       where l.user_id = new.user_id and (l.morning_notify or l.morning_text)
         and new.day = (now() at time zone l.morning_zone)::date and l.morning_day is distinct from new.day
    ) then
      return new;
    end if;
    select decrypted_secret into target from vault.decrypted_secrets where name = 'texts.ride_url';
    if target is null or target !~ '^https://.*/ride/[^/]+$' then
      return new;
    end if;
    perform net.http_post(
      url := regexp_replace(target, '/ride/([^/]+)$', '/morning/\1'),
      body := jsonb_build_object('rider', new.user_id),
      headers := jsonb_build_object('Content-Type', 'application/json')
    );
  exception when others then
    raise warning 'crankhog: morning check-in not asked for: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists whoop_morning_on_recovery on public.whoop_health;
create trigger whoop_morning_on_recovery
  after insert or update of data on public.whoop_health
  for each row execute function public.whoop_morning_on_recovery();

-- Grants ----------------------------------------------------------------------------------------------

revoke execute on function public.whoop_morning() from public, anon;
grant execute on function public.whoop_morning() to authenticated;
revoke execute on function public.whoop_set_morning(boolean, boolean, text) from public, anon;
grant execute on function public.whoop_set_morning(boolean, boolean, text) to authenticated;
revoke execute on function public.whoop_morning_due(uuid) from public, anon, authenticated;
grant execute on function public.whoop_morning_due(uuid) to service_role;
revoke execute on function public.morning_devices(uuid) from public, anon, authenticated;
grant execute on function public.morning_devices(uuid) to service_role;
revoke execute on function public.whoop_morning_on_recovery() from public, anon, authenticated;
