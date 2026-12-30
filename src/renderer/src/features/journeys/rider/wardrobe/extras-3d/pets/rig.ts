// A pet's bones: what bends, what rides on them, and legs that reach for the road.
import * as THREE from 'three'
import type { Part } from './part'
import { clamp, type P3 } from './math'

export type Bind = [string, number][]
export type BindFn = (p: P3) => Bind
export class Rig {
  root = new THREE.Group()
  names: string[] = []
  bones: THREE.Bone[] = []
  rest = new Map<string, THREE.Vector3>()
  skeleton!: THREE.Skeleton
  constructor(defs: Record<string, [string | null, number, number, number]>) {
    for (const [n, [p, x, y, z]] of Object.entries(defs)) {
      const b = new THREE.Bone()
      b.name = n
      const at = new THREE.Vector3(x, y, z)
      this.rest.set(n, at)
      b.position.copy(at)
      if (p) {
        b.position.sub(this.rest.get(p)!)
        this.b(p).add(b)
      } else this.root.add(b)
      this.names.push(n)
      this.bones.push(b)
    }
    this.root.updateMatrixWorld(true)
    this.skeleton = new THREE.Skeleton(this.bones)
  }
  b(n: string) {
    const i = this.names.indexOf(n)
    if (i < 0) throw new Error('no bone ' + n)
    return this.bones[i]!
  }
  /** A skin over the bones. */
  skin(part: Part, m: THREE.Material): THREE.SkinnedMesh {
    return this.add(new THREE.SkinnedMesh(part.geometry(this), m))
  }
  add(o: THREE.SkinnedMesh): THREE.SkinnedMesh {
    o.bind(this.skeleton, new THREE.Matrix4())
    o.frustumCulled = false
    o.castShadow = o.receiveShadow = true
    this.root.add(o)
    return o
  }
  /** Something rigid, placed in the model's own frame, carried by a bone. */
  hang(n: string, ...os: THREE.Object3D[]) {
    for (const o of os) {
      o.position.sub(this.rest.get(n)!)
      this.b(n).add(o)
      o.traverse((q) => {
        q.castShadow = true
        q.receiveShadow = true
      })
    }
    return os[0]!
  }
}
/** Bends a two-bone limb in the y/z plane so its end is at `to`. The rest pose sets which way the joint folds. */
export function ik(r: Rig, a: string, b: string, c: string, to: { y: number; z: number }, foot?: number, parentPitch = 0) {
  const A = r.rest.get(a)!,
    B = r.rest.get(b)!,
    C = r.rest.get(c)!
  const l1 = Math.hypot(B.y - A.y, B.z - A.z),
    l2 = Math.hypot(C.y - B.y, C.z - B.z)
  const ang = (y: number, z: number) => Math.atan2(-z, -y) // from straight down, + turns the end toward -z; rotation.x is the same sense
  const r1 = ang(B.y - A.y, B.z - A.z),
    r2 = ang(C.y - B.y, C.z - B.z)
  const dy = to.y - A.y,
    dz = to.z - A.z
  const L = Math.min(Math.hypot(dy, dz), (l1 + l2) * 0.998)
  const base = ang(dy, dz)
  const k1 = Math.acos(clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1)),
    k2 = Math.acos(clamp((l1 * l1 + l2 * l2 - L * L) / (2 * l1 * l2), -1, 1))
  const s = r2 - r1 >= 0 ? 1 : -1
  const w1 = base - s * k1,
    w2 = w1 + s * (Math.PI - k2)
  r.b(a).rotation.x = w1 - r1 - parentPitch
  r.b(b).rotation.x = w2 - r2 - (w1 - r1)
  if (foot !== undefined) r.b(c).rotation.x = foot - (w2 - r2)
  return Math.PI - k2
}
/** A pet's bones: each one's parent and where it sits in the model. */
export type Def = Record<string, [string | null, number, number, number]>

/** Where a hat sits: the top of the head as the model stands at rest (`at`), and how wide the head is there. */
export function crownAt(rig: Rig, bone: string, at: P3, size: number): { obj: THREE.Object3D; at: P3; size: number } {
  const r = rig.rest.get(bone)!
  return { obj: rig.b(bone), at: [at[0] - r.x, at[1] - r.y, at[2] - r.z], size }
}
