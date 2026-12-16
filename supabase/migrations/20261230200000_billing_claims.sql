-- Claims for the billing function's one-off actions (supabase/functions/billing; after *_ai_hosted_plans.sql): a key
-- is claimed once, so two deliveries of Paddle events at once (subscription.created and .activated close together, a
-- retry of a slow run) never both do it. Used for refunding a second subscription's payments (`refund:<txn>`), claimed
-- before the refund is asked for and let go of only where Paddle said no, so a later delivery can try again.
-- The claims sit in billing_events (*_ai_hosted.sql), beside the event ids, which never look like them, and go after
-- 90 days with them. Service role only. Safe to run again (create or replace).

-- this file's draft (never on hosted) answered a boolean and let go of any claim: replaced, as their shapes change
drop function if exists public.billing_claim(text, integer);
drop function if exists public.billing_release(text);

-- The claim on `p_key`, as the time it was made, for the call that made it; null for every call while another holds
-- it (and for no key). A claim older than `p_stale_seconds` (when given) is made afresh: its caller never got to finish
-- or let it go (its worker stopped).
create or replace function public.billing_claim(p_key text, p_stale_seconds integer default null)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  made timestamptz;
begin
  if p_key is null or p_key = '' then
    return null;
  end if;
  insert into public.billing_events as e (id) values (p_key)
  on conflict (id) do update set received_at = clock_timestamp()
    where p_stale_seconds is not null and e.received_at < now() - make_interval(secs => p_stale_seconds)
  returning e.received_at into made;
  return made;
end $$;

-- A claim let go of by the call that made it (`p_made`, what billing_claim gave it): what it was for didn't happen,
-- and can be tried again. A claim made afresh since by another call is that call's, and stays.
create or replace function public.billing_release(p_key text, p_made timestamptz)
returns void
language sql security definer set search_path = '' as $$
  delete from public.billing_events where id = p_key and received_at = p_made;
$$;

revoke execute on function public.billing_claim(text, integer) from public, anon, authenticated;
revoke execute on function public.billing_release(text, timestamptz) from public, anon, authenticated;
grant execute on function public.billing_claim(text, integer) to service_role;
grant execute on function public.billing_release(text, timestamptz) to service_role;
