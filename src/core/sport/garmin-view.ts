// What a Garmin activity's History page shows of its numbers (renderer features/garmin/GarminActivityPage.tsx),
// worked out here so it's tested: the tiles, pace the way each sport talks about it, and the run cadence some devices
// give in strides rather than steps.
import { formatElevation, formatSpeedMps, formatTempC, speedUnit, tempUnit, type SpeedSystem, type UnitSystem } from '../units'
import { formatSportDistance } from './format'
import type { GarminExtras } from './garmin-activity'
import type { FitSession } from './garmin-detail'
import type { SportGroup } from './group'

const M_PER_MI = 1609.344
const M_PER_YD = 0.9144

const clock = (s: number) => {
  const r = Math.round(s)
  const h = Math.floor(r / 3600)
  const m = Math.floor((r % 3600) / 60)
  const sec = r % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

/** Speed as the sport says it: a run or walk's pace a kilometre or mile, a swim's a 100 m or yd, anything else as speed. */
export function paceText(mps: number | null | undefined, group: SportGroup, units: UnitSystem, speed: SpeedSystem): string | null {
  if (mps === null || mps === undefined || !(mps > 0)) return null
  if (group === 'swim') return `${clock((units === 'imperial' ? 100 * M_PER_YD : 100) / mps)} /100 ${units === 'imperial' ? 'yd' : 'm'}`
  if (group === 'run') return `${clock((units === 'imperial' ? M_PER_MI : 1000) / mps)} /${units === 'imperial' ? 'mi' : 'km'}`
  return `${formatSpeedMps(mps, speed)} ${speedUnit(speed)}`
}

/**
 * What Garmin's run cadence is to be multiplied by to be steps a minute: some devices give strides (a step each foot is
 * a stride of two). The steps it counted over its moving time say which; without them, a running cadence under 125 is
 * strides (nobody runs that slowly in steps).
 */
export function runCadenceFactor(x: Pick<GarminExtras, 'avgRunCad' | 'steps'>, movingS: number, group: SportGroup): 1 | 2 {
  const c = x.avgRunCad
  if (!c || !(c > 0)) return 1
  if (x.steps && x.steps > 0 && movingS > 0) {
    const fromSteps = x.steps / (movingS / 60)
    return Math.abs(2 * c - fromSteps) < Math.abs(c - fromSteps) ? 2 : 1
  }
  return group === 'run' && c < 125 ? 2 : 1
}

/** The cadence to show and its unit: a ride's pedalling, a run's steps, a swim's strokes. */
export function cadenceOf(x: GarminExtras, movingS: number, group: SportGroup): { avg: number; max: number | null; unit: string } | null {
  if (group === 'ride' && x.avgBikeCad) return { avg: x.avgBikeCad, max: x.maxBikeCad ?? null, unit: 'rpm' }
  if (group === 'swim' && x.avgSwimCad) return { avg: x.avgSwimCad, max: null, unit: 'strokes/min' }
  if (x.avgRunCad) {
    const k = runCadenceFactor(x, movingS, group)
    return { avg: x.avgRunCad * k, max: x.maxRunCad ? x.maxRunCad * k : null, unit: 'spm' }
  }
  if (x.avgBikeCad) return { avg: x.avgBikeCad, max: x.maxBikeCad ?? null, unit: 'rpm' }
  return null
}

/** What the tiles are worked out from: the row's own numbers and, once read, its FIT session. */
export interface TileInput {
  group: SportGroup
  movingS: number
  elapsedS: number | null
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  avgW: number | null
  npW: number | null
  climbM: number | null
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  garminLoad: number | null
  extras: GarminExtras
  session?: FitSession | null
}

/** A tile: its label, its value, and a small line under it. */
export type Tile = [label: string, value: string, sub?: string]

const round = (v: number) => Math.round(v).toLocaleString('en-US')

/** The activity's numbers as tiles, only the ones it has, in the order a rider reads them. */
export function garminTiles(i: TileInput, units: UnitSystem, speed: SpeedSystem): Tile[] {
  const x = { ...i.extras, ...fromSession(i.session) }
  const out: Tile[] = []
  const add = (label: string, value: string | null | undefined, sub?: string | null) => {
    if (value) out.push(sub ? [label, value, sub] : [label, value])
  }
  add('Moving time', clock(i.movingS), i.elapsedS && i.elapsedS - i.movingS >= 60 ? `${clock(i.elapsedS)} in all` : null)
  add('Distance', i.distanceM && i.distanceM > 0 ? formatSportDistance(i.distanceM, i.group, units) : null)
  const avg = x.avgSpeed ?? (i.distanceM && i.movingS > 0 ? i.distanceM / i.movingS : null)
  const pace = paceText(avg, i.group, units, speed)
  const best = paceText(x.maxSpeed, i.group, units, speed)
  add(i.group === 'ride' || i.group === 'other' ? 'Speed' : 'Pace', pace, best ? `${best} best` : null)
  add('Heart rate', i.avgHr ? `${i.avgHr} bpm` : null, i.maxHr ? `${i.maxHr} max` : null)
  add('Power', i.avgW ? `${i.avgW} W` : null, i.npW ? `${i.npW} W normalized` : null)
  const cad = cadenceOf(x, i.movingS, i.group)
  add('Cadence', cad ? `${Math.round(cad.avg)} ${cad.unit}` : null, cad?.max ? `${Math.round(cad.max)} max` : null)
  add('Calories', x.kcal ? `${round(x.kcal)} kcal` : null)
  add('Climbing', i.climbM !== null && i.climbM > 0 ? formatElevation(i.climbM, units) : null, x.lossM ? `${formatElevation(x.lossM, units)} down` : null)
  add('Steps', x.steps ? round(x.steps) : null)
  add('Training Effect', i.trainingEffect ? i.trainingEffect.aerobic.toFixed(1) : null, i.trainingEffect ? `aerobic${i.trainingEffect.anaerobic != null ? `, ${i.trainingEffect.anaerobic.toFixed(1)} anaerobic` : ''}` : null)
  add('Garmin load', i.garminLoad !== null && i.garminLoad > 0 ? round(i.garminLoad) : null)
  // running dynamics
  add('Ground contact', x.gct ? `${Math.round(x.gct)} ms` : null, x.gctBal ? `${x.gctBal.toFixed(1)} % left` : null)
  add('Vertical oscillation', x.vo ? `${(x.vo / 10).toFixed(1)} cm` : null, x.vr ? `${x.vr.toFixed(1)} % ratio` : null)
  add('Stride', x.stride ? (units === 'imperial' ? `${(x.stride / 0.3048).toFixed(1)} ft` : `${x.stride.toFixed(2)} m`) : null)
  // a swim
  add('Pool', x.poolM ? (units === 'imperial' && Math.abs(x.poolM / M_PER_YD - Math.round(x.poolM / M_PER_YD)) < 0.05 ? `${Math.round(x.poolM / M_PER_YD)} yd` : `${round(x.poolM)} m`) : null, x.lengths ? `${x.lengths} lengths` : null)
  add('Strokes', x.strokes ? round(x.strokes) : null, x.strokeM ? `${x.strokeM.toFixed(2)} m a stroke` : null)
  add('Power balance', x.lrBal ? `${Math.round(x.lrBal)} / ${Math.round(100 - x.lrBal)}` : null, x.lrBal ? 'left / right' : null)
  const deg = tempUnit(units)
  add('Temperature', x.avgTemp !== undefined ? `${formatTempC(x.avgTemp, units)} ${deg}` : null, x.minTemp !== undefined && x.maxTemp !== undefined ? `${formatTempC(x.minTemp, units, 0)} to ${formatTempC(x.maxTemp, units, 0)} ${deg}` : null)
  add('Breathing', x.breaths ? `${Math.round(x.breaths)} a minute` : null)
  add('Sweat', x.sweatMl ? `${round(x.sweatMl)} ml` : null)
  add('How it felt', x.rpe ? `${Math.round(x.rpe)} of 10` : null, x.feel !== undefined ? feelWords(x.feel) : null)
  return out
}

/** The FIT session's numbers in GarminExtras' names, for a leg whose row was made before its parent's file came. */
function fromSession(s: FitSession | null | undefined): Partial<GarminExtras> {
  if (!s) return {}
  const out: Partial<GarminExtras> = {}
  for (const k of ['vo', 'gct', 'gctBal', 'vr', 'stride', 'poolM', 'strokes', 'strokeM', 'lrBal', 'avgTemp', 'maxTemp', 'minTemp', 'breaths', 'sweatMl', 'rpe', 'feel'] as const) {
    const v = s[k]
    if (v !== null) out[k] = v
  }
  if (s.stroke) out.stroke = s.stroke
  return out
}

/** Garmin's 0–100 "how did you feel" in its own five words. */
export function feelWords(feel: number): string {
  if (feel >= 88) return 'Very strong'
  if (feel >= 63) return 'Strong'
  if (feel >= 38) return 'Normal'
  if (feel >= 13) return 'Weak'
  return 'Very weak'
}

/** A swim stroke's name as FIT gives it ("individual_medley") in words ("Individual medley"). */
export function strokeWords(stroke: string | null | undefined): string {
  if (!stroke) return ''
  const s = stroke.replace(/_/g, ' ').toLowerCase()
  return s === 'im' ? 'Individual medley' : s.charAt(0).toUpperCase() + s.slice(1)
}

/** A lap's distance as the sport talks about it (a swim's in metres or yards). */
export const lapDistance = (m: number | null, group: SportGroup, units: UnitSystem): string => (m && m > 0 ? formatSportDistance(m, group, units) : '—')
