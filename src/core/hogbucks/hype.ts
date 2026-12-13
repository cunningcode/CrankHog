// The hype train (Ray's picks, December 2026): a group gift on the watch tray.
// Watchers in the room chip Hogbucks into a pot while the rider rides a
// workout; if their paid ride of that time lasted the workout's length, the pot
// is theirs, otherwise every chip goes back. The database decides from the
// ride it paid, never from anyone's word (hogbucks_hype_chip and
// hogbucks_hype_settle, supabase/migrations/*_hogbucks_bets.sql): the pot lands
// as tips (so it can't be staked for 30 days, and counts in the day's 1,500
// of tips: past that it goes back to whoever chipped in), and the first chip sets the workout's length from the room's hello.
// Chips are held like stakes: never from tips, never below zero or while owed.

/** Persisted key (the database's price row and the room's gift events): never rename. */
export const HYPE_ITEM = 'gift-hype'
/** A chip, at least and at most, and the most the pot holds. */
export const HYPE_CHIP_MIN = 1
export const HYPE_CHIP_MAX = 1_000
export const HYPE_POT_MAX = 1_000
/** The database's bounds on the workout's length, s. */
export const HYPE_MIN_S = 300
export const HYPE_MAX_S = 43_200
/** On the tray: drawn and working in this build (the database's `active`, which a test keeps the same). */
export const HYPE_READY = true

/** The workout's length from the room's hello (`plan`: [seconds, share] steps), s; null with no workout shared. */
export function hypeLengthS(plan: readonly (readonly [number, number])[] | null | undefined): number | null {
  if (!plan || plan.length === 0) return null
  const s = Math.round(plan.reduce((a, [secs]) => a + (Number.isFinite(secs) ? Math.max(0, secs) : 0), 0))
  return s >= HYPE_MIN_S && s <= HYPE_MAX_S ? s : null
}

/**
 * Why a chip can't go, in the tray's words (the database's, hogbucks_hold_words), or null; never a betting word, as the
 * iPhone shows them. Only a rider who could tip (1,000 earned; the database checks the account's age too).
 */
export function hypeProblem(amount: number, w: { lengthS: number | null; pot: number; wagerable: number | null; balance: number | null; owed: number; earned?: number | null }): string | null {
  if (w.lengthS === null) return 'The hype train needs a workout they’re sharing.'
  if (w.earned != null && w.earned < 1_000) return 'The hype train opens once you’ve earned 1,000 Hogbucks training.'
  if (!Number.isInteger(amount) || amount < HYPE_CHIP_MIN || amount > HYPE_CHIP_MAX) return `Chip in ${HYPE_CHIP_MIN} to ${HYPE_CHIP_MAX.toLocaleString('en-US')}.`
  if (w.pot + amount > HYPE_POT_MAX) return `The hype train holds ${HYPE_POT_MAX.toLocaleString('en-US')} at most. ${Math.max(0, HYPE_POT_MAX - w.pot).toLocaleString('en-US')} more fits.`
  if (w.owed > 0) return `You owe ${w.owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (w.balance === null || w.wagerable === null) return 'Finding your piggy bank…'
  if (w.balance < 0) return 'Your piggy bank is below zero. Earn it back first.'
  if (w.wagerable < amount)
    return w.balance >= amount
      ? `You can put ${Math.max(0, w.wagerable).toLocaleString('en-US')} on a hype train right now; tips and what came from other riders in the last 30 days don’t count.`
      : `${(amount - w.balance).toLocaleString('en-US')} to go.`
  return null
}

/** The rider's hype train this ride, from hogbucks_my_hype. */
export interface MyHype {
  id: string
  lengthS: number
  pot: number
  riders: number
}

export function readMyHype(v: unknown): MyHype | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.hype !== 'string') return null
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : 0)
  return { id: o.hype, lengthS: n(o.length_s), pot: n(o.pot), riders: n(o.riders) }
}
