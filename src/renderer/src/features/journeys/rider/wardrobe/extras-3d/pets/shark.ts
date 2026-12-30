// Tralalero: a sleek shark that swims as it runs, on three jacked legs grown out of its body.
import * as THREE from 'three'
import { RGB, TAU, clamp, lerp, mix3, noise, ss, table, type P3 } from './math'
import { Part } from './part'
import { crownAt, Rig, ik, type Bind } from './rig'
import { Sculpt } from './sculpt'
import { eye, hide, phys } from './surface'
import type { Pet } from './pet'

const BZ = [0.3, 0.17, 0.05, -0.07, -0.18, -0.29, -0.4] // spine joints, nose to tail
const BY = 0.36
const spine = (p: P3): Bind => {
  const z = p[2]
  if (z >= BZ[0]!) return [['s0', 1]]
  for (let i = 0; i < 6; i++)
    if (z >= BZ[i + 1]!) {
      const t = (BZ[i]! - z) / (BZ[i]! - BZ[i + 1]!)
      const q = t * t * (3 - 2 * t)
      return [
        [`s${i}`, 1 - q],
        [`s${i + 1}`, q],
      ]
    }
  return [['s6', 1]]
}
const PLAN = (z: number): [number, number][] => [
  [z - 0.04, 0.007],
  [z - 0.036, 0.0135],
  [z - 0.024, 0.0205],
  [z + 0.02, 0.021],
  [z + 0.062, 0.028],
  [z + 0.08, 0.0245],
  [z + 0.091, 0.016],
  [z + 0.098, 0.006],
]
export function shark(): Pet {
  const HIPS = [
    { n: 'l', x: 0.064, z: 0.085, sp: 's2', side: 1 },
    { n: 'r', x: -0.064, z: 0.085, sp: 's2', side: -1 },
    { n: 'b', x: 0, z: -0.135, sp: 's4', side: 0 },
  ]
  const defs: Record<string, [string | null, number, number, number]> = { root: [null, 0, 0, 0], body: ['root', 0, BY, 0.05] }
  defs.s2 = ['body', 0, BY, BZ[2]!]
  defs.s1 = ['s2', 0, BY, BZ[1]!]
  defs.s0 = ['s1', 0, BY, BZ[0]!]
  for (let i = 3; i < 7; i++) defs[`s${i}`] = [`s${i - 1}`, 0, BY, BZ[i]!]
  defs.jaw = ['s0', 0, BY - 0.03, 0.2]
  const HY = 0.318,
    KY = 0.18,
    AY = 0.05
  for (const h of HIPS) {
    defs['th_' + h.n] = [h.sp, h.x, HY, h.z]
    defs['sh_' + h.n] = ['th_' + h.n, h.x * 1.12, KY, h.z + 0.022]
    defs['ft_' + h.n] = ['sh_' + h.n, h.x * 1.12, AY, h.z - 0.012]
    defs['q_' + h.n] = ['th_' + h.n, h.x, 0.25, h.z + 0.034]
    defs['h_' + h.n] = ['th_' + h.n, h.x, 0.25, h.z - 0.022]
    defs['c_' + h.n] = ['sh_' + h.n, h.x * 1.12, 0.138, h.z - 0.016]
  }
  const rig = new Rig(defs)
  const blue = '#2f6cc4',
    deep = '#173f85',
    white = '#eef3f6'
  const S = new Sculpt(0.022, blue, 's2')
  // the body: a mako's, pointed, deepest a third back, drawn out to a slim tail
  S.loft(
    -0.47,
    0.475,
    [
      [-0.47, BY + 0.012],
      [-0.3, BY + 0.006],
      [0, BY],
      [0.25, BY],
      [0.475, BY + 0.012],
    ],
    [
      [-0.47, 0.012],
      [-0.4, 0.015],
      [-0.28, 0.034],
      [-0.1, 0.069],
      [0.08, 0.083],
      [0.24, 0.069],
      [0.36, 0.044],
      [0.44, 0.02],
      [0.475, 0.004],
    ],
    [
      [-0.47, 0.011],
      [-0.38, 0.016],
      [-0.25, 0.042],
      [-0.05, 0.081],
      [0.1, 0.09],
      [0.25, 0.071],
      [0.37, 0.041],
      [0.44, 0.019],
      [0.475, 0.005],
    ],
    [
      [-0.47, 0.011],
      [-0.38, 0.016],
      [-0.25, 0.038],
      [-0.05, 0.07],
      [0.1, 0.078],
      [0.22, 0.066],
      [0.3, 0.05],
      [0.36, 0.024],
      [0.44, 0.013],
      [0.475, 0.004],
    ],
    { bind: spine },
  )
  S.ell([0, BY + 0.01, -0.4], [0.026, 0.006, 0.055], { bone: 's5', k: 0.012 }) // the keel either side of the tail
  for (const s of [-1, 1]) {
    S.ell([s * 0.048, BY + 0.034, 0.315], [0.014, 0.01, 0.026], { bone: 's0', k: 0.018 }) // brow
    for (let i = 0; i < 5; i++)
      S.ell([s * 0.081, BY + 0.0, 0.207 - i * 0.0185], [0.02, 0.036 - i * 0.002, 0.0042], { cut: true, k: 0.004, col: '#0a1a38', rot: [0.22, 0, 0] })
  }
  // the mouth: a long open grin under the snout, over a jaw of its own
  S.ell([0, BY - 0.052, 0.27], [0.043, 0.017, 0.082], { bone: 'jaw', k: 0.012, rot: [-0.05, 0, 0] })
  S.ell([0, BY - 0.031, 0.318], [0.08, 0.0125, 0.078], { cut: true, k: 0.004, col: '#5e0f1b', rot: [0.1, 0, 0] })
  // the legs: hip muscle melted into the flank, then real thighs, knees and calves
  for (const h of HIPS) {
    const X = h.x,
      Z = h.z,
      s = h.side,
      kx = X * 1.12,
      th = 'th_' + h.n,
      sh = 'sh_' + h.n,
      q = 'q_' + h.n,
      hm = 'h_' + h.n,
      c = 'c_' + h.n
    const out = s || 1
    S.ell([X * 1.02, HY + 0.004, Z - 0.006], [0.043, 0.05, 0.06], {
      k: 0.05,
      bind: () => [
        [h.sp, 0.55],
        [th, 0.45],
      ],
    }) // glute and hip, broad in the body
    S.belly([X * 1.08, HY + 0.012, Z - 0.03], [X * 1.05, 0.235, Z - 0.03], 0.034, 0.033, [1, 0, 0], { k: 0.02, bone: hm })
    S.cone([X, HY, Z], [kx, KY, Z + 0.018], 0.03, 0.021, { bone: th, k: 0.02 })
    for (const m of s ? [s] : [1]) {
      S.belly([X + m * 0.004, HY + 0.012, Z + 0.024], [kx, 0.196, Z + 0.034], 0.0235, 0.027, [1, 0, 0], { k: 0.005, bone: q }) // rectus femoris
      S.belly([X + m * 0.026, HY + 0.006, Z + 0.008], [kx + m * 0.016, 0.197, Z + 0.02], 0.025, 0.031, [1, 0, 0], { k: 0.0045, bone: q }) // vastus lateralis
      S.belly([X - m * 0.018, 0.284, Z + 0.014], [kx - m * 0.0165, 0.186, Z + 0.026], 0.022, 0.027, [1, 0, 0], { k: 0.0045, bone: q }) // the teardrop over the knee
      S.belly([X + m * 0.018, HY - 0.01, Z - 0.022], [kx + m * 0.013, 0.178, Z - 0.004], 0.021, 0.026, [1, 0, 0], { k: 0.0045, bone: hm }) // biceps femoris
      S.belly([X - m * 0.014, HY - 0.01, Z - 0.022], [kx - m * 0.012, 0.176, Z - 0.004], 0.021, 0.026, [1, 0, 0], { k: 0.0045, bone: hm })
      S.belly([X + m * 0.036, HY + 0.028, Z + 0.002], [X + m * 0.03, 0.25, Z + 0.002], 0.012, 0.026, [1, 0, 0], { k: 0.012, bone: th }) // the slab down the outside
      // calves: two heads, the inner lower, and the shin's own muscle
      S.belly([kx + m * 0.012, 0.177, Z - 0.004], [kx + m * 0.008, 0.094, Z - 0.022], 0.022, 0.026, [1, 0, 0], { k: 0.0045, bone: c })
      S.belly([kx - m * 0.013, 0.172, Z - 0.004], [kx - m * 0.007, 0.084, Z - 0.021], 0.0215, 0.026, [1, 0, 0], { k: 0.0045, bone: c })
      S.belly([kx + m * 0.01, 0.166, Z + 0.016], [kx + m * 0.004, 0.078, Z + 0.002], 0.013, 0.014, [1, 0, 0], { k: 0.005, bone: sh })
    }
    S.ell([kx, KY + 0.002, Z + 0.036], [0.0125, 0.0145, 0.009], {
      k: 0.007,
      bind: () => [
        [th, 0.5],
        [sh, 0.5],
      ],
    }) // kneecap
    S.cone([kx, KY, Z + 0.016], [kx, AY + 0.012, Z - 0.01], 0.019, 0.0105, { bone: sh, k: 0.012 })
    S.cone([kx, 0.1, Z - 0.022], [kx, AY + 0.004, Z - 0.021], 0.007, 0.0055, { bone: sh, k: 0.008 }) // achilles
    S.ell([kx, AY + 0.002, Z - 0.008], [0.013, 0.014, 0.016], { bone: 'ft_' + h.n, k: 0.01 })
    // veins
    for (const [a, b, d, bn] of [
      [[X + out * 0.036, 0.297, Z + 0.026], [X + out * 0.04, 0.262, Z + 0.032], [kx + out * 0.026, 0.222, Z + 0.036], q],
      [[kx + out * 0.022, 0.16, Z - 0.022], [kx + out * 0.024, 0.13, Z - 0.026], [kx + out * 0.016, 0.1, Z - 0.026], c],
    ] as [P3, P3, P3, string][])
      S.chain([a, b, d], [0.0042, 0.0042, 0.003], { bone: bn, k: 0.0045 })
  }
  const W = RGB(white),
    D = RGB(deep),
    M = RGB(blue)
  const paint = (p: P3, n: P3, c: P3): P3 => {
    const [x, y, z] = p
    const leg = y < 0.3 && Math.abs(z - 0.42) > 0.14 ? ss(0.305, 0.285, y) : 0
    {
      const e = Math.hypot(x / 0.08, (y - (BY - 0.031) + (z - 0.318) * 0.1) / 0.0125, (z - 0.318) / 0.078)
      if (e < 1.13) return mix3(RGB('#8a1826'), RGB('#3a0710'), ss(0.03, 0.0, Math.abs(x)) * ss(0.33, 0.26, z))
    }
    const line = BY - 0.012 + 0.01 * Math.sin(z * 26) + 0.006 * (noise(x * 40, y * 40, z * 40) - 0.5) + (z > 0.3 ? (z - 0.3) * 0.06 : 0)
    const hip = HIPS.reduce(
      (m, h) => Math.max(m, ss(0.085, 0.045, Math.abs(z - h.z)) * (h.side ? ss(0.028, 0.05, x * h.side) : ss(0.022, 0.04, Math.abs(x)))),
      0,
    )
    const bel = (1 - hip) * ss(line + 0.004, line - 0.007, y) * (1 - leg)
    const cutc = c[2] < 0.35 ? 1 : 0
    let q = mix3(M, D, ss(BY + 0.01, BY + 0.085, y) * 0.85)
    q = mix3(q, D, 0.35 * ss(0.55, 0.75, noise(x * 22, y * 22, z * 14)))
    q = mix3(q, mix3(M, RGB('#5b93df'), 0.5), leg * 0.5)
    q = mix3(q, D, leg * 0.45 * ss(0.2, 0.09, y))
    q = mix3(q, W, bel)
    return cutc ? mix3(q, c, 0.85) : q
  }
  const body = S.mesh(0.0058, { paint, boneK: 0.007, colK: 0.002, ao: 0.04 })
  // fins
  const fc = (s: number, c: number): P3 => mix3(mix3(M, D, 0.45 + 0.4 * s), RGB('#0f2c60'), ss(0.8, 1, s) * 0.6 + 0.2 * c)
  const fins = new Part()
  fins.fin(
    [
      { le: [0, BY + 0.055, 0.105], te: [0, BY + 0.06, -0.035], t: 0.0125 },
      { le: [0, BY + 0.115, 0.055], te: [0, BY + 0.105, -0.03], t: 0.0075 },
      { le: [0, BY + 0.165, -0.0], te: [0, BY + 0.155, -0.042], t: 0.0045 },
      { le: [0, BY + 0.19, -0.04], te: [0, BY + 0.187, -0.062], t: 0.002 },
    ],
    [1, 0, 0],
    fc,
    spine,
  )
  fins.fin(
    [
      { le: [0, BY + 0.022, -0.25], te: [0, BY + 0.024, -0.3], t: 0.005 },
      { le: [0, BY + 0.052, -0.283], te: [0, BY + 0.048, -0.318], t: 0.002 },
    ],
    [1, 0, 0],
    fc,
    spine,
    6,
    10,
  )
  fins.fin(
    [
      { le: [0, BY + 0.006, -0.39], te: [0, BY + 0.012, -0.468], t: 0.009 },
      { le: [0, BY + 0.07, -0.45], te: [0, BY + 0.062, -0.5], t: 0.006 },
      { le: [0, BY + 0.135, -0.515], te: [0, BY + 0.125, -0.545], t: 0.004 },
      { le: [0, BY + 0.178, -0.565], te: [0, BY + 0.174, -0.578], t: 0.0015 },
    ],
    [1, 0, 0],
    fc,
    's6',
  )
  fins.fin(
    [
      { le: [0, BY + 0.014, -0.39], te: [0, BY + 0.01, -0.468], t: 0.009 },
      { le: [0, BY - 0.045, -0.435], te: [0, BY - 0.04, -0.485], t: 0.005 },
      { le: [0, BY - 0.095, -0.478], te: [0, BY - 0.093, -0.505], t: 0.003 },
      { le: [0, BY - 0.118, -0.507], te: [0, BY - 0.117, -0.516], t: 0.0015 },
    ],
    [1, 0, 0],
    fc,
    's6',
  )
  for (const s of [-1, 1])
    fins.fin(
      [
        { le: [s * 0.06, BY - 0.025, 0.215], te: [s * 0.062, BY - 0.022, 0.135], t: 0.01 },
        { le: [s * 0.118, BY - 0.05, 0.178], te: [s * 0.112, BY - 0.045, 0.115], t: 0.006 },
        { le: [s * 0.172, BY - 0.076, 0.12], te: [s * 0.162, BY - 0.07, 0.078], t: 0.004 },
        { le: [s * 0.2, BY - 0.09, 0.066], te: [s * 0.196, BY - 0.088, 0.052], t: 0.0015 },
      ],
      [s * 0.4, 0.92, 0],
      fc,
      's1',
    )
  const skin = hide({ rough: 0.42, clear: 0.3, env: 0.32, bump: 'skin', freq: 130, depth: 0.00045, var: 0.07, rimK: 0.12 })
  rig.skin(body, skin)
  rig.skin(fins, hide({ rough: 0.42, clear: 0.3, env: 0.32, bump: 'skin', freq: 130, depth: 0.0004, var: 0.07, rimK: 0.12, two: true }))
  for (const s of [-1, 1])
    rig.hang(
      's0',
      eye([s * 0.0465, BY + 0.021, 0.322], 0.0135, [s, 0.12, 0.35], { iris: '#12151c', iris2: '#2b3442', white: '#0b0d12', size: 0.9, ps: 0.7 }),
    )
  // teeth, set along the lips wherever the lips are
  const tm = phys('#fbfaf3', { roughness: 0.25, clearcoat: 0.6 })
  for (let row = 0; row < 2; row++)
    for (let i = -9; i <= 9; i++) {
      const a = i * 0.19 + (row ? 0.09 : 0),
        y = BY - (row ? 0.0475 : 0.0155),
        dx = Math.sin(a),
        dz = Math.cos(a) * (row ? 1 : 1.0)
      let r = 0.012
      const zc = 0.268
      while (r < 0.12 && S.d(dx * r, y, zc + dz * r) < -0.0028) r += 0.001
      if (r > 0.1) r = 0.086
      const h = (row ? 0.0135 : 0.0175) * (1 - (0.35 * Math.abs(i)) / 9),
        o = new THREE.Mesh(new THREE.ConeGeometry(0.0058, h, 4), tm)
      o.position.set(dx * r, y + (row ? h * 0.42 : -h * 0.42 - 0.003), zc + dz * r)
      o.rotation.set(row ? 0 : Math.PI, a, 0)
      o.scale.set(1, 1, 0.55)
      rig.hang(row ? 'jaw' : 's0', o)
    }
  // trainers: a moulded sole, a knitted upper, a collar and laces
  for (const h of HIPS) {
    const kx = h.x * 1.12,
      z = h.z - 0.012,
      ft = 'ft_' + h.n
    const U = new Sculpt(0.012, '#1d56d6', ft)
    U.loft(
      z - 0.03,
      z + 0.088,
      [
        [z - 0.03, 0.022],
        [z + 0.088, 0.019],
      ],
      [
        [z - 0.03, 0.012],
        [z - 0.018, 0.0205],
        [z + 0.03, 0.023],
        [z + 0.062, 0.0265],
        [z + 0.082, 0.019],
        [z + 0.088, 0.008],
      ],
      [
        [z - 0.03, 0.022],
        [z - 0.01, 0.04],
        [z + 0.018, 0.037],
        [z + 0.045, 0.022],
        [z + 0.075, 0.013],
        [z + 0.088, 0.005],
      ],
      [
        [z - 0.03, 0.01],
        [z + 0.088, 0.008],
      ],
      { sq: 2.4 },
    )
    for (const p of U.prims) {
      const f = p.f
      p.f = (x, y, zz) => f(x - kx, y, zz)
      p.c = [kx, p.c[1], p.c[2]]
    }
    U.cone([kx, 0.052, z - 0.002], [kx, 0.066, z - 0.004], 0.0195, 0.0205, { k: 0.008 })
    U.ell([kx, 0.078, z - 0.003], [0.0155, 0.014, 0.0165], { cut: true, k: 0.004, col: '#0f2a66' })
    const up = U.mesh(0.0042, {
      ao: 0.02,
      crease: 0.4,
      paint: (p, n, c) => (p[2] > z + 0.066 ? mix3(c, RGB('#eef2f8'), 0.0) : p[1] < 0.03 && p[2] < z - 0.006 ? RGB('#f4f6fa') : c),
    })
    const So = new Sculpt(0.004, '#f6f7fa', ft)
    const plan = table(PLAN(z))
    const sole = (grow: number, y: number, hh: number, col: string) =>
      So.add(
        (x, yy, zz) => {
          const w = plan(zz) + grow
          const rise = ss(z + 0.055, z + 0.1, zz) * 0.01,
            dy = Math.abs(yy - y - rise) - hh,
            sl = (plan(zz + 0.002) - plan(zz - 0.002)) / 0.004,
            dx = (Math.abs(x - kx) - w) / Math.sqrt(1 + sl * sl)
          const ez = Math.max(z - 0.04 - zz, zz - z - 0.098)
          const m = Math.max(dx, ez)
          return Math.min(Math.max(m, dy), 0) + Math.hypot(Math.max(m, 0), Math.max(dy, 0)) - 0.0025
        },
        [kx, y, z + 0.03],
        0.08,
        { col },
      )
    sole(0, 0.0155, 0.0075, '#f6f7fa')
    sole(0.0005, 0.0045, 0.0022, '#e4573d')
    rig.skin(up, hide({ rough: 0.8, bump: 'pits', freq: 420, depth: 0.0002, var: 0.1, env: 0.2 }))
    rig.skin(So.mesh(0.004, { ao: 0.02, crease: 0 }), hide({ rough: 0.55, env: 0.3, bump: 'none' }))
    const L = new Part()
    for (let i = 0; i < 5; i++) {
      const zz = z + 0.02 + i * 0.0095,
        yy = 0.0605 - i * 0.0052
      L.tube(
        [
          [kx - 0.015, yy - 0.006, zz],
          [kx, yy + 0.0015, zz + 0.003],
          [kx + 0.015, yy - 0.006, zz],
        ],
        () => 0.0021,
        () => [0.92, 0.94, 0.97],
        ft,
        { seg: 8, radial: 5 },
      )
    }
    rig.skin(L, hide({ rough: 0.8 }))
  }
  const PH = { l: 0, r: 0.5, b: 0.27 } as Record<string, number>
  return {
    obj: rig.root,
    head: crownAt(rig, 's0', S.top(0, 0.27, 1), 0.1),
    update(t) {
      const F = 2.1,
        w = t * F * TAU
      // swims from the nose to the tail, the bend travelling back and growing
      const amp = [0, 0, 0, 0.13, 0.2, 0.27, 0.34]
      for (let i = 3; i < 7; i++) rig.b(`s${i}`).rotation.y = amp[i]! * Math.sin(w - i * 0.85)
      rig.b('jaw').rotation.x = 0.06 + 0.05 * Math.sin(w * 2)
      rig.b('s1').rotation.y = -0.12 * Math.sin(w - 1.2)
      rig.b('s0').rotation.y = -0.13 * Math.sin(w - 0.5)
      const B = rig.b('body')
      B.rotation.set(0.05 * Math.sin(w * 2 + 1), 0.13 * Math.sin(w - 2.0), 0.09 * Math.sin(w - 1.4))
      B.position.y = BY + 0.012 + 0.011 * Math.sin(w * 2 + 0.6)
      B.position.x = 0.012 * Math.sin(w - 0.4)
      for (const h of HIPS) {
        const u = (((t * F + PH[h.n]!) % 1) + 1) % 1
        const st = 0.4
        let y: number, z: number, pitch: number
        if (u < st) {
          const q = u / st
          z = lerp(0.105, -0.125, q)
          pitch = q < 0.2 ? lerp(-0.25, 0, q / 0.2) : ss(0.55, 1, q) * 0.75
          y = AY + ss(0.55, 1, q) * 0.028
        } else {
          const q = (u - st) / (1 - st),
            e = q * q * (3 - 2 * q)
          z = lerp(-0.125, 0.105, e)
          y = AY + 0.028 * (1 - q) + 0.105 * Math.sin(Math.PI * Math.pow(q, 0.8))
          pitch = lerp(1.15, -0.25, ss(0.1, 0.95, q))
        }
        const dy = B.position.y - BY
        ik(rig, 'th_' + h.n, 'sh_' + h.n, 'ft_' + h.n, { y: y - dy, z: h.z + z }, pitch)
        const push = u < st ? Math.sin(Math.PI * clamp(u / st)) : 0,
          pull = u >= st ? Math.sin(Math.PI * clamp((u - st) / 0.4)) : 0
        rig.b('q_' + h.n).scale.set(1 + 0.16 * push, 1, 1 + 0.32 * push)
        rig.b('h_' + h.n).scale.set(1 + 0.1 * pull, 1, 1 + 0.28 * pull)
        const cf = u < st ? ss(0.2, 0.9, u / st) : 0
        rig.b('c_' + h.n).scale.set(1 + 0.18 * cf, 1, 1 + 0.32 * cf)
      }
    },
  }
}
