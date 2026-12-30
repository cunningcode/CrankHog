// The dachshund: a long body in short fur, ears that flop as it runs.
import * as THREE from 'three'
import { RGB, TAU, lerp, mix3, noise, ss, type P3 } from './math'
import { Part } from './part'
import { crownAt, Rig, ik, type Bind, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, fur, hide, phys } from './surface'
import type { Pet } from './pet'

export function dog(): Pet {
  const d: Def = {
    root: [null, 0, 0, 0],
    hip: ['root', 0, 0.175, -0.1],
    mid: ['hip', 0, 0.18, 0],
    chest: ['mid', 0, 0.178, 0.1],
    neck: ['chest', 0, 0.205, 0.155],
    head: ['neck', 0, 0.285, 0.215],
    jaw: ['head', 0, 0.272, 0.25],
    t0: ['hip', 0, 0.2, -0.205],
    t1: ['t0', 0, 0.232, -0.26],
    t2: ['t1', 0, 0.275, -0.3],
  }
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    d['e0' + q] = ['head', s * 0.036, 0.318, 0.208]
    d['e1' + q] = ['e0' + q, s * 0.055, 0.28, 0.203]
    d['fa' + q] = ['chest', s * 0.043, 0.145, 0.115]
    d['fb' + q] = ['fa' + q, s * 0.046, 0.082, 0.094]
    d['fc' + q] = ['fb' + q, s * 0.046, 0.022, 0.112]
    d['ba' + q] = ['hip', s * 0.042, 0.15, -0.15]
    d['bb' + q] = ['ba' + q, s * 0.046, 0.082, -0.128]
    d['bc' + q] = ['bb' + q, s * 0.046, 0.022, -0.168]
  }
  const rig = new Rig(d),
    B = '#8a3f17',
    S = new Sculpt(0.03, B)
  const sp = (p: P3): Bind => {
    const z = p[2]
    const a = ss(-0.08, 0.02, z),
      b = ss(0.02, 0.12, z)
    return [
      ['hip', 1 - a],
      ['mid', a * (1 - b)],
      ['chest', b],
    ]
  }
  S.loft(
    -0.225,
    0.19,
    [
      [-0.225, 0.18],
      [0, 0.182],
      [0.19, 0.172],
    ],
    [
      [-0.225, 0.014],
      [-0.19, 0.046],
      [-0.08, 0.052],
      [0.06, 0.06],
      [0.14, 0.058],
      [0.19, 0.022],
    ],
    [
      [-0.225, 0.014],
      [-0.19, 0.043],
      [0, 0.046],
      [0.13, 0.052],
      [0.19, 0.025],
    ],
    [
      [-0.225, 0.012],
      [-0.19, 0.042],
      [-0.08, 0.045],
      [0.06, 0.064],
      [0.14, 0.066],
      [0.19, 0.025],
    ],
    { bind: sp },
  )
  S.cone([0, 0.2, 0.14], [0, 0.283, 0.205], 0.047, 0.036, { bone: 'neck' })
  S.ell([0, 0.3, 0.222], [0.043, 0.04, 0.052], { bone: 'head', k: 0.02 })
  S.cone([0, 0.293, 0.25], [0, 0.279, 0.345], 0.026, 0.0155, { bone: 'head', k: 0.02 })
  S.ell([0, 0.292, 0.348], [0.013, 0.01, 0.012], { bone: 'head', k: 0.008 })
  for (const s of [1, -1]) {
    S.ell([s * 0.0135, 0.274, 0.315], [0.011, 0.013, 0.034], { bone: 'head', k: 0.01 })
    S.ell([s * 0.021, 0.317, 0.256], [0.012, 0.008, 0.013], { bone: 'head', k: 0.012 })
  }
  S.cone([0, 0.268, 0.25], [0, 0.257, 0.327], 0.018, 0.0095, { bone: 'jaw', k: 0.005 })
  S.chain(
    [
      [0, 0.2, -0.205],
      [0, 0.232, -0.26],
      [0, 0.275, -0.3],
      [0, 0.325, -0.315],
    ],
    [0.017, 0.012, 0.0085, 0.0035],
    { k: 0.014 },
    ['t0', 't1', 't2'],
  )
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    S.ell([s * 0.045, 0.152, 0.112], [0.023, 0.045, 0.036], { bone: 'fa' + q, k: 0.028 })
    S.cone([s * 0.044, 0.14, 0.112], [s * 0.046, 0.082, 0.096], 0.022, 0.0165, { bone: 'fa' + q, k: 0.015 })
    S.cone([s * 0.046, 0.082, 0.096], [s * 0.046, 0.03, 0.112], 0.0165, 0.0135, { bone: 'fb' + q, k: 0.01 })
    S.ell([s * 0.045, 0.142, -0.142], [0.026, 0.05, 0.048], { bone: 'ba' + q, k: 0.028 })
    S.cone([s * 0.046, 0.115, -0.14], [s * 0.046, 0.08, -0.132], 0.023, 0.0165, { bone: 'ba' + q, k: 0.015 })
    S.cone([s * 0.046, 0.08, -0.136], [s * 0.046, 0.045, -0.176], 0.0155, 0.0115, { bone: 'bb' + q, k: 0.01 })
    S.cone([s * 0.046, 0.045, -0.176], [s * 0.046, 0.022, -0.168], 0.0115, 0.012, { bone: 'bb' + q, k: 0.01 })
    for (const [b, z] of [
      ['fc', 0.112],
      ['bc', -0.168],
    ] as const) {
      S.ell([s * 0.046, 0.0165, z + 0.01], [0.019, 0.0155, 0.022], { bone: b + q, k: 0.01 })
      for (const i of [-1.5, -0.5, 0.5, 1.5])
        S.ell([s * 0.046 + i * 0.0088, 0.012, z + 0.027 - Math.abs(i) * 0.0025], [0.0056, 0.0105, 0.011], { bone: b + q, k: 0.004 })
    }
  }
  const back = RGB('#3d170a'),
    tan = RGB('#c07a3c')
  const paint = (p: P3, _n: P3, c: P3): P3 => {
    const [x, y, z] = p,
      n = noise(x * 60, y * 60, z * 60) - 0.5
    let q = mix3(c, back, 0.8 * ss(0.185, 0.225, y + n * 0.02) * ss(0.2, 0.12, z))
    q = mix3(q, back, 0.75 * ss(0.31, 0.335, y + n * 0.01) * ss(0.26, 0.23, z))
    if (z > 0.2) {
      q = mix3(q, tan, ss(0.29, 0.272, y + n * 0.012) * ss(0.24, 0.27, z))
      q = mix3(q, back, 0.7 * ss(0.012, 0.003, Math.abs(x)) * ss(0.27, 0.3, z) * ss(0.285, 0.295, y))
    }
    q = mix3(q, tan, 0.8 * ss(0.06, 0.03, y))
    if (z > 0.1 && z < 0.21 && y < 0.2) q = mix3(q, tan, 0.75 * ss(0.03, 0.012, Math.abs(x)) * ss(0.13, 0.16, z))
    return mix3(q, back, ss(0.27, 0.32, y) * ss(-0.28, -0.3, z) * 0.6)
  }
  const body = S.mesh(0.0085, { paint, ao: 0.03 })
  const E = new Sculpt(0.012, '#4a1c0b')
  for (const s of [1, -1]) {
    const q = s > 0 ? 'l' : 'r'
    E.ell([s * 0.043, 0.314, 0.206], [0.012, 0.014, 0.021], { bone: 'e0' + q })
    E.ell([s * 0.057, 0.268, 0.203], [0.0075, 0.047, 0.029], { bone: 'e1' + q, rot: [0.08, 0, s * 0.12] })
  }
  const ears = E.mesh(0.0055, { ao: 0.02 })
  const all = new Part().join(body, ears)
  rig.skin(all, hide({ rough: 0.7, bump: 'skin', freq: 180, depth: 0.0004, env: 0.2 }))
  fur(rig, all, { len: 0.0085, layers: 6, freq: 420, mask: (p) => (p[2] > 0.25 ? lerp(1, 0.25, ss(0.25, 0.32, p[2])) : p[1] < 0.03 ? 0.4 : 1) })
  const N = new Sculpt(0.006, '#0d0b0b', 'head')
  N.ell([0, 0.2915, 0.361], [0.0125, 0.0095, 0.0085])
  for (const s of [1, -1]) N.ell([s * 0.0062, 0.289, 0.3695], [0.0028, 0.0024, 0.004], { cut: true, k: 0.002, col: '#000000' })
  rig.skin(N.mesh(0.0026, { ao: 0.006 }), hide({ rough: 0.28, clear: 0.8, bump: 'pits', freq: 700, depth: 0.0003 }))
  for (const s of [1, -1])
    rig.hang(
      'head',
      eye([s * 0.0265, 0.306, 0.2595], 0.0105, [s * 0.75, 0.12, 0.8], { iris: '#3b1c0a', iris2: '#6b3a16', size: 0.86, ps: 0.62, white: '#1a0f0a' }),
    )
  const T = new Sculpt(0.006, '#c4434d', 'jaw')
  T.ell([0.004, 0.267, 0.315], [0.0095, 0.0035, 0.032])
  T.ell([0.008, 0.257, 0.343], [0.0095, 0.014, 0.0045], { rot: [0.25, 0, 0.1] })
  rig.skin(T.mesh(0.0034), hide({ rough: 0.3, clear: 0.7 }))
  const col = new THREE.Mesh(new THREE.TorusGeometry(0.0475, 0.0065, 8, 28), phys('#b3221d', { roughness: 0.5 }))
  col.scale.set(0.98, 1.0, 1.5)
  col.position.set(0, 0.24, 0.173)
  col.rotation.x = -0.95 + Math.PI / 2 - 1.55
  const tag = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.0028, 24), phys('#e2b23c', { metalness: 1, roughness: 0.25 }))
  tag.rotation.x = 1.2
  tag.position.set(0, 0.188, 0.209)
  rig.hang('neck', col, tag)
  return {
    obj: rig.root,
    head: crownAt(rig, 'head', S.top(0, 0.222, 0.5), 0.09),
    update(t) {
      const F = 2.3,
        w = t * F * TAU
      rig.b('hip').position.y = 0.175 + 0.01 * Math.sin(w * 2)
      rig.b('hip').rotation.set(0.05 * Math.sin(w * 2 + 0.6), 0.05 * Math.sin(w), 0)
      rig.b('mid').rotation.set(-0.06 * Math.sin(w * 2 + 1), -0.06 * Math.sin(w), 0)
      rig.b('chest').rotation.set(0.05 * Math.sin(w * 2 + 1.6), 0, 0)
      rig.b('neck').rotation.x = -0.06 * Math.sin(w * 2 + 2)
      rig.b('head').rotation.set(0.05 * Math.sin(w * 2 + 2.6), 0, 0.05 * Math.sin(w))
      rig.b('jaw').rotation.x = 0.2 + 0.05 * Math.sin(w * 2)
      ;['t0', 't1', 't2'].forEach((b, i) => rig.b(b).rotation.set(0, 0.25 * Math.sin(w * 2 - i * 0.7), 0.22 * Math.sin(w * 2 - i * 0.7)))
      for (const s of [1, -1]) {
        const q = s > 0 ? 'l' : 'r'
        rig.b('e0' + q).rotation.z = s * (0.28 + 0.26 * Math.sin(w * 2 - 0.6))
        rig.b('e1' + q).rotation.z = s * 0.26 * Math.sin(w * 2 - 1.6)
        const leg = (a: string, z0: number, ph: number, amp: number) => {
          const u = (((t * F + ph) % 1) + 1) % 1,
            st = 0.5
          const y = u < st ? 0.022 : 0.022 + 0.035 * Math.sin((Math.PI * (u - st)) / (1 - st)),
            z = u < st ? lerp(amp, -amp, u / st) : lerp(-amp, amp, ss(st, 1, u))
          ik(rig, a + 'a' + q, a + 'b' + q, a + 'c' + q, { y, z: z0 + z }, u < st ? 0 : 0.6 * Math.sin((Math.PI * (u - st)) / (1 - st)))
        }
        leg('f', 0.112, s > 0 ? 0 : 0.5, 0.05)
        leg('b', -0.165, s > 0 ? 0.5 : 0, 0.05)
      }
    },
  }
}
