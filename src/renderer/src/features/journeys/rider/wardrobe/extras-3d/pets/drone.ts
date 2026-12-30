// The camera drone.
import * as THREE from 'three'
import { Particles } from '../kit'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RGB, TAU, add, mix3, ss, type P3 } from './math'
import { Part } from './part'
import { puffTex, sizeOf } from './plume'
import { Sculpt } from './sculpt'
import { hide, phys } from './surface'
import type { Pet } from './pet'

export function drone(): Pet {
  const g = new THREE.Group(),
    sh = (o: THREE.Object3D) => {
      o.traverse((q) => {
        q.castShadow = q.receiveShadow = true
      })
      g.add(o)
      return o
    }
  const S = new Sculpt(0.02, '#e9ecef', 'root')
  S.loft(
    -0.115,
    0.13,
    [
      [-0.115, 0.0],
      [0.13, -0.004],
    ],
    [
      [-0.115, 0.03],
      [-0.08, 0.047],
      [0.03, 0.05],
      [0.1, 0.042],
      [0.13, 0.028],
    ],
    [
      [-0.115, 0.012],
      [-0.06, 0.03],
      [0.02, 0.032],
      [0.09, 0.022],
      [0.13, 0.01],
    ],
    [
      [-0.115, 0.014],
      [-0.06, 0.026],
      [0.05, 0.026],
      [0.13, 0.014],
    ],
    { sq: 3.2 },
  )
  const ARM = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ].map(([x, z]) => ({ a: [x! * 0.042, 0.006, z! * 0.07] as P3, b: [x! * 0.175, 0.018, z! * 0.155 + 0.01] as P3, x: x!, z: z! }))
  for (const m of ARM) {
    S.cone(m.a, m.b, 0.0125, 0.009, { col: '#2b3037', k: 0.008 })
    S.cone(add(m.b, [0, -0.02, 0]), add(m.b, [0, 0.008, 0]), 0.0175, 0.0175, { col: '#20242a', k: 0.006 })
  }
  const paint = (p: P3, n: P3, c: P3): P3 => {
    const [x, y, z] = p
    if (Math.abs(x) < 0.052) {
      const seam = Math.min(Math.abs(y + 0.003), Math.abs(z + 0.045) + (y < 0 ? 1 : 0))
      let q = mix3(c, RGB('#1b1f25'), ss(0.0018, 0.0008, seam) * 0.9)
      if (y < -0.004) q = mix3(q, RGB('#3a4048'), 0.85)
      return q
    }
    void n
    return c
  }
  sh(new THREE.Mesh(S.mesh(0.0052, { paint, ao: 0.02, crease: 0.4 }).geometry(), hide({ rough: 0.36, clear: 0.7, env: 0.55, bump: 'none', var: 0 })))
  const metal = phys('#aab3bd', { metalness: 1, roughness: 0.25 }),
    blk = phys('#14171b', { roughness: 0.45 }),
    org = phys('#f07a1a', { roughness: 0.4 })
  const rot = ARM.map((m) => {
    const r = new THREE.Group()
    r.position.set(m.b[0], m.b[1] + 0.024, m.b[2])
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0145, 0.013, 28), metal)
    r.add(cap)
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 16, 10), org)
    nut.position.y = 0.009
    r.add(nut)
    const bl = new THREE.Group()
    const F = new Part()
    for (const s of [1, -1])
      F.fin(
        [
          { le: [s * 0.008, 0.007, s * 0.006], te: [s * 0.008, 0.005, -s * 0.006], t: 0.0016 },
          { le: [s * 0.04, 0.0105, s * 0.0115], te: [s * 0.04, 0.0045, -s * 0.0095], t: 0.0014 },
          { le: [s * 0.105, 0.0095, s * 0.004], te: [s * 0.105, 0.007, -s * 0.0062], t: 0.0008 },
        ],
        [0, 1, 0],
        (u) => (u > 0.86 ? RGB('#f07a1a') : RGB('#1a1d22')),
        'x',
        12,
        10,
      )
    bl.add(new THREE.Mesh(F.geometry(), hide({ rough: 0.4, two: true, bump: 'none' })))
    r.add(bl)
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.108, 32),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { a: { value: 0 } },
        vertexShader: 'varying vec2 u; void main(){ u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'varying vec2 u; uniform float a; void main(){ float r = length(u), g = atan(u.y, u.x); float s = pow(0.5 + 0.5 * cos((g - a) * 2.0), 3.0); vec3 c = mix(vec3(0.09), vec3(0.85, 0.36, 0.06), smoothstep(0.86, 0.9, r)); gl_FragColor = vec4(c, (0.12 + 0.34 * s) * smoothstep(1.0, 0.97, r) * smoothstep(0.08, 0.2, r)); }',
      }),
    )
    disc.rotation.x = -Math.PI / 2
    disc.position.y = 0.008
    disc.renderOrder = 3
    r.add(disc)
    g.add(r)
    sh(r)
    disc.castShadow = false
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 12, 8), new THREE.MeshBasicMaterial({ color: m.z > 0 ? '#46ff7a' : '#ff3b30' }))
    led.position.set(m.b[0], m.b[1] - 0.036, m.b[2])
    g.add(led)
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.0045, 0.035, 6, 12), blk)
    leg.position.set(m.b[0], m.b[1] - 0.05, m.b[2])
    sh(leg)
    return { bl, disc, led, s: m.x * m.z }
  })
  // the lights' glow, breathing once every two seconds
  const glow = new Particles(rot.length, true, puffTex())
  g.add(glow.obj)
  const gim = new THREE.Group()
  gim.position.set(0, -0.034, 0.105)
  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0048, 10, 28, Math.PI), metal)
  gim.add(yoke)
  const ball = new THREE.Group()
  gim.add(ball)
  const cam = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.04, 0.044, 5, 0.013), blk)
  ball.add(cam)
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0175, 0.014, 32), metal)
  ring.rotation.x = Math.PI / 2
  ring.position.z = 0.025
  ball.add(ring)
  const gl = new THREE.Mesh(
    new THREE.SphereGeometry(0.0175, 28, 14, 0, TAU, 0, 0.95),
    phys('#1a2f6e', { roughness: 0.03, clearcoat: 1, metalness: 0.4, envMapIntensity: 1.6 }),
  )
  gl.rotation.x = Math.PI / 2
  gl.position.z = 0.0218
  ball.add(gl)
  sh(gim)
  for (const x of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 16, 10), phys('#101522', { roughness: 0.05, clearcoat: 1 }))
    e.scale.z = 0.5
    e.position.set(x * 0.02, 0.004, 0.128)
    g.add(e)
  }
  const out = new THREE.Group()
  out.add(g)
  return {
    obj: out,
    head: { obj: g, at: S.top(0, 0, 0.3), size: 0.09 },
    update(t) {
      g.rotation.set(0.17 + 0.03 * Math.sin(t * 2.1), 0.05 * Math.sin(t), 0.06 * Math.sin(t * 1.7))
      g.position.y = 0.012 * Math.sin(t * 2.6)
      gim.rotation.x = -0.12
      ball.rotation.y = 0.3 * Math.sin(t * 0.8)
      const big = sizeOf(glow.obj)
      rot.forEach((r, i) => {
        const p = r.led.position
        glow.set(i, p.x, p.y, p.z, r.led.material.color.g > 0.5 ? '#46ff7a' : '#ff3b30', 0.6 + 0.3 * Math.sin(t * Math.PI), 0.09 * big)
        r.bl.rotation.y = r.s * t * 47
        ;(r.disc.material as THREE.ShaderMaterial).uniforms.a!.value = r.s * t * 47
      })
      glow.done()
    },
  }
}
