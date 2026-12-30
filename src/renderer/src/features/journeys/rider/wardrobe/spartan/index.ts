import * as THREE from 'three'
import type { Look } from '@core/wardrobe'
import { referenceHeight, type PaintFrame } from '../kit-paint'
import type { LeanBody } from '../lean'
import { builtUp, normalsOf, refine, sounding, type Build } from './body'
import { Cape, PINS } from './cape'
import { BRONZE, leather, metal, TRIM, wool } from './materials'
import { joined } from './sewing'
import { beltArt, chestArt, cuirassPieces, greavePieces, type Leg, type Pieces, type Stuff } from './plates'
import { ease, vec, type Place } from './shape'

// The Spartan, put on: his body built up (body.ts) for the kit's paint to show bare, then his plates (plates.ts) on the
// same bones and the cape at his shoulders (cape.ts). The helm and the shield are their own items (helm.ts, shield.ts).
// All of it is shaped on the male body; anyone else's is moved onto his first, and what's made is moved back.

/** What the look has of it: the breastplate and the greaves are each worn alone too. */
const buildOf = (look: Look): Build => ({ arms: look.jersey.pattern === 'cuirass', legs: look.pants.pattern === 'greaves' })
export const isSpartan = (look: Look): boolean => buildOf(look).arms || buildOf(look).legs

/** Moves places between a body and the male's: heights by their landmarks, the arms out to his. */
interface Warp {
  to: (p: Place) => Place
  back: (p: Place) => Place
}
const SAME: Warp = { to: (p) => p, back: (p) => p }
function warpOf(f: PaintFrame | null): Warp {
  if (!f) return SAME
  const other: PaintFrame = { from: f.to, to: f.from, armShift: -f.armShift }
  const out = (x: number) => x + Math.sign(x) * f.armShift * ease(0.13, 0.25, Math.abs(x))
  return {
    to: (p) => ({ x: out(p.x), y: referenceHeight(p.y, f), z: p.z }),
    back: (p) => {
      let [a, b] = [p.x - 0.1, p.x + 0.1]
      for (let i = 0; i < 22; i++) {
        const m = (a + b) / 2
        if (out(m) < p.x) a = m
        else b = m
      }
      return { x: (a + b) / 2, y: referenceHeight(p.y, other), z: p.z }
    },
  }
}
function moved(from: Float32Array, by: (p: Place) => Place): Float32Array {
  const to = new Float32Array(from.length)
  for (let i = 0; i < from.length; i += 3) {
    const p = by({ x: from[i]!, y: from[i + 1]!, z: from[i + 2]! })
    to[i] = p.x
    to[i + 1] = p.y
    to[i + 2] = p.z
  }
  return to
}
function movedBody(b: LeanBody, by: (p: Place) => Place): LeanBody {
  const [skin, drape] = [moved(b.skin, by), moved(b.drape, by)]
  return { ...b, rest: moved(b.rest, by), skin, drape, skinNormal: normalsOf(skin, b.triangles), drapeNormal: normalsOf(drape, b.triangles) }
}

/** A body built up for the armour, all but `bare` on the male's frame. */
export interface Spartan {
  /** Itself again, for the paint to show his skin on. */
  bare: LeanBody
  coarse: LeanBody
  fine: LeanBody
  warp: Warp
  build: Build
  pieces?: Pieces
  pins?: THREE.Vector3[]
}
/** Her arms get more than half of what his do. */
const HER_ARMS = 0.6
const HIS_ARMS = 1.15

const kept = new WeakMap<LeanBody, Map<string, Spartan>>()
/** `lean` built up for what the look has on, once for each body. */
export function spartanBody(lean: LeanBody, names: readonly string[], look: Look, frame: PaintFrame | null): Spartan {
  const build = buildOf(look)
  const key = `${build.arms}-${build.legs}`
  const all = kept.get(lean) ?? new Map<string, Spartan>()
  kept.set(lean, all)
  const had = all.get(key)
  if (had) return had
  const warp = warpOf(frame)
  const coarse = builtUp(frame ? movedBody(lean, warp.to) : lean, names, build, frame ? HER_ARMS : HIS_ARMS)
  const place = (b: LeanBody, i: number): Place => ({ x: Math.abs(b.skin[i * 3]!), y: b.skin[i * 3 + 1]!, z: b.skin[i * 3 + 2]! })
  const shins = (p: Place) => build.legs && p.y > 0.08 && p.y < 0.62
  const once = refine(coarse, (i) => {
    const p = place(coarse, i)
    return shins(p) || (build.arms && ((p.x > 0.15 && p.x < 0.7) || (p.y > 0.96 && p.y < 1.56 && p.x <= 0.15)))
  })
  // the breastplate's front, where the muscles are, and the greaves
  const fine = refine(once, (i) => {
    const p = place(once, i)
    return shins(p) || (build.arms && p.x < 0.18 && p.y > 1 && p.y < 1.5 && p.z > -0.05)
  })
  const made: Spartan = { bare: frame ? movedBody(once, warp.back) : once, coarse, fine, warp, build }
  all.set(key, made)
  return made
}

const MATERIALS: Record<Stuff, () => THREE.Material> = {
  breast: () => metal(BRONZE, { engrave: chestArt() }),
  bronze: () => metal(BRONZE),
  trim: () => metal(TRIM),
  belt: () => metal(TRIM, { engrave: beltArt() }),
  hide: () => leather('#37231a'),
  strap: () => leather('#4a2d1a'),
  tunic: () => wool('#5c1414', 0),
}

/** The pieces and the pins, shaped once for each body and moved back onto it. */
function shaped(s: Spartan, names: readonly string[], leg: Leg): { pieces: Pieces; pins: THREE.Vector3[] } {
  if (s.pieces && s.pins) return { pieces: s.pieces, pins: s.pins }
  const his: Leg = { knee: vec().copy(s.warp.to(leg.knee)), ankle: vec().copy(s.warp.to(leg.ankle)) }
  const parts = [...(s.build.arms ? [cuirassPieces(s.fine, s.coarse, names)] : []), ...(s.build.legs ? [greavePieces(s.fine, s.coarse, names, his)] : [])]
  const pieces: Pieces = {}
  for (const part of parts)
    for (const [stuff, g] of Object.entries(part) as [Stuff, THREE.BufferGeometry][]) {
      const had = pieces[stuff]
      pieces[stuff] = had ? joined([had, g]) : g
    }
  if (s.warp !== SAME)
    for (const g of Object.values(pieces)) {
      const at = g.getAttribute('position')
      ;(at.array as Float32Array).set(moved(at.array as Float32Array, s.warp.back))
      g.computeVertexNormals()
    }
  const middle = vec(0, 1.4, -0.05)
  const chest = sounding(s.coarse, 'drape', (p) => p.y > 1.2 && Math.abs(p.x) < 0.3)
  const pins = PINS.map(([x, y, z]) => {
    const dir = vec(x, y, z).sub(middle)
    const far = chest(middle, dir, dir.length())
    return vec().copy(s.warp.back(middle.clone().addScaledVector(dir.normalize(), far + 0.032)))
  })
  s.pieces = pieces
  s.pins = pins
  return { pieces, pins }
}

/**
 * Puts the armour on `body` (the skinned rider, still standing as modelled) in `root`, and hands back the cape, if there
 * is one, for the rig to move.
 */
export function wearSpartan(s: Spartan, body: THREE.SkinnedMesh, root: THREE.Object3D, bone: (name: string) => THREE.Object3D): Cape | null {
  const names = body.skeleton.bones.map((b) => b.name)
  const at = (n: string) => bone(n).getWorldPosition(vec())
  const { pieces, pins } = shaped(s, names, { knee: at('calf_l'), ankle: at('foot_l') })
  for (const [stuff, g] of Object.entries(pieces) as [Stuff, THREE.BufferGeometry][]) {
    const m = new THREE.SkinnedMesh(g, MATERIALS[stuff]())
    m.position.copy(body.position)
    m.quaternion.copy(body.quaternion)
    m.scale.copy(body.scale)
    m.frustumCulled = false
    body.parent!.add(m)
    m.updateMatrixWorld(true)
    m.bind(body.skeleton, body.bindMatrix)
  }
  if (!s.build.arms) return null
  const held = pins.map((p) => {
    const o = new THREE.Object3D()
    o.position.copy(p)
    root.add(o)
    bone('spine_03').attach(o)
    return o
  })
  return new Cape(root, held, bone, '#7d1013')
}
