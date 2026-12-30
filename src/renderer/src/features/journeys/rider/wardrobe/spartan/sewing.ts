import * as THREE from 'three'
import type { LeanBody } from '../lean'
import { tailor, type Piece } from '../tailor'
import { normalsOf } from './body'
import { clamp, vec, type Place } from './shape'

// How the pieces are made: plates cut out of the body and sculpted (tailor.ts does the cutting), and strips, studs and
// rails built a corner at a time. Both come out with what the metal's shader reads (materials.ts).

/** Bones by their place in the skeleton, and how much each pulls. */
export type Pull = [bone: number, weight: number][]

/** No engraving here (the metal's shader). */
export const PLAIN: [number, number] = [-9, -9]
const WHITE = new THREE.Color(1, 1, 1)

export class Sewing {
  private readonly at: number[] = []
  private readonly cav: number[] = []
  private readonly guv: number[] = []
  private readonly uv: number[] = []
  private readonly bones: number[] = []
  private readonly weights: number[] = []
  private readonly index: number[] = []

  /** A corner; returns its number. `cav` is 1 in a hollow, -1 on an edge. */
  corner(p: Place, cav: number, pull: Pull = [[0, 1]], uv: [number, number] = [0, 0], guv = PLAIN): number {
    this.at.push(p.x, p.y, p.z)
    this.cav.push(cav)
    this.guv.push(...guv)
    this.uv.push(...uv)
    const sum = pull.reduce((n, [, w]) => n + w, 0) || 1
    for (let k = 0; k < 4; k++) {
      this.bones.push(pull[k]?.[0] ?? 0)
      this.weights.push((pull[k]?.[1] ?? 0) / sum)
    }
    return this.cav.length - 1
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d)
  }

  /** Rows of corners joined into a sheet; `round` joins each row's end to its start. */
  weave(rows: readonly (readonly number[])[], round = false): void {
    for (let j = 1; j < rows.length; j++) {
      const [above, below] = [rows[j - 1]!, rows[j]!]
      const n = above.length
      for (let i = 0; i < (round ? n : n - 1); i++) this.quad(above[i]!, below[i]!, below[(i + 1) % n]!, above[(i + 1) % n]!)
    }
  }

  /** A domed stud on the surface at `p`, standing out along `n`. */
  stud(p: THREE.Vector3, n: THREE.Vector3, r: number, pull?: Pull): void {
    const across = vec(0, 1, 0).cross(n).normalize()
    const up = n.clone().cross(across)
    const rows: number[][] = []
    for (let j = 0; j <= 2; j++) {
      const a = (j / 2) * 1.45
      rows.push(
        Array.from({ length: 7 }, (_, i) => {
          const b = (i / 7) * Math.PI * 2
          const q = p
            .clone()
            .addScaledVector(across, Math.cos(b) * Math.cos(a) * r)
            .addScaledVector(up, Math.sin(b) * Math.cos(a) * r)
            .addScaledVector(n, Math.sin(a) * r * 0.6)
          return this.corner(q, j === 0 ? 0.9 : -0.35, pull)
        }),
      )
    }
    this.weave(rows, true)
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('cav', new THREE.Float32BufferAttribute(this.cav, 1))
    g.setAttribute('guv', new THREE.Float32BufferAttribute(this.guv, 2))
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.bones, 4))
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4))
    g.setIndex(this.index)
    g.computeVertexNormals()
    return g
  }
}

export interface Plate {
  hems: Piece['hems']
  off: Piece['off']
  lip: number
  /** Cut from the skin, or from the smooth shape cloth hangs in (the default). */
  from?: 'skin' | 'drape'
  /** The part of `off` that's sculpted: its hollows are darkened and its ridges rubbed bright. */
  relief?: (p: Place) => number
  /** Where the engraving goes. */
  guv?: (p: Place) => [number, number]
  /** The one bone that carries each side of it whole, so metal never bends. */
  bone?: (p: Place) => number
}

/** How far apart the relief is felt for hollows, m, and how deep one is to be fully dark. */
const FEEL = 0.009
const HOLLOW = 0.0016

/** A plate cut from `body`. `place` is where each of its corners is for the hems and the sculpting, when that isn't where it stands. */
export function plate(body: LeanBody, q: Plate, place?: Float32Array): THREE.BufferGeometry {
  const from = q.from ?? 'drape'
  const at = place ?? body[from]
  // only what's inside the hems is worth cutting: the rest of the body is left out first
  const p3 = (i: number) => ({ x: at[i * 3]!, y: at[i * 3 + 1]!, z: at[i * 3 + 2]! })
  const inside = q.hems.map((h) => Uint8Array.from({ length: body.count }, (_, i) => (h(p3(i)) >= 0 ? 1 : 0)))
  const kept: number[] = []
  for (let t = 0; t < body.triangles.length; t += 3) {
    const [a, b, c] = [body.triangles[t]!, body.triangles[t + 1]!, body.triangles[t + 2]!]
    if (inside.every((k) => k[a] || k[b] || k[c])) kept.push(a, b, c)
  }
  const g = tailor({ ...body, triangles: Uint32Array.from(kept) }, { skin: at, drape: at }, [{ from, hems: q.hems, off: q.off, lip: q.lip, part: 0, jersey: false, colour: () => WHITE }])
  g.computeVertexNormals()
  const rest = g.getAttribute('rest')
  const edge = g.getAttribute('kitCloth')
  const n = rest.count
  const [cav, guv] = [new Float32Array(n), new Float32Array(n * 2).fill(PLAIN[0])]
  for (let i = 0; i < n; i++) {
    const p = { x: rest.getX(i), y: rest.getY(i), z: rest.getZ(i) }
    if (q.relief) {
      const h = q.relief
      const round = (h({ ...p, x: p.x + FEEL }) + h({ ...p, x: p.x - FEEL }) + h({ ...p, y: p.y + FEEL }) + h({ ...p, y: p.y - FEEL })) / 4
      cav[i] = clamp((round - h(p)) / HOLLOW, -1, 1)
    }
    if (edge.getY(i) < 0.004) cav[i] = -0.6
    if (q.guv) guv.set(q.guv(p), i * 2)
    if (q.bone) {
      g.getAttribute('skinIndex').setXYZW(i, q.bone(p), 0, 0, 0)
      g.getAttribute('skinWeight').setXYZW(i, 1, 0, 0, 0)
    }
  }
  g.setAttribute('cav', new THREE.BufferAttribute(cav, 1))
  g.setAttribute('guv', new THREE.BufferAttribute(guv, 2))
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
  for (const extra of ['color', 'rest', 'kitJersey', 'kitCloth']) g.deleteAttribute(extra)
  return g
}

/**
 * A curved sheet to cut plates from, `across` by `down` squares: `surface(a, b)` is where it stands (a and b 0 to 1),
 * `place(a, b)` where that is laid out flat, which is what its hems are given in.
 */
export function sheet(across: number, down: number, surface: (a: number, b: number) => THREE.Vector3, place: (a: number, b: number) => Place): { body: LeanBody; place: Float32Array } {
  const count = (across + 1) * (down + 1)
  const [skin, flat] = [new Float32Array(count * 3), new Float32Array(count * 3)]
  const tri: number[] = []
  for (let j = 0; j <= down; j++)
    for (let i = 0; i <= across; i++) {
      const k = j * (across + 1) + i
      surface(i / across, j / down).toArray(skin, k * 3)
      const p = place(i / across, j / down)
      flat.set([p.x, p.y, p.z], k * 3)
      if (i < across && j < down) tri.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2)
    }
  const triangles = Uint32Array.from(tri)
  const normals = normalsOf(skin, triangles)
  const weights = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) weights[i * 4] = 1
  return {
    body: { count, rest: skin, skin, drape: skin, skinNormal: normals, drapeNormal: normals, bones: new Uint16Array(count * 4), weights, main: new Uint16Array(count), triangles },
    place: flat,
  }
}

/** Several pieces of one material as one, so they're drawn at once. */
export function joined(pieces: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const names = Object.keys(pieces[0]!.attributes)
  for (const name of names) {
    const parts = pieces.map((p) => p.getAttribute(name))
    const size = parts[0]!.itemSize
    const length = parts.reduce((n, a) => n + a.count * size, 0)
    const all = name === 'skinIndex' ? new Uint16Array(length) : new Float32Array(length)
    let at = 0
    for (const a of parts) {
      all.set(a.array as Float32Array, at)
      at += a.count * size
    }
    g.setAttribute(name, new THREE.BufferAttribute(all, size))
  }
  const index: number[] = []
  let base = 0
  for (const p of pieces) {
    const ix = p.index!
    for (let i = 0; i < ix.count; i++) index.push(ix.getX(i) + base)
    base += p.getAttribute('position').count
  }
  g.setIndex(index)
  return g
}
