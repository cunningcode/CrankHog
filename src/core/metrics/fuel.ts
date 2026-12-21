// What a rider took in on a long session and how their stomach was: carbs,
// fluid and sodium in all, read as so much an hour, which is how a race is
// fuelled. Typed in after the session, since no device knows it. Missing is
// not zero: a number left empty is unknown, never "none".

export type Gut = 'good' | 'off' | 'bad'

export const GUT_LABEL: Record<Gut, string> = { good: 'Fine', off: 'A bit off', bad: 'Bad' }

export interface FuelLog {
  carbsG?: number
  fluidMl?: number
  sodiumMg?: number
  gut?: Gut
  /** What it was ("2 bottles of mix, 3 gels"). */
  note?: string
}

/** Long enough that what the rider eats matters: the card offers itself from here. */
export const FUEL_FROM_S = 75 * 60
export const ML_PER_FLOZ = 29.5735

/** The most each may be: past it, it's a slip of the keys (a gram typed as a milligram). */
export const FUEL_MAX = { carbsG: 2000, fluidMl: 20_000, sodiumMg: 20_000 } as const
const NOTE_MAX = 300

/** A log as it was kept, anything odd left out; null when nothing's left. */
export function readFuelLog(v: unknown): FuelLog | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const n = (k: keyof typeof FUEL_MAX) => (typeof o[k] === 'number' && Number.isFinite(o[k]) && o[k] >= 0 && o[k] <= FUEL_MAX[k] ? { [k]: Math.round(o[k]) } : {})
  const note = typeof o.note === 'string' ? o.note.trim().slice(0, NOTE_MAX) : ''
  const log: FuelLog = { ...n('carbsG'), ...n('fluidMl'), ...n('sodiumMg'), ...(o.gut === 'good' || o.gut === 'off' || o.gut === 'bad' ? { gut: o.gut } : {}), ...(note ? { note } : {}) }
  return Object.keys(log).length > 0 ? log : null
}

export interface FuelPerHour {
  carbsG: number | null
  fluidMl: number | null
  sodiumMg: number | null
}

export function perHour(log: FuelLog, movingS: number): FuelPerHour {
  const h = movingS / 3600
  const of = (v: number | undefined) => (v === undefined || !(h > 0) ? null : Math.round(v / h))
  return { carbsG: of(log.carbsG), fluidMl: of(log.fluidMl), sodiumMg: of(log.sodiumMg) }
}

export interface FuelledSession {
  id: string
  name: string
  startedAt: number
  movingS: number
  log: FuelLog
}

/** The most carbs an hour the rider has taken on a long session with a stomach that was fine: what a race can lean on. */
export function bestTolerated(sessions: readonly FuelledSession[]): { carbsGPerH: number; session: FuelledSession } | null {
  let best: { carbsGPerH: number; session: FuelledSession } | null = null
  for (const s of sessions) {
    if (s.movingS < FUEL_FROM_S || s.log.gut !== 'good') continue
    const g = perHour(s.log, s.movingS).carbsG
    if (g !== null && g > 0 && (!best || g > best.carbsGPerH)) best = { carbsGPerH: g, session: s }
  }
  return best
}

/** The log as the coach gets it. */
export function fuelFacts(log: FuelLog, movingS: number) {
  const h = perHour(log, movingS)
  return { carbsGPerH: h.carbsG ?? undefined, fluidMlPerH: h.fluidMl ?? undefined, sodiumMgPerH: h.sodiumMg ?? undefined, stomach: log.gut, note: log.note }
}
