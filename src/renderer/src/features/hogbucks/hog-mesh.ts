import * as THREE from 'three'

// A low-poly hog standing still, from primitives, after the war hog's boar
// (journeys/rider/wardrobe/shop-mounts.ts): the Big Hog in the shop (brown,
// a gold coin on a collar) and the crew's boar beside its banner's arch (a
// bristly ridge, tusks). Never pink: only Sir Loin is. It faces +Z, its hooves
// on y 0, about a metre nose to tail. `poseHog` moves it a little while it
// stands (a breath, an ear flicked now and then, a chew, a snort's puff) with
// rotations and positions only, writing into what it already has, so a frame
// allocates nothing; still under Reduce Motion.

export interface HogStyle {
  hide: string
  /** A ridge of dark bristles down the back: a wild boar. */
  ridge?: boolean
  /** Tusks up from the jaw. */
  tusks?: boolean
  /** A gold collar with a coin hanging under the chin. */
  collar?: boolean
  /** A puff in front of the snout for a snort (hidden until poseHog shows it). */
  puff?: boolean
}

export interface HogMesh {
  root: THREE.Group
  body: THREE.Group
  head: THREE.Group
  jaw: THREE.Group
  ears: THREE.Group[]
  tail: THREE.Group
  puff: THREE.Mesh | null
}

const BODY_Y = 0.46
const HEAD_REST = 0.08

const flat = (color: string | THREE.Color, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true })

function ico(m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, detail = 1): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, detail), m)
  o.position.set(x, y, z)
  o.scale.set(sx, sy, sz)
  return o
}

/** Builds a hog in `style`. Everything in it is its own (geometries, materials): free it with disposeTree. */
export function buildHogMesh(style: HogStyle): HogMesh {
  const root = new THREE.Group()
  const body = new THREE.Group()
  const head = new THREE.Group()
  const jaw = new THREE.Group()
  const tail = new THREE.Group()
  root.add(body)
  body.position.y = BODY_Y
  const base = new THREE.Color(style.hide)
  const hide = flat(base)
  const dark = flat(base.clone().multiplyScalar(0.62))
  const belly = flat(base.clone().lerp(new THREE.Color('#d9c7a0'), 0.3))
  const snoutM = flat(base.clone().lerp(new THREE.Color('#e0b080'), 0.35))
  const disc = flat('#3a2e29', 0.7)
  const hoof = flat('#211a16', 0.6)
  const eyeM = new THREE.MeshStandardMaterial({ color: '#120c0a', roughness: 0.25 })

  // four legs, hooves on the ground
  for (const [x, z] of [
    [0.15, 0.28],
    [-0.15, 0.28],
    [0.15, -0.3],
    [-0.15, -0.3],
  ] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, BODY_Y - 0.05, 7), hide)
    leg.position.set(x, (BODY_Y - 0.05) / 2 + 0.04, z)
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.05, 7), hoof)
    h.position.set(x, 0.025, z)
    root.add(leg, h)
  }
  // the body: a deep chest and a round rump, paler underneath, a darker back
  body.add(ico(hide, 0, 0.02, 0.17, 0.28, 0.3, 0.38, 2), ico(hide, 0, 0, -0.22, 0.27, 0.28, 0.36, 2), ico(belly, 0, -0.16, 0.0, 0.2, 0.12, 0.42), ico(dark, 0, 0.2, 0.02, 0.18, 0.1, 0.4))
  if (style.ridge) {
    const bristle = flat('#2a1d15', 1)
    for (let i = 0; i < 18; i++) {
      const z = -0.5 + (i / 17) * 0.92
      const h = 0.08 * (0.7 + 0.6 * Math.abs(Math.sin(i * 2.3)))
      const c = new THREE.ConeGeometry(0.028, h, 4)
      c.translate(0, h / 2, 0)
      c.rotateX(-0.6)
      c.translate(0, 0.27 - z * z * 0.25 + (z > 0 ? 0.03 : 0), z)
      body.add(new THREE.Mesh(c, bristle))
    }
  }
  // the head: round, a snout with its flat dark end, little eyes, ears that can flick, a jaw that can drop
  head.position.set(0, HEAD_REST, 0.48)
  body.add(head)
  head.add(ico(hide, 0, 0, 0.04, 0.2, 0.2, 0.22, 2))
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.13, 0.2, 10), snoutM)
  snout.rotation.x = Math.PI / 2
  snout.position.set(0, -0.03, 0.24)
  head.add(snout)
  const end = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.025, 14), disc)
  end.rotation.x = Math.PI / 2
  end.position.set(0, -0.03, 0.345)
  head.add(end)
  jaw.position.set(0, -0.1, 0.12)
  head.add(jaw)
  jaw.add(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.04, 0.2), dark).translateZ(0.1))
  const ears: THREE.Group[] = []
  for (const sx of [-1, 1]) {
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), disc).translateX(sx * 0.03).translateY(-0.04).translateZ(0.36))
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), eyeM).translateX(sx * 0.11).translateY(0.07).translateZ(0.15))
    const ear = new THREE.Group()
    ear.position.set(sx * 0.11, 0.15, -0.02)
    const eg = new THREE.ConeGeometry(0.06, 0.16, 3)
    eg.translate(0, 0.08, 0)
    eg.scale(1, 1, 0.4)
    const em = new THREE.Mesh(eg, dark)
    em.rotation.z = -sx * 0.45
    ear.add(em)
    head.add(ear)
    ears.push(ear)
    if (style.tusks) {
      const t = new THREE.ConeGeometry(0.018, 0.1, 6)
      t.translate(0, 0.05, 0)
      const tusk = new THREE.Mesh(t, flat('#efe6cf', 0.45))
      tusk.position.set(sx * 0.07, -0.08, 0.28)
      tusk.rotation.set(-0.3, 0, -sx * 0.35)
      head.add(tusk)
    }
  }
  if (style.collar) {
    const gold = new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.3, metalness: 0.6 })
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 28), gold)
    band.position.set(0, 0.05, 0.38)
    band.rotation.x = 0.35
    body.add(band)
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 20), gold)
    coin.rotation.x = Math.PI / 2
    coin.position.set(0, -0.2, 0.47)
    body.add(coin)
  }
  // the curly tail
  tail.position.set(0, 0.08, -0.56)
  body.add(tail)
  const tp: THREE.Vector3[] = []
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2 * 1.4
    tp.push(new THREE.Vector3(Math.sin(a) * 0.04, Math.cos(a) * 0.04 - 0.04 + i * 0.005, -i * 0.01))
  }
  tail.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tp), 24, 0.014, 6), hide))
  let puff: THREE.Mesh | null = null
  if (style.puff) {
    puff = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: '#ebf1f7', transparent: true, opacity: 0, depthWrite: false }))
    puff.position.set(0, -0.03, 0.42)
    puff.visible = false
    head.add(puff)
  }
  return { root, body, head, jaw, ears, tail, puff }
}

const TAU = Math.PI * 2
/** A breath every four seconds, an ear flicked every five, a chew about once a second, a snort every seven, ms. */
const BREATH_MS = 4_000
const EAR_EVERY_MS = 5_000
const EAR_MS = 400
const CHEW_MS = 1_000
const SNORT_EVERY_MS = 7_000
const SNORT_MS = 900

/**
 * Moves the hog for time `t` (ms): breathing, an ear flicked now and then, chewing while `chewing`, a snort's puff
 * while `snorts`. `still` (Reduce Motion) puts it at rest.
 */
export function poseHog(h: HogMesh, t: number, opts: { chewing?: boolean; snorts?: boolean; still?: boolean } = {}): void {
  const still = opts.still === true
  h.body.position.y = BODY_Y + (still ? 0 : Math.sin((t / BREATH_MS) * TAU) * 0.008)
  const flick = still ? 0 : t % EAR_EVERY_MS < EAR_MS ? Math.sin(((t % EAR_EVERY_MS) / EAR_MS) * Math.PI) * 0.5 : 0
  for (let i = 0; i < h.ears.length; i++) h.ears[i]!.rotation.x = -flick
  const chew = !still && opts.chewing ? 0.5 - 0.5 * Math.cos(((t % CHEW_MS) / CHEW_MS) * TAU) : 0
  h.jaw.rotation.x = chew * 0.35
  h.head.rotation.x = chew * 0.06
  h.tail.rotation.z = still ? 0 : Math.sin((t / 2_600) * TAU) * 0.25
  if (h.puff) {
    const p = still || !opts.snorts ? 1 : (t % SNORT_EVERY_MS) / SNORT_MS
    h.puff.visible = p < 1
    if (p < 1) {
      h.puff.position.z = 0.42 + p * 0.12
      const m = h.puff.material as THREE.MeshBasicMaterial
      m.opacity = 0.7 * (1 - p)
      h.head.rotation.x = Math.sin(p * Math.PI) * -0.08
    }
  }
}
