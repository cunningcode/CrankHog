-- CrankHog Hogbucks (December 2026, Ray's ask): the cuck chair, another ride on
-- the Your cloud shelf (core/hogbucks/shop.ts `cloud-chair`): an oxblood
-- wingback armchair with a floor lamp, which a watcher sits in instead of a
-- cloud. Kept for good, 4,500 (Ray's plan: 3,000 half again). watch_here
-- already takes any `cloud-…` ride the watcher owns (20261223040000), so the
-- price list is all that's new. The iPhone build never sells it, never says
-- it's on, and draws a friend in one on a plain cloud; that's the app's to
-- do, so nothing here knows which device is asking.
-- Run once over the schema; it can run again safely.

insert into public.hogbucks_prices (item, price, kind, days, active, secret) values
  ('cloud-chair', 4500, 'keep', null, true, false)
on conflict (item) do nothing;
