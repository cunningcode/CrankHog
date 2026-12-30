// The ghost: a sheet that ripples, with arms and a face.
import * as THREE from 'three'
import { TAU, lerp, ss } from './math'
import { Sculpt } from './sculpt'
import { phys, skyEnv, trueEye } from './surface'
import type { Pet } from './pet'

export function ghost(): Pet {
  const g = new THREE.Group(),
    NU = 80,
    NV = 36,
    geo = new THREE.BufferGeometry(),
    pos = new Float32Array((NU + 1) * (NV + 1) * 3),
    uv: number[] = [],
    ix: number[] = []
  const P = (a: number, v: number, t: number, out: THREE.Vector3) => {
    // v: 0 crown, 1 hem
    const cap = 0.3,
      r0 = v < cap ? 0.158 * Math.sin((v / cap) * Math.PI * 0.5) : 0.158 + 0.05 * ss(cap, 1, v),
      y = v < cap ? 0.17 + 0.155 * Math.cos((v / cap) * Math.PI * 0.5) : lerp(0.17, -0.3, (v - cap) / (1 - cap)),
      k = ss(0.28, 1, v)
    const f = Math.sin(a * 9 + Math.sin(a * 2) * 1.3) * 0.5 + Math.sin(a * 5 + 1.7 + t * 1.3) * 0.5,
      r = r0 * (1 + 0.17 * k * f) + 0.012 * k * Math.sin(a * 3 - t * 5 + v * 7)
    const hem = k * k * k * (0.05 * Math.sin(a * 6 + 0.6) + 0.03 * Math.sin(a * 11 + t * 2))
    const trail = -0.26 * Math.pow(k, 1.7) + 0.03 * k * Math.sin(t * 4 - v * 5)
    out.set(Math.sin(a) * r * 0.96 + 0.02 * k * Math.sin(t * 3 - v * 4), y - hem + 0.05 * k * k * -Math.cos(a), Math.cos(a) * r * 0.92 + trail)
  }
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++) {
      uv.push(i / NU, j / NV)
      if (i < NU && j < NV) {
        const a = j * (NU + 1) + i
        ix.push(a, a + NU + 1, a + 1, a + 1, a + NU + 1, a + NU + 2)
      }
    }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length), 3))
  geo.setIndex(ix)
  const m = new THREE.MeshPhysicalMaterial({
    color: '#dfeaf6',
    roughness: 0.62,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
    envMap: skyEnv(),
    envMapIntensity: 0.3,
    sheen: 1,
    sheenColor: new THREE.Color('#bfe2ff'),
    sheenRoughness: 0.4,
    emissive: '#86b9e6',
    emissiveIntensity: 0.12,
  })
  m.onBeforeCompile = (s) => {
    trueEye(s)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = uv;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vU;')
      .replace(
        '#include <opaque_fragment>',
        `{ float f = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2); outgoingLight += vec3(0.42, 0.75, 1.0) * f * 0.55; outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.72, 0.86, 1.05), smoothstep(0.45, 1.0, vU.y)); diffuseColor.a *= mix(0.97, 0.25, smoothstep(0.62, 1.0, vU.y)) + f * 0.3; diffuseColor.a = min(1.0, diffuseColor.a); }\n#include <opaque_fragment>`,
      )
  }
  const cloth = new THREE.Mesh(geo, m)
  cloth.castShadow = true
  cloth.frustumCulled = false
  const inner = new THREE.Mesh(geo, m.clone())
  ;(inner.material as THREE.MeshPhysicalMaterial).onBeforeCompile = m.onBeforeCompile
  inner.material.side = THREE.BackSide
  m.side = THREE.FrontSide
  inner.renderOrder = 1
  cloth.renderOrder = 2
  inner.frustumCulled = false
  g.add(inner, cloth)
  const face = new THREE.Group(),
    blk = phys('#0b0e18', { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.6, transparent: true }),
    glow = new THREE.MeshBasicMaterial({ color: '#ffffff' })
  for (const s of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), blk)
    e.scale.set(0.025, 0.041, 0.014)
    e.position.set(s * 0.053, 0.198, 0.133)
    e.rotation.set(-0.2, s * 0.38, s * -0.08)
    face.add(e)
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 12, 8), glow)
    h.position.set(s * 0.053 + 0.009, 0.216, 0.147)
    face.add(h)
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), glow)
    b.position.set(s * 0.053 - 0.007, 0.183, 0.1475)
    face.add(b)
  }
  const mo = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), blk)
  mo.scale.set(0.021, 0.026, 0.012)
  mo.position.set(0, 0.123, 0.143)
  face.add(mo)
  const to = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), phys('#7d2f4a', { roughness: 0.3, transparent: true }))
  to.scale.set(0.0135, 0.0095, 0.006)
  to.position.set(0, 0.109, 0.1515)
  face.add(to)
  face.traverse((q) => (q.renderOrder = 3))
  g.add(face)
  // two stubby arms under the sheet
  const arms = [1, -1].map((s) => {
    const S = new Sculpt(0.03, '#dfeaf6', 'root')
    S.chain(
      [
        [0, 0, 0],
        [s * 0.055, -0.012, 0.035],
        [s * 0.085, -0.004, 0.075],
      ],
      [0.04, 0.032, 0.021],
    )
    const q = new THREE.Mesh(
      S.mesh(0.01).geometry(),
      (() => {
        const k = m.clone()
        k.onBeforeCompile = trueEye
        k.side = THREE.FrontSide
        k.opacity = 0.97
        return k
      })(),
    )
    q.position.set(s * 0.13, 0.08, 0.035)
    q.renderOrder = 2
    q.castShadow = true
    g.add(q)
    return q
  })
  const q = new THREE.Vector3()
  const out = new THREE.Group()
  out.add(g)
  return {
    obj: out,
    head: { obj: g, at: [0, 0.325, 0], size: 0.17 },
    update(t) {
      for (let j = 0, k = 0; j <= NV; j++)
        for (let i = 0; i <= NU; i++, k += 3) {
          P((i / NU) * TAU, j / NV, t, q)
          pos[k] = q.x
          pos[k + 1] = q.y
          pos[k + 2] = q.z
        }
      geo.attributes.position!.needsUpdate = true
      geo.computeVertexNormals()
      const N = geo.attributes.normal!
      for (let j = 0; j <= NV; j++) {
        const a = j * (NU + 1),
          b = a + NU
        q.set(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize()
        N.setXYZ(a, q.x, q.y, q.z)
        N.setXYZ(b, q.x, q.y, q.z)
      }
      N.needsUpdate = true
      g.position.y = 0.02 * Math.sin(t * 2.2)
      g.rotation.set(0.12 + 0.04 * Math.sin(t * 1.7), 0.12 * Math.sin(t * 1.1), 0.05 * Math.sin(t * 1.9))
      arms.forEach((a, i) => (a.rotation.z = (i ? -1 : 1) * (0.25 + 0.3 * Math.sin(t * 3 + i))))
    },
  }
}
