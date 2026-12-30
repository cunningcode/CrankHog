// The phoenix, feathered in embers, its tail trailing fire.
import { lite } from './mould'
import * as THREE from 'three'
import { Particles } from '../kit'
import { RGB, TAU, add, clamp, lerp, mix3, rng, ss, type P3 } from './math'
import { Part } from './part'
import { plume, puffTex, sizeOf } from './plume'
import { crownAt, Rig, type Bind, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, hide } from './surface'
import type { Pet } from './pet'

export function phoenix(): Pet {
  const d: Def = {
    root: [null, 0, 0, 0],
    body: ['root', 0, 0, 0],
    n0: ['body', 0, 0.045, 0.13],
    n1: ['n0', 0, 0.12, 0.19],
    head: ['n1', 0, 0.19, 0.225],
  }
  for (let i = 0; i < 6; i++) d['t' + i] = [i ? 't' + (i - 1) : 'body', 0, 0.01, -0.2 - i * 0.16]
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    d['w0' + q] = ['body', s * 0.055, 0.05, 0.07]
    d['w1' + q] = ['w0' + q, s * 0.24, 0.07, 0.12]
    d['w2' + q] = ['w1' + q, s * 0.45, 0.07, 0.1]
  }
  const rig = new Rig(d),
    S = new Sculpt(0.05, '#e8541a', 'body')
  S.loft(
    -0.25,
    0.19,
    [
      [-0.25, 0.012],
      [0.19, 0.03],
    ],
    [
      [-0.25, 0.02],
      [-0.1, 0.066],
      [0.06, 0.084],
      [0.19, 0.045],
    ],
    [
      [-0.25, 0.018],
      [0, 0.066],
      [0.19, 0.045],
    ],
    [
      [-0.25, 0.02],
      [0.02, 0.088],
      [0.19, 0.05],
    ],
  )
  S.chain(
    [
      [0, 0.045, 0.13],
      [0, 0.12, 0.19],
      [0, 0.19, 0.225],
    ],
    [0.055, 0.037, 0.032],
    {},
    ['n0', 'n1'],
  )
  S.ell([0, 0.198, 0.235], [0.035, 0.035, 0.045], { bone: 'head', k: 0.02 })
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    S.cone([s * 0.055, 0.05, 0.07], [s * 0.24, 0.07, 0.12], 0.028, 0.014, { bone: 'w0' + q, k: 0.03 })
    S.cone([s * 0.24, 0.07, 0.12], [s * 0.45, 0.07, 0.1], 0.014, 0.009, { bone: 'w1' + q, k: 0.01 })
    S.cone([s * 0.45, 0.07, 0.1], [s * 0.54, 0.068, 0.06], 0.009, 0.004, { bone: 'w2' + q, k: 0.01 })
  }
  const c0 = RGB('#8f1408'),
    c1 = RGB('#e23c0c'),
    c2 = RGB('#ff8a12'),
    c3 = RGB('#ffd23a'),
    c4 = RGB('#fff3b0')
  const body = S.mesh(0.0088, { ao: 0.04, boneK: 0.012, paint: (p) => mix3(mix3(c1, c2, ss(-0.02, -0.08, p[1])), p[1] > 0.12 ? c2 : c0, 0.4) })
  rig.skin(body, hide({ rough: 0.7 }))
  const F = new Part()
  F.strewn = lite()
  body.scatter(1700, 5, (p, n, _c, b, r, ao) => {
    if (p[2] > 0.262) return
    const hd = ss(0.08, 0.19, p[1]) * ss(0.12, 0.17, p[2])
    const dir: P3 = mix3([0, 0, -1], [0, -0.9, -0.5], hd)
    const k = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2]
    for (let a = 0; a < 3; a++) dir[a]! -= n[a]! * k
    const wg = Math.abs(p[0]) > 0.1,
      l = lerp(0.06, 0.03, hd) * (wg ? 0.9 : 1) * (0.8 + 0.4 * r()),
      bl = ss(0.0, -0.08, p[1])
    const a = mix3(mix3(c0, c1, 0.5 + 0.5 * r()), c2, bl * 0.7 + hd * 0.4),
      e = mix3(mix3(c1, c2, 0.5), c3, 0.1 + 0.4 * r() + bl * 0.35)
    F.feather(p, dir, n, l, l * 0.34, a, e, b, { lift: 0.14, segs: 8, tip: 0.42, ao: lerp(0.6, 1, ao) })
  })
  F.strewn = false
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    const up: P3 = [0, 1, 0]
    for (let i = 0; i < 11; i++) {
      const u = i / 10,
        a = lerp(1.38, 0.22, u),
        rt: P3 = mix3([s * 0.54, 0.068, 0.06], [s * 0.43, 0.066, 0.09], u),
        l = lerp(0.46, 0.4, u) * (1 - 0.18 * ss(0.12, 0, u))
      F.feather(rt, [s * Math.sin(a), 0, -Math.cos(a)], up, l, 0.026, mix3(c0, c1, 0.4), mix3(c2, c3, i % 2 ? 0.7 : 0.25), [['w2' + q, 1]], {
        segs: 9,
        tip: 0.72,
        curl: 0.12,
        lift: 0,
        sweep: -s * 0.09,
      })
    }
    for (let i = 0; i < 15; i++) {
      const u = i / 14,
        x = lerp(0.42, 0.075, u),
        rt: P3 = [s * x, 0.063, lerp(0.095, 0.05, u)],
        a = lerp(0.2, -0.03, u)
      F.feather(
        rt,
        [s * Math.sin(a), 0, -Math.cos(a)],
        up,
        lerp(0.37, 0.25, u),
        0.0245,
        mix3(c0, c1, 0.7),
        mix3(c2, c3, i % 2 ? 0.1 : 0.6),
        x > 0.24 ? [['w1' + q, 1]] : [['w0' + q, 1]],
        { segs: 7, tip: 0.8, curl: 0.05, lift: 0, sweep: -s * 0.04 },
      )
    }
    for (const [row, len, n, y] of [
      [0, 0.2, 24, 0.012],
      [1, 0.125, 28, 0.02],
      [2, 0.07, 32, 0.024],
    ] as const)
      for (const f of [1, -1])
        for (let i = 0; i < n; i++) {
          const u = i / (n - 1),
            x = lerp(0.55, 0.07, u),
            z = x > 0.45 ? lerp(0.1, 0.055, (x - 0.45) / 0.1) : x > 0.24 ? lerp(0.12, 0.1, (x - 0.24) / 0.21) : lerp(0.075, 0.12, (x - 0.07) / 0.17),
            a = lerp(1.0, 0, ss(0.02, 0.35, u))
          F.feather(
            [s * x, 0.066 + f * y * 0.55, z + 0.004 * row],
            [s * Math.sin(a), 0, -Math.cos(a)],
            [0, f, 0],
            len * (0.9 + (0.2 * ((i * 7) % 5)) / 5),
            len * 0.115,
            c0,
            row === 2 ? mix3(c1, c2, (i % 3) * 0.25) : row === 1 ? mix3(c1, c2, 0.35 + (i % 3) * 0.25) : mix3(c2, c3, (i % 3) * 0.3),
            x > 0.45 ? [['w2' + q, 1]] : x > 0.24 ? [['w1' + q, 1]] : [['w0' + q, 1]],
            { segs: 8, tip: 0.45, lift: 0.03, curl: -0.03 },
          )
        }
  }
  // the tail: long ribbons with a flame eye at each end
  const tb = (p: P3): Bind => {
    const u = clamp((-0.2 - p[2]) / 0.16, 0, 4.999),
      i = Math.floor(u)
    return [
      ['t' + i, 1 - (u - i)],
      ['t' + (i + 1), u - i],
    ]
  }
  for (let i = -3; i <= 3; i++) {
    const L = 0.98 - Math.abs(i) * 0.12,
      sp = i * 0.055
    const P = (v: number): P3 => [sp * v * 1.6 + i * 0.008, 0.015 - 0.1 * v * v + 0.02 * Math.abs(i) * v, -0.2 - L * v]
    F.tube(
      [P(0), P(0.3), P(0.6), P(1)],
      (u) => lerp(0.0042, 0.0014, u),
      (u) => mix3(c1, c3, u),
      tb,
      { seg: 24, radial: 5 },
    )
    for (let k = 0; k < 30; k++) {
      const v = k / 30,
        at = P(v),
        e = ss(0.72, 0.9, v),
        l = lerp(0.07, 0.036, v) + 0.075 * e
      for (const s of [1, -1])
        F.feather(
          at,
          [s * (0.6 + 0.35 * e), 0.05, -1],
          [0, 1, 0.1],
          l,
          l * 0.27,
          mix3(c0, c1, 0.4 + 0.6 * v),
          e > 0.4 ? c4 : mix3(c1, c3, 0.25 + 0.6 * v),
          tb(at),
          { segs: 3, curl: 0.1, lift: 0.05 },
        )
    }
    const en = P(1)
    for (let k = -3; k <= 3; k++)
      F.feather(add(en, [0, 0, 0.03]), [k * 0.32, 0.04, -1], [0, 1, 0], 0.13 - Math.abs(k) * 0.014, 0.019, c1, c4, tb(en), { segs: 5, curl: 0.1 })
  }
  for (let i = 0; i < 7; i++)
    F.feather(
      [0, 0.226 - Math.abs(i - 3) * 0.001, 0.228 - i * 0.004],
      [(i - 3) * 0.13, 0.75 - i * 0.05, -0.75],
      [0, 0.6, 1],
      0.12 - Math.abs(i - 2) * 0.012,
      0.0095,
      c1,
      c4,
      [['head', 1]],
      { segs: 6, curl: -0.25 },
    )
  rig.skin(
    F,
    hide({
      rough: 0.55,
      env: 0.25,
      bump: 'barbs',
      freq: 45,
      depth: 0.00015,
      var: 0.03,
      two: true,
      glow: 0.34,
      through: 0.55,
      rim: '#ffd27a',
      rimK: 0.2,
    }),
  )
  const K = new Sculpt(0.006, '#e9b23a', 'head')
  K.cone([0, 0.2, 0.265], [0, 0.192, 0.302], 0.0155, 0.0085)
  K.cone([0, 0.192, 0.302], [0, 0.177, 0.312], 0.008, 0.0015)
  K.cone([0, 0.188, 0.262], [0, 0.183, 0.294], 0.011, 0.004, { k: 0.002 })
  rig.skin(K.mesh(0.0034), hide({ rough: 0.28, clear: 0.7, metal: 0.3, env: 0.6 }))
  for (const s of [1, -1])
    rig.hang(
      'head',
      eye([s * 0.0275, 0.209, 0.2555], 0.0088, [s, 0.12, 0.5], { iris: '#ffdb3a', iris2: '#fff6b0', size: 0.95, ps: 0.5, white: '#4a0f06' }),
    )
  const L = new Sculpt(0.006, '#c98a22', 'body')
  for (const s of [1, -1]) {
    L.chain(
      [
        [s * 0.035, -0.06, -0.06],
        [s * 0.037, -0.095, -0.12],
        [s * 0.037, -0.09, -0.19],
      ],
      [0.016, 0.009, 0.007],
    )
    for (const e of [-1, 0, 1]) L.cone([s * 0.037, -0.09, -0.19], [s * 0.037 + e * 0.012, -0.1, -0.225], 0.0055, 0.002)
  }
  rig.skin(L.mesh(0.005), hide({ rough: 0.4, clear: 0.3, bump: 'scales', freq: 90, depth: 0.0006 }))
  const em = plume({ n: 54, at: [0, -0.08, -0.95], dir: [0, 0.03, -1], len: 1.0, r0: 0.07, r1: 0.05, kind: 'fire', rate: 0.9 }),
    sk = new Particles(34, true, puffTex()),
    R = rng(6),
    kk = Array.from({ length: 34 }, () => [R(), R(), R()] as const)
  const out = new THREE.Group()
  rig.hang('t5', em.obj)
  out.add(rig.root, sk.obj)
  out.scale.setScalar(1.25)
  return {
    obj: out,
    head: crownAt(rig, 'head', S.top(0, 0.235, 0.5), 0.085),
    update(t, embers = 1) {
      const w = t * 1.15 * TAU,
        B = rig.b('body')
      B.position.y = -0.035 * Math.sin(w)
      B.rotation.set(-0.05, 0, 0.06 * Math.sin(t))
      rig.b('n0').rotation.x = 0.08 * Math.sin(w)
      rig.b('n1').rotation.x = -0.12 * Math.sin(w)
      rig.b('head').rotation.set(0.05 * Math.sin(w), 0.15 * Math.sin(t * 1.2), 0)
      for (let i = 0; i < 6; i++) rig.b('t' + i).rotation.set(0.1 * Math.sin(w - 0.8 - i * 0.7), 0.07 * Math.sin(t * 2.1 - i * 0.7), 0)
      for (const s of [1, -1]) {
        const q = s > 0 ? 'l' : 'r'
        rig.b('w0' + q).rotation.set(0.14 * Math.cos(w), 0, s * (0.26 + 0.52 * Math.sin(w)))
        rig.b('w1' + q).rotation.z = s * (-0.06 + 0.32 * Math.sin(w - 0.8))
        rig.b('w2' + q).rotation.z = s * (0.04 + 0.34 * Math.sin(w - 1.4))
      }
      em.update(t, embers * 0.75)
      sk.obj.visible = embers > 0
      const big = sizeOf(sk.obj)
      kk.forEach((k, i) => {
        const u = (k[0] + t * 0.5) % 1
        sk.set(
          i,
          (k[1] - 0.5) * 0.75 * (0.4 + u),
          (k[2] - 0.5) * 0.3 + 0.12 * u,
          -u * 1.4,
          '#ffcf5a',
          Math.sin(u * Math.PI) * embers,
          0.027 * big * (1 - u * 0.5),
        )
      })
      sk.done()
    },
  }
}
