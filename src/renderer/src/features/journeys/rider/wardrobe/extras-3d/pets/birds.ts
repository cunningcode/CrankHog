// The birds on foot: the pigeon, the goose and the mother duck, one body feathered three ways, and her ducklings.
import { lite } from './mould'
import * as THREE from 'three'
import { feathers } from './feathers'
import { RGB, TAU, add, clamp, lerp, mix3, ss, type P3 } from './math'
import { Part } from './part'
import { crownAt, Rig, ik, type Bind, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, fur, hide } from './surface'
import type { Pet } from './pet'

interface BirdO {
  s: number
  legH: number
  neck: P3[]
  nr: number[]
  hr: P3
  plump: number
  wingLen: number
  tail: number
  web: boolean
  foot: string
  bill: 'pigeon' | 'goose' | 'duck'
  billCol: string
  eye: Parameters<typeof eye>[3]
  er: number
  col: (p: P3, n: P3, h: number) => P3
  wing: (z: number, row: number, i: number) => [P3, P3]
  tailCol: (i: number) => [P3, P3]
  edge?: (c: P3, r: () => number) => [P3, P3]
  freq: number
  /** How many feathers over its body. */
  feathers?: number
}
/** `same` is kept between birds of a feather, so a flock's shapes are worked out once. */
export function bird(o: BirdO, skipT = 0, same: Part[] = []): Pet {
  const s = o.s,
    Y = o.legH + 0.2 * s,
    U = (x: number, y: number, z: number): P3 => [x * s, Y + y * s, z * s],
    N = o.neck.map((q) => U(...q)),
    m = N.length
  const d: Def = { root: [null, 0, 0, 0], body: ['root', 0, Y, 0], tail: ['body', ...U(0, 0.0, -0.36)] }
  N.slice(0, -1).forEach((p, i) => (d['n' + i] = [i ? 'n' + (i - 1) : 'body', ...p]))
  d.head = ['n' + (m - 2), ...N[m - 1]!]
  for (const x of [1, -1]) {
    const q = x > 0 ? 'l' : 'r'
    d['w' + q] = ['body', ...U(x * 0.17, 0.09, 0.16)]
    d['la' + q] = ['body', x * 0.095 * s, Y - 0.1 * s, 0.0]
    d['lb' + q] = ['la' + q, x * 0.095 * s, o.legH * 0.56, -0.075 * s]
    d['lc' + q] = ['lb' + q, x * 0.095 * s, 0.018 * s, 0.01 * s]
  }
  const rig = new Rig(d),
    S = new Sculpt(0.09 * s, '#ffffff', 'body'),
    P = o.plump,
    z = (q: [number, number][]) => q.map(([a, b]) => [a * s, b * s] as [number, number])
  S.loft(
    -0.47 * s,
    0.39 * s,
    [
      [-0.47 * s, Y + 0.03 * s],
      [-0.2 * s, Y],
      [0.2 * s, Y + 0.03 * s],
      [0.39 * s, Y + 0.06 * s],
    ],
    z([
      [-0.47, 0.03],
      [-0.35, 0.1],
      [-0.1, 0.19 * P],
      [0.12, 0.215 * P],
      [0.29, 0.165 * P],
      [0.39, 0.05],
    ]),
    z([
      [-0.47, 0.02],
      [-0.3, 0.09],
      [0, 0.17],
      [0.2, 0.17],
      [0.39, 0.06],
    ]),
    z([
      [-0.47, 0.025],
      [-0.32, 0.12],
      [-0.08, 0.2 * P],
      [0.14, 0.215 * P],
      [0.3, 0.16],
      [0.39, 0.05],
    ]),
  )
  S.ell(U(0, 0.0, 0.25), [0.16 * P * s, 0.18 * P * s, 0.15 * s])
  S.chain(
    N,
    o.nr.map((r) => r * s),
    { k: 0.07 * s },
    [...N.slice(0, -1).map((_, i) => 'n' + i)],
  )
  S.ell(add(N[m - 1]!, [0, 0.012 * s, 0.012 * s]), o.hr.map((r) => r * s) as P3, { bone: 'head', k: 0.035 * s })
  for (const x of [1, -1])
    S.ell(U(x * 0.16 * P, 0.03, 0.02), [0.062 * s, 0.125 * s, 0.24 * s], { bone: 'w' + (x > 0 ? 'l' : 'r'), k: 0.03 * s, rot: [0.1, x * 0.1, 0] })
  const H = N[m - 1]!,
    nk = N[0]!
  const hgt = (p: P3) => clamp((p[1] - nk[1]) / (H[1] - nk[1] || 1), 0, 1.4)
  const plumage = (): Part[] => {
    const body = S.mesh(0.02 * s, { paint: (p, n) => o.col([p[0] / s, (p[1] - Y) / s, p[2] / s], n, hgt(p)), ao: 0.12 * s, boneK: 0.03 * s })
    const F = new Part()
    F.strewn = lite()
    body.scatter(o.feathers ?? 2600, 3, (p, n, c, b, r, ao) => {
      const onHead = Math.hypot(p[0] - H[0], p[1] - H[1], p[2] - H[2]) / s
      if (onHead < o.hr[2] * 1.5 && p[2] > H[2] + o.hr[2] * s * 0.86) return
      {
        const ex = Math.abs(p[0]) - o.hr[0] * s * 0.86,
          ey = p[1] - H[1] - o.hr[1] * s * 0.32,
          ez = p[2] - H[2] - o.hr[2] * s * 0.42,
          er = o.er * s
        if (Math.hypot(ex, ey * 1.0, ez > 0 ? ez * 0.62 : ez) < er * 1.5 && Math.abs(ex) < er * 2) return
      }
      const up = ss(0.12, 0.5, hgt(p))
      const dir: P3 = mix3([0, -0.12, -1], [0, -1, -0.35], up * (p[1] > nk[1] ? 1 : 0))
      {
        const k = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2]
        dir[0] -= n[0] * k
        dir[1] -= n[1] * k
        dir[2] -= n[2] * k
        if (Math.hypot(...dir) < 0.12) dir[1] -= 0.3
      }
      const l = lerp(0.1, 0.044, Math.max(up, ss(0.24, 0.12, onHead))) * s * (0.85 + 0.3 * r())
      const [c0, c1] = o.edge ? o.edge(c, r) : [mix3(c, [0, 0, 0], 0.1), mix3(c, [1, 1, 1], 0.06 * r())]
      F.feather(add(p, n, 0.0015 * s), dir, n, l, l * 0.4, c0, c1, b, { lift: 0.13, curl: -0.05, segs: 5, tip: 0.66, ao: lerp(0.55, 1, ao) })
    })
    F.strewn = false
    for (const x of [1, -1]) {
      const w: Bind = [['w' + (x > 0 ? 'l' : 'r'), 1]],
        put = (a: P3, dir: P3, up: P3, l: number, wd: number, row: number, i: number) => {
          const [c0, c1] = o.wing(a[2], row, i)
          F.feather(U(...a), dir, up, l * s, wd * s, c0, c1, w, { lift: 0.04, curl: -0.05, segs: 8, tip: 0.8 })
        }
      const pad = (z: number, u: number): { p: P3; n: P3 } => {
        const k = Math.sqrt(Math.max(0.02, 1 - ((z - 0.02) / 0.25) ** 2)),
          a = u * 1.25
        return {
          p: [x * (0.158 * P + 0.066 * k * Math.cos(a) + 0.004), 0.03 + 0.13 * k * Math.sin(a), z],
          n: [x * Math.cos(a), 0.5 * Math.sin(a) + 0.15, (z - 0.02) * 1.2],
        }
      }
      for (let i = 0; i < 8; i++) {
        const q = pad(-0.13 + i * 0.004, 0.75 - i * 0.17)
        put(q.p, [-x * 0.2, 0.06 + i * 0.022, -1], [x, 0.4, 0], (0.42 - i * 0.03) * o.wingLen, 0.034, 3, i)
      }
      for (let i = 0; i < 10; i++) {
        const q = pad(-0.05, 0.92 - i * 0.19)
        put(q.p, [-x * 0.16, -0.03 + i * 0.02, -1], [x, 0.35, 0], (0.27 - i * 0.008) * lerp(1, o.wingLen, 0.6), 0.031, 2, i)
      }
      for (let i = 0; i < 10; i++) {
        const q = pad(0.035, 0.95 - i * 0.195)
        put(q.p, [-x * 0.07, -0.05 + i * 0.012, -1], q.n, 0.16, 0.0275, 1, i)
      }
      for (let j = 0; j < 7; j++) {
        const z = 0.075 + j * 0.026,
          k = Math.max(4, Math.round(10 - j * 0.8))
        for (let i = 0; i < k; i++) {
          const q = pad(z, 0.95 - (1.9 * (i + (j % 2) * 0.5)) / (k - 0.5))
          put(q.p, [x * (0.05 + j * 0.035), -0.05, -1], q.n, 0.082, 0.02, 0, i + j * 9)
        }
      }
    }
    for (let i = -5; i <= 5; i++) {
      const [c0, c1] = o.tailCol(i)
      F.feather(
        U(i * 0.009, 0.045 - Math.abs(i) * 0.004, -0.38),
        [i * 0.055, 0.12, -1],
        [i * 0.06, 1, 0.1],
        (0.3 - Math.abs(i) * 0.008) * o.tail * s,
        0.036 * s,
        c0,
        c1,
        [['tail', 1]],
        { segs: 4, tip: 0.86, lift: 0.02 },
      )
    }
    return [body, F]
  }
  if (!same.length) same.push(...plumage())
  rig.skin(same[0]!, hide({ rough: 0.8, env: 0.15 }))
  rig.skin(same[1]!, feathers({ freq: o.freq }))
  // bill
  const bc = o.billCol,
    K = new Sculpt(0.012 * s, bc, 'head'),
    hx = o.hr[2] * s,
    at = (x: number, y: number, zz: number): P3 => [H[0] + x * s, H[1] + y * s, H[2] + hx * 0.75 + zz * s]
  if (o.bill === 'pigeon') {
    K.cone(at(0, 0.004, 0), at(0, -0.018, 0.085), 0.02 * s, 0.009 * s)
    K.cone(at(0, -0.018, 0.085), at(0, -0.036, 0.098), 0.009 * s, 0.003 * s)
    K.cone(at(0, -0.018, 0.0), at(0, -0.031, 0.075), 0.014 * s, 0.005 * s, { k: 0.003 * s })
    for (const x of [1, -1]) K.ell(at(x * 0.009, 0.013, 0.026), [0.0125 * s, 0.0115 * s, 0.019 * s], { col: '#f3ede4', k: 0.006 * s })
  } else {
    const g = o.bill === 'goose',
      L = g ? 0.15 : 0.165
    K.belly(at(0, 0.004, -0.03), at(0, -0.022, L), (g ? 0.031 : 0.036) * s, (g ? 0.026 : 0.0165) * s, [1, 0, 0])
    K.ell(at(0, -0.018, L * 0.78), [(g ? 0.024 : 0.033) * s, 0.011 * s, 0.034 * s], { k: 0.02 * s })
    K.belly(at(0, -0.024, -0.02), at(0, -0.036, L * 0.86), 0.026 * s, 0.0095 * s, [1, 0, 0], { k: 0.003 * s })
    if (g) K.ell(at(0, 0.024, 0.0), [0.022 * s, 0.022 * s, 0.028 * s])
    for (const x of [1, -1]) K.ell(at(x * 0.02, 0.012, 0.05), [0.004 * s, 0.004 * s, 0.01 * s], { cut: true, k: 0.003 * s, col: '#3a1a08' })
  }
  rig.skin(
    (same[2] ??= K.mesh(0.0085 * s, { ao: 0.02 * s, boneK: 0.001 })),
    hide({ rough: 0.35, clear: 0.4, bump: 'skin', freq: 60 / s, depth: 0.0003 }),
  )
  for (const x of [1, -1])
    rig.hang('head', eye(add(H, [x * o.hr[0] * s * 0.86, o.hr[1] * s * 0.32, o.hr[2] * s * 0.42]), o.er * s, [x, 0.1, 0.35], o.eye))
  const L = new Sculpt(0.008 * s, o.foot)
  for (const x of [1, -1]) {
    const q = x > 0 ? 'l' : 'r',
      X = x * 0.095 * s,
      ay = o.legH * 0.56,
      az = -0.075 * s,
      fz = 0.01 * s
    S.k = 0
    L.cone([X, Y - 0.12 * s, 0], [X, ay, az], 0.03 * s, 0.017 * s, { bone: 'la' + q })
    L.ell([X, ay, az], 0.02 * s, { bone: 'lb' + q })
    L.cone([X, ay, az], [X, 0.024 * s, fz], 0.0155 * s, 0.0145 * s, { bone: 'lb' + q })
    const T: P3[] = [
      [-0.075, 0.009, 0.125],
      [0.0, 0.009, 0.15],
      [0.075, 0.009, 0.125],
    ]
    for (const e of T) {
      L.cone([X, 0.02 * s, fz], [X + e[0] * s, e[1] * s, fz + e[2] * s], 0.0145 * s, 0.0085 * s, { bone: 'lc' + q })
      L.cone([X + e[0] * s, e[1] * s + 0.002 * s, fz + e[2] * s], [X + e[0] * 1.13 * s, 0.004 * s, fz + (e[2] + 0.024) * s], 0.006 * s, 0.002 * s, {
        bone: 'lc' + q,
        col: '#2b2320',
        k: 0.002 * s,
      })
    }
    L.cone([X, 0.02 * s, fz], [X, 0.009 * s, fz - 0.055 * s], 0.011 * s, 0.005 * s, { bone: 'lc' + q })
    if (o.web)
      for (const e of [-1, 1])
        L.ell([X + e * 0.032 * s, 0.0095 * s, fz + 0.075 * s], [0.034 * s, 0.006 * s, 0.055 * s], {
          bone: 'lc' + q,
          k: 0.008 * s,
          rot: [0.04, e * 0.32, 0],
        })
  }
  rig.skin(
    (same[3] ??= L.mesh(0.0095 * s, { ao: 0.03 * s, boneK: 0.004 * s })),
    hide({ rough: 0.55, bump: 'scales', freq: 34 / s, depth: 0.0006, env: 0.25 }),
  )
  return {
    obj: rig.root,
    head: crownAt(rig, 'head', S.top(0, H[2], 2), 0.16 * s),
    update(t0) {
      const t = t0 + skipT,
        f = 1.45 / Math.sqrt(s / 0.4),
        F1 = Math.min(3, f),
        w = t * F1 * TAU
      const B = rig.b('body')
      B.position.set(0.02 * s * Math.sin(w), Y + 0.014 * s * Math.sin(w * 2 + 1), 0)
      B.rotation.set(0.02 * Math.sin(w * 2), 0.04 * Math.sin(w), 0.1 * Math.sin(w))
      rig.b('tail').rotation.set(0, 0.16 * Math.sin(w * 1.0 - 1), 0)
      const pk = Math.sin(w * 2),
        amp = o.bill === 'pigeon' ? 0.2 : 0.07
      for (let i = 0; i < m - 1; i++) rig.b('n' + i).rotation.set((i % 2 ? -1 : 1) * amp * pk, 0, -0.05 * Math.sin(w))
      rig.b('head').rotation.set((m % 2 ? -0.5 : 0.5) * amp * pk * (m > 3 ? 0 : 1), 0, 0)
      for (const x of [1, -1]) {
        const q = x > 0 ? 'l' : 'r'
        rig.b('w' + q).rotation.set(0, 0, x * (0.03 + 0.03 * Math.sin(w * 2)))
        const u = (((t * F1 + (x > 0 ? 0 : 0.5)) % 1) + 1) % 1,
          st = 0.58,
          a = 0.13 * s,
          z0 = 0.01 * s
        const y = u < st ? 0.018 * s : 0.018 * s + 0.11 * s * Math.sin((Math.PI * (u - st)) / (1 - st)),
          zz = u < st ? lerp(a, -a, u / st) : lerp(-a, a, ss(st, 1, u))
        ik(rig, 'la' + q, 'lb' + q, 'lc' + q, { y, z: z0 + zz }, u < st ? 0 : 0.9 * Math.sin((Math.PI * (u - st)) / (1 - st)))
      }
    },
  }
}
const G = (a: string) => RGB(a)
export const pigeon = () => {
  const gy = G('#8b98ad'),
    dk = G('#46536b'),
    lt = G('#aab5c4'),
    bk = G('#23272f'),
    gr = G('#1f8a63'),
    vi = G('#6a4796')
  return bird({
    s: 0.34,
    legH: 0.085,
    neck: [
      [0, 0.1, 0.23],
      [0, 0.27, 0.3],
      [0, 0.39, 0.33],
    ],
    nr: [0.15, 0.093, 0.075],
    hr: [0.078, 0.08, 0.092],
    plump: 1,
    wingLen: 1,
    tail: 1,
    web: false,
    foot: '#c8473a',
    bill: 'pigeon',
    billCol: '#3a3a42',
    eye: { iris: '#d9541e', iris2: '#f0a03a', size: 0.8, ps: 0.48, white: '#d8d0c8' },
    er: 0.024,
    freq: 90,
    col: (p, n, h) => {
      let c = mix3(gy, lt, ss(-0.02, -0.18, p[1]) * 0.4)
      const sh = 0.5 + 0.5 * Math.sin(n[0] * 3 + n[1] * 5 + p[1] * 18)
      c = mix3(c, mix3(gr, vi, ss(0.3, 0.75, sh)), ss(0.0, 0.18, h) * ss(0.86, 0.66, h) * ss(0.24, 0.36, p[2] + p[1]))
      return mix3(c, dk, ss(0.7, 0.85, h))
    },
    wing: (z, row, i) => (row === 3 ? [dk, bk] : row === 2 ? [gy, i > 1 ? bk : lt] : row === 1 ? [lt, i > 2 ? bk : gy] : [gy, lt]),
    tailCol: () => [gy, bk],
  })
}
const goose = (sk = 0, same: Part[] = [], count = 2600) => {
  const w = G('#f2f0ea'),
    sh = G('#cfd3d8')
  return bird(
    {
      s: 0.56,
      legH: 0.125,
      neck: [
        [0, 0.1, 0.26],
        [0, 0.27, 0.36],
        [0, 0.45, 0.35],
        [0, 0.6, 0.37],
      ],
      nr: [0.13, 0.075, 0.058, 0.057],
      hr: [0.066, 0.068, 0.088],
      plump: 1.05,
      wingLen: 0.95,
      tail: 0.7,
      web: true,
      foot: '#e67a1c',
      bill: 'goose',
      billCol: '#ea7a1a',
      eye: { iris: '#16181c', iris2: '#22324a', white: '#e58a2a', size: 0.92, ps: 0.8 },
      er: 0.0175,
      freq: 80,
      col: (p) => mix3(w, sh, 0.35 * ss(0, -0.2, p[1])),
      wing: (_z, r) => (r === 3 ? [sh, w] : [mix3(sh, w, 0.4), w]),
      tailCol: () => [sh, w],
      feathers: count,
    },
    sk,
    same,
  )
}
export const goose1 = () => goose()
export const geese = (): Pet => {
  const same: Part[] = [],
    g = [0, 1, 2].map((i) => goose(i * 0.21, same, 1000)),
    rest = new THREE.Group()
  g.slice(1).forEach((q, i) => {
    q.obj.position.set([0.42, -0.4][i]!, 0, [-0.65, -0.77][i]!)
    rest.add(q.obj)
  })
  const o = new THREE.Group()
  o.add(g[0]!.obj)
  return { obj: o, rest, head: g[0]!.head, update: (t) => g.forEach((q) => q.update(t)) }
}
const mum = () => {
  const br = G('#8c6a45'),
    dk = G('#3f2a1a'),
    tn = G('#d2b083'),
    bl = G('#2c4fb0'),
    wh = G('#f0ece2')
  return bird({
    s: 0.42,
    legH: 0.075,
    neck: [
      [0, 0.08, 0.25],
      [0, 0.23, 0.33],
      [0, 0.35, 0.36],
    ],
    nr: [0.13, 0.085, 0.078],
    hr: [0.076, 0.078, 0.1],
    plump: 1.08,
    wingLen: 0.85,
    tail: 0.6,
    web: true,
    foot: '#e0762a',
    bill: 'duck',
    billCol: '#c9762c',
    eye: { iris: '#1a0f08', iris2: '#3a2414', size: 0.95, ps: 0.7, white: '#1a0f08' },
    er: 0.02,
    freq: 80,
    col: (p, _n, h) => {
      let c = mix3(br, tn, 0.55 * ss(0.0, -0.18, p[1]))
      c = mix3(c, tn, ss(0.55, 0.85, h) * 0.55)
      if (h > 0.6) {
        const e = Math.abs(p[1] - 0.372 + (p[2] - 0.36) * 0.12)
        c = mix3(c, dk, 0.85 * ss(0.022, 0.008, e))
        c = mix3(c, dk, 0.8 * ss(0.4, 0.43, p[1]))
      }
      return c
    },
    edge: (c, r) => [mix3(c, dk, 0.92), mix3(c, tn, 0.55 + 0.45 * r())],
    wing: (_z, row, i) => (row === 3 ? [dk, br] : row === 2 ? (i > 2 && i < 7 ? [bl, wh] : [dk, tn]) : [dk, tn]),
    tailCol: () => [dk, tn],
  })
}
const duckling = (same: Part[]): Pet => {
  const d: Def = { root: [null, 0, 0, 0], body: ['root', 0, 0.06, 0], head: ['body', 0, 0.1, 0.03] }
  for (const x of [1, -1]) {
    const q = x > 0 ? 'l' : 'r'
    d['w' + q] = ['body', x * 0.034, 0.072, 0.01]
    d['f' + q] = ['body', x * 0.017, 0.035, 0.0]
  }
  const rig = new Rig(d),
    S = new Sculpt(0.022, '#f6c92c', 'body')
  S.ell([0, 0.06, -0.006], [0.037, 0.034, 0.05])
  S.ell([0, 0.073, -0.05], [0.012, 0.01, 0.014])
  S.ell([0, 0.118, 0.034], [0.031, 0.03, 0.032], { bone: 'head', k: 0.018 })
  for (const x of [1, -1]) {
    S.ell([x * 0.015, 0.108, 0.05], 0.013, { bone: 'head', k: 0.01 })
    S.ell([x * 0.036, 0.064, -0.006], [0.008, 0.015, 0.025], { bone: 'w' + (x > 0 ? 'l' : 'r'), k: 0.006, rot: [0.3, 0, 0] })
  }
  const br = G('#a8742a')
  const p1 = (same[0] ??= S.mesh(0.0065, {
    ao: 0.02,
    paint: (p, n, c) => {
      let q = mix3(c, br, 0.55 * ss(0.4, 0.95, n[1]) * ss(0.02, 0.0, Math.abs(p[0]) - 0.008) * ss(0.045, 0.02, p[2]))
      q = mix3(q, G('#ffe27a'), 0.5 * ss(0, -0.6, n[1]))
      return q
    },
  }))
  rig.skin(p1, hide({ rough: 0.8 }))
  fur(rig, p1, { len: 0.0125, layers: 5, freq: 330, lay: [0, -0.35, -0.6], mask: (p) => (p[2] > 0.052 ? 0.3 : 1) })
  const K = new Sculpt(0.006, '#e8822a', 'head')
  K.belly([0, 0.113, 0.052], [0, 0.107, 0.087], 0.0125, 0.0055, [1, 0, 0])
  K.belly([0, 0.106, 0.052], [0, 0.102, 0.081], 0.0105, 0.0035, [1, 0, 0], { k: 0.001 })
  for (const x of [1, -1]) {
    const b = 'f' + (x > 0 ? 'l' : 'r'),
      X = x * 0.017
    K.cone([X, 0.036, 0], [X, 0.007, 0], 0.005, 0.0045, { bone: b })
    for (const e of [-0.012, 0, 0.012]) K.cone([X, 0.006, 0], [X + e, 0.0035, 0.026 - Math.abs(e) * 0.3], 0.004, 0.0028, { bone: b })
    K.ell([X, 0.0035, 0.014], [0.011, 0.002, 0.012], { bone: b, k: 0.003 })
  }
  rig.skin((same[1] ??= K.mesh(0.0034, { boneK: 0.001, ao: 0.01 })), hide({ rough: 0.5, clear: 0.2 }))
  for (const x of [1, -1])
    rig.hang('head', eye([x * 0.026, 0.125, 0.0505], 0.0072, [x * 0.8, 0.15, 0.6], { iris: '#140c06', iris2: '#2a1a0e', white: '#140c06', size: 1 }))
  return {
    obj: rig.root,
    head: crownAt(rig, 'head', S.top(0, 0.034, 0.3), 0.06),
    update(t) {
      const w = t * 3.4 * TAU
      rig.b('body').rotation.z = 0.13 * Math.sin(w)
      rig.b('body').position.y = 0.06 + 0.004 * Math.abs(Math.sin(w))
      rig.b('head').rotation.set(0.08 * Math.sin(w * 2), 0, -0.1 * Math.sin(w))
      for (const x of [1, -1]) {
        const q = x > 0 ? 'l' : 'r'
        rig.b('f' + q).rotation.x = 0.5 * Math.sin(w + (x > 0 ? 0 : Math.PI))
        rig.b('w' + q).rotation.z = x * (0.15 + 0.2 * Math.max(0, Math.sin(w * 0.5)))
      }
    },
  }
}
export const ducks = (): Pet => {
  const o = new THREE.Group(),
    rest = new THREE.Group(),
    m = mum(),
    same: Part[] = [],
    k = [0, 1, 2, 3].map(() => duckling(same))
  o.add(m.obj)
  k.forEach((q) => rest.add(q.obj))
  return {
    obj: o,
    rest,
    head: m.head,
    update(t) {
      m.update(t)
      k.forEach((q, i) => {
        q.obj.position.set(0.06 * Math.sin(t * 1.6 - i * 0.9), 0, -0.28 - i * 0.165)
        q.obj.rotation.y = 0.18 * Math.cos(t * 1.6 - i * 0.9)
        q.update(t + i * 0.13)
      })
    },
  }
}
