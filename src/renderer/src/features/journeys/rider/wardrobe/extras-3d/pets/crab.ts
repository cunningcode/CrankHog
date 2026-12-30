// The crab, scuttling sideways on eight jointed legs.
import { RGB, TAU, add, mix3, noise, ss, type P3 } from './math'
import { crownAt, Rig, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, hide } from './surface'
import type { Pet } from './pet'

export function crab(): Pet {
  const d: Def = { root: [null, 0, 0, 0], body: ['root', 0, 0.1, 0] }
  const LEG = [0, 1, 2, 3].flatMap((i) =>
    [1, -1].map((s) => ({
      s,
      i,
      n: `${s > 0 ? 'l' : 'r'}${i}`,
      a: [s * 0.095, 0.092, 0.035 - i * 0.033] as P3,
      b: [s * (0.17 + [0, 0.012, 0.012, 0][i]!), 0.14, 0.075 - i * 0.052] as P3,
      c: [s * (0.235 + [0, 0.012, 0.012, 0][i]!), 0.075, 0.09 - i * 0.063] as P3,
      e: [s * (0.262 + [0, 0.012, 0.012, 0][i]!), 0.004, 0.095 - i * 0.068] as P3,
    })),
  )
  for (const l of LEG) {
    d['a' + l.n] = ['body', ...l.a]
    d['b' + l.n] = ['a' + l.n, ...l.b]
    d['c' + l.n] = ['b' + l.n, ...l.c]
  }
  const CL = [
    { s: 1, q: 'l', k: 1.18 },
    { s: -1, q: 'r', k: 0.92 },
  ]
  for (const c of CL) {
    d['ca' + c.q] = ['body', c.s * 0.085, 0.095, 0.07]
    d['cb' + c.q] = ['ca' + c.q, c.s * 0.165, 0.105, 0.115]
    d['cc' + c.q] = ['cb' + c.q, c.s * 0.16, 0.13, 0.17]
    d['cd' + c.q] = ['cc' + c.q, c.s * 0.155 + c.s * 0.012, 0.168, 0.205]
    d['ey' + c.q] = ['body', c.s * 0.034, 0.125, 0.085]
  }
  const rig = new Rig(d),
    red = '#c92a1f',
    S = new Sculpt(0.012, red, 'body')
  S.ell([0, 0.108, 0], [0.142, 0.046, 0.1], { k: 0.02 })
  S.ell([0, 0.118, -0.012], [0.11, 0.046, 0.078], { k: 0.03 })
  S.ell([0, 0.092, 0.0], [0.118, 0.04, 0.085], { k: 0.012, col: '#ecc79a' })
  for (const s of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const a = 0.35 + i * 0.27
      const e: P3 = [s * Math.sin(a) * 0.139, 0.111, Math.cos(a) * 0.097]
      S.cone(e, [e[0] * 1.13, 0.114, e[2] * 1.12 + 0.006], 0.0105, 0.0025, { k: 0.008 })
    }
    for (const [x, z, r] of [
      [0.045, 0.03, 0.026],
      [0.07, -0.015, 0.024],
      [0.035, -0.045, 0.024],
    ] as const)
      S.ell([s * x, 0.15, z], [r, 0.014, r], { k: 0.014 })
    S.ell([s * 0.034, 0.128, 0.083], [0.016, 0.012, 0.014], { k: 0.01 })
  }
  for (let i = -2; i <= 2; i++) S.ell([i * 0.013, 0.1, 0.094], [0.0062, 0.013, 0.008], { k: 0.003, col: '#e9b184' })
  const cream = RGB('#f0cfa4'),
    dark = RGB('#7a0f10'),
    org = RGB('#ea6a35')
  const paint = (p: P3, n: P3, c: P3): P3 => {
    const m = noise(p[0] * 45, p[1] * 45, p[2] * 45),
      f = noise(p[0] * 150, p[1] * 150, p[2] * 150)
    let q = mix3(c, dark, 0.55 * ss(0.5, 0.75, m) * ss(-0.1, 0.6, n[1]))
    q = mix3(q, org, 0.5 * ss(0.3, -0.4, n[1]))
    q = mix3(q, cream, 0.75 * ss(-0.35, -0.75, n[1]))
    return mix3(q, cream, 0.45 * ss(0.72, 0.8, f) * ss(0.2, 0.7, n[1]))
  }
  for (const l of LEG) {
    const o = { k: 0.005 }
    S.cone(l.a, l.b, 0.0165, 0.0165, { ...o, bone: 'a' + l.n, k: 0.008 })
    S.belly(l.a, add(l.b, [0, 0.008, 0]), 0.011, 0.024, [0, 0, 1], { ...o, bone: 'a' + l.n })
    S.cone(l.b, l.c, 0.0135, 0.0105, { ...o, bone: 'b' + l.n, k: 0.003 })
    S.cone(l.c, l.e, 0.0105, 0.002, { ...o, bone: 'c' + l.n, k: 0.003 })
  }
  for (const c of CL) {
    const s = c.s,
      K = c.k,
      W = [s * 0.16, 0.13, 0.17] as P3,
      at = (x: number, y: number, z: number): P3 => [W[0] + s * x * K, W[1] + y * K, W[2] + z * K]
    S.cone([s * 0.085, 0.095, 0.07], [s * 0.165, 0.105, 0.115], 0.018, 0.022, { bone: 'ca' + c.q, k: 0.006 })
    S.cone([s * 0.165, 0.105, 0.115], W, 0.021, 0.018, { bone: 'cb' + c.q, k: 0.004 })
    S.ell(at(0.003, 0.028, 0.03), [0.03 * K, 0.043 * K, 0.044 * K], { bone: 'cc' + c.q, k: 0.006, rot: [-0.5, 0, 0] })
    S.ell(at(-0.002, 0.03, 0.03), [0.034 * K, 0.03 * K, 0.034 * K], { bone: 'cc' + c.q, k: 0.012 })
    S.chain([at(-0.008, 0.045, 0.055), at(-0.03, 0.075, 0.09), at(-0.036, 0.112, 0.092)], [0.02 * K, 0.0135 * K, 0.003], {
      bone: 'cc' + c.q,
      k: 0.008,
    })
    S.chain([at(0.012, 0.055, 0.045), at(0.034, 0.09, 0.06), at(0.012, 0.128, 0.082)], [0.019 * K, 0.0145 * K, 0.003], { bone: 'cd' + c.q, k: 0.003 })
    for (let i = 0; i < 3; i++) {
      S.ell(at(-0.022 - i * 0.004, 0.078 + i * 0.011, 0.082 + i * 0.002), 0.0052 * K, { bone: 'cc' + c.q, k: 0.003, col: '#f4dfbd' })
      S.ell(at(0.021 - i * 0.002, 0.083 + i * 0.012, 0.062 + i * 0.005), 0.0052 * K, { bone: 'cd' + c.q, k: 0.003, col: '#f4dfbd' })
    }
    S.cone([s * 0.034, 0.125, 0.085], [s * 0.04, 0.185, 0.095], 0.0085, 0.0065, { bone: 'ey' + c.q, k: 0.006 })
  }
  const tip = (p: P3, n: P3, c: P3): P3 => {
    let q = c[0] > 0.8 && c[2] > 0.3 ? c : paint(p, n, c)
    if (Math.abs(p[0]) > 0.225 && p[1] < 0.04) q = mix3(q, RGB('#2a1210'), ss(0.035, 0.012, p[1]))
    if (p[1] > 0.215 && p[2] > 0.2) q = mix3(q, RGB('#3a1513'), ss(0.225, 0.26, p[1]))
    return q
  }
  rig.skin(
    S.mesh(0.0056, { paint: tip, boneK: 0.0025, ao: 0.03 }),
    hide({ rough: 0.38, clear: 0.6, env: 0.5, bump: 'pits', freq: 170, depth: 0.0005, var: 0.1, rimK: 0.12 }),
  )
  for (const c of CL)
    rig.hang(
      'ey' + c.q,
      eye([c.s * 0.041, 0.194, 0.0965], 0.0145, [c.s * 0.25, 0.1, 1], { iris: '#0c0c10', iris2: '#1c1c26', white: '#0a0a0c', size: 1.1 }),
    )
  return {
    obj: rig.root,
    head: crownAt(rig, 'body', S.top(0, 0.02, 0.4), 0.11),
    update(t) {
      const w = t * 2.6 * TAU,
        B = rig.b('body')
      B.position.y = 0.1 + 0.005 * Math.sin(w * 2)
      B.rotation.set(0.02 * Math.sin(w), 0, 0.03 * Math.sin(w + 1))
      for (const l of LEG) {
        const p = w + (l.i % 2) * Math.PI + (l.s > 0 ? 0 : Math.PI),
          up = Math.max(0, Math.sin(p)),
          sw = Math.cos(p)
        rig.b('a' + l.n).rotation.set(0, l.s * -0.05 * sw, l.s * (0.34 * up + 0.08 * sw))
        rig.b('b' + l.n).rotation.z = l.s * (-0.2 * up - 0.14 * sw)
        rig.b('c' + l.n).rotation.z = l.s * (-0.15 * up + 0.1 * sw)
      }
      for (const c of CL) {
        rig.b('ca' + c.q).rotation.set(-0.12 + 0.08 * Math.sin(w * 0.5 + c.s), 0, c.s * 0.05 * Math.sin(w * 0.5))
        rig.b('cc' + c.q).rotation.set(-0.15 + 0.12 * Math.sin(w * 0.5 + c.s * 1.4), 0, 0)
        rig.b('cd' + c.q).rotation.z = -c.s * (0.12 + 0.2 * Math.max(0, Math.sin(w * 1.0 + c.s * 1.2)))
        rig.b('ey' + c.q).rotation.set(0.08 * Math.sin(w + 1), 0, -c.s * (0.12 + 0.06 * Math.sin(w)))
      }
    },
  }
}
