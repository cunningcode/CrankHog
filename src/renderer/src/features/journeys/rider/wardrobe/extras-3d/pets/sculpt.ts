// Bodies made of simple shapes melted into one skin, each point knowing which bones carry it.
import { lite, pouring } from './mould'
import * as THREE from 'three'
import { RGB, clamp, lerp, prof, v3, type P3 } from './math'
import { Part } from './part'
import type { BindFn } from './rig'

// ---------------- shapes melted together ----------------
interface PO {
  k?: number
  col?: string | P3
  bone?: string
  bind?: BindFn
  cut?: boolean
  rot?: P3
}
interface Prim {
  f: (x: number, y: number, z: number) => number
  c: P3
  R: number
  k: number
  col: P3
  bind: BindFn
  cut: boolean
}
export class Sculpt {
  prims: Prim[] = []
  constructor(
    public k = 0.02,
    public col: string = '#ffffff',
    public bone = 'root',
  ) {}
  add(f: Prim['f'], c: P3, R: number, o: PO = {}) {
    const b = o.bone ?? this.bone
    const col = o.col ?? this.col
    this.prims.push({ f, c, R, k: o.k ?? this.k, col: typeof col === 'string' ? RGB(col) : col, bind: o.bind ?? (() => [[b, 1]]), cut: !!o.cut })
    return this
  }
  ell(c: P3, r: P3 | number, o: PO = {}) {
    const [a, b, d] = typeof r === 'number' ? [r, r, r] : r
    const m = o.rot ? new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot)).transpose().elements : null
    return this.add(
      (x, y, z) => {
        let X = x - c[0],
          Y = y - c[1],
          Z = z - c[2]
        if (m) {
          const p = m[0]! * X + m[4]! * Y + m[8]! * Z,
            q = m[1]! * X + m[5]! * Y + m[9]! * Z,
            s = m[2]! * X + m[6]! * Y + m[10]! * Z
          X = p
          Y = q
          Z = s
        }
        const u = X / a,
          v = Y / b,
          w = Z / d
        const k0 = Math.sqrt(u * u + v * v + w * w)
        if (k0 < 1e-6) return -Math.min(a, b, d)
        const k1 = Math.sqrt((u / a) ** 2 + (v / b) ** 2 + (w / d) ** 2)
        return (k0 * (k0 - 1)) / k1
      },
      c,
      Math.max(a, b, d),
      o,
    )
  }
  /** An ellipsoid stretched from a to b, `w` wide along the way `side` points and `t` thick the other. */
  belly(a: P3, b: P3, w: number, t: number, side: P3, o: PO = {}) {
    const A = v3(a),
      B = v3(b),
      y = B.clone().sub(A),
      L = y.length() / 2
    y.normalize()
    const x = v3(side)
    x.addScaledVector(y, -x.dot(y)).normalize()
    const z = x.clone().cross(y)
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
    const c = A.add(B).multiplyScalar(0.5)
    return this.ell([c.x, c.y, c.z], [w, L, t], { ...o, rot: [e.x, e.y, e.z] })
  }
  cone(a: P3, b: P3, r1: number, r2: number, o: PO = {}) {
    const bx = b[0] - a[0],
      by = b[1] - a[1],
      bz = b[2] - a[2],
      l2 = bx * bx + by * by + bz * bz,
      rr = r1 - r2,
      a2 = l2 - rr * rr,
      il2 = 1 / l2
    return this.add(
      (x, y, z) => {
        const px = x - a[0],
          py = y - a[1],
          pz = z - a[2],
          Y = px * bx + py * by + pz * bz,
          Z = Y - l2
        const qx = px * l2 - bx * Y,
          qy = py * l2 - by * Y,
          qz = pz * l2 - bz * Y,
          x2 = qx * qx + qy * qy + qz * qz,
          y2 = Y * Y * l2,
          z2 = Z * Z * l2
        const k = Math.sign(rr) * rr * rr * x2
        if (Math.sign(Z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2
        if (Math.sign(Y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1
        return (Math.sqrt(x2 * a2 * il2) + Y * rr) * il2 - r1
      },
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      Math.sqrt(l2) / 2 + Math.max(r1, r2),
      o,
    )
  }
  chain(pts: P3[], r: number[], o: PO = {}, bones?: string[]) {
    for (let i = 0; i + 1 < pts.length; i++) this.cone(pts[i]!, pts[i + 1]!, r[i]!, r[i + 1]!, bones ? { ...o, bone: bones[i] } : o)
    return this
  }
  /** A body along z: its middle's height, half-width, and how far it goes up and down, each by z. `sq` squares its section. */
  loft(
    z0: number,
    z1: number,
    cy: [number, number][],
    rx: [number, number][],
    up: [number, number][],
    dn: [number, number][],
    o: PO & { sq?: number } = {},
  ) {
    const N = 256,
      T = [cy, rx, up, dn].map((s) => Float64Array.from({ length: N + 1 }, (_, i) => prof(s, lerp(z0, z1, i / N))))
    const q = (t: Float64Array, z: number) => {
      const f = clamp((z - z0) / (z1 - z0)) * N,
        i = Math.min(N - 1, Math.floor(f))
      return t[i]! + (t[i + 1]! - t[i]!) * (f - i)
    }
    const e = o.sq ?? 2
    return this.add(
      (x, y, z) => {
        const c = q(T[0]!, z),
          a = Math.max(1e-4, q(T[1]!, z)),
          b = Math.max(1e-4, y > c ? q(T[2]!, z) : q(T[3]!, z))
        const X = Math.abs(x) / a,
          Y = Math.abs(y - c) / b
        const r = e === 2 ? Math.sqrt(X * X + Y * Y) : Math.pow(Math.pow(X, e) + Math.pow(Y, e), 1 / e)
        let d = r < 1e-5 ? -Math.min(a, b) : (r - 1) * (Math.hypot(x, y - c) / r)
        d *= 0.92
        const out = z < z0 ? z0 - z : z > z1 ? z - z1 : 0
        return out > 0 ? Math.hypot(Math.max(0, d), out) : d
      },
      [0, prof(cy, (z0 + z1) / 2), (z0 + z1) / 2],
      (z1 - z0) / 2 + Math.max(...up.map((s) => s[1]), ...dn.map((s) => s[1]), ...rx.map((s) => s[1])),
      o,
    )
  }
  /** How far (x, y, z) is from the skin, under 0 inside: of all the shapes, or of `near`, the ones that can reach there. */
  d(x: number, y: number, z: number, near = this.prims) {
    let d = 1e3
    for (let i = 0; i < near.length; i++) {
      const p = near[i]!
      const low = Math.sqrt((x - p.c[0]) ** 2 + (y - p.c[1]) ** 2 + (z - p.c[2]) ** 2) - p.R
      if (p.cut) {
        if (low > -d + p.k + 0.02 && low > p.k) continue
        const e = -p.f(x, y, z),
          h = Math.max(p.k - Math.abs(d - e), 0) / p.k
        d = Math.max(d, e) + (h * h * p.k) / 4
        continue
      }
      if (low > d + p.k) continue
      const e = p.f(x, y, z),
        h = Math.max(p.k - Math.abs(d - e), 0) / p.k
      d = Math.min(d, e) - (h * h * p.k) / 4
    }
    return d
  }
  /** The highest point of it at (x, z), looking down from `from`. */
  top(x: number, z: number, from: number): P3 {
    let y = from
    for (let i = 0; i < 2000 && this.d(x, y, z) > 0; i++) y -= 0.001
    return [x, y, z]
  }
  mesh(cell: number, o: { paint?: (p: P3, n: P3, c: P3) => P3; boneK?: number; colK?: number; ao?: number; crease?: number } = {}): Part {
    if (pouring()) return new Part()
    if (lite()) cell *= 1.4
    const lo: P3 = [1e3, 1e3, 1e3],
      hi: P3 = [-1e3, -1e3, -1e3]
    for (const p of this.prims)
      if (!p.cut)
        for (let a = 0; a < 3; a++) {
          lo[a] = Math.min(lo[a]!, p.c[a]! - p.R - cell * 3)
          hi[a] = Math.max(hi[a]!, p.c[a]! + p.R + cell * 3)
        }
    const B = 6,
      n = [0, 1, 2].map((a) => Math.ceil((hi[a]! - lo[a]!) / cell / B) * B + 1) as P3,
      [nx, ny, nz] = n,
      F = new Float32Array(nx * ny * nz).fill(1),
      at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
    const hb = (B * cell) / 2,
      reach = hb * 1.7321 * 1.5
    const mark = new Uint8Array(nx * ny * nz)
    const aoR = o.ao ?? cell * 9,
      bK = o.boneK ?? 0.012,
      cK = o.colK ?? 0.003
    // each block near the skin keeps the shapes that can touch it (and the points round it the shading asks about), as
    // most of a body is far from any one spot on it
    const [bx, by] = [(nx - 1) / B, (ny - 1) / B],
      lists: (Prim[] | undefined)[] = [],
      hot: P3[] = [],
      block = (i: number, j: number, k: number) => Math.floor(i / B) + bx * (Math.floor(j / B) + by * Math.floor(k / B)),
      wide = hb * 1.7321 + aoR,
      soft = 5 * Math.max(bK, cK)
    for (let bk = 0; bk < nz - 1; bk += B)
      for (let bj = 0; bj < ny - 1; bj += B)
        for (let bi = 0; bi < nx - 1; bi += B) {
          const X = lo[0] + bi * cell + hb,
            Y = lo[1] + bj * cell + hb,
            Z = lo[2] + bk * cell + hb,
            c = this.d(X, Y, Z),
            near = Math.abs(c) < reach
          const own = near
            ? this.prims.filter(
                (p) => Math.sqrt((X - p.c[0]) ** 2 + (Y - p.c[1]) ** 2 + (Z - p.c[2]) ** 2) - p.R < Math.max(c, 0) + 2 * wide + Math.max(p.k, soft),
              )
            : undefined
          if (!own) continue
          lists[block(bi, bj, bk)] = own
          hot.push([bi, bj, bk])
          for (let k = bk; k <= bk + B; k++)
            for (let j = bj; j <= bj + B; j++)
              for (let i = bi; i <= bi + B; i++) {
                const q = at(i, j, k)
                if (mark[q]) continue
                F[q] = this.d(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell, own)
                mark[q] = 1
              }
        }
    const out = new Part(),
      id = new Int32Array(nx * ny * nz).fill(-1),
      P: P3[] = [],
      own: Prim[][] = []
    // only the blocks near the skin are looked through: the rest of the box is most of it
    const each = (fn: (i: number, j: number, k: number) => void) => {
      for (const [bi, bj, bk] of hot)
        for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) fn(i, j, k)
    }
    each((i, j, k) => {
      let m = 0
      const f: number[] = []
      for (let q = 0; q < 8; q++) {
        const w = F[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]!
        f.push(w)
        if (w < 0) m |= 1 << q
      }
      if (m === 0 || m === 255) return
      let x = 0,
        y = 0,
        z = 0,
        c = 0
      for (let a = 0; a < 8; a++)
        for (const s of [1, 2, 4]) {
          if (a & s) continue
          const b = a | s
          if (f[a]! < 0 === f[b]! < 0) continue
          const t = f[a]! / (f[a]! - f[b]!)
          x += (a & 1) + (s === 1 ? t : 0)
          y += ((a >> 1) & 1) + (s === 2 ? t : 0)
          z += (a >> 2) + (s === 4 ? t : 0)
          c++
        }
      id[at(i, j, k)] = P.length
      own.push(lists[block(i, j, k)] ?? this.prims)
      P.push([lo[0] + (i + x / c) * cell, lo[1] + (j + y / c) * cell, lo[2] + (k + z / c) * cell])
    })
    const quad = (a: number, b: number, c: number, d: number, f: boolean) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return
      if (f) out.idx.push(a, b, c, a, c, d)
      else out.idx.push(a, c, b, a, d, c)
    }
    each((i, j, k) => {
      if (!i || !j || !k) return
      const s = F[at(i, j, k)]! < 0
      if (s !== F[at(i + 1, j, k)]! < 0) quad(id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!, s)
      if (s !== F[at(i, j + 1, k)]! < 0) quad(id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!, s)
      if (s !== F[at(i, j, k + 1)]! < 0) quad(id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!, s)
    })
    const e = cell * 0.35
    for (let v = 0; v < P.length; v++) {
      const p = P[v]!,
        near = own[v]!
      const g: P3 = [0, 1, 0]
      // the way out, from four points round it
      const grad = (h: number): number => {
        const a = this.d(p[0] + h, p[1] - h, p[2] - h, near),
          b = this.d(p[0] - h, p[1] - h, p[2] + h, near),
          c = this.d(p[0] - h, p[1] + h, p[2] - h, near),
          d = this.d(p[0] + h, p[1] + h, p[2] + h, near)
        const X = a - b - c + d,
          Y = -a - b + c + d,
          Z = -a + b - c + d
        const l = Math.hypot(X, Y, Z) || 1
        g[0] = X / l
        g[1] = Y / l
        g[2] = Z / l
        return l / (4 * h)
      }
      const l = grad(e),
        dd = clamp(this.d(p[0], p[1], p[2], near) / Math.max(0.3, l), -cell * 0.6, cell * 0.6)
      p[0] -= g[0] * dd
      p[1] -= g[1] * dd
      p[2] -= g[2] * dd
      grad(e)
      let oc = 0,
        wt = 0
      for (let q = 1; q <= 4; q++) {
        const h = (aoR * q) / 4,
          w = 1 / q
        oc += w * clamp((h - this.d(p[0] + g[0] * h, p[1] + g[1] * h, p[2] + g[2] * h, near)) / h, 0, 1.2)
        wt += w
      }
      const hh = cell * 1.6,
        cv =
          (this.d(p[0] + hh, p[1], p[2], near) +
            this.d(p[0] - hh, p[1], p[2], near) +
            this.d(p[0], p[1] + hh, p[2], near) +
            this.d(p[0], p[1] - hh, p[2], near) +
            this.d(p[0], p[1], p[2] + hh, near) +
            this.d(p[0], p[1], p[2] - hh, near)) /
          hh
      const ao = clamp((1 - (oc / wt) * 0.95) * clamp(1 + Math.min(0, cv) * (o.crease ?? 1.4), 0.3, 1), 0.08, 1)
      let min = 1e3
      const ds = near.map((q) => {
        if (q.cut) return Math.abs(q.f(...p))
        const x = q.f(...p)
        min = Math.min(min, x)
        return x
      })
      const c: P3 = [0, 0, 0]
      let cw = 0
      const bw = new Map<string, number>()
      near.forEach((q, i) => {
        const x = Math.max(0, ds[i]! - (q.cut ? 0 : min))
        if (q.cut) {
          if (q.col[0] < 0) return
          const w = Math.exp(-ds[i]! / (cell * 0.7)) * 3
          c[0] += q.col[0] * w
          c[1] += q.col[1] * w
          c[2] += q.col[2] * w
          cw += w
          return
        }
        const w = Math.exp(-x / cK)
        c[0] += q.col[0] * w
        c[1] += q.col[1] * w
        c[2] += q.col[2] * w
        cw += w
        const u = Math.exp(-x / bK)
        if (u > 0.01) for (const [b, r] of q.bind(p)) bw.set(b, (bw.get(b) ?? 0) + u * r)
      })
      let col: P3 = [c[0] / cw, c[1] / cw, c[2] / cw]
      if (o.paint) col = o.paint(p, g, col)
      out.vert(p, g, col, [...bw], ao)
    }
    return out
  }
}
export const NOCOL: P3 = [-1, -1, -1]
