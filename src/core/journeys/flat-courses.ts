// Flat courses in CrankHogLandia: where a ride with no road of its own goes on Strava's map (Ray, December 2026:
// "like a virtual road in CrankHogLandia?"). A Flat ride (a free ride, a workout or an FTP test with no journey or route)
// is ridden on a flat road with no place, so its FIT file had no positions and Strava drew no map. The rider picks a
// flat course under Flat (`journeys.flatCourse`; the Big Fat Hog loop by default, Ray: "make it more detailed and call
// it the big fat hog loop"), and with Map on Strava on its records go round that course's lap, lap after lap, so a ride
// as long as a lap draws the whole picture. CrankHogLandia is open South Pacific, nearly 1,000 km from land, so no
// course crosses anyone's real roads or segments.
//
// Only the positions: the ride stays flat (no altitude or grade is written), its speed and distance stay the flat
// road's, and the trainer never hears of it. A position is a pure function of the course and the distance ridden.
// A course's id, shape, length and place are persisted the moment a ride uploads: never change one once shipped (riders'
// Strava segments on it would break); add a new one instead.

import { THE_DICK } from './flat-course-dick'

/** CrankHogLandia's middle. */
export const HOGLAND_CENTER = { lat: -32.5, lon: -135.0 } as const

/** A drawing's points (x east, y south, any units), round the lap from its start. */
type Drawing = readonly (readonly [number, number])[]

export interface FlatCourse {
  /** Persisted (settings, rides): never renamed. */
  readonly id: string
  readonly name: string
  /** What it draws, for the picker. */
  readonly line: string
  /** One lap, m. */
  readonly lapM: number
  /** Its middle, east and north of CrankHogLandia's, m: courses sit apart so they never share a segment. */
  readonly at: readonly [number, number]
  readonly drawing: Drawing
  /** Curves through its points (else straight lines between them, for sharp corners). */
  readonly smooth: boolean
}

// The big fat hog, snout to the east. The lap starts on its back and goes clockwise on the map: over both ears, round
// the snout and its nostril, down the jowls, the front legs (the near one with a split hoof), under the belly, the back
// legs, round the rump and the curly tail's loop, and back along the back.
const BIG_FAT_HOG: Drawing = [
  [400, 150],
  [500, 135],
  [580, 140],
  [605, 128],
  [622, 95],
  [640, 112],
  [640, 140],
  [652, 130],
  [668, 80],
  [692, 58],
  [716, 72],
  [718, 112],
  [704, 150],
  [735, 170],
  [780, 188],
  [820, 200],
  [858, 212],
  [884, 232],
  [892, 258],
  [884, 276],
  [872, 282],
  [884, 292],
  [890, 316],
  [876, 338],
  [850, 346],
  [820, 342],
  [800, 352],
  [790, 372],
  [770, 388],
  [745, 395],
  [725, 415],
  [712, 440],
  [712, 470],
  [714, 500],
  [722, 516],
  [712, 524],
  [702, 516],
  [692, 524],
  [682, 516],
  [684, 490],
  [680, 468],
  [668, 474],
  [664, 500],
  [652, 510],
  [640, 500],
  [640, 480],
  [600, 500],
  [540, 512],
  [470, 514],
  [405, 506],
  [380, 496],
  [378, 516],
  [366, 526],
  [354, 516],
  [356, 492],
  [340, 488],
  [338, 510],
  [346, 522],
  [336, 530],
  [326, 522],
  [316, 530],
  [306, 522],
  [310, 500],
  [304, 470],
  [262, 445],
  [225, 405],
  [205, 360],
  [188, 345],
  [162, 340],
  [142, 322],
  [136, 296],
  [150, 276],
  [176, 274],
  [190, 294],
  [182, 318],
  [160, 322],
  [150, 312],
  [166, 294],
  [196, 294],
  [208, 300],
  [212, 262],
  [240, 212],
  [290, 176],
  [340, 158],
]

/** Points round an ellipse, from angle a0 to a1 (degrees, clockwise on the map as y runs south), n steps. */
const ring = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  })

/** Straight lines between corners, n points a side, closed. */
const corners = (pts: Drawing, n: number): [number, number][] =>
  pts.flatMap((p, i) => {
    const q = pts[(i + 1) % pts.length]!
    return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n] as [number, number])
  })

const OVAL: Drawing = ring(500, 330, 330, 190, 90, 450, 240).slice(0, -1)

// an island with two bays, its corners for the curve
const COAST: Drawing = [
  [170, 330],
  [240, 180],
  [400, 150],
  [490, 230],
  [620, 140],
  [790, 200],
  [830, 350],
  [730, 480],
  [580, 450],
  [490, 560],
  [320, 540],
  [210, 460],
]

// 34 teeth, a lap one turn of the cranks
const CHAINRING: Drawing = Array.from({ length: 34 * 8 }, (_, i) => {
  const a = (i / (34 * 8)) * 2 * Math.PI
  const r = (i % 8) / 8 < 0.45 ? 250 : 228
  return [500 + r * Math.cos(a), 330 + r * Math.sin(a)] as const
})

// the snout's disc from the bottom, then up into each nostril and back down
const SNOUT: Drawing = [
  ...ring(500, 330, 260, 260, 90, 450, 240),
  [500, 560],
  [500, 470],
  [440, 430],
  ...ring(420, 330, 55, 95, 60, 420, 90),
  [440, 430],
  [500, 470],
  [560, 430],
  ...ring(580, 330, 55, 95, 120, -240, 90),
  [560, 430],
  [500, 470],
  [500, 560],
]

const BOLT: Drawing = corners(
  [
    [560, 40],
    [330, 360],
    [480, 360],
    [400, 620],
    [700, 250],
    [540, 250],
    [640, 40],
  ],
  30,
)

// two wheels and a frame, ridden as one line: the back wheel, up the seat stay, along the top tube, the front wheel, the
// bars, down the down tube and back along the chain stay, round the saddle
const BIKE: Drawing = [
  ...ring(300, 400, 140, 140, 0, 360, 120),
  [440, 400],
  [300, 400],
  [420, 250],
  [640, 250],
  [700, 400],
  ...ring(700, 400, 140, 140, 180, 540, 120),
  [700, 400],
  [640, 250],
  [660, 200],
  [720, 195],
  [660, 200],
  [640, 250],
  [530, 400],
  [300, 400],
  [420, 250],
  [400, 210],
  [460, 210],
  [420, 250],
  [300, 400],
]

// Ray approved the first seven (December 2026), then The Dick. Each sits apart from the others, so no two share a road.
export const FLAT_COURSES: readonly FlatCourse[] = [
  { id: 'big-fat-hog', name: 'Big Fat Hog loop', line: 'Two ears, a snout, a curly tail and four legs', lapM: 10_000, at: [0, 0], drawing: BIG_FAT_HOG, smooth: true },
  { id: 'oval', name: 'The Oval', line: 'A plain ring road, no surprises', lapM: 5_000, at: [15_000, 0], drawing: OVAL, smooth: false },
  { id: 'coast-road', name: 'Coast road', line: 'Round an island and its two bays', lapM: 10_000, at: [-15_000, 0], drawing: COAST, smooth: true },
  { id: 'chainring', name: 'Chainring', line: 'A 34-tooth ring; every lap is one turn of the cranks', lapM: 12_000, at: [0, 15_000], drawing: CHAINRING, smooth: false },
  { id: 'snout', name: 'The Snout', line: 'Sir Loin’s nose, nostrils and all', lapM: 8_000, at: [0, -15_000], drawing: SNOUT, smooth: false },
  { id: 'bolt', name: 'The Bolt', line: 'For riders who survived a bolt dare', lapM: 6_000, at: [15_000, 15_000], drawing: BOLT, smooth: false },
  { id: 'bike', name: 'The Bike', line: 'Two wheels and a frame, as Strava artists draw it', lapM: 12_000, at: [-15_000, -15_000], drawing: BIKE, smooth: false },
  { id: 'the-dick', name: 'The Dick', line: 'GPS art of a dick, as Strava artists draw it', lapM: 8_162, at: [-15_000, 15_000], drawing: THE_DICK, smooth: false },
]

/** Flat rides go round this one unless the rider picks another (or none). */
export const DEFAULT_FLAT_COURSE = 'big-fat-hog'
/** `journeys.flatCourse` for a Flat ride with no map. */
export const NO_FLAT_COURSE = 'none'
/** Left out of the iPhone build. The setting still syncs; the phone rides the default instead. */
export const FLAT_COURSES_HIDDEN_ON_PHONE: ReadonlySet<string> = new Set(['the-dick'])

/** The course a setting names: none for 'none', the default for an id this build doesn't know (a newer build's). */
export function flatCourse(id: string): FlatCourse | null {
  if (id === NO_FLAT_COURSE) return null
  return FLAT_COURSES.find((c) => c.id === id) ?? FLAT_COURSES.find((c) => c.id === DEFAULT_FLAT_COURSE)!
}

/** Courses this build offers in the chooser. The iPhone build leaves the hidden ones out. */
export function flatCoursesOffered(phone: boolean): readonly FlatCourse[] {
  return phone ? FLAT_COURSES.filter((c) => !FLAT_COURSES_HIDDEN_ON_PHONE.has(c.id)) : FLAT_COURSES
}

/**
 * The course a setting names on this build. On the iPhone a hidden id rides the default, and the
 * synced setting is left as it is so the Mac still has the rider's choice.
 */
export function flatCourseForBuild(id: string, phone: boolean): FlatCourse | null {
  if (phone && FLAT_COURSES_HIDDEN_ON_PHONE.has(id)) return flatCourse(DEFAULT_FLAT_COURSE)
  return flatCourse(id)
}

const STEPS = 8

/** Catmull-Rom through a drawing's points, closed. */
function smoothed(d: Drawing): [number, number][] {
  const out: [number, number][] = []
  const n = d.length
  for (let i = 0; i < n; i++) {
    const p0 = d[(i - 1 + n) % n]!
    const p1 = d[i]!
    const p2 = d[(i + 1) % n]!
    const p3 = d[(i + 2) % n]!
    for (let k = 0; k < STEPS; k++) {
      const t = k / STEPS
      const t2 = t * t
      const t3 = t2 * t
      const at = (j: 0 | 1) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)
      out.push([at(0), at(1)])
    }
  }
  return out
}

interface Lap {
  /** East and north of CrankHogLandia's middle, m, closed (the first point again at the end). */
  readonly pts: readonly (readonly [number, number])[]
  /** Distance along the lap at each point, m; the last is the lap's length. */
  readonly along: readonly number[]
}

function build(c: FlatCourse): Lap {
  const raw = c.smooth ? smoothed(c.drawing) : c.drawing.map(([x, y]) => [x, y] as [number, number])
  raw.push(raw[0]!)
  let len = 0
  for (let i = 1; i < raw.length; i++) len += Math.hypot(raw[i]![0] - raw[i - 1]![0], raw[i]![1] - raw[i - 1]![1])
  const scale = c.lapM / len
  const xs = raw.map((p) => p[0])
  const ys = raw.map((p) => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const pts = raw.map(([x, y]) => [c.at[0] + (x - cx) * scale, c.at[1] - (y - cy) * scale] as const)
  const along = [0]
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]))
  along[along.length - 1] = c.lapM
  return { pts, along }
}

const laps = new Map<string, Lap>()
const M_PER_DEG_LAT = 111_320

/** Where `distM` into a ride is on a course, laps and all. */
export function flatCourseAt(c: FlatCourse, distM: number): { lat: number; lon: number } {
  let lap = laps.get(c.id)
  if (!lap) laps.set(c.id, (lap = build(c)))
  const d = Number.isFinite(distM) && distM > 0 ? distM % c.lapM : 0
  const { pts, along } = lap
  let lo = 0
  let hi = along.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (along[mid]! <= d) lo = mid
    else hi = mid
  }
  const span = along[hi]! - along[lo]!
  const f = span > 0 ? (d - along[lo]!) / span : 0
  const east = pts[lo]![0] + (pts[hi]![0] - pts[lo]![0]) * f
  const north = pts[lo]![1] + (pts[hi]![1] - pts[lo]![1]) * f
  return {
    lat: HOGLAND_CENTER.lat + north / M_PER_DEG_LAT,
    lon: HOGLAND_CENTER.lon + east / (M_PER_DEG_LAT * Math.cos((HOGLAND_CENTER.lat * Math.PI) / 180)),
  }
}
