// Hogbucks while a friend rides (Ray's picks, December 2026): the tray on the
// Watch page, where a watcher sends gifts and pranks for Hogbucks. Gifts go to
// the rider (the water bottle's 10, a tip of any amount); pranks and the coach
// compliment are spent, with no recipient. Nothing here changes the trainer:
// the dares that do (bolts, headwinds, boars, the tailwind) come later.
//
// The database charges (hogbucks_send, supabase/migrations/*_hogbucks_watch.sql):
// the price from its own list, the watcher in the room, the rider's Dares not
// Off, the balance under the watcher's lock, never below zero, nothing while
// owed, one send per tap key and a pace limit. What's here is what the tray
// shows and checks first, so it can say why before the database does. An item
// shows only once it's `ready` (drawn on the Pixel Road and in 3D, with its
// Reduce Motion look, and working); the seed's `active` is the same, a test
// checks.

import { PET_FULL } from '../wardrobe/pet-growth'

/** Settings → Community → Watching you ride → Dares: what watchers may send while the rider rides. */
export type DareMode = 'off' | 'pranks' | 'wave' | 'anytime'
/** What Settings offers: After I wave went when the shield switch came (Ray, December 2026), and reads as Anytime. */
export const DARE_CHOICES: readonly DareMode[] = ['anytime', 'pranks', 'off']
/** Off · Pranks and gifts only · After I wave · Anytime. Gifts and pranks land in every mode but Off; the others differ only for dares. */
export const DARE_MODES: readonly DareMode[] = ['off', 'pranks', 'wave', 'anytime']
/** What a rider who never chose has: read as Anytime (dares.ts daresOpen). Left as it was, so no device's copy differs. */
export const DEFAULT_DARE_MODE: DareMode = 'wave'
export const isDareMode = (v: unknown): v is DareMode => typeof v === 'string' && (DARE_MODES as readonly string[]).includes(v)

export const DARE_MODE_LABELS: Readonly<Record<DareMode, string>> = {
  off: 'Off',
  pranks: 'Pranks and gifts only',
  wave: 'Anything, while my shield is off',
  anytime: 'Anything, while my shield is off',
}

/** Whether gifts and pranks land on the rider's ride in this mode: everything but Off. */
export const takesGifts = (mode: DareMode): boolean => mode !== 'off'

export type TrayKind = 'gift' | 'prank' | 'tip'

/** Persisted keys (the database's item and ledger rows): never rename one. */
export type TrayId =
  | 'gift-bottle'
  | 'gift-tip'
  | 'gift-compliment'
  | 'prank-cowbell'
  | 'prank-confetti'
  | 'prank-banana'
  | 'prank-chicken'
  | 'prank-fog'
  | 'prank-disco'
  | 'prank-swap'
  | 'prank-mustache'

export interface TrayItem {
  id: TrayId
  kind: TrayKind
  name: string
  /** A line for its button's title. */
  blurb: string
  /** Hogbucks; null for any amount (a tip, TIP_MIN to TIP_MAX). */
  price: number | null
  /** The Hogbucks go to the rider (a tip, the water bottle); otherwise they're spent. */
  toRider: boolean
  /** Drawn and working in this build: on the tray (the database's `active`, which a test keeps the same). */
  ready: boolean
}

const T = (id: TrayId, kind: TrayKind, name: string, price: number | null, blurb: string, more: Partial<TrayItem> = {}): TrayItem => ({ id, kind, name, price, blurb, toRider: false, ready: false, ...more })

export const TRAY: readonly TrayItem[] = [
  T('gift-bottle', 'gift', 'Water bottle', 10, 'Lob them a bottle. They catch it one-handed, and keep the 10.', { toRider: true, ready: true }),
  T('gift-tip', 'tip', 'Tip', null, 'Send them Hogbucks, any amount from 1 to 1,000.', { toRider: true, ready: true }),
  T('gift-compliment', 'gift', 'Coach compliment', 20, 'Their own coach says something nice about them, and names you.', { ready: true }),
  T('prank-cowbell', 'prank', 'Cowbell', 5, 'CLANG. A cowbell swings from your cloud and a cow pops up out of the grass.', { ready: true }),
  T('prank-confetti', 'prank', 'Confetti', 15, 'A burst of confetti and fake coins over them.', { ready: true }),
  T('prank-banana', 'prank', 'Banana peel', 20, 'Drop a peel on the road ahead. They fishtail, arms windmilling, then recover.', { ready: true }),
  T('prank-chicken', 'prank', 'Rubber chicken', 25, 'Taped to their bars, squeaking on every pedal stroke for 30 seconds.', { ready: true }),
  T('prank-fog', 'prank', 'Fog', 40, 'A minute of fog over their road. Their bike light comes on.', { ready: true }),
  T('prank-disco', 'prank', 'Disco', 60, 'A disco ball hangs from your cloud for a minute, with slow coloured lights on their road.', { ready: true }),
  T('prank-swap', 'prank', 'Coach swap', 80, 'Their coach is swapped for a random one for 5 minutes, shouting in character.', { ready: true }),
  T('prank-mustache', 'prank', 'Mustache', 150, 'A handlebar mustache drawn on their rider for 24 hours. They can pay 300 to shave it off.', { ready: true }),
]

export const trayItem = (id: string): TrayItem | undefined => TRAY.find((i) => i.id === id)

/** A tip, at least and at most (the database holds to it too). */
export const TIP_MIN = 1
export const TIP_MAX = 1_000
/**
 * Tips (the bottle included) can't pool Hogbucks into one account from made-up friends: a rider takes at most this much
 * in a UTC day, and only a sender with this much earned on their lifetime meter and an account this many days old may
 * send them (the database holds to all three; pranks and the compliment are anyone's).
 */
export const TIPS_A_DAY = 1_500
export const TIP_SENDER_EARNED = 1_000
export const TIP_SENDER_DAYS = 7

/**
 * Nobody pays for a send that wouldn't play, so the database refuses a coach compliment within this long of the last
 * one anyone sent the rider (their coach says one at a time), and a coach swap once a ride has had this many. The tray
 * says so first, from what it has heard in the room.
 */
export const COMPLIMENT_GAP_MS = 30_000
export const SWAPS_A_RIDE = 3

/** The tray waits this long between sends (the database refuses two inside it). */
export const SEND_GAP_MS = 2_000
/** Sends a watcher may make in a day, counted from the ledger. */
export const SENDS_A_DAY = 300
/** How long the mustache stays, and what shaving it off early costs the rider (an item they buy, `SHAVE_ITEM`). */
export const MUSTACHE_MS = 24 * 3_600_000
export const SHAVE_ITEM = 'mustache-shave'
export const SHAVE_PRICE = 300
/** How long a coach swap lasts. */
export const SWAP_MS = 5 * 60_000

/** What the tray says while the rider's coach is still passing on the last compliment. */
export const COMPLIMENT_WAIT = 'In a few seconds'

/** What a send costs: the item's price, or for a tip the amount given. */
export function sendCost(item: TrayItem, price: number | null, amount: number): number | null {
  if (item.kind === 'tip') return Number.isInteger(amount) && amount >= TIP_MIN && amount <= TIP_MAX ? amount : null
  return price
}

/**
 * What stops a send, in the tray's words, or null when it can go. The same rules the database holds: in the room, the
 * rider's Dares not Off, nothing while owed or below zero, never below zero by spending, the pace.
 */
export function sendProblem(
  item: TrayItem,
  price: number | null,
  amount: number,
  w: {
    watching: boolean
    takes: boolean
    balance: number | null
    owed: number
    lastSentAt: number
    now: number
    earned?: number | null
    /** When anyone in the room last sent the rider a compliment, ms, and how many coach swaps this ride has had, as heard. */
    complimentAt?: number | null
    swaps?: number
  },
): string | null {
  if (!w.watching) return 'You’re not in the room right now.'
  if (!w.takes) return 'They’ve turned gifts and pranks off.'
  const cost = sendCost(item, price, amount)
  if (cost === null) return item.kind === 'tip' ? `A tip is ${TIP_MIN} to ${TIP_MAX.toLocaleString('en-US')}.` : 'That isn’t on the tray right now.'
  if (item.id === 'gift-compliment' && w.complimentAt !== undefined && w.complimentAt !== null && w.now - w.complimentAt < COMPLIMENT_GAP_MS) return COMPLIMENT_WAIT
  if (item.id === 'prank-swap' && (w.swaps ?? 0) >= SWAPS_A_RIDE) return 'They’ve had all the coach swaps one ride can take.'
  if (item.toRider && w.earned !== undefined && w.earned !== null && w.earned < TIP_SENDER_EARNED) return `Tips open once you’ve earned ${TIP_SENDER_EARNED.toLocaleString('en-US')} Hogbucks training.`
  if (w.owed > 0) return `You owe ${w.owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (w.balance === null) return 'Finding your piggy bank…'
  if (w.balance < 0) return 'You lost a dare. Earn it back before you send anything.'
  if (w.balance < cost) return `${(cost - w.balance).toLocaleString('en-US')} to go`
  if (w.now - w.lastSentAt < SEND_GAP_MS) return 'Slow down a little.'
  return null
}

/** The prices the database sent for the tray's items, over the tray's own (the shop's price list carries both). */
export function readTrayPrices(rows: unknown): Map<TrayId, number | null> {
  const out = new Map<TrayId, number | null>(TRAY.map((i) => [i.id, i.price]))
  if (!Array.isArray(rows)) return out
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const { item, price } = r as { item?: unknown; price?: unknown }
    if (typeof item === 'string' && out.has(item as TrayId) && (price === null || (typeof price === 'number' && Number.isInteger(price) && price >= 0))) out.set(item as TrayId, price as number | null)
  }
  return out
}

/** Items the tray shows: only what's ready in this build. */
export const trayShows = (i: TrayItem): boolean => i.ready

/** The tray's mustache, as the rider's piggy bank lists it (hogbucks_owned): when it runs out, ms, or null with none on now. */
export function mustacheUntilOf(owned: readonly { item: string; until: number | null }[], now: number): number | null {
  const o = owned.find((x) => x.item === 'prank-mustache')
  return o && o.until !== null && o.until > now ? o.until : null
}

// A treat for their pet -------------------------------------------------------------------------------------------------

/**
 * A treat tossed to the rider's pet from the tray (Ray, December 2026: watchers can feed, "and make sure the animation for
 * it is funny"; hogbucks_toss_treat, *_hogbucks_pet_growth.sql): the shop's treat at its list price, paid by the watcher
 * and spent, counting toward the pet's 50 (core/wardrobe/pet-growth.ts). The database charges and checks it all again.
 */
export const TOSS_ITEM = 'pet-treat'
export const TOSS_PRICE = 50

/** The treat's price as the database's list has it (the shop's price list), else the shop's own. */
export function readTossPrice(rows: unknown): number {
  if (!Array.isArray(rows)) return TOSS_PRICE
  const r = rows.find((x) => !!x && typeof x === 'object' && (x as { item?: unknown }).item === TOSS_ITEM) as { price?: unknown } | undefined
  return typeof r?.price === 'number' && Number.isInteger(r.price) && r.price >= 0 ? r.price : TOSS_PRICE
}

/**
 * What stops a treat for their pet, in the tray's words, or null when it can go: the gift rules (in the room, their Dares
 * not Off, nothing owed, never below zero, the pace), and a pet with them that isn't full (`fed`, as their avatar card or
 * the room last said).
 */
export function tossProblem(price: number, w: { watching: boolean; takes: boolean; pet: boolean; seated?: boolean; fed: number; balance: number | null; owed: number; lastSentAt: number; now: number }): string | null {
  if (!w.watching) return 'You’re not in the room right now.'
  if (!w.takes) return 'They’ve turned gifts and pranks off.'
  if (!w.pet) return 'They don’t have a pet with them.'
  // a pet riding on a shop bike's seat or in its basket can't leap for it (wardrobe/bike-kinds.ts petRides)
  if (w.seated) return 'Their pet’s riding on the bike, out of reach.'
  if (w.fed >= PET_FULL) return 'Their pet can’t eat another bite.'
  if (w.owed > 0) return `You owe ${w.owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (w.balance === null) return 'Finding your piggy bank…'
  if (w.balance < 0) return 'You lost a dare. Earn it back before you send anything.'
  if (w.balance < price) return `${(price - w.balance).toLocaleString('en-US')} to go`
  if (w.now - w.lastSentAt < SEND_GAP_MS) return 'Slow down a little.'
  return null
}
