-- intervals.icu through the rider's CrankHog account (December 2026), for the web and iPhone apps: the Mac app keeps
-- the rider's own API key, and a page has nowhere safe for one. The sign-in lives in the intervals-oauth Edge
-- Function (supabase/functions/intervals-oauth), which keeps the token here and passes activities and planned
-- sessions through; none of them are kept.
--
-- Only the Edge Function reads and writes the token (as service_role, through the functions below). It's in Vault as
-- 'intervals/<user_id>/access', which get_my_secrets can't reach (it only reads names starting '<user_id>/'), so no
-- app ever holds it. intervals.icu's tokens don't run out, so there's no refresh.
--
-- A sign-in works as WHOOP's does (*_whoop.sql): the callback parks the token under the sign-in with a one-time claim
-- (only its hash is kept), and the app finishes under its own session (intervals_finish), only for the account that
-- started it. Deleting the account deletes everything (the rows go with auth.users; a trigger empties Vault).

create table public.intervals_links (
  user_id      uuid        primary key references auth.users (id) on delete cascade,
  -- intervals.icu's id for the athlete. One CrankHog account each: signing in again there replaces the token before.
  athlete_id   text        not null unique check (athlete_id ~ '^[A-Za-z0-9]{1,40}$'),
  -- intervals.icu refused the token: the rider must connect again.
  refused_at   timestamptz,
  connected_at timestamptz not null default now()
);

alter table public.intervals_links enable row level security;
revoke all on public.intervals_links from public, anon, authenticated;

-- A sign-in under way. Gone once finished, and after an hour either way.
create table public.intervals_pending (
  state      text        primary key check (state ~ '^[A-Za-z0-9]{32}$'),
  user_id    uuid        not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  taken_at   timestamptz,
  athlete_id text        check (athlete_id ~ '^[A-Za-z0-9]{1,40}$'),
  claim_hash text        unique check (claim_hash ~ '^[0-9a-f]{64}$'),
  parked_at  timestamptz
);

alter table public.intervals_pending enable row level security;
revoke all on public.intervals_pending from public, anon, authenticated;

create function public.intervals_put_secret(p_name text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  sid uuid;
begin
  select id into sid from vault.secrets where name = p_name;
  if sid is null then
    perform vault.create_secret(p_value, p_name);
  else
    perform vault.update_secret(sid, p_value);
  end if;
end $$;

create function public.intervals_links_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name = 'intervals/' || old.user_id::text || '/access';
  return old;
end $$;

create trigger intervals_links_after_delete
  after delete on public.intervals_links
  for each row execute function public.intervals_links_after_delete();

create function public.intervals_pending_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name = 'intervals/pending/' || old.state || '/access';
  return old;
end $$;

create trigger intervals_pending_after_delete
  after delete on public.intervals_pending
  for each row execute function public.intervals_pending_after_delete();

create function public.intervals_prune()
returns void
language sql security definer set search_path = '' as $$
  delete from public.intervals_pending where created_at < now() - interval '1 hour';
$$;

-- For the Edge Function (service_role) --------------------------------------------------------

-- A sign-in starting. 'too-many': ten in the last hour is plenty.
create function public.intervals_begin(p_user uuid, p_state text)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.intervals_prune();
  if (select count(*) from public.intervals_pending where user_id = p_user) >= 10 then
    return 'too-many';
  end if;
  insert into public.intervals_pending (state, user_id) values (p_state, p_user);
  return 'ok';
end $$;

-- Uses up (once) the sign-in a callback finishes: false for one older than 30 minutes, taken already or unknown.
create function public.intervals_take(p_state text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.intervals_pending set taken_at = now()
   where state = p_state and taken_at is null and created_at > now() - interval '30 minutes';
  return found;
end $$;

create function public.intervals_park(p_state text, p_athlete text, p_claim_hash text, p_token text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.intervals_pending set athlete_id = p_athlete, claim_hash = p_claim_hash, parked_at = now()
   where state = p_state and taken_at is not null and parked_at is null;
  if not found then
    raise exception 'intervals: no sign-in to park';
  end if;
  perform public.intervals_put_secret('intervals/pending/' || p_state || '/access', p_token);
end $$;

-- 'ok', 'taken' (that intervals.icu account is another CrankHog account's), 'mismatch' (started by another CrankHog
-- account) or 'expired'. A sign-in that didn't link is dropped and its token forgotten.
create function public.intervals_finish(p_user uuid, p_claim_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.intervals_pending%rowtype;
  token text;
  answer text := 'ok';
begin
  perform public.intervals_prune();
  select * into p from public.intervals_pending
   where claim_hash = p_claim_hash and parked_at > now() - interval '30 minutes'
   for update;
  if not found then
    return 'expired';
  end if;
  select s.decrypted_secret into token from vault.decrypted_secrets s where s.name = 'intervals/pending/' || p.state || '/access';
  if p.user_id <> p_user then
    answer := 'mismatch';
  elsif exists (select 1 from public.intervals_links l where l.athlete_id = p.athlete_id and l.user_id <> p_user) then
    answer := 'taken';
  elsif token is null then
    answer := 'expired';
  else
    perform public.intervals_put_secret('intervals/' || p_user::text || '/access', token);
    insert into public.intervals_links (user_id, athlete_id) values (p_user, p.athlete_id)
    on conflict (user_id) do update set athlete_id = excluded.athlete_id, refused_at = null, connected_at = now();
  end if;
  delete from public.intervals_pending where state = p.state;
  return answer;
end $$;

-- The rider's token, or null when they aren't connected or intervals.icu refused it.
create function public.intervals_token(p_user uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'intervals/' || l.user_id::text || '/access')
    from public.intervals_links l
   where l.user_id = p_user and l.refused_at is null;
$$;

-- intervals.icu refused `p_token`: marked only while it's still the one on file (the rider may have connected again).
create function public.intervals_refused(p_user uuid, p_token text)
returns void
language sql security definer set search_path = '' as $$
  update public.intervals_links l set refused_at = now()
   where l.user_id = p_user
     and (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'intervals/' || p_user::text || '/access') is not distinct from p_token;
$$;

create function public.intervals_unlink(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.intervals_pending where user_id = p_user;
  delete from public.intervals_links where user_id = p_user;
end $$;

-- For the rider's apps --------------------------------------------------------------------------

create function public.intervals_status()
returns table (connected boolean, refused boolean, connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select true, l.refused_at is not null, l.connected_at
    from public.intervals_links l
   where l.user_id = (select auth.uid());
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke execute on function public.intervals_put_secret(text, text) from public, anon, authenticated;
revoke execute on function public.intervals_links_after_delete() from public, anon, authenticated;
revoke execute on function public.intervals_pending_after_delete() from public, anon, authenticated;
revoke execute on function public.intervals_prune() from public, anon, authenticated;
revoke execute on function public.intervals_begin(uuid, text) from public, anon, authenticated;
revoke execute on function public.intervals_take(text) from public, anon, authenticated;
revoke execute on function public.intervals_park(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.intervals_finish(uuid, text) from public, anon, authenticated;
revoke execute on function public.intervals_token(uuid) from public, anon, authenticated;
revoke execute on function public.intervals_refused(uuid, text) from public, anon, authenticated;
revoke execute on function public.intervals_unlink(uuid) from public, anon, authenticated;
revoke execute on function public.intervals_status() from public, anon;

grant execute on function public.intervals_begin(uuid, text) to service_role;
grant execute on function public.intervals_take(text) to service_role;
grant execute on function public.intervals_park(text, text, text, text) to service_role;
grant execute on function public.intervals_finish(uuid, text) to service_role;
grant execute on function public.intervals_token(uuid) to service_role;
grant execute on function public.intervals_refused(uuid, text) to service_role;
grant execute on function public.intervals_unlink(uuid) to service_role;
grant execute on function public.intervals_status() to authenticated;
