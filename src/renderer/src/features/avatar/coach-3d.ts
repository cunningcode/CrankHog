import * as THREE from 'three'
import type { CoachFace } from '@core/avatar/coaches'
import type { Look } from '@core/wardrobe'
import { EYES, type RiderRig } from '../journeys/rider/rider-rig'

// A coach off the bike in 3D (core/avatar/coaches.ts): their hat, specs,
// moustache, tie or bowtie, headset, ears, spikes, chins and build, on the
// road's own RiderRig standing bare-headed (RigOptions.bareHead). The face
// itself (eyes, brows, mouth) is avatar-3d.ts's Face, told the coach's.
//
// Built in the rig's rest pose (standing as modelled, +Z forward, Y up,
// metres) round the head and the eyes, then put on the bone it moves with.

/**
 * How the rig paints the head: a full head of hair, a bald top with a fringe, or none. A hat goes on over the hair. In
 * 3D a buzz, a parting and a tidy cut are the same painted hair; only the pixel avatar draws them apart.
 */
export function bareHeadFor(f: CoachFace): 'hair' | 'bald' | 'none' {
  return f.hair === 'none' ? 'none' : f.hair === 'bald' ? 'bald' : 'hair'
}

const felt = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide })
const shiny = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.65 })
const matte = (color: string, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness })
const deg = (d: number) => (d * Math.PI) / 180

/** How much a wide coach's waist grows at its widest: across, out in front, and out behind (shares of its own size). */
export const BELLY = { across: 0.4, front: 1.3, back: 0.15 }

/**
 * How much of the belly a point `y` up the body gets, from nothing at the hips (`hip`) to all of it a little below the
 * middle of the waist, and back to nothing at the chest (`chest`).
 */
export function bellyAt(y: number, hip: number, chest: number): number {
  if (y <= hip || y >= chest) return 0
  const u = (y - hip) / (chest - hip)
  // the most just under halfway, so it sits low, as a belly does
  return Math.sin(Math.PI * Math.pow(u, 0.85)) ** 2
}

/**
 * Gives a wide coach a belly by moving the body's own vertices, in the copy of its geometry each rig paints
 * (kit-paint.ts): those of the hips, waist and chest, out from the middle of the body at their height, most at the
 * waist and nothing at the hips or the chest. The skeleton is untouched, so the head, arms and everything worn on them
 * stay exactly where they are. The jersey's pattern keeps to the body as modelled (its `rest` attribute).
 */
function widenWaist(rig: RiderRig): void {
  let mesh: THREE.SkinnedMesh | null = null
  rig.model.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh
  })
  if (!mesh) return
  const m: THREE.SkinnedMesh = mesh
  rig.posed(() => {
    rig.toRest()
    const y = (n: string) => rig.bone(n).getWorldPosition(new THREE.Vector3()).y
    const hip = y('thigh_l')
    const chest = y('spine_03')
    const pos = m.geometry.getAttribute('position')
    const idx = m.geometry.getAttribute('skinIndex')
    const wt = m.geometry.getAttribute('skinWeight')
    const names = m.skeleton.bones.map((b) => b.name)
    const toWorld = m.matrixWorld
    const toLocal = toWorld.clone().invert()
    const v = new THREE.Vector3()
    // the torso only: the vertices that move mostly with the hips or the spine (never an arm, whatever its rest pose)
    const torso: number[] = []
    for (let i = 0; i < pos.count; i++) {
      let best = 0
      for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, best)) best = k
      const bone = names[idx.getComponent(i, best)] ?? ''
      if (bone === 'pelvis' || bone.startsWith('spine_')) torso.push(i)
    }
    // the middle of the body front to back, a centimetre band at a time
    const band = (h: number) => Math.round(h * 100)
    const span = new Map<number, [number, number]>()
    for (const i of torso) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toWorld)
      if (Math.abs(v.x) > 0.05) continue
      const b = band(v.y)
      const [lo, hi] = span.get(b) ?? [Infinity, -Infinity]
      span.set(b, [Math.min(lo, v.z), Math.max(hi, v.z)])
    }
    for (const i of torso) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toWorld)
      const w = bellyAt(v.y, hip, chest)
      if (w === 0) continue
      const [lo, hi] = span.get(band(v.y)) ?? [v.z, v.z]
      const mid = (lo + hi) / 2
      v.x *= 1 + BELLY.across * w
      v.z = mid + (v.z - mid) * (1 + (v.z > mid ? BELLY.front : BELLY.back) * w)
      v.applyMatrix4(toLocal)
      pos.setXYZ(i, v.x, v.y, v.z)
    }
    pos.needsUpdate = true
    m.geometry.computeBoundingBox()
    m.geometry.computeBoundingSphere()
  })
}

/** The front of the body down its middle at height `y`, standing as modelled (rig space, m). */
function frontAt(rig: RiderRig, y: number): number {
  let mesh: THREE.SkinnedMesh | null = null
  rig.model.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh
  })
  if (!mesh) return 0.1
  const m: THREE.SkinnedMesh = mesh
  const pos = m.geometry.getAttribute('position')
  const v = new THREE.Vector3()
  let front = -Infinity
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
    if (Math.abs(v.x) < 0.03 && Math.abs(v.y - y) < 0.012) front = Math.max(front, v.z)
  }
  return Number.isFinite(front) ? front : 0.1
}

/** Puts the coach's things on the rig: on the head, the neck and the chest, and gives a wide one a belly. */
export function dressCoach(rig: RiderRig, f: CoachFace, look: Look): void {
  const skin = look.body.skin
  const eyes = EYES[rig.sex]
  const c = rig.headCentre
  const top = rig.headTop
  const head = new THREE.Group()
  const chest = new THREE.Group()

  // ---- the hat
  const hat = f.hatColour ?? '#5b616b'
  const trim = f.hatTrim ?? '#1b1d22'
  switch (f.hat) {
    case 'campaign': {
      // the drill instructor's: a wide flat brim and a crown pinched to a peak
      // built round where the brim meets the head, and tipped there: worn low over the eyes
      const g = new THREE.Group()
      g.position.set(0, top - 0.058, c.z + 0.008)
      g.rotation.x = deg(3)
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.13, 4, 1), felt(hat))
      crown.rotation.y = Math.PI / 4
      crown.position.y = 0.065
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.136, 0.022, 4, 1, true), felt(trim))
      band.rotation.y = Math.PI / 4
      band.position.y = 0.011
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.007, 40), felt(hat))
      g.add(crown, band, brim)
      head.add(g)
      break
    }
    case 'crown': {
      const gold = shiny(hat)
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.08, 0.05, 32, 1, true), gold)
      ring.position.set(0, top - 0.012, c.z)
      head.add(ring)
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2
        const point = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.045, 8), gold)
        point.position.set(Math.sin(a) * 0.084, top + 0.034, c.z + Math.cos(a) * 0.084)
        head.add(point)
        const gem = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), shiny(trim))
        gem.position.set(Math.sin(a) * 0.088, top - 0.012, c.z + Math.cos(a) * 0.088)
        head.add(gem)
      }
      break
    }
    case 'sweatband': {
      // snug round the forehead, just above the brows
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.0085, 10, 40), felt(hat))
      band.rotation.x = Math.PI / 2
      band.scale.set(1, 1.2, 1.6)
      band.position.set(0, eyes.y + 0.04, c.z - 0.004)
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.0035, 8, 40), felt(trim))
      stripe.rotation.x = Math.PI / 2
      stripe.scale.set(1, 1.2, 1)
      stripe.position.copy(band.position)
      head.add(band, stripe)
      break
    }
    case 'safari': {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.104, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), felt(hat))
      dome.scale.set(1, 0.78, 1.14)
      dome.position.set(0, top - 0.064, c.z)
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.106, 0.02, 32, 1, true), felt(trim))
      band.scale.set(1, 1, 1.14)
      band.position.set(0, top - 0.054, c.z)
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.006, 40), felt(hat))
      brim.scale.set(1, 1, 1.08)
      brim.position.set(0, top - 0.064, c.z)
      head.add(dome, band, brim)
      break
    }
    case 'bucket': {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.098, 0.075, 32), felt(hat))
      crown.scale.set(1, 1, 1.12)
      crown.position.set(0, top - 0.005, c.z)
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.1, 0.014, 32, 1, true), felt(trim))
      band.scale.set(1, 1, 1.12)
      band.position.set(0, top - 0.038, c.z)
      // the brim drooping all round
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.045, 36, 1, true), felt(hat))
      brim.scale.set(1, 1, 1.1)
      brim.position.set(0, top - 0.065, c.z)
      head.add(crown, band, brim)
      break
    }
    case 'santa': {
      // the Hogbucks shop's Santa suit (core/avatar/coach-outfits.ts): a red cone flopping over to one side, a white fur
      // brim and a bobble at the tip
      const red = felt(hat)
      const fur = matte(trim, 0.95)
      const brim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.018, 10, 36), fur)
      brim.rotation.x = Math.PI / 2
      brim.scale.set(1, 1.12, 1)
      brim.position.set(0, top - 0.035, c.z)
      const cone = new THREE.Group()
      cone.position.set(0, top - 0.03, c.z)
      cone.rotation.z = deg(-38)
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.2, 24), red)
      body.position.y = 0.1
      const bobble = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), fur)
      bobble.position.y = 0.205
      cone.add(body, bobble)
      head.add(brim, cone)
      break
    }
    case 'laurel': {
      // the toga's laurel wreath: leaves round the brow in two sprays meeting at the front, a gold tie there
      const leaf = matte(hat, 0.7)
      const dark = matte(trim, 0.7)
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + Math.PI / 18
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), i % 2 ? dark : leaf)
        m.scale.set(1, 0.45, 1.6)
        m.position.set(Math.sin(a) * 0.088, eyes.y + 0.062 + Math.cos(a * 2) * 0.004, c.z + Math.cos(a) * 0.098)
        m.rotation.y = a + Math.PI / 2
        m.rotation.z = deg(i % 2 ? 25 : -25)
        head.add(m)
      }
      const tie = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), shiny('#d9a82a'))
      tie.position.set(0, eyes.y + 0.062, c.z + 0.1)
      head.add(tie)
      break
    }
  }

  // ---- what sits on the face
  if (f.specs) {
    const frame = matte(f.specs.frame, 0.4)
    const glass = new THREE.MeshStandardMaterial({ color: '#dcebf5', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.28 })
    const z = eyes.z + 0.014
    for (const sx of [-1, 1]) {
      const x = sx * (eyes.x + 0.002)
      if (f.specs.shape === 'round') {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0022, 8, 28), frame)
        rim.position.set(x, eyes.y, z)
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 24), glass)
        lens.position.set(x, eyes.y, z - 0.001)
        head.add(rim, lens)
      } else {
        // square frames, a bar over each eye heavier than the rest
        for (const [w, h, dx, dy] of [
          [0.04, 0.005, 0, 0.0145],
          [0.04, 0.003, 0, -0.0145],
          [0.003, 0.03, -0.0195, 0],
          [0.003, 0.03, 0.0195, 0],
        ] as const) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.004), frame)
          bar.position.set(x + dx, eyes.y + dy, z)
          head.add(bar)
        }
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.038, 0.028), glass)
        lens.position.set(x, eyes.y, z - 0.001)
        head.add(lens)
      }
      // the arm back to the ear
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.09), frame)
      arm.position.set(sx * 0.073, eyes.y + 0.004, z - 0.05)
      arm.rotation.y = sx * deg(-6)
      head.add(arm)
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.003, 0.003), frame)
    bridge.position.set(0, eyes.y + 0.004, z + 0.002)
    head.add(bridge)
  }
  if (f.moustache) {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.0055, 0.032, 4, 10), matte(f.moustache, 0.9))
    m.rotation.z = Math.PI / 2
    m.scale.set(1, 1, 0.7)
    m.position.set(0, eyes.y - 0.057, eyes.z + 0.012)
    head.add(m)
  }
  if (f.headset) {
    const black = matte('#1b1d22', 0.4)
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 20), black)
    ear.rotation.z = Math.PI / 2
    ear.position.set(-0.083, eyes.y - 0.02, c.z)
    const boom = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.086, eyes.y - 0.03, c.z + 0.01), new THREE.Vector3(-0.075, eyes.y - 0.07, eyes.z - 0.03), new THREE.Vector3(-0.028, eyes.y - 0.078, eyes.z + 0.012)]), 12, 0.0022, 6),
      black,
    )
    const mic = new THREE.Mesh(new THREE.SphereGeometry(0.007, 10, 8), black)
    mic.position.set(-0.026, eyes.y - 0.078, eyes.z + 0.014)
    head.add(ear, boom, mic)
  }
  if (f.sweat) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), new THREE.MeshStandardMaterial({ color: '#9fd0f0', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.85 }))
    drop.scale.set(1, 1.5, 0.6)
    drop.position.set(0.058, eyes.y + 0.035, eyes.z - 0.004)
    head.add(drop)
  }
  if (f.ears === 'trumpet') {
    // Shrek's: little trumpets out of the sides of the head, opening up and out
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.007, 0.055, 16, 1, true), new THREE.MeshStandardMaterial({ color: skin, roughness: 0.7, side: THREE.DoubleSide }))
      ear.position.set(sx * 0.098, eyes.y + 0.02, c.z - 0.01)
      ear.rotation.z = sx * deg(-62)
      head.add(ear)
    }
  }
  if (f.spikes) {
    const mat = matte(f.spikes, 0.7)
    for (const [x, z, h, lean] of [
      [0, 0.04, 0.06, 10],
      [0, -0.01, 0.07, 0],
      [0, -0.06, 0.055, -15],
      [-0.045, 0.02, 0.05, 20],
      [0.045, 0.02, 0.05, 20],
      [-0.05, -0.04, 0.045, 25],
      [0.05, -0.04, 0.045, 25],
    ] as const) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.016, h, 8), mat)
      spike.position.set(x, top - 0.01 + h / 2 - 0.012, c.z + z)
      // leaning out from the middle of the head
      spike.rotation.set(deg(lean) * Math.sign(z || 1), 0, x === 0 ? 0 : -Math.sign(x) * deg(lean))
      head.add(spike)
    }
  }
  if (f.eyes === 'none' && f.mouth === 'none') {
    // no face at all: a smooth mask over the modelled nose and lips
    const mask = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20, 0, Math.PI), matte(skin, 0.55))
    mask.scale.set(0.08, 0.118, 0.14)
    mask.position.set(0, eyes.y - 0.018, c.z - 0.004)
    head.add(mask)
  }
  if (f.chins) {
    const chin = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), matte(skin, 0.7))
    chin.scale.set(0.05, 0.022, 0.045)
    chin.position.set(0, eyes.y - 0.105, eyes.z - 0.03)
    head.add(chin)
  }

  // ---- under the chin, on the chest
  if (f.neck) {
    rig.posed(() => {
      rig.toRest()
      const neck = rig.bone('neck_01').getWorldPosition(new THREE.Vector3())
      const colour = matte(f.neck!.colour, 0.55)
      // at the base of the throat, just proud of the jersey
      const y = neck.y - 0.03
      const front = frontAt(rig, y) + 0.008
      if (f.neck!.kind === 'bowtie') {
        for (const sx of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.03, 4), colour)
          wing.rotation.z = sx * (Math.PI / 2)
          wing.scale.set(1, 1, 0.5)
          wing.position.set(sx * 0.016, y, front)
          chest.add(wing)
        }
        const knot = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.012, 0.01), colour)
        knot.position.set(0, y, front + 0.003)
        chest.add(knot)
      } else if (f.neck!.kind === 'tie') {
        const knot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.01), colour)
        knot.position.set(0, y, front)
        // the blade lies on the chest all the way down
        const lowY = y - 0.2
        const low = frontAt(rig, lowY) + 0.006
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.205, 0.005), colour)
        blade.position.set(0, (y + lowY) / 2 - 0.008, (front + low) / 2)
        blade.rotation.x = Math.atan2(low - front, 0.2)
        chest.add(knot, blade)
      } else {
        // an open collar: two points either side of the neck
        for (const sx of [-1, 1]) {
          const point = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.006, 0.03), colour)
          point.position.set(sx * 0.03, y + 0.008, front - 0.01)
          point.rotation.set(deg(-20), sx * deg(25), sx * deg(-28))
          chest.add(point)
        }
      }
    })
  }

  rig.posed(() => {
    rig.toRest()
    rig.root.add(head)
    rig.bone('Head').attach(head)
    if (chest.children.length > 0) {
      rig.root.add(chest)
      rig.bone('spine_03').attach(chest)
    }
  })

  // a belly: the body's own shape, never its bones (they're tilted at rest, and scaling one shears all above it)
  if (f.wide) widenWaist(rig)
}
