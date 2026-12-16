// Zone presentation shared by charts, the builder and the HUD. Colours come
// from the validated CSS tokens (styles.css); labels always accompany them.
// Heart-rate zones (Garmin's five, core/metrics/hr-zones5.ts) wear Garmin's own
// colours, grey, blue, green, orange and red (Ray, December 2026), which are
// zone tokens the app already has: power's Z1, Z2, Z3, Z5 and Z6 (`hrZoneVar`).
import { HR_ZONE_NAMES } from '@core/metrics/hr-zones5'

export const POWER_ZONE_LABELS = ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2max', 'Z6 Anaerobic', 'Z7 Neuromuscular'] as const
export const POWER_ZONE_SHORT = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'] as const
/** Garmin's five heart-rate zones: "Z1 Warm up" to "Z5 Maximum". */
export const HR_ZONE_LABELS: readonly string[] = HR_ZONE_NAMES.map((n, i) => `Z${i + 1} ${n}`)
/** Upper bounds (exclusive) as fractions of FTP: Coggan zones. */
export const POWER_ZONE_EDGES = [0.56, 0.76, 0.91, 1.06, 1.21, 1.51, Infinity] as const

export const zoneVar = (i: number): string => `var(--color-z${Math.min(7, Math.max(1, i + 1))})`

/** The zone token each of Garmin's five heart-rate zones wears: grey, blue, green, orange, red. */
const HR_ZONE_TOKENS = [1, 2, 3, 5, 6] as const
const hrToken = (i: number) => HR_ZONE_TOKENS[Math.min(4, Math.max(0, Math.trunc(i)))]!
/** A heart-rate zone's colour (0-based): Garmin's, everywhere heart-rate zones are drawn. */
export const hrZoneVar = (i: number): string => `var(--color-z${hrToken(i)})`

/** 0-based Coggan zone for a fraction of FTP. */
export function zoneIndexForFraction(f: number): number {
  for (let i = 0; i < POWER_ZONE_EDGES.length; i++) if (f < POWER_ZONE_EDGES[i]!) return i
  return 6
}

/** Resolved hex of a zone token (for canvas drawing, which can't read CSS vars). */
export function zoneHex(i: number): string {
  return cssVar(`--color-z${Math.min(7, Math.max(1, i + 1))}`)
}

/** Resolved hex of a heart-rate zone's colour, for canvas drawing. */
export function hrZoneHex(i: number): string {
  return cssVar(`--color-z${hrToken(i)}`)
}

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'
}
