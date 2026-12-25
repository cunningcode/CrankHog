// Made-up riders for the Community screenshots: a year of indoor rides each,
// every one built second by second and summed up by the app's own maths
// (core/metrics), so the trophy cases, power curves, totals and Wrapped the
// app works out from them add up. No real ride or real rider is anywhere in
// here; the names are invented and the seeds are fixed, so a re-run draws the
// same pictures.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { powerTrace } from '../../src/core/community/activity'
import type { RideExtras } from '../../src/core/community/extras'
import { climbsOf } from '../../src/core/journeys/climbs'
import { courseFromData, type JourneyData } from '../../src/core/journeys/course'
import { zoneBottoms } from '../../src/core/metrics/hr-zones5'
import { summarizeRide } from '../../src/core/metrics/summary'
import { biomeAt, createWorld, type BiomeId } from '../../src/core/pixel-road/biomes'
import { seedFromId } from '../../src/core/pixel-road/noise'
import type { RideKind, RideSummary } from '../../src/core/ride/types'

const DAY = 86_400_000
const MIN = 60

/** A small seeded generator (mulberry32): the same rider every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- Journeys -------------------------------------------------------------------

const JOURNEYS = join(__dirname, '../../src/renderer/src/journeys/data')
const INDEX = JSON.parse(readFileSync(join(JOURNEYS, 'index.json'), 'utf8')) as { id: string; name: string; kind: 'drop' | 'grand'; lengthM: number }[]
const meta = (id: string) => INDEX.find((c) => c.id === id)!

/** A drop's climbs as the app finds them in its road, with the gain of each. */
function climbs(courseId: string): { id: string; gainM: number }[] {
  const course = courseFromData(JSON.parse(readFileSync(join(JOURNEYS, `${courseId}.json`), 'utf8')) as JourneyData)
  return climbsOf(course).map((c) => ({ id: c.id, gainM: c.gainM }))
}

export interface JourneyRow {
  id: string
  courseId: string
  name: string
  kind: 'drop' | 'grand'
  lengthM: number
  progressM: number
  createdAt: number
  updatedAt: number
  finishedAt: number | null
  rides: { rideId: string; at: number; fromM: number; toM: number }[]
}

// --- Rides ----------------------------------------------------------------------

type Session = 'sweetspot' | 'threshold' | 'vo2' | 'anaerobic' | 'tempo' | 'endurance' | 'recovery' | 'long' | 'drop'

/** A piece of a session: seconds at a share of FTP, ramping when `to` is given. */
interface Block {
  s: number
  f: number
  to?: number
}

const warm: Block = { s: 12 * MIN, f: 0.5, to: 0.78 }
const cool: Block = { s: 8 * MIN, f: 0.5 }
const reps = (n: number, ...b: Block[]): Block[] => Array.from({ length: n }, () => b).flat()
const sprint = (f: number): Block[] => [{ s: 10, f }, { s: 3 * MIN, f: 0.55 }]

const WORKOUTS: Partial<Record<Session, { name: string; blocks: Block[] }>> = {
  sweetspot: { name: 'Sweet Spot 2×20', blocks: [warm, ...reps(2, { s: 20 * MIN, f: 0.9 }, { s: 5 * MIN, f: 0.55 }), cool] },
  threshold: { name: 'Threshold 2×15', blocks: [warm, ...reps(2, { s: 15 * MIN, f: 1.0 }, { s: 5 * MIN, f: 0.55 }), cool] },
  vo2: { name: 'VO2 Max 5×4', blocks: [warm, ...reps(5, { s: 4 * MIN, f: 1.18 }, { s: 4 * MIN, f: 0.5 }), cool] },
  anaerobic: { name: 'Anaerobic 8×1', blocks: [warm, ...reps(8, { s: 60, f: 1.5 }, { s: 3 * MIN, f: 0.5 }), cool] },
  tempo: { name: 'Tempo 3×12', blocks: [warm, ...reps(3, { s: 12 * MIN, f: 0.83 }, { s: 4 * MIN, f: 0.55 }), cool] },
}

export interface Rider {
  key: string
  seed: number
  /** FTP at the start of the year and now: tests along the way raise it in steps. */
  ftp: [number, number]
  weightKg: number
  lthr: number
  /** What a week looks like: weekday (0 = Monday) → session (a list takes turns, week by week), hour of day. */
  week: Partial<Record<number, { session: Session | Session[]; hour: number }>>
  /** The share of planned rides missed. */
  skip: number
  /** No days missed in the last this many (a streak). */
  steadyDays?: number
  /** Long rides go along this grand journey, from this date (YYYY-MM-DD), and on to the next when it's done. */
  grand?: { from: string; courses: string[] }
  /** Drops ridden now and then on a 'drop' day, in order, each the whole way. */
  drops?: string[]
  /** The drop today's ride is on, if there's a ride today. */
  todayDrop?: string
  /** The Pixel Road scenery today's ride should end in, in the feed's still (drawn from the ride's id). */
  todayScene?: BiomeId
}

export interface Seeded {
  rides: RideSummary[]
  /** Streams for the rides of the last nine weeks (what the feed's power traces and the training levels read). */
  streams: Map<string, { power: number[]; cadence: number[]; hr: number[]; speed: number[]; distance: number[]; targetW: number[] }>
  ftp: { date: number; ftpW: number; source: 'test-20min' }[]
  journeys: JourneyRow[]
}

/** The start of the day (local), d days from today. */
const dayStart = (d: number) => {
  const t = new Date()
  t.setHours(0, 0, 0, 0)
  t.setDate(t.getDate() + d)
  return t
}
const parse = (key: string) => new Date(`${key}T00:00:00`).getTime()

function ftpOn(r: Rider, at: number, from: number, now: number): number {
  // a test every six weeks, each a step towards today's FTP
  const steps = 8
  const k = Math.min(steps, Math.floor(((at - from) / (now - from)) * (steps + 1)))
  return Math.round(r.ftp[0] + ((r.ftp[1] - r.ftp[0]) * k) / steps)
}

/** One second after another, with the wobble a real rider has. */
function ride(blocks: Block[], ftp: number, weightKg: number, lthr: number, next: () => number) {
  const power: number[] = []
  const targetW: number[] = []
  for (const b of blocks) {
    for (let i = 0; i < b.s; i++) {
      const f = b.to === undefined ? b.f : b.f + ((b.to - b.f) * i) / b.s
      targetW.push(Math.round(f * ftp))
      power.push(f * ftp)
    }
  }
  let drift = 0
  const out = power.map((w) => {
    drift = drift * 0.98 + (next() - 0.5) * 0.02
    return Math.max(0, Math.round(w * (1 + drift + (next() - 0.5) * 0.07)))
  })
  // heart rate follows the effort, thirty seconds behind
  const hr: number[] = []
  let h = 95
  for (const w of out) {
    const steady = 92 + (lthr - 92) * Math.min(1.12, w / ftp) ** 0.85
    h += (steady - h) / 30
    hr.push(Math.round(h))
  }
  const cadence = out.map((w) => (w > ftp * 1.3 ? 104 : 88) + Math.round((next() - 0.5) * 6))
  // flat-road speed from power (m/s), a lighter rider a touch quicker
  const k = 0.27 * (weightKg / 70) ** 0.33
  const speed = out.map((w) => Math.round(Math.cbrt(Math.max(w, 20) / k) * 100) / 100)
  const distance: number[] = []
  let d = 0
  for (const v of speed) distance.push(Math.round((d += v) * 10) / 10)
  return { power: out, targetW, hr, cadence, speed, distance }
}

/** Blocks for a free ride: steady endurance with a few surges, climbs where a road has them, and sprints. */
function freeBlocks(minutes: number, f: number, climbs: number, sprints: number, next: () => number): Block[] {
  const out: Block[] = [{ s: 10 * MIN, f: 0.5, to: f }]
  const pieces = Math.max(1, climbs + sprints)
  const between = Math.max(5 * MIN, Math.round(((minutes - 15) * MIN) / (pieces + 1)))
  for (let i = 0; i < pieces; i++) {
    out.push({ s: between, f: f + (next() - 0.5) * 0.06 })
    if (i < climbs) out.push({ s: Math.round((14 + next() * 12) * MIN), f: 0.95 + next() * 0.06 })
    else out.push(...sprint(1.9 + next() * 0.4))
  }
  out.push({ s: between, f }, { s: 5 * MIN, f: 0.5 })
  return out
}

export function seedRider(r: Rider, now = Date.now()): Seeded {
  const next = rng(r.seed)
  const first = dayStart(-371).getTime()
  const rides: RideSummary[] = []
  const streams: Seeded['streams'] = new Map()
  const journeys = new Map<string, JourneyRow>()
  const grand = r.grand ? { from: parse(r.grand.from), courses: [...r.grand.courses] } : null
  const drops = [...(r.drops ?? [])]
  let n = 0
  for (let d = -371; d <= 0; d++) {
    const day = dayStart(d)
    const weekday = (day.getDay() + 6) % 7
    const plan = r.week[weekday]
    if (!plan) continue
    const startedAt = day.getTime() + plan.hour * 3_600_000 + Math.round(next() * 20) * 60_000
    if (startedAt > now - 30 * 60_000) continue
    // today's ride always happens; otherwise riders miss a few
    if (d < 0 && -d > (r.steadyDays ?? 0) && next() < r.skip) continue
    const recoveryWeek = Math.floor((d + 371) / 7) % 4 === 3 && d < -1
    const ftp = ftpOn(r, startedAt, first, now)
    const week = Math.floor((d + 371) / 7)
    let session = Array.isArray(plan.session) ? plan.session[week % plan.session.length]! : plan.session
    const dropToday = d === 0 && r.todayDrop ? r.todayDrop : null
    if (dropToday) session = 'drop'
    if (recoveryWeek && ['vo2', 'anaerobic', 'threshold'].includes(session)) session = 'endurance'

    let name: string
    let kind: RideKind = 'free'
    let blocks: Block[]
    const extras: RideExtras = {}
    let journey: { courseId: string; fromM: number; lengthM: number } | null = null

    if (session === 'drop' && (dropToday || (drops.length > 0 && d > -330 && next() < 0.18))) {
      const id = dropToday ?? drops.shift()!
      const c = meta(id)
      journey = { courseId: id, fromM: 0, lengthM: c.lengthM }
      name = `Free ride · ${c.name}`
      const cl = climbs(id)
      blocks = freeBlocks(Math.round(c.lengthM / 1000 / 0.52), 0.7, Math.min(3, cl.length), 1, next)
      if (cl.length > 0) extras.climbs = cl.slice(0, 3).map((x) => ({ courseId: id, climbId: x.id, seconds: Math.round((x.gainM / 1050) * 3600 * (1 + next() * 0.08)) }))
    } else if (session === 'long') {
      const minutes = Math.round((recoveryWeek ? 95 : 125) + next() * 45)
      blocks = freeBlocks(minutes, 0.68, 2, 2, next)
      name = 'Long ride'
      if (grand && startedAt >= grand.from && grand.courses.length > 0) {
        const id = grand.courses[0]!
        const c = meta(id)
        const j = journeys.get(id)
        journey = { courseId: id, fromM: j?.progressM ?? 0, lengthM: c.lengthM }
        name = `Free ride · ${c.name}, day ${(j?.rides.length ?? 0) + 1}`
      }
    } else if (session === 'endurance' || session === 'recovery' || session === 'drop') {
      if (session === 'drop') session = 'recovery'
      blocks = session === 'endurance' ? freeBlocks(Math.round(70 + next() * 30), 0.65, 0, 2, next) : [{ s: Math.round((35 + next() * 10) * MIN), f: 0.5 }]
      name = session === 'endurance' ? 'Endurance ride' : 'Recovery spin'
    } else {
      const w = WORKOUTS[session]!
      blocks = w.blocks
      name = w.name
      kind = 'workout'
    }

    const s = ride(blocks, ftp, r.weightKg, r.lthr, next)
    // Garmin's five heart-rate zones, from a max about the threshold's
    const sum = summarizeRide({ power: s.power, hr: s.hr, cadence: s.cadence, ftp, hrBottoms: zoneBottoms(Math.round(r.lthr / 0.9)), weightKg: r.weightKg })
    const movingS = s.power.length
    let distanceM = s.distance.at(-1)!
    // a drop is ridden end to end
    if (journey && meta(journey.courseId).kind === 'drop') distanceM = journey.lengthM
    const plain = `${r.key}-${String(++n).padStart(3, '0')}`
    const id = d === 0 && r.todayScene ? idForScene(plain, distanceM, r.todayScene) : plain
    if (journey) {
      const j = journeys.get(journey.courseId) ?? { id: `journey-${r.key}-${journey.courseId}`, courseId: journey.courseId, name: meta(journey.courseId).name, kind: meta(journey.courseId).kind, lengthM: journey.lengthM, progressM: 0, createdAt: startedAt, updatedAt: startedAt, finishedAt: null, rides: [] }
      // a grand journey moves on by the ride's distance
      const toM = meta(journey.courseId).kind === 'drop' ? journey.lengthM : Math.min(journey.lengthM, j.progressM + distanceM)
      const at = startedAt + movingS * 1000
      j.rides.push({ rideId: id, at, fromM: Math.round(journey.fromM), toM: Math.round(toM) })
      j.progressM = Math.round(toM)
      j.updatedAt = at
      if (toM >= journey.lengthM - 1) {
        j.finishedAt = at
        if (grand && grand.courses[0] === journey.courseId) grand.courses.shift()
      }
      journeys.set(journey.courseId, j)
      extras.journey = { courseId: journey.courseId, fromM: Math.round(journey.fromM), toM: Math.round(toM) }
    }
    // Sir Loin races the free rides now and then
    if (kind === 'free' && next() < 0.35) {
      const gap = Math.round((next() - 0.62) * 600)
      extras.hog = { gapM: Math.max(-450, Math.min(450, gap)), lead: gap > 5 ? 'hog' : gap < -5 ? 'you' : 'level', waited: gap > 400, seconds: movingS }
    }
    const climbM = journey || session === 'long' ? Math.round((distanceM / 1000) * (journey && meta(journey.courseId).kind === 'drop' ? 22 : 7)) : null
    rides.push({
      id,
      name,
      kind,
      simulated: false,
      startedAt,
      endedAt: startedAt + movingS * 1000,
      elapsedS: movingS,
      movingS,
      distanceM: Math.round(distanceM),
      elevationGainM: climbM,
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
      avgSpeed: Math.round((distanceM / movingS) * 1000) / 1000,
      maxSpeed: Math.max(...s.speed),
      ef: round(sum.ef, 2),
      decouplingPct: round(sum.decouplingPct, 1),
      powerZonesS: sum.powerZonesS,
      hrZonesS: sum.hrZonesS,
      hrZonesFrom: 'set',
      mmp: sum.mmp.map((p) => ({ durationS: p.durationS, watts: Math.round(p.watts) })),
      laps: [],
      athlete: { ftpW: ftp, weightKg: r.weightKg, lthr: r.lthr },
      ...(kind === 'workout' ? { workoutName: name } : {}),
      ...(Object.keys(extras).length > 0 ? { extras } : {}),
      createdAt: startedAt + movingS * 1000,
      updatedAt: startedAt + movingS * 1000,
    })
    if (startedAt >= now - 63 * DAY) streams.set(id, { power: s.power, cadence: s.cadence, hr: s.hr, speed: s.speed, distance: s.distance, targetW: kind === 'workout' ? s.targetW : [] })
  }
  const ftp = Array.from({ length: 9 }, (_, k) => {
    const date = first + ((now - first) * k) / 9 + DAY
    return { date: Math.round(date), ftpW: ftpOn(r, date, first, now), source: 'test-20min' as const }
  })
  return { rides, streams, ftp, journeys: [...journeys.values()] }
}

/**
 * A ride id whose Pixel Road still, where the ride ended, is all in one kind
 * of scenery: the still is drawn from the id's seed and the distance, never
 * from where the ride really went, so a ride over the Stelvio could otherwise
 * end in the desert.
 */
function idForScene(base: string, distanceM: number, want: BiomeId): string {
  for (let k = 0; k < 500; k++) {
    const id = k === 0 ? base : `${base}-${k}`
    const mix = biomeAt(createWorld(seedFromId(id)), distanceM)
    if (mix.a === want && mix.b === want) return id
  }
  return base
}

const round = (v: number | null, places = 0) => (v === null ? null : Math.round(v * 10 ** places) / 10 ** places)

/** A ride as a Community feed row, for the riders who exist only in the database. */
export function activityRow(userId: string, r: RideSummary, power: number[] | undefined) {
  return {
    user_id: userId,
    ride_id: r.id,
    started_at: new Date(r.startedAt).toISOString(),
    name: r.name,
    kind: r.kind,
    moving_s: r.movingS,
    distance_m: r.distanceM,
    climb_m: r.elevationGainM,
    kj: r.kj,
    tss: r.tss,
    avg_power: r.avgPower,
    np: r.np,
    ftp_w: r.athlete.ftpW,
    weight_kg: r.athlete.weightKg,
    avg_hr: r.avgHr,
    power_trace: power ? powerTrace(power) : null,
    extras: r.extras ?? null,
  }
}
