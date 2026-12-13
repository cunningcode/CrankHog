import * as THREE from 'three'
import { SKIN, type Look } from '@core/wardrobe'
import { disposeTree } from './dispose'
import type { PacksRoad } from './road-packs-3d'
import { RiderRig } from './rider-rig'
import { canvasTex } from './wardrobe/extras-3d/kit'

// The Hogbucks shop's silly shelf in 3D (core/hogbucks/silly.ts, as the Pixel
// Road draws it in core/pixel-road/silly.ts): a statue of a rider in bronze on
// a stone plinth beside the road where its owner stood it, and a wooden sign
// at the foot of a climb a friend (or the rider) named. Set down beside the
// road like the road packs' bands (road-packs-3d.ts `PacksRoad.beside`), never
// on it, and only on the rider's own screen; nothing moves. A statue is the
// owner's own rider rig in their look, posed on their bike and cast in one
// bronze, built once each and only near the rider (at most a few at a time).

/** Where things stand on the journey, course metres, with their names (and a statue's look). */
export interface SillyCourse {
  statues: readonly { key: string; courseM: number; look: Look; name: string }[]
  signs: readonly { key: string; courseM: number; name: string }[]
}

/** How far ahead and behind statues and signs are put up, m, and how many statues at once. */
const NEAR_M = 900
const MAX_STATUES = 3
/** Set down again once the rider is this far on, m. */
const PLACE_EVERY_M = 60
/** How far off the road's middle, m (right of the way it runs). */
const SIDE_M = 5.5

const BRONZE = new THREE.MeshStandardMaterial({ color: '#9a6a37', metalness: 0.45, roughness: 0.38 })
const STONE = new THREE.MeshStandardMaterial({ color: '#a8acb3', roughness: 0.9 })

/** A plate's or a sign's face: dark capitals on brass, or cream on wood. */
function plateTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  return canvasTex(256, 80, (g) => {
    g.fillStyle = bg
    g.fillRect(0, 0, 256, 80)
    g.strokeStyle = '#111d36'
    g.lineWidth = 6
    g.strokeRect(3, 3, 250, 74)
    g.fillStyle = fg
    g.font = '900 44px "Saira", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 128, 44, 236)
  })
}

interface StatueBuilt {
  g: THREE.Group
  rig: RiderRig | null
  /** The rig's own materials, put back before it's freed (its dispose frees what's its own). */
  kept: Map<THREE.Mesh, THREE.Material | THREE.Material[]>
  plate: THREE.MeshBasicMaterial
  gone: boolean
}

export class Silly3D {
  /** Set down in the scene as of `setDown` (moved with the map's anchor, as the road packs' are). */
  readonly placed = new THREE.Group()
  private readonly statues = new Map<string, StatueBuilt>()
  private readonly signs = new Map<string, { g: THREE.Group; mat: THREE.MeshBasicMaterial }>()
  private placedAtM = -Infinity
  private placedFor: SillyCourse | null = null
  private retryAt = 0
  private readonly at = new THREE.Vector3()
  private readonly a = new THREE.Vector3()
  private readonly b = new THREE.Vector3()

  constructor(private readonly road: PacksRoad) {}

  /** Puts up what's near `atM` (course metres), set down again as the rider goes on or the list changes. */
  update(course: SillyCourse, atM: number, t: number, setDown: () => void): void {
    if (course !== this.placedFor || Math.abs(atM - this.placedAtM) > PLACE_EVERY_M || t > this.retryAt) {
      this.placedFor = course
      this.placedAtM = atM
      setDown()
      this.retryAt = this.setDown(course, atM) ? Infinity : t + 3
    }
  }

  /** True when everything near had its ground to stand on. */
  private setDown(course: SillyCourse, atM: number): boolean {
    let all = true
    const near = course.statues.filter((s) => Math.abs(s.courseM - atM) < NEAR_M).slice(0, MAX_STATUES)
    // statues no longer near go
    for (const [key, s] of this.statues)
      if (!near.some((n) => n.key === key)) {
        this.freeStatue(s)
        this.statues.delete(key)
      }
    for (const s of near) {
      let built = this.statues.get(s.key)
      if (!built) {
        built = this.buildStatue(s.look, s.name)
        this.statues.set(s.key, built)
      }
      if (!this.stand(built.g, s.courseM)) all = false
    }
    const signs = course.signs.filter((s) => Math.abs(s.courseM - atM) < NEAR_M)
    for (const [key, s] of this.signs)
      if (!signs.some((n) => n.key === key)) {
        s.g.removeFromParent()
        disposeTree(s.g)
        s.mat.map?.dispose()
        s.mat.dispose()
        this.signs.delete(key)
      }
    for (const s of signs) {
      let sign = this.signs.get(s.key)
      if (!sign) {
        sign = this.buildSign(s.name)
        this.signs.set(s.key, sign)
        this.placed.add(sign.g)
      }
      if (!this.stand(sign.g, s.courseM)) all = false
    }
    return all
  }

  /** Stands `g` beside the road at `m`, facing the way the road runs; false while the ground there hasn't loaded. */
  private stand(g: THREE.Object3D, m: number): boolean {
    if (!this.road.beside(m, SIDE_M, this.at) || !this.road.beside(m - 4, 0, this.a) || !this.road.beside(m + 4, 0, this.b)) {
      g.visible = false
      return false
    }
    g.position.copy(this.at)
    g.rotation.set(0, Math.atan2(this.b.x - this.a.x, this.b.z - this.a.z), 0)
    g.visible = true
    return true
  }

  private buildStatue(look: Look, name: string): StatueBuilt {
    const g = new THREE.Group()
    g.visible = false
    // the plinth: a stone block on a wider step, a brass plate on the road side
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 1.6), STONE).translateY(0.125))
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 1.2), STONE).translateY(0.75))
    const plate = new THREE.MeshBasicMaterial({ map: plateTexture(name.split(' ')[0]!.slice(0, 12).toUpperCase(), '#d9b25a', '#111d36') })
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.38), plate)
    // the plate faces the road: the statue stands right of it facing the way it runs, so the road is on its +X side
    face.position.set(1.105, 0.75, 0)
    face.rotation.y = Math.PI / 2
    g.add(face)
    this.placed.add(g)
    const built: StatueBuilt = { g, rig: null, kept: new Map(), plate, gone: false }
    RiderRig.create({ jersey: look.jersey.base, shorts: look.pants.base, skin: SKIN, helmet: look.helmet.shell, frame: look.bike.colour }, look)
      .then((rig) => {
        if (built.gone) return rig.dispose()
        // posed on the bike, pedals level, and held: a statue never moves
        rig.update(0, { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0.4, still: true })
        rig.root.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          built.kept.set(mesh, mesh.material)
          mesh.material = BRONZE
        })
        rig.root.position.set(0, 1.25, 0)
        g.add(rig.root)
        built.rig = rig
      })
      .catch((e: unknown) => console.error('[silly] a statue could not be cast', e))
    return built
  }

  private freeStatue(s: StatueBuilt): void {
    s.gone = true
    if (s.rig) {
      for (const [mesh, m] of s.kept) mesh.material = m
      s.rig.root.removeFromParent()
      s.rig.dispose()
    }
    s.g.removeFromParent()
    // the stone and the bronze are every statue's: only the shapes and the plate are this one's
    s.g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose())
    s.plate.map?.dispose()
    s.plate.dispose()
  }

  private buildSign(name: string): { g: THREE.Group; mat: THREE.MeshBasicMaterial } {
    const g = new THREE.Group()
    g.visible = false
    const wood = new THREE.MeshStandardMaterial({ color: '#7a4a20', roughness: 0.85 })
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), wood).translateY(1.1))
    const mat = new THREE.MeshBasicMaterial({ map: plateTexture(`▲ ${name.toUpperCase()}`, '#8a5a2b', '#ebf1f7') })
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.68), mat)
    // its face to the road, on the sign's +X side
    board.position.set(0, 2.05, 0)
    board.rotation.y = Math.PI / 2
    g.add(board)
    return { g, mat }
  }

  /** Everything off and freed. */
  dispose(): void {
    for (const s of this.statues.values()) this.freeStatue(s)
    this.statues.clear()
    for (const s of this.signs.values()) {
      disposeTree(s.g)
      s.mat.map?.dispose()
      s.mat.dispose()
    }
    this.signs.clear()
    this.placed.removeFromParent()
  }
}
