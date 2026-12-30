import * as THREE from 'three'

// Where the rider's pet stands with the 3D avatar (the placement mockup's
// default, Ray's call): walkers beside the rider's left hand or in front of the
// bike, flyers over it, each at its own size. A pet's model is built for the
// ride view (the rider at the origin facing +Z, the pet behind), so it's moved
// from where it was built (`NATIVE`) to its spot; riding, it's left where it
// was built, following behind.

interface Spot {
  at: readonly [number, number, number]
  /** Its size here. */
  s: number
  /** Turned about the vertical, radians. */
  ry: number
}

/** Where each pet's model puts it, built for the ride view. */
const NATIVE: Record<string, readonly [number, number, number]> = {
  'pet.pigeon': [0.1, 0, -1.7],
  'pet.dog': [0.1, 0, -1.8],
  'pet.crab': [0.1, 0, -1.7],
  'pet.goose': [0.15, 0, -1.9],
  'pet.ducks': [0.1, 0, -1.7],
  'pet.hatchling': [0.15, 0, -1.6],
  'pet.geese': [0.15, 0, -2.03],
  'pet.drone': [-0.5, 1.5, -1.3],
  'pet.ghost': [0.25, 0.6, -1.7],
  'pet.ufo': [0, 3.0, 0.1],
  'pet.drake': [1.5, 1.2, -0.8],
  'pet.dragon': [2.2, 2.6, -0.5],
  'pet.elder': [1.0, 4.0, 0.5],
  'pet.phoenix': [2.0, 2.4, -0.6],
  'pet.shark': [0.1, 0, -1.8],
  'pet.croc': [0.9, 1.6, -1.2],
}

/** Beside the standing avatar. */
const BESIDE: Record<string, Spot> = {
  'pet.pigeon': { at: [0.5, 0, 0.25], s: 1.0, ry: -0.6 },
  'pet.dog': { at: [0.44, 0, 0.34], s: 1.0, ry: -0.62 },
  'pet.crab': { at: [0.5, 0, 0.3], s: 1.3, ry: -0.6 },
  'pet.goose': { at: [0.5, 0, 0.25], s: 0.43, ry: -0.6 },
  'pet.ducks': { at: [0.4, 0, 0.62], s: 0.75, ry: -0.75 },
  'pet.hatchling': { at: [0.48, 0, 0.36], s: 0.81, ry: -0.6 },
  'pet.geese': { at: [0.66, 0, -0.1], s: 0.37, ry: -0.6 },
  'pet.drone': { at: [0.42, 1.72, 0.2], s: 0.53, ry: 0 },
  'pet.ghost': { at: [0.5, 0.9, 0.1], s: 0.67, ry: -0.5 },
  'pet.ufo': { at: [0, 1.95, -0.2], s: 0.65, ry: 0 },
  'pet.drake': { at: [-0.85, 1.25, -0.3], s: 0.54, ry: 0.9 },
  'pet.dragon': { at: [-1.0, 1.62, -0.9], s: 0.26, ry: 0.9 },
  'pet.elder': { at: [-0.95, 1.55, -1.4], s: 0.29, ry: 0.9 },
  'pet.phoenix': { at: [-0.9, 1.6, -0.5], s: 0.4, ry: 0.9 },
  'pet.shark': { at: [0.46, 0, 0.36], s: 0.9, ry: -0.6 },
  'pet.croc': { at: [-0.9, 1.5, -0.6], s: 0.45, ry: 0.9 },
}

const UP = new THREE.Vector3(0, 1, 0)
/** Worked in every frame, so made once. */
const OFF = new THREE.Vector3()

/**
 * A pet grown by treats moves back behind the rider (away from the camera, so it never covers them), m for each time its
 * starting size, and in toward them, so it stays in the picture with its head just past theirs, as the 2D avatar has
 * it: a walker to their right, a flyer to their left, `GROWN_IN` across at full size.
 */
const GROWN_BACK = -0.6
const GROWN_IN = { walker: 0.55, flyer: -0.35 }

/**
 * Puts the group the pet was built in where it goes: beside the standing avatar, or as built while riding. `size` is how
 * big its treats have made it (core/wardrobe/pet-growth.ts `petSize`; pet-acts-3d.ts scales the model itself).
 */
export function placePet3d(group: THREE.Object3D, petId: string, riding: boolean, size = 1): void {
  const spot = BESIDE[petId]
  const native = NATIVE[petId]
  if (riding || !spot || !native) {
    group.position.set(0, 0, 0)
    group.rotation.set(0, 0, 0)
    group.scale.setScalar(1)
  } else {
    const off = OFF.set(...native).multiplyScalar(spot.s).applyAxisAngle(UP, spot.ry)
    const g = Math.max(0, size - 1)
    const into = Math.min(1, g / 3)
    const x = spot.at[0] + ((spot.at[0] < 0 ? GROWN_IN.flyer : GROWN_IN.walker) - spot.at[0]) * into
    group.position.set(x - off.x, spot.at[1] - off.y, spot.at[2] - off.z + GROWN_BACK * g)
    group.rotation.set(0, spot.ry, 0)
    group.scale.setScalar(spot.s)
  }
  group.updateMatrixWorld(true)
}
