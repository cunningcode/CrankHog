// Hogbucks: whose heart-rate zones a workout pays by. Garmin's five zones, by
// percent of max heart rate (Ray, December 2026: every heart-rate zone the way
// Garmin does it): Zones 1 to 5 start at 50, 60, 70, 80 and 90 % of max, and
// anything under Zone 1 pays as Zone 1. The best source wins and the piggy bank
// says which (Ray's order):
//   1. the rider's own Garmin: the zone edges and max heart rate its FIT files
//      carry (time_in_zone, zones_target, user_profile), its own edges used as
//      they are;
//   2. a max heart rate set in Settings → Athlete & FTP;
//   3. learned from rides: the highest 10-second heart rate seen on two rides
//      in six months;
//   4. intervals.icu's max heart rate, from its activities;
//   5. estimated from the birth year: max = 208 − 0.7 × age (Tanaka);
//   6. nothing known: max 185, until a ride or the birthday question teaches
//      CrankHog more.
// One max for every sport. LTHR plays no part (2.3.0's seven Friel zones hung on
// it).
//
// So nobody pays themselves more by lowering their zones: a change that would
// pay more (a lower max or lower edges) waits until 30 days after the last one
// did, while one that pays less applies at once; and the max is never below a
// max heart rate the rider's own strap has seen on two rides (a Garmin's own
// edges are raised with it).

export type ZoneSource = 'garmin' | 'set' | 'learned' | 'intervals' | 'age' | 'guess'

/** What the rider's Garmin's FIT files carry: its max heart rate and where its own five zones start. */
export interface GarminZones {
  maxHr?: number | null
  /** Where Zones 1 to 5 start, bpm. */
  bottoms?: readonly number[] | null
}

export interface ZoneInputs {
  /** From the rider's Garmin FIT files. */
  garmin?: GarminZones | null
  /** The max heart rate set in Settings → Athlete & FTP. */
  setMax?: number | null
  /** The highest 10-second heart rate the rider's rides have seen in six months, and on how many rides it was within 2 bpm. */
  seen?: { maxHr: number; rides: number } | null
  /** The newest max heart rate intervals.icu gave with an activity. */
  intervalsMax?: number | null
  birthYear?: number | null
  /** For the age. */
  now: number
}

export interface HrZones {
  /** Max heart rate, bpm: what the five zones hang on. */
  maxHr: number
  /** Where each of the five zones starts, bpm (Zone 1's only for show: anything under it pays as Zone 1). */
  bottoms: number[]
  source: ZoneSource
  /** The edges are the rider's Garmin's own, not percentages of the max. */
  own?: boolean
  /** Raised to a max the rider's strap has seen. */
  floored?: boolean
}

/** What zones are pinned for pay: the zones and when a change last lowered them. */
export interface PayZones extends HrZones {
  /** When these were pinned, epoch ms. */
  at: number
  /** When a change last lowered them (paying more), epoch ms. */
  loweredAt: number | null
}

/** Where Garmin's five zones start, as shares of max heart rate. */
export const ZONE_SHARES: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.9]
/** A max heart rate with nothing else known (a guess for an adult). */
export const GUESS_MAX_HR = 185
/** A max is trusted once seen on this many rides. */
export const SEEN_RIDES = 2
/** A change that pays more waits this long after the last one. */
export const LOWER_EVERY_MS = 30 * 86_400_000

const ok = (v: number | null | undefined, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const okMax = (v: number | null | undefined): v is number => ok(v, 120, 230)

/** Where the five zones start for a max heart rate: the lowest whole bpm at 50, 60, 70, 80 and 90 % of it. */
export function zoneBottoms(maxHr: number): number[] {
  return ZONE_SHARES.map((f) => Math.ceil(f * maxHr - 1e-9))
}

/** Five bottoms that make zones: whole bpm from 40 to 240, each above the last. */
export function readBottoms(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length !== 5) return null
  if (!v.every((x) => ok(x as number, 40, 240))) return null
  const b = (v as number[]).map((x) => Math.round(x))
  for (let i = 1; i < 5; i++) if (b[i]! <= b[i - 1]!) return null
  return b
}

/**
 * The rider's Garmin's zones from the two synced records the FIT files fill: the shared one (`hogbucks.zones.garmin`,
 * which a 2.3.x device also writes, with its max and threshold but no edges) and the edges' own
 * (`hogbucks.zones.garminEdges`, which only a newer device writes). The newer record's max, and the edges from the
 * shared record when it has them, else from their own, so a 2.3.x device importing a newer file never wipes them.
 */
export function mergeGarminRecords(shared: unknown, edges: unknown): GarminZones | null {
  const read = (v: unknown): (GarminZones & { at: number }) | null => {
    if (!v || typeof v !== 'object') return null
    const o = v as { maxHr?: unknown; bottoms?: unknown; at?: unknown }
    return { maxHr: typeof o.maxHr === 'number' && Number.isFinite(o.maxHr) ? o.maxHr : null, bottoms: readBottoms(o.bottoms), at: typeof o.at === 'number' ? o.at : 0 }
  }
  const s = read(shared)
  const e = read(edges)
  if (!s && !e) return null
  const newer = !e || (s && s.at >= e.at) ? s! : e
  const other = newer === s ? e : s
  return { maxHr: newer.maxHr ?? other?.maxHr ?? null, bottoms: s?.bottoms ?? e?.bottoms ?? null }
}

/** The zone (0–4) a heart rate is in: the highest zone whose bottom it reaches, else Zone 1. */
export function hrZoneOf(bpm: number, bottoms: readonly number[]): number {
  let z = 0
  for (let i = 1; i < 5; i++) if (bpm >= (bottoms[i] ?? Infinity)) z = i
  return z
}

/** Tanaka's max heart rate for someone born in `birthYear`, at `now`. */
export function tanakaMaxHr(birthYear: number, now: number): number | null {
  const age = new Date(now).getUTCFullYear() - birthYear
  if (!(age >= 10 && age <= 100)) return null
  return Math.round(208 - 0.7 * age)
}

/** A Garmin's zones: its own edges where they make sense under its max, else percentages of its max; null with neither. */
function garminZones(g: GarminZones | null | undefined): HrZones | null {
  if (!g) return null
  const bottoms = readBottoms(g.bottoms)
  // a max from the watch, else the one its own Zone 5 implies
  const maxHr = okMax(g.maxHr) ? Math.round(g.maxHr) : bottoms && okMax(bottoms[4]! / 0.9) ? Math.round(bottoms[4]! / 0.9) : null
  if (maxHr === null) return null
  if (bottoms && bottoms[4]! < maxHr) return { maxHr, bottoms, source: 'garmin', own: true }
  return { maxHr, bottoms: zoneBottoms(maxHr), source: 'garmin' }
}

const fromMax = (maxHr: number, source: ZoneSource): HrZones => ({ maxHr: Math.round(maxHr), bottoms: zoneBottoms(Math.round(maxHr)), source })

/** The rider's zones, from the best source there is. */
export function resolveHrZones(i: ZoneInputs): HrZones {
  const seen = i.seen && okMax(i.seen.maxHr) && i.seen.rides >= SEEN_RIDES ? Math.round(i.seen.maxHr) : null
  const pick = (): HrZones => {
    const garmin = garminZones(i.garmin)
    if (garmin) return garmin
    if (okMax(i.setMax)) return fromMax(i.setMax, 'set')
    if (seen !== null) return fromMax(seen, 'learned')
    if (okMax(i.intervalsMax)) return fromMax(i.intervalsMax, 'intervals')
    const tanaka = ok(i.birthYear, 1900, 2100) ? tanakaMaxHr(i.birthYear, i.now) : null
    if (tanaka !== null) return fromMax(tanaka, 'age')
    return fromMax(GUESS_MAX_HR, 'guess')
  }
  const z = pick()
  // never under a max the strap has seen twice: a low max would pay every zone early. That's the max the zones pay by
  // (payMaxOf), so a Garmin's own edges set low under a high max are lifted too, by the same ratio, rounded up
  const paysBy = payMaxOf(z)
  if (seen !== null && paysBy < seen) {
    const bottoms = z.own ? z.bottoms.map((b) => Math.ceil((b * seen) / paysBy)) : zoneBottoms(seen)
    return { ...z, maxHr: Math.max(z.maxHr, seen), bottoms, floored: true }
  }
  return z
}

/**
 * The max heart rate the database bounds a workout's zones with (`p_max`): the zones' own max, or less where a
 * Garmin's own edges start a zone below Garmin's percentages of it, so the database's ceiling (a record's max heart
 * rate as a share of this) never takes back a zone the edges gave. 120 to 230.
 */
export function payMaxOf(z: Pick<HrZones, 'maxHr' | 'bottoms'>): number {
  let max = z.maxHr
  for (let i = 1; i < 5; i++) max = Math.min(max, Math.floor((z.bottoms[i] ?? Infinity) / ZONE_SHARES[i]! + 1e-9))
  return Math.max(120, Math.min(230, Math.round(max)))
}

/** Whether `next` would pay more than `prev`: a zone from Zone 2 up starting lower, or a lower max for the database. */
function paysMore(prev: HrZones, next: HrZones): boolean {
  for (let i = 1; i < 5; i++) if ((next.bottoms[i] ?? 0) < (prev.bottoms[i] ?? 0)) return true
  return payMaxOf(next) < payMaxOf(prev)
}

const sameZones = (a: HrZones, b: HrZones) =>
  a.maxHr === b.maxHr && a.source === b.source && !!a.own === !!b.own && !!a.floored === !!b.floored && a.bottoms.every((x, i) => x === b.bottoms[i])

/**
 * The zones pay uses from now: `next` at once when it pays the same or less (no zone starting lower), or when nothing
 * was pinned yet; zones that pay more only once LOWER_EVERY_MS has passed since the last change that lowered them.
 */
export function nextPayZones(prev: PayZones | null, next: HrZones, now: number): PayZones {
  if (!prev) return { ...next, at: now, loweredAt: null }
  if (!paysMore(prev, next)) return sameZones(prev, next) ? prev : { ...next, at: now, loweredAt: prev.loweredAt }
  if (prev.loweredAt !== null && now - prev.loweredAt < LOWER_EVERY_MS) return prev
  return { ...next, at: now, loweredAt: now }
}

/** When zones that pay more, waiting to apply, will (epoch ms), or null when nothing waits. */
export function lowerWaitsUntil(prev: PayZones | null, next: HrZones): number | null {
  if (!prev || !paysMore(prev, next) || prev.loweredAt === null) return null
  return prev.loweredAt + LOWER_EVERY_MS
}

const SOURCES: readonly ZoneSource[] = ['garmin', 'set', 'learned', 'intervals', 'age', 'guess']

/** Reads pinned pay zones back from storage, or null. */
export function readPayZones(v: unknown): PayZones | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const bottoms = readBottoms(o.bottoms)
  if (!okMax(o.maxHr as number) || !bottoms || !SOURCES.includes(o.source as ZoneSource) || typeof o.at !== 'number') return null
  return {
    maxHr: Math.round(o.maxHr as number),
    bottoms,
    source: o.source as ZoneSource,
    ...(o.own === true ? { own: true } : {}),
    ...(o.floored === true ? { floored: true } : {}),
    at: o.at,
    loweredAt: typeof o.loweredAt === 'number' ? o.loweredAt : null,
  }
}

/** How sure the zones are, in the piggy bank's words. */
export const ZONE_SOURCE_WORDS: Record<ZoneSource, string> = {
  garmin: 'From your Garmin',
  set: 'Set by you',
  learned: 'Learned from your rides',
  intervals: 'From intervals.icu',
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
