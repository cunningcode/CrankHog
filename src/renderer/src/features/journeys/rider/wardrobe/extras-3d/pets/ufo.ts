// The flying saucer, its pilot under the glass and its beam on the road.
import * as THREE from 'three'
import { Particles } from '../kit'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { TAU, lerp, rng, type P3 } from './math'
import { canvas, puffTex, sizeOf } from './plume'
import { Sculpt } from './sculpt'
import { EYE, hide, phys, skyEnv, trueEye } from './surface'
import type { Pet } from './pet'

export function ufo(): Pet {
  const g = new THREE.Group(),
    hull = (pts: [number, number][], m: THREE.Material, seg = 56) => {
      const o = new THREE.Mesh(
        new THREE.LatheGeometry(
          pts.map(([r, y]) => new THREE.Vector2(r, y)),
          seg,
        ),
        m,
      )
      o.castShadow = o.receiveShadow = true
      g.add(o)
      return o
    }
  const curve = (p: [number, number][], n = 24) =>
    new THREE.SplineCurve(p.map(([a, b]) => new THREE.Vector2(a, b))).getPoints(n).map((q) => [q.x, q.y] as [number, number])
  const panel = canvas(
    2048,
    512,
    (c) => {
      c.fillStyle = '#808080'
      c.fillRect(0, 0, 2048, 512)
      const R = rng(3)
      for (let i = 0; i < 5000; i++) {
        c.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},128,0.03)`
        c.fillRect(R() * 2048, R() * 512, 40 + R() * 200, 1)
      }
      c.strokeStyle = '#101010'
      c.lineWidth = 5
      for (const y of [120, 250, 400]) {
        c.beginPath()
        c.moveTo(0, y)
        c.lineTo(2048, y)
        c.stroke()
      }
      for (let i = 0; i < 24; i++) {
        c.beginPath()
        c.moveTo(i * 85.33, 120)
        c.lineTo(i * 85.33, i % 2 ? 400 : 250)
        c.stroke()
      }
      c.fillStyle = '#e8e8e8'
      for (let i = 0; i < 192; i++)
        for (const y of [108, 262]) {
          c.beginPath()
          c.arc(i * 10.667, y, 2.2, 0, 7)
          c.fill()
        }
    },
    false,
  )
  panel.wrapS = THREE.RepeatWrapping
  const steel = new THREE.MeshPhysicalMaterial({
      color: '#c3ccd6',
      metalness: 1,
      roughness: 0.27,
      envMap: skyEnv(),
      envMapIntensity: 1.15,
      bumpMap: panel,
      bumpScale: 1.2,
      clearcoat: 0.4,
    }),
    dark = new THREE.MeshPhysicalMaterial({
      color: '#4a5462',
      metalness: 1,
      roughness: 0.38,
      envMap: skyEnv(),
      envMapIntensity: 0.9,
      bumpMap: panel,
      bumpScale: 0.8,
    })
  hull(
    curve([
      [0.6, 0],
      [0.56, 0.028],
      [0.44, 0.062],
      [0.32, 0.096],
      [0.235, 0.125],
      [0.21, 0.142],
    ]).concat([[0.2, 0.15]]),
    steel,
  )
  hull(
    curve([
      [0.1, -0.135],
      [0.24, -0.125],
      [0.38, -0.085],
      [0.5, -0.045],
      [0.6, -0.012],
    ]),
    dark,
  )
  hull(
    [
      [0.6, -0.012],
      [0.618, -0.008],
      [0.622, 0],
      [0.616, 0.006],
      [0.6, 0.0],
    ],
    phys('#e9eef3', { metalness: 1, roughness: 0.15 }),
  )
  hull(
    curve(
      [
        [0.232, 0.128],
        [0.236, 0.146],
        [0.222, 0.158],
        [0.205, 0.152],
      ],
      12,
    ),
    phys('#e7b34a', { metalness: 1, roughness: 0.22 }),
  )
  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 40, 16, 0, TAU, Math.PI * 0.62, Math.PI * 0.38),
    new THREE.MeshBasicMaterial({ color: '#c9ffd8' }),
  )
  lens.position.y = -0.055
  g.add(lens)
  for (const r of [0.145, 0.2]) {
    const o = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0085, 8, 40), phys('#9aa6b4', { metalness: 1, roughness: 0.25 }))
    o.rotation.x = Math.PI / 2
    o.position.y = r < 0.18 ? -0.135 : -0.131
    g.add(o)
  }
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.205, 36, 16, 0, TAU, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: '#a8ecff',
      transparent: true,
      opacity: 0.2,
      roughness: 0.03,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMap: skyEnv(),
      envMapIntensity: 1.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  dome.material.onBeforeCompile = (s) => {
    trueEye(s)
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      'diffuseColor.a = mix(0.13, 0.85, pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.6)) + 0.5 * smoothstep(0.7, 1.6, dot(outgoingLight, vec3(0.33)));\n#include <opaque_fragment>',
    )
  }
  dome.position.y = 0.148
  dome.scale.y = 1.02
  dome.renderOrder = 4
  g.add(dome)
  // the pilot, at the wheel
  const A = new Sculpt(0.018, '#7cc46a', 'root')
  A.ell([0, 0.262, 0], [0.047, 0.05, 0.047])
  A.ell([0, 0.232, 0.012], [0.027, 0.028, 0.03])
  A.cone([0, 0.215, 0], [0, 0.165, -0.005], 0.014, 0.036)
  for (const s of [1, -1]) {
    A.chain(
      [
        [s * 0.03, 0.178, 0],
        [s * 0.055, 0.165, 0.04],
        [s * 0.032, 0.178, 0.075],
      ],
      [0.013, 0.01, 0.009],
    )
    A.chain(
      [
        [s * 0.02, 0.3, 0],
        [s * 0.03, 0.325, 0.004],
      ],
      [0.005, 0.003],
      { k: 0.006 },
    )
    A.ell([s * 0.031, 0.328, 0.004], 0.008, { k: 0.004 })
  }
  const al = new THREE.Mesh(A.mesh(0.0065, { ao: 0.02 }).geometry(), hide({ rough: 0.4, clear: 0.5, bump: 'skin', freq: 120, depth: 0.0004 }))
  g.add(al)
  for (const s of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), phys('#08080c', { roughness: 0.08, clearcoat: 1 }))
    e.scale.set(0.0165, 0.0225, 0.011)
    e.position.set(s * 0.0225, 0.257, 0.0385)
    e.rotation.set(0, s * 0.45, s * 0.42)
    g.add(e)
  }
  const con = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.03, 0.045, 3, 0.01), dark)
  con.position.set(0, 0.165, 0.105)
  con.rotation.x = 0.5
  g.add(con)
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.006, 40), phys('#262d38', { roughness: 0.6 }))
  floor.position.y = 0.148
  g.add(floor)
  const lamps = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * TAU,
      L = new THREE.Group(),
      c = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.006, 6, 16), phys('#dfe6ee', { metalness: 1, roughness: 0.2 })),
      b = new THREE.Mesh(
        new THREE.SphereGeometry(0.0195, 12, 8),
        new THREE.MeshPhysicalMaterial({ color: '#40350f', emissive: '#ffc24a', roughness: 0.15, clearcoat: 1 }),
      )
    L.add(c, b)
    L.position.set(Math.sin(a) * 0.51, 0.047, Math.cos(a) * 0.51)
    L.lookAt(L.position.clone().multiplyScalar(2).setY(0.75))
    g.add(L)
    return { b, at: L.position }
  })
  const halo = new Particles(lamps.length, true, puffTex())
  g.add(halo.obj)
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.62, 2.7, 64, 1, true),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // light added over the picture, leaving its alpha alone (the avatar's canvas is see-through)
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { t: { value: 0 } },
      vertexShader:
        'varying vec2 u; varying vec3 n, q; ' +
        EYE +
        ' void main(){ u = uv; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position,1.0); q = p.xyz - petEye(); gl_Position = projectionMatrix * p; }',
      fragmentShader:
        'varying vec2 u; varying vec3 n, q; uniform float t; void main(){ float f = pow(abs(dot(normalize(n), normalize(q))), 1.4); float b = 0.75 + 0.25 * sin(u.y * 34.0 + t * 7.0); float a = f * mix(0.05, 0.5, u.y) * b; gl_FragColor = vec4(vec3(0.42, 1.0, 0.62) * a, a); }',
    }),
  )
  beam.position.y = -0.13 - 1.35
  beam.renderOrder = 5
  const out = new THREE.Group()
  out.add(g, beam)
  const mo = new Particles(26, true, puffTex()),
    R = rng(5),
    k = Array.from({ length: 26 }, () => [R(), R(), R()] as P3)
  out.add(mo.obj)
  let far = 2.7
  return {
    obj: out,
    head: { obj: g, at: [0, 0.355, 0], size: 0.2 },
    // the beam reaches the road and stops there
    drop(h) {
      far = Math.max(0.05, h - 0.13)
      beam.scale.y = far / 2.7
      beam.position.y = -0.13 - far / 2
    },
    update(t) {
      g.rotation.set(0.07 * Math.sin(t * 1.3) + 0.05, t * 0.0, 0.06 * Math.cos(t * 1.1))
      const step = Math.floor(t),
        big = sizeOf(g)
      lamps.forEach((l, i) => {
        const on = (i + step) % 4 === 0 ? 1 : 0.16
        ;(l.b.material as THREE.MeshPhysicalMaterial).emissiveIntensity = on * 2.4
        halo.set(i, l.at.x * 1.02, l.at.y + 0.01, l.at.z * 1.02, '#ffc85a', on * 0.8, 0.2 * big)
      })
      ;(beam.material as THREE.ShaderMaterial).uniforms.t!.value = t
      k.forEach((q, i) => {
        const u = (q[0] + t * 0.22 * (0.6 + q[1])) % 1,
          r = lerp(0.52, 0.08, u) * Math.sqrt(q[2]),
          a = q[1] * TAU + t
        mo.set(i, Math.sin(a) * r, lerp(-0.05 - far, -0.2, u), Math.cos(a) * r, '#c8ffd9', Math.sin(u * Math.PI), 0.07 * big)
      })
      halo.done()
      mo.done()
    },
  }
}
