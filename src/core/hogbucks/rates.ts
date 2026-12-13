// Hogbucks (December 2026, Ray's design): what a minute pays. Every workout pays
// for its time in each of the rider's five heart-rate zones, Garmin's (by
// percent of max heart rate, or the rider's own Garmin's edges: zones.ts),
// 1, 2, 3, 5 and 7 a minute (rides without heart rate by Coggan power, its
// Zones 5 to 7 as Zone 5, anything with neither at the Zone 2 rate). The
// database pays at its own rates (`hogbucks_config.rates5`,
// supabase/migrations/*_hogbucks_garmin_zones.sql) and carries fractions to the
// next workout; the app shows what a workout will pay at the rates it last
// read, which are these until it has read them. (2.3.0 paid by Friel's seven
// zones, 1 to 7 a minute; the database still pays those apps that way.)

/** Five zones: Garmin's Z1 to Z5 (or Coggan Z1–Z4, and Z5–Z7 as Z5, for power). */
export const ZONE_COUNT = 5

/** Hogbucks a minute in each zone, until the cloud's rates are read. */
export const DEFAULT_RATES: readonly number[] = [1, 2, 3, 5, 7]

/** The zones' short names, as the ride card and the piggy bank show them. */
export const ZONE_SHORT: readonly string[] = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']

/** Index of Zone 2, the rate a workout with neither heart rate nor power pays at. */
export const Z2 = 1

/** Seconds in each of the five zones (always five, never negative). */
export type ZoneSeconds = readonly number[]

/** Five zeros. */
export const noZoneSeconds = (): number[] => Array.from({ length: ZONE_COUNT }, () => 0)

/** Rates the cloud sent (`rates5`), or the defaults when they aren't five sensible numbers. */
export function readRates(v: unknown): readonly number[] {
  if (!Array.isArray(v) || v.length !== ZONE_COUNT) return DEFAULT_RATES
  return v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1000) ? (v as number[]) : DEFAULT_RATES
}

/** Thousandths of a Hogbuck a workout earns, before the carry: the database's own sum. */
export function payMilli(zoneS: ZoneSeconds, rates: readonly number[] = DEFAULT_RATES): number {
  let milli = 0
  for (let i = 0; i < ZONE_COUNT; i++) milli += ((zoneS[i] ?? 0) * (rates[i] ?? 0) * 1000) / 60
  return Math.floor(milli)
}

/** Whole Hogbucks a workout pays with `carryMilli` already owed from earlier ones (what the database will pay). */
export function payFor(zoneS: ZoneSeconds, rates: readonly number[] = DEFAULT_RATES, carryMilli = 0): number {
  return Math.floor((Math.max(0, Math.min(999, carryMilli)) + payMilli(zoneS, rates)) / 1000)
}

/** Whole seconds in each zone, rounded so they still add up to the rounded whole. */
export function wholeSeconds(zoneS: ZoneSeconds): number[] {
  const out = noZoneSeconds()
  let given = 0
  let exact = 0
  for (let i = 0; i < ZONE_COUNT; i++) {
    exact += Math.max(0, zoneS[i] ?? 0)
    const want = Math.round(exact)
    out[i] = want - given
    given = want
  }
  return out
}
