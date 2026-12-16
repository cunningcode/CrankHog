// Every metric the HUD can show. A widget reads one primitive from the live
// frame (4 Hz) and the ride store (1–4 Hz), so it re-renders only when its
// own number changes.
import type { LiveFrame } from '@shared/live'
import type { AthleteSnapshot } from '@core/ride/types'
import { shownGrade } from '@core/journeys/shown-grade'
import { kcalShown } from '@core/metrics/energy'
import { HR_ZONE_NAMES, hrZoneLabel, hrZoneNow } from '@core/metrics/hr-zones5'
import { COGGAN_POWER } from '@core/metrics/zones'
import { shownTargetW } from '@core/ride/plan'
import { isRouteTick } from '@core/ride/route-plan'
import { displayElevation, distanceUnit, elevationUnit, formatLongDistanceFixed, formatSpeedKmh, formatTempC, speedUnit, tempUnit, type SpeedUnitSetting, type UnitSystem } from '@core/units'
import { courseTickOf, riderSpeedKmh, type rideStore } from '../stores/ride'
import { formatDuration } from '../ui/format'
import { hrZoneVar } from '../ui/zones'

export interface HudState {
  frame: LiveFrame
  ride: ReturnType<typeof rideStore.getState>
  athlete: AthleteSnapshot
  /** Epoch ms, refreshed by the frame clock. */
  wall: number
  /** Distance and temperature. */
  units: UnitSystem
  speedUnit: SpeedUnitSetting
}

export type WidgetGroup = 'Power' | 'Heart rate' | 'Cadence' | 'Time' | 'Speed & distance' | 'Energy' | 'Trainer' | 'Body'

export interface WidgetDef {
  id: string
  label: string
  group: WidgetGroup
  unit?: string | ((s: HudState) => string)
  /** Series colour for the line-key. */
  accent?: string
  read: (s: HudState) => number | string | null
  /** Small caption under the number (must also be a primitive). */
  sub?: (s: HudState) => string | undefined
  /**
   * The colour the number itself wears, a CSS colour (a primitive too). Only heart rate has one: its zone's, Garmin's
   * colours (Ray, December 2026), always with the zone named beside it, so colour is never the only cue.
   */
  tone?: (s: HudState) => string | undefined
}

/** The zone the live heart rate is in, by the rider's zones (null without a reading or zones). */
const hrZoneLive = (s: HudState) => hrZoneNow(s.frame.hr, s.athlete.hrZones?.bottoms)
/** The live heart rate's zone colour. */
export const hrTone = (s: HudState): string | undefined => {
  const z = hrZoneLive(s)
  return z === null ? undefined : hrZoneVar(z)
}

const POWER = 'var(--color-power)'
const HR = 'var(--color-hr)'
const CAD = 'var(--color-cadence)'
const SPEED = 'var(--color-speed)'
const WBAL = 'var(--color-wbal)'

/** Running climbing totals along a journey's road, kept per road so a widget reading 4 times a second doesn't add it up again. */
const gainCache = new WeakMap<readonly { distM: number; ele: number }[], Float64Array>()
/** How far up this ride has gone along its road, m: a route ride's own count (every lap), or the journey's (null off both). */
function climbedM(s: HudState): number | null {
  if (isRouteTick(s.ride.plan)) return s.ride.plan.route.gainedM
  const course = s.ride.journeyCourse
  const tick = courseTickOf(s.ride)
  if (!course || !tick) return null
  const prof = course.route.profile
  let gain = gainCache.get(prof)
  if (!gain) {
    gain = new Float64Array(prof.length)
    for (let i = 1; i < prof.length; i++) gain[i] = gain[i - 1]! + Math.max(0, prof[i]!.ele - prof[i - 1]!.ele)
    gainCache.set(prof, gain)
  }
  const at = (m: number) => {
    let lo = 0
    let hi = prof.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (prof[mid]!.distM <= m) lo = mid
      else hi = mid - 1
    }
    return gain[lo] ?? 0
  }
  return Math.max(0, at(tick.progressM) - at(tick.startM))
}

const pctOf = (v: number | null, ref: number | undefined | null) => (v === null || !ref ? null : Math.round((v / ref) * 100))
const zoneName = (frac: number | null, scheme: typeof COGGAN_POWER) => {
  if (frac === null) return null
  const z = scheme.zones.find((z) => frac >= z.lo && (z.hi === null || frac < z.hi))
  return z ? `${z.short} ${z.name}` : null
}
// none during an FTP-test effort with ERG off: its pacing target isn't one to hold (shownTargetW)
const target = (s: HudState) => shownTargetW(s.ride.plan) ?? s.frame.trainer.targetW
/** Calories burned so far (~24 % efficiency makes 1 kJ ≈ 1 kcal), or none until the ride has had power to count from. */
const kcal = (s: HudState) => kcalShown(s.ride.snapshot?.kj, s.ride.metrics?.avgPower != null)

/** Rough carbohydrate share of energy by intensity (estimate, labelled as such). */
export function carbShare(intensity: number | null): number {
  if (intensity === null) return 0.5
  return Math.max(0.3, Math.min(0.95, 0.3 + 1.1 * (intensity - 0.5)))
}

export const WIDGETS: readonly WidgetDef[] = [
  // ---- power
  { id: 'power', label: 'Power', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.frame.power },
  { id: 'power3s', label: 'Power · 3 s', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.frame.power3s },
  { id: 'power10s', label: 'Power · 10 s', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.frame.power10s },
  { id: 'power30s', label: 'Power · 30 s', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.frame.power30s },
  { id: 'lapPower', label: 'Interval avg', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.ride.metrics?.lap.avgPower ?? null },
  { id: 'avgPower', label: 'Ride avg', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.ride.metrics?.avgPower ?? null },
  { id: 'maxPower', label: 'Max power', group: 'Power', unit: 'W', accent: POWER, read: (s) => s.ride.metrics?.maxPower ?? null },
  { id: 'np', label: 'Normalized power', group: 'Power', unit: 'W', read: (s) => s.ride.snapshot?.np ?? null },
  { id: 'if', label: 'Intensity (IF)', group: 'Power', read: (s) => (s.ride.metrics?.if === null || s.ride.metrics?.if === undefined ? null : s.ride.metrics.if.toFixed(2)) },
  { id: 'tss', label: 'TSS', group: 'Power', read: (s) => (s.ride.snapshot?.tss === null || s.ride.snapshot?.tss === undefined ? null : Math.round(s.ride.snapshot.tss)) },
  { id: 'wkg', label: 'W/kg · 3 s', group: 'Power', unit: 'W/kg', read: (s) => (s.frame.power3s === null ? null : (s.frame.power3s / s.athlete.weightKg).toFixed(2)) },
  { id: 'pctFtp', label: '% FTP · 3 s', group: 'Power', unit: '%', read: (s) => pctOf(s.frame.power3s, s.athlete.ftpW) },
  { id: 'powerZone', label: 'Power zone', group: 'Power', read: (s) => zoneName(s.frame.power3s === null ? null : s.frame.power3s / s.athlete.ftpW, COGGAN_POWER) },
  { id: 'target', label: 'Target', group: 'Power', unit: 'W', accent: POWER, read: (s) => target(s) },
  { id: 'delta', label: 'vs target · 3 s', group: 'Power', unit: 'W', read: (s) => {
    const t = target(s)
    return t === null || s.frame.power3s === null ? null : `${s.frame.power3s - t > 0 ? '+' : ''}${s.frame.power3s - t}`
  } },
  { id: 'wbal', label: 'W′ balance', group: 'Power', unit: '%', accent: WBAL, read: (s) => s.ride.snapshot?.wbalPct ?? null, sub: (s) => (s.ride.metrics ? `${(s.ride.metrics.wbalJ / 1000).toFixed(1)} kJ left` : undefined) },
  { id: 'balance', label: 'L/R balance', group: 'Power', read: (s) => (s.frame.lrBalance === null ? null : `${Math.round(s.frame.lrBalance)} / ${Math.round(100 - s.frame.lrBalance)}`) },
  // ---- heart rate
  {
    id: 'hr',
    label: 'Heart rate',
    group: 'Heart rate',
    unit: 'bpm',
    accent: HR,
    read: (s) => s.frame.hr,
    // the zone it's in, named under it and worn as its colour
    sub: (s) => {
      const z = hrZoneLive(s)
      return z === null ? undefined : `Z${z + 1} ${HR_ZONE_NAMES[z]}`
    },
    tone: hrTone,
  },
  { id: 'lapHr', label: 'Interval avg HR', group: 'Heart rate', unit: 'bpm', accent: HR, read: (s) => s.ride.metrics?.lap.avgHr ?? null },
  { id: 'avgHr', label: 'Ride avg HR', group: 'Heart rate', unit: 'bpm', accent: HR, read: (s) => s.ride.metrics?.avgHr ?? null },
  { id: 'maxHr', label: 'Max HR', group: 'Heart rate', unit: 'bpm', accent: HR, read: (s) => s.ride.metrics?.maxHr ?? null },
  { id: 'pctMaxHr', label: '% max HR', group: 'Heart rate', unit: '%', read: (s) => pctOf(s.frame.hr, s.athlete.hrZones?.maxHr ?? s.athlete.maxHr) },
  { id: 'pctLthr', label: '% LTHR', group: 'Heart rate', unit: '%', read: (s) => pctOf(s.frame.hr, s.athlete.lthr) },
  // Garmin's five zones, from the rider's zones as athleteSnapshot reads them (core/metrics/hr-zones5.ts)
  { id: 'hrZone', label: 'HR zone', group: 'Heart rate', read: (s) => hrZoneLabel(s.frame.hr, s.athlete.hrZones?.bottoms), tone: hrTone },
  { id: 'dfa', label: 'DFA α1', group: 'Heart rate', read: (s) => (s.frame.dfaA1 === null ? null : s.frame.dfaA1.toFixed(2)), sub: () => 'Experimental · ~0.75 at aerobic threshold' },
  { id: 'rmssd', label: 'HRV (RMSSD)', group: 'Heart rate', unit: 'ms', read: (s) => s.frame.rmssd },
  { id: 'decoupling', label: 'Decoupling (Pa:HR)', group: 'Heart rate', unit: '%', read: (s) => (s.ride.metrics?.decouplingPct === null || s.ride.metrics?.decouplingPct === undefined ? null : s.ride.metrics.decouplingPct.toFixed(1)) },
  // ---- cadence
  { id: 'cadence', label: 'Cadence', group: 'Cadence', unit: 'rpm', accent: CAD, read: (s) => s.frame.cadence, sub: (s) => {
    const c = s.ride.plan?.cadence
    return c ? (c.low !== undefined && c.high !== undefined ? `Target ${c.low}–${c.high}` : c.rpm !== undefined ? `Target ${c.rpm}` : undefined) : undefined
  } },
  { id: 'lapCadence', label: 'Interval avg cadence', group: 'Cadence', unit: 'rpm', accent: CAD, read: (s) => s.ride.metrics?.lap.avgCadence ?? null },
  { id: 'avgCadence', label: 'Ride avg cadence', group: 'Cadence', unit: 'rpm', accent: CAD, read: (s) => s.ride.metrics?.avgCadence ?? null },
  // ---- time
  { id: 'elapsed', label: 'Elapsed', group: 'Time', read: (s) => (s.ride.snapshot ? formatDuration(s.ride.snapshot.elapsedS) : null) },
  { id: 'moving', label: 'Moving time', group: 'Time', read: (s) => (s.ride.snapshot ? formatDuration(s.ride.snapshot.movingS) : null) },
  { id: 'intervalLeft', label: 'Interval left', group: 'Time', read: (s) => (s.ride.plan?.segmentRemainingS == null ? null : formatDuration(Math.ceil(s.ride.plan.segmentRemainingS))) },
  { id: 'workoutLeft', label: 'Workout left', group: 'Time', read: (s) => (s.ride.plan?.remainingS == null ? null : formatDuration(s.ride.plan.remainingS)) },
  { id: 'lapTime', label: 'Lap time', group: 'Time', read: (s) => (s.ride.metrics ? formatDuration(s.ride.metrics.lap.seconds) : null) },
  { id: 'clock', label: 'Time of day', group: 'Time', read: (s) => new Date(s.wall).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) },
  // ---- speed & distance
  { id: 'speed', label: 'Speed', group: 'Speed & distance', unit: (s) => speedUnit(s.speedUnit), accent: SPEED, read: (s) => {
    const v = riderSpeedKmh(s.ride.plan, s.frame.speedKmh)
    const kmh = v === null ? null : Math.round(v * 10) / 10
    return s.speedUnit === 'mph' ? formatSpeedKmh(kmh, 'mph') : kmh
  } },
  { id: 'distance', label: 'Distance', group: 'Speed & distance', unit: (s) => distanceUnit(s.units), read: (s) => (s.ride.snapshot ? formatLongDistanceFixed(s.ride.snapshot.distanceM, s.units, 2) : null) },
  { id: 'grade', label: 'Grade', group: 'Speed & distance', unit: '%', read: (s) => {
    // on a journey, what the legs feel: the road's grade in Road, the trainer's slope when it's on one of its own, never the mountain behind it
    const j = courseTickOf(s.ride)
    const g = j ? shownGrade(j, s.frame.trainer.rawGradePct).gradePct : (s.ride.plan?.grade ?? s.frame.trainer.rawGradePct)
    return g === null || g === undefined ? null : g.toFixed(1)
  } },
  { id: 'climbed', label: 'Climbed', group: 'Speed & distance', unit: (s) => elevationUnit(s.units), read: (s) => {
    const m = climbedM(s)
    return m === null ? null : Math.round(displayElevation(m, s.units))
  } },
  { id: 'altitude', label: 'Altitude', group: 'Speed & distance', unit: (s) => elevationUnit(s.units), read: (s) => {
    const m = s.ride.plan?.journey?.ele ?? s.ride.plan?.altitude ?? null
    return m === null ? null : Math.round(displayElevation(m, s.units))
  } },
  // ---- energy
  { id: 'kj', label: 'Work', group: 'Energy', unit: 'kJ', read: (s) => s.ride.snapshot?.kj ?? null },
  { id: 'kcal', label: 'Calories', group: 'Energy', unit: 'kcal', read: kcal, sub: (s) => (kcal(s) === null ? 'Estimate' : `${s.ride.snapshot!.kj}\u00a0kJ · estimate`) }, // the kJ never wraps away from its number
  { id: 'carbs', label: 'Carbs burned', group: 'Energy', unit: 'g', read: (s) => {
    const k = kcal(s)
    return k === null ? null : Math.round((k * carbShare(s.ride.metrics?.if ?? null)) / 4)
  }, sub: () => 'Estimate' },
  // ---- trainer
  { id: 'mode', label: 'Trainer mode', group: 'Trainer', read: (s) => (s.frame.trainer.mode === 'sim' && s.ride.plan?.journey?.trainerOnRoad ? 'Road' : ({ idle: 'Idle', erg: 'ERG', resistance: 'Level', sim: 'Slope', hr: 'HR' })[s.frame.trainer.mode]) },
  { id: 'trainerTarget', label: 'Sent to trainer', group: 'Trainer', read: (s) => {
    const t = s.frame.trainer
    return t.targetW !== null ? `${t.targetW} W` : t.gradePct !== null ? `${t.gradePct.toFixed(1)} %` : t.resistancePct !== null ? `L ${Math.round(t.resistancePct)} %` : null
  } },
  { id: 'intensity', label: 'Intensity', group: 'Trainer', unit: '%', read: (s) => s.frame.trainer.intensityPct },
  // ---- body
  { id: 'coreTemp', label: 'Core temp', group: 'Body', unit: (s) => tempUnit(s.units), read: (s) => formatTempC(s.frame.coreTemp, s.units) },
]

export const WIDGET_BY_ID: ReadonlyMap<string, WidgetDef> = new Map(WIDGETS.map((w) => [w.id, w]))

/** The groups, in the order pickers list them. */
export const WIDGET_GROUPS: readonly WidgetGroup[] = ['Power', 'Heart rate', 'Cadence', 'Time', 'Speed & distance', 'Energy', 'Trainer', 'Body']

/** The full-window view's cockpit when the rider hasn't chosen: the road's numbers left of power, the body's right. */
export const COCKPIT_DEFAULT = { left: ['speed', 'distance', 'climbed'], right: ['cadence', 'hr', 'grade'] } as const
/** What the cockpit's middle can hold: power, in its forms. */
export const COCKPIT_CENTRES = ['power3s', 'power', 'power10s', 'power30s', 'wkg', 'pctFtp'] as const

export type HudView = 'free' | 'workout' | 'route'

export interface HudPreset {
  id: string
  name: string
  tiles: string[]
}

export const PRESETS: readonly HudPreset[] = [
  { id: 'workout', name: 'Workout', tiles: ['hr', 'cadence', 'lapPower', 'np', 'tss', 'kcal', 'wbal', 'workoutLeft'] },
  { id: 'data', name: 'Everything', tiles: ['hr', 'cadence', 'power10s', 'power30s', 'lapPower', 'avgPower', 'np', 'if', 'tss', 'kj', 'kcal', 'wbal', 'wkg', 'pctFtp', 'powerZone', 'hrZone', 'decoupling', 'moving', 'workoutLeft', 'speed', 'distance', 'carbs', 'balance'] },
  { id: 'ftp', name: 'FTP test', tiles: ['hr', 'cadence', 'power10s', 'power30s', 'lapPower', 'wbal', 'pctMaxHr', 'intervalLeft'] },
  { id: 'route', name: 'Route', tiles: ['hr', 'cadence', 'speed', 'distance', 'grade', 'np', 'kcal', 'moving'] },
  { id: 'minimal', name: 'Minimal', tiles: ['hr', 'cadence', 'np', 'moving'] },
]

export const DEFAULT_LAYOUT: Record<HudView, string[]> = {
  // calories in place of work: the card's caption keeps the kJ
  free: ['cadence', 'hr', 'power10s', 'speed', 'np', 'tss', 'kcal', 'moving'],
  workout: PRESETS[0]!.tiles,
  route: PRESETS[3]!.tiles,
}
