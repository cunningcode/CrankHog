import * as THREE from 'three'
import type { Look } from '@core/wardrobe'
import { disposeTree } from '../journeys/rider/dispose'
import { RiderRig, type RiderMotion } from '../journeys/rider/rider-rig'
import { Extras3D, needsExtras, prepareExtras, setParticleViewport, type Ride3D } from '../journeys/rider/wardrobe/extras-3d/frame'
import { shopFraming, VIEWS } from './rider-still'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

// The Locker's and the Trough's picture of the rider on the bike in 3D, under
// the avatar: pedalling along at an easy pace, as the Pixel Road's picture
// beside it rides along, with what rides with them (the bits, the wheels, a
// pet, a trail, an aura) doing what it does. The three-quarter view the stills
// take (rider-still.ts), on a road whose centre line streams by. It draws about
// 30 times a second while it's on screen and the window is up, and holds still
// under Reduce Motion: the rider mid-stroke, as the still was.

export interface RidingView {
  /** Dresses the rider in a look; the newest asked for wins. */
  setLook(look: Look): Promise<void>
  /** Stops drawing while off screen; resumes. */
  setPaused(paused: boolean): void
  dispose(): void
}

/** An easy ride on the flat, off the bike's real ride: a shop bike shows what it does on a loop. */
const RIDE: RiderMotion = { cadence: 85, speedMps: 7, standing: false, grip: 'hoods', effort: 0.7, preview: true }
/** Under Reduce Motion, mid-stroke and held there. */
const HELD: RiderMotion = { ...RIDE, cadence: 0.0001, speedMps: 0, still: true, preview: false }
/** Coasting to a stop, to settle a new rider into the saddle before the first frame. */
const SETTLE: RiderMotion = { ...RIDE, cadence: 0, speedMps: 0, preview: false }
/** Off the bike there's nothing to react to: everything shows what it does on a loop (held still under Reduce Motion). */
const EXTRAS_RIDE: Ride3D = { speedMps: RIDE.speedMps, effort: 0, gradePct: 0, moving: true, still: false, preview: true }
const EXTRAS_HELD: Ride3D = { ...EXTRAS_RIDE, moving: false, still: true }
/** About 30 frames a second: plenty for pedalling, and half the GPU's work of every frame. */
const FRAME_MS = 33
/** The centre line's dashes: how long, the gap between, and how far out from the rider's line, m. */
const DASH_M = 1.2
const DASH_EVERY_M = 3
const LINE_X = 0.85
const DASHES = 9

export async function createRidingView(canvas: HTMLCanvasElement, look: Look, opts: { reduceMotion?: boolean } = {}): Promise<RidingView> {
  const still = opts.reduceMotion === true
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#9cc7ec')
  scene.add(new THREE.HemisphereLight('#dfeeff', '#56603f', 2.1))
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
  sun.position.set(-0.5, 1, 0.3)
  scene.add(sun)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.9 }))
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  // the centre line, streaming back past the rider (one geometry and one material for all of it)
  const line = new THREE.Group()
  const dash = new THREE.PlaneGeometry(0.08, DASH_M)
  dash.rotateX(-Math.PI / 2)
  const paint = new THREE.MeshStandardMaterial({ color: '#e8e2cc', roughness: 0.8 })
  for (let i = 0; i < DASHES; i++) {
    const m = new THREE.Mesh(dash, paint)
    m.position.set(LINE_X, 0.003, (i - DASHES / 2) * DASH_EVERY_M)
    line.add(m)
  }
  scene.add(line)
  const camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 100)

  let rig: RiderRig | null = null
  let extras: Extras3D | null = null
  let paused = false
  let disposed = false
  let raf = 0
  let last = performance.now()
  let drawn = -Infinity
  /** How far the road has gone by, m, for the centre line. */
  let rolled = 0
  /** Under Reduce Motion, a frame asked for and not drawn yet (the window was hidden): the loop waits for it. */
  let owed = false
  const drawing = new THREE.Vector2()
  /** The screen's pixel density as last sized for: a move to another screen sizes again. */
  let dpr = window.devicePixelRatio || 1

  const size = () => {
    dpr = window.devicePixelRatio || 1
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  size()

  /**
   * The three-quarter view, stood back for a shop bike's size: measured once for each rider, as it's settled, since a
   * spinning wheel's box grows and shrinks as it turns and the camera would pump with it.
   */
  const aim = (r: RiderRig, l: Look) => {
    const v = VIEWS.three
    const fit = shopFraming(l, r)
    const { pos, target } = fit ? fit(v) : { pos: new THREE.Vector3(...v.pos), target: new THREE.Vector3(...v.target) }
    camera.position.copy(pos)
    camera.lookAt(target)
  }

  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    if (rig) {
      if (still) {
        // mid-stroke, with the near (left) pedal coming over the top, as the still had it
        Object.assign(rig as unknown as { crank: number; crankRate: number }, { crank: 0.9, crankRate: 0 })
        rig.update(0.001, HELD)
      } else rig.update(dt, RIDE)
    }
    extras?.update(still ? 0 : dt, still ? EXTRAS_HELD : EXTRAS_RIDE)
    if (!still) {
      rolled = (rolled + RIDE.speedMps * dt) % DASH_EVERY_M
      line.position.z = -rolled
    }
    setParticleViewport(renderer.getDrawingBufferSize(drawing).y)
    renderer.render(scene, camera)
    if (extras) extras.drawPasses(renderer, scene, camera)
  }

  const loop = (now: number) => {
    raf = 0
    if (disposed || paused) return
    // no frame comes at all while nobody can see the window or nobody is using it (next-frame.ts)
    if (now - drawn >= FRAME_MS) {
      // a move to a screen of another pixel density, which the canvas's own size doesn't show
      if ((window.devicePixelRatio || 1) !== dpr) size()
      drawn = now
      owed = false
      frame(now)
    }
    // under Reduce Motion the loop runs only until the frame asked for is drawn
    if (!still || owed) raf = nextDecorationFrame(loop, drawn + FRAME_MS - now)
  }
  /** Draws again: the loop if it's stopped, or the one frame Reduce Motion gets. */
  function kick(): void {
    owed = true
    if (disposed || paused || raf) return
    last = performance.now()
    drawn = -Infinity
    raf = nextDecorationFrame(loop)
  }
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => (size(), kick())) : null
  resize?.observe(canvas)
  // a move to a screen of another pixel density sizes again and draws, even with the loop stopped (Reduce Motion)
  const onWindowResize = () => {
    if ((window.devicePixelRatio || 1) === dpr) return
    size()
    kick()
  }
  window.addEventListener('resize', onWindowResize)

  let wanted = 0
  const build = async (l: Look) => {
    const ticket = ++wanted
    const next = await RiderRig.create({ jersey: l.jersey.base, shorts: l.pants.base, skin: l.body.skin, helmet: l.helmet.shell, frame: l.bike.colour }, l)
    await prepareExtras(l)
    if (disposed || ticket !== wanted) {
      next.dispose()
      return
    }
    // the wardrobe's extras, hung on the rig in its rest pose before it rides
    const nextExtras = needsExtras(l) ? new Extras3D(next) : null
    nextExtras?.wear(l)
    extras?.dispose()
    rig?.dispose()
    rig = next
    extras = nextExtras
    scene.add(next.root)
    if (nextExtras) scene.add(nextExtras.group)
    // settled into the saddle before the first frame shows, and framed as it's settled
    for (let i = 0; i < 4; i++) next.update(0.25, SETTLE)
    aim(next, l)
    // a photo head comes in after the rider's up: drawn again then (the one frame under Reduce Motion is taken by then)
    nextExtras?.ready.then(
      () => rig === next && kick(),
      () => undefined,
    )
    kick()
  }
  try {
    await build(look)
  } catch (e) {
    disposed = true
    resize?.disconnect()
    window.removeEventListener('resize', onWindowResize)
    disposeTree(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }

  return {
    setLook: (l) => build(l).catch((e: unknown) => console.error('[wardrobe] the 3D rider could not be dressed', e)),
    setPaused(p) {
      paused = p
      if (p && raf) {
        dropFrame(raf)
        raf = 0
      }
      kick()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (raf) dropFrame(raf)
      resize?.disconnect()
      window.removeEventListener('resize', onWindowResize)
      extras?.dispose()
      extras = null
      rig?.dispose()
      rig = null
      disposeTree(scene)
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
