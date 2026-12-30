// The dragon at four ages, from the hatchling on foot to the golden elder.
import * as THREE from 'three'
import { RGB, TAU, add, clamp, lerp, mix3, noise, rng, ss, v3, type P3 } from './math'
import { Part } from './part'
import { plume } from './plume'
import { crownAt, Rig, ik, type Bind, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, hide, phys } from './surface'
import type { Pet } from './pet'

interface DO {
  s: number
  body: string
  dark: string
  belly: string
  wing: string
  wing2: string
  horn: string
  iris: string
  iris2: string
  headK: number
  neckK: number
  bulk: number
  wingK: number
  hornK: number
  spikeK: number
  legK: number
  tailK: number
  eyeK: number
  walk?: boolean
  cap?: boolean
  beard?: boolean
  frill?: boolean
  tatter?: number
  metal?: number
  scale: number
  breath?: 'fire' | 'smoke'
  /** How far its fire goes, in its own size. */
  reach?: number
  flap: number
}
export function dragon(o: DO): Pet {
  const Bk = o.bulk,
    HK = o.headK,
    NK: P3[] = [
      [0, 0.06, 0.24],
      [0, 0.17, 0.36],
      [0, 0.29, 0.43],
      [0, 0.4, 0.5],
    ].map(([x, y, z]) => [x!, 0.06 + (y! - 0.06) * o.neckK, 0.24 + (z! - 0.24) * o.neckK] as P3),
    H = add(NK[3]!, [0, 0.03, 0.055])
  const TL = 7,
    tl = (i: number): P3 => [0, 0.02 - 0.05 * Math.sin((i / TL) * 3), -0.26 - (0.95 * o.tailK * i) / TL]
  const d: Def = {
    root: [null, 0, 0, 0],
    body: ['root', 0, 0, 0],
    n0: ['body', ...NK[0]!],
    n1: ['n0', ...NK[1]!],
    n2: ['n1', ...NK[2]!],
    head: ['n2', ...NK[3]!],
    jaw: ['head', H[0], H[1] - 0.012 * HK, H[2] + 0.0 * HK],
  }
  for (let i = 0; i < TL; i++) d['t' + i] = [i ? 't' + (i - 1) : 'body', ...tl(i)]
  const K = o.wingK,
    SH = (s: number): P3 => [s * 0.075 * Bk, 0.09, 0.1],
    w = (s: number, x: number, y: number, z: number): P3 => {
      const S = SH(1)
      return [s * (S[0] + (x - 0.075) * K), S[1] + (y - 0.09) * K, S[2] + (z - 0.1) * K]
    }
  const legs = [
      ['f', 0.15, 0.03],
      ['b', -0.17, -0.03],
    ] as const,
    LK = o.legK,
    gy = -0.33 * LK
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    d['w0' + q] = ['body', ...SH(s)]
    d['w1' + q] = ['w0' + q, ...w(s, 0.33, 0.13, 0.17)]
    d['w2' + q] = ['w1' + q, ...w(s, 0.56, 0.12, 0.27)]
    for (const [n, z, b] of legs) {
      const X = s * 0.095 * Bk
      d[n + 'a' + q] = ['body', X, -0.02, z]
      d[n + 'b' + q] = [n + 'a' + q, X * 1.1, gy * 0.52, z + (b > 0 ? -0.045 : 0.045)]
      d[n + 'c' + q] = [n + 'b' + q, X * 1.1, gy + 0.03, z + (b > 0 ? 0.005 : -0.035)]
    }
  }
  const rig = new Rig(d),
    S = new Sculpt(0.04, o.body, 'body')
  S.loft(
    -0.34,
    0.31,
    [
      [-0.34, 0.02],
      [0, 0],
      [0.31, 0.05],
    ],
    [
      [-0.34, 0.05],
      [-0.18, 0.086 * Bk],
      [0.0, 0.088 * Bk],
      [0.16, 0.11 * Bk],
      [0.31, 0.05],
    ],
    [
      [-0.34, 0.05],
      [-0.15, 0.085 * Bk],
      [0.12, 0.1 * Bk],
      [0.31, 0.05],
    ],
    [
      [-0.34, 0.05],
      [-0.15, 0.085 * Bk],
      [0.13, 0.125 * Bk],
      [0.31, 0.06],
    ],
  )
  S.chain([...NK, H], [0.077 * Bk, 0.056, 0.047, 0.043 * lerp(1, HK, 0.5), 0.04 * HK], { k: 0.045 }, ['n0', 'n1', 'n2', 'head'])
  const tr = (i: number) => lerp(0.066 * Bk, 0.006, Math.pow(i / TL, 0.75))
  for (let i = 0; i < TL; i++) S.cone(tl(i), tl(i + 1), tr(i), tr(i + 1), { bone: 't' + i, k: 0.025 })
  const h = (x: number, y: number, z: number): P3 => [H[0] + x * HK, H[1] + y * HK, H[2] + z * HK],
    hr = (a: number, b: number, c: number): P3 => [a * HK, b * HK, c * HK],
    hd = { bone: 'head', k: 0.018 * HK }
  S.ell(h(0, 0.008, 0.005), hr(0.047, 0.042, 0.056), hd)
  S.belly(h(0, 0.006, 0.02), h(0, -0.006, 0.17), 0.034 * HK, 0.0235 * HK, [1, 0, 0], hd)
  S.ell(h(0, 0.004, 0.142), hr(0.023, 0.017, 0.025), hd)
  for (const s of [1, -1]) {
    S.belly(h(s * 0.022, 0.036, 0.045), h(s * 0.035, 0.04, -0.015), (0.012 * HK) / o.eyeK ** 2, (0.01 * HK) / o.eyeK ** 2, [1, 0, 0], {
      ...hd,
      k: 0.012 * HK,
    })
    S.ell(h(s * 0.038, -0.012, 0.0), hr(0.016, 0.024, 0.03), hd)
    S.ell(h(s * 0.0115, 0.017, 0.155), hr(0.008, 0.0075, 0.0105), { ...hd, k: 0.006 * HK })
    S.ell(h(s * 0.0135, 0.0215, 0.163), hr(0.0033, 0.004, 0.0048), { cut: true, k: 0.002, col: '#120a06' })
  }
  S.belly(h(0, -0.028, 0.0), h(0, -0.036, 0.15), 0.028 * HK, 0.0125 * HK, [1, 0, 0], { bone: 'jaw', k: 0.005 * HK })
  S.ell(h(0, -0.0185, 0.105), hr(0.05, 0.0075, 0.078), { cut: true, k: 0.003 * HK, col: '#7a1420', rot: [0.06, 0, 0] })
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    for (const [n, z, b] of legs) {
      const X = s * 0.095 * Bk,
        kn: P3 = [X * 1.1, gy * 0.52, z + (b > 0 ? -0.045 : 0.045)],
        an: P3 = [X * 1.1, gy + 0.03, z + (b > 0 ? 0.005 : -0.035)],
        t = b > 0 ? 0.85 : 1.12
      S.ell([X * 0.85, -0.015, z], [0.045 * t * Bk, 0.068 * t, 0.058 * t], { bone: n + 'a' + q, k: 0.045 })
      S.belly([X, 0.0, z], kn, 0.036 * t, 0.044 * t, [1, 0, 0], { bone: n + 'a' + q, k: 0.02 })
      S.cone([X, -0.03, z], kn, 0.034 * t, 0.021 * t, { bone: n + 'a' + q, k: 0.015 })
      S.cone(kn, an, 0.0215 * t, 0.0155 * t, { bone: n + 'b' + q, k: 0.012 })
      S.belly(add(kn, [0, 0.005, -0.006]), mix3(kn, an, 0.75), 0.02 * t, 0.0245 * t, [1, 0, 0], { bone: n + 'b' + q, k: 0.01 })
      S.ell(add(an, [0, -0.012, 0.012]), [0.024 * t, 0.017, 0.03 * t], { bone: n + 'c' + q, k: 0.012 })
      for (const e of [-1, 0, 1])
        S.cone(add(an, [e * 0.012, -0.012, 0.022]), add(an, [e * 0.024 * t, -0.021, 0.052 * t - Math.abs(e) * 0.008]), 0.0105 * t, 0.0085 * t, {
          bone: n + 'c' + q,
          k: 0.005,
        })
    }
    S.cone(SH(s), w(s, 0.33, 0.13, 0.17), 0.036 * K, 0.019 * K, { bone: 'w0' + q, k: 0.04 })
    S.belly(SH(s), w(s, 0.26, 0.125, 0.15), 0.028 * K, 0.034 * K, [0, 1, 0], { bone: 'w0' + q, k: 0.03 })
    S.cone(w(s, 0.33, 0.13, 0.17), w(s, 0.56, 0.12, 0.27), 0.019 * K, 0.012 * K, { bone: 'w1' + q, k: 0.012 })
  }
  const A = RGB(o.body),
    D = RGB(o.dark),
    Y = RGB(o.belly),
    chain: [P3, P3][] = [...NK.slice(0, 3).map((p, i) => [p, NK[i + 1]!] as [P3, P3]), [NK[3]!, H]]
  const under = (p: P3, n: P3) => {
    if (p[2] < 0.26 || p[1] < 0.02) return -n[1]
    let best = 9,
      u = 0
    for (const [a, b] of chain) {
      const ab = v3(b).sub(v3(a)),
        L = ab.length()
      ab.normalize()
      const ap = v3(p).sub(v3(a)),
        k = clamp(ap.dot(ab) / L),
        q = ap.addScaledVector(ab, -k * L),
        dd = q.length()
      if (dd < best) {
        best = dd
        const f = new THREE.Vector3(0, -ab.z, ab.y)
        u = q.normalize().dot(f)
      }
    }
    return u
  }
  const paint = (p: P3, n: P3, c: P3): P3 => {
    if (c[0] > c[1] * 2.2 && Math.hypot(...add(p, H, -1)) < 0.22 * HK) return c
    {
      const lz = (p[2] - H[2]) / HK,
        ly = (p[1] - H[1]) / HK,
        my = -0.0185 - (lz - 0.105) * 0.06
      if (
        lz > 0.03 &&
        lz < 0.16 &&
        Math.abs(n[1]) > 0.55 &&
        Math.abs(p[0]) / HK < lerp(0.024, 0.0125, (lz - 0.03) / 0.13) &&
        ((n[1] > 0 && ly < my + 0.002 && ly > my - 0.022) || (n[1] < 0 && ly > my - 0.002 && ly < my + 0.014))
      )
        return RGB('#8a2030')
    }
    const isH = p[2] > H[2] - 0.03 && p[1] > H[1] - 0.09 * HK,
      leg = Math.abs(p[0]) > 0.075 * Bk && p[1] < 0
    const u = isH ? (p[1] < H[1] - 0.026 * HK ? 1 : 0) : under(p, n)
    const m = noise(p[0] * 18, p[1] * 18, p[2] * 18)
    let q = mix3(A, D, 0.75 * ss(0.35, -0.85, u) + 0.3 * ss(0.5, 0.8, m))
    const b = leg ? 0 : ss(0.55, 0.72, u)
    const along = p[2] < 0.26 ? p[2] : p[1] * 0.75 + p[2] * 0.6
    q = mix3(q, mix3(Y, mix3(Y, D, 0.45), ss(0.75, 0.95, (((along / 0.034) % 1) + 1) % 1)), b)
    return leg ? mix3(q, D, 0.5 * ss(gy * 0.6, gy, p[1])) : q
  }
  const body = S.mesh(0.0105, { paint, ao: 0.05, boneK: 0.012 })
  rig.skin(
    body,
    hide({
      rough: o.metal ? 0.36 : 0.44,
      metal: o.metal ?? 0,
      clear: 0.35,
      env: o.metal ? 0.8 : 0.4,
      bump: 'scales',
      freq: o.scale,
      depth: 0.0022,
      var: 0.16,
      rimK: 0.12,
    }),
  )
  // the wings: skin stretched between long fingers
  const M = new Part(),
    Bn = new Part(),
    wa = RGB(o.wing),
    wb = RGB(o.wing2)
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r',
      Wr = w(s, 0.56, 0.12, 0.27),
      E = w(s, 0.33, 0.13, 0.17),
      Sx = SH(s),
      tips = [w(s, 1.16, 0.1, 0.12), w(s, 1.06, 0.075, -0.2), w(s, 0.84, 0.06, -0.4), w(s, 0.52, 0.05, -0.46)],
      root = w(s, 0.085, 0.06, -0.23)
    const x0 = Math.abs(E[0]),
      x1 = Math.abs(Wr[0])
    const bind = (p: P3): Bind => {
      const x = Math.abs(p[0]),
        z = p[2]
      const a = ss(x0 - 0.06 * K, x0 + 0.06 * K, x),
        b = ss(x1 - 0.05 * K, x1 + 0.07 * K, x + Math.max(0, (Wr[2] - z) * 0.05))
      return [
        ['w0' + q, 1 - a],
        ['w1' + q, a * (1 - b)],
        ['w2' + q, a * b],
      ]
    }
    const bow = (a: P3, b: P3, v: number): P3 => add(mix3(a, b, v), [0, 0.055 * K * Math.sin(v * Math.PI * 0.9), 0.035 * K * Math.sin(v * Math.PI)]),
      sag = (u: number, v: number) => -0.035 * K * Math.sin(Math.PI * u) * v
    const mc = (u: number, v: number, p: P3): P3 => {
      const vein = Math.abs(Math.sin(u * Math.PI * 4 + noise(p[0] * 9, 2, p[2] * 9) * 5))
      let c = mix3(wa, wb, ss(0.2, 1, v) * 0.75 + 0.25 * noise(p[0] * 12, 0, p[2] * 12))
      c = mix3(c, wb, 0.45 * ss(0.16, 0.02, vein))
      return mix3(c, mix3(wb, [0, 0, 0], 0.4), 0.6 * ss(0.93, 1, v))
    }
    const tat = (u: number, i: number) => (o.tatter ? o.tatter * Math.max(0, noise(u * 9, i * 3.1, 1) - 0.52) * 1.4 : 0)
    for (let i = 0; i < 3; i++)
      M.sheet(
        14,
        20,
        (u, v) => {
          const e = v * (1 - 0.17 * Math.sin(Math.PI * u) - tat(u, i))
          return add(mix3(bow(Wr, tips[i]!, e), bow(Wr, tips[i + 1]!, e), u), [0, sag(u, v), 0])
        },
        mc,
        bind,
        { flip: s < 0 },
      )
    M.sheet(
      22,
      20,
      (u, v) => {
        const top = u < 0.5 ? mix3(Sx, E, u * 2) : mix3(E, Wr, u * 2 - 1),
          bot = mix3(root, tips[3]!, u),
          b2 = add(bot, [0, 0, 0.1 * K * Math.sin(Math.PI * u)])
        const p = mix3(top, b2, v * (1 - tat(u, 5) * 0.7))
        return mix3(add(p, [0, sag(u, v), 0]), bow(Wr, tips[3]!, v), ss(0.45, 1, u))
      },
      mc,
      bind,
      { flip: s < 0 },
    )
    tips.forEach((t) =>
      Bn.tube(
        [0, 0.25, 0.5, 0.75, 1].map((v) => bow(Wr, t, v)),
        (u) => lerp(0.0115, 0.0022, u) * K,
        () => mix3(D, A, 0.35),
        bind,
        { seg: 18, radial: 7 },
      ),
    )

    Bn.tube(
      [Wr, add(Wr, [s * 0.012 * K, 0.02 * K, 0.035 * K]), add(Wr, [s * 0.008 * K, 0.028 * K, 0.075 * K])],
      (u) => lerp(0.011, 0.001, u) * K,
      () => RGB(o.horn),
      bind,
      { seg: 8 },
    )
  }
  rig.skin(
    M,
    hide({ rough: 0.55, env: 0.25, bump: 'skin', freq: 40, depth: 0.0018, two: true, through: 0.75, rimK: 0.05, metal: (o.metal ?? 0) * 0.4 }),
  )
  rig.skin(Bn, hide({ rough: 0.45, clear: 0.3, env: 0.4, bump: 'none' }))
  // horns, spines, claws, teeth
  const X = new Part(),
    hc = RGB(o.horn),
    hc2 = mix3(hc, RGB('#5a4326'), 0.75),
    hh = o.hornK * HK
  for (const s of [1, -1]) {
    X.tube(
      [
        h(s * 0.026, 0.034, -0.018),
        add(h(s * 0.026, 0.034, -0.018), [s * 0.018 * hh, 0.035 * hh, -0.045 * hh]),
        add(h(s * 0.026, 0.034, -0.018), [s * 0.036 * hh, 0.05 * hh, -0.105 * hh]),
        add(h(s * 0.026, 0.034, -0.018), [s * 0.034 * hh, 0.085 * hh, -0.155 * hh]),
      ],
      (u) => lerp(0.0135, 0.0008, Math.pow(u, 1.1)) * HK * lerp(1, o.hornK, 0.4) * (1 + 0.07 * Math.sin(u * 60)),
      (u) => mix3(hc2, hc, ss(0, 0.6, u)),
      'head',
      { seg: 40, radial: 10 },
    )
    if (o.hornK > 0.75)
      for (const [y, z, l] of [
        [-0.012, -0.03, 0.5],
        [-0.03, -0.012, 0.36],
      ] as const)
        X.tube(
          [
            h(s * 0.042, y, z),
            add(h(s * 0.042, y, z), [s * 0.022 * hh, 0, -0.04 * hh * l * 2]),
            add(h(s * 0.042, y, z), [s * 0.026 * hh, 0.012 * hh, -0.13 * hh * l]),
          ],
          (u) => lerp(0.0085, 0.0006, u) * HK,
          (u) => mix3(hc2, hc, u),
          'head',
          { seg: 14 },
        )
    for (let i = 0; i < 6; i++) {
      const z = 0.055 + i * 0.019,
        y = -0.0135 - z * 0.03
      let x = 0.06
      while (x > 0.002 && S.d(...h(x, y + 0.003, z)) > -0.002 * HK) x -= 0.0007
      if (x < 0.004) continue
      const l = (i === 5 ? 0.0165 : 0.0115) * HK,
        a = h(s * x, y, z)
      X.tube(
        [a, add(a, [0, -l, 0.002])],
        (u) => lerp(0.0036, 0.0003, u) * HK,
        () => RGB('#fbf6e6'),
        'head',
        { seg: 4, radial: 6 },
      )
      if (i % 2) {
        const b = h(s * x * 0.92, y - 0.012, z + 0.008)
        X.tube(
          [b, add(b, [0, l * 0.85, 0])],
          (u) => lerp(0.0032, 0.0003, u) * HK,
          () => RGB('#fbf6e6'),
          'jaw',
          { seg: 4, radial: 6 },
        )
      }
    }
    const q = s > 0 ? 'l' : 'r'
    for (const [n, z, b] of legs) {
      const t = b > 0 ? 0.85 : 1.12,
        an: P3 = [s * 0.095 * Bk * 1.1, gy + 0.03, z + (b > 0 ? 0.005 : -0.035)]
      for (const e of [-1, 0, 1]) {
        const a = add(an, [e * 0.024 * t, -0.018, 0.056 * t - Math.abs(e) * 0.008])
        X.tube(
          [add(a, [0, 0, -0.008]), add(a, [e * 0.002, 0.001, 0.012]), add(a, [e * 0.003, -0.0105, 0.025])],
          (u) => lerp(0.0072, 0.0006, u) * t,
          (u) => mix3(hc2, hc, 1 - u),
          n + 'c' + q,
          { seg: 8 },
        )
      }
    }
    if (o.beard) {
      X.tube(
        [h(s * 0.02, 0.0, 0.15), h(s * 0.07, -0.02, 0.17), h(s * 0.1, -0.09, 0.11), h(s * 0.11, -0.16, 0.02), h(s * 0.09, -0.2, -0.1)],
        (u) => lerp(0.0055, 0.0008, u) * HK,
        () => hc,
        'head',
        { seg: 30 },
      )
      X.tube(
        [h(s * 0.012, -0.045, 0.1), h(s * 0.02, -0.09, 0.09), h(s * 0.014, -0.15, 0.05)],
        (u) => lerp(0.01, 0.0008, u) * HK,
        () => hc,
        'jaw',
        { seg: 16 },
      )
    }
  }
  const back: { p: P3; n: P3; b: string; k: number }[] = []
  const alongN = (i: number, k: number) => {
    const a = NK[i]!,
      b = NK[i + 1]!,
      t = v3(b).sub(v3(a)).normalize()
    return { p: mix3(a, b, k), n: [0, t.z, -t.y] as P3 }
  }
  for (let i = 0; i < 3; i++)
    for (const k of [0.1, 0.6]) {
      const q = alongN(i, k)
      back.push({ ...q, b: 'n' + i, k: 0.75 })
    }
  for (let i = 0; i < 6; i++) back.push({ p: [0, 0.02, 0.2 - i * 0.082], n: [0, 1, 0], b: 'body', k: 1 })
  for (let i = 0; i < TL - 1; i++)
    for (const k of [0.15, 0.65]) back.push({ p: mix3(tl(i), tl(i + 1), k), n: [0, 1, -0.1], b: 't' + i, k: lerp(0.95, 0.35, i / TL) })
  for (const q of back) {
    let r = 0
    while (r < 0.2 && S.d(...add(q.p, q.n, r)) < -0.006) r += 0.002
    const a = add(q.p, q.n, r),
      l = 0.056 * o.spikeK * q.k,
      tz: P3 = [0, -q.n[2], q.n[1]]
    if (l > 0.004)
      X.fin(
        [
          { le: add(a, tz, l * 0.42), te: add(a, tz, -l * 0.42), t: 0.0055 },
          { le: add(add(a, q.n, l * 0.55), tz, -l * 0.02), te: add(add(a, q.n, l * 0.45), tz, -l * 0.55), t: 0.0035 },
          { le: add(add(a, q.n, l), tz, -l * 0.62), te: add(add(a, q.n, l * 0.97), tz, -l * 0.72), t: 0.0007 },
        ],
        [1, 0, 0],
        (u) => mix3(o.frill ? wb : hc2, hc, u),
        q.b,
        7,
        8,
      )
  }
  const te = tl(TL),
    sl = 0.075 * o.spikeK + 0.02
  for (const nn of [
    [1, 0, 0],
    [0, 1, 0],
  ] as P3[]) {
    X.fin(
      [
        { le: add(te, [0, 0, 0.03]), te: add(te, [0, 0, 0.01]), t: 0.003 },
        { le: add(te, nn, sl * 0.5), te: add(add(te, nn, sl * 0.3), [0, 0, -0.05]), t: 0.0025 },
        { le: add(te, [0, 0, -sl * 1.5]), te: add(te, [0, 0, -sl * 1.55]), t: 0.001 },
      ],
      nn[0] ? [0, 1, 0] : [1, 0, 0],
      () => wb,
      't6',
      8,
      8,
    )
    X.fin(
      [
        { le: add(te, [0, 0, 0.03]), te: add(te, [0, 0, 0.01]), t: 0.003 },
        { le: add(te, nn, -sl * 0.5), te: add(add(te, nn, -sl * 0.3), [0, 0, -0.05]), t: 0.0025 },
        { le: add(te, [0, 0, -sl * 1.5]), te: add(te, [0, 0, -sl * 1.55]), t: 0.001 },
      ],
      nn[0] ? [0, 1, 0] : [1, 0, 0],
      () => wb,
      't6',
      8,
      8,
    )
  }
  rig.skin(X, hide({ rough: 0.35, clear: 0.5, env: 0.4, bump: 'horn', freq: 60, depth: 0.0006, two: true, var: 0.1 }))
  for (const s of [1, -1])
    rig.hang(
      'head',
      eye(h(s * (0.0315 + 0.016 * Math.max(0, o.eyeK - 1)), 0.0175, 0.036), 0.0145 * HK * o.eyeK, [s * 0.86, 0.12, 0.55], {
        iris: o.iris,
        iris2: o.iris2,
        pupil: 'slit',
        size: 1.0,
        ps: 0.6,
        white: o.dark,
      }),
    )
  if (o.cap) {
    const N = 28,
      C = new THREE.BufferGeometry(),
      P: number[] = [],
      I: number[] = [],
      r = 0.062 * HK,
      Rr = rng(2),
      zig = Array.from({ length: N }, (_, i) => (i % 2 ? 0.28 : -0.1) + Rr() * 0.2)
    for (let j = 0; j <= 10; j++)
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU,
          e = (j / 10) * (1.42 + zig[i % N]! * 0.6)
        P.push(Math.sin(a) * Math.sin(e) * r, Math.cos(e) * r * 1.15, Math.cos(a) * Math.sin(e) * r)
        if (j < 10 && i < N) {
          const k = j * (N + 1) + i
          I.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2)
        }
      }
    C.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
    C.setIndex(I)
    C.computeVertexNormals()
    const e = new THREE.Mesh(C, phys('#f3ead6', { side: THREE.DoubleSide, roughness: 0.55, map: null, envMapIntensity: 0.3 }))
    e.position.set(...h(0, 0.014, -0.012))
    e.rotation.set(-0.16, 0.3, 0.12)
    rig.hang('head', e)
    const RR = rng(8)
    for (let i = 0; i < 22; i++) {
      const a = RR() * TAU,
        el = RR() * 1.2,
        n: P3 = [Math.sin(a) * Math.sin(el), Math.cos(el), Math.cos(a) * Math.sin(el)],
        sz = (0.003 + RR() * 0.005) * HK
      const m = new THREE.Mesh(new THREE.CircleGeometry(sz, 8), phys('#c39a63', { polygonOffset: true, polygonOffsetFactor: -3, roughness: 0.6 }))
      m.position.set(n[0] * r, n[1] * r * 1.15, n[2] * r).multiplyScalar(1.004)
      m.lookAt(v3(n).multiplyScalar(5))
      e.add(m)
    }
  }
  const br = o.breath
    ? plume({
        n: o.breath === 'fire' ? 70 : 26,
        at: [0, -0.02 * HK, 0.17 * HK],
        dir: [0, o.breath === 'fire' ? -0.12 : 0.25, 1],
        len: o.breath === 'fire' ? (o.reach ?? 1.6) : 0.42,
        r0: 0.018 * HK,
        r1: o.breath === 'fire' ? 0.1 + 0.09 * (o.reach ?? 1.6) : 0.085,
        kind: o.breath,
        rate: o.breath === 'fire' ? 1.2 : 0.8,
      })
    : null
  if (br) {
    br.obj.position.copy(v3(H))
    br.obj.position.sub(rig.rest.get('head')!)
    rig.b('head').add(br.obj)
  }
  const out = new THREE.Group()
  out.add(rig.root)
  out.scale.setScalar(o.s)
  if (o.walk) rig.root.position.y = -gy
  return {
    obj: out,
    head: crownAt(rig, 'head', S.top(0, H[2] + 0.005 * HK, H[1] + 0.3), 0.09 * HK),
    update(t, breath = 0) {
      const F = o.flap,
        w = t * F * TAU,
        B = rig.b('body')
      br?.update(t, breath)
      const nc = (a: number, ph: number) => a * Math.sin(w + ph)
      ;['n0', 'n1', 'n2'].forEach((b, i) =>
        rig.b(b).rotation.set((o.walk ? 0.04 : 0.07) * Math.sin(w - i * 0.8), 0.08 * Math.sin(t * 1.3 - i * 0.6), 0),
      )
      rig.b('head').rotation.set(0.1 + nc(0.06, -2), 0.1 * Math.sin(t * 1.3 - 2), 0)
      rig.b('jaw').rotation.x = 0.1 + 0.05 * Math.sin(w) + (o.breath === 'fire' ? 0.24 * breath : 0)
      for (let i = 0; i < TL; i++)
        rig.b('t' + i).rotation.set((o.walk ? 0.05 : 0.09) * Math.sin(w - 1 - i * 0.6), 0.13 * Math.sin((o.walk ? w : t * 2.2) - i * 0.6), 0)
      if (o.walk) {
        B.position.y = 0.012 * Math.sin(w * 2)
        B.rotation.z = 0.05 * Math.sin(w)
        for (const s of [1, -1]) {
          const q = s > 0 ? 'l' : 'r'
          rig.b('w0' + q).rotation.set(0, s * 0.75, s * (0.5 + 0.18 * Math.sin(w * 2)))
          rig.b('w1' + q).rotation.set(0, s * -0.5, s * (-0.3 + 0.2 * Math.sin(w * 2 - 0.7)))
          rig.b('w2' + q).rotation.set(0, s * 0.9, 0.0)
          for (const [n, z, b] of legs) {
            const ph = (s > 0 ? 0 : 0.5) + (b > 0 ? 0 : 0.5),
              u = (((t * F + ph) % 1) + 1) % 1,
              z0 = z + (b > 0 ? 0.005 : -0.035),
              a = 0.075
            const y = gy + 0.03 + (u < 0.5 ? 0 : 0.06 * Math.sin((u - 0.5) * TAU)),
              zz = u < 0.5 ? lerp(a, -a, u * 2) : lerp(-a, a, ss(0.5, 1, u))
            ik(rig, n + 'a' + q, n + 'b' + q, n + 'c' + q, { y: y - B.position.y, z: z0 + zz }, u < 0.5 ? 0 : 0.5 * Math.sin((u - 0.5) * TAU))
          }
        }
      } else {
        B.position.y = -0.045 * Math.sin(w)
        B.rotation.set(-0.06 + 0.04 * Math.sin(w + 1), 0, 0.05 * Math.sin(t * 0.9))
        for (const s of [1, -1]) {
          const q = s > 0 ? 'l' : 'r',
            f = Math.sin(w)
          rig.b('w0' + q).rotation.set(0.12 * Math.cos(w), 0, s * (0.24 + 0.52 * f))
          rig.b('w1' + q).rotation.set(0, s * 0.12 * Math.max(0, Math.cos(w)), s * (-0.12 + 0.34 * Math.sin(w - 0.9)))
          rig.b('w2' + q).rotation.set(0, s * 0.22 * Math.max(0, Math.cos(w)), s * (-0.06 + 0.32 * Math.sin(w - 1.5)))
          for (const [n, , b] of legs) {
            rig.b(n + 'a' + q).rotation.x = (b > 0 ? 0.55 : 0.75) + 0.07 * Math.sin(w - 1)
            rig.b(n + 'b' + q).rotation.x = (b > 0 ? 0.35 : 0.1) + 0.06 * Math.sin(w - 1.6)
            rig.b(n + 'c' + q).rotation.x = 0.5
          }
        }
      }
    },
  }
}
const GREEN = {
  body: '#2c8a4d',
  dark: '#0f4a2c',
  belly: '#e6d27a',
  wing: '#3f9d62',
  wing2: '#c98a2e',
  horn: '#efe6cc',
  iris: '#f2b41e',
  iris2: '#fbe07a',
}
export const hatchling = () =>
  dragon({
    ...GREEN,
    body: '#46b062',
    dark: '#1e7a45',
    belly: '#f6e7a0',
    wing: '#8fd48a',
    wing2: '#e7b65a',
    s: 0.4,
    headK: 1.95,
    neckK: 0.6,
    bulk: 1.22,
    wingK: 0.42,
    hornK: 0.35,
    spikeK: 0.65,
    legK: 0.62,
    tailK: 0.62,
    eyeK: 1.38,
    walk: true,
    cap: true,
    scale: 34,
    flap: 1.8,
  })
export const drake = () =>
  dragon({
    ...GREEN,
    body: '#2f9a58',
    dark: '#14603a',
    s: 0.72,
    headK: 1.18,
    neckK: 1.0,
    bulk: 0.9,
    wingK: 0.95,
    hornK: 0.7,
    spikeK: 0.75,
    legK: 0.85,
    tailK: 1.0,
    eyeK: 1.1,
    scale: 44,
    breath: 'smoke',
    flap: 1.25,
  })
export const adult = () =>
  dragon({
    ...GREEN,
    body: '#1f7a44',
    dark: '#0a3621',
    s: 1.3,
    headK: 1.1,
    neckK: 1.12,
    bulk: 1.12,
    wingK: 1.12,
    hornK: 1.25,
    spikeK: 1.15,
    legK: 1,
    tailK: 1.1,
    eyeK: 0.9,
    scale: 50,
    breath: 'fire',
    flap: 0.85,
  })
export const elder = () =>
  dragon({
    body: '#e2ae3a',
    dark: '#a8701c',
    belly: '#fbeabb',
    wing: '#f0c25a',
    wing2: '#b8571f',
    horn: '#fff3d2',
    iris: '#e23a20',
    iris2: '#ffb03a',
    s: 2.1,
    headK: 1.16,
    neckK: 1.22,
    bulk: 1.16,
    wingK: 1.2,
    hornK: 1.75,
    spikeK: 1.35,
    legK: 1.02,
    tailK: 1.25,
    eyeK: 0.85,
    beard: true,
    frill: true,
    tatter: 0.5,
    metal: 0.55,
    scale: 56,
    breath: 'fire',
    flap: 0.6,
  })
