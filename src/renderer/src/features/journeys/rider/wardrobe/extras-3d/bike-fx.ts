// What the Hogbucks shop's bikes leave behind them in 3D, hung on the rider
// like the minutes ladder's trails (frame.ts wears them with the extras, by
// the look's bike: `bike.<frame>`): the rocket bike's rocket, its flame
// growing with the watts and, over FTP (latched, so it never flickers at FTP
// in ERG), a ribbon of smoke along the road behind; the mower's freshly cut
// stripe laid on the ground behind it and the clippings out of its chute; and
// the bathtub's bubbles drifting up behind it. Laid straight back and taken
// onto the road the rider really rode (`onRoad`), off under Reduce Motion as
// the trails are. Every frame writes into what was made at the start.
import * as THREE from 'three'
import { flameAt } from '@core/wardrobe'
import type { Item3, Kx } from './frame'
import { canvasTex, hash, mat, mesh, onBike, Particles, v, world } from './kit'

/** The road bike's rocket, bike space: over the back wheel, behind the seat tube; the nozzle at its back. */
const ROCKET = { y: 0.745, back: -0.72, front: -0.3, r: 0.055 }

/**
 * A soft band across, for the smoke ribbon's edges: clear at both sides, dense in the middle. Made once and marked
 * shared, as the soft dot is, so freeing one rocket's smoke never frees it from another's.
 */
let band: THREE.Texture | null = null
const softBand = () => {
  if (!band) {
    band = canvasTex(4, 64, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 64)
      gr.addColorStop(0, 'rgba(255,255,255,0)')
      gr.addColorStop(0.5, 'rgba(255,255,255,1)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 4, 64)
    })
    band.userData.shared = true
  }
  return band
}

/** A strip of `n` steps, two vertices each, with a colour and an opacity at each: its owner lays it every frame. */
function strip(n: number, m: THREE.Material) {
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array((n + 1) * 2 * 3)
  const col = new Float32Array((n + 1) * 2 * 4)
  const uv = new Float32Array((n + 1) * 2 * 2)
  const idx: number[] = []
  for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  for (let i = 0; i <= n; i++) uv.set([i / n, 0, i / n, 1], i * 4)
  geo.setIndex(idx)
  const pa = new THREE.BufferAttribute(pos, 3)
  const ca = new THREE.BufferAttribute(col, 4)
  geo.setAttribute('position', pa)
  geo.setAttribute('color', ca)
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const obj = new THREE.Mesh(geo, m)
  obj.frustumCulled = false
  return { obj, pos, col, pa, ca, n }
}

const smokeMat = () => new THREE.MeshBasicMaterial({ map: softBand(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })

export const BIKE_FX: Record<string, Item3> = {
  'bike.rocket': { build: rocket },
  'bike.mower': { build: mowerStripe },
  'bike.tub': { build: tubBubbles },
}

/** The rocket on the road bike, its flame, and the smoke it leaves over FTP. */
function rocket(k: Kx) {
  const red = mat(k.look?.bike.colour ?? '#d7263d', { rough: 0.4, metal: 0.2 })
  const white = mat(k.look?.bike.trim ?? '#f4f4f0', { rough: 0.3, metal: 0.15 })
  const dark = mat('#2a2f3c', { rough: 0.5, metal: 0.5 })
  const g = new THREE.Group()
  const len = ROCKET.front - ROCKET.back
  const mid = (ROCKET.front + ROCKET.back) / 2
  // the body along the bike, a red band, the nose cone forward, three fins and the nozzle at the back
  g.add(mesh(new THREE.CylinderGeometry(ROCKET.r, ROCKET.r, len, 18), white, [0, ROCKET.y, mid], [Math.PI / 2, 0, 0]))
  g.add(mesh(new THREE.CylinderGeometry(ROCKET.r + 0.002, ROCKET.r + 0.002, 0.04, 18), red, [0, ROCKET.y, mid + 0.04], [Math.PI / 2, 0, 0]))
  g.add(mesh(new THREE.ConeGeometry(ROCKET.r, 0.13, 18), red, [0, ROCKET.y, ROCKET.front + 0.065], [Math.PI / 2, 0, 0]))
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2
    const fin = mesh(new THREE.BoxGeometry(0.006, 0.09, 0.12), red, [Math.sin(a) * (ROCKET.r + 0.035), ROCKET.y + Math.cos(a) * (ROCKET.r + 0.035), ROCKET.back + 0.06], [0, 0, -a])
    g.add(fin)
  }
  g.add(mesh(new THREE.CylinderGeometry(ROCKET.r * 0.7, ROCKET.r * 1.05, 0.06, 16, 1, true), dark, [0, ROCKET.y, ROCKET.back - 0.03], [-Math.PI / 2, 0, 0]))
  // the rack's struts down to the back axle and the seat stays
  const axle = k.rear
  for (const sx of [-1, 1]) {
    const a = v(sx * 0.03, ROCKET.y - ROCKET.r, ROCKET.back + 0.12)
    const b = v(sx * 0.06, axle.y + 0.02, axle.z)
    const d = b.clone().sub(a)
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, d.length(), 6), dark)
    rod.position.copy(a).addScaledVector(d, 0.5)
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
    g.add(rod)
  }
  // the flame: two cones out of the nozzle, its length the watts (and a flicker), additive so it glows
  const cone = () => {
    const c = new THREE.ConeGeometry(1, 1, 14, 1, true)
    c.rotateX(Math.PI)
    c.translate(0, -0.5, 0)
    return c
  }
  const outer = mesh(cone(), mat('#ff8a2a', { additive: true, opacity: 0.8, side: THREE.DoubleSide }), [0, ROCKET.y, ROCKET.back - 0.05], [Math.PI / 2, 0, 0])
  const inner = mesh(cone(), mat('#fff3c4', { additive: true, opacity: 0.9, side: THREE.DoubleSide }), [0, ROCKET.y, ROCKET.back - 0.05], [Math.PI / 2, 0, 0])
  g.add(outer, inner)
  // the smoke: a ribbon standing up and one lying flat, crossed so it reads from behind and beside, and puffs along it
  const N = 40
  const up = strip(N, smokeMat())
  const lie = strip(N, smokeMat())
  const puffs = new Particles(36, false)
  const nozzle = v()
  const w = v()
  const LEN = 11
  let shown = 0
  return {
    objs: [...onBike(k, g), ...world(k, up.obj, lie.obj, puffs.obj)],
    update(t: number, dt: number) {
      const r = k.ride
      // the flame follows the watts: a pilot light coasting, longest at 130 % of FTP; on show it grows and dies back
      const effort = r.preview ? 0.65 + 0.65 * Math.sin(t * 0.9) : r.effort
      const flicker = r.still ? 1 : 1 + Math.sin(t * 31) * 0.08 + Math.sin(t * 17.3) * 0.06
      const L = (0.12 + 0.85 * flameAt(effort)) * flicker
      outer.scale.set(0.05, L, 0.05)
      inner.scale.set(0.028, L * 0.6, 0.028)
      // over FTP (latched in the ride view), rolling, not held still: the smoke fades in, and out again under it
      const want = !r.still && (r.moving || !!r.preview) && (r.preview ? t % 6 < 3.5 : (r.overFtp ?? r.effort >= 1)) ? 1 : 0
      shown += (want - shown) * Math.min(1, (r.still ? 1 : dt) * 3)
      if (r.still) shown = 0
      const on = shown > 0.01
      up.obj.visible = lie.obj.visible = puffs.obj.visible = on
      if (!on) return
      k.toRider(k.bike, nozzle.set(0, ROCKET.y, ROCKET.back - 0.08))
      for (const s of [up, lie]) {
        for (let i = 0; i <= N; i++) {
          const u = i / N
          const z = nozzle.z - u * LEN
          const half = 0.05 + u * 0.55
          const rise = u * u * 0.9 + Math.sin(u * 9 - t * 2) * 0.04 * u
          const sway = Math.sin(u * 6 + t * 1.3) * 0.08 * u
          for (let side = 0; side < 2; side++) {
            const sgn = side ? 1 : -1
            if (s === up) w.set(nozzle.x + sway, nozzle.y + rise + sgn * half, z)
            else w.set(nozzle.x + sway + sgn * half, nozzle.y + rise, z)
            k.onRoad(w)
            const j = (i * 2 + side) * 3
            s.pos[j] = w.x
            s.pos[j + 1] = w.y
            s.pos[j + 2] = w.z
            const c = (i * 2 + side) * 4
            const grey = 0.72 + u * 0.12
            s.col[c] = s.col[c + 1] = grey
            s.col[c + 2] = grey + 0.03
            s.col[c + 3] = shown * Math.min(1, u * 8) * (1 - u) * 0.75
          }
        }
        s.pa.needsUpdate = true
        s.ca.needsUpdate = true
      }
      for (let i = 0; i < 36; i++) {
        const age = (t * 0.6 + hash(i, 7)) % 1
        k.onRoad(w.set(nozzle.x + (hash(i, 2) - 0.5) * 0.3 * age, nozzle.y + age * age * 0.9 + 0.05, nozzle.z - age * LEN))
        puffs.set(i, w.x, w.y, w.z, '#c9ccd1', shown * 0.5 * (1 - age), 0.12 + age * 0.55)
      }
      puffs.done()
    },
  }
}

/** The mower's freshly cut stripe on the ground behind it, mown in light and dark bands, and the clippings out of its chute. */
function mowerStripe(k: Kx) {
  const N = 70
  const LEN = 14
  const s = strip(N, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }))
  const light = new THREE.Color('#9be07a')
  const darker = new THREE.Color('#6fc25a')
  const bits = new Particles(40, false)
  const chute = v()
  const w = v()
  return {
    objs: world(k, s.obj, bits.obj),
    update(t: number) {
      const r = k.ride
      const on = !r.still && (r.moving || !!r.preview)
      s.obj.visible = bits.obj.visible = on
      if (!on) return
      for (let i = 0; i <= N; i++) {
        const u = i / N
        const z = -0.2 - u * LEN
        const c = Math.floor(-z / 1.2) % 2 === 0 ? light : darker
        for (let side = 0; side < 2; side++) {
          k.onRoad(w.set(side ? 0.47 : -0.47, 0.015, z))
          const j = (i * 2 + side) * 3
          s.pos[j] = w.x
          s.pos[j + 1] = w.y
          s.pos[j + 2] = w.z
          const q = (i * 2 + side) * 4
          s.col[q] = c.r
          s.col[q + 1] = c.g
          s.col[q + 2] = c.b
          s.col[q + 3] = Math.min(1, u * 30) * Math.min(1, (1 - u) * 3) * 0.9
        }
      }
      s.pa.needsUpdate = true
      s.ca.needsUpdate = true
      // clippings flung out of the chute on the right-hand side, arcing out and falling behind
      k.toRider(k.bike, chute.set(-0.6, 0.14, 0.16))
      for (let i = 0; i < 40; i++) {
        const age = (t * 1.6 + hash(i, 3)) % 1
        const out = 0.2 + hash(i, 4) * 0.5
        w.set(chute.x - age * out, chute.y + Math.sin(age * Math.PI) * (0.15 + hash(i, 5) * 0.2) - age * 0.1, chute.z - age * (0.6 + hash(i, 6)))
        k.onRoad(w)
        bits.set(i, w.x, Math.max(0.01, w.y), w.z, i % 3 ? '#7fc95a' : '#b9ec8e', 0.95 * (1 - age), 0.035)
      }
      bits.done()
    },
  }
}

/** Bubbles off the bathtub's foam, drifting up, and back over the road while it rolls. */
function tubBubbles(k: Kx) {
  const n = 22
  const geo = new THREE.SphereGeometry(1, 14, 10)
  const m = new THREE.MeshStandardMaterial({ color: '#d8f2ff', transparent: true, opacity: 0.4, roughness: 0.05, metalness: 0.3, emissive: '#2a4a6a', depthWrite: false })
  const inst = new THREE.InstancedMesh(geo, m, n)
  inst.frustumCulled = false
  const mtx = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const w = v()
  const s = v()
  return {
    objs: world(k, inst),
    update(t: number) {
      const r = k.ride
      inst.visible = !r.still
      if (r.still) return
      const drift = r.moving || r.preview ? 2.6 : 0.2
      for (let i = 0; i < n; i++) {
        const age = (t * 0.32 + hash(i, 1)) % 1
        const size = (0.025 + hash(i, 2) * 0.05) * Math.min(1, age * 6)
        k.onRoad(w.set((hash(i, 3) - 0.5) * 0.6 + Math.sin(t * 1.7 + i) * 0.05, 0.85 + age * 1.6, (hash(i, 4) - 0.6) * 1.2 - age * drift))
        mtx.compose(w, q, s.set(size, size, size))
        inst.setMatrixAt(i, mtx)
      }
      inst.instanceMatrix.needsUpdate = true
    },
  }
}
