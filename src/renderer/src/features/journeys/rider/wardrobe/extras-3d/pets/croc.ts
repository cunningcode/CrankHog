// Bombardiro: a crocodile with a bomber's wings and engines.
import * as THREE from 'three'
import { RGB, TAU, lerp, mix3, noise, ss, type P3 } from './math'
import { Part } from './part'
import { canvas } from './plume'
import { crownAt, Rig, type Def } from './rig'
import { Sculpt } from './sculpt'
import { eye, hide, phys } from './surface'
import type { Pet } from './pet'

export function croc(): Pet {
  const d: Def = { root: [null, 0, 0, 0], head: ['root', 0, 0.02, 0.3], jaw: ['head', 0, -0.012, 0.36] },
    rig = new Rig(d),
    S = new Sculpt(0.03, '#5d6b33', 'root')
  S.loft(
    -0.6,
    0.36,
    [
      [-0.6, 0.05],
      [-0.3, 0.015],
      [0, 0],
      [0.36, 0],
    ],
    [
      [-0.6, 0.014],
      [-0.45, 0.04],
      [-0.2, 0.082],
      [0.1, 0.1],
      [0.3, 0.092],
      [0.36, 0.084],
    ],
    [
      [-0.6, 0.016],
      [-0.45, 0.042],
      [-0.2, 0.082],
      [0.1, 0.1],
      [0.36, 0.082],
    ],
    [
      [-0.6, 0.014],
      [-0.45, 0.045],
      [-0.2, 0.086],
      [0.1, 0.104],
      [0.36, 0.08],
    ],
  )
  const o = { bone: 'head', col: '#3f7f34' }
  S.ell([0, 0.01, 0.39], [0.092, 0.078, 0.09], { ...o, k: 0.05 })
  S.belly([0, 0.012, 0.36], [0, 0.0, 0.74], 0.062, 0.031, [1, 0, 0], { ...o, k: 0.03 })
  S.ell([0, 0.018, 0.715], [0.036, 0.022, 0.03], { ...o, k: 0.02 })
  for (const s of [1, -1]) {
    S.ell([s * 0.046, 0.075, 0.415], [0.029, 0.031, 0.036], { ...o, k: 0.018 })
    S.ell([s * 0.016, 0.037, 0.722], [0.0105, 0.009, 0.0125], { ...o, k: 0.008 })
    S.ell([s * 0.016, 0.047, 0.728], [0.0042, 0.006, 0.006], { cut: true, col: '#12200e', k: 0.003 })
    for (let i = 0; i < 4; i++) S.ell([s * (0.05 - i * 0.005), 0.002, 0.5 + i * 0.06], [0.013, 0.014, 0.02], { ...o, k: 0.012 })
  }
  S.belly([0, -0.052, 0.33], [0, -0.062, 0.72], 0.055, 0.02, [1, 0, 0], { bone: 'jaw', col: '#4d8a3c', k: 0.006 })
  S.ell([0, -0.045, 0.36], [0.078, 0.036, 0.05], { bone: 'jaw', col: '#4d8a3c', k: 0.03 })
  S.ell([0, -0.028, 0.6], [0.09, 0.012, 0.2], { cut: true, k: 0.004, col: '#7a1c22', rot: [0.045, 0, 0] })
  for (let i = 0; i < 6; i++)
    for (const s of [1, -1])
      S.cone([s * 0.021, 0.086 - i * 0.001, 0.36 - i * 0.034], [s * 0.024, 0.104 - i * 0.001, 0.348 - i * 0.034], 0.0115, 0.002, {
        ...o,
        k: 0.008,
        bone: 'root',
        col: i > 3 ? '#5d6b33' : '#3f7f34',
      })
  const olv = RGB('#5f6b37'),
    ol2 = RGB('#474f29'),
    sky = RGB('#93a3ab'),
    cr = RGB('#c9cf9a'),
    gd = RGB('#25521f')
  const paint = (p: P3, _n: P3, c: P3): P3 => {
    const [x, y, z] = p,
      n1 = noise(x * 14 + 4, y * 14, z * 9),
      skin = ss(0.27, 0.3, z + 0.02 * Math.sin(Math.atan2(x, y) * 7))
    if (c[0] > c[1] * 1.6) return c
    {
      const my = -0.028 - (z - 0.6) * 0.045
      if (
        z > 0.41 &&
        z < 0.735 &&
        Math.abs(_n[1]) > 0.55 &&
        Math.abs(x) < lerp(0.052, 0.019, (z - 0.41) / 0.32) &&
        ((_n[1] > 0 && y < my + 0.004 && y > my - 0.04) || (_n[1] < 0 && y > my - 0.004 && y < my + 0.03))
      )
        return RGB('#8a2229')
    }
    let m = mix3(olv, ol2, ss(0.5, 0.56, n1))
    m = mix3(m, sky, ss(-0.028, -0.036, y - 0.01 * Math.sin(z * 14) - 0.05 * ss(-0.2, -0.6, z)))
    const zl = [-0.48, -0.36, -0.24, -0.12, 0, 0.12, 0.22].reduce((a, q) => Math.min(a, Math.abs(z - q)), 1),
      an = Math.atan2(x, y),
      al = [0.5, 1.2, 1.9, 2.6].reduce((a, q) => Math.min(a, Math.abs(Math.abs(an) - q)), 1) * 0.09
    m = mix3(m, RGB('#1f2414'), 0.75 * ss(0.0024, 0.0008, Math.min(zl, al)))
    m = mix3(m, RGB('#b9bfae'), 0.35 * ss(0.62, 0.75, noise(x * 70, y * 70, z * 30)) * ss(0.02, 0.0, zl - 0.004))
    let h = mix3(c, gd, 0.75 * ss(0.4, 0.7, noise(x * 30, y * 30, z * 22)) * ss(-0.02, 0.05, y))
    h = mix3(h, cr, 0.85 * ss(-0.03, -0.055, y))
    return mix3(m, h, skin)
  }
  const all = S.mesh(0.0078, { paint, ao: 0.04, boneK: 0.006 })
  const hd = new Part(),
    fu = new Part() // scales on the head, plates on the plane
  const pick = (to: Part, want: (z: number) => boolean) => {
    const map = new Map<number, number>()
    for (let i = 0; i < all.idx.length; i += 3) {
      const t = [all.idx[i]!, all.idx[i + 1]!, all.idx[i + 2]!]
      if (!want((all.pos[t[0]! * 3 + 2]! + all.pos[t[1]! * 3 + 2]! + all.pos[t[2]! * 3 + 2]!) / 3)) continue
      for (const q of t) {
        let k = map.get(q)
        if (k === undefined) {
          k = to.vert(
            all.pos.slice(q * 3, q * 3 + 3) as P3,
            all.nor.slice(q * 3, q * 3 + 3) as P3,
            all.col.slice(q * 3, q * 3 + 3) as P3,
            all.si[q]!,
            all.ao[q]!,
          )
          map.set(q, k)
        }
        to.idx.push(k)
      }
    }
  }
  pick(hd, (z) => z > 0.285)
  pick(fu, (z) => z <= 0.285)
  const met = () => hide({ rough: 0.42, metal: 0.35, clear: 0.35, env: 0.7, bump: 'metal', freq: 30, depth: 0.0006, var: 0.08, two: true })
  rig.skin(hd, hide({ rough: 0.45, clear: 0.25, env: 0.35, bump: 'scales', freq: 62, depth: 0.0016, var: 0.18 }))
  rig.skin(fu, met())
  const W = new Part(),
    wc = (q: P3): P3 => {
      const n = noise(q[0] * 9 + 3, 1, q[2] * 9)
      let c = mix3(olv, ol2, ss(0.5, 0.56, n))
      const l = Math.min(Math.abs(((Math.abs(q[0]) * 10) % 1) - 0.5) / 10, Math.abs(q[2] + 0.1))
      c = mix3(c, RGB('#1f2414'), 0.7 * ss(0.0025, 0.0008, l))
      return c
    }
  const wing = (st: { le: P3; te: P3; t: number }[], n: P3) => {
    const k = W.n
    W.fin(st, n, () => [0, 0, 0], 'root', 40, 26)
    for (let i = k; i < W.n; i++) {
      const c = W.nor[i * 3 + 1]! < -0.3 && Math.abs(n[1]) > 0.5 ? sky : wc(W.pos.slice(i * 3, i * 3 + 3) as P3)
      W.col.splice(i * 3, 3, ...c)
    }
  }
  for (const s of [1, -1]) {
    wing(
      [
        { le: [s * 0.05, 0.02, 0.17], te: [s * 0.05, 0.02, -0.13], t: 0.026 },
        { le: [s * 0.3, 0.035, 0.14], te: [s * 0.3, 0.035, -0.115], t: 0.019 },
        { le: [s * 0.6, 0.06, 0.09], te: [s * 0.6, 0.06, -0.075], t: 0.011 },
        { le: [s * 0.72, 0.072, 0.045], te: [s * 0.72, 0.072, -0.05], t: 0.005 },
      ],
      [0, 1, 0],
    )
    wing(
      [
        { le: [s * 0.015, 0.07, -0.45], te: [s * 0.015, 0.07, -0.59], t: 0.009 },
        { le: [s * 0.15, 0.078, -0.48], te: [s * 0.15, 0.078, -0.585], t: 0.006 },
        { le: [s * 0.23, 0.082, -0.52], te: [s * 0.23, 0.082, -0.58], t: 0.003 },
      ],
      [0, 1, 0],
    )
  }
  wing(
    [
      { le: [0, 0.07, -0.42], te: [0, 0.06, -0.6], t: 0.009 },
      { le: [0, 0.17, -0.5], te: [0, 0.17, -0.615], t: 0.006 },
      { le: [0, 0.25, -0.555], te: [0, 0.25, -0.615], t: 0.003 },
    ],
    [1, 0, 0],
  )
  rig.skin(W, met())
  const metal = phys('#8d9499', { metalness: 1, roughness: 0.3 }),
    blk = phys('#1a1c1e', { roughness: 0.5 }),
    pr: { b: THREE.Group; d: THREE.ShaderMaterial }[] = []
  for (const s of [1, -1]) {
    const X = s * 0.29,
      E = new Sculpt(0.02, '#5f6b37', 'root')
    E.loft(
      -0.12,
      0.225,
      [
        [-0.12, 0.028],
        [0.225, 0.02],
      ],
      [
        [-0.12, 0.008],
        [0, 0.034],
        [0.12, 0.052],
        [0.2, 0.052],
        [0.225, 0.046],
      ],
      [
        [-0.12, 0.008],
        [0, 0.036],
        [0.12, 0.053],
        [0.2, 0.052],
        [0.225, 0.046],
      ],
      [
        [-0.12, 0.008],
        [0, 0.03],
        [0.12, 0.05],
        [0.2, 0.052],
        [0.225, 0.046],
      ],
    )
    const f = E.prims[0]!.f
    E.prims[0]!.f = (x, y, z) => f(x - X, y, z)
    E.prims[0]!.c[0] = X
    E.ell([X, 0.02, 0.23], [0.04, 0.04, 0.03], { cut: true, k: 0.005, col: '#15170f' })
    rig.skin(
      E.mesh(0.0072, {
        ao: 0.03,
        paint: (p, _n, c) => {
          const l = Math.min(Math.abs(p[2] - 0.13), Math.abs(p[2] - 0.05))
          return p[2] > 0.196 && c[0] > 0.03 ? RGB('#a8801f') : mix3(p[1] < -0.012 ? sky : c, RGB('#1f2414'), 0.75 * ss(0.0025, 0.0008, l))
        },
      }),
      met(),
    )
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU,
        c = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.026, 10), metal)
      c.position.set(X + Math.sin(a) * 0.024, 0.02 + Math.cos(a) * 0.024, 0.212)
      c.rotation.z = -a
      rig.hang('root', c)
    }
    for (const e of [0, 1, 2]) {
      const x = new THREE.Mesh(new THREE.CapsuleGeometry(0.0055, 0.03, 4, 10), blk)
      x.position.set(X + s * 0.047, 0.012 + e * 0.013, 0.105 - e * 0.006)
      x.rotation.x = Math.PI / 2
      rig.hang('root', x)
    }
    const b = new THREE.Group()
    b.position.set(X, 0.02, 0.246)
    const sp = new THREE.Mesh(new THREE.SphereGeometry(0.0185, 24, 16), phys('#b02a22', { roughness: 0.3, clearcoat: 0.8 }))
    sp.scale.z = 1.5
    b.add(sp)
    const F = new Part()
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU,
        q = (r: number, w: number, z: number): P3 => [Math.sin(a) * r + Math.cos(a) * w, Math.cos(a) * r - Math.sin(a) * w, z]
      F.fin(
        [
          { le: q(0.012, 0.007, 0.005), te: q(0.012, -0.007, -0.005), t: 0.003 },
          { le: q(0.07, 0.013, 0.006), te: q(0.07, -0.013, -0.006), t: 0.0022 },
          { le: q(0.135, 0.007, 0.002), te: q(0.135, -0.007, -0.002), t: 0.001 },
        ],
        [0, 0, 1],
        (u) => (u > 0.86 ? RGB('#e8b52c') : RGB('#1c1e20')),
        'x',
        12,
        10,
      )
    }
    b.add(new THREE.Mesh(F.geometry(), hide({ rough: 0.45, two: true, bump: 'none' })))
    const dm = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { a: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'varying vec2 u; uniform float a; void main(){ float r = length(u), g = atan(u.y, u.x); float s = pow(0.5 + 0.5 * cos((g - a) * 3.0), 3.0); vec3 c = mix(vec3(0.07), vec3(0.8, 0.5, 0.06), smoothstep(0.86, 0.9, r)); gl_FragColor = vec4(c, (0.1 + 0.3 * s) * smoothstep(1.0, 0.97, r)); }',
    })
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.137, 56), dm)
    disc.renderOrder = 3
    const holder = new THREE.Group()
    holder.position.set(X, 0.02, 0.246)
    holder.add(disc)
    rig.hang('root', b)
    rig.hang('root', holder)
    disc.castShadow = false
    pr.push({ b, d: dm })
  }
  for (const s of [1, -1])
    rig.hang(
      'head',
      eye([s * 0.0545, 0.085, 0.43], 0.0235, [s * 0.8, 0.25, 0.6], { iris: '#d8b21e', iris2: '#8d7a12', pupil: 'slit', size: 0.9, white: '#2d5a24' }),
    )
  const tm = phys('#f3eed8', { roughness: 0.3, clearcoat: 0.5 })
  for (const row of [0, 1])
    for (const s of [1, -1])
      for (let i = 0; i < 11; i++) {
        const z = 0.47 + i * 0.0245 + row * 0.012,
          y = (row ? -0.047 : -0.012) - (z - 0.6) * 0.045
        let x = 0.09
        while (x > 0.004 && S.d(x, y - (row ? 0.004 : -0.004), z) > -0.0035) x -= 0.001
        if (x < 0.008) continue
        const h = 0.019 + 0.008 * Math.abs(Math.sin(i * 2.3)),
          t = new THREE.Mesh(new THREE.ConeGeometry(0.0062, h, 8), tm)
        t.position.set(s * x, y + (row ? h * 0.38 : -h * 0.38), z)
        t.rotation.set(row ? 0 : Math.PI, 0, s * (row ? -0.12 : 0.12))
        rig.hang(row ? 'jaw' : 'head', t)
      }
  // roundels: a plain hog-snout badge on each wing
  for (const s of [1, -1]) {
    const b = new THREE.Mesh(
      new THREE.CircleGeometry(0.05, 40),
      new THREE.MeshPhysicalMaterial({
        map: canvas(128, 128, (c) => {
          c.fillStyle = '#f0ead8'
          c.fillRect(0, 0, 128, 128)
          c.fillStyle = '#c9402f'
          c.beginPath()
          c.arc(64, 64, 48, 0, 7)
          c.fill()
          c.fillStyle = '#f0ead8'
          c.beginPath()
          c.arc(64, 64, 24, 0, 7)
          c.fill()
        }),
        roughness: 0.6,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      }),
    )
    b.rotation.set(-Math.PI / 2, 0.06 * s, 0)
    b.position.set(s * 0.5, 0.0655, 0.012)
    rig.hang('root', b)
  }
  const out = new THREE.Group()
  out.add(rig.root)
  return {
    obj: out,
    head: crownAt(rig, 'head', S.top(0, 0.36, 0.4), 0.1),
    update(t) {
      rig.root.rotation.set(0.04 * Math.sin(t * 1.3), 0.05 * Math.sin(t * 0.7), 0.14 * Math.sin(t * 0.9))
      rig.root.position.y = 0.03 * Math.sin(t * 1.7)
      rig.b('jaw').rotation.x = 0.1 + 0.09 * Math.sin(t * 2.6)
      rig.b('head').rotation.y = 0.07 * Math.sin(t * 1.1)
      pr.forEach((p, i) => {
        p.b.rotation.z = (i ? -1 : 1) * t * 41
        p.d.uniforms.a!.value = (i ? -1 : 1) * t * 41
      })
    },
  }
}
