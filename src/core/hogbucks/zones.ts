// Hogbucks: whose heart-rate zones a workout pays by. The zones themselves are
// the app's one model, Garmin's five by percent of max heart rate from the best
// source there is (core/metrics/hr-zones5.ts, re-exported here for Hogbucks'
// callers); anything under Zone 1 pays as Zone 1. This file is what pay adds:
//
// So nobody pays themselves more by lowering their zones: a change that would
// pay more (a lower max or lower edges) waits until 30 days after the last one
// did, while one that pays less applies at once; and the max is never below a
// max heart rate the rider's own strap has seen on two rides (a Garmin's own
// edges are raised with it), as everywhere else.
import { payMaxOf, readHrZones, type HrZones, type ZoneSource } from '../metrics/hr-zones5'

export {
  GUESS_MAX_HR,
  SEEN_RIDES,
  ZONE_SHARES,
  ZONE_SOURCE_WORDS,
  hrZoneOf,
  maxHeld10s,
  mergeGarminRecords,
  payMaxOf,
  readBottoms,
  resolveHrZones,
  tanakaMaxHr,
  zoneBottoms,
  type GarminZones,
  type HrZones,
  type ZoneInputs,
  type ZoneSource,
} from '../metrics/hr-zones5'

/** What zones are pinned for pay: the zones and when a change last lowered them. */
export interface PayZones extends HrZones {
  /** When these were pinned, epoch ms. */
  at: number
  /** When a change last lowered them (paying more), epoch ms. */
  loweredAt: number | null
}

/** A change that pays more waits this long after the last one. */
export const LOWER_EVERY_MS = 30 * 86_400_000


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

/** Reads pinned pay zones back from storage, or null. */
export function readPayZones(v: unknown): PayZones | null {
  const z = readHrZones(v)
  const o = v as Record<string, unknown> | null
  if (!z || typeof o?.at !== 'number') return null
  return { ...z, at: o.at, loweredAt: typeof o.loweredAt === 'number' ? o.loweredAt : null }
}

/** Whether to offer the birthday question: nothing better than a guess is known. */
export const wantsBirthday = (z: { source: ZoneSource }) => z.source === 'guess'
