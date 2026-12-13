// Hogbucks with friends (supabase/migrations/*_hogbucks_social.sql): the boards
// on Community → Boards, the year in review's Hogbucks, and the boars beside a
// friend's meter. Every number is the database's, worked out from its own rows
// (the ledger, the dares table, the boars count), never from anything a rider's
// app sends; a friend's only under the lifetime meter's switches (shares rides,
// shows the card with the meter, not held back), and never a balance.
// Hog of the week, a crew's, is the bets PR's (core/hogbucks/crew-pot.ts).
import { ZONE_COUNT, ZONE_SHORT } from './rates'
import { hogbucks } from './ranks'
import { shopItem, type Shelf } from './shop'

export type HogBoardId = 'meter' | 'boars' | 'bolts' | 'burned' | 'given'
export type HogBoardPeriod = 'all' | 'year'

export const HOG_BOARDS: readonly { id: HogBoardId; label: string; blurb: string }[] = [
  { id: 'meter', label: 'Lifetime meter', blurb: 'Hogbucks earned from minutes trained. Spending never touches it.' },
  { id: 'boars', label: 'Boars escaped', blurb: 'Boar chases outrun.' },
  { id: 'bolts', label: 'Bolts grounded', blurb: 'Lightning bolts ridden out or sent back with a rod.' },
  { id: 'burned', label: 'Most burned', blurb: 'Hogbucks set on fire for nothing.' },
  { id: 'given', label: 'Most generous', blurb: 'Hogbucks spent on friends: tips, water bottles, compliments, tailwinds and hype trains.' },
]

/** A rider on the boards: their number on each (boars and bolts null while the database can't count them yet). */
export interface HogBoardRider {
  userId: string
  meter: number
  boars: number | null
  bolts: number | null
  burned: number
  given: number
}

export interface HogBoards {
  period: HogBoardPeriod
  riders: HogBoardRider[]
}

export interface HogBoardRow {
  userId: string
  value: number
  /** 1 for the top (ties share it); 0 for nothing to show. */
  rank: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null
}
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** hogbucks_social_boards' answer; riders it can't read are left out. */
export function readHogBoards(raw: unknown): HogBoards {
  const o = record(raw)
  const period: HogBoardPeriod = o?.period === 'year' ? 'year' : 'all'
  const riders = (Array.isArray(o?.riders) ? o.riders : []).flatMap((r): HogBoardRider[] => {
    const x = record(r)
    if (!x || typeof x.user_id !== 'string' || !UUID.test(x.user_id)) return []
    return [{ userId: x.user_id, meter: num(x.meter) ?? 0, boars: num(x.boars), bolts: num(x.bolts), burned: num(x.burned) ?? 0, given: num(x.given) ?? 0 }]
  })
  return { period, riders }
}

/** Whether a board has anything to rank by: boars and bolts only once the database counts them. */
export const boardShown = (b: HogBoards, id: HogBoardId): boolean => b.riders.some((r) => r[id] !== null)

/** A board, best first: ties share a rank, and riders with nothing to show come last, unranked. */
export function hogBoard(b: HogBoards, id: HogBoardId, nameOf: (userId: string) => string = () => ''): HogBoardRow[] {
  const rows = b.riders.map((r) => ({ userId: r.userId, value: r[id] ?? 0, rank: 0 }))
  rows.sort((a, c) => c.value - a.value || nameOf(a.userId).localeCompare(nameOf(c.userId)) || a.userId.localeCompare(c.userId))
  let rank = 0
  let prev: number | null = null
  rows.forEach((r, i) => {
    if (r.value !== prev) rank = i + 1
    prev = r.value
    r.rank = r.value > 0 ? rank : 0
  })
  return rows
}

/** A board's number as the page writes it. */
export const boardValue = (id: HogBoardId, v: number): string => (id === 'boars' || id === 'bolts' ? v.toLocaleString('en-US') : hogbucks(v))

// The year in review -------------------------------------------------------------------------

/** One year of a rider's Hogbucks, as hogbucks_social_year says it. Never a balance. */
export interface HogYear {
  year: number
  /** Earned from minutes (the meter's rows dated that year). */
  earned: number
  /** Seconds paid in each of Garmin's five zones. */
  zoneS: number[]
  bolts: number | null
  boars: number | null
  burned: number
  /** What they spent most on that year, most first (never a secret item). */
  buys: { item: string; n: number; spent: number }[]
}

export function readHogYear(raw: unknown): HogYear | null {
  const o = record(raw)
  const year = num(o?.year)
  if (!o || year === null) return null
  const zones = Array.isArray(o.zone_s) ? o.zone_s : []
  // five zones; a database from before them sends Friel's seven, whose 5a, 5b and 5c are Zone 5 (as it now sums them)
  const zoneS = Array.from({ length: ZONE_COUNT }, () => 0)
  zones.slice(0, 7).forEach((v, i) => {
    const z = Math.min(i, ZONE_COUNT - 1)
    zoneS[z] = (zoneS[z] ?? 0) + (num(v) ?? 0)
  })
  return {
    year,
    earned: num(o.earned) ?? 0,
    zoneS,
    bolts: num(o.bolts),
    boars: num(o.boars),
    burned: num(o.burned) ?? 0,
    buys: (Array.isArray(o.buys) ? o.buys : []).flatMap((b) => {
      const x = record(b)
      const n = num(x?.n)
      const spent = num(x?.spent)
      return x && typeof x.item === 'string' && /^[a-z][a-z0-9-]{1,39}$/.test(x.item) && n && spent !== null ? [{ item: x.item, n, spent }] : []
    }),
  }
}

/** Whether there's anything to show for the year. */
export const yearHasHogbucks = (y: HogYear): boolean => y.earned > 0 || y.burned > 0 || y.buys.length > 0 || !!y.bolts || !!y.boars

/** The zone the year paid the most time in, its short name and its share of the paid time; null with none. */
export function topZone(zoneS: readonly number[]): { index: number; name: string; seconds: number; share: number } | null {
  const total = zoneS.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return null
  let best = 0
  for (let i = 1; i < zoneS.length; i++) if ((zoneS[i] ?? 0) > (zoneS[best] ?? 0)) best = i
  return { index: best, name: ZONE_SHORT[best] ?? `Z${best + 1}`, seconds: zoneS[best]!, share: zoneS[best]! / total }
}

/** What each shelf did for the rider, truthfully: nothing in the shop makes anyone faster. */
const SHELF_LINE: Record<Shelf, string> = {
  bikes: 'Exactly as fast as the bike you had.',
  kit: 'Not one watt faster.',
  riders: 'Still you underneath, pedalling.',
  cloud: 'A nicer seat to watch other people ride.',
  road: 'Scenery. You paid for scenery.',
  coach: 'For a coach who never asked.',
  profile: 'Something for your friends to look at.',
  pets: 'The pet never asked either.',
  dares: 'You still had to ride the dares.',
  silly: 'For nothing at all.',
}

/** Items bought that aren't on the shop's shelves (the watch tray's shave), with their own line. */
const OFF_SHELF: Readonly<Record<string, { name: string; line: string }>> = {
  'mustache-shave': { name: 'Mustache shave', line: 'To shave off a mustache a friend drew on you.' },
}

export type Dumbest = { kind: 'item'; item: string; name: string; n: number; spent: number; line: string } | { kind: 'burn'; spent: number; line: string }

/**
 * The dumbest thing the rider bought that year: whatever took the most Hogbucks for what it did, which is never
 * anything for their training. The burn pile counts as buying nothing at all, so a big enough fire wins. Items this
 * build doesn't know (a newer app's) are passed over. Null with nothing bought or burned.
 */
export function dumbestBuy(y: HogYear): Dumbest | null {
  let best: Dumbest | null = y.burned > 0 ? { kind: 'burn', spent: y.burned, line: 'You bought nothing at all, and set it on fire.' } : null
  for (const b of y.buys) {
    const shelf = shopItem(b.item)
    const off = OFF_SHELF[b.item]
    const name = shelf?.name ?? off?.name
    if (!name || (best && b.spent <= best.spent)) continue
    best = { kind: 'item', item: b.item, name, n: b.n, spent: b.spent, line: off?.line ?? SHELF_LINE[shelf!.shelf] }
  }
  return best
}

// A friend's profile -----------------------------------------------------------------------------

/** What a profile shows beside the meter (hogbucks_social_card): the boars escaped, null until they're counted. */
export interface HogSocialCard {
  boars: number | null
}

export function readHogSocialCard(raw: unknown): HogSocialCard | null {
  const o = record(raw)
  return o ? { boars: num(o.boars) } : null
}

// The Arsonist title -------------------------------------------------------------------------------

/** The earned title for burning this much in all (the database grants it from the burn rows). */
export const ARSONIST_BURN = 10_000
/** Its item in hogbucks_owned: a persisted key, never renamed, never for sale. */
export const ARSONIST_TITLE = 'title-arsonist'
