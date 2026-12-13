// The Hogbucks shop's riders in 3D (core/wardrobe/riders.ts): the body is the
// rig's own, painted in the kit shader (kit-paint.ts: the skeleton's bones on
// a black suit, the hog's hide, the brainrot set's deep-fried kit), and these
// are the pieces each puts on the rig: the skeleton's jaw, rattling on the
// bumps; the hog's head, round body, trotters and tail; and the secret rider's head, the
// approved photo cut-out (the Clav coach's own, as photo-head.ts wears it),
// over the modelled head with the helmet taken off. Keyed by the jersey's id.
import * as THREE from 'three'
import { BELLY, BONE, HIDE, HIDE_DARK, HOOF, SNOUT, SNOUT_DISC, TUSK } from '@core/wardrobe'
import clavHeadUrl from '../../../../../coach/toon/heads/clav-nyfw-2026-head.webp'
import clavJawUrl from '../../../../../coach/toon/heads/clav-nyfw-2026-jaw.webp'
import type { Item3, Kx } from './frame'
import { back, box, canvasTex, hash, head, mat, mesh, sphere, taper } from './kit'

/** How tall the photo head is, m: a caricature's, half again a real one (as photo-head.ts has it). */
const PHOTO_M = 0.44
/** Where its middle is in the head frame: up from the head's middle, a touch forward, so the chin sits at the collar. */
const PHOTO_AT = new THREE.Vector3(0, 0.08, 0.04)
/** How far toward the camera it stands off the head, m, so the modelled head is always behind it. */
const PHOTO_OUT = 0.13

/**
 * Whether the skeleton's jaw is dropped now: now and then while riding (every few seconds; on a loop off the bike) it
 * drops open twice, a second apart, as if shaken loose by the bumps (nothing blinks faster). Never under Reduce Motion.
 */
export function jawDropped(t: number, ride: { still: boolean; moving: boolean; preview?: boolean }): boolean {
  if (ride.still || !(ride.moving || ride.preview)) return false
  const c = t % (ride.preview ? 2.2 : 4.4)
  return c < 1.4 && c % 1 < 0.4
}

const _m = new THREE.Matrix4()
const _look = new THREE.Matrix4()
const _eye = new THREE.Vector4()
const _cam = new THREE.Vector3()
const _at = new THREE.Vector3()
const _to = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/**
 * Turns a cut-out to whatever camera draws it, `out` m toward it from where `anchor` is and `down` m down its own face:
 * worked out as it's drawn, from the camera's own matrices, so it faces the map's bare-matrix camera too.
 */
function faceCamera(o: THREE.Mesh, anchor: THREE.Object3D, out: number, down: () => number): void {
  o.frustumCulled = false
  o.onBeforeRender = (_r, _scene, camera) => {
    // where the camera is: the point every ray it draws comes from
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
    _eye.set(0, 0, 1, 0).applyMatrix4(_m)
    if (Math.abs(_eye.w) < 1e-9) return
    _cam.set(_eye.x / _eye.w, _eye.y / _eye.w, _eye.z / _eye.w)
    anchor.getWorldPosition(_at)
    _to.subVectors(_cam, _at).normalize()
    _at.addScaledVector(_to, out)
    _look.lookAt(_cam, _at, UP)
    _q.setFromRotationMatrix(_look)
    _at.addScaledVector(_s.copy(UP).applyQuaternion(_q), -down())
    o.matrixWorld.compose(_at, _q, _s.setScalar(PHOTO_M))
  }
}

/**
 * The hog's hide for its round parts (head, chest, belly), wrapped round a sphere from its back: bristles all over, the
 * darker stripe down the back (a quarter of the way round from -X is the front, three quarters the back), the belly
 * paler under the front. Made once and shared.
 */
const hideTex: Partial<Record<'belly' | 'back', THREE.Texture>> = {}
function hideTexture(withBelly = true): THREE.Texture {
  const key = withBelly ? 'belly' : 'back'
  let tex = hideTex[key]
  if (!tex) {
    tex = canvasTex(256, 128, (g) => {
      g.fillStyle = HIDE
      g.fillRect(0, 0, 256, 128)
      if (withBelly) {
        g.fillStyle = BELLY
        g.beginPath()
        g.ellipse(64, 96, 46, 34, 0, 0, Math.PI * 2)
        g.fill()
      }
      g.fillStyle = HIDE_DARK
      g.fillRect(180, 0, 24, 128)
      for (let i = 0; i < 900; i++) {
        g.globalAlpha = 0.55 + hash(i, 4) * 0.35
        g.fillRect(hash(i, 1) * 256, hash(i, 2) * 128, 1.2, 3 + hash(i, 3) * 4)
      }
      g.globalAlpha = 1
    })
    tex.userData.shared = true
    hideTex[key] = tex
  }
  return tex
}

const pelvis = (k: Kx, ...o: THREE.Object3D[]) => {
  k.pelvis.add(...o)
  return o
}

/** The photos, loaded once and kept (the next ride wears the same), each with when it's in. */
const photos = new Map<string, { texture: THREE.Texture; loaded: Promise<void> }>()
function photo(url: string): { texture: THREE.Texture; loaded: Promise<void> } {
  let p = photos.get(url)
  if (!p) {
    let done: () => void = () => undefined
    const loaded = new Promise<void>((resolve) => (done = resolve))
    // a photo that won't load just leaves the head off; nothing waits on it for long
    const texture = new THREE.TextureLoader().load(url, done, undefined, done)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    texture.userData.shared = true
    p = { texture, loaded: Promise.race([loaded, new Promise<void>((r) => setTimeout(r, 3000))]) }
    photos.set(url, p)
  }
  return p
}
const photoTexture = (url: string) => photo(url).texture
const photoLoaded = (url: string) => photo(url).loaded

export const RIDERS: Record<string, Item3> = {
  'jersey.skeleton': { build(k) {
    // the jawbone round the chin, its lower teeth along the front, hinged under the ears; the skull itself is painted
    const e = k.eyes
    const bone = mat(BONE, { rough: 0.55 })
    const hinge = new THREE.Group()
    hinge.position.set(0, e.y - 0.06, e.z - 0.075)
    const jaw = new THREE.Group()
    const arc = mesh(new THREE.TorusGeometry(0.045, 0.009, 6, 20, Math.PI), bone, [0, -0.048, 0.03], [Math.PI / 2, 0, 0], [1.15, 1.45, 1])
    jaw.add(arc)
    for (let i = -2; i <= 2; i++) jaw.add(box(0.008, 0.01, 0.006, bone, [i * 0.011, -0.04, 0.094 - Math.abs(i) * 0.006]))
    hinge.add(jaw)
    return {
      objs: head(k, hinge),
      update(t) {
        jaw.rotation.x = jawDropped(t, k.ride) ? 0.16 : 0
      },
    }
  } },
  'jersey.hog-rider': { build(k) {
    // an animal on the bike: a hog's head round the modelled one under the helmet (a long snout to a brown disc with
    // its nostrils, small tusks, small eyes under a heavy brow, ears standing up beside the helmet), a round body over
    // the chest and belly, trotters on both hands and the curly tail; the hide shader does the rest (kit-paint.ts)
    const e = k.eyes
    const hide = mat('#ffffff', { map: hideTexture(), rough: 0.95 })
    const plain = mat(HIDE, { rough: 0.9 })
    const dark = mat(HIDE_DARK, { rough: 0.9 })
    const hoof = mat(HOOF, { rough: 0.5 })
    const g = new THREE.Group()
    // the head, deeper and longer than a face, its chin a little paler
    g.add(sphere(1, hide, [0, -0.025, 0.025], [0.118, 0.112, 0.14], 24))
    // the snout, tapering out to its disc, and the disc's two nostrils
    const sy = e.y - 0.05
    g.add(mesh(new THREE.CylinderGeometry(0.046, 0.056, 0.11, 24), mat(SNOUT, { rough: 0.8 }), [0, sy, 0.185], [Math.PI / 2, 0, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.014, 28), mat(SNOUT_DISC, { rough: 0.7 }), [0, sy, 0.243], [Math.PI / 2, 0, 0]))
    for (const sx of [-1, 1]) {
      g.add(sphere(0.012, mat('#1e130c', { rough: 0.6 }), [sx * 0.018, sy, 0.25], [0.6, 1.1, 0.35], 10))
      // a tusk up out of the jaw either side of the snout
      g.add(mesh(new THREE.ConeGeometry(0.009, 0.05, 8), mat(TUSK, { rough: 0.35 }), [sx * 0.045, sy - 0.04, 0.18], [0.25, 0, -sx * 0.35]))
      // a small eye, and the heavy brow over it
      g.add(sphere(0.0095, mat('#111111', { rough: 0.3 }), [sx * 0.058, e.y + 0.006, 0.141], undefined, 10))
      g.add(sphere(0.014, dark, [sx * 0.058, e.y + 0.024, 0.133], [1.6, 0.45, 0.7], 10))
      // the ears, standing up and out beside the helmet, their insides darker
      const ear = new THREE.Group()
      ear.add(mesh(new THREE.ConeGeometry(0.056, 0.12, 12), plain, [0, 0.06, 0], undefined, [1, 1, 0.75]))
      ear.add(mesh(new THREE.ConeGeometry(0.036, 0.085, 10), dark, [0, 0.05, 0.02], undefined, [1, 1, 0.4]))
      ear.position.set(sx * 0.11, 0.03, -0.025)
      ear.rotation.set(0.3, 0, -sx * 0.5)
      g.add(ear)
    }
    // the round body: a barrel from the chest down over the belly, its paler patch low on the front, and the hips' own
    // round under it (riding, the two bend apart); the back no prouder than the rider's own, so what's worn on it still
    // hangs where it does
    const chest = sphere(1, hide, [0, -0.085, k.backZ + 0.172], [0.215, 0.275, 0.175], 28)
    const belly = sphere(1, mat('#ffffff', { map: hideTexture(false), rough: 0.95 }), [0, 0.14, 0.035], [0.19, 0.16, 0.165], 28)
    // trotters on both hands, cloven, over the fingers (the right hand's point down -X, the left's down +X)
    const trotter = (fx: number) => {
      const t = new THREE.Group()
      for (const sz of [-1, 1]) t.add(mesh(new THREE.CapsuleGeometry(0.021, 0.055, 4, 10), hoof, [fx * 0.075, 0, sz * 0.013], [0, 0, Math.PI / 2]))
      t.add(sphere(0.036, plain, [fx * 0.02, 0, 0], [1, 0.9, 1.1], 12))
      return t
    }
    const right = trotter(-1)
    const left = trotter(1)
    k.hand.add(right)
    k.handL.add(left)
    // and the curly tail
    const curl: THREE.Vector3[] = []
    for (let i = 0; i <= 24; i++) {
      const u = i / 24
      const a = u * Math.PI * 3.2
      const r = 0.026 * (1 - u * 0.45)
      curl.push(new THREE.Vector3(Math.cos(a) * r - 0.026, 0.06 + Math.sin(a) * r + u * 0.02, -0.14 - u * 0.07))
    }
    const tail = new THREE.Mesh(taper(curl, 0.009, 0.004, { radial: 8, segs: 48 }), plain)
    return { objs: [...head(k, g), ...back(k, chest), ...pelvis(k, belly, tail), right, left] }
  } },
  'jersey.clav': { build(k) {
    // the approved cut-out, head and jaw, always turned to the camera and stood off the head toward it; the helmet off
    const plane = new THREE.PlaneGeometry(1, 1)
    const photo = (url: string) => new THREE.MeshBasicMaterial({ map: photoTexture(url), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide })
    const face = new THREE.Mesh(plane, photo(clavHeadUrl))
    const jaw = new THREE.Mesh(plane, photo(clavJawUrl))
    // the jaw a hair nearer the camera, so the two never fight over the same depth
    jaw.renderOrder = 1
    const anchor = new THREE.Group()
    anchor.position.copy(PHOTO_AT)
    anchor.add(face, jaw)
    faceCamera(face, anchor, PHOTO_OUT, () => 0)
    faceCamera(jaw, anchor, PHOTO_OUT + 0.003, () => 0)
    const helmet = k.helmet
    return {
      objs: head(k, anchor),
      ready: Promise.all([clavHeadUrl, clavJawUrl].map(photoLoaded)).then(() => undefined),
      show() {
        if (helmet) helmet.visible = false
      },
      hide() {
        if (helmet) helmet.visible = true
      },
    }
  } },
}
