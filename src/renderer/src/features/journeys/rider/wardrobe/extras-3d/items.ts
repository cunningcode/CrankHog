// Every extra of the minutes ladder in 3D, by item id: hats and face pieces on
// the head's frame, back pieces on the spine's, bike bits and wheels on the
// bike, and pets, trails and auras in the rider's own frame (`k.scene`, which
// follows them down the road). Ported from the approved 3D mockups (December
// 2026); the costumes are jersey paints (kit-paint.ts).
import * as THREE from 'three'
import type { Item3 } from './frame'
import { SHIELD_REACH, spartanShield } from '../spartan/shield'
import { back, bird, helmetUp, box, breath, C, canvasTex, crPoint, dragon, FIRE, flag, hash, head, lay, mat, mesh, noteSprite, onBike, Particles, retaper, rod, soft, sphere, strapAcross, sword, taper, TAU, textSprite, v, type V3, world } from './kit'

export const ITEMS: Record<string, Item3> = {
  // ---- the Hogbucks shop (core/hogbucks/shop.ts) ----
  'hat.googly': { build(k) {
    // two googly eyes stuck on the helmet's front, over the brow; the pupils roll with the bumps and settle when still
    const e = k.eyes
    const g = new THREE.Group()
    const white = mat('#f4f4f0', { rough: 0.35 })
    const black = mat('#1b1d22', { rough: 0.6 })
    const pupils: THREE.Mesh[] = []
    for (const d of [-1, 1]) {
      // out on the shell over the brow: the helmet stands well proud of the eyes there
      const at: [number, number, number] = [d * 0.036, e.y + 0.06, e.z + 0.06]
      const eye = sphere(0.024, white, at, [1, 1, 0.45], 16)
      const pupil = mesh(new THREE.CircleGeometry(0.011, 16), black, [at[0], at[1], at[2] + 0.012])
      pupils.push(pupil)
      g.add(eye, pupil)
    }
    return {
      objs: head(k, g),
      update(t) {
        const r = k.ride
        const roll = r.still ? 0 : (r.moving || r.preview ? 0.009 : 0.003)
        pupils.forEach((p, i) => {
          const a = t * 6.5 + i * 1.3
          p.position.x = (i === 0 ? -0.036 : 0.036) + Math.sin(a) * roll
          p.position.y = e.y + 0.06 - Math.abs(Math.cos(a)) * roll * 0.6
        })
      },
    }
  } },
  'hat.duck': { build(k) {
    // a rubber duck sitting on the helmet's crown, looking down the road; it rocks on every bump and settles when still
    const g = new THREE.Group()
    const duck = new THREE.Group()
    const yellow = mat('#ffd23f', { rough: 0.3 })
    duck.add(sphere(0.062, yellow, [0, 0.045, -0.01], [0.9, 0.72, 1.18], 20))
    duck.add(mesh(new THREE.ConeGeometry(0.02, 0.05, 10), yellow, [0, 0.085, -0.075], [-0.9, 0, 0]))
    duck.add(sphere(0.04, yellow, [0, 0.112, 0.04], undefined, 18))
    duck.add(sphere(0.022, mat('#ec7a1c', { rough: 0.4 }), [0, 0.102, 0.08], [1.1, 0.45, 1.25], 12))
    for (const sx of [-1, 1]) {
      duck.add(sphere(0.007, mat('#1b1d22', { rough: 0.3 }), [sx * 0.024, 0.124, 0.068], undefined, 8))
      // the wings, a little proud of the body
      duck.add(sphere(0.03, mat('#e0a81e', { rough: 0.4 }), [sx * 0.05, 0.05, -0.012], [0.35, 0.6, 1], 12))
    }
    // a big bath duck, so it reads from the chase camera
    duck.scale.setScalar(1.5)
    g.add(duck)
    g.position.set(0, k.helmTop - 0.018, 0.005)
    return {
      objs: head(k, g),
      update(t) {
        const r = k.ride
        const amp = r.still ? 0 : r.preview ? 1 : r.moving ? Math.min(1.3, 0.45 + r.speedMps / 12) : 0.2
        duck.rotation.z = Math.sin(t * 6.5) * 0.2 * amp
        duck.rotation.x = Math.sin(t * 4.7 + 1) * 0.12 * amp
        duck.position.y = Math.max(0, Math.sin(t * 9.4)) * 0.008 * amp
      },
    }
  } },
  'hat.beanie': { build(k) {
    // a striped beanie pulled over the helmet, on the helmet itself so it sits as the helmet does (worn up, or not), a
    // button and a stalk on the crown and a propeller twice the minutes ladder's cap's, turning with the rider's speed
    const stripes = canvasTex(16, 256, (g) => {
      const cols = ['#e0383b', '#f2c230', '#2456c9', '#37b858']
      for (let i = 0; i < 9; i++) {
        g.fillStyle = cols[i % 4]!
        g.fillRect(0, i * 25, 16, 25)
      }
      g.fillStyle = '#1b2a4a'
      g.fillRect(0, 222, 16, 34)
    })
    const g = new THREE.Group()
    const on = k.helmet ?? k.head
    const base = k.helmet ? 0 : k.helmTop - 0.104
    g.add(mesh(new THREE.SphereGeometry(0.128, 32, 16, 0, TAU, 0, Math.PI * 0.55), mat('#ffffff', { map: stripes, rough: 0.95 }), [0, base, -0.004], undefined, [1.02, 0.95, 1.22]))
    g.add(sphere(0.016, mat('#f2c230', { rough: 0.5 }), [0, base + 0.122, 0], undefined, 12))
    g.add(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.045, 8), mat('#2a2f3c', { metal: 0.5, rough: 0.4 }), [0, base + 0.15, 0]))
    const prop = new THREE.Group()
    prop.position.set(0, base + 0.175, 0)
    for (const [sx, c] of [[-1, '#e0383b'], [1, '#2456c9']] as const) {
      const blade = box(0.17, 0.006, 0.042, mat(c, { rough: 0.45 }), [sx * 0.092, 0, 0], [sx * 0.25, 0, 0])
      prop.add(blade)
    }
    prop.add(sphere(0.012, mat('#f2c230', { rough: 0.4 }), [0, 0.004, 0], undefined, 10))
    g.add(prop)
    on.add(g)
    return {
      objs: [g],
      update(_t, dt) {
        const r = k.ride
        prop.rotation.y = (prop.rotation.y + (r.preview ? 9 : 1.6 + 2.6 * (r.moving ? r.speedMps : 0)) * dt) % TAU
      },
    }
  } },
  'back.hero-cape': { build(k) {
    // the shop's superhero cape: purple cut in three points, a gold collar and hem, and on the back a gold diamond with
    // the bolt across it; it streams out and billows harder the faster the rider goes
    const W = 0.56
    const H = 0.82
    const tex = canvasTex(256, 384, (g) => {
      g.fillStyle = '#5b2fa8'
      g.beginPath()
      g.moveTo(40, 0)
      g.lineTo(216, 0)
      g.lineTo(256, 330)
      g.lineTo(214, 384)
      g.lineTo(171, 330)
      g.lineTo(128, 384)
      g.lineTo(85, 330)
      g.lineTo(42, 384)
      g.lineTo(0, 330)
      g.closePath()
      g.fill()
      g.strokeStyle = '#f2c230'
      g.lineWidth = 10
      g.stroke()
      g.fillStyle = '#f2c230'
      g.fillRect(36, 0, 184, 22)
      g.beginPath()
      g.moveTo(128, 92)
      g.lineTo(186, 150)
      g.lineTo(128, 208)
      g.lineTo(70, 150)
      g.closePath()
      g.fill()
      g.fillStyle = '#c8102e'
      g.beginPath()
      g.moveTo(140, 108)
      g.lineTo(110, 156)
      g.lineTo(130, 156)
      g.lineTo(114, 194)
      g.lineTo(150, 142)
      g.lineTo(130, 142)
      g.closePath()
      g.fill()
    })
    const geo = new THREE.PlaneGeometry(W, H, 12, 20)
    geo.translate(0, -H / 2, 0)
    const base = (geo.getAttribute('position') as THREE.BufferAttribute).array.slice()
    // the emblem faces back, the way the cape is seen: the plane turned round
    const c = mesh(geo, mat('#ffffff', { map: tex, side: THREE.DoubleSide, rough: 0.8 }), [0, 0.18, k.backZ - 0.03], [0, Math.PI, 0])
    ;(c.material as THREE.MeshStandardMaterial).alphaTest = 0.5
    // the collar: a gold half ring round the back of the neck, standing up off the shoulders
    const collar = mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 24, Math.PI), mat(C.gold, { metal: 0.6, rough: 0.3 }), [0, 0.19, k.backZ + 0.08], [-Math.PI / 2 + 0.45, 0, 0], [1, 1, 0.85])
    return {
      objs: back(k, c, collar),
      update(t) {
        const r = k.ride
        // how hard it billows and how far it streams out: hanging near still, flying at speed
        const s = r.preview ? 1 : Math.max(0.12, Math.min(1.5, r.speedMps / 9))
        const pos = geo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3]!
          const y = base[i * 3 + 1]!
          const d = -y / H
          const flap = Math.sin(t * (4 + 4 * s) - d * 7 + x * 5) * 0.06 * s * d
          // down the back (the frame leans with the rider, so that's down and back), lifting off it at speed
          pos.setXYZ(i, x * (1 + d * 0.5) + Math.sin(t * 5 - d * 6) * 0.025 * d * s, y * (1 - 0.08 * s * d) * (1 - 0.05 * Math.sin(t * 4 + x * 6) * d * s), 0.03 * d + 0.13 * s * d * d + flap - x * x * 1.2 * (1 - d * 0.5))
        }
        pos.needsUpdate = true
        geo.computeVertexNormals()
      },
    }
  } },
  'bits.foam-finger': { build(k) {
    // a giant foam finger on the right hand, held up off the bars, waved at whoever's watching now and then while
    // riding and on a loop off the bike. Built in the hand's rest axes: the fingers down -X, the palm down (-Y)
    const foam = mat('#ffd23f', { rough: 0.95 })
    const shade = mat('#e0a81e', { rough: 0.95 })
    const print = canvasTex(128, 128, (g) => {
      g.fillStyle = '#ffd23f'
      g.fillRect(0, 0, 128, 128)
      g.fillStyle = '#1b2a4a'
      g.font = '900 84px "Saira", "Arial Black", sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('#1', 64, 70)
    })
    const g = new THREE.Group()
    g.add(rod(v(0.12, 0, 0), v(-0.02, 0, 0), 0.048, foam, 0.05, 16))
    g.add(mesh(new THREE.CapsuleGeometry(0.05, 0.08, 6, 14), foam, [-0.08, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1.25]))
    g.add(mesh(new THREE.CapsuleGeometry(0.03, 0.17, 6, 12), foam, [-0.24, 0, 0.032], [0, 0, Math.PI / 2]))
    g.add(mesh(new THREE.CapsuleGeometry(0.022, 0.04, 4, 10), shade, [-0.07, 0, 0.075], [0.6, 0, Math.PI / 2]))
    for (const sy of [-1, 1]) g.add(mesh(new THREE.PlaneGeometry(0.1, 0.1), mat('#ffffff', { map: print, rough: 0.95 }), [-0.08, sy * 0.052, -0.005], [sy * -Math.PI / 2, 0, sy > 0 ? Math.PI / 2 : -Math.PI / 2]))
    // giant: half again a hand's size, from the wrist
    g.scale.setScalar(1.3)
    k.hand.add(g)
    // every frame: scratch vectors, never new ones
    const sh = v()
    const target = v()
    const hint = v(-1, -0.25, 0.1)
    const tip = v()
    return {
      objs: [g],
      pose(t) {
        const r = k.ride
        // waving now and then on the road, on a loop off it; held up still under Reduce Motion
        const c = r.preview ? t % 3 : t % 7.5
        const on = r.preview ? 2 : 1.6
        const wave = r.still || c > on ? 0 : Math.sin((c / on) * Math.PI * 4)
        const rig = k.rig
        rig.posed(() => {
          rig.bone('upperarm_r').getWorldPosition(sh)
          // up off the bars, a little out and forward of the shoulder, the finger pointing at the sky
          target.set(sh.x - 0.12 - wave * 0.1, sh.y + 0.36, sh.z + 0.2)
          tip.set(target.x - wave * 0.12, target.y + 0.2, target.z + 0.05)
          rig.reach('arm', 'r', target, hint, tip)
        })
      },
    }
  } },
  // ---- the brainrot set (a secret: core/rot/trigger.ts) ----
  'hat.cappuccino': { build(k) {
    const g = new THREE.Group()
    const china = mat('#f4f4f0', { rough: 0.25 })
    g.add(mesh(new THREE.CylinderGeometry(0.115, 0.11, 0.012, 28), china, [0, 0.006, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.09, 28, 1, true), mat('#f4f4f0', { rough: 0.25, side: THREE.DoubleSide }), [0, 0.057, 0]))
    g.add(mesh(new THREE.CircleGeometry(0.073, 28), mat('#f3e3c6', { rough: 0.9 }), [0, 0.096, 0], [-Math.PI / 2, 0, 0]))
    g.add(mesh(new THREE.TorusGeometry(0.066, 0.006, 8, 28), mat('#8a5a33', { rough: 0.8 }), [0, 0.097, 0], [Math.PI / 2, 0, 0]))
    g.add(mesh(new THREE.TorusGeometry(0.028, 0.009, 8, 16, Math.PI), china, [0.074, 0.058, 0], [0, 0, -Math.PI / 2]))
    g.position.set(0, k.helmTop - 0.015, 0)
    return { objs: head(k, g) }
  } },
  'face.tape': { build(k) {
    // over the lips, just under where the moustache goes
    const e = k.eyes, y = e.y - 0.072, z = e.z + 0.012
    const tape = mat('#f2ede0', { rough: 0.9 })
    const g = new THREE.Group()
    g.add(box(0.072, 0.022, 0.004, tape, [0, y, z], [0, 0, 0.35]), box(0.072, 0.022, 0.004, tape, [0, y, z + 0.001], [0, 0, -0.35]))
    return { objs: head(k, g) }
  } },
  'back.bat': { build(k) {
    const z = k.backZ - 0.05
    const g = new THREE.Group()
    g.add(mesh(new THREE.CylinderGeometry(0.045, 0.016, 0.6, 18), mat('#b07a45', { rough: 0.55 })))
    g.add(mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.12, 12), mat('#2a2f3c', { rough: 0.9 }), [0, -0.22, 0]))
    g.add(sphere(0.024, mat('#7a5230', { rough: 0.6 }), [0, -0.305, 0], [1, 0.5, 1], 12))
    lay(g, v(0.2, -0.3, z), v(-0.18, 0.32, z))
    g.position.lerp(v(0.01, 0.01, z), 0.5)
    return { objs: back(k, g, strapAcross(k)) }
  } },
  'back.shield': { build(k) {
    // the Spartan's round shield, its rim just off his back and its face to the road behind, over the breastplate's cape
    const g = new THREE.Group()
    const disc = spartanShield()
    disc.position.set(0, -0.1, k.backZ - 0.07)
    disc.rotation.set(0.05, Math.PI, 0, 'YXZ')
    g.add(disc)
    const { cape } = k.rig
    // its strap goes higher over the shoulder than the others': there's a breastplate under it
    const z = k.backZ
    const strap = new THREE.Mesh(taper([v(-0.15, 0.1, z - 0.02), v(-0.135, 0.235, -0.02), v(-0.115, 0.2, 0.09), v(0, 0.05, 0.145), v(0.13, -0.2, 0.135), v(0.185, -0.3, z + 0.08), v(0.1, -0.2, z - 0.03)], 0.012, 0.012, { radial: 4, segs: 60 }), mat(C.leather, { rough: 0.8 }))
    return {
      objs: back(k, g, strap),
      show: () => { if (cape) cape.over = { disc, r: SHIELD_REACH } },
      hide: () => { if (cape) cape.over = null },
    }
  } },
  'bits.plate67': { build(k) {
    const tex = canvasTex(128, 96, (g) => { g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 128, 96); g.strokeStyle = '#1b1d22'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 90); g.fillStyle = '#1b1d22'; g.font = '900 64px "Saira", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('67', 64, 52) })
    const face = mat('#ffffff', { map: tex, rough: 0.6 })
    // out in front of the bars like a cyclo-cross plate: a thin white board, its two faces back to back so it reads 67
    // from the chase camera too, never 76 the wrong way round
    const g = new THREE.Group()
    g.add(box(0.2, 0.15, 0.006, mat('#f4f4f0', { rough: 0.6 })))
    g.add(mesh(new THREE.PlaneGeometry(0.2, 0.15), face, [0, 0, 0.0035]), mesh(new THREE.PlaneGeometry(0.2, 0.15), face, [0, 0, -0.0035], [0, Math.PI, 0]))
    g.position.copy(k.bar).add(v(0, -0.03, 0.15))
    return { objs: onBike(k, g) }
  } },
  'trail.sixseven': { build(k) {
    const six = textSprite('6', '#fffb00', 0.22), seven = textSprite('7', '#00ffea', 0.22)
    const sprites = [six, seven, ...Array.from({ length: 12 }, (_, i) => { const b = i % 2 ? seven : six; const c = new THREE.Sprite((b.material as THREE.SpriteMaterial).clone()); c.scale.copy(b.scale); return c })]
    const w = v()
    return {
      objs: world(k, ...sprites),
      update(t) {
        sprites.forEach((sp, i) => {
          const age = (t * 0.3 + hash(i, 1)) % 1
          // close behind the back wheel and spread either side, so the chase camera (3.7 m back) sees them rise past
          sp.position.copy(k.onRoad(w.set((hash(i, 3) - 0.5) * 1.6 + Math.sin(t * 2 + i) * 0.1, 0.35 + age * 1.5, -0.5 - age * 2.6)))
          ;(sp.material as THREE.SpriteMaterial).opacity = Math.sin(age * Math.PI)
        })
      },
    }
  } },
  'pet.shark': { build(k) {
    const g = new THREE.Group()
    const blue = mat('#3f7fd9', { rough: 0.45 }), belly = mat('#dfe9f2', { rough: 0.5 }), shoe = mat('#2456c9', { rough: 0.5 }), sole = mat('#f4f4f0', { rough: 0.6 })
    const body = new THREE.Group()
    body.position.set(0, 0.34, 0)
    g.add(body)
    body.add(sphere(0.13, blue, [0, 0, 0], [0.85, 0.75, 2.2]))
    body.add(sphere(0.12, belly, [0, -0.035, 0.02], [0.78, 0.6, 2.0]))
    body.add(mesh(new THREE.ConeGeometry(0.06, 0.16, 4), blue, [0, 0.14, -0.02], [-0.5, 0, 0], [0.4, 1, 1.4]))
    body.add(mesh(new THREE.ConeGeometry(0.05, 0.18, 4), blue, [0, 0.07, -0.32], [-0.9, 0, 0], [0.4, 1, 1]))
    body.add(mesh(new THREE.ConeGeometry(0.04, 0.12, 4), blue, [0, -0.05, -0.3], [-2.3, 0, 0], [0.4, 1, 1]))
    for (const sx of [-1, 1]) body.add(sphere(0.016, mat('#111111'), [sx * 0.075, 0.04, 0.2], undefined, 8))
    body.add(box(0.1, 0.012, 0.02, mat('#f4f4f0'), [0, -0.04, 0.26]))
    // three legs, each in a trainer
    const legs = ([[-0.05, 0.1], [0.05, 0.1], [0, -0.12]] as const).map(([x, z]) => {
      const l = new THREE.Group()
      l.position.set(x, 0.24, z)
      l.add(rod(v(), v(0, -0.17, 0), 0.018, blue), box(0.05, 0.035, 0.09, shoe, [0, -0.19, 0.02]), box(0.055, 0.012, 0.095, sole, [0, -0.212, 0.02]))
      g.add(l)
      return l
    })
    g.position.set(0.1, 0, -1.8)
    return { head: { obj: body, at: [0, 0.1, 0.18], size: 0.1 }, objs: world(k, g), update(t) { legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 20 + i * 2.1) * 0.7)); body.rotation.z = Math.sin(t * 10) * 0.06; g.position.y = Math.abs(Math.sin(t * 20)) * 0.02 } }
  } },
  'pet.croc': { build(k) {
    const g = new THREE.Group()
    const olive = mat('#6b7a3e', { rough: 0.6 }), green = mat('#3f8f3a', { rough: 0.55 }), grey = mat('#8a94a8', { metal: 0.4, rough: 0.4 }), white = mat('#f4f4f0'), dark = mat('#3a3d44', { metal: 0.5, rough: 0.4 })
    g.add(mesh(new THREE.CapsuleGeometry(0.09, 0.55, 6, 14), olive, [0, 0, -0.05], [Math.PI / 2, 0, 0]))
    // the crocodile's head at the front: a long snout, the jaws open, teeth
    const jaws = new THREE.Group()
    jaws.position.set(0, 0.01, 0.33)
    g.add(jaws)
    jaws.add(box(0.14, 0.05, 0.3, green, [0, 0.025, 0.12]), box(0.13, 0.03, 0.26, green, [0, -0.04, 0.1], [-0.18, 0, 0]))
    for (const sx of [-1, 1]) {
      jaws.add(sphere(0.03, green, [sx * 0.05, 0.06, -0.02], undefined, 10), sphere(0.013, mat('#111111'), [sx * 0.06, 0.08, 0.003], undefined, 8))
      for (let i = 0; i < 5; i++) jaws.add(box(0.012, 0.022, 0.012, white, [sx * 0.062, -0.005, 0.02 + i * 0.05]))
    }
    g.add(box(1.1, 0.02, 0.2, grey, [0, 0, -0.02]), box(0.02, 0.14, 0.1, olive, [0, 0.08, -0.36]), box(0.32, 0.015, 0.08, grey, [0, 0.02, -0.36]))
    const props: THREE.Object3D[] = []
    for (const sx of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 12), dark, [sx * 0.28, -0.02, 0.04], [Math.PI / 2, 0, 0]))
      g.add(mesh(new THREE.CircleGeometry(0.09, 20), mat('#c9ccd1', { opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }), [sx * 0.28, -0.02, 0.125]))
      const p = new THREE.Group()
      p.position.set(sx * 0.28, -0.02, 0.13)
      p.add(box(0.18, 0.015, 0.008, dark))
      props.push(p)
      g.add(p)
    }
    g.position.set(0.9, 1.6, -1.2)
    return { head: { obj: jaws, at: [0, 0.06, 0.05], size: 0.1 }, objs: world(k, g), update(t) { props.forEach((p) => (p.rotation.z = t * 40)); g.position.y = 1.6 + Math.sin(t * 1.5) * 0.05; g.rotation.z = Math.sin(t * 0.8) * 0.08 } }
  } },
  'aura.farming': { build(k) {
    const p = new Particles(50)
    const light = new THREE.PointLight('#b04bff', 2.4, 4)
    light.position.set(0, 1.1, 0.2)
    const plus = textSprite('+1000', '#fffb00', 0.2)
    return {
      objs: world(k, p.obj, light, plus),
      update(t) {
        for (let i = 0; i < 50; i++) { const age = (t * 0.45 + hash(i, 1)) % 1; const a = hash(i, 2) * TAU; p.set(i, Math.cos(a) * (0.35 + hash(i, 3) * 0.3), 0.2 + hash(i, 4) * 1.4 + age * 0.6, 0.1 + Math.sin(a) * 0.5 - age * 0.6, i % 2 ? '#e2a8ff' : '#a83bff', Math.sin(age * Math.PI), 0.05) }
        p.done()
        // +1000 aura every three seconds, rising off the rider
        const c = (t / 3) % 1
        plus.position.set(0.15, 1.9 + c * 0.8, 0.1)
        ;(plus.material as THREE.SpriteMaterial).opacity = c < 0.75 ? 1 - c / 0.75 : 0
        light.intensity = 2 + Math.sin(t * 3) * 0.4
      },
    }
  } },
  // ---- hats (head frame: y up, z forward, origin the head's middle; the helmet's top at helmTop) ----
  'hat.party': { build(k) {
    const tex = canvasTex(256, 256, (g) => { g.fillStyle = '#e0383b'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#f2c230'; for (let i = -256; i < 512; i += 48) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 24, 0); g.lineTo(i + 24 + 128, 256); g.lineTo(i + 128, 256); g.fill() } })
    const g = new THREE.Group()
    g.add(mesh(new THREE.ConeGeometry(0.075, 0.24, 24, 1, true), mat('#ffffff', { map: tex, side: THREE.DoubleSide }), [0, 0.12, 0]))
    g.add(sphere(0.028, mat(C.white, { rough: 1 }), [0, 0.25, 0], undefined, 10))
    g.position.set(0, k.helmTop - 0.02, 0.01); g.rotation.x = -0.2
    return { objs: head(k, g) }
  } },
  'hat.cone': { build(k) {
    const g = new THREE.Group()
    const o = mat('#ff7a1a', { rough: 0.5 }), w = mat('#f4f4f0', { rough: 0.4, emissive: '#666666', ei: 0.3 })
    g.add(mesh(new THREE.CylinderGeometry(0.014, 0.09, 0.3, 24), o, [0, 0.15, 0]))
    for (const [y, r] of [[0.11, 0.0655], [0.19, 0.045]] as const) g.add(mesh(new THREE.CylinderGeometry(r - 0.006, r + 0.002, 0.04, 24), w, [0, y, 0]))
    g.add(box(0.2, 0.025, 0.2, mat('#c45a10'), [0, 0.0, 0]))
    g.position.set(0, k.helmTop - 0.03, 0)
    return { objs: head(k, g) }
  } },
  'hat.foil': { build(k) {
    const geo = new THREE.ConeGeometry(0.11, 0.2, 10, 5)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) { const s = 0.012 * (hash(i, 7) - 0.5); pos.setXYZ(i, pos.getX(i) * (1 + s * 6), pos.getY(i) + s, pos.getZ(i) * (1 - s * 6)) }
    geo.computeVertexNormals()
    const o = mesh(geo, mat('#d6d9de', { metal: 1, rough: 0.25, flat: true }), [0, k.helmTop + 0.07, 0])
    return { objs: head(k, o) }
  } },
  'hat.viking': { build(k) {
    const g = new THREE.Group()
    const ivory = mat('#efe6cf', { rough: 0.5 })
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(taper([v(sx * 0.1, k.helmTop - 0.05, 0.01), v(sx * 0.19, k.helmTop - 0.02, 0.03), v(sx * 0.24, k.helmTop + 0.08, 0.06), v(sx * 0.22, k.helmTop + 0.19, 0.05)], 0.032, 0.004, { radial: 10 }), ivory))
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.012, 6, 32), mat('#8a6d3b', { metal: 0.7, rough: 0.35 })))
    g.children[2]!.rotation.x = Math.PI / 2
    g.children[2]!.position.set(0, k.helmTop - 0.065, 0)
    g.children[2]!.scale.set(1, 1.26, 1)
    return { objs: head(k, g) }
  } },
  'hat.mullet': { build(k) {
    const g = new THREE.Group()
    const hm = mat(C.hair, { rough: 0.9 })
    // nine strands laid again every frame: each keeps its own points, and its length is measured in 24 steps, not
    // three's 200 (its rings move by under a tenth of a millimetre), so swinging makes next to no garbage
    const strands: { geo: THREE.BufferGeometry; x: number; pts: V3[] }[] = []
    for (let i = 0; i < 9; i++) {
      const x = -0.07 + i * 0.0175
      const pts = [v(x, -0.01, -0.09), v(x * 1.1, -0.08, -0.13), v(x * 1.2, -0.16, -0.17), v(x * 1.25, -0.23, -0.23)]
      const geo = taper(pts, 0.022, 0.006, { radial: 6, segs: 12, arc: 24 })
      strands.push({ geo, x, pts })
      g.add(new THREE.Mesh(geo, hm))
    }
    return {
      objs: head(k, g),
      update(t) {
        for (let i = 0; i < strands.length; i++) {
          const { geo, x, pts } = strands[i]!
          pts[1]!.set(x * 1.1, -0.08, -0.13 - 0.01 * Math.sin(t * 6 + i))
          pts[2]!.set(x * 1.2, -0.15, -0.19 - 0.02 * Math.sin(t * 6 + i + 1))
          pts[3]!.set(x * 1.25 + 0.01 * Math.sin(t * 5 + i), -0.2, -0.27 - 0.03 * Math.sin(t * 6 + i + 2))
          retaper(geo, pts)
        }
      },
    }
  } },
  'hat.chef': { build(k) {
    const g = new THREE.Group()
    const w = mat('#f7f7f4', { rough: 0.95 })
    g.add(mesh(new THREE.CylinderGeometry(0.105, 0.11, 0.08, 28), w, [0, 0.03, 0]))
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; g.add(sphere(0.07, w, [Math.cos(a) * 0.065, 0.13, Math.sin(a) * 0.065], undefined, 12)) }
    g.add(sphere(0.085, w, [0, 0.17, 0], undefined, 14))
    g.position.set(0, k.helmTop - 0.02, -0.01)
    g.rotation.z = 0.08
    return { objs: head(k, g) }
  } },
  'hat.devil': { build(k) {
    const g = new THREE.Group()
    const r = mat('#c8102e', { rough: 0.35, emissive: '#3a0008' })
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(taper([v(sx * 0.06, k.helmTop - 0.025, 0.04), v(sx * 0.085, k.helmTop + 0.03, 0.05), v(sx * 0.075, k.helmTop + 0.08, 0.03)], 0.026, 0.002, { radial: 10 }), r))
    return { objs: head(k, g) }
  } },
  'hat.top': { build(k) {
    const g = new THREE.Group()
    const b = mat('#16171b', { rough: 0.5 })
    g.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 32), b, [0, 0, 0], undefined, [1, 1, 1.15]))
    g.add(mesh(new THREE.CylinderGeometry(0.095, 0.092, 0.27, 32), b, [0, 0.14, 0], undefined, [1, 1, 1.15]))
    g.add(mesh(new THREE.CylinderGeometry(0.0935, 0.0935, 0.035, 32), mat('#a8212b'), [0, 0.03, 0], undefined, [1.01, 1, 1.16]))
    g.position.set(0, k.helmTop - 0.02, 0)
    g.rotation.x = -0.12
    return { objs: head(k, g) }
  } },
  'hat.unicorn': { build(k) {
    const g = new THREE.Group()
    g.add(mesh(new THREE.ConeGeometry(0.03, 0.26, 16), mat('#f7f2e6', { rough: 0.3, metal: 0.1 }), [0, 0.13, 0]))
    const hel: V3[] = []
    for (let i = 0; i <= 40; i++) { const u = i / 40; const r = 0.031 * (1 - u); hel.push(v(Math.cos(u * 22) * r, u * 0.25, Math.sin(u * 22) * r)) }
    g.add(new THREE.Mesh(taper(hel, 0.006, 0.002, { radial: 5, segs: 120 }), mat(C.gold, { metal: 0.8, rough: 0.25 })))
    g.position.set(0, k.helmTop - 0.04, 0.1)
    g.rotation.x = 0.75
    return { objs: head(k, g) }
  } },
  'hat.wizard': { build(k) {
    const g = new THREE.Group()
    const n = mat('#3b2a7a', { rough: 0.85 })
    g.add(mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.01, 40), n, [0, 0, 0], undefined, [1, 1, 1.1]))
    const cone = taper([v(0, 0, 0), v(0, 0.15, -0.01), v(0, 0.29, -0.06), v(0, 0.36, -0.16), v(0, 0.33, -0.25)], 0.12, 0.004, { radial: 16, rf: (u) => 0.12 * Math.pow(1 - u, 1.1) + 0.003 })
    const cm = new THREE.Mesh(cone, n)
    g.add(cm)
    g.add(mesh(new THREE.CylinderGeometry(0.115, 0.118, 0.03, 32), mat(C.gold, { metal: 0.6, rough: 0.3 }), [0, 0.02, 0]))
    for (let i = 0; i < 6; i++) { const a = hash(i, 3) * TAU, y = 0.05 + hash(i, 4) * 0.18; const r = 0.12 * (1 - y / 0.36) + 0.004; const s = mesh(new THREE.OctahedronGeometry(0.014), mat(C.gold, { emissive: C.gold, ei: 0.6 }), [Math.cos(a) * r, y, Math.sin(a) * r - y * 0.12]); g.add(s) }
    g.position.set(0, k.helmTop - 0.02, 0)
    const base = [v(0, 0, 0), v(0, 0.15, -0.01), v(0, 0.29, -0.06), v(0, 0.36, -0.16), v(0, 0.33, -0.25)]
    return { objs: head(k, g), update(t) { retaper(cone, base.map((q, i) => (i > 2 ? q.clone().add(v(Math.sin(t * 3) * 0.015 * (i - 2), 0, Math.sin(t * 4) * 0.01 * (i - 2))) : q))) } }
  } },
  'hat.crown': { build(k) {
    const g = new THREE.Group()
    const gold = mat(C.gold, { metal: 0.9, rough: 0.22 })
    g.add(mesh(new THREE.CylinderGeometry(0.105, 0.1, 0.06, 32, 1, true), mat(C.gold, { metal: 0.9, rough: 0.22, side: THREE.DoubleSide }), [0, 0.03, 0], undefined, [1, 1, 1.2]))
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.add(mesh(new THREE.ConeGeometry(0.02, 0.07, 4), gold, [Math.sin(a) * 0.104, 0.09, Math.cos(a) * 0.104 * 1.2])); g.add(sphere(0.011, gold, [Math.sin(a) * 0.104, 0.128, Math.cos(a) * 0.104 * 1.2], undefined, 8)) }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; g.add(sphere(0.015, mat(i % 2 ? '#2997fe' : C.red, { metal: 0.3, rough: 0.1, emissive: i % 2 ? '#0a3070' : '#5a0a0a' }), [Math.sin(a) * 0.108, 0.03, Math.cos(a) * 0.108 * 1.2], undefined, 10)) }
    g.position.set(0, k.helmTop - 0.035, 0)
    return { objs: head(k, g) }
  } },
  'hat.halo': { build(k) {
    const g = new THREE.Group()
    g.add(mesh(new THREE.TorusGeometry(0.12, 0.012, 10, 48), mat('#ffe27a', { emissive: '#ffd34a', ei: 1.6 }), undefined, [Math.PI / 2, 0, 0]))
    g.add(mesh(new THREE.TorusGeometry(0.12, 0.04, 8, 48), mat('#ffd34a', { additive: true, opacity: 0.35 }), undefined, [Math.PI / 2, 0, 0]))
    g.position.set(0, k.helmTop + 0.12, -0.01)
    return { objs: head(k, g), update(t) { g.position.y = k.helmTop + 0.12 + Math.sin(t * 2) * 0.012 } }
  } },

  // ---- face ----
  'face.handlebar': { build(k) {
    const e = k.eyes, y = e.y - 0.062, z = e.z + 0.005
    const g = new THREE.Group()
    const m = mat(C.hair, { rough: 0.9 })
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(taper([v(0, y, z + 0.004), v(sx * 0.025, y - 0.004, z), v(sx * 0.05, y - 0.002, z - 0.012), v(sx * 0.064, y + 0.018, z - 0.022), v(sx * 0.052, y + 0.03, z - 0.022)], 0.011, 0.003, { radial: 8, segs: 24 }), m))
    return { objs: head(k, g) }
  } },
  'face.3d': { build(k) {
    const e = k.eyes
    const g = new THREE.Group()
    const w = mat('#f4f4f0', { rough: 0.8 })
    g.add(box(0.15, 0.04, 0.005, w, [0, e.y + 0.004, e.z + 0.022]))
    g.add(box(0.05, 0.028, 0.006, mat('#e8333a', { opacity: 0.85, emissive: '#5a0a0a' }), [0.035, e.y + 0.003, e.z + 0.026]))
    g.add(box(0.05, 0.028, 0.006, mat('#2fc4e8', { opacity: 0.85, emissive: '#06384a' }), [-0.035, e.y + 0.003, e.z + 0.026]))
    for (const sx of [-1, 1]) g.add(box(0.005, 0.012, 0.14, w, [sx * 0.074, e.y + 0.01, e.z - 0.05]))
    return { objs: head(k, g), ...helmetUp(k) }
  } },
  'face.monocle': { build(k) {
    const e = k.eyes
    const g = new THREE.Group()
    const gold = mat(C.gold, { metal: 0.9, rough: 0.2 })
    g.add(mesh(new THREE.TorusGeometry(0.022, 0.003, 8, 28), gold, [-0.033, e.y, e.z + 0.02]))
    g.add(mesh(new THREE.CircleGeometry(0.021, 24), mat('#cfe8ff', { opacity: 0.35, metal: 0.2, rough: 0.05 }), [-0.033, e.y, e.z + 0.02]))
    g.add(new THREE.Mesh(taper([v(-0.04, e.y - 0.02, e.z + 0.02), v(-0.06, e.y - 0.08, e.z + 0.01), v(-0.07, e.y - 0.14, e.z - 0.02), v(-0.08, e.y - 0.2, e.z - 0.02)], 0.0018, 0.0018, { radial: 4 }), gold))
    return { objs: head(k, g), ...helmetUp(k) }
  } },
  'face.beard': { build(k) {
    const e = k.eyes
    const g = new THREE.Group()
    const pts = (t: number) => [v(0, e.y - 0.075, e.z - 0.02), v(0, e.y - 0.16, e.z - 0.01), v(Math.sin(t * 5) * 0.01, e.y - 0.25, e.z - 0.05), v(Math.sin(t * 5 + 1) * 0.025, e.y - 0.32, e.z - 0.13), v(Math.sin(t * 5 + 2) * 0.04, e.y - 0.35, e.z - 0.22)]
    const geo = taper(pts(0), 0, 0, { radial: 12, segs: 24, rf: (u) => 0.062 * (1 - u) + 0.004 })
    const b = mesh(geo, mat('#eef1f5', { rough: 1, flat: true }), undefined, undefined, [1.35, 1, 0.8])
    g.add(b, sphere(0.06, mat('#eef1f5', { rough: 1 }), [0, e.y - 0.075, e.z - 0.04], [1.4, 0.8, 1]))
    g.add(new THREE.Mesh(taper([v(-0.055, e.y - 0.05, e.z - 0.01), v(0, e.y - 0.065, e.z + 0.012), v(0.055, e.y - 0.05, e.z - 0.01)], 0.012, 0.012, { radial: 6 }), mat('#eef1f5', { rough: 1 })))
    return { objs: head(k, g), update(t) { retaper(geo, pts(t)) } }
  } },
  'face.lasers': { build(k) {
    const e = k.eyes
    const g = new THREE.Group()
    for (const sx of [-1, 1]) {
      const a = v(sx * e.x, e.y, e.z + 0.01), b = a.clone().add(v(0, -1.2, 22))
      g.add(rod(a, b, 0.006, mat('#fff4f4', { additive: true }), 0.006, 8))
      g.add(rod(a, b, 0.022, mat('#ff2a2a', { additive: true, opacity: 0.55 }), 0.03, 10))
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), color: '#ff4a4a', blending: THREE.AdditiveBlending, depthWrite: false }))
      s.position.copy(a); s.scale.set(0.09, 0.09, 1); g.add(s)
    }
    return { objs: head(k, g), ...helmetUp(k), update(t) { const on = k.ride.preview || (k.ride.overFtp ?? k.ride.effort >= 1); g.children.forEach((c, i) => { c.visible = on || i % 3 === 2; if (i % 3 === 1) c.scale.set(1 + Math.sin(t * 5) * 0.12, 1, 1 + Math.sin(t * 5) * 0.12) }) } }
  } },

  // ---- back (spine frame: rest axes, origin at spine_03; the back's surface at backZ) ----
  'back.baguette': { build(k) {
    const z = k.backZ - 0.05
    const g = new THREE.Group()
    const crust = mat('#c98a3c', { rough: 0.75 })
    g.add(mesh(new THREE.CapsuleGeometry(0.04, 0.58, 6, 14), crust, undefined, undefined, [1, 1, 0.85]))
    for (let i = 0; i < 5; i++) g.add(box(0.06, 0.012, 0.02, mat('#f2d29b', { rough: 0.9 }), [0.005, -0.24 + i * 0.12, 0.03], [0, 0, 0.6]))
    lay(g, v(0.2, -0.3, z), v(-0.18, 0.32, z))
    g.position.lerp(v(0.01, 0.01, z), 0.5)
    return { objs: back(k, g, strapAcross(k)) }
  } },
  'back.shell': { build(k) {
    const g = new THREE.Group()
    g.add(mesh(new THREE.SphereGeometry(1, 7, 5, 0, TAU, 0, Math.PI / 2), mat('#4f7a3a', { rough: 0.6, flat: true }), undefined, [-Math.PI / 2, 0, 0], [0.22, 0.15, 0.32]))
    g.add(mesh(new THREE.TorusGeometry(1, 0.06, 6, 24), mat('#c9b37a', { rough: 0.7 }), undefined, undefined, [0.22, 0.32, 0.4]))
    g.position.set(0, -0.1, k.backZ + 0.035)
    return { objs: back(k, g) }
  } },
  'back.sword-wood': { build(k) {
    const s = sword({ len: 0.55, w: 0.05, blade: C.wood, grip: '#e8ecf0', pommel: C.woodD, guard: C.woodD, guardW: 0.12, thick: 0.016 })
    s.g.traverse((o) => { if ((o as THREE.Mesh).material) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).metalness = 0 })
    lay(s.g, v(-0.1, 0.26, k.backZ - 0.06), v(0.2, -0.3, k.backZ - 0.06))
    return { objs: back(k, s.g, strapAcross(k)) }
  } },
  'back.sword': { build(k) {
    const s = sword({ len: 0.82, w: 0.05, blade: C.steel, edge: '#ffffff', grip: C.leather, pommel: C.gold, guard: C.goldD, guardW: 0.2 })
    lay(s.g, v(-0.12, 0.28, k.backZ - 0.06), v(0.22, -0.42, k.backZ - 0.06))
    return { objs: back(k, s.g, strapAcross(k)) }
  } },
  'back.twin': { build(k) {
    const a = sword({ len: 0.8, w: 0.048, blade: C.steel, edge: '#ffffff', grip: C.leather, pommel: C.gold, guard: C.goldD, guardW: 0.19 })
    const b = sword({ len: 0.8, w: 0.048, blade: C.steel, edge: '#ffffff', grip: C.leather, pommel: C.gold, guard: C.goldD, guardW: 0.19 })
    lay(a.g, v(-0.13, 0.28, k.backZ - 0.06), v(0.22, -0.42, k.backZ - 0.06))
    lay(b.g, v(0.13, 0.28, k.backZ - 0.09), v(-0.22, -0.42, k.backZ - 0.09))
    return { objs: back(k, a.g, b.g, strapAcross(k)) }
  } },
  'back.greatsword': { build(k) {
    const s = sword({ len: 1.05, w: 0.085, blade: '#3c404b', edge: '#ff7a1a', grip: C.ink, pommel: C.red, guard: '#7a1520', guardW: 0.28, thick: 0.016 })
    lay(s.g, v(-0.13, 0.3, k.backZ - 0.07), v(0.24, -0.46, k.backZ - 0.07))
    const p = new Particles(70)
    const light = new THREE.PointLight('#ff8a2a', 1.2, 2.5)
    light.position.set(0, 0.5, 0)
    s.g.add(light)
    const w = v()
    return {
      objs: back(k, s.g, strapAcross(k)).concat(world(k, p.obj)),
      update(t) {
        for (let i = 0; i < 70; i++) {
          const along = hash(i, 1) * 0.95
          const age = (t * 1.4 + hash(i, 2)) % 1
          w.set(0, along * 1.05, 0)
          k.toRider(s.g, w)
          p.set(i, w.x + (hash(i, 3) - 0.5) * 0.04, w.y + age * 0.28, w.z - age * 0.15, FIRE(age), 1 - age, 0.05 + (1 - age) * 0.05)
        }
        p.done()
        // a slow glow under once a second, not a flicker over a big patch of road (nothing flashes); out where nothing
        // may burn (the light stays, at nothing: one coming and going rebuilds every lit material's shader)
        p.obj.visible = !k.ride.noFire
        light.intensity = k.ride.noFire ? 0 : 1 + Math.sin(t * 6) * 0.15
      },
    }
  } },
  'back.legend': { build(k) {
    const s = sword({ len: 1.1, w: 0.08, blade: '#e8fbff', grip: '#2a2f3c', pommel: '#5ff2ff', guard: C.gold, guardW: 0.24, emissive: '#7fe8ff', ei: 0.9, thick: 0.014 })
    for (const sx of [-1, 1]) s.g.add(mesh(new THREE.ConeGeometry(0.035, 0.16, 3), mat(C.gold, { metal: 0.9, rough: 0.2 }), [sx * 0.16, 0.03, 0], [0, 0, sx * 1.1], [1, 1, 0.3]))
    for (let i = 0; i < 9; i++) s.g.add(box(0.02, 0.03, 0.03, mat('#5ff2ff', { emissive: '#5ff2ff', ei: 2 }), [0, 0.12 + i * 0.09, 0]))
    s.g.add(mesh(new THREE.BoxGeometry(0.16, 1.05, 0.05), mat('#9ff0ff', { additive: true, opacity: 0.22 }), [0, 0.53, 0]))
    lay(s.g, v(-0.13, 0.3, k.backZ - 0.07), v(0.24, -0.46, k.backZ - 0.07))
    const light = new THREE.PointLight('#8fe8ff', 1.5, 3)
    light.position.set(0, 0.6, 0)
    s.g.add(light)
    const p = new Particles(24)
    const w = v()
    return {
      objs: back(k, s.g, strapAcross(k)).concat(world(k, p.obj)),
      update(t) {
        for (let i = 0; i < 24; i++) { const a = t * 0.8 + (i / 24) * TAU; w.set(Math.cos(a) * 0.12, 0.1 + ((i * 0.37 + t * 0.2) % 1) * 1.0, Math.sin(a) * 0.12); k.toRider(s.g, w); p.set(i, w.x, w.y, w.z, i % 3 ? '#bff4ff' : '#ffffff', 0.5 + 0.5 * Math.sin(t * 6 + i), 0.04) }
        p.done()
      },
    }
  } },
  'back.cape': { build(k) {
    const geo = new THREE.PlaneGeometry(0.46, 0.72, 12, 20)
    geo.translate(0, -0.36, 0)
    const base = (geo.getAttribute('position') as THREE.BufferAttribute).array.slice()
    const c = mesh(geo, mat('#c8102e', { side: THREE.DoubleSide, rough: 0.85 }), [0, 0.17, k.backZ - 0.025])
    const clasp = [-1, 1].map((sx) => sphere(0.022, mat(C.gold, { metal: 0.9, rough: 0.2 }), [sx * 0.15, 0.17, k.backZ + 0.03], undefined, 10))
    return {
      objs: back(k, c, ...clasp),
      update(t) {
        const pos = geo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < pos.count; i++) { const x = base[i * 3]!, y = base[i * 3 + 1]!; const d = -y / 0.72; pos.setXYZ(i, x * (1 + d * 0.45) + Math.sin(t * 5 - d * 6) * 0.02 * d, y * (1 - 0.06 * Math.sin(t * 4 + x * 6) * d), -0.03 * d - Math.sin(t * 7 - d * 8 + x * 5) * 0.05 * d + x * x * 1.4 * (1 - d * 0.5)) }
        pos.needsUpdate = true
        geo.computeVertexNormals()
      },
    }
  } },
  'back.jetpack': { build(k) {
    const g = new THREE.Group()
    const metal = mat('#c9ccd1', { metal: 0.85, rough: 0.25 })
    for (const sx of [-1, 1]) {
      g.add(mesh(new THREE.CapsuleGeometry(0.06, 0.28, 6, 16), metal, [sx * 0.075, 0, 0]))
      g.add(mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.04, 16), mat(C.red), [sx * 0.075, 0.06, 0]))
      g.add(mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.06, 12), mat('#2a2f3c', { metal: 0.6, rough: 0.4 }), [sx * 0.075, -0.22, 0]))
    }
    g.add(box(0.1, 0.22, 0.05, mat('#2a2f3c', { metal: 0.4 }), [0, 0.02, 0.04]))
    const led = sphere(0.012, mat('#37b858', { emissive: '#37b858', ei: 2 }), [0, 0.1, -0.005], undefined, 8)
    g.add(led)
    g.position.set(0, -0.05, k.backZ - 0.07)
    const p = new Particles(80)
    const flames = [-1, 1].map((sx) => { const f = mesh(new THREE.ConeGeometry(0.035, 0.22, 12, 1, true), mat('#ffb347', { additive: true, opacity: 0.85 }), [sx * 0.075, -0.36, 0], [Math.PI, 0, 0]); g.add(f); return f })
    const w = v()
    return {
      objs: back(k, g, strapAcross(k)).concat(world(k, p.obj)),
      update(t) {
        // its exhaust, out where nothing may burn
        flames.forEach((f, i) => {
          f.scale.set(1, 0.8 + 0.35 * Math.sin(t * 40 + i * 2), 1)
          f.visible = !k.ride.noFire
        })
        p.obj.visible = !k.ride.noFire
        ;(led.material as THREE.MeshStandardMaterial).emissiveIntensity = t % 2 < 1 ? 2 : 0.2 // half a hertz, as on the Pixel Road
        for (let i = 0; i < 80; i++) { const age = (t * 2.2 + hash(i, 1)) % 1; const sx = i % 2 ? 1 : -1; w.set(sx * 0.075 + (hash(i, 2) - 0.5) * 0.05 * age, -0.42 - age * 0.5, (hash(i, 3) - 0.5) * 0.05 * age); k.toRider(g, w); p.set(i, w.x, w.y, w.z - age * 0.4, FIRE(age), 1 - age, 0.08 + age * 0.12) }
        p.done()
      },
    }
  } },
  'back.egg': { build(k) {
    const tex = canvasTex(256, 128, (g) => { g.fillStyle = '#efe6cf'; g.fillRect(0, 0, 256, 128); for (let i = 0; i < 70; i++) { g.fillStyle = i % 3 ? '#5f8f4a' : '#3f6b33'; g.beginPath(); g.arc(hash(i, 1) * 256, hash(i, 2) * 128, 2 + hash(i, 3) * 7, 0, TAU); g.fill() } g.strokeStyle = '#4a3a20'; g.lineWidth = 3; g.beginPath(); g.moveTo(40, 20); g.lineTo(52, 34); g.lineTo(44, 44); g.lineTo(60, 58); g.lineTo(54, 68); g.stroke() })
    const egg = mesh(new THREE.SphereGeometry(0.12, 24, 18), mat('#ffffff', { map: tex, rough: 0.55, emissive: '#3aa055', ei: 0 }), undefined, undefined, [1, 1.38, 1])
    const g = new THREE.Group()
    g.add(egg)
    const strap = mat(C.leather, { rough: 0.8 })
    for (const y of [-0.06, 0.08]) g.add(mesh(new THREE.TorusGeometry(0.125, 0.01, 6, 28), strap, [0, y, 0], [Math.PI / 2, 0, 0], [1, 1, 1]))
    g.position.set(0, 0.0, k.backZ - 0.12)
    return {
      objs: back(k, g, strapAcross(k)),
      update(t) {
        const wob = (t % 4) < 1.2 ? Math.sin(t * 22) * 0.12 : 0
        egg.rotation.z = wob
        ;(egg.material as THREE.MeshStandardMaterial).emissiveIntensity = (t % 5) < 0.6 ? 0.5 * Math.sin(((t % 5) / 0.6) * Math.PI) : 0
      },
    }
  } },
  'back.wings': { build(k) {
    const g = new THREE.Group()
    const white = mat('#f7f7f4', { rough: 0.85, side: THREE.DoubleSide })
    const shade = mat('#d9dee6', { rough: 0.85, side: THREE.DoubleSide })
    const wings: THREE.Group[] = []
    for (const sx of [-1, 1]) {
      const w = new THREE.Group()
      w.position.set(sx * 0.08, 0.06, k.backZ - 0.04)
      for (let i = 0; i < 11; i++) {
        const u = i / 10
        const len = 0.35 + 0.5 * Math.sin(u * Math.PI * 0.85 + 0.25)
        const f = new THREE.Mesh(new THREE.CircleGeometry(1, 12), i % 2 ? shade : white)
        f.scale.set(0.07, len / 2, 1)
        const along = v(sx * (0.08 + u * 0.75), 0.5 - u * 0.05, -0.15 - u * 0.2)
        f.position.copy(along.clone().multiplyScalar(0.92)).add(v(0, -len / 2 + 0.05, 0))
        f.rotation.set(0.0, sx * 0.25, sx * (0.25 + u * 0.4))
        w.add(f)
      }
      w.add(rod(v(0, 0, 0), v(sx * 0.75, 0.5, -0.32), 0.035, white, 0.02))
      wings.push(w)
      g.add(w)
    }
    return { objs: back(k, g), update(t) { const f = Math.sin(t * 2.4); wings[0]!.rotation.set(0, 0.25 * f, -0.35 * f + 0.1); wings[1]!.rotation.set(0, -0.25 * f, 0.35 * f - 0.1) } }
  } },
  // ---- bike bits (the bike's own frame) ----
  'bits.streamers': { build(k) {
    const cols = ['#e0383b', '#f2c230', '#2456c9', '#f4f4f0']
    const rib: THREE.Mesh[] = []
    const g = new THREE.Group()
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
      const m = mesh(new THREE.PlaneGeometry(0.03, 0.26).translate(0, -0.13, 0), mat(cols[i]!, { side: THREE.DoubleSide, rough: 0.7, emissive: cols[i]!, ei: 0.15 }), [sx * (0.2 + i * 0.006), k.bar.y + 0.035, k.bar.z + 0.11])
      rib.push(m)
      g.add(m)
    }
    g.add(...[-1, 1].map((sx) => sphere(0.018, mat('#ffffff'), [sx * 0.205, k.bar.y + 0.04, k.bar.z + 0.11], undefined, 10)))
    return { objs: onBike(k, g), update(t) { rib.forEach((r, i) => r.rotation.set(-1.25 + Math.sin(t * 14 + i) * 0.25, Math.sin(t * 11 + i * 2) * 0.4, (i % 4 - 1.5) * 0.2)) } }
  } },
  'bits.card': { build(k) {
    const tex = canvasTex(64, 96, (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 96); g.fillStyle = '#e0383b'; g.beginPath(); g.moveTo(32, 30); g.lineTo(44, 48); g.lineTo(32, 66); g.lineTo(20, 48); g.fill(); g.font = 'bold 18px sans-serif'; g.fillText('A', 6, 20) })
    const c = mesh(new THREE.PlaneGeometry(0.06, 0.09), mat('#ffffff', { map: tex, side: THREE.DoubleSide }), [-0.085, k.rear.y + 0.2, k.rear.z + 0.12], [0, -Math.PI / 2, 0.5], [1.5, 1.5, 1])
    const peg = box(0.02, 0.03, 0.012, mat('#c9a46a'), [-0.08, k.rear.y + 0.27, k.rear.z + 0.15])
    return { objs: onBike(k, c, peg), update(t) { c.rotation.z = 0.5 + Math.sin(t * 60) * 0.12 } }
  } },
  'bits.flag': { build(k) {
    const pole = rod(v(0.07, k.rear.y, k.rear.z), v(0.09, 2.05, k.rear.z - 0.1), 0.007, mat('#e8ecf0'))
    const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(-0.35, -0.08); shape.lineTo(0, -0.18); shape.closePath()
    const geo = new THREE.ShapeGeometry(shape, 8)
    const pen = new THREE.Mesh(geo, mat('#ff7a1a', { side: THREE.DoubleSide, emissive: '#5a2000' }))
    const g = new THREE.Group()
    g.position.set(0.09, 2.04, k.rear.z - 0.1)
    g.rotation.y = Math.PI / 2
    g.add(pen)
    return { objs: onBike(k, pole, g), update(t) { g.rotation.y = Math.PI / 2 + Math.sin(t * 9) * 0.18; pen.rotation.x = Math.sin(t * 7) * 0.15 } }
  } },
  'bits.balloon': { build(k) {
    const s0 = k.saddle.clone().add(v(0, -0.02, -0.12))
    const ball = new THREE.Group()
    ball.add(sphere(0.15, mat('#e0383b', { rough: 0.2, metal: 0.05 }), undefined, [1, 1.18, 1], 24))
    ball.add(mesh(new THREE.ConeGeometry(0.02, 0.04, 8), mat('#a8212b'), [0, -0.18, 0], [Math.PI, 0, 0]))
    const str = taper([s0, s0.clone().add(v(0, 0.4, -0.2)), v(0, 2.0, k.rear.z - 0.35)], 0.003, 0.003, { radial: 4, segs: 30 })
    const strM = new THREE.Mesh(str, mat('#f4f4f0'))
    return {
      objs: onBike(k, ball, strM),
      update(t) {
        const top = v(Math.sin(t * 1.3) * 0.06, 2.0 + Math.sin(t * 2.6) * 0.05, k.rear.z - 0.4 + Math.sin(t * 1.7) * 0.05)
        ball.position.copy(top).add(v(0, 0.2, 0))
        retaper(str, [s0, s0.clone().add(v(0, 0.4, -0.25)), top])
      },
    }
  } },
  'bits.chicken': { build(k) {
    const g = new THREE.Group()
    const y = mat('#f5d33a', { rough: 0.4 })
    g.add(sphere(0.06, y, [0, -0.12, 0], [0.8, 1.3, 0.9]))
    g.add(new THREE.Mesh(taper([v(0, -0.2, 0), v(0, -0.27, 0.01), v(0, -0.32, 0.0)], 0.022, 0.018, { radial: 8 }), y))
    g.add(sphere(0.035, y, [0, -0.35, 0]))
    g.add(mesh(new THREE.ConeGeometry(0.014, 0.05, 6), mat(C.orange), [0, -0.37, 0.035], [-2.2, 0, 0]))
    g.add(box(0.008, 0.035, 0.03, mat(C.red), [0, -0.385, -0.005]))
    for (const sx of [-1, 1]) g.add(rod(v(sx * 0.02, -0.05, 0), v(sx * 0.025, 0.02, 0), 0.006, mat(C.orange)), box(0.03, 0.006, 0.03, mat(C.orange), [sx * 0.025, 0.02, 0]))
    g.position.copy(k.saddle).add(v(0, -0.02, -0.15))
    return { objs: onBike(k, g), update(t) { g.rotation.x = Math.sin(t * 9) * 0.25; g.rotation.z = Math.sin(t * 4.5) * 0.15 } }
  } },
  'bits.cat': { build(k) {
    const tex = canvasTex(128, 64, (g) => { g.fillStyle = '#8a6a3a'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#c9a46a'; for (let y = 0; y < 64; y += 8) for (let x = (y / 8) % 2 ? 0 : 8; x < 128; x += 16) g.fillRect(x, y, 8, 8) })
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(3, 1)
    const g = new THREE.Group()
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.16, 20, 1, true), mat('#ffffff', { map: tex, side: THREE.DoubleSide, rough: 0.9 }), [0, 0, 0], undefined, [1, 1, 0.8]))
    g.add(mesh(new THREE.CircleGeometry(0.13, 20), mat('#6b4a2e'), [0, -0.08, 0], [-Math.PI / 2, 0, 0], [1, 0.8, 1]))
    const cat = new THREE.Group()
    const fur = mat('#e8923a', { rough: 0.9 })
    cat.add(sphere(0.08, fur, [0, 0.12, 0], [1, 0.9, 0.9]))
    for (const sx of [-1, 1]) {
      cat.add(mesh(new THREE.ConeGeometry(0.03, 0.06, 4), fur, [sx * 0.045, 0.2, 0], [0, 0, -sx * 0.25]))
      cat.add(sphere(0.012, mat('#c8e05a', { emissive: '#3a4a00' }), [sx * 0.03, 0.13, 0.066], undefined, 8))
    }
    cat.add(sphere(0.012, mat('#c0604a'), [0, 0.105, 0.075], undefined, 8))
    cat.add(sphere(0.07, fur, [0, 0.03, -0.01], [1, 0.8, 1]))
    const tail = new THREE.Mesh(taper([v(0.05, 0.05, -0.04), v(0.12, 0.1, -0.08), v(0.15, 0.18, -0.06)], 0.016, 0.01, { radial: 6 }), fur)
    cat.add(tail)
    g.add(cat)
    g.position.copy(k.bar).add(v(0, 0.0, 0.17))
    return { objs: onBike(k, g), update(t) { cat.rotation.y = Math.sin(t * 0.7) * 0.35; tail.rotation.y = Math.sin(t * 3) * 0.4 } }
  } },
  'bits.stabilisers': { build(k) {
    const g = new THREE.Group()
    const metal = mat('#b9bcc2', { metal: 0.8, rough: 0.3 })
    const wheels: THREE.Group[] = []
    for (const sx of [-1, 1]) {
      g.add(rod(v(sx * 0.06, k.rear.y, k.rear.z), v(sx * 0.24, 0.1, k.rear.z - 0.02), 0.008, metal))
      const w = new THREE.Group()
      w.position.set(sx * 0.25, 0.1, k.rear.z - 0.02)
      w.add(mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 24), mat('#202226', { rough: 0.9 }), undefined, [0, Math.PI / 2, 0]))
      w.add(mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 16), mat('#e8ecf0'), undefined, [0, 0, Math.PI / 2]))
      wheels.push(w)
      g.add(w)
    }
    return { objs: onBike(k, g), update(_t, dt) { for (const w of wheels) w.rotation.x -= (dt * k.ride.speedMps) / 0.1 } }
  } },
  'bits.boombox': { build(k) {
    const g = new THREE.Group()
    const metal = mat('#9aa3ad', { metal: 0.7, rough: 0.35 })
    const top = k.rear.y + 0.38
    for (const sx of [-1, 1]) { g.add(rod(v(sx * 0.07, k.rear.y, k.rear.z), v(sx * 0.07, top, k.rear.z + 0.05), 0.007, metal)); g.add(rod(v(sx * 0.07, top, k.rear.z - 0.12), v(sx * 0.05, top, k.rear.z + 0.28), 0.007, metal)) }
    const bx = new THREE.Group()
    bx.add(box(0.2, 0.17, 0.38, mat('#2a2f3c', { rough: 0.5 })))
    const cones: THREE.Mesh[] = []
    for (const z of [-0.11, 0.11]) for (const sx of [-1, 1]) { const c = mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.01, 20), mat('#8a94a8', { metal: 0.4 }), [sx * 0.101, -0.005, z], [0, 0, Math.PI / 2]); cones.push(c); bx.add(c) }
    bx.add(rod(v(0, 0.085, -0.12), v(0, 0.14, -0.12), 0.008, metal), rod(v(0, 0.085, 0.12), v(0, 0.14, 0.12), 0.008, metal), rod(v(0, 0.14, -0.12), v(0, 0.14, 0.12), 0.008, metal))
    const led = box(0.01, 0.02, 0.04, mat(C.red, { emissive: C.red, ei: 2 }), [-0.101, 0.05, 0])
    bx.add(led)
    bx.position.set(0, top + 0.095, k.rear.z + 0.06)
    g.add(bx)
    const notes = [C.gold, C.azure, '#f4f4f0', C.gold].map(noteSprite)
    return {
      objs: onBike(k, g).concat(world(k, ...notes)),
      update(t) {
        const beat = Math.max(0, Math.sin(t * 9.4))
        cones.forEach((c) => c.scale.set(1 + beat * 0.15, 1, 1 + beat * 0.15))
        ;(led.material as THREE.MeshStandardMaterial).emissiveIntensity = t % 2 < 1 ? 2.5 : 0.3 // half a hertz, not the beat
        notes.forEach((n, i) => { const age = (t * 0.5 + i / notes.length) % 1; n.position.set(Math.sin(t * 2 + i) * 0.2, top + 0.3 + age * 0.7, k.rear.z - 0.1 - age * 1.6); n.material.opacity = 1 - age })
      },
    }
  } },
  'bits.pirate': { build(k) {
    const tex = canvasTex(256, 160, (g) => {
      g.fillStyle = '#16171b'; g.fillRect(0, 0, 256, 160)
      g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(128, 62, 34, 0, TAU); g.fill(); g.fillRect(108, 80, 40, 22)
      g.fillStyle = '#16171b'; g.beginPath(); g.arc(114, 60, 9, 0, TAU); g.arc(142, 60, 9, 0, TAU); g.fill(); g.fillRect(118, 92, 4, 10); g.fillRect(126, 92, 4, 10); g.fillRect(134, 92, 4, 10)
      g.strokeStyle = '#c9ccd1'; g.lineWidth = 9; g.lineCap = 'round'
      g.beginPath(); g.moveTo(70, 104); g.lineTo(186, 146); g.moveTo(186, 104); g.lineTo(70, 146); g.stroke()
      g.fillStyle = '#c9ccd1'; for (const [x, y] of [[64, 100], [192, 100], [64, 150], [192, 150]]) g.fillRect(x! - 12, y! - 5, 24, 10)
    })
    const pole = rod(k.saddle.clone().add(v(0, -0.02, -0.14)), v(0, 2.1, k.saddle.z - 0.32), 0.008, mat('#c9ccd1', { metal: 0.6 }))
    const f = flag(0.6, 0.38, mat('#ffffff', { map: tex, side: THREE.DoubleSide, rough: 0.9 }))
    const g = new THREE.Group()
    g.position.set(0, 2.08, k.saddle.z - 0.32)
    g.rotation.y = Math.PI / 2
    g.add(f.m)
    return { objs: onBike(k, pole, g), update(t) { f.update(t); g.rotation.y = Math.PI / 2 + Math.sin(t * 2) * 0.08 } }
  } },

  // ---- wheels ----
  'wheels.neon': { build(k) {
    const objs: THREE.Object3D[] = []
    const glows: THREE.Mesh[] = []
    // on each of the bike's own wheels, sized to it (the road bike's are 0.336 m)
    for (const { at: a, r } of k.wheelSpots) {
      const s = r / 0.336
      const ring = mesh(new THREE.TorusGeometry(0.31 * s, 0.01, 8, 64), mat('#5ff2ff', { emissive: '#5ff2ff', ei: 2.5 }), [a.x, a.y, a.z], [0, Math.PI / 2, 0])
      const glow = mesh(new THREE.TorusGeometry(0.31 * s, 0.045, 8, 64), mat('#5ff2ff', { additive: true, opacity: 0.35 }), [a.x, a.y, a.z], [0, Math.PI / 2, 0])
      const pool = mesh(new THREE.CircleGeometry(0.5, 24), mat('#5ff2ff', { additive: true, opacity: 0.22, map: soft() }), [a.x, 0.01, a.z], [-Math.PI / 2, 0, 0], [0.8 * s, 1.4 * s, 1])
      glows.push(glow, pool)
      objs.push(ring, glow, pool)
    }
    return { objs: onBike(k, ...objs), update(t) { glows.forEach((g) => ((g.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.12 * Math.sin(t * 4))) } }
  } },
  'wheels.flames': { build(k) {
    const p = new Particles(Math.max(1, k.wheelSpots.length * 90))
    const w = v()
    return {
      objs: onBike(k, p.obj),
      update(t) {
        let i = 0
        for (const { at: a, r } of k.wheelSpots) for (let j = 0; j < 90; j++, i++) {
          const age = (t * 1.6 + hash(j, 7)) % 1
          const ang = hash(j, 3) * Math.PI * 1.1 - 0.05
          w.set(a.x + (hash(j, 4) - 0.5) * 0.04, a.y + Math.sin(ang) * r + age * 0.25, a.z + Math.cos(ang) * r - age * 0.45)
          p.set(i, w.x, w.y, w.z, FIRE(age), 1 - age, 0.09 + (1 - age) * 0.06)
        }
        p.done()
      },
    }
  } },
  'wheels.hover': { build(k) {
    const objs: THREE.Object3D[] = []
    const glows: THREE.Mesh[] = []
    // over each of the bike's own wheels, sized to it, and hiding only those
    for (const { at: a, r: wr } of k.wheelSpots) {
      const s = wr / 0.336
      const g = new THREE.Group()
      g.position.copy(a)
      g.add(mesh(new THREE.CylinderGeometry(0.33 * s, 0.33 * s, 0.06, 40), mat('#222833', { metal: 0.8, rough: 0.3 }), undefined, [0, 0, Math.PI / 2]))
      for (const r of [0.3 * s, 0.16 * s]) g.add(mesh(new THREE.TorusGeometry(r, 0.012, 8, 48), mat('#5ff2ff', { emissive: '#5ff2ff', ei: 2.5 }), [0.032, 0, 0], [0, Math.PI / 2, 0]), mesh(new THREE.TorusGeometry(r, 0.012, 8, 48), mat('#5ff2ff', { emissive: '#5ff2ff', ei: 2.5 }), [-0.032, 0, 0], [0, Math.PI / 2, 0]))
      const pool = mesh(new THREE.CircleGeometry(0.6, 24), mat('#5ff2ff', { additive: true, opacity: 0.4, map: soft() }), [0, -a.y + 0.012, 0], [-Math.PI / 2, 0, 0], [0.7 * s, 1.2 * s, 1])
      const beam = mesh(new THREE.CylinderGeometry(0.22 * s, 0.32 * s, a.y - 0.02, 24, 1, true), mat('#5ff2ff', { additive: true, opacity: 0.12, side: THREE.DoubleSide }), [0, -(a.y - 0.02) / 2 - 0.0, 0])
      glows.push(pool, beam)
      g.add(pool, beam)
      objs.push(g)
    }
    return {
      objs: onBike(k, ...objs),
      show() { k.wheelSpots.forEach((w) => (w.obj.visible = false)) },
      hide() { k.wheelSpots.forEach((w) => (w.obj.visible = true)) },
      update(t) { glows.forEach((g, i) => ((g.material as THREE.MeshBasicMaterial).opacity = (i % 2 ? 0.1 : 0.35) + 0.08 * Math.sin(t * 5 + i))) },
    }
  } },

  // ---- trails (the world, behind the back wheel at z ≈ -0.75, laid straight back and taken onto the road behind) ----
  'trail.dust': { build(k) {
    const p = new Particles(60, false)
    const w = v()
    return { objs: world(k, p.obj), update(t) { for (let i = 0; i < 60; i++) { const age = (t * 0.7 + hash(i, 1)) % 1; k.onRoad(w.set((hash(i, 2) - 0.5) * 0.3 * (1 + age * 3), 0.05 + age * 0.5 * hash(i, 3), -0.8 - age * 4)); p.set(i, w.x, w.y, w.z, '#d8c7a0', 0.65 * (1 - age), 0.15 + age * 0.5) } p.done() } }
  } },
  'trail.bubbles': { build(k) {
    const n = 26
    const geo = new THREE.SphereGeometry(1, 16, 12)
    const m = new THREE.MeshStandardMaterial({ color: '#cfefff', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3, emissive: '#2a4a6a', depthWrite: false })
    const inst = new THREE.InstancedMesh(geo, m, n)
    inst.frustumCulled = false
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), w = v(), s = v()
    return { objs: world(k, inst), update(t) { for (let i = 0; i < n; i++) { const age = (t * 0.35 + hash(i, 1)) % 1; const r = 0.05 + hash(i, 2) * 0.08; mtx.compose(k.onRoad(w.set((hash(i, 3) - 0.5) * 0.8 + Math.sin(t * 2 + i) * 0.1, 0.3 + age * 1.8, -0.9 - age * 5)), q, s.set(r, r, r)); inst.setMatrixAt(i, mtx) } inst.instanceMatrix.needsUpdate = true } }
  } },
  'trail.rainbow': { build(k) {
    const cols = ['#e0383b', '#ec7a1c', '#f2c230', '#37b858', '#2997fe', '#7a4bd1']
    const strips = cols.map((c, i) => {
      const geo = new THREE.PlaneGeometry(0.1, 14, 1, 60)
      geo.rotateX(-Math.PI / 2)
      geo.translate(0, 0, -7.6)
      const m = mesh(geo, mat(c, { side: THREE.DoubleSide, emissive: c, ei: 0.5, rough: 0.6 }), [0, 0.12 + i * 0.075, 0], [0, 0, Math.PI / 2])
      // (bent along the road behind, it can leave the box three would cull it by)
      m.frustumCulled = false
      m.updateMatrix()
      return { m, base: (geo.getAttribute('position') as THREE.BufferAttribute).array.slice(), i, inv: m.matrix.clone().invert() }
    })
    const w = v()
    return {
      objs: world(k, ...strips.map((s) => s.m)),
      update(t) {
        for (const s of strips) {
          const pos = s.m.geometry.getAttribute('position') as THREE.BufferAttribute
          for (let j = 0; j < pos.count; j++) {
            const z = s.base[j * 3 + 2]!
            // waved, out into the rider's frame, onto the road behind, and back into the strip's
            w.set(s.base[j * 3]!, s.base[j * 3 + 1]! + Math.sin(z * 0.9 + t * 5) * 0.12 * Math.min(1, -z / 3), z).applyMatrix4(s.m.matrix)
            k.onRoad(w).applyMatrix4(s.inv)
            pos.setXYZ(j, w.x, w.y, w.z)
          }
          pos.needsUpdate = true
        }
      },
    }
  } },
  'trail.flames': { build(k) {
    const p = new Particles(240)
    const w = v()
    return { objs: world(k, p.obj), update(t) { for (let i = 0; i < 240; i++) { const age = (t * 1.3 + hash(i, 1)) % 1; const z = -0.85 - hash(i, 2) * 7; const fade = 1 - (-z - 0.85) / 7.5; k.onRoad(w.set((hash(i, 3) - 0.5) * 0.5, age * (0.6 + 0.6 * fade), z - age * 0.3)); p.set(i, w.x, w.y, w.z, FIRE(age), (1 - age) * fade, 0.18 + (1 - age) * 0.18 * fade) } p.done() } }
  } },
  'trail.lightning': { build(k) {
    const g = new THREE.Group()
    const core = mat('#f4fbff', { additive: true })
    const glow = mat('#8fdcff', { additive: true, opacity: 0.45 })
    // a steady light, and bolts that stay lit, reshaping under twice a second
    // as the Pixel Road's do (nothing the rider wears flashes)
    const light = new THREE.PointLight('#8fdcff', 3, 6)
    light.position.set(0, 0.5, -1.5)
    let last = -1
    const from = v(), to = v()
    return {
      objs: world(k, g, light),
      update(t) {
        // (back on after the frame dims it for a stop)
        light.intensity = 3
        const step = Math.floor(t * 1.8)
        if (step === last) return
        last = step
        for (const c of g.children) (c as THREE.Mesh).geometry.dispose()
        g.clear()
        for (let b = 0; b < 3; b++) {
          let p = v((b - 1) * 0.08, 0.3 + b * 0.08, -0.75)
          for (let i = 0; i < 9; i++) {
            const n = v((hash(step * 7 + b, i) - 0.5) * 0.7, (hash(step * 3 + b, i + 9) - 0.5) * 0.6, -0.4 - hash(step + b, i + 20) * 0.5)
            const q = p.clone().add(n)
            q.y = Math.max(0.02, Math.min(1.4, q.y))
            // each bolt on the road behind as it was when it struck
            k.onRoad(from.copy(p))
            k.onRoad(to.copy(q))
            g.add(rod(from, to, 0.008, core, 0.008, 5), rod(from, to, 0.03, glow, 0.03, 6))
            p = q
          }
        }
      },
      // the rods are made again for each bolt, so when it goes its two materials may be on none of them
      dispose() {
        core.dispose()
        glow.dispose()
      },
    }
  } },
  'trail.afterimage': { build() { return { objs: [], ghosts: true } } },

  // ---- pets (the world, behind the rider) ----
  'pet.pigeon': { build(k) {
    const b = bird({ body: '#8a94a8', belly: '#a9b2c2', head: '#8a94a8', neck: '#3f8f86', beak: '#2a2f3c', legs: '#c0604a', size: 0.32 })
    b.g.position.set(0.1, 0, -1.7)
    return { head: { obj: b.headG, at: [0, 0.064, 0], size: 0.09 }, objs: world(k, b.g), update(t) { const hop = Math.abs(Math.sin(t * 7)); b.g.position.y = hop * 0.08; b.headG.position.z = 0.32 * 0.42 + Math.sin(t * 14) * 0.03; b.wings.forEach((w, i) => (w.rotation.z = (i ? 1 : -1) * (t % 3 < 0.8 ? Math.sin(t * 30) * 0.6 : 0))) } }
  } },
  'pet.dog': { build(k) {
    const g = new THREE.Group()
    const fur = mat('#8b4a22', { rough: 0.85 }), dark = mat('#5e2f14', { rough: 0.85 })
    g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 14), fur, [0, 0.15, 0], [Math.PI / 2, 0, 0]))
    const head = new THREE.Group()
    head.position.set(0, 0.22, 0.28)
    head.add(sphere(0.07, fur, [0, 0, 0], [0.9, 0.9, 1]))
    head.add(sphere(0.045, fur, [0, -0.02, 0.08], [0.8, 0.7, 1.4]))
    head.add(sphere(0.016, mat('#111111'), [0, -0.01, 0.145], undefined, 8))
    head.add(box(0.025, 0.006, 0.05, mat('#e0383b'), [0, -0.055, 0.1], [0.3, 0, 0]))
    const ears = [-1, 1].map((sx) => { const e = sphere(0.05, dark, [sx * 0.06, -0.01, -0.01], [0.3, 1, 0.7], 10); head.add(e); return e })
    for (const sx of [-1, 1]) head.add(sphere(0.01, mat('#111111'), [sx * 0.035, 0.025, 0.055], undefined, 6))
    g.add(head)
    const legs = [[-1, 0.17], [1, 0.17], [-1, -0.17], [1, -0.17]].map(([sx, z]) => { const l = new THREE.Group(); l.position.set(sx! * 0.045, 0.1, z!); l.add(rod(v(), v(0, -0.09, 0), 0.018, fur)); g.add(l); return l })
    const tail = new THREE.Mesh(taper([v(0, 0.17, -0.25), v(0, 0.22, -0.33), v(0, 0.27, -0.36)], 0.015, 0.006, { radial: 6 }), fur)
    g.add(tail)
    g.position.set(0.1, 0, -1.8)
    return { head: { obj: head, at: [0, 0.062, 0], size: 0.1 }, objs: world(k, g), update(t) { legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 24 + (i % 2 ? Math.PI : 0) + (i > 1 ? 1.4 : 0)) * 0.9)); ears.forEach((e, i) => (e.rotation.z = (i ? -1 : 1) * (0.4 + Math.sin(t * 24) * 0.4))); tail.rotation.y = Math.sin(t * 16) * 0.5; g.position.y = Math.abs(Math.sin(t * 24)) * 0.02 } }
  } },
  'pet.crab': { build(k) {
    const g = new THREE.Group()
    const red = mat('#e0383b', { rough: 0.45 }), dred = mat('#a8212b', { rough: 0.5 })
    g.add(sphere(0.13, red, [0, 0.1, 0], [1.2, 0.45, 0.85]))
    for (const sx of [-1, 1]) {
      g.add(rod(v(sx * 0.05, 0.12, 0.07), v(sx * 0.05, 0.2, 0.09), 0.008, dred), sphere(0.018, mat('#111111'), [sx * 0.05, 0.21, 0.09], undefined, 8))
      g.add(rod(v(sx * 0.12, 0.1, 0.06), v(sx * 0.2, 0.12, 0.16), 0.016, red))
      g.add(sphere(0.05, red, [sx * 0.21, 0.13, 0.2], [0.8, 0.7, 1.2]))
      for (let i = 0; i < 3; i++) g.add(rod(v(sx * 0.12, 0.08, -0.05 + i * 0.05), v(sx * 0.24, 0.0, -0.08 + i * 0.06), 0.01, dred))
    }
    g.position.set(0.1, 0, -1.7)
    return { head: { obj: g, at: [0, 0.155, 0.02], size: 0.11 }, objs: world(k, g), update(t) { g.position.x = 0.1 + Math.sin(t * 3) * 0.25; g.rotation.y = Math.PI / 2 * 0 + Math.sin(t * 3) * 0.05; g.position.y = Math.abs(Math.sin(t * 18)) * 0.015 } }
  } },
  'pet.goose': { build(k) {
    const b = bird({ body: '#f4f4f0', belly: '#e2e4e8', head: '#f4f4f0', beak: C.orange, legs: C.orange, size: 0.6, longNeck: true })
    b.g.position.set(0.15, 0, -1.9)
    const honk = textSprite('HONK', '#ffffff', 0.22)
    honk.position.set(0.15, 1.25, -1.7)
    return { head: { obj: b.headG, at: [0, 0.12, 0], size: 0.14 }, objs: world(k, b.g, honk), update(t) { b.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 14 + i * Math.PI) * 0.6)); b.wings.forEach((w, i) => (w.rotation.z = (i ? 1 : -1) * (0.35 + Math.sin(t * 10) * 0.25))); b.headG.rotation.x = Math.sin(t * 7) * 0.15; honk.visible = !k.ride.still && (k.ride.preview || k.ride.effort < 0.5) && t % 2 < 0.9; b.g.position.y = Math.abs(Math.sin(t * 14)) * 0.03 } }
  } },
  'pet.ducks': { build(k) {
    const mum = bird({ body: '#8a6a4a', belly: '#a8875f', head: '#6b4f33', beak: C.orange, legs: C.orange, size: 0.4 })
    mum.g.position.set(0.1, 0, -1.7)
    const kids = [0, 1, 2, 3].map((i) => { const d = bird({ body: '#f5d33a', head: '#f5d33a', beak: C.orange, legs: C.orange, size: 0.17 }); d.g.position.set(0.1 + Math.sin(i) * 0.05, 0, -2.3 - i * 0.38); return d })
    return { head: { obj: mum.headG, at: [0, 0.08, 0], size: 0.1 }, objs: world(k, mum.g, ...kids.map((d) => d.g)), update(t) { [mum, ...kids].forEach((d, i) => { d.g.rotation.z = Math.sin(t * 9 + i) * 0.12; d.g.position.y = Math.abs(Math.sin(t * 9 + i)) * 0.02; d.legs.forEach((l, j) => (l.rotation.x = Math.sin(t * 9 + i + j * Math.PI) * 0.6)) }) } }
  } },
  'pet.drone': { build(k) {
    const g = new THREE.Group()
    const dark = mat('#2a2f3c', { metal: 0.5, rough: 0.35 })
    g.add(box(0.14, 0.05, 0.18, dark))
    const rotors: THREE.Mesh[] = []
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      g.add(rod(v(0, 0, 0), v(x * 0.17, 0.02, z * 0.17), 0.009, dark))
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 10), dark, [x * 0.17, 0.03, z * 0.17]))
      const r = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 24), mat('#c9d1dc', { opacity: 0.35, depthWrite: false }), [x * 0.17, 0.05, z * 0.17])
      rotors.push(r)
      g.add(r)
    }
    g.add(sphere(0.035, dark, [0, -0.05, 0.06]))
    g.add(mesh(new THREE.CircleGeometry(0.02, 16), mat('#77c3ff', { emissive: '#1a4a7a', metal: 0.5, rough: 0.05 }), [0, -0.05, 0.096]))
    const led = sphere(0.01, mat(C.red, { emissive: C.red, ei: 2 }), [0.06, 0.03, -0.09], undefined, 6)
    g.add(led)
    const flash = new THREE.PointLight('#ffffff', 0, 4)
    flash.position.set(0, -0.05, 0.12)
    g.add(flash)
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), blending: THREE.AdditiveBlending, depthWrite: false }))
    glow.position.set(0, -0.05, 0.12)
    g.add(glow)
    g.scale.setScalar(1.8)
    return {
      head: { obj: g, at: [0, 0.03, 0], size: 0.09 }, objs: world(k, g),
      update(t) {
        g.position.set(-0.5 + Math.sin(t * 0.5) * 0.1, 1.5 + Math.sin(t * 1.4) * 0.06, -1.3)
        g.lookAt(0, 1.2, 0.2)
        rotors.forEach((r) => (r.rotation.y = t * 60))
        // a flash now and then off the bike, and one every few seconds in a sprint on it, as on the Pixel Road; never
        // held on under Reduce Motion (its light stays lit: nothing blinks)
        const f = !k.ride.still && t > 0 && (k.ride.preview ? t % 2.5 > 1.2 && t % 2.5 < 1.32 : k.ride.effort >= 1.5 && t % 3 < 0.12)
        flash.intensity = f ? 6 : 0
        glow.scale.setScalar(f ? 0.8 : 0.001)
      },
    }
  } },
  'pet.ghost': { build(k) {
    const pts: THREE.Vector2[] = []
    for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI * 0.5; pts.push(new THREE.Vector2(Math.sin(a) * 0.22, 0.25 + Math.cos(a) * 0.22)) }
    pts.push(new THREE.Vector2(0.22, -0.08))
    const geo = new THREE.LatheGeometry(pts.reverse(), 28)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < -0.07) pos.setY(i, -0.08 + Math.sin(Math.atan2(pos.getX(i), pos.getZ(i)) * 6) * 0.04)
    geo.computeVertexNormals()
    const g = new THREE.Group()
    g.add(mesh(geo, mat('#eef3fa', { emissive: '#9fc6ff', ei: 0.35, opacity: 0.88, side: THREE.DoubleSide, rough: 0.6 })))
    for (const sx of [-1, 1]) g.add(sphere(0.035, mat('#111111'), [sx * 0.07, 0.3, 0.19], [1, 1.4, 0.6], 8))
    g.add(sphere(0.03, mat('#111111'), [0, 0.2, 0.205], [1, 1.2, 0.5], 8))
    const light = new THREE.PointLight('#bfe0ff', 0.8, 2)
    light.position.set(0, 0.2, 0)
    g.add(light)
    return { head: { obj: g, at: [0, 0.46, 0], size: 0.2 }, objs: world(k, g), update(t) { g.position.set(0.25 + Math.sin(t * 0.8) * 0.12, 0.6 + Math.sin(t * 1.6) * 0.08, -1.7); g.rotation.z = Math.sin(t * 1.6) * 0.08 } }
  } },
  'pet.ufo': { build(k) {
    const pts = [new THREE.Vector2(0, -0.05), new THREE.Vector2(0.18, -0.06), new THREE.Vector2(0.45, -0.01), new THREE.Vector2(0.5, 0.02), new THREE.Vector2(0.3, 0.07), new THREE.Vector2(0, 0.08)]
    const g = new THREE.Group()
    g.add(mesh(new THREE.LatheGeometry(pts, 40), mat('#c9ccd1', { metal: 0.9, rough: 0.25 })))
    g.add(mesh(new THREE.SphereGeometry(0.18, 24, 12, 0, TAU, 0, Math.PI / 2), mat('#9fdcff', { opacity: 0.55, metal: 0.2, rough: 0.05, emissive: '#1a4a6a' }), [0, 0.07, 0]))
    const lights: THREE.Mesh[] = []
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; const l = sphere(0.022, mat(C.gold, { emissive: C.gold, ei: 2 }), [Math.cos(a) * 0.46, 0.0, Math.sin(a) * 0.46], undefined, 8); lights.push(l); g.add(l) }
    const beam = mesh(new THREE.CylinderGeometry(0.25, 0.85, 1, 32, 1, true), mat('#b7f0ff', { additive: true, opacity: 0.16, side: THREE.DoubleSide }))
    const pool = mesh(new THREE.CircleGeometry(0.9, 32), mat('#b7f0ff', { additive: true, opacity: 0.25, map: soft() }), [0, 0.012, 0.1], [-Math.PI / 2, 0, 0])
    const p = new Particles(30)
    return {
      head: { obj: g, at: [0, 0.24, 0], size: 0.18 }, objs: world(k, g, beam, pool, p.obj),
      update(t) {
        const y = 3.0 + Math.sin(t * 1.2) * 0.06
        g.position.set(0, y, 0.1)
        g.rotation.y = t * 1.5
        // the lights walk round a step a second (nothing blinks)
        lights.forEach((l, i) => ((l.material as THREE.MeshStandardMaterial).emissiveIntensity = (i + Math.floor(t)) % 3 === 0 ? 3 : 0.4))
        beam.scale.set(1, y - 0.05, 1)
        beam.position.set(0, (y - 0.05) / 2, 0.1)
        ;(beam.material as THREE.MeshBasicMaterial).opacity = 0.13 + 0.05 * Math.sin(t * 3)
        for (let i = 0; i < 30; i++) { const age = (t * 0.4 + hash(i, 1)) % 1; const r = 0.15 + hash(i, 2) * 0.55 * (1 - age); const a = hash(i, 3) * TAU + t; p.set(i, Math.cos(a) * r, age * (y - 0.2), 0.1 + Math.sin(a) * r, '#e8fbff', 0.8 * Math.sin(age * Math.PI), 0.05) }
        p.done()
      },
    }
  } },
  'pet.geese': { build(k) {
    const flock = [0, 1, 2].map((i) => { const b = bird({ body: '#f4f4f0', belly: '#e2e4e8', head: '#f4f4f0', beak: C.orange, legs: C.orange, size: 0.6, longNeck: true }); b.g.position.set(-0.25 + i * 0.4, 0, -1.9 - i * 0.7); return b })
    const honk = textSprite('HONK', '#ffffff', 0.24)
    honk.position.set(0.15, 1.35, -2.3)
    return { head: { obj: flock[0]!.headG, at: [0, 0.12, 0], size: 0.14 }, objs: world(k, ...flock.map((b) => b.g), honk), update(t) { flock.forEach((b, i) => { b.legs.forEach((l, j) => (l.rotation.x = Math.sin(t * 14 + j * Math.PI + i) * 0.6)); b.wings.forEach((w, j) => (w.rotation.z = (j ? 1 : -1) * (0.4 + Math.sin(t * 10 + i) * 0.3))); b.g.position.y = Math.abs(Math.sin(t * 14 + i)) * 0.03 }); honk.visible = !k.ride.still && (k.ride.preview || k.ride.effort < 0.5) && t % 1.4 < 0.7 } }
  } },
  'pet.hatchling': { build(k) {
    const d = dragon(DRAGON, 9, { walk: true, shell: true, wingK: 0.45 })
    d.g.scale.setScalar(0.3)
    return { head: { obj: d.mouth.parent!, at: [0, 0.1, 0.02], size: 0.2 }, objs: world(k, d.g), update(t) { d.update(t); d.g.position.set(0.15, 0.11 + Math.abs(Math.sin(t * 4.5)) * 0.08, -1.6) } }
  } },
  'pet.drake': { build(k) {
    const d = dragon(DRAGON, 5)
    d.g.scale.setScalar(0.55)
    const smoke = new Particles(30, false)
    return { head: { obj: d.mouth.parent!, at: [0, 0.1, 0.02], size: 0.2 }, objs: world(k, d.g, smoke.obj), update(t) { d.update(t); d.g.position.set(1.5, 1.2 + Math.sin(t * 1.5) * 0.08, -0.8); const m = k.toRider(d.mouth, v()); for (let i = 0; i < 30; i++) { const age = (t * 0.8 + hash(i, 1)) % 1; smoke.set(i, m.x + (hash(i, 2) - 0.5) * 0.2 * age, m.y + age * 0.5, m.z + age * 0.4, '#c9ccd1', ((k.ride.preview ? t % 6 < 2.5 : (k.ride.overFtp ?? k.ride.effort >= 1)) ? 0.7 : 0) * (1 - age), 0.08 + age * 0.25) } smoke.done() } }
  } },
  'pet.dragon': { build(k) {
    const d = dragon(DRAGON, 3.2)
    d.g.scale.setScalar(1.05)
    const fire = breath(3.2)
    const light = new THREE.PointLight('#ff8a2a', 0, 8)
    return { head: { obj: d.mouth.parent!, at: [0, 0.1, 0.02], size: 0.2 }, objs: world(k, d.g, fire.p.obj, light), update(t) { d.update(t); d.g.position.set(2.2, 2.6 + Math.sin(t * 1.0) * 0.15, -0.5); d.g.rotation.x = -0.08; const m = k.toRider(d.mouth, v()); const on = !k.ride.noFire && (k.ride.preview || (k.ride.overFtp ?? k.ride.effort >= 1)); fire.p.obj.visible = on; fire.update(t, m, v(-0.12, -0.18, 1).normalize()); light.position.copy(m).add(v(0, 0, 1)); light.intensity = on && (t % 4.5) / 4.5 < 0.45 ? 4 : 0 } }
  } },
  'pet.elder': { build(k) {
    const d = dragon(ELDER, 2.2)
    d.g.scale.setScalar(1.7)
    const fire = breath(7, 140)
    const light = new THREE.PointLight('#ff9a3a', 0, 14)
    return { head: { obj: d.mouth.parent!, at: [0, 0.1, 0.02], size: 0.2 }, objs: world(k, d.g, fire.p.obj, light), update(t) { d.update(t); d.g.position.set(1.0, 4.0 + Math.sin(t * 0.7) * 0.2, 0.5); d.g.rotation.x = -0.06; const m = k.toRider(d.mouth, v()); const on = !k.ride.noFire && (k.ride.preview || k.ride.gradePct >= 3); fire.p.obj.visible = on; fire.update(t, m, v(-0.15, -0.12, 1).normalize()); light.position.copy(m).add(v(0, 0, 2)); light.intensity = on && (t % 4.5) / 4.5 < 0.45 ? 8 : 0 } }
  } },
  'pet.phoenix': { build(k) {
    const g = new THREE.Group()
    const em = (c: string, e: string, ei = 1) => mat(c, { emissive: e, ei, rough: 0.5, side: THREE.DoubleSide })
    g.add(sphere(0.22, em('#ff8a2a', '#ff5a00', 0.8), [0, 0, 0], [0.8, 0.75, 1.3]))
    const hd = new THREE.Group()
    hd.position.set(0, 0.2, 0.3)
    hd.add(sphere(0.12, em('#ffb347', '#ff7a00', 0.8)))
    hd.add(mesh(new THREE.ConeGeometry(0.035, 0.14, 6), em('#ffe27a', '#ffb000'), [0, -0.02, 0.15], [Math.PI / 2, 0, 0]))
    for (let i = 0; i < 4; i++) hd.add(new THREE.Mesh(taper([v(0, 0.08, -0.02), v(0, 0.2 + i * 0.03, -0.12 - i * 0.04), v(0, 0.24 + i * 0.04, -0.28 - i * 0.05)], 0.02, 0.003, { radial: 5 }), em('#ffe27a', '#ffb000', 1.2)))
    for (const sx of [-1, 1]) hd.add(sphere(0.018, mat('#111111'), [sx * 0.08, 0.03, 0.07], undefined, 6))
    g.add(hd)
    const wings: THREE.Group[] = []
    for (const sx of [-1, 1]) {
      const w = new THREE.Group()
      w.position.set(sx * 0.12, 0.08, 0)
      for (let i = 0; i < 9; i++) { const u = i / 8; const len = 0.5 + 0.55 * Math.sin(u * 2.6 + 0.3); const f = mesh(new THREE.CircleGeometry(1, 12), em(i % 2 ? '#ffb347' : '#ff7a1a', i % 2 ? '#ff9a00' : '#e04000', 1.1), [sx * (0.15 + u * 0.75), 0.05, -0.1 - u * 0.35], [-Math.PI / 2, 0, sx * (0.3 + u * 0.5)], [0.08, len / 2, 1]); w.add(f) }
      wings.push(w)
      g.add(w)
    }
    const tails = [0, 1, 2].map((i) => { const geo = taper([v(0, 0, -0.25), v((i - 1) * 0.1, 0.05, -0.9), v((i - 1) * 0.2, -0.05, -1.7)], 0.07, 0.01, { radial: 6 }); g.add(new THREE.Mesh(geo, em(i === 1 ? '#ffe27a' : '#ff5a1a', i === 1 ? '#ffb000' : '#ff3000', 1.2))); return geo })
    const p = new Particles(120, false)
    const light = new THREE.PointLight('#ff9a3a', 3, 7)
    g.add(light)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), color: '#ff9a3a', blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22 }))
    halo.scale.set(2.0, 2.0, 1)
    g.add(halo)
    const w = v()
    return {
      head: { obj: hd, at: [0, 0.11, 0.02], size: 0.14 }, objs: world(k, g, p.obj),
      update(t) {
        g.position.set(2.0, 2.4 + Math.sin(t * 1.2) * 0.15, -0.6)
        const f = Math.sin(t * 3.4)
        wings[0]!.rotation.set(0, 0, -0.8 * f)
        wings[1]!.rotation.set(0, 0, 0.8 * f)
        tails.forEach((geo, i) => retaper(geo, [v(0, 0, -0.25), v((i - 1) * 0.1 + Math.sin(t * 3 + i) * 0.08, 0.05, -0.9), v((i - 1) * 0.22 + Math.sin(t * 3 + i + 1) * 0.15, -0.05 + Math.sin(t * 2 + i) * 0.1, -1.7)]))
        // its embers, out where nothing may burn (the bird flies on)
        p.obj.visible = !k.ride.noFire
        for (let i = 0; i < 120; i++) { const age = (t * 0.9 + hash(i, 1)) % 1; w.set((hash(i, 2) - 0.5) * 0.4, (hash(i, 3) - 0.5) * 0.3, -0.4 - age * 3.2); k.toRider(g, w); p.set(i, w.x, w.y - age * 0.4, w.z, FIRE(age), 1 - age, 0.14 * (1 - age) + 0.05) }
        p.done()
      },
    }
  } },

  // ---- auras ----
  'aura.raincloud': { build(k) {
    const g = new THREE.Group()
    const grey = mat('#8a94a8', { rough: 1, flat: true }), dk = mat('#6b7484', { rough: 1, flat: true })
    for (let i = 0; i < 9; i++) g.add(mesh(new THREE.IcosahedronGeometry(0.15 + hash(i, 1) * 0.1, 1), i % 3 ? grey : dk, [(hash(i, 2) - 0.5) * 0.55, (hash(i, 3) - 0.3) * 0.12, (hash(i, 4) - 0.5) * 0.35]))
    const rain = new Particles(70, false)
    return {
      objs: world(k, g, rain.obj),
      update(t) {
        k.toRider(k.head, g.position.set(0, 0.62 + Math.sin(t * 1.5) * 0.03, 0.05))
        for (let i = 0; i < 70; i++) { const age = (t * 1.6 + hash(i, 1)) % 1; rain.set(i, g.position.x + (hash(i, 2) - 0.5) * 0.55, g.position.y - 0.1 - age * 1.6, g.position.z + (hash(i, 3) - 0.5) * 0.35, '#9fd4ff', 0.9, 0.03) }
        rain.done()
      },
    }
  } },
  'aura.gold': { build(k) {
    const p = new Particles(60)
    const light = new THREE.PointLight('#ffd34a', 2.5, 4)
    light.position.set(0, 1.1, 0.2)
    return { objs: world(k, p.obj, light), aura: true, update(t) { for (let i = 0; i < 60; i++) { const age = (t * 0.45 + hash(i, 1)) % 1; const a = hash(i, 2) * TAU; p.set(i, Math.cos(a) * (0.35 + hash(i, 3) * 0.3), 0.2 + hash(i, 4) * 1.4 + age * 0.6, 0.1 + Math.sin(a) * 0.5 - age * 0.6, i % 2 ? '#fff3b0' : '#f2c230', Math.sin(age * Math.PI), 0.05) } p.done(); light.intensity = 2.2 + Math.sin(t * 3) * 0.5 } }
  } },
  'aura.ascended': { build(k) {
    const geo = new THREE.CylinderGeometry(0.7, 1.0, 14, 32, 8, true)
    const cols = new Float32Array(geo.getAttribute('position').count * 3)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) { const k2 = 1 - (pos.getY(i) + 7) / 14; cols.set([1 * k2 + 0.2, 0.92 * k2 + 0.15, 0.6 * k2 + 0.05], i * 3) }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    const col = mesh(geo, mat('#ffffff', { additive: true, opacity: 0.32, side: THREE.DoubleSide, vc: true }), [0, 7, 0.1])
    const pool = mesh(new THREE.CircleGeometry(1.4, 32), mat('#fff3b0', { additive: true, opacity: 0.5, map: soft() }), [0, 0.015, 0.1], [-Math.PI / 2, 0, 0])
    const p = new Particles(80)
    const light = new THREE.PointLight('#fff0b0', 4, 6)
    light.position.set(0, 2.5, 0.2)
    return { objs: world(k, col, pool, p.obj, light), aura: true, update(t) { (col.material as THREE.MeshBasicMaterial).opacity = 0.26 + 0.08 * Math.sin(t * 2); for (let i = 0; i < 80; i++) { const age = (t * 0.25 + hash(i, 1)) % 1; const a = hash(i, 2) * TAU, r = hash(i, 3) * 0.8; p.set(i, Math.cos(a) * r, age * 8, 0.1 + Math.sin(a) * r, '#fffbe6', Math.sin(age * Math.PI), 0.06) } p.done() } }
  } },
}
const DRAGON = { body: '#2f9e5a', belly: '#f2e27a', wing: '#58c27f', horn: '#f4f1e6', eye: '#f2c230' }
const ELDER = { body: '#d4a72c', belly: '#fff3cf', wing: '#e8c374', horn: '#fff8e0', eye: '#e0383b' }

/**
 * A handlebar mustache drawn on in marker pen by a friend watching the ride (a Hogbucks prank: `look.mustache`), over
 * whatever face piece is worn: fuller than the wardrobe's handlebar, curled up at the ends, in marker black, and a
 * hair in front of the face so it sits over one. While the pen draws it (`reveal`, 0 to 1), it comes out from the
 * middle one side at a time with a cartoon marker at the stroke's tip; otherwise it's all there.
 */
export const MARKER_MUSTACHE: Item3 = { build(k) {
  const e = k.eyes, y = e.y - 0.06, z = e.z + 0.009
  const g = new THREE.Group()
  const ink = mat('#15110e', { rough: 0.95 })
  const sides = [-1, 1].map((sx) => {
    const pts = [v(0, y, z + 0.005), v(sx * 0.026, y - 0.006, z + 0.001), v(sx * 0.052, y - 0.004, z - 0.011), v(sx * 0.07, y + 0.016, z - 0.022), v(sx * 0.06, y + 0.034, z - 0.022), v(sx * 0.048, y + 0.026, z - 0.018)]
    const m = new THREE.Mesh(taper(pts, 0.012, 0.0035, { radial: 7, segs: 30 }), ink)
    g.add(m)
    return { m, pts }
  })
  // the pen: white barrel, black cap and nib, nib down, tipped toward the face
  const pen = new THREE.Group()
  pen.add(mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.09, 12), mat('#f4f4f0', { rough: 0.5 }), [0, 0.058, 0]))
  pen.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 12), mat('#15110e', { rough: 0.5 }), [0, 0.115, 0]))
  pen.add(mesh(new THREE.CylinderGeometry(0.0092, 0.0092, 0.012, 12), mat('#2f9d57', { rough: 0.5 }), [0, 0.04, 0]))
  pen.add(mesh(new THREE.ConeGeometry(0.0075, 0.016, 10), mat('#15110e', { rough: 0.5 }), [0, 0.006, 0], [Math.PI, 0, 0]))
  pen.visible = false
  g.add(pen)
  const tip = new THREE.Vector3()
  const show = (part: THREE.Mesh, f: number) => {
    const n = part.geometry.index?.count ?? 0
    part.geometry.setDrawRange(0, Math.round((n / 42) * Math.max(0, Math.min(1, f))) * 42)
  }
  return {
    objs: head(k, g),
    reveal(r) {
      if (r === null || r >= 1) {
        for (const s of sides) show(s.m, 1)
        pen.visible = false
        return
      }
      // the rider's right side first, then their left; the pen at the end of the stroke as it goes
      const first = Math.min(1, r * 2)
      const second = Math.max(0, r * 2 - 1)
      show(sides[0]!.m, first)
      show(sides[1]!.m, second)
      const s = r < 0.5 ? sides[0]! : sides[1]!
      crPoint(s.pts, Math.max(0.001, r < 0.5 ? first : second), tip)
      pen.visible = true
      pen.position.set(tip.x, tip.y, tip.z + 0.012)
      pen.rotation.set(0.5 + Math.sin(r * 60) * 0.12, 0, (r < 0.5 ? 1 : -1) * 0.45)
    },
  }
} }
