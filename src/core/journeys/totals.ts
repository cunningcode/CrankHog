// A journey's totals from the rides that moved it (Ray, December 2026: "see total output time and all the other stats
// from an entire journey"). Each journey keeps its rides' ids; the numbers are read from those rides as History has
// them, so nothing new is recorded. A ride since deleted counts for its distance on the road and nothing else.
import { calendarDays, type Journey } from './progress'

export interface JourneyRideNumbers {
  id: string
  movingS: number
  elevationGainM: number | null
  kj: number
  tss: number | null
  avgPower: number | null
  avgHr: number | null
}

export interface JourneyStats {
  /** Rides that moved the journey, and how many of them History still has. */
  rides: number
  ridesFound: number
  /** Along the journey's road, from the journey itself. */
  distanceM: number
  /** The road covered by the rides History still has: over `movingS`, the average speed. */
  foundDistanceM: number
  movingS: number
  /** Summed from the rides that know it; null when none do. */
  climbM: number | null
  kj: number
  tss: number | null
  /** How many rides the TSS adds up: per ride, divide by this. */
  tssRides: number
  /** Time-weighted over the rides that have it. */
  avgPower: number | null
  avgHr: number | null
  /** Calendar days from the first ride to the last. */
  days: number
  firstAt: number | null
  lastAt: number | null
}

export function journeyStats(j: Pick<Journey, 'rides'>, rides: readonly JourneyRideNumbers[] | ReadonlyMap<string, JourneyRideNumbers>, dayOf?: (t: number) => number): JourneyStats {
  // a map built once for many journeys (History → Journeys), or this journey's rides
  const byId = rides instanceof Map ? rides : new Map((rides as readonly JourneyRideNumbers[]).map((r) => [r.id, r]))
  const found = [...new Set(j.rides.map((r) => r.rideId))].map((id) => byId.get(id)).filter((r): r is JourneyRideNumbers => r !== undefined)
  const sum = (f: (r: JourneyRideNumbers) => number) => found.reduce((a, r) => a + f(r), 0)
  const weighted = (f: (r: JourneyRideNumbers) => number | null) => {
    const has = found.filter((r) => f(r) !== null && r.movingS > 0)
    const s = has.reduce((a, r) => a + r.movingS, 0)
    return s > 0 ? Math.round(has.reduce((a, r) => a + (f(r) as number) * r.movingS, 0) / s) : null
  }
  const climbs = found.filter((r) => r.elevationGainM !== null)
  const loads = found.filter((r) => r.tss !== null)
  const firstAt = j.rides.length ? Math.min(...j.rides.map((r) => r.at)) : null
  const lastAt = j.rides.length ? Math.max(...j.rides.map((r) => r.at)) : null
  return {
    rides: j.rides.length,
    ridesFound: found.length,
    distanceM: j.rides.reduce((a, r) => a + Math.max(0, r.toM - r.fromM), 0),
    foundDistanceM: j.rides.reduce((a, r) => a + (byId.has(r.rideId) ? Math.max(0, r.toM - r.fromM) : 0), 0),
    movingS: sum((r) => r.movingS),
    climbM: climbs.length ? climbs.reduce((a, r) => a + (r.elevationGainM as number), 0) : null,
    kj: Math.round(sum((r) => r.kj)),
    tss: loads.length ? Math.round(loads.reduce((a, r) => a + (r.tss as number), 0)) : null,
    tssRides: loads.length,
    avgPower: weighted((r) => r.avgPower),
    avgHr: weighted((r) => r.avgHr),
    days: calendarDays(j.rides.map((r) => r.at), dayOf),
    firstAt,
    lastAt,
  }
}

/** The place a point on the road is at or last passed: the start, a milestone, or the end at the finish. */
export function stretchName(course: { start: string; end: string; lengthM: number; milestones: readonly { atM: number; name: string; kind: string }[] }, atM: number): string {
  if (atM >= course.lengthM - 1) return course.end
  let name = course.start
  for (const m of course.milestones) {
    if (m.atM > atM) break
    if (m.kind === 'place' || m.kind === 'summit') name = m.name
  }
  return name
}

export interface JourneyHighlights {
  longest: { day: number; m: number } | null
  climbiest: { day: number; m: number } | null
  fastest: { day: number; kmh: number } | null
  /** Milestones reached so far. */
  places: number
  summits: number
  /** Countries crossed into, in order. */
  borders: string[]
}

export function journeyHighlights(
  j: Pick<Journey, 'rides' | 'progressM'>,
  rides: readonly JourneyRideNumbers[],
  milestones: readonly { atM: number; name: string; kind: string }[],
): JourneyHighlights {
  const byId = new Map(rides.map((r) => [r.id, r]))
  let longest: JourneyHighlights['longest'] = null
  let climbiest: JourneyHighlights['climbiest'] = null
  let fastest: JourneyHighlights['fastest'] = null
  j.rides.forEach((r, i) => {
    const day = i + 1
    const m = Math.max(0, r.toM - r.fromM)
    if (!longest || m > longest.m) longest = { day, m }
    const ride = byId.get(r.rideId)
    if (!ride) return
    if (ride.elevationGainM !== null && (!climbiest || ride.elevationGainM > climbiest.m)) climbiest = { day, m: ride.elevationGainM }
    // over the road it moved the journey, so a ride that went past the end isn't faster than it was
    if (ride.movingS >= 600 && m > 0) {
      const kmh = (m / ride.movingS) * 3.6
      if (!fastest || kmh > fastest.kmh) fastest = { day, kmh }
    }
  })
  const reached = milestones.filter((m) => m.atM <= j.progressM)
  return {
    longest,
    climbiest,
    fastest,
    places: reached.filter((m) => m.kind === 'place').length,
    summits: reached.filter((m) => m.kind === 'summit').length,
    borders: reached.filter((m) => m.kind === 'border').map((m) => m.name),
  }
}
