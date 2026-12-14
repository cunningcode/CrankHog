// Hogbucks: what a watcher sends from the tray on a friend's Watch page (dares, boar chases, gifts and pranks), as the
// shop lists them (Ray, 13 December 2026: "add that to the shop with the prices but just grey it out and be like
// 'can only be purchased while watching'"). The shop never sells them: they're bought as they're sent, while
// watching. Built from the trays' own tables (dares.ts, boars.ts, tray.ts) and priced from the database's list where
// it has the item, as the trays are, so the shop and the tray never show different numbers.
import { BOARS, STAMPEDE } from './boars'
import { DARES, STORM, TAILWIND } from './dares'
import { TOSS_ITEM, TOSS_PRICE, TRAY } from './tray'

export type SendGroup = 'dare' | 'boar' | 'gift' | 'prank'

export interface WatchSend {
  /** The item's id in the database's price list, or a name of the shop's own for a line with no price of its own. */
  id: string
  group: SendGroup
  name: string
  blurb: string
  /** Hogbucks: a dare's or a chase's stake, a gift's or a prank's price; null for a tip (any amount) or a double. */
  price: number | null
  /** Filled by everyone watching together (the storm, the stampede): `price` is the pool. */
  pooled?: boolean
  /** Its own words in place of a price (a tip, a double). */
  priceWords?: string
  /** Priced by another item on the database's list (a treat for their pet is the shop's treat). */
  priceOf?: string
}

export const SEND_GROUPS: readonly { id: SendGroup; name: string }[] = [
  { id: 'dare', name: 'Dares' },
  { id: 'boar', name: 'Boar chases' },
  { id: 'gift', name: 'Gifts' },
  { id: 'prank', name: 'Pranks' },
]

/** Every send the trays offer in this build, in the trays' order. */
export const WATCH_SENDS: readonly WatchSend[] = [
  ...DARES.filter((d) => d.ready).map((d): WatchSend => ({ id: d.id, group: 'dare', name: d.name, blurb: d.blurb, price: d.price })),
  { id: 'double-dare', group: 'dare', name: 'Double dare', blurb: 'Any dare at twice the stake. They have ten seconds to take it on.', price: null, priceWords: 'Twice the dare' },
  { id: STORM.id, group: 'dare', name: STORM.name, blurb: STORM.blurb, price: STORM.price, pooled: true },
  ...BOARS.filter((b) => b.ready).map((b): WatchSend => ({ id: b.id, group: 'boar', name: b.name, blurb: b.blurb, price: b.price })),
  { id: STAMPEDE.id, group: 'boar', name: STAMPEDE.name, blurb: STAMPEDE.blurb, price: STAMPEDE.price, pooled: true },
  { id: TAILWIND.id, group: 'gift', name: TAILWIND.name, blurb: TAILWIND.blurb, price: TAILWIND.price },
  ...TRAY.filter((t) => t.ready).map(
    (t): WatchSend => ({ id: t.id, group: t.kind === 'prank' ? 'prank' : 'gift', name: t.name, blurb: t.blurb, price: t.price, ...(t.price === null ? { priceWords: 'Any amount' } : {}) }),
  ),
  // a treat tossed to their pet: the shop's treat at its price, bought as it's tossed (core/hogbucks/tray.ts TOSS_ITEM)
  { id: 'pet-toss', group: 'gift', name: 'Treat for their pet', blurb: 'Lob their pet a treat from your cloud. It leaps for it, swells up, burps, and is a treat bigger.', price: TOSS_PRICE, priceOf: TOSS_ITEM },
]

/** Each send's price: the database's where its list has the item, else the tray's own. */
export function readSendPrices(rows: unknown): Map<string, number | null> {
  const out = new Map<string, number | null>(WATCH_SENDS.map((s) => [s.id, s.price]))
  if (!Array.isArray(rows)) return out
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const { item, price } = r as { item?: unknown; price?: unknown }
    const send = typeof item === 'string' ? WATCH_SENDS.find((s) => (s.priceOf ?? s.id) === item) : undefined
    // a line with words in place of a price keeps them (a tip is any amount)
    if (send && send.priceWords === undefined && typeof price === 'number' && Number.isFinite(price) && price >= 0) out.set(send.id, price)
  }
  return out
}
