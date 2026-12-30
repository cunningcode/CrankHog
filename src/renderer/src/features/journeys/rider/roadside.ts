import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { baleGeometry, boulderGeometry, joshuaGeometry, logGeometry, stumpGeometry } from './rocks-and-logs'
import { hash } from './scatter'

// The edge of the road: dry stone walls and wooden fences along the fields, a steel rail where the ground
// falls away, marker posts, and chevron boards on the sharp bends. All of it is made up from the road and the
// land (the map has none of it), the same every time a stretch is ridden.

/** What runs along the roadside, in lengths of its own. */
export type Rail = 'wall' | 'fence' | 'steel'
/** One length of wall, fence or rail, m. */
export const LENGTH_M = 3
/** How far off the middle of the road each stands, m. */
export const RAIL_OFF_M: Record<Rail, number> = { wall: 4.7, fence: 4.9, steel: 4.1 }
/** A stretch of roadside keeps to one thing for this long, m. */
const STRETCH_M = 140
/** The ground this far below the road, m, a few metres out from its edge, gets a steel rail. */
export const DROP_M = 2.2
/** A bend that turns this much within its measure, degrees, gets boards. */
const SHARP_DEG = 62

export interface Beside {
  /** What the land is there. */
  land: 'grass' | 'wood' | 'rock' | 'rough' | null
  /** How far the ground has fallen a few metres out from the edge, m. */
  dropM: number
}

/** What stands along the road at `m` on `side`, or nothing. */
export function railAt(m: number, side: 1 | -1, beside: Beside): Rail | null {
  if (beside.dropM > DROP_M) return 'steel'
  if (beside.land !== 'grass' && beside.land !== 'rough') return null
  const k = Math.floor(m / STRETCH_M) * 2 + (side > 0 ? 1 : 0)
  // gaps for gates, and the stretch's own ends
  if (hash(Math.floor(m / 45) * 2 + side + 900) < 0.12) return null
  const r = hash(k + 300)
  return r < 0.34 ? 'wall' : r < 0.66 ? 'fence' : null
}

/**
 * Where the sharp bends are between `fromM` and `toM`, from the road's heading: each one's middle, and which side is the
 * outside of it (1 the right, for a bend to the left).
 */
export function sharpBends(headingAt: (m: number) => number, fromM: number, toM: number): { atM: number; outside: 1 | -1 }[] {
  const out: { atM: number; outside: 1 | -1 }[] = []
  let best: { atM: number; turn: number } | null = null
  const close = () => {
    if (best) out.push({ atM: best.atM, outside: best.turn > 0 ? -1 : 1 })
    best = null
  }
  for (let m = Math.max(0, fromM); m <= toM; m += 4) {
    const turn = ((headingAt(m + 14) - headingAt(m - 14) + 540) % 360) - 180
    if (Math.abs(turn) < SHARP_DEG) close()
    else if (!best || Math.abs(turn) > Math.abs(best.turn)) best = { atM: m, turn }
  }
  close()
  return out
}

/** Something set down: its middle, which way along it runs (yaw), how much it climbs over its length, and a scale for its height. */
export interface Placed {
  x: number
  y: number
  z: number
  yaw: number
  /** Rise over run along it. */
  slope: number
  seed: number
  /** How many times its usual size; left out, 1. */
  size?: number
  /** What its colours are multiplied by; left out, nothing. */
  tint?: readonly [number, number, number]
}
export interface Roadside {
  wall: Placed[]
  fence: Placed[]
  steel: Placed[]
  post: Placed[]
  /** Boards whose arrows point left as the rider comes to them, and right. */
  left: Placed[]
  right: Placed[]
  /** A town's street lamps, arm toward the road, and lengths of clipped hedge. */
  lamp: Placed[]
  hedge: Placed[]
  /** What lies about in the country (rocks-and-logs.ts). */
  boulder: Placed[]
  log: Placed[]
  stump: Placed[]
  bale: Placed[]
  joshua: Placed[]
}
export const emptyRoadside = (): Roadside => ({ wall: [], fence: [], steel: [], post: [], left: [], right: [], lamp: [], hedge: [], boulder: [], log: [], stump: [], bale: [], joshua: [] })
const MOST: Record<keyof Roadside, number> = { wall: 640, fence: 640, steel: 640, post: 90, left: 36, right: 36, lamp: 80, hedge: 480, boulder: 320, log: 60, stump: 60, bale: 90, joshua: 110 }

const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: string, wonky = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d)
  if (wonky) g.rotateZ((hash(x * 7 + y * 3) - 0.5) * wonky).rotateY((hash(z * 5 + x) - 0.5) * wonky)
  return coloured(g.translate(x, y, z), colour)
}
function coloured(g: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const c = new THREE.Color(colour)
  const n = g.getAttribute('position').count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}
const join = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return g
}

/** A length of dry stone wall: its face a picture of stones, lumpy stones laid along its top. Along x, a little longer than its length so the joins don't show. */
function wallGeometry(): THREE.BufferGeometry {
  const face = new THREE.BoxGeometry(LENGTH_M + 0.08, 1.15, 0.4).translate(0, 0.22, 0)
  // the picture's stones at their own size on every face: its lower part is wall, its top edge plain stone for the coping
  const uv = face.getAttribute('uv')
  const p = face.getAttribute('position')
  const n = face.getAttribute('normal')
  for (let i = 0; i < uv.count; i++) {
    const along = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i)
    uv.setXY(i, along / LENGTH_M + 0.5, Math.abs(n.getY(i)) > 0.5 ? 0.95 : 0.02 + ((p.getY(i) + 0.36) / 1.15) * 0.85)
  }
  const parts = [coloured(face, '#ffffff')]
  for (let k = 0; k < 7; k++) {
    const g = new THREE.IcosahedronGeometry(1, 1)
    const q = g.getAttribute('position')
    for (let i = 0; i < q.count; i++) {
      const s = 0.85 + hash(Math.round(q.getX(i) * 31 + q.getY(i) * 57 + q.getZ(i) * 13) + k) * 0.3
      q.setXYZ(i, q.getX(i) * s * 0.26, q.getY(i) * s * 0.1, q.getZ(i) * s * 0.24)
    }
    g.computeVertexNormals()
    const guv = g.getAttribute('uv')
    for (let i = 0; i < guv.count; i++) guv.setXY(i, 0.5, 0.95)
    g.translate(-LENGTH_M / 2 + (k + 0.5) * (LENGTH_M / 7), 0.82 + hash(k + 3) * 0.03, 0)
    const flat = coloured(g, ['#d8d2c4', '#c3beb2', '#e2dccd'][k % 3]!)
    flat.setIndex([...Array(flat.getAttribute('position').count).keys()])
    parts.push(flat)
  }
  return join(parts)
}

/** Stones fitted together, light on their tops, dark between. */
function stonePicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const c = canvas.getContext('2d')!
  c.fillStyle = '#4d4a43'
  c.fillRect(0, 0, 512, 256)
  let k = 0
  for (let y = 34; y < 256; ) {
    const h = 24 + hash(y) * 18
    let x = -hash(y + 1) * 40
    while (x < 512) {
      k++
      const w = 34 + hash(k) * 52
      const grey = 128 + hash(k + 40) * 62
      const warm = hash(k + 80) * 16
      const stone = (inset: number, light: number) => {
        c.fillStyle = `rgb(${grey + warm + light}, ${grey + warm * 0.6 + light}, ${grey - warm * 0.5 + light})`
        // drawn again a picture's width along, so its ends meet
        for (const by of [0, x + w > 512 ? -512 : 512]) {
          c.beginPath()
          c.roundRect(x + inset + by, y + inset, w - inset * 2, h - inset * 2, 7)
          c.fill()
        }
      }
      stone(2, -26)
      stone(4, 0)
      c.fillStyle = 'rgba(255, 255, 255, 0.16)'
      c.fillRect(x + 8, y + 5, w - 16, 3)
      x += w
    }
    y += h
  }
  c.fillStyle = '#b9b4a8'
  c.fillRect(0, 0, 512, 32)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

/** Posts and two rails of split wood. */
function fenceGeometry(): THREE.BufferGeometry {
  const parts = [
    box(0.13, 1.6, 0.13, -LENGTH_M / 2, 0.35, 0, '#8d7357', 0.08),
    box(LENGTH_M + 0.2, 0.1, 0.06, 0, 0.92, 0.07, '#a58a68', 0.025),
    box(LENGTH_M + 0.2, 0.1, 0.06, 0, 0.5, 0.07, '#9a7f5e', 0.03),
  ]
  return join(parts)
}

/** A steel rail on posts, folded along its length. */
function steelGeometry(): THREE.BufferGeometry {
  const parts = [box(0.1, 1.5, 0.08, -LENGTH_M / 2, 0, -0.06, '#7d8388')]
  const face = [
    [0.76, 0],
    [0.7, 0.07],
    [0.62, 0.07],
    [0.58, 0.01],
    [0.54, 0.07],
    [0.46, 0.07],
    [0.4, 0],
  ] as const
  for (let i = 0; i < face.length - 1; i++) {
    const [ya, za] = face[i]!
    const [yb, zb] = face[i + 1]!
    const l = Math.hypot(yb - ya, zb - za)
    const g = new THREE.BoxGeometry(LENGTH_M + 0.02, l + 0.004, 0.012).rotateX(Math.atan2(zb - za, yb - ya)).translate(0, (ya + yb) / 2, (za + zb) / 2)
    parts.push(coloured(g, '#c3c9cc'))
  }
  return join(parts)
}

/** A white marker post with a dark band and its reflector. */
function postGeometry(): THREE.BufferGeometry {
  return join([box(0.12, 1.3, 0.08, 0, 0.4, 0, '#f2f1ec'), box(0.126, 0.2, 0.086, 0, 0.88, 0, '#23262a'), box(0.05, 0.13, 0.1, 0, 0.88, 0, '#f0a92c')])
}

/** A board of arrows on two posts, its face toward +z, pointing left (toward -x) or right. */
function chevronGeometry(way: 'left' | 'right'): THREE.BufferGeometry {
  const parts = [box(0.07, 1.9, 0.05, -0.4, 0.55, -0.05, '#8b9094'), box(0.07, 1.9, 0.05, 0.4, 0.55, -0.05, '#8b9094'), box(1.24, 0.66, 0.03, 0, 1.2, 0, '#c4412f')]
  for (const x of [-0.28, 0.28])
    for (const up of [1, -1]) {
      const g = new THREE.BoxGeometry(0.42, 0.13, 0.012).rotateZ(up * (way === 'left' ? 0.75 : -0.75)).translate(x, 1.2 + up * 0.13, 0.022)
      parts.push(coloured(g, '#f7f5ef'))
    }
  return join(parts)
}

/** A street lamp: a tapered post, an arm toward the road (+z) and a flat head. */
function lampGeometry(): THREE.BufferGeometry {
  const iron = '#4b5157'
  const post = (r0: number, r1: number, h: number, y: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, h, 7).translate(0, y + h / 2, 0)
    return coloured(g, iron)
  }
  return join([post(0.11, 0.1, 1.1, -0.3), post(0.07, 0.045, 5.2, 0.8), box(0.05, 0.05, 1.3, 0, 5.95, 0.6, iron), box(0.24, 0.09, 0.62, 0, 5.95, 1.4, iron), box(0.18, 0.02, 0.5, 0, 5.895, 1.4, '#f1ead6')])
}

/** A length of hedge: clipped, its faces a little uneven and its shades of green mixed. */
function hedgeGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(LENGTH_M + 0.1, 1.45, 0.72, 14, 6, 3).translate(0, 0.42, 0)
  const p = g.getAttribute('position')
  const col = new Float32Array(p.count * 3)
  const c = new THREE.Color()
  const [dark, light] = [new THREE.Color('#33502a'), new THREE.Color('#66863f')]
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    const r = hash(Math.round(x * 17) * 3.1 + Math.round(y * 23) * 7.7 + Math.round(z * 29) * 1.3)
    // its ends stay put, so two lengths meet
    const k = Math.abs(x) > LENGTH_M / 2 - 0.05 ? 0 : 1
    p.setXYZ(i, x, y + (r - 0.5) * 0.09 * k, z + (hash(r * 91) - 0.5) * 0.12 * k)
    c.lerpColors(dark, light, Math.max(0, Math.min(1, (y + 0.1) * 0.45 + r * 0.55)))
    col.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

export class RoadsideThings {
  readonly group = new THREE.Group()
  private readonly meshes: Record<keyof Roadside, THREE.InstancedMesh>

  constructor() {
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 })
    const rough = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
    const spiky = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
    const stones = new THREE.MeshStandardMaterial({ vertexColors: true, map: stonePicture(), roughness: 0.95 })
    const mesh = (kind: keyof Roadside, g: THREE.BufferGeometry, m: THREE.Material) => {
      const one = new THREE.InstancedMesh(g, m, MOST[kind])
      one.count = 0
      one.frustumCulled = false
      one.castShadow = one.receiveShadow = true
      this.group.add(one)
      return one
    }
    this.meshes = {
      wall: mesh('wall', wallGeometry(), stones),
      fence: mesh('fence', fenceGeometry(), plain),
      steel: mesh('steel', steelGeometry(), metal),
      post: mesh('post', postGeometry(), plain),
      left: mesh('left', chevronGeometry('left'), plain),
      right: mesh('right', chevronGeometry('right'), plain),
      lamp: mesh('lamp', lampGeometry(), metal),
      hedge: mesh('hedge', hedgeGeometry(), plain),
      boulder: mesh('boulder', boulderGeometry(), rough),
      log: mesh('log', logGeometry(), rough),
      stump: mesh('stump', stumpGeometry(), rough),
      bale: mesh('bale', baleGeometry(), rough),
      joshua: mesh('joshua', joshuaGeometry(), spiky),
    }
    this.meshes.boulder.setColorAt(0, new THREE.Color())
  }

  lay(things: Roadside): void {
    const m = new THREE.Matrix4()
    const lean = new THREE.Matrix4()
    const size = new THREE.Vector3()
    const colour = new THREE.Color()
    for (const [kind, mesh] of Object.entries(this.meshes) as [keyof Roadside, THREE.InstancedMesh][]) {
      const here = things[kind].slice(0, MOST[kind])
      here.forEach((t, i) => {
        // walls and rails follow the ground by a shear, so their posts stay upright on a climb
        lean.identity()
        lean.elements[1] = t.slope
        m.makeRotationY(t.yaw).multiply(lean).scale(size.setScalar(t.size ?? 1)).setPosition(t.x, t.y, t.z)
        mesh.setMatrixAt(i, m)
        if (mesh.instanceColor) mesh.setColorAt(i, colour.setRGB(...(t.tint ?? [1, 1, 1])))
      })
      mesh.count = here.length
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
