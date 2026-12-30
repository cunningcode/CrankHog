import * as THREE from 'three'

// Small sums the Spartan's armour is shaped with.

export interface Place {
  x: number
  y: number
  z: number
}

export const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 at `a`, 1 at `b`, eased at both ends; `a` may be the larger. */
export const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
/** A bump of height 1 at 0, falling away over `w`. */
export const bump = (x: number, w: number) => Math.exp(-(x * x) / (w * w))
/** A rounded box's distance: 1 on its edge, 0 in the middle, `power` being how square it is. */
export const squircle = (x: number, y: number, power: number) => Math.pow(Math.pow(Math.abs(x), power) + Math.pow(Math.abs(y), power), 1 / power)
/** Where `x` is within a repeat, 0 to 1. */
export const within = (x: number) => ((x % 1) + 1) % 1

/** The same run of chance numbers every time for one seed (mulberry32), so every rider's dents are the same. */
export function chance(seed: number): () => number {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
