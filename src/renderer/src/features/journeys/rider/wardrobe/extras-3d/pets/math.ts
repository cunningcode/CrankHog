// Small sums the pets are modelled with: points, blends, seeded chance and noise.
import * as THREE from 'three'

export type P3 = [number, number, number]
export const v3 = (a: P3) => new THREE.Vector3(...a)
export const TAU = Math.PI * 2
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const ss = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const mix3 = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export function rng(seed: number) {
  let s = seed * 7919 + 13
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}
export const h3 = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}
export function noise(x: number, y: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z)
  let a = x - i,
    b = y - j,
    c = z - k
  a = a * a * (3 - 2 * a)
  b = b * b * (3 - 2 * b)
  c = c * c * (3 - 2 * c)
  const L = (p: number, q: number, t: number) => p + (q - p) * t
  return L(
    L(L(h3(i, j, k), h3(i + 1, j, k), a), L(h3(i, j + 1, k), h3(i + 1, j + 1, k), a), b),
    L(L(h3(i, j, k + 1), h3(i + 1, j, k + 1), a), L(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), a), b),
    c,
  )
}
export const RGB = (c: string): P3 => {
  const q = new THREE.Color(c)
  return [q.r, q.g, q.b]
}
/** The value at u of evenly or unevenly spaced stops [u, value], smoothed. */
export function prof(stops: [number, number][], u: number): number {
  const n = stops.length
  if (u <= stops[0]![0]) return stops[0]![1]
  if (u >= stops[n - 1]![0]) return stops[n - 1]![1]
  let i = 0
  while (u > stops[i + 1]![0]) i++
  const p0 = stops[Math.max(0, i - 1)]!,
    p1 = stops[i]!,
    p2 = stops[i + 1]!,
    p3 = stops[Math.min(n - 1, i + 2)]!
  const h = p2[0] - p1[0],
    t = (u - p1[0]) / h
  const s = (p2[1] - p1[1]) / h
  let m1 = p1 === p0 ? s : (p2[1] - p0[1]) / (p2[0] - p0[0]),
    m2 = p3 === p2 ? s : (p3[1] - p1[1]) / (p3[0] - p1[0])
  if (s === 0) {
    m1 = 0
    m2 = 0
  } else {
    m1 = s * clamp(m1 / s, 0, 3)
    m2 = s * clamp(m2 / s, 0, 3)
  }
  const t2 = t * t,
    t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * h * m2
}
/** `prof` read from a table worked out once: for shapes asked about hundreds of thousands of times. */
export function table(stops: [number, number][], n = 256): (u: number) => number {
  const a = stops[0]![0],
    b = stops[stops.length - 1]![0],
    T = Float64Array.from({ length: n + 1 }, (_, i) => prof(stops, lerp(a, b, i / n)))
  return (u) => {
    const f = clamp((u - a) / (b - a)) * n,
      i = Math.min(n - 1, Math.floor(f))
    return T[i]! + (T[i + 1]! - T[i]!) * (f - i)
  }
}
