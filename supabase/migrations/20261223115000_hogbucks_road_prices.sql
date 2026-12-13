-- The road packs start at 1,000 Hogbucks (Ray, 13 December 2026: "i think we should start these prices at 1000").
-- Snow, rain, fog, the sandstorm and the meteor shower were 800 and the fireworks 600; the rest of the shelf was
-- 1,500 and up already. Whoever bought one keeps it; only the price moves, and the apps read prices from here, so
-- 2.3.0 shows the new ones at once (core/hogbucks/shop.ts matches, and its test reads this file).
-- Run once over the schema; it can run again safely (and never lowers a price set higher since).
update public.hogbucks_prices set price = 1000 where item in ('road-snow', 'road-rain', 'road-fog', 'road-sandstorm', 'road-meteors', 'road-fireworks') and price < 1000;
