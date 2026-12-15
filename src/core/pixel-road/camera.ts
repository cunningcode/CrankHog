// The Pixel Road's camera follows the ride's real distance, so the distance
// boards are true. That distance arrives about once a second, rounded to the
// metre, and not when it was measured: the ride counts it at the end of each
// second of moving time, and the screen is told at its own once-a-second beat,
// anywhere up to a second and a quarter later, a phase that drifts by a quarter
// second at a time. So a reading says where the rider was up to a second ago,
// with a lag that jumps about. Aiming at it tightly made the road surge and
// stall: half the rider's speed one moment, twice it the next.
//
// Instead the camera rolls at the rider's own speed, eased so the road never
// changes pace in a jolt, and only leans back toward the readings when it has
// drifted further from them than that lag can explain. It never runs backwards.

/**
 * A gap larger than this is a new ride or a reset (behind), or a scene that was held still or out of sight (ahead):
 * the camera goes straight there rather than racing the whole way.
 */
const RESET_M = 50
/** The longest a reading is carried forward, s: a ride whose distance stops coming shouldn't run away. */
const MAX_CARRY_S = 2
/** How long the camera's pace takes to follow the rider's speed, s: a change of speed eases in, never lurches. */
export const CAMERA_EASE_S = 0.5
/**
 * How far a reading's lag can put it behind the rider, in seconds of their speed, and metres on top for rounding:
 * inside that, the camera trusts the speed alone.
 */
const LAG_S = 0.8
const LAG_M = 1.5
/**
 * Past that, how hard the camera leans back toward the readings: this much speed per metre outside, eased in. A few
 * metres out is a quarter of a rider's 8 m/s; with no speed to go by at all it still closes up, a third of the way in
 * the first second.
 */
const LEAN = 0.5

export interface CameraState {
  /** Where the camera is, m along the road. */
  m: number
  /** How fast it is rolling, m/s. */
  v: number
}

/**
 * The camera a frame `dtS` on. `targetM` is the ride's distance as last read (null for none), `targetAgeS` how long
 * ago it was read, and `speedMps` the rider's speed now.
 */
export function stepCamera(cam: CameraState, targetM: number | null, speedMps: number, dtS: number, targetAgeS = 0): CameraState {
  const dt = Math.min(Math.max(dtS, 0), 0.5)
  const speed = Math.max(0, speedMps)
  const aim = targetM === null ? null : targetM + speed * Math.min(Math.max(targetAgeS, 0), MAX_CARRY_S)
  if (aim !== null && Math.abs(aim - cam.m) > RESET_M) return { m: aim, v: speed }
  let want = speed
  if (aim !== null) {
    const off = aim - cam.m
    const band = speed * LAG_S + LAG_M
    const outside = Math.sign(off) * Math.max(0, Math.abs(off) - band)
    want += outside * LEAN
  }
  // the pace eases toward what's wanted, the same however often frames come
  const v = Math.max(0, cam.v + (Math.max(0, want) - cam.v) * (1 - Math.exp(-dt / CAMERA_EASE_S)))
  return { m: cam.m + v * dt, v }
}
