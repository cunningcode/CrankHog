// Hogbucks: whose heart-rate zones a workout pays by. The best source wins and
// the piggy bank says which (Ray's order, December 2026):
//   1. LTHR or max heart rate set in Settings → Athlete & FTP;
//   2. the rider's Garmin, from the threshold and max heart rate its own FIT
//      files carry (zones_target);
//   3. intervals.icu, from the LTHR and max heart rate on its activities;
//   4. learned from rides: the highest 10-second heart rate in six months;
//   5. estimated from the birth year: max = 208 − 0.7 × age (Tanaka);
//   6. nothing known: max 185, until a ride or the birthday question teaches
//      CrankHog more.
// LTHR is what Friel's zones hang on; a source with only a max uses 89 % of it,
// as CrankHog does everywhere (lthrFor in metrics/hr-load.ts).
//
// So nobody pays themselves more by lowering their zones: a change that would
// pay more (a lower LTHR) waits until 30 days after the last one did, while one
// that pays less applies at once; and the LTHR is never below 85 % of a max
// heart rate the rider's own strap has seen on two rides.

export type ZoneSource = 'set' | 'garmin' | 'intervals' | 'learned' | 'age' | 'guess'

export interface HrNumbers {
  lthr?: number | null
  maxHr?: number | null
}

export interface ZoneInputs {
  /** Settings → Athlete & FTP. */
  set: HrNumbers
  /** From the rider's Garmin FIT files. */
  garmin?: HrNumbers | null
  /** From intervals.icu's activities. */
  intervals?: HrNumbers | null
  /** The highest 10-second heart rate the rider's rides have seen in six months, and on how many rides it was within 2 bpm. */
  seen?: { maxHr: number; rides: number } | null
  birthYear?: number | null
  /** For the age. */
  now: number
}

export interface HrZones {
  /** Lactate-threshold heart rate, bpm: what the seven zones hang on. */
  lthr: number
  /** Max heart rate, bpm, when the source gave one. */
  maxHr: number | null
  source: ZoneSource
  /** Raised to 85 % of a max the rider's strap has seen. */
  floored?: boolean
}

/** What zones are pinned for pay: the LTHR and when a change last lowered it. */
export interface PayZones extends HrZones {
  /** When these were pinned, epoch ms. */
  at: number
  /** When a change last lowered the LTHR (paying more), epoch ms. */
  loweredAt: number | null
}

/** A max heart rate with nothing else known (a guess for an adult). */
export const GUESS_MAX_HR = 185
/** LTHR as a share of max heart rate, CrankHog's rule everywhere. */
export const LTHR_OF_MAX = 0.89
/** The LTHR is never under this share of a max the rider's strap has seen. */
export const SEEN_FLOOR = 0.85
/** A max is trusted once seen on this many rides. */
export const SEEN_RIDES = 2
/** A change that pays more waits this long after the last one. */
export const LOWER_EVERY_MS = 30 * 86_400_000
/** Runs sit higher: a run without its own zones uses the bike's LTHR plus this. */
export const RUN_LIFT_BPM = 5

const ok = (v: number | null | undefined, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/** LTHR from a source's numbers: its own, else 89 % of its max; null with neither. */
function lthrOf(n: HrNumbers | null | undefined): { lthr: number; maxHr: number | null } | null {
  if (!n) return null
  const maxHr = ok(n.maxHr, 120, 230) ? Math.round(n.maxHr) : null
  if (ok(n.lthr, 90, 220)) return { lthr: Math.round(n.lthr), maxHr }
  if (maxHr !== null) return { lthr: Math.round(maxHr * LTHR_OF_MAX), maxHr }
  return null
}

/** Tanaka's max heart rate for someone born in `birthYear`, at `now`. */
export function tanakaMaxHr(birthYear: number, now: number): number | null {
  const age = new Date(now).getUTCFullYear() - birthYear
  if (!(age >= 10 && age <= 100)) return null
  return Math.round(208 - 0.7 * age)
}

/** The rider's zones, from the best source there is. */
export function resolveHrZones(i: ZoneInputs): HrZones {
  const pick = (): HrZones => {
    const set = lthrOf(i.set)
    if (set) return { ...set, source: 'set' }
    const garmin = lthrOf(i.garmin)
    if (garmin) return { ...garmin, source: 'garmin' }
    const icu = lthrOf(i.intervals)
    if (icu) return { ...icu, source: 'intervals' }
    if (i.seen && ok(i.seen.maxHr, 120, 230) && i.seen.rides >= SEEN_RIDES) {
      return { lthr: Math.round(i.seen.maxHr * LTHR_OF_MAX), maxHr: Math.round(i.seen.maxHr), source: 'learned' }
    }
    const tanaka = ok(i.birthYear, 1900, 2100) ? tanakaMaxHr(i.birthYear, i.now) : null
    if (tanaka !== null) return { lthr: Math.round(tanaka * LTHR_OF_MAX), maxHr: tanaka, source: 'age' }
    return { lthr: Math.round(GUESS_MAX_HR * LTHR_OF_MAX), maxHr: GUESS_MAX_HR, source: 'guess' }
  }
  const z = pick()
  if (i.seen && ok(i.seen.maxHr, 120, 230) && i.seen.rides >= SEEN_RIDES) {
    const floor = Math.round(i.seen.maxHr * SEEN_FLOOR)
    if (z.lthr < floor) return { ...z, lthr: floor, floored: true }
  }
  return z
}

/**
 * The zones pay uses from now: `next` at once when it pays the same or less (an LTHR as high or higher), or when
 * nothing was pinned yet; a lower LTHR only once LOWER_EVERY_MS has passed since the last change that lowered it.
 */
export function nextPayZones(prev: PayZones | null, next: HrZones, now: number): PayZones {
  if (!prev) return { ...next, at: now, loweredAt: null }
  if (next.lthr >= prev.lthr) {
    const same = next.lthr === prev.lthr && next.maxHr === prev.maxHr && next.source === prev.source && !!next.floored === !!prev.floored
    return same ? prev : { ...next, at: now, loweredAt: prev.loweredAt }
  }
  if (prev.loweredAt !== null && now - prev.loweredAt < LOWER_EVERY_MS) return prev
  return { ...next, at: now, loweredAt: now }
}

/** When a lower LTHR waiting to apply will (epoch ms), or null when nothing waits. */
export function lowerWaitsUntil(prev: PayZones | null, next: HrZones): number | null {
  if (!prev || next.lthr >= prev.lthr || prev.loweredAt === null) return null
  return prev.loweredAt + LOWER_EVERY_MS
}

/** Reads pinned pay zones back from storage, or null. */
export function readPayZones(v: unknown): PayZones | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const sources: readonly ZoneSource[] = ['set', 'garmin', 'intervals', 'learned', 'age', 'guess']
  if (!ok(o.lthr as number, 90, 220) || !sources.includes(o.source as ZoneSource) || typeof o.at !== 'number') return null
  return {
    lthr: o.lthr as number,
    maxHr: ok(o.maxHr as number, 120, 230) ? (o.maxHr as number) : null,
    source: o.source as ZoneSource,
    ...(o.floored === true ? { floored: true } : {}),
    at: o.at,
    loweredAt: typeof o.loweredAt === 'number' ? o.loweredAt : null,
  }
}

/** How sure the zones are, in the piggy bank's words. */
export const ZONE_SOURCE_WORDS: Record<ZoneSource, string> = {
  set: 'Set by you',
  garmin: 'From your Garmin',
  intervals: 'From intervals.icu',
  learned: 'Learned from your rides',
  age: 'Estimated from your age',
  guess: 'A starting guess',
}

/** Whether to offer the birthday question: nothing better than a guess is known. */
export const wantsBirthday = (z: HrZones) => z.source === 'guess'

/**
 * The highest heart rate held for 10 seconds in a ride, or null without heart rate. Each reading is first the middle of
 * itself and its neighbours, so a one-second spike (a strap's static) never counts, while a real rise does.
 */
export function maxHeld10s(hr: ArrayLike<number>): number | null {
  const n = hr.length
  const at = (i: number) => {
    const v = hr[i] ?? Number.NaN
    return Number.isFinite(v) && v >= 40 && v <= 240 ? v : Number.NaN
  }
  const clean: number[] = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    const three = [at(i - 1), at(i), at(i + 1)].filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
    clean[i] = Number.isFinite(at(i)) && three.length === 3 ? (three[1] as number) : at(i)
  }
  let best: number | null = null
  let sum = 0
  let count = 0
  for (let i = 0; i < n; i++) {
    const v = clean[i] ?? Number.NaN
    if (Number.isFinite(v)) {
      sum += v
      count++
    }
    if (i >= 10) {
      const old = clean[i - 10] ?? Number.NaN
      if (Number.isFinite(old)) {
        sum -= old
        count--
      }
    }
    if (i >= 9 && count === 10) best = Math.max(best ?? 0, sum / 10)
  }
  return best === null ? null : Math.round(best)
}
