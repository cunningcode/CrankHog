// What a modelled pet hands back: the whole of it, how it moves, and where a hat goes.
import type * as THREE from 'three'
import type { P3 } from './math'

export interface Pet {
  /** Standing (or flying) at its own origin, facing +z. */
  obj: THREE.Object3D
  /** The others that come with it (the ducklings, the other two geese), about the same origin: they walk on behind when it rides on a bike's seat. */
  rest?: THREE.Object3D
  /** `t` in seconds. `breath` is how hard it breathes fire or smoke, 0 to 1, for those that do. */
  update: (t: number, breath?: number) => void
  /** For one with a beam: how far down the road is, m. */
  drop?: (h: number) => void
  /** Where a hat sits, in the frame of the part it rides on. */
  head: { obj: THREE.Object3D; at: P3; size: number }
}
