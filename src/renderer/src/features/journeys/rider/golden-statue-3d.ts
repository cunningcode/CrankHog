import * as THREE from 'three'
import { STATUE_EVERY_M } from '@core/pixel-road/statue'
import { buildHogMesh } from '../../hogbucks/hog-mesh'
import { disposeTree } from './dispose'
import type { PacksRoad } from './road-packs-3d'

// The golden hog statue in 3D (the Big Hog's first size, core/hogbucks/big-hog-unlocks.ts):
// a gold hog on a stone plinth with a gold plaque, standing well back from the
// road facing it, one just ahead of where the ride began and then one every
// STATUE_EVERY_M along the course (core/pixel-road/statue.ts has the Pixel
// Road's). Everyone's scenery once the community has fed the Big Hog that far,
// not a pack; still (a statue), so Reduce Motion asks nothing of it; never on
// the road, never Sir Loin (gold, no rider, never pink). Built once, set down
// again as the rider goes on, freed with the layer.

/** How far ahead and behind a statue is set down, m. */
const AHEAD_M = 1_500
const BEHIND_M = 150
/** At most this many stand at once. */
const MAX_STATUES = 3
/** How far off the road's middle it stands, m (bands at the summits stand at 5, fans at 4 to 6). */
const SIDE_M = 10
/** Set down again once the rider is this far on, m. */
const PLACE_EVERY_M = 60
/** The first stands this far ahead of where the ride began, m. */
const FIRST_AHEAD_M = 120

/** One statue: plinth, cap, plaque and the hog, facing +Z. */
function statue(gold: THREE.Material, stone: THREE.Material, cap: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1, 1), stone)
  plinth.position.y = 0.5
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.12, 1.16), cap)
  top.position.y = 1.06
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.26, 0.03), gold)
  plaque.position.set(0, 0.55, 0.51)
  g.add(plinth, top, plaque)
  // the hog, all in gold: its own materials freed, the statue's shared one in their place
  const hog = buildHogMesh({ hide: '#f2c230' })
  const own = new Set<THREE.Material>()
  hog.root.traverse((o) => {
    const m = (o as THREE.Mesh).material
    if (!m) return
    for (const x of Array.isArray(m) ? m : [m]) own.add(x)
    ;(o as THREE.Mesh).material = gold
  })
  for (const m of own) m.dispose()
  // a plain group's size (never a rig bone): a hog half again its life size on the plinth
  hog.root.scale.setScalar(1.4)
  hog.root.position.y = 1.12
  g.add(hog.root)
  g.visible = false
  return g
}

export class GoldenStatues3D {
  /** Placed in the scene as it was when they were set down (moved with the layer's anchor, as the road packs are). */
  readonly placed = new THREE.Group()
  private readonly statues: THREE.Group[] = []
  private readonly mats: THREE.Material[]
  private placedAtM = -Infinity
  private retryAt = Infinity
  private firstM: number | null = null
  private readonly at = new THREE.Vector3()
  private readonly ahead = new THREE.Vector3()

  constructor(private readonly road: PacksRoad) {
    const gold = new THREE.MeshStandardMaterial({ color: '#f2c230', metalness: 0.8, roughness: 0.28, emissive: '#2e2106' })
    const stone = new THREE.MeshStandardMaterial({ color: '#9aa0aa', roughness: 0.85 })
    const cap = new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: 0.8 })
    this.mats = [gold, stone, cap]
    for (let i = 0; i < MAX_STATUES; i++) {
      const s = statue(gold, stone, cap)
      this.statues.push(s)
      this.placed.add(s)
    }
  }

  /** Sets the statues down again (the ground under them came in, or moved). */
  again(): void {
    this.placedAtM = -Infinity
  }

  /** Sets the statues down beside the road as the rider goes on (`atM` along the course, `dir` the way, `t` s). */
  update(atM: number, dir: 1 | -1, t: number, setDown: () => void): void {
    this.firstM ??= atM + dir * FIRST_AHEAD_M
    if (Math.abs(atM - this.placedAtM) <= PLACE_EVERY_M && t <= this.retryAt) return
    this.placedAtM = atM
    setDown()
    // some of the ground not in yet: tried again in a moment
    this.retryAt = this.setDown(atM, dir) ? Infinity : t + 3
  }

  /** False when some of the ground under a statue wasn't in yet. */
  private setDown(atM: number, dir: 1 | -1): boolean {
    let n = 0
    let whole = true
    const put = (m: number, k: number) => {
      if (n >= MAX_STATUES || m < 0 || m > this.road.lengthM) return
      const d = (m - atM) * dir
      if (d < -BEHIND_M || d > AHEAD_M) return
      const side = k % 2 ? -SIDE_M : SIDE_M
      if (!this.road.beside(m, side, this.at) || !this.road.beside(m, 0, this.ahead)) {
        whole = false
        return
      }
      const s = this.statues[n++]!
      s.position.copy(this.at)
      // facing the road
      s.rotation.set(0, Math.atan2(this.ahead.x - this.at.x, this.ahead.z - this.at.z), 0)
      s.visible = true
    }
    if (this.firstM !== null) put(this.firstM, 0)
    const lo = Math.min(atM - dir * BEHIND_M, atM + dir * AHEAD_M)
    const hi = Math.max(atM - dir * BEHIND_M, atM + dir * AHEAD_M)
    for (let k = Math.max(1, Math.ceil(lo / STATUE_EVERY_M)); k * STATUE_EVERY_M <= hi; k++) put(k * STATUE_EVERY_M, k)
    for (let i = n; i < this.statues.length; i++) this.statues[i]!.visible = false
    return whole
  }

  dispose(): void {
    this.placed.removeFromParent()
    // the shared materials once, then the geometries (disposeTree frees what it finds; a material twice is harmless)
    disposeTree(this.placed)
    for (const m of this.mats) m.dispose()
  }
}
