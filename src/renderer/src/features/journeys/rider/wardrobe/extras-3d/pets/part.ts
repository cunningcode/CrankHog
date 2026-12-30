// Meshes built a point at a time: sheets, tubes, fins, feathers, and feathers strewn over a body.
import * as THREE from 'three'
import { TAU, add, lerp, mix3, prof, rng, v3, type P3 } from './math'
import { lite, pouring, shape } from './mould'
import type { Bind, BindFn, Rig } from './rig'

export class Part {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []
  ao: number[] = []
  uv: number[] = []
  si: Bind[] = []
  idx: number[] = []
  get n() {
    return this.pos.length / 3
  }
  vert(p: P3, n: P3, c: P3, b: Bind, ao = 1, uv: [number, number] = [0, 0]) {
    this.pos.push(...p)
    this.nor.push(...n)
    this.col.push(...c)
    this.ao.push(ao)
    this.uv.push(...uv)
    this.si.push(b)
    return this.n - 1
  }
  join(...o: Part[]) {
    for (const q of o) {
      const k = this.n
      for (const key of ['pos', 'nor', 'col', 'ao', 'uv'] as const) {
        const s = q[key],
          d = this[key]
        for (let i = 0; i < s.length; i++) d.push(s[i]!)
      }
      for (const b of q.si) this.si.push(b)
      for (const i of q.idx) this.idx.push(i + k)
    }
    return this
  }
  /** A sheet from fn(u, v), its normals worked out from its neighbours. */
  sheet(
    nu: number,
    nv: number,
    fn: (u: number, v: number) => P3,
    col: (u: number, v: number, p: P3) => P3,
    bind: BindFn | string,
    o: { flip?: boolean; ao?: (u: number, v: number) => number } = {},
  ) {
    if (pouring()) return this
    const k = this.n,
      e = 1e-3
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu,
          w = j / nv,
          p = fn(u, w)
        const a = fn(Math.max(0, u - e), w),
          b = fn(Math.min(1, u + e), w),
          c = fn(u, Math.max(0, w - e)),
          d = fn(u, Math.min(1, w + e))
        const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - c[0], d[1] - c[1], d[2] - c[2])).normalize()
        if (o.flip) n.negate()
        this.vert(p, [n.x, n.y, n.z], col(u, w, p), typeof bind === 'string' ? [[bind, 1]] : bind(p), o.ao?.(u, w) ?? 1, [u, w])
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = k + j * (nu + 1) + i,
          b = a + 1,
          c = a + nu + 1,
          d = c + 1
        if (o.flip) this.idx.push(a, c, b, b, c, d)
        else this.idx.push(a, b, c, b, d, c)
      }
    return this
  }
  /** A tube along points with its own radius (and flatness) by u. */
  tube(
    pts: P3[],
    rad: (u: number) => number,
    col: (u: number, a: number) => P3,
    bind: BindFn | string,
    o: { seg?: number; radial?: number; flat?: number } = {},
  ) {
    if (pouring()) return this
    const c = new THREE.CatmullRomCurve3(pts.map(v3)),
      n = o.seg ?? pts.length * 5,
      R = o.radial ?? 8,
      fr = c.computeFrenetFrames(n, false),
      k = this.n
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        p = c.getPointAt(u),
        r = rad(u)
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * TAU
        const d = fr.normals[i]!.clone()
          .multiplyScalar(Math.cos(a))
          .addScaledVector(fr.binormals[i]!, Math.sin(a) * (o.flat ?? 1))
        const q: P3 = [p.x + d.x * r, p.y + d.y * r, p.z + d.z * r]
        d.normalize()
        this.vert(q, [d.x, d.y, d.z], col(u, a), typeof bind === 'string' ? [[bind, 1]] : bind([p.x, p.y, p.z]), 1, [a / TAU, u])
      }
    }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < R; j++) {
        const a = k + i * (R + 1) + j,
          b = a + R + 1
        this.idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    return this
  }
  /** A fin or aerofoil: stations from root to tip, each its leading edge, trailing edge and thickness, lens-shaped across `nrm`. */
  fin(st: { le: P3; te: P3; t: number }[], nrm: P3, col: (s: number, c: number) => P3, bind: BindFn | string, ns = 14, nc = 16) {
    const at = (s: number, f: (q: (typeof st)[0]) => P3): P3 => {
      const m = st.length - 1
      return [0, 1, 2].map((a) =>
        prof(
          st.map((q, i) => [i / m, f(q)[a]!] as [number, number]),
          s,
        ),
      ) as P3
    }
    const tk = (s: number) =>
      prof(
        st.map((q, i) => [i / (st.length - 1), q.t]),
        s,
      )
    return this.sheet(
      nc,
      ns,
      (u, s) => {
        const a = u * TAU,
          x = (1 - Math.cos(a)) / 2,
          y = Math.sin(a) * Math.sqrt(Math.max(0, 1 - x * 0.75))
        const e = s > 0.94 ? Math.sqrt(Math.max(0, 1 - ((s - 0.94) / 0.06) ** 2)) : 1
        return add(
          mix3(
            at(s, (q) => q.le),
            at(s, (q) => q.te),
            0.5 + (x - 0.5) * lerp(0.35, 1, e),
          ),
          nrm,
          y * tk(s) * e,
        )
      },
      (u, s) => col(s, (1 - Math.cos(u * TAU)) / 2),
      bind,
    )
  }
  /** One feather lying along `dir` with its face toward `up`. */
  feather(
    root: P3,
    dir: P3,
    up: P3,
    len: number,
    wid: number,
    c0: P3,
    c1: P3,
    b: Bind,
    o: { lift?: number; curl?: number; segs?: number; tip?: number; sweep?: number; ao?: number } = {},
  ) {
    if (pouring()) return this
    // fewer feathers strewn over a lighter pet, each a bit bigger to cover it
    if (this.strewn) {
      len *= 1.2
      wid *= 1.35
    }
    const d = v3(dir).normalize(),
      n = v3(up).addScaledVector(d, -v3(up).dot(d)).normalize(),
      s = d.clone().cross(n),
      k = this.n,
      m = lite() ? Math.max(2, Math.ceil((o.segs ?? 4) * 0.6)) : (o.segs ?? 4),
      tip = o.tip ?? 0.72
    for (let i = 0; i <= m; i++) {
      const q0 = i / m,
        t = q0 <= 0.5 ? q0 * 2 * tip : tip + (1 - tip) * Math.sin((q0 - 0.5) * Math.PI),
        w = wid * (t < tip ? 0.45 + 0.55 * Math.sin((t / tip) * Math.PI * 0.5) : Math.sqrt(Math.max(0, 1 - ((t - tip) / (1 - tip)) ** 2)))
      const y = (o.lift ?? 0.1) * len * t + (o.curl ?? 0) * len * t * t
      for (let j = -1; j <= 1; j++) {
        const p = v3(root)
          .addScaledVector(d, len * t)
          .addScaledVector(n, y - Math.abs(j) * w * 0.16)
          .addScaledVector(s, j * w + (o.sweep ?? 0) * len * t * t)
        const q = n
          .clone()
          .addScaledVector(s, j * 0.28)
          .addScaledVector(d, -(o.curl ?? 0) * t)
          .normalize()
        this.vert([p.x, p.y, p.z], [q.x, q.y, q.z], mix3(c0, c1, t), b, (o.ao ?? 1) * lerp(0.62, 1, Math.min(1, t * 1.6)), [j * 0.5 + 0.5, t])
      }
    }
    for (let i = 0; i < m; i++)
      for (let j = 0; j < 2; j++) {
        const a = k + i * 3 + j
        this.idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
      }
    return this
  }
  /** Places spread evenly over the surface: `fn` gets each one's point, normal, colour and bones. */
  scatter(count: number, seed: number, fn: (p: P3, nn: P3, c: P3, b: Bind, r: () => number, ao: number) => void) {
    if (pouring()) return
    const n = lite() ? Math.round(count * 0.55) : count
    const R = rng(seed),
      cum: number[] = []
    let sum = 0
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3()
    for (let i = 0; i < this.idx.length; i += 3) {
      a.fromArray(this.pos, this.idx[i]! * 3)
      b.fromArray(this.pos, this.idx[i + 1]! * 3)
      c.fromArray(this.pos, this.idx[i + 2]! * 3)
      sum += b.sub(a).cross(c.sub(a)).length()
      cum.push(sum)
    }
    for (let q = 0; q < n; q++) {
      const x = ((q + R()) / n) * sum
      let lo = 0,
        hi = cum.length - 1
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (cum[m]! < x) lo = m + 1
        else hi = m
      }
      const i = this.idx[lo * 3 + Math.floor(R() * 3)]!
      fn(
        this.pos.slice(i * 3, i * 3 + 3) as P3,
        this.nor.slice(i * 3, i * 3 + 3) as P3,
        this.col.slice(i * 3, i * 3 + 3) as P3,
        this.si[i]!,
        R,
        this.ao[i]!,
      )
    }
  }
  /** Its feathers are strewn thinner than drawn for, on a lighter pet. */
  strewn = false
  private made: { key: string; g: THREE.BufferGeometry } | null = null
  /** Its mesh. The same one again for another rig with the same bones (three geese). */
  geometry(rig?: Rig): THREE.BufferGeometry {
    return shape(() => {
      const key = rig?.names.join() ?? ''
      if (this.made?.key !== key) this.made = { key, g: this.build(rig) }
      return this.made.g
    })
  }
  private build(rig?: Rig): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('aocc', new THREE.Float32BufferAttribute(this.ao, 1))
    g.setIndex(this.idx)
    if (rig) {
      const I = new Uint16Array(this.n * 4),
        W = new Float32Array(this.n * 4)
      this.si.forEach((b, i) => {
        const s = b
          .slice()
          .sort((x, y) => y[1] - x[1])
          .slice(0, 4)
        const t = s.reduce((x, y) => x + y[1], 0) || 1
        s.forEach(([n, w], j) => {
          const k = rig.names.indexOf(n)
          if (k < 0) throw new Error('no bone ' + n)
          I[i * 4 + j] = k
          W[i * 4 + j] = w / t
        })
      })
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(I, 4))
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4))
    }
    return g
  }
}
