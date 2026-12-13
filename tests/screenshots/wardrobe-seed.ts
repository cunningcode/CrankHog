// Made-up rides for the Wardrobe screenshots: an autumn of evening rides on
// hilly roads, a week of riding every day and one long workout. Enough to open
// part of the wardrobe and leave the rest part of the way, so the page shows
// both. The minutes ladder's picture adds a year and a half of base miles.
// Nothing in here is a real ride or a real rider, and the seeds are fixed.
import { zoneBottoms } from '../../src/core/metrics/hr-zones5'
import { summarizeRide } from '../../src/core/metrics/summary'
import type { RideKind, RideSummary } from '../../src/core/ride/types'
import { rng } from './community-seed'

/** Every seeded ride's id starts with this, so the run can take them out again. */
export const WARDROBE_SEED = 'wardrobe-seed-'

const MIN = 60
const FTP = 243
const WEIGHT_KG = 76.2
const LTHR = 165

/** The start of the day (local), d days before today. */
const daysAgo = (d: number) => {
  const t = new Date()
  t.setHours(0, 0, 0, 0)
  t.setDate(t.getDate() - d)
  return t.getTime()
}

interface Plan {
  daysAgo: number
  name: string
  kind: RideKind
  minutes: number
  /** Share of FTP. */
  f: number
  /** Metres of climbing. */
  climbM: number
}

function plans(): Plan[] {
  const out: Plan[] = []
  // a week of riding every day, five to six weeks ago: Knee warmers
  const streak = new Set([45, 44, 43, 42, 41, 40, 39])
  for (const d of streak) out.push({ daysAgo: d, name: 'Recovery spin', kind: 'free', minutes: 40, f: 0.55, climbM: 150 })
  // evening rides every two or three days, on roads with 800 m of climbing: a month over Everest opens the climber's
  // dots, and the total opens the colours, Hoops and the side panel; Sash, Tights and the Aero helmet stay part-way
  for (let d = 120, gap = 2; d >= 22; d -= gap, gap = 5 - gap) {
    if (!streak.has(d)) out.push({ daysAgo: d, name: 'Evening ride', kind: 'free', minutes: 75, f: 0.68, climbM: 800 })
  }
  // and one long workout: the time trial bike
  out.push({ daysAgo: 60, name: 'Tempo 3×20', kind: 'workout', minutes: 125, f: 0.75, climbM: 0 })
  return out.sort((a, b) => b.daysAgo - a.daysAgo)
}

/** Minutes the minutes ladder picture stands at: past the hero cape (15,000), short of the paparazzi drone (16,000). */
export const LADDER_MINUTES = 15_600

/**
 * For the minutes ladder: a year and a half of steady rides before the autumn above, enough to bring the total to
 * LADDER_MINUTES, so the cape, the duck family and the cat are open and the drone is part of the way.
 */
function ladderPlans(): Plan[] {
  const have = plans().reduce((a, p) => a + p.minutes, 0)
  const n = Math.round((LADDER_MINUTES - have) / 80)
  return Array.from({ length: n }, (_, i) => ({ daysAgo: 125 + i * 3, name: 'Base miles', kind: 'free' as const, minutes: 80, f: 0.64, climbM: 350 }))
    .sort((a, b) => b.daysAgo - a.daysAgo)
}

const round = (v: number | null, places = 0) => (v === null ? null : Math.round(v * 10 ** places) / 10 ** places)

/** The rides, oldest first, summed up by the app's own maths. */
export function wardrobeRides(): RideSummary[] {
  return ridesOf(plans(), 1812, WARDROBE_SEED)
}

/** The minutes ladder's extra rides; their ids start with WARDROBE_SEED too, so they go out with the rest. */
export function ladderRides(): RideSummary[] {
  return ridesOf(ladderPlans(), 1912, `${WARDROBE_SEED}ladder-`)
}

function ridesOf(list: Plan[], seed: number, prefix: string): RideSummary[] {
  const next = rng(seed)
  return list.map((p, i) => {
    const movingS = p.minutes * MIN
    const power = Array.from({ length: movingS }, () => Math.round(FTP * p.f * (1 + (next() - 0.5) * 0.12)))
    const hr = power.map((w) => Math.round(92 + (LTHR - 92) * (w / FTP) ** 0.85))
    const cadence = power.map(() => 86 + Math.round((next() - 0.5) * 8))
    // Garmin's five heart-rate zones, from a max about the threshold's
    const sum = summarizeRide({ power, hr, cadence, ftp: FTP, hrBottoms: zoneBottoms(Math.round(LTHR / 0.9)), weightKg: WEIGHT_KG })
    // hilly roads are slower than flat ones
    const speed = p.climbM > 0 ? 7.1 : 8.4
    const distanceM = Math.round(movingS * speed)
    const startedAt = daysAgo(p.daysAgo) + (18 * 60 + 30 + Math.round(next() * 20)) * 60_000
    const endedAt = startedAt + movingS * 1000
    return {
      id: `${prefix}${String(i + 1).padStart(3, '0')}`,
      name: p.name,
      kind: p.kind,
      simulated: false,
      startedAt,
      endedAt,
      elapsedS: movingS,
      movingS,
      distanceM,
      elevationGainM: p.climbM,
      avgPower: round(sum.avgPower),
      maxPower: round(sum.maxPower),
      np: round(sum.np),
      intensityFactor: round(sum.if, 3),
      tss: round(sum.tss, 1),
      kj: Math.round((sum.kj ?? 0) * 10) / 10,
      vi: round(sum.vi, 2),
      wkg: round(sum.wkg, 2),
      avgHr: round(sum.avgHr),
      maxHr: round(sum.maxHr),
      avgCadence: round(sum.avgCadence),
      maxCadence: round(sum.maxCadence),
      avgSpeed: speed,
      maxSpeed: speed * 1.6,
      ef: round(sum.ef, 2),
      decouplingPct: round(sum.decouplingPct, 1),
      powerZonesS: sum.powerZonesS,
      hrZonesS: sum.hrZonesS,
      hrZonesFrom: 'set',
      mmp: sum.mmp.map((m) => ({ durationS: m.durationS, watts: Math.round(m.watts) })),
      laps: [],
      athlete: { ftpW: FTP, weightKg: WEIGHT_KG, lthr: LTHR },
      ...(p.kind === 'workout' ? { workoutName: p.name } : {}),
      createdAt: endedAt,
      updatedAt: endedAt,
    }
  })
}
