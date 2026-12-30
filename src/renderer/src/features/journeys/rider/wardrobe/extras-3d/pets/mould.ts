// Moulds: a kind of pet is sculpted once, and every pet of that kind after it is poured from the shapes that made.
// Making a pet runs the same code either way. The first time, each shape it works out is written down in order; from
// then on the sculpting is skipped and the shapes are handed back in that order, so a pet of its own (bones, materials,
// moving by itself) costs a few milliseconds. A pet for someone else's rider can be made lighter (`lite`).
import * as THREE from 'three'

export type Mould = readonly THREE.BufferGeometry[]

interface Casting {
  /** What's poured from, or null while sculpting. */
  from: Mould | null
  shapes: THREE.BufferGeometry[]
  copies: Map<THREE.BufferGeometry, THREE.BufferGeometry>
  lite: boolean
  /** Inside a shape: one worked out from another counts as one. */
  within: boolean
}
let casting: Casting | null = null

/** Whether shapes come out of a mould now, so there's nothing to sculpt. */
export const pouring = (): boolean => !!casting?.from
/** Whether the pet being sculpted is a lighter one. */
export const lite = (): boolean => !!casting?.lite

/** The same shape for another pet: its numbers shared, its buffers on the GPU its own, freed with it. */
function copyOf(g: THREE.BufferGeometry, to: Map<THREE.BufferGeometry, THREE.BufferGeometry>): THREE.BufferGeometry {
  const had = to.get(g)
  if (had) return had
  const fur = g instanceof THREE.InstancedBufferGeometry
  const out = fur ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry()
  if (fur) (out as THREE.InstancedBufferGeometry).instanceCount = g.instanceCount
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][])
    out.setAttribute(
      name,
      a instanceof THREE.InstancedBufferAttribute
        ? new THREE.InstancedBufferAttribute(a.array, a.itemSize)
        : new THREE.BufferAttribute(a.array, a.itemSize),
    )
  if (g.index) out.setIndex(new THREE.BufferAttribute(g.index.array, 1))
  to.set(g, out)
  return out
}

/** A shape the pet being made needs: worked out by `make`, or the next one out of the mould. */
export function shape(make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const c = casting
  if (!c || c.within) return make()
  if (c.from) {
    const g = c.from[c.shapes.length]
    if (!g) throw new Error('a mould is short of a shape')
    c.shapes.push(g)
    return copyOf(g, c.copies)
  }
  c.within = true
  try {
    const g = make()
    c.shapes.push(g)
    return g
  } finally {
    c.within = false
  }
}

/** Runs `make`, sculpting it (no mould) or pouring it, and hands back what it made and its mould. */
export function cast<T>(from: Mould | null, light: boolean, make: () => T): { made: T; mould: Mould } {
  const was = casting
  const c: Casting = { from, shapes: [], copies: new Map(), lite: light, within: false }
  casting = c
  try {
    return { made: make(), mould: from ?? c.shapes }
  } finally {
    casting = was
  }
}

/** A mould as plain numbers, to come from the worker. Arrays two shapes share are sent once. */
export interface PackedShape {
  attributes: [name: string, array: THREE.TypedArray, size: number, instanced: boolean][]
  index: THREE.TypedArray | null
  instances: number | null
}

export function pack(m: Mould): { shapes: PackedShape[]; moved: ArrayBuffer[] } {
  const moved = new Set<ArrayBuffer>()
  const keep = (a: THREE.TypedArray): THREE.TypedArray => {
    moved.add(a.buffer as ArrayBuffer)
    return a
  }
  const shapes = m.map((g): PackedShape => ({
    attributes: (Object.entries(g.attributes) as [string, THREE.BufferAttribute][]).map(([n, a]) => [
      n,
      keep(a.array),
      a.itemSize,
      a instanceof THREE.InstancedBufferAttribute,
    ]),
    index: g.index ? keep(g.index.array) : null,
    instances: g instanceof THREE.InstancedBufferGeometry ? g.instanceCount : null,
  }))
  return { shapes, moved: [...moved] }
}

export function unpack(shapes: readonly PackedShape[]): Mould {
  return shapes.map((s) => {
    const g = s.instances === null ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry()
    if (s.instances !== null) (g as THREE.InstancedBufferGeometry).instanceCount = s.instances
    for (const [n, a, size, instanced] of s.attributes)
      g.setAttribute(n, instanced ? new THREE.InstancedBufferAttribute(a, size) : new THREE.BufferAttribute(a, size))
    if (s.index) g.setIndex(new THREE.BufferAttribute(s.index, 1))
    return g
  })
}
