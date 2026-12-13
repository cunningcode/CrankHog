// Hogbucks for a crew (Ray's picks, December 2026): the crew pot, hog of the
// week, and the banner upgrades the captain buys from the pot.
//
// - The pot is the crew's own balance: dues any crew-mate chips in (1 to 1,000
//   at a time, never from tips) and missed stakes (a shot called in the crew
//   that missed, a bounty split's odd Hogbucks). Only the captain spends it,
//   and only on crew things (CREW_ITEMS); nothing comes back out.
// - Hog of the week: the most zone minutes in the crew over the last UTC week,
//   among crew-mates who show their meter, earns 150 (once a week, however many
//   crews they top, and only in a crew where three or more trained) and wears
//   the crown on the banner until the next one. Worked out by the database from
//   the Wednesday after, for late uploads.
// The database holds the same prices (`hogbucks_prices`, kind `crew`, in
// supabase/migrations/*_hogbucks_bets.sql; a test checks), and is what charges.
// The pot and its dues are left out of the iPhone build with the bets; what the
// pot bought and the crown show everywhere.
import { readBet, type HogBet } from './bets'

/** Persisted keys (the database's price and ownership rows): never rename one. */
export type CrewItemId = 'crew-banner' | 'crew-boar' | 'crew-jersey'

export interface CrewItem {
  id: CrewItemId
  name: string
  blurb: string
  /** Hogbucks from the pot (5,000 in the spec, half again by Ray's price plan). */
  price: number
  /** Drawn and working in this build (the database's `active`, which a test keeps the same). */
  ready: boolean
}

export const CREW_ITEMS: readonly CrewItem[] = [
  { id: 'crew-banner', name: 'Animated banner', blurb: 'Bunting strung under the arch that flutters in the wind, in the crew’s colours.', price: 7_500, ready: true },
  { id: 'crew-boar', name: 'Crew boar', blurb: 'A big friendly boar stands guard beside the arch, snorting now and then.', price: 7_500, ready: true },
  { id: 'crew-jersey', name: 'Crew jersey', blurb: 'Everyone on the banner wears the crew’s sash over their kit.', price: 7_500, ready: true },
]

export const crewItem = (id: string): CrewItem | undefined => CREW_ITEMS.find((i) => i.id === id)

/** Dues, at most, at a time. */
export const DUES_MAX = 1_000
/** What hog of the week pays. */
export const HOG_WEEK_PAY = 150
/** What finishing the crew's race pays. */
export const RACE_FINISH_PAY = 500

export interface PotRow {
  at: number
  kind: 'dues' | 'missed' | 'spend'
  amount: number
  userId: string | null
  name: string | null
  item: string | null
}

/** A crew's Hogbucks, from hogbucks_crew. */
export interface CrewHogbucks {
  pot: number
  /** What the captain bought, oldest first. */
  owned: CrewItemId[]
  /** The latest hog of the week: the Monday its UTC week began, and who topped it (none when nobody qualified). */
  hogWeek: { week: string; winners: string[] } | null
  potRows: PotRow[]
  bounties: HogBet[]
}

export const EMPTY_CREW_HOGBUCKS: CrewHogbucks = { pot: 0, owned: [], hogWeek: null, potRows: [], bounties: [] }

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && Number.isFinite(Number(v)) ? Number(v) : 0)
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)

export function readCrewHogbucks(v: unknown): CrewHogbucks {
  if (!v || typeof v !== 'object') return EMPTY_CREW_HOGBUCKS
  const o = v as Record<string, unknown>
  const hw = o.hog_week && typeof o.hog_week === 'object' ? (o.hog_week as Record<string, unknown>) : null
  return {
    pot: Math.round(num(o.pot)),
    owned: (Array.isArray(o.owned) ? o.owned : []).flatMap((x) => {
      const item = x && typeof x === 'object' ? (x as Record<string, unknown>).item : null
      return typeof item === 'string' && crewItem(item) ? [item as CrewItemId] : []
    }),
    hogWeek: hw && typeof hw.week === 'string' ? { week: hw.week.slice(0, 10), winners: (Array.isArray(hw.winners) ? hw.winners : []).filter(uuid) } : null,
    potRows: (Array.isArray(o.pot_rows) ? o.pot_rows : []).flatMap((x): PotRow[] => {
      if (!x || typeof x !== 'object') return []
      const r = x as Record<string, unknown>
      const at = typeof r.at === 'string' ? Date.parse(r.at) : NaN
      if (!Number.isFinite(at) || (r.kind !== 'dues' && r.kind !== 'missed' && r.kind !== 'spend')) return []
      return [{ at, kind: r.kind, amount: Math.round(num(r.amount)), userId: uuid(r.user_id) ? r.user_id : null, name: typeof r.name === 'string' ? r.name : null, item: typeof r.item === 'string' ? r.item : null }]
    }),
    bounties: (Array.isArray(o.bounties) ? o.bounties : []).flatMap((b) => {
      // the crew's own list leaves out the crew; it's this one
      const bet = readBet({ ...(b as object), kind: 'bounty' })
      return bet ? [bet] : []
    }),
  }
}

/** Why the captain can't buy a crew thing now, or null. */
/**
 * Why dues can't go in the crew's pot, in the database's words (hogbucks_hold_words `dues`), or null: 1 to 1,000, only
 * from a rider who could tip, never below zero or while owed, never from tips or what came from other riders lately.
 * Never a betting word.
 */
export function duesProblem(amount: number, w: { wagerable: number; balance: number; owed: number; earned?: number }): string | null {
  const n = (x: number) => Math.max(0, Math.round(x)).toLocaleString('en-US')
  if (!Number.isInteger(amount) || amount < 1 || amount > DUES_MAX) return `Chip in 1 to ${n(DUES_MAX)}.`
  if (w.earned !== undefined && w.earned < 1_000) return 'The crew pot opens once you’ve earned 1,000 Hogbucks training.'
  if (w.balance < 0) return 'Your piggy bank is below zero. Earn it back first.'
  if (w.owed > 0) return `You owe ${n(w.owed)} from a deleted workout. Your next workouts pay it off first.`
  if (w.wagerable < amount)
    return w.balance >= amount ? `You can put ${n(w.wagerable)} in the crew pot right now; tips and what came from other riders in the last 30 days don’t count.` : `${n(amount - w.balance)} to go.`
  return null
}

export function crewBuyProblem(item: CrewItem, pot: number, owned: readonly string[], captain: boolean): string | null {
  if (!captain) return 'Only the captain spends the crew pot.'
  if (!item.ready) return 'That isn’t for sale yet.'
  if (owned.includes(item.id)) return 'The crew has it.'
  if (pot < item.price) return `The pot needs ${(item.price - pot).toLocaleString('en-US')} more.`
  return null
}

/** Whether the crown is on this rider's head: they topped the crew's latest hog of the week. */
export const wearsCrown = (c: CrewHogbucks | null, userId: string): boolean => !!c?.hogWeek?.winners.includes(userId)
