// Heart-rate zones, the way Garmin does them (Ray, December 2026: "i think all HR
// zones should be based off of the way garmin does it", then "Yes, everywhere"):
// five zones by percent of max heart rate, Zones 1 to 5 starting at 50, 60, 70,
// 80 and 90 % of max, anything under Zone 1 counting as Zone 1. One model for
// every heart-rate zone in the app: the ride screen's HR zone, a ride's time in
// zones (History, a friend's ride, the coach), Settings → Athlete & FTP, and
// Hogbucks' pay, which pins its own copy (core/hogbucks/zones.ts). Power zones
// stay Coggan's seven (zones.ts).
//
// The best source wins, and the app says which (Ray's order):
//   1. the rider's own Garmin: the zone edges and max heart rate its FIT files
//      carry (time_in_zone, zones_target, user_profile), its own edges used as
//      they are, unless the rider overrules it with a max of their own (Ray:
//      "garmin first, but you can overrule"): typing a Max HR in Settings over
//      their Garmin's zones, or choosing it there, puts it first;
//   2. their WHOOP's max heart rate, while it's connected; their own max overrules
//      it the same way (a Garmin's comes before it, as it brings its own edges);
//   3. intervals.icu's max heart rate, from its activities;
//   4. a max heart rate set in Settings → Athlete & FTP, which typing puts first
//      (Ray, December 2026: Garmin and WHOOP, "then Intervals ICU, and then so on");
//   5. estimated from the birth year: max = 220 − age;
//   6. nothing known: max 185, until the birthday question teaches CrankHog
//      more.
// The rider can switch to any other source they have in Settings (`choice`).
// The highest heart rate CrankHog has seen is never a source (Ray, December
// 2026: "having max that crankhog has seen is a big mistake"): a ride shows the
// max is at least that, never that it's no higher. A rider who had only ridden
// steadily, 163 bpm at most, was in Zone 5 at 147.
// One max for every sport. LTHR plays no part in the zones (Friel's seven hung
// on it before); it still scores heart-rate load (hr-load.ts). Only a max the
// rider typed is held to what their own strap has seen on two rides: never
// below it. Hogbucks holds every source to it, for pay alone (flooredForPay).

/** `learned` is only read back, from zones pinned and rides saved before December 2026: nothing gives it now. */
export type ZoneSource = 'garmin' | 'whoop' | 'set' | 'learned' | 'intervals' | 'age' | 'guess'

/** What the rider's Garmin's FIT files carry: its max heart rate and where its own five zones start. */
export interface GarminZones {
  maxHr?: number | null
  /** Where Zones 1 to 5 start, bpm. */
  bottoms?: readonly number[] | null
}

export interface ZoneInputs {
  /** From the rider's Garmin FIT files. */
  garmin?: GarminZones | null
  /** The max heart rate the rider's WHOOP has for them, while it's connected. */
  whoopMax?: number | null
  /** The max heart rate set in Settings → Athlete & FTP. */
  setMax?: number | null
  /** The rider overruled every other source with that max (Settings): it comes first, while there is one. */
  setMaxFirst?: boolean
  /** The source the rider picked in Settings: it comes first, while it has anything to give. */
  choice?: ZoneSource | null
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
  /** Where each of the five zones starts, bpm (Zone 1's only for show: anything under it counts as Zone 1). */
  bottoms: number[]
  source: ZoneSource
  /** The edges are the rider's Garmin's own, not percentages of the max. */
  own?: boolean
  /** A max the rider typed, raised to one their strap has seen. */
  floored?: boolean
}

/** Five zones. */
export const HR_ZONE_COUNT = 5
/** Where Garmin's five zones start, as shares of max heart rate. */
export const ZONE_SHARES: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.9]
/** Garmin's names for its five zones, in the interface's sentence case. */
export const HR_ZONE_NAMES: readonly string[] = ['Warm up', 'Easy', 'Aerobic', 'Threshold', 'Maximum']
/** A max heart rate with nothing else known (a guess for an adult). */
export const GUESS_MAX_HR = 185
/** A typed max is raised to one seen on this many rides. */
export const SEEN_RIDES = 2
/** Every source, best first. */
export const ZONE_SOURCES: readonly ZoneSource[] = ['garmin', 'whoop', 'intervals', 'set', 'learned', 'age', 'guess']

const ok = (v: number | null | undefined, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
/** A max heart rate worth believing: 120 to 230 bpm. */
export const isMaxHr = (v: number | null | undefined): v is number => ok(v, 120, 230)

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

/** The zone (0–4) a heart rate is in: the highest zone whose bottom it reaches, else Zone 1. */
export function hrZoneOf(bpm: number, bottoms: readonly number[]): number {
  let z = 0
  for (let i = 1; i < 5; i++) if (bpm >= (bottoms[i] ?? Infinity)) z = i
  return z
}

/** The max heart rate age gives someone born in `birthYear`, at `now`: 220 − age (Ray's pick). */
export function ageMaxHr(birthYear: number, now: number): number | null {
  const age = new Date(now).getUTCFullYear() - birthYear
  if (!(age >= 10 && age <= 100)) return null
  return 220 - age
}

/** A Garmin's zones: its own edges where they make sense under its max, else percentages of its max; null with neither. */
export function garminZonesOf(g: GarminZones | null | undefined): HrZones | null {
  if (!g) return null
  const bottoms = readBottoms(g.bottoms)
  // a max from the watch, else the one its own Zone 5 implies
  const maxHr = isMaxHr(g.maxHr) ? Math.round(g.maxHr) : bottoms && isMaxHr(bottoms[4]! / 0.9) ? Math.round(bottoms[4]! / 0.9) : null
  if (maxHr === null) return null
  if (bottoms && bottoms[4]! < maxHr) return { maxHr, bottoms, source: 'garmin', own: true }
  return { maxHr, bottoms: zoneBottoms(maxHr), source: 'garmin' }
}

const fromMax = (maxHr: number, source: ZoneSource): HrZones => ({ maxHr: Math.round(maxHr), bottoms: zoneBottoms(Math.round(maxHr)), source })

/** The zones each source the rider has would give, best first (never the guess). */
export function zoneOptions(i: ZoneInputs): HrZones[] {
  const byAge = ok(i.birthYear, 1900, 2100) ? ageMaxHr(i.birthYear, i.now) : null
  return [
    garminZonesOf(i.garmin),
    isMaxHr(i.whoopMax) ? fromMax(i.whoopMax, 'whoop') : null,
    isMaxHr(i.intervalsMax) ? fromMax(i.intervalsMax, 'intervals') : null,
    isMaxHr(i.setMax) ? typedMax(i.setMax, i.seen) : null,
    byAge !== null ? fromMax(byAge, 'age') : null,
  ].filter((z): z is HrZones => z !== null)
}

/** The rider's zones: from the source they picked, else the best there is. */
export function resolveHrZones(i: ZoneInputs): HrZones {
  const options = zoneOptions(i)
  const picked = i.setMaxFirst ? 'set' : i.choice
  return options.find((z) => z.source === picked) ?? options.find((z) => z.source === i.choice) ?? options[0] ?? fromMax(GUESS_MAX_HR, 'guess')
}

/** A max the rider typed, never under one their strap has seen twice: a low max puts every second in a zone too high. */
function typedMax(setMax: number, seen: ZoneInputs['seen']): HrZones {
  const z = fromMax(setMax, 'set')
  if (!seen || !isMaxHr(seen.maxHr) || seen.rides < SEEN_RIDES || z.maxHr >= seen.maxHr) return z
  return { ...fromMax(seen.maxHr, 'set'), floored: true }
}

/**
 * The max heart rate the zones work by: their own max, or less where a Garmin's own edges start a zone below Garmin's
 * percentages of it. Hogbucks sends it to the database as `p_max`, whose ceiling (a record's max heart rate as a share
 * of this) then never takes back a zone the edges gave. 120 to 230.
 */
export function payMaxOf(z: Pick<HrZones, 'maxHr' | 'bottoms'>): number {
  let max = z.maxHr
  for (let i = 1; i < 5; i++) max = Math.min(max, Math.floor((z.bottoms[i] ?? Infinity) / ZONE_SHARES[i]! + 1e-9))
  return Math.max(120, Math.min(230, Math.round(max)))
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

/** Reads zones back from storage (max, bottoms and source, and the flags), or null when they don't make sense. */
export function readHrZones(v: unknown): HrZones | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const bottoms = readBottoms(o.bottoms)
  if (!isMaxHr(o.maxHr as number) || !bottoms || !ZONE_SOURCES.includes(o.source as ZoneSource)) return null
  return {
    maxHr: Math.round(o.maxHr as number),
    bottoms,
    source: o.source as ZoneSource,
    ...(o.own === true ? { own: true } : {}),
    ...(o.floored === true ? { floored: true } : {}),
  }
}

/** Where the zones came from, in the app's words (the piggy bank's, Settings', a ride's). */
export const ZONE_SOURCE_WORDS: Record<ZoneSource, string> = {
  garmin: 'From your Garmin',
  whoop: 'From your WHOOP',
  set: 'Set by you',
  learned: 'Learned from your rides',
  intervals: 'From intervals.icu',
  age: 'Estimated from your age',
  guess: 'A starting guess',
}

/**
 * The zone (0–4) a heart rate on the ride screen is in, or null without a reading (null, NaN, or 0 from a strap that
 * lost contact) or without zones: what its number is coloured by and named with (Ray, December 2026).
 */
export function hrZoneNow(bpm: number | null | undefined, bottoms: readonly number[] | null | undefined): number | null {
  const b = readBottoms(bottoms)
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0 || !b) return null
  return hrZoneOf(bpm, b)
}

/** "Z2 Easy": the ride screen's HR zone for a heart rate, or null without a reading or zones. */
export function hrZoneLabel(bpm: number | null | undefined, bottoms: readonly number[] | null | undefined): string | null {
  const z = hrZoneNow(bpm, bottoms)
  return z === null ? null : `Z${z + 1} ${HR_ZONE_NAMES[z]}`
}

/**
 * A zone's heart rates in words, "140–163 bpm": Zone 1 as everything under Zone 2 ("under 120 bpm"), since anything
 * under Zone 1 counts as Zone 1, and the top zone open ("180+ bpm"). Null without zones.
 */
export function hrZoneRangeWords(z: number, bottoms: readonly number[] | null | undefined): string | null {
  const b = readBottoms(bottoms)
  if (!b || !Number.isInteger(z) || z < 0 || z >= HR_ZONE_COUNT) return null
  if (z === 0) return `under ${b[1]} bpm`
  if (z === HR_ZONE_COUNT - 1) return `${b[z]}+ bpm`
  return `${b[z]}–${b[z + 1]! - 1} bpm`
}

/**
 * Seconds in each of the five zones, one second a reading. A missing reading (null, NaN, or 0 from a strap that lost
 * contact) counts nowhere; anything under Zone 1 counts as Zone 1, as Hogbucks pays it.
 */
export function hrZoneSeconds(hr: ArrayLike<number | null>, bottoms: readonly number[]): number[] {
  const out = Array.from({ length: HR_ZONE_COUNT }, () => 0)
  for (let i = 0; i < hr.length; i++) {
    const v = hr[i]
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue
    const z = hrZoneOf(v, bottoms)
    out[z] = (out[z] ?? 0) + 1
  }
  return out
}

/** Each zone's range in bpm for a table: from its bottom to a beat under the next one's, the top zone open. */
export function hrZoneRanges(bottoms: readonly number[]): { lo: number; hi: number | null }[] {
  return bottoms.map((lo, i) => ({ lo, hi: i < bottoms.length - 1 ? bottoms[i + 1]! - 1 : null }))
}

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
