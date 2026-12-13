// Hogbucks: the hungry hog (Ray's rule, December 2026). After 14 days with no
// workout it wakes and eats 1 Hogbuck, then 2, 4, 8… a day, until a day's bite
// reaches 1 % of what the piggy bank held when it woke; then 1 % a day, until
// it has eaten half of that. It never touches the lifetime meter, and a workout
// puts it back to sleep. The database does the eating (hogbucks_feed_hog in
// supabase/migrations/*_hogbucks.sql); this is the same sum, for the piggy
// bank's warning and what tomorrow's bite will be.

/** Days with no workout before the hog wakes (it eats on the 15th). */
export const HUNGRY_AFTER_DAYS = 14
/** The most it eats, as a share of what it woke to. */
export const HUNGRY_CAP = 0.5
/** A full day's bite, as a share of what it woke to. */
export const HUNGRY_STEP = 0.01

const DAY_MS = 86_400_000

/** The bite on the `n`th day awake (0 is the first), with `eaten` gone already, never more than the piggy bank holds. */
export function hungryBite(base: number, n: number, eaten: number, balance: number): number {
  if (base <= 0 || balance <= 0) return 0
  const step = Math.max(1, Math.round(base * HUNGRY_STEP))
  const doubling = n >= 30 ? step : Math.min(2 ** n, step)
  return Math.max(0, Math.min(doubling, Math.floor(base * HUNGRY_CAP) - eaten, balance))
}

/** Every bite the hog takes from `base` if nothing stops it, day by day. */
export function hungryPlan(base: number): number[] {
  const bites: number[] = []
  let eaten = 0
  for (let n = 0; n < 400; n++) {
    const b = hungryBite(base, n, eaten, base - eaten)
    if (b <= 0) break
    bites.push(b)
    eaten += b
  }
  return bites
}

/** A UTC day number (days since 1970-01-01). */
export const utcDay = (ms: number) => Math.floor(ms / DAY_MS)

/** Where the hog is, for the piggy bank: asleep with days left, or awake and what it eats next. */
export type HogState = { awake: false; wakesInDays: number } | { awake: true; dayAwake: number; nextBite: number; eaten: number; base: number }

/**
 * The hog's state today. `lastWorkoutDay` is the UTC day number of the last paid workout (or the start), `base` what it
 * woke to (when awake) and `eaten` what it's had so far.
 */
export function hogState(lastWorkoutDay: number, today: number, base: number | null, eaten: number, balance: number): HogState {
  const wake = lastWorkoutDay + HUNGRY_AFTER_DAYS + 1
  if (today < wake) return { awake: false, wakesInDays: wake - today }
  const b = base ?? Math.max(0, balance)
  const dayAwake = today - wake
  return { awake: true, dayAwake, nextBite: hungryBite(b, dayAwake + 1, eaten, balance), eaten, base: b }
}
