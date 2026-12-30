import * as THREE from 'three'
import type { LeanBody } from '../lean'
import { bump, clamp, ease, mix, type Place } from './shape'

// The body under the armour. The lean rider (lean.ts) gives up most of the model's muscle; whoever puts on the
// breastplate gets it back in the arms, and then some, and the greaves bring back the legs'. It's cut finer too,
// so a biceps is round and a breastplate can be sculpted out of the chest it sits on.

/** The middle of the arm as modelled (it stands in a T, along x), m. */
export const ARM = { y: 1.4555, z: -0.065 }

/** Which parts are built up: the arms (under the breastplate), and the legs (over the greaves). */
export interface Build {
  arms: boolean
  legs: boolean
}

/** Where the arm's muscles meet, 0 to 1: between biceps and triceps, under the shoulder's cap, and at the elbow. */
export function furrow(p: Place): number {
  const x = Math.abs(p.x)
  if (x < 0.2 || x > 0.5) return 0
  const [dy, dz] = [p.y - ARM.y, p.z - ARM.z]
  const l = Math.hypot(dy, dz) || 1
  const [front, up] = [dz / l, dy / l]
  const side = bump(front - 0.12, 0.17) * ease(0.25, 0.3, x) * ease(0.45, 0.4, x)
  const cap = 0.9 * bump(x - 0.262 - 0.035 * up, 0.011) * ease(-0.7, 0, up + 0.4 * Math.abs(front))
  const elbow = 0.6 * bump(x - 0.437, 0.012) * ease(0.1, 0.6, front)
  return clamp(Math.max(side, cap, elbow))
}

/** How far out from the arm's middle its muscle stands past the model's own, m. */
function muscle(p: Place): number {
  const x = Math.abs(p.x)
  const [dy, dz] = [p.y - ARM.y, p.z - ARM.z]
  const l = Math.hypot(dy, dz) || 1
  const [front, up] = [dz / l, dy / l]
  const biceps = 0.034 * bump(x - 0.35, 0.062) * ease(-0.15, 0.9, front + 0.25 * up)
  const triceps = 0.026 * bump(x - 0.325, 0.075) * ease(-0.1, 0.9, -front)
  const shoulder = 0.016 * bump(x - 0.215, 0.045) * ease(-0.4, 0.5, up)
  const forearm = 0.012 * bump(x - 0.51, 0.05)
  return biceps + triceps + shoulder + forearm + 0.007 * bump(x - 0.34, 0.09) - 0.011 * furrow(p)
}

export function normalsOf(p: Float32Array, triangles: Uint32Array): Float32Array {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  g.setIndex(new THREE.BufferAttribute(triangles, 1))
  g.computeVertexNormals()
  return g.getAttribute('normal').array as Float32Array
}

/**
 * `body` with every edge between two corners of `where` halved, the triangles beside them split to match so no crack
 * opens, and the new corners eased into the curve.
 */
export function refine(body: LeanBody, where: (corner: number) => boolean): LeanBody {
  const chosen = Uint8Array.from({ length: body.count }, (_, i) => (where(i) ? 1 : 0))
  const pairs: [number, number][] = []
  const made = new Map<number, number>()
  const mid = (i: number, j: number): number => {
    if (!chosen[i] || !chosen[j]) return -1
    const key = Math.min(i, j) * body.count + Math.max(i, j)
    let id = made.get(key)
    if (id === undefined) {
      id = body.count + pairs.length
      pairs.push([i, j])
      made.set(key, id)
    }
    return id
  }
  const tri: number[] = []
  for (let t = 0; t < body.triangles.length; t += 3) {
    const q = [body.triangles[t]!, body.triangles[t + 1]!, body.triangles[t + 2]!] as const
    const m = [mid(q[0], q[1]), mid(q[1], q[2]), mid(q[2], q[0])]
    const n = m.filter((x) => x >= 0).length
    if (n === 3) tri.push(q[0], m[0]!, m[2]!, m[0]!, q[1], m[1]!, m[2]!, m[1]!, q[2], m[0]!, m[1]!, m[2]!)
    else if (n === 0) tri.push(...q)
    else {
      // only one edge can be halved without the third corner being chosen too
      const k = m.findIndex((x) => x >= 0)
      const [a, b, c] = [q[k]!, q[(k + 1) % 3]!, q[(k + 2) % 3]!]
      tri.push(a, m[k]!, c, m[k]!, b, c)
    }
  }
  const count = body.count + pairs.length
  const triangles = Uint32Array.from(tri)
  const grown = (from: Float32Array) => {
    const out = new Float32Array(count * 3)
    out.set(from)
    pairs.forEach(([i, j], k) => {
      for (let a = 0; a < 3; a++) out[(body.count + k) * 3 + a] = (from[i * 3 + a]! + from[j * 3 + a]!) / 2
    })
    return out
  }
  const bones = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  const main = new Uint16Array(count)
  bones.set(body.bones)
  weights.set(body.weights)
  main.set(body.main)
  pairs.forEach((pair, k) => {
    const w = new Map<number, number>()
    for (const i of pair)
      for (let a = 0; a < 4; a++) {
        const x = body.weights[i * 4 + a]!
        const bone = body.bones[i * 4 + a]!
        if (x) w.set(bone, (w.get(bone) ?? 0) + x)
      }
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4)
    const sum = top.reduce((n, [, x]) => n + x, 0) || 1
    top.forEach(([bone, x], a) => {
      bones[(body.count + k) * 4 + a] = bone
      weights[(body.count + k) * 4 + a] = x / sum
    })
    main[body.count + k] = top[0]?.[0] ?? 0
  })

  // the corners round the new ones, for easing them into the curve
  const near: number[][] = Array.from({ length: count }, () => [])
  const soft = new Uint8Array(count)
  for (let i = 0; i < count; i++) soft[i] = i >= body.count || chosen[i] ? 1 : 0
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [triangles[t + k]!, triangles[t + ((k + 1) % 3)]!]
      if (soft[a]) near[a]!.push(b)
    }
  const eased = (from: Float32Array) => {
    let p = from
    for (let pass = 0; pass < 3; pass++) {
      const to = p.slice()
      for (let i = 0; i < count; i++) {
        const n = near[i]!
        if (!soft[i] || n.length < 3) continue
        for (let a = 0; a < 3; a++) {
          let sum = 0
          for (const j of n) sum += p[j * 3 + a]!
          to[i * 3 + a] = mix(p[i * 3 + a]!, sum / n.length, 0.3)
        }
      }
      p = to
    }
    return p
  }
  const [skin, drape] = [eased(grown(body.skin)), eased(grown(body.drape))]
  return { count, rest: grown(body.rest), skin, drape, skinNormal: normalsOf(skin, triangles), drapeNormal: normalsOf(drape, triangles), bones, weights, main, triangles }
}

/** Built up, before it's cut finer. `jack` is how much of the extra arm goes on: all of it on him, less on her. */
export function builtUp(lean: LeanBody, names: readonly string[], build: Build, jack: number): LeanBody {
  const skin = lean.skin.slice()
  for (let i = 0; i < lean.count; i++) {
    const bone = names[lean.main[i]!]!
    const back = /thigh|calf/.test(bone) ? (build.legs ? 0.7 : 0) : !build.arms ? 0 : /lowerarm/.test(bone) ? 0.7 : /upperarm|clavicle/.test(bone) ? 0.62 : /neck|spine_03/.test(bone) ? 0.35 : 0
    for (let a = 0; a < 3; a++) skin[i * 3 + a] = mix(lean.skin[i * 3 + a]!, lean.rest[i * 3 + a]!, back)
    if (!build.arms || !/upperarm|lowerarm|clavicle/.test(bone)) continue
    const p = { x: skin[i * 3]!, y: skin[i * 3 + 1]!, z: skin[i * 3 + 2]! }
    const [dy, dz] = [p.y - ARM.y, p.z - ARM.z]
    const out = (jack * muscle(p)) / (Math.hypot(dy, dz) || 1)
    skin[i * 3 + 1] = p.y + dy * out
    skin[i * 3 + 2] = p.z + dz * out
  }
  return { ...lean, skin, skinNormal: normalsOf(skin, lean.triangles) }
}

/** The surface of `body` from inside it: how far along `dir` from `from` its outermost skin is, m (`miss` where there is none). */
export function sounding(body: LeanBody, cloth: 'skin' | 'drape', keep: (p: Place) => boolean): (from: THREE.Vector3, dir: THREE.Vector3, miss: number) => number {
  const p = body[cloth]
  const index: number[] = []
  const kept = Uint8Array.from({ length: body.count }, (_, i) => (keep({ x: p[i * 3]!, y: p[i * 3 + 1]!, z: p[i * 3 + 2]! }) ? 1 : 0))
  for (let t = 0; t < body.triangles.length; t += 3) {
    const [a, b, c] = [body.triangles[t]!, body.triangles[t + 1]!, body.triangles[t + 2]!]
    if (kept[a] && kept[b] && kept[c]) index.push(a, b, c)
  }
  const [ray, a, b, c, hit] = [new THREE.Ray(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  return (from, dir, miss) => {
    ray.set(from, dir.clone().normalize())
    let far = -1
    for (let t = 0; t < index.length; t += 3) {
      a.fromArray(p, index[t]! * 3)
      b.fromArray(p, index[t + 1]! * 3)
      c.fromArray(p, index[t + 2]! * 3)
      if (ray.intersectTriangle(a, b, c, false, hit)) far = Math.max(far, hit.distanceTo(from))
    }
    return far < 0 ? miss : far
  }
}
