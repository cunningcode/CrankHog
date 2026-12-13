import * as THREE from 'three'
import { bigHogSize } from '@core/hogbucks/big-hog'
import { blobTexture } from '../avatar/avatar-3d'
import { currentPace } from '../journeys/frame-pace'
import { disposeTree } from '../journeys/rider/dispose'
import { buildHogMesh, poseHog, type HogMesh } from './hog-mesh'

// The Big Hog in 3D, for the shop's Silly shelf: the community's hog standing
// on a little patch of shadow, turned three-quarters to the camera, as big as
// everything everyone has fed it (core/hogbucks/big-hog.ts). The hog's own
// group is scaled by its size (a plain group, never a bone). It breathes,
// flicks an ear and chews after a feed (hog-mesh.ts poseHog); under Reduce
// Motion it's drawn once, standing still. Off screen, the loop stops.

export interface BigHog3D {
  /** How much everyone has fed it: its size. */
  setTotal(total: number): void
  /** It chews for a couple of seconds (just fed). */
  chew(): void
  setPaused(paused: boolean): void
  dispose(): void
}

/** The time between frames drawn, ms: 30 a second is plenty for a hog standing about. */
const FRAME_MS = 33
/** How long it chews after a feed, ms. */
const CHEW_FOR_MS = 2_400
/** The biggest it gets (the last stage's scale): the camera frames that, so a small hog looks small. */
const BIGGEST = 1.4

export async function createBigHog3D(canvas: HTMLCanvasElement, opts: { reduceMotion?: boolean; total?: number } = {}): Promise<BigHog3D> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  try {
    return setUp(canvas, renderer, opts)
  } catch (e) {
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }
}

function setUp(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, opts: { reduceMotion?: boolean; total?: number }): BigHog3D {
  const still = opts.reduceMotion === true
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const hemi = new THREE.HemisphereLight('#eef4ff', '#58683f', 1.9)
  const key = new THREE.DirectionalLight('#fff3df', 2.4)
  key.position.set(2, 3, 2.5)
  const rim = new THREE.DirectionalLight('#d6e8ff', 1)
  rim.position.set(-2, 2, -2)
  scene.add(hemi, key, rim)
  const camera = new THREE.PerspectiveCamera(30, 1.5, 0.05, 50)
  camera.position.set(1.7, 1.05, 2.7)
  camera.lookAt(0, 0.42 * BIGGEST, 0)

  const blob = blobTexture()
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.002
  scene.add(shadow)
  const hog: HogMesh = buildHogMesh({ hide: '#8a5a36', collar: true })
  // side on, its face turned a little to the camera
  hog.root.rotation.y = 1.2
  scene.add(hog.root)

  let total = opts.total ?? 0
  const place = () => {
    const s = bigHogSize(total).scale
    hog.root.scale.setScalar(s)
    shadow.scale.set(1.3 * s, 0.8 * s, 1)
  }
  place()

  const size = () => {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  size()

  let paused = false
  let disposed = false
  let raf = 0
  let drawn = -Infinity
  let chewUntil = 0
  const frame = (now: number) => {
    poseHog(hog, now, { chewing: now < chewUntil, still })
    renderer.render(scene, camera)
  }
  const loop = (now: number) => {
    raf = 0
    if (disposed || paused) return
    if (now - drawn < FRAME_MS || currentPace() === 'paused') {
      raf = requestAnimationFrame(loop)
      return
    }
    drawn = now
    frame(now)
    if (!still) raf = requestAnimationFrame(loop)
  }
  const kick = () => {
    if (disposed || paused || raf) return
    drawn = -Infinity
    raf = requestAnimationFrame(loop)
  }
  const resize =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          size()
          kick()
        })
      : null
  resize?.observe(canvas)
  kick()

  return {
    setTotal(t) {
      if (t === total) return
      total = t
      place()
      kick()
    },
    chew() {
      // under Reduce Motion it doesn't chew: the feed shows in the numbers
      if (still) return
      chewUntil = performance.now() + CHEW_FOR_MS
      kick()
    },
    setPaused(p) {
      paused = p
      if (p && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
      kick()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (raf) cancelAnimationFrame(raf)
      resize?.disconnect()
      disposeTree(scene)
      blob.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
