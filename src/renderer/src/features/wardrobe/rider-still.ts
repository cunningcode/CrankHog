import * as THREE from 'three'
import { isShopFrame, type Look } from '@core/wardrobe'
import { disposeTree } from '../journeys/rider/dispose'
import { RiderRig } from '../journeys/rider/rider-rig'
import { Extras3D, needsExtras, prepareExtras, setParticleViewport } from '../journeys/rider/wardrobe/extras-3d/frame'

// Stills of the 3D rider in a look, for the wardrobe lab (the Locker's and the
// Trough's picture of the rider on the bike is live, rider-live.ts, from the
// same three-quarter view). One renderer, built on first use and kept until
// let go (releaseStills); one rig at a time, posed mid-stroke and photographed
// from the side, three-quarter front or behind (the chase camera's view on the
// road).

export type StillView = 'side' | 'three' | 'chase'

export interface Still {
  side: string
  three: string
  chase: string
}

const W = 600
const H = 450
/** Where each view's camera stands and looks, m (the rider at the origin facing +Z). */
export const VIEWS: Record<StillView, { pos: [number, number, number]; target: [number, number, number] }> = {
  side: { pos: [-3.2, 1.15, 0.05], target: [0, 0.92, 0.05] },
  three: { pos: [-2.25, 1.45, 2.65], target: [0, 0.98, 0.05] },
  chase: { pos: [0.5, 1.8, -3.7], target: [0, 1.0, 0.1] },
}

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
}

let stage: Stage | null = null
/** Stills are taken one at a time: each waits for the one before. */
let queue: Promise<unknown> = Promise.resolve()

function setUp(): Stage {
  if (stage) return stage
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(W, H)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#9cc7ec')
  scene.add(new THREE.HemisphereLight('#dfeeff', '#56603f', 2.1))
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
  sun.position.set(-0.5, 1, 0.3)
  scene.add(sun)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.9 }))
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  stage = { renderer, scene, camera: new THREE.PerspectiveCamera(30, W / H, 0.05, 100) }
  return stage
}

/** The rider in `look`, photographed from each of `views`, as JPEG data URLs. */
export function riderStills<V extends StillView>(look: Look, views: readonly V[]): Promise<Record<V, string>> {
  const next = queue.then(async () => {
    const { renderer, scene, camera } = setUp()
    const rig = await RiderRig.create({ jersey: look.jersey.base, shorts: look.pants.base, skin: look.body.skin, helmet: look.helmet.shell, frame: look.bike.colour }, look)
    // the wardrobe's extras, hung on the rig in its rest pose before it's posed for the picture
    await prepareExtras(look)
    const extras = needsExtras(look) ? new Extras3D(rig) : null
    try {
      scene.add(rig.root)
      if (extras) {
        extras.wear(look)
        scene.add(extras.group)
        // a photo head has to be in before the picture's taken
        await extras.ready
      }
      // mid-stroke, with the near (left) pedal coming over the top
      for (let i = 0; i < 4; i++) rig.update(0.25, { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0.8 })
      Object.assign(rig as unknown as { crank: number; crankRate: number }, { crank: 0.9, crankRate: 0 })
      rig.update(0.001, { cadence: 0.0001, speedMps: 0, standing: false, grip: 'hoods', effort: 0.8 })
      // off the bike: the extras show what they do, caught a moment in
      extras?.update(1.3, { speedMps: 8, effort: 0, gradePct: 0, moving: true, still: false, preview: true })
      setParticleViewport(H)
      const out = {} as Record<V, string>
      const fit = shopFraming(look, rig)
      for (const v of views) {
        const { pos, target } = fit ? fit(VIEWS[v]) : { pos: new THREE.Vector3(...VIEWS[v].pos), target: new THREE.Vector3(...VIEWS[v].target) }
        camera.position.copy(pos)
        camera.lookAt(target)
        renderer.render(scene, camera)
        extras?.drawPasses(renderer, scene, camera)
        out[v] = renderer.domElement.toDataURL('image/jpeg', 0.88)
      }
      return out
    } finally {
      // out of the scene and off the GPU, even when a render fails
      extras?.dispose()
      rig.dispose()
    }
  })
  queue = next.catch(() => undefined)
  return next
}

/**
 * The Hogbucks shop's bikes come in all sizes (a penny-farthing's rider sits up over a 1.3 m wheel, a tandem is 2.4 m
 * long, a Big Wheel is down by the road): each view keeps its angle, but looks at the middle of the rider and bike and
 * stands back far enough to get them all in. The wardrobe's own bikes keep the views as they are.
 */
export function shopFraming(look: Look, rig: RiderRig): ((view: (typeof VIEWS)[StillView]) => { pos: THREE.Vector3; target: THREE.Vector3 }) | null {
  if (!isShopFrame(look.bike.frame) || look.bike.frame === 'gold') return null
  const box = new THREE.Box3().setFromObject(rig.root)
  const size = box.getSize(new THREE.Vector3())
  const mid = box.getCenter(new THREE.Vector3())
  // the road bike's rider, helmet to tyres and wheel to wheel, for what the views were set up for (a little more room
  // under the tallest, the horse and the war hog, so their hooves stay in)
  const k = Math.max(1, size.y / 1.55, size.z / 1.9)
  return (view) => {
    const target = new THREE.Vector3(view.target[0], Math.max(view.target[1], mid.y + 0.02), mid.z)
    const from = new THREE.Vector3(...view.pos).sub(new THREE.Vector3(...view.target))
    return { pos: target.clone().addScaledVector(from, k), target }
  }
}

/** Lets the renderer and its WebGL context go once the stills asked for so far are taken; the next still builds them again. */
export function releaseStills(): Promise<void> {
  const done = queue.then(() => {
    if (!stage) return
    const { renderer, scene } = stage
    stage = null
    disposeTree(scene)
    renderer.dispose()
    renderer.forceContextLoss()
  })
  queue = done.catch(() => undefined)
  return done
}

/** Stills from all three sides for many outfits, reporting as each lands (the lab). */
export async function renderStills(outfits: { key: string; look: Look }[], onStill: (all: Record<string, Still>) => void): Promise<void> {
  const all: Record<string, Still> = {}
  for (const { key, look } of outfits) {
    all[key] = await riderStills(look, ['side', 'three', 'chase'])
    onStill(all)
  }
}
