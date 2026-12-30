import * as THREE from 'three'
import type { Look } from '@core/wardrobe'

// What's more than paint: the loose hem and side pockets of trail shorts and
// the rolled cuff of jeans. Each piece is built where its bone is in the rest pose and handed to
// that bone, so it moves with the body.

export interface ArmourPiece {
  bone: string
  mesh: THREE.Object3D
}

/** Rest-pose joint positions, m: knee and ankle (left side; the right mirrors x). */
export interface Joints {
  knee: THREE.Vector3
  ankle: THREE.Vector3
}

/** The male body's (rider.glb): what the pieces were made on. */
export const MALE_JOINTS: Joints = {
  knee: new THREE.Vector3(0.114, 0.542, -0.036),
  ankle: new THREE.Vector3(0.114, 0.1, -0.0875),
}

/** The middle of the shin at height `y`, between knee and ankle (left side), a little forward of the bones. */
function shinAt(j: Joints, y: number, sx: number): THREE.Vector3 {
  const t = (j.knee.y - y) / (j.knee.y - j.ankle.y)
  const p = j.knee.clone().lerp(j.ankle, t)
  return new THREE.Vector3(sx * p.x, y, p.z + 0.012)
}

/**
 * A loose ring round each shin, `y0` to `y1` up the leg, `r0` and `r1` across at its bottom and top: a hem standing off
 * the leg, or a rolled cuff with a lip round its top.
 */
function rings(j: Joints, y0: number, y1: number, r0: number, r1: number, colour: string, lip: boolean): ArmourPiece[] {
  const cloth = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9, side: THREE.DoubleSide })
  return (['l', 'r'] as const).map((s) => {
    const sx = s === 'l' ? 1 : -1
    const g = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, 22, 1, true), cloth)
    g.add(ring)
    if (lip) {
      const roll = new THREE.Mesh(new THREE.TorusGeometry(r1, 0.006, 6, 22), cloth)
      roll.rotation.x = Math.PI / 2
      roll.position.y = (y1 - y0) / 2
      g.add(roll)
    }
    g.position.copy(shinAt(j, (y0 + y1) / 2, sx))
    return { bone: `calf_${s}`, mesh: g }
  })
}

export function buildArmour(look: Look, j: Joints = MALE_JOINTS): ArmourPiece[] {
  const out: ArmourPiece[] = []
  const KNEE = j.knee
  const ANKLE_Y = j.ankle.y
  /** A height up the male's shin, on this body's: the same share of the way from ankle to knee. */
  const shin = (y: number) => ANKLE_Y + ((y - MALE_JOINTS.ankle.y) * (KNEE.y - ANKLE_Y)) / (MALE_JOINTS.knee.y - MALE_JOINTS.ankle.y)
  // the baggies stand off the leg at their hem, just below the knee (kit-paint's CALF_PANTS); the jeans' cuff is rolled thick over the sock
  if (look.pants.pattern === 'baggies') {
    out.push(...rings(j, shin(0.442), shin(0.502), 0.07, 0.068, look.pants.base, false))
    // a pocket sewn on the outside of each thigh, its flap a little darker
    const cloth = new THREE.MeshStandardMaterial({ color: look.pants.trim, roughness: 0.9 })
    const flapMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.pants.trim).multiplyScalar(0.7), roughness: 0.9 })
    for (const s of ['l', 'r'] as const) {
      const sx = s === 'l' ? 1 : -1
      const g = new THREE.Group()
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.1, 0.1), cloth)
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.026, 0.104), flapMat)
      flap.position.y = 0.045
      g.add(pocket, flap)
      g.position.set(sx * (KNEE.x + 0.072), KNEE.y + 0.15, KNEE.z + 0.005)
      out.push({ bone: `thigh_${s}`, mesh: g })
    }
  }
  if (look.pants.pattern === 'jeans') out.push(...rings(j, shin(0.13), shin(0.172), 0.05, 0.052, look.pants.trim, true))
  return out
}
