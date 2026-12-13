// Where the 3D fog and sandstorm packs put their banks of haze (road-packs-3d.ts): soft puffs in a fan ahead of where
// the camera looks, all beyond the rider, so none ever sits between the chase camera and the riders, and few and small
// enough that a full window on a Retina screen isn't drawing the same pixel over and over. Pure, for its test.

export interface P3 {
  x: number
  y: number
  z: number
}

/** How many puffs, and how big, m across. */
export const HAZE_PUFFS = 40
export const HAZE_MIN_M = 8
export const HAZE_MAX_M = 15
/** How far ahead of the rider they start, and how far they reach, m; and how wide the fan is, either side, radians. */
export const HAZE_FROM_M = 24
export const HAZE_REACH_M = 90
export const HAZE_FAN = (70 * Math.PI) / 180
/** The cone from the camera through the riders that no puff may reach into: its half-angle, and a margin round it, m. */
export const RIDER_CONE = (25 * Math.PI) / 180
const MARGIN_M = 1

const hash = (a: number, b: number): number => {
  let h = (a * 374761393 + b * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Whether a puff `size` m across at `p` reaches into the cone from the camera to the rider. */
export function inRiderCone(p: P3, size: number, cam: P3, rider: P3): boolean {
  const ax = rider.x - cam.x
  const ay = rider.y - cam.y
  const az = rider.z - cam.z
  const len = Math.hypot(ax, ay, az)
  if (len < 1e-6) return false
  const vx = p.x - cam.x
  const vy = p.y - cam.y
  const vz = p.z - cam.z
  const along = (vx * ax + vy * ay + vz * az) / len
  const r = size / 2
  // wholly behind the camera, or wholly beyond the rider (who hides it): not in the way
  if (along + r < 0 || along - r > len + MARGIN_M) return false
  const perp = Math.hypot(vx - (along * ax) / len, vy - (along * ay) / len, vz - (along * az) / len)
  return perp - r < Math.max(0, along) * Math.tan(RIDER_CONE) + MARGIN_M
}

/**
 * Puff `i`: in a fan ahead of where the camera looks (from the camera to the rider, flat; `heading` in compass degrees
 * when they're on top of each other), `t` turning a sandstorm's slowly. Writes its centre into `out` and gives its
 * size, m, or 0 when it would reach into the riders' cone (never, as placed; a guard all the same).
 */
export function hazePuff(i: number, cam: P3, rider: P3, heading: number, t: number, out: P3): number {
  let fx = rider.x - cam.x
  let fz = rider.z - cam.z
  const flat = Math.hypot(fx, fz)
  if (flat < 0.5) {
    const h = (heading * Math.PI) / 180
    fx = Math.sin(h)
    fz = -Math.cos(h)
  } else {
    fx /= flat
    fz /= flat
  }
  const a = (hash(i, 31) * 2 - 1) * HAZE_FAN + Math.sin(t * 0.05 + i) * 0.05
  const d = HAZE_FROM_M + hash(i, 32) * HAZE_REACH_M
  const c = Math.cos(a)
  const s = Math.sin(a)
  out.x = rider.x + (fx * c - fz * s) * d
  out.z = rider.z + (fx * s + fz * c) * d
  out.y = rider.y + 1 + hash(i, 33) * 8
  const size = HAZE_MIN_M + hash(i, 34) * (HAZE_MAX_M - HAZE_MIN_M)
  return inRiderCone(out, size, cam, rider) ? 0 : size
}
