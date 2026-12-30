import * as THREE from 'three'
import { spartanHelm } from './spartan/helm'
import type { HelmetLook } from '@core/wardrobe'

// The helmet in each shape, built round its own centre (the middle of the
// head, +Z forward, Y up); the rig puts it on the head bone. A propeller cap's
// blades are the object named PROPELLER, for the rig to spin.

const SHELL_R = 0.118
const SHELL_SCALE = new THREE.Vector3(0.89, 0.98, 1.22)

/** The name of the propeller cap's blades, which the rig turns. */
export const PROPELLER = 'propeller'

const plastic = (color: string, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, roughness })
const cloth = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide })

/** How far round its sphere the shell comes down, and how much lower again over the nape, m. */
const SHELL_DOWN = 0.55
const NAPE = 0.02

/** The road helmet's dome: lower over the nape, drawn in a little toward the back. */
function dome(mat: THREE.Material, r = SHELL_R): THREE.Mesh {
  const geo = new THREE.SphereGeometry(r, 48, 26, 0, Math.PI * 2, 0, Math.PI * SHELL_DOWN)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const back = Math.max(0, -p.getZ(i) / r - 0.35) / 0.65
    const low = Math.max(0, 1 - p.getY(i) / r)
    p.setXYZ(i, p.getX(i) * (1 - 0.09 * back), p.getY(i) - NAPE * back * low, p.getZ(i))
  }
  geo.computeVertexNormals()
  const shell = new THREE.Mesh(geo, mat)
  shell.scale.copy(SHELL_SCALE)
  // the foam under its edge, so it isn't a bare shell seen from below
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * Math.sin(Math.PI * SHELL_DOWN) * 0.94, 0.006, 6, 44), new THREE.MeshStandardMaterial({ color: '#1b1c20', roughness: 0.9 }))
  rim.rotation.x = Math.PI / 2 - 0.09
  rim.position.set(0, r * Math.cos(Math.PI * SHELL_DOWN) - NAPE * 0.28, 0)
  shell.add(rim)
  return shell
}

/** Rows of vents along the shell, sunk and dark, and a stripe over the top between them: drawn by the shader, so they're crisp on a plain dome. */
function vented(shell: string, trim: string | null, roughness = 0.3): THREE.MeshStandardMaterial {
  const mat = plastic(shell, roughness)
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTrim = { value: new THREE.Color(trim ?? shell) }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShell;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvShell = position / ${SHELL_R.toFixed(4)};`)
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vShell;
uniform vec3 uTrim;
float ventWindow(float z, float a, float b) { return smoothstep(a, a + 0.09, z) * (1.0 - smoothstep(b - 0.09, b, z)); }
float ventAt(vec3 p) {
  float lane = atan(p.x, p.y + 0.16) / 0.37;
  float row = floor(lane + 0.5);
  float across = abs(lane - row);
  float odd = mod(abs(row), 2.0);
  float along = max(max(ventWindow(p.z, -0.9, -0.42 + odd * 0.1), ventWindow(p.z, -0.28 + odd * 0.1, 0.24 + odd * 0.08)), ventWindow(p.z, 0.4 + odd * 0.05, 0.86));
  return along * smoothstep(0.36, 0.24, across) * step(0.5, abs(row)) * step(abs(row), 3.5) * smoothstep(0.05, 0.16, p.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float vent = ventAt(vShell);
diffuseColor.rgb = mix(diffuseColor.rgb, uTrim, 1.0 - smoothstep(0.125, 0.125 + fwidth(vShell.x) + 0.004, abs(vShell.x)));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), smoothstep(0.45, 0.62, vent));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 sx = dFdx(-vViewPosition); vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
  float d = dot(sx, r1);
  float h = -0.006 * vent * (1.0 - smoothstep(0.03, 0.09, fwidth(vShell.x)));
  normal = normalize(abs(d) * normal - sign(d) * (dFdx(h) * r1 + dFdy(h) * r2));
}`,
      )
  }
  mat.customProgramCacheKey = () => 'crankhog-helmet-vents'
  return mat
}

/** A stripe from front to back over the top. */
function stripe(color: string): THREE.Mesh {
  const s = new THREE.Mesh(new THREE.SphereGeometry(SHELL_R + 0.002, 28, 20, Math.PI * 0.42, Math.PI * 0.16, 0, Math.PI * 0.5), plastic(color, 0.4))
  s.scale.copy(SHELL_SCALE)
  return s
}

/** Little discs of `color` all over the shell. */
function dots(color: string): THREE.Group {
  const g = new THREE.Group()
  const mat = plastic(color, 0.4)
  for (const [theta, phi] of [
    [0.3, 0.35],
    [1.2, 0.5],
    [2.1, 0.3],
    [3.0, 0.55],
    [3.9, 0.35],
    [4.8, 0.5],
    [5.6, 0.32],
    [0.8, 0.95],
    [2.6, 0.95],
    [4.4, 0.95],
    [5.9, 0.9],
    [0, 0],
  ] as const) {
    const n = new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta))
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.004, 14), mat)
    d.position.copy(n).multiplyScalar(SHELL_R + 0.001).multiply(SHELL_SCALE)
    d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().divide(SHELL_SCALE).normalize())
    g.add(d)
  }
  return g
}

/** A cloth crown snug over the head: a half dome a little deeper than wide. */
function crown(mat: THREE.Material, deep = 0.5): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 32, 14, 0, Math.PI * 2, 0, Math.PI * deep), mat)
  m.scale.set(0.92, 1, 1.06)
  return m
}

/** A band round a crown's edge, `h` tall, its bottom at `y`. */
function band(mat: THREE.Material, y: number, h: number, grow = 1.012): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, h, 40, 1, true), mat)
  m.scale.set(0.092 * grow, 1, 0.106 * grow)
  m.position.y = y + h / 2
  return m
}

/** A flipped-up peak: a strip round the front of the head, tallest in the middle, `h` at most. */
function flippedPeak(mat: THREE.Material, h: number): THREE.Mesh {
  const half = 0.62
  const geo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true, -half, half * 2)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) {
      p.setY(i, 0)
      continue
    }
    // round the top edge off toward the sides
    const t = Math.atan2(p.getX(i), p.getZ(i)) / half
    p.setY(i, h * Math.sqrt(Math.max(0.05, 1 - t * t)))
  }
  geo.computeVertexNormals()
  const m = new THREE.Mesh(geo, mat)
  m.scale.set(0.097, 1, 0.111)
  return m
}

/** Small things on the shell's surface, `n` pointing out at (polar `phi` from the top, `theta` round from the front), turned to lie on it. */
function onShell(mesh: THREE.Mesh, theta: number, phi: number, scale: THREE.Vector3, r: number): THREE.Mesh {
  const n = new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta))
  mesh.position.copy(n).multiplyScalar(r).multiply(scale)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().divide(scale).normalize())
  // then along the head, front to back
  mesh.rotateY(theta)
  return mesh
}

export function buildHelmet(h: HelmetLook): THREE.Group {
  const g = new THREE.Group()
  switch (h.shape) {
    case 'road':
      if (h.dots) g.add(dome(vented(h.shell, null)), dots(h.trim))
      else g.add(dome(vented(h.shell, h.trim)))
      break
    case 'visor': {
      g.add(dome(plastic(h.shell)))
      // a wraparound lens across the eyes
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(SHELL_R + 0.012, 28, 8, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.5, Math.PI * 0.2),
        new THREE.MeshStandardMaterial({ color: h.trim, roughness: 0.08, metalness: 0.7, transparent: true, opacity: 0.85 }),
      )
      lens.scale.copy(SHELL_SCALE)
      g.add(lens)
      break
    }
    case 'aero': {
      // the dome, and a long tail swept down the back
      const tail = new THREE.Mesh(new THREE.SphereGeometry(SHELL_R * 0.92, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), plastic(h.shell, 0.25))
      tail.scale.set(0.82, 0.68, 1.75)
      tail.position.set(0, -0.006, -0.055)
      tail.rotation.x = -0.12
      g.add(dome(plastic(h.shell, 0.25)), tail, stripe(h.trim))
      break
    }
    case 'leather': {
      // a padded hairnet: three strips front to back and a band round the head
      const strap = plastic(h.shell, 0.8)
      for (const x of [-0.04, 0, 0.04]) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.015, 8, 32, Math.PI), strap)
        rib.rotation.y = Math.PI / 2
        rib.scale.set(1, 0.88, 1.18).multiplyScalar(1 - Math.abs(x) * 1.6)
        rib.position.set(x, -0.012, 0)
        g.add(rib)
      }
      // the band sits round the crown, not out past it like a brim
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.097, 0.014, 8, 40), plastic(h.trim, 0.8))
      band.rotation.x = Math.PI / 2
      band.scale.set(1, 1.18, 1)
      band.position.y = -0.014
      g.add(band)
      break
    }
    case 'crested':
      g.add(spartanHelm())
      break
    case 'cap': {
      // a cotton cap, pulled down a little at the back, the band round it and the short peak flipped up against the front
      const cap = new THREE.Group()
      const trim = cloth(h.trim)
      const top = crown(cloth(h.shell))
      top.position.y = 0.004
      const button = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), cloth(h.shell))
      button.position.y = 0.104
      // the seams between its panels, front to back and side to side
      const seam = new THREE.MeshStandardMaterial({ color: h.trim, roughness: 0.9 })
      for (const turn of [0, Math.PI / 2]) {
        const s = new THREE.Mesh(new THREE.TorusGeometry(0.1015, 0.0012, 4, 40, Math.PI), seam)
        s.scale.set(0.92, 1, 1.06)
        s.position.y = 0.004
        s.rotation.y = turn + Math.PI / 2
        cap.add(s)
      }
      const peak = flippedPeak(trim, 0.042)
      peak.position.set(0, 0.024, 0.004)
      peak.rotation.x = 0.12
      cap.add(top, button, band(trim, 0, 0.026), peak)
      cap.rotation.x = -0.12
      g.add(cap)
      break
    }
    case 'mtb': {
      // a trail helmet: deeper at the back, vents over the top, and a visor peak over the eyes
      const shell = vented(h.shell, null, 0.45)
      const back = new THREE.Mesh(new THREE.SphereGeometry(SHELL_R, 28, 6, Math.PI, Math.PI, Math.PI * 0.55, Math.PI * 0.13), shell)
      back.scale.copy(SHELL_SCALE)
      g.add(dome(shell), back)
      const vent = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.9 })
      for (const [theta, phi] of [
        [0, 0.35],
        [0.5, 0.42],
        [-0.5, 0.42],
        [0.95, 0.62],
        [-0.95, 0.62],
        [0, 0.75],
        [Math.PI, 0.55],
      ] as const)
        g.add(onShell(new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.006, 0.045), vent), theta, phi, SHELL_SCALE, SHELL_R))
      // the peak: a crescent out past the brow, tipped down a little
      const peak = new THREE.Shape()
      const [a, b] = [1.05, -1.05]
      const outer = (t: number) => [0.128 * Math.sin(t), 0.205 * Math.cos(t)] as const
      const inner = (t: number) => [0.115 * Math.sin(t), 0.142 * Math.cos(t)] as const
      peak.moveTo(...inner(b))
      for (let i = 0; i <= 16; i++) peak.lineTo(...outer(b + ((a - b) * i) / 16))
      for (let i = 16; i >= 0; i--) peak.lineTo(...inner(b + ((a - b) * i) / 16))
      const visor = new THREE.Mesh(new THREE.ExtrudeGeometry(peak, { depth: 0.005, bevelEnabled: false, curveSegments: 4 }), plastic(h.trim, 0.4))
      visor.rotation.x = Math.PI / 2 + 0.2
      visor.position.set(0, 0.006, -0.002)
      g.add(visor)
      break
    }
    case 'propeller': {
      // a beanie, its turned-up cuff the stripe, a button on top, and a propeller on a stalk that spins
      const hat = new THREE.Group()
      const knit = cloth(h.shell)
      const trim = plastic(h.trim, 0.6)
      hat.add(crown(knit, 0.56), band(cloth(h.trim), -0.017, 0.028, 1.03))
      const button = new THREE.Mesh(new THREE.SphereGeometry(0.012, 14, 8), trim)
      button.position.y = 0.1
      button.scale.y = 0.6
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.04, 8), trim)
      stalk.position.y = 0.12
      const prop = new THREE.Group()
      prop.name = PROPELLER
      prop.position.y = 0.142
      const blade = plastic(h.crest ?? h.trim, 0.4)
      for (const sx of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), blade)
        b.scale.set(0.075, 0.004, 0.017)
        b.position.x = sx * 0.07
        // pitched like a fan's blades
        b.rotation.x = sx * 0.35
        prop.add(b)
      }
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), trim)
      prop.add(hub)
      hat.add(button, stalk, prop)
      // pulled down at the back so it sits above the brow in front
      hat.rotation.x = -0.24
      g.add(hat)
      break
    }
  }
  return g
}
