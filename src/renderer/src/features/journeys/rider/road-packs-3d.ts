import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BURST_RISE_S, BURST_S, BURST_STILL_S, CROWD_PCT, type Burst } from '@core/pixel-road/packs'
import type { RoadPacks } from '@core/hogbucks/road'
import { canvasTex, hash, noteSprite, Particles } from './wardrobe/extras-3d/kit'
import { HAZE_PUFFS, hazePuff } from './road-packs-haze'

// Your road in 3D (the shop's road packs, core/hogbucks/road.ts): weather
// around the rider (snow, rain, fog banks, a sandstorm, meteors overhead),
// fireworks for finished intervals, fans on the steep bits holding up their
// friends' names, a mariachi band at each summit, and on the moon its stars,
// Earth, craters and slow dust. The map's own sky and photos are set to match
// in TileMap (`packSky`). Scenery only, on the rider's own screen; nothing
// stands on the road, and nothing moves under Reduce Motion. Kept light: a few
// point clouds and instanced meshes, a handful of draw calls.

/** What the layer knows of the road, for setting things down beside it. */
export interface PacksRoad {
  /** Where a point `side` m right of the road at `m` is (left when negative), in scene metres on the ground; null while the ground there hasn't loaded. */
  beside(m: number, side: number, out: THREE.Vector3): THREE.Vector3 | null
  /** The road's grade at `m`, %, as the journey has it (not exaggerated). */
  gradeAt(m: number): number
  summits: readonly number[]
  lengthM: number
}

export interface PacksFrame {
  packs: RoadPacks
  names: readonly string[]
  bursts: readonly Burst[]
  /** The rider, and the camera, in scene metres. */
  rider: THREE.Vector3
  camAt: THREE.Vector3
  /** The way the rider faces, compass degrees, and how fast they go, m/s. */
  heading: number
  speedMps: number
  atM: number
  dir: 1 | -1
  still: boolean
  /** Seconds, for anything that moves. */
  t: number
}

const UP = new THREE.Vector3(0, 1, 0)
/** The weather's box round the camera, m: across, and up from a little under the rider. */
const BOX = 44
const BOX_UP = 22
/** Things beside the road are set down again once the rider is this far on, m. */
const PLACE_EVERY_M = 60
/** Fans stand this far ahead and behind, m, and at most this many. */
const CROWD_AHEAD_M = 360
const CROWD_BEHIND_M = 40
const MAX_FANS = 140
const MAX_SIGNS = 24
/** Bands play at summits this far ahead and behind, m. */
const BAND_AHEAD_M = 1600
const BAND_BEHIND_M = 120
/** Craters on the moon, this far round the road, and how many. */
const MAX_CRATERS = 48

const NIGHT = '#111d36'
const SHIRTS = ['#f2c83a', '#e8782e', '#3f9a4a', '#2a9a9a', '#6a4ab0', '#eeeeee', '#3a4a6a', '#c8a050']
const SKIN = ['#f0c8a0', '#d8a070', '#a87048', '#7a4e30']
const TROUSERS = ['#3a4458', '#2a2c34', '#6a5a40', '#4a5a3a']
const FIREWORKS = ['#ffd25a', '#7ad0ff', '#8fe07a', '#fff6e0', '#ffa24a']

/** The compass bearing `deg` as a flat unit vector in the scene (x east, z south), into `out`. */
const compass = (deg: number, out: THREE.Vector3) => {
  const h = (deg * Math.PI) / 180
  return out.set(Math.sin(h), 0, -Math.cos(h))
}
const wrap = (v: number, lo: number, size: number) => lo + ((((v - lo) % size) + size) % size)
/** The way the camera looks, flat: from it to the rider (the rider's heading when they're on top of each other). */
const looking = (f: { camAt: THREE.Vector3; rider: THREE.Vector3; heading: number }, out: THREE.Vector3) => {
  out.set(f.rider.x - f.camAt.x, 0, f.rider.z - f.camAt.z)
  return out.lengthSq() > 0.25 ? out.normalize() : compass(f.heading, out)
}

/** A low-poly fan: legs, body, head and both arms up, in one geometry, coloured per part by its vertex colours' red/green/blue picking the instance's shirt, skin and trousers. */
function fanGeometry(): { body: THREE.BufferGeometry; skin: THREE.BufferGeometry; legs: THREE.BufferGeometry } {
  const body = new THREE.BoxGeometry(0.42, 0.55, 0.26).translate(0, 1.05, 0)
  const head = new THREE.SphereGeometry(0.13, 8, 6).translate(0, 1.47, 0)
  const armL = new THREE.BoxGeometry(0.1, 0.5, 0.1).translate(-0.27, 1.5, 0)
  const armR = new THREE.BoxGeometry(0.1, 0.5, 0.1).translate(0.27, 1.5, 0)
  const legs = new THREE.BoxGeometry(0.36, 0.78, 0.22).translate(0, 0.39, 0)
  const skin = mergeAll([head, armL, armR])
  return { body, skin, legs }
}

function mergeAll(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // a few boxes and a sphere: merged by hand (non-indexed) so three's addons aren't needed for so little
  const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g))
  const n = parts.reduce((a, g) => a + g.getAttribute('position').count, 0)
  const pos = new Float32Array(n * 3)
  const nor = new Float32Array(n * 3)
  let o = 0
  for (const g of parts) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3)
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3)
    o += g.getAttribute('position').count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  return out
}

/** A sign's face with a name on it, in the Pixel Road's colours: dark capitals on cream. */
function signTexture(name: string): THREE.CanvasTexture {
  return canvasTex(256, 96, (g) => {
    g.fillStyle = NIGHT
    g.fillRect(0, 0, 256, 96)
    g.fillStyle = '#f4f0e2'
    g.fillRect(8, 8, 240, 80)
    g.fillStyle = NIGHT
    g.font = '900 56px "Saira", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(name, 128, 52, 228)
  })
}

/** A mariachi, about 1.75 m: charro suit, sombrero, and an instrument (0 guitar, 1 trumpet, 2 violin, 3 guitarrón). */
function mariachi(k: number, mats: Record<string, THREE.Material>): { g: THREE.Group; arm: THREE.Object3D } {
  const g = new THREE.Group()
  // the body's parts, gathered by material and merged: a handful of draws a player, not dozens
  const parts = new Map<string, THREE.BufferGeometry[]>()
  const add = (geo: THREE.BufferGeometry, m: string, x: number, y: number, z: number, rz = 0) => {
    geo.rotateZ(rz).translate(x, y, z)
    parts.set(m, [...(parts.get(m) ?? []), geo])
  }
  add(new THREE.BoxGeometry(0.36, 0.8, 0.22), 'suit', 0, 0.4, 0)
  add(new THREE.BoxGeometry(0.44, 0.58, 0.26), 'suit', 0, 1.08, 0)
  add(new THREE.BoxGeometry(0.06, 0.05, 0.02), 'gold', 0, 1.33, 0.14)
  // silver buttons down the trouser seams
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.02, 4, 3), 'silver', s * 0.19, 0.12 + i * 0.18, 0.06)
  add(new THREE.SphereGeometry(0.13, 10, 8), 'skin', 0, 1.5, 0)
  add(new THREE.CylinderGeometry(0.42, 0.44, 0.03, 18), k % 2 ? 'straw' : 'suit', 0, 1.6, 0)
  add(new THREE.ConeGeometry(0.16, 0.3, 12), k % 2 ? 'straw' : 'suit', 0, 1.76, 0)
  add(new THREE.TorusGeometry(0.42, 0.012, 4, 24).rotateX(Math.PI / 2), 'silver', 0, 1.61, 0)
  for (const [m, geos] of parts) {
    const merged = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)))
    for (const x of geos) x.dispose()
    if (merged) g.add(new THREE.Mesh(merged, mats[m]!))
  }
  const arm = new THREE.Group()
  arm.position.set(0, 1.2, 0.16)
  g.add(arm)
  const inArm = (geo: THREE.BufferGeometry, m: string, x: number, y: number, z: number, rz = 0) => {
    const o = new THREE.Mesh(geo, mats[m]!)
    o.position.set(x, y, z)
    o.rotation.z = rz
    arm.add(o)
  }
  if (k === 0 || k === 3) {
    const big = k === 3 ? 1.35 : 1
    inArm(new THREE.BoxGeometry(0.34 * big, 0.4 * big, 0.1), 'wood', -0.02, -0.2, 0.06, 0.5)
    inArm(new THREE.BoxGeometry(0.42, 0.05, 0.04), 'woodDark', 0.3, -0.02, 0.06, 0.5)
  } else if (k === 1) {
    inArm(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 8).rotateX(Math.PI / 2), 'gold', 0, 0.28, 0.12)
    inArm(new THREE.ConeGeometry(0.08, 0.14, 12, 1, true).rotateX(-Math.PI / 2), 'gold', 0, 0.28, 0.32)
  } else {
    inArm(new THREE.BoxGeometry(0.12, 0.3, 0.06), 'wood', 0.14, 0.18, 0.02, -0.9)
    inArm(new THREE.BoxGeometry(0.5, 0.012, 0.012), 'silver', 0.05, 0.12, 0.1, 0.25)
  }
  return { g, arm }
}

/** Earth for the moon's sky: blue sea, blocky green and sand continents, white cloud. */
function earthTexture(): THREE.CanvasTexture {
  return canvasTex(256, 128, (g) => {
    g.fillStyle = '#2f6fd0'
    g.fillRect(0, 0, 256, 128)
    for (let y = 0; y < 128; y += 4)
      for (let x = 0; x < 256; x += 4) {
        const n = hash(Math.floor(x / 12) * 37 + Math.floor(y / 10) * 131, 851)
        if (n > 0.62) {
          g.fillStyle = n > 0.88 && y > 30 && y < 98 ? '#c8b070' : '#4f9a4a'
          g.fillRect(x, y, 4, 4)
        }
        if (hash(x * 7 + y * 53, 852) > 0.9 || y < 8 || y > 120) {
          g.fillStyle = '#f4f6fa'
          g.fillRect(x, y, 4, 2)
        }
      }
  })
}

/** A crater: a dark bowl and a pale raised rim, lying flat. */
function craterGeometry(): THREE.BufferGeometry {
  return new THREE.RingGeometry(0.72, 1, 20, 1).rotateX(-Math.PI / 2)
}

export class RoadPacks3D {
  /** Things set down by the road, placed in the scene as it was when they were (moved with the anchor by the layer). */
  readonly placed = new THREE.Group()
  /** Things placed round the rider and the camera every frame. */
  readonly free = new THREE.Group()
  /** Where `placed` was set down from (the layer moves it on with its anchor), or null before it is. */
  placedFrom: unknown = null

  private flakes = new Particles(1400, false)
  private haze = new Particles(HAZE_PUFFS, false)
  private rain: THREE.LineSegments
  private rainPos: Float32Array
  private meteors: THREE.LineSegments
  private meteorPos: Float32Array
  private meteorCol: Float32Array
  private sparks = new Particles(3 * 52 + 4, false)
  private dust = new Particles(40, false)
  private stars = new Particles(320, true)
  private earth: THREE.Mesh
  private craters: THREE.InstancedMesh
  private craterFloors: THREE.InstancedMesh
  private fans: { body: THREE.InstancedMesh; skin: THREE.InstancedMesh; legs: THREE.InstancedMesh }
  private fanBase: { at: THREE.Vector3; turn: number; phase: number }[] = []
  private signs: THREE.Mesh[] = []
  private signMats = new Map<string, THREE.MeshBasicMaterial>()
  private bands: { g: THREE.Group; players: { g: THREE.Group; arm: THREE.Object3D }[]; notes: THREE.Sprite[] }[] = []
  private bandMats: Record<string, THREE.Material>
  private placedAtM = -Infinity
  private readonly tmp = new THREE.Vector3()
  private readonly tmp2 = new THREE.Vector3()
  private readonly look = new THREE.Vector3()
  private readonly roadAhead = new THREE.Vector3()
  private readonly m4 = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly one = new THREE.Vector3(1, 1, 1)
  private readonly puff = new THREE.Vector3()
  private readonly bearing = new THREE.Vector3()
  /** What's shown and hidden each frame, and the fans' three parts: made once, not every frame. */
  private readonly moving: THREE.Object3D[]
  private readonly fanParts: THREE.InstancedMesh[]
  /** What the things beside the road were last set down for. */
  private placedPacks = { crowd: false, mariachi: false, moon: false, names: [] as readonly string[] }

  constructor(private readonly road: PacksRoad) {
    this.free.add(this.flakes.obj, this.haze.obj, this.sparks.obj, this.dust.obj, this.stars.obj)
    this.moving = [this.flakes.obj, this.haze.obj, this.sparks.obj, this.dust.obj, this.stars.obj]
    // rain: short streaks, one line each
    const rg = new THREE.BufferGeometry()
    this.rainPos = new Float32Array(1000 * 6)
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3))
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#c4d0e2', transparent: true, opacity: 0.5, depthWrite: false }))
    this.rain.frustumCulled = false
    // meteors: streaks with a bright head and a tail that fades to nothing (added, so black is unseen)
    const mg = new THREE.BufferGeometry()
    this.meteorPos = new Float32Array(7 * 6)
    this.meteorCol = new Float32Array(7 * 6)
    mg.setAttribute('position', new THREE.BufferAttribute(this.meteorPos, 3))
    mg.setAttribute('color', new THREE.BufferAttribute(this.meteorCol, 3))
    this.meteors = new THREE.LineSegments(mg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
    this.meteors.frustumCulled = false
    this.free.add(this.rain, this.meteors)
    this.moving.push(this.rain, this.meteors)
    // the moon: Earth hangs in the sky, lit by the same sun as the riders
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshLambertMaterial({ map: earthTexture() }))
    this.free.add(this.earth)
    this.moving.push(this.earth)
    this.craters = new THREE.InstancedMesh(craterGeometry(), new THREE.MeshLambertMaterial({ color: '#8e8f92' }), MAX_CRATERS)
    this.craterFloors = new THREE.InstancedMesh(new THREE.CircleGeometry(0.74, 20).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#45464b' }), MAX_CRATERS)
    for (const c of [this.craters, this.craterFloors]) {
      c.count = 0
      c.frustumCulled = false
      this.placed.add(c)
    }
    // the fans: three instanced parts, each instance its own colours
    const fg = fanGeometry()
    const lambert = () => new THREE.MeshLambertMaterial({ color: '#ffffff' })
    this.fans = { body: new THREE.InstancedMesh(fg.body, lambert(), MAX_FANS), skin: new THREE.InstancedMesh(fg.skin, lambert(), MAX_FANS), legs: new THREE.InstancedMesh(fg.legs, lambert(), MAX_FANS) }
    const colour = new THREE.Color()
    for (let i = 0; i < MAX_FANS; i++) {
      this.fans.body.setColorAt(i, colour.set(SHIRTS[Math.floor(hash(i, 1) * SHIRTS.length)]!))
      this.fans.skin.setColorAt(i, colour.set(SKIN[Math.floor(hash(i, 2) * SKIN.length)]!))
      this.fans.legs.setColorAt(i, colour.set(TROUSERS[Math.floor(hash(i, 3) * TROUSERS.length)]!))
    }
    // the colours are set once, so they go up to the GPU once
    for (const m of [this.fans.body, this.fans.skin, this.fans.legs]) if (m.instanceColor) m.instanceColor.needsUpdate = true
    this.fanParts = [this.fans.body, this.fans.skin, this.fans.legs]
    for (const m of this.fanParts) {
      m.count = 0
      m.frustumCulled = false
      this.placed.add(m)
    }
    const signGeo = new THREE.PlaneGeometry(1.3, 0.5)
    for (let i = 0; i < MAX_SIGNS; i++) {
      const s = new THREE.Mesh(signGeo, new THREE.MeshBasicMaterial())
      s.visible = false
      this.signs.push(s)
      this.placed.add(s)
    }
    const m = (color: string, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.75, metalness: metal })
    this.bandMats = { suit: m('#1c1c22'), silver: m('#d8dce4', 0.4), gold: m('#f0c040', 0.4), skin: m('#c8905a'), straw: m('#e8dcb0'), wood: m('#a0682e'), woodDark: m('#7a4a20') }
    for (let b = 0; b < 2; b++) {
      const g = new THREE.Group()
      const players = [0, 1, 2, 3].map((k) => {
        const p = mariachi(k, this.bandMats)
        p.g.position.set((k - 1.5) * 1.05, 0, 0)
        g.add(p.g)
        return p
      })
      const notes = [0, 1, 2, 3].map(() => {
        const s = noteSprite('#f0c040')
        s.scale.set(0.45, 0.45, 1)
        g.add(s)
        return s
      })
      g.visible = false
      this.bands.push({ g, players, notes })
      this.placed.add(g)
    }
    // the map's camera is a bare matrix, so three's culling can't be trusted with it (the layer's own meshes skip it too)
    for (const root of [this.placed, this.free]) root.traverse((o) => (o.frustumCulled = false))
    this.hideAll()
  }

  private hideAll(): void {
    for (const o of this.moving) o.visible = false
  }

  /** Whether the moon's on: the layer hides the trees, the town and the ground's green detail then. */
  moon = false
  /** When to try setting things down again because some of the ground wasn't in yet, s. */
  private retryAt = Infinity

  /** Sets everything beside the road down again (the ground under it came in, or moved). */
  again(): void {
    this.placedAtM = -Infinity
  }

  update(f: PacksFrame, setDown: () => void): void {
    const p = f.packs
    this.moon = p.moon
    this.hideAll()
    // things beside the road: set down again as the rider goes on, or when the packs change (the names come as one array
    // until the friends do, so comparing it is enough)
    const was = this.placedPacks
    const changed = was.crowd !== p.crowd || was.mariachi !== p.mariachi || was.moon !== p.moon || was.names !== f.names
    if (changed || Math.abs(f.atM - this.placedAtM) > PLACE_EVERY_M || f.t > this.retryAt) {
      if (changed) this.placedPacks = { crowd: p.crowd, mariachi: p.mariachi, moon: p.moon, names: f.names }
      this.placedAtM = f.atM
      setDown()
      // some of the ground not in yet: tried again in a moment
      this.retryAt = this.setDown(f) ? Infinity : f.t + 3
    }
    this.animatePlaced(f)

    // the weather in a box round the camera, each flake or drop fixed in the world as the box moves through it
    const c = this.tmp.copy(f.camAt).lerp(f.rider, 0.5)
    const t = f.still ? 0 : f.t
    const loX = c.x - BOX / 2
    const loY = f.rider.y - 3
    const loZ = c.z - BOX / 2
    if (!p.moon && (p.weather === 'snow' || p.weather === 'sandstorm')) {
      const snow = p.weather === 'snow'
      this.flakes.obj.visible = true
      for (let i = 0; i < this.flakes.n; i++) {
        const hx = hash(i, 11) * BOX
        const hy = hash(i, 12) * BOX_UP
        const hz = hash(i, 13) * BOX
        const x = snow ? hx + Math.sin(t * 0.7 + i) * 0.6 : hx + t * (6 + hash(i, 14) * 5)
        const y = snow ? hy - t * (0.9 + hash(i, 14) * 0.6) : hy + Math.sin(t * 1.3 + i) * 0.4
        this.flakes.set(i, wrap(x, loX, BOX), wrap(y, loY, BOX_UP), wrap(hz, loZ, BOX), snow ? '#ffffff' : '#e2b878', snow ? 0.9 : 0.75, snow ? 0.07 + hash(i, 15) * 0.05 : 0.08 + hash(i, 15) * 0.05)
      }
      this.flakes.done()
    }
    if (!p.moon && p.weather === 'rain') {
      this.rain.visible = true
      const a = this.rainPos
      const n = a.length / 6
      for (let i = 0; i < n; i++) {
        const x = wrap(hash(i, 21) * BOX - t * 1.5, loX, BOX)
        const y = wrap(hash(i, 22) * BOX_UP - t * (8 + hash(i, 23) * 3), loY, BOX_UP)
        const z = wrap(hash(i, 24) * BOX, loZ, BOX)
        // straight into the buffer: a drop is a short line, this end and that
        const o = i * 6
        a[o] = x
        a[o + 1] = y
        a[o + 2] = z
        a[o + 3] = x + 0.08
        a[o + 4] = y + 0.55
        a[o + 5] = z
      }
      ;(this.rain.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
    }
    if (!p.moon && (p.weather === 'fog' || p.weather === 'sandstorm')) {
      // banks of fog (or blown sand) out ahead, beyond the riders and never between them and the camera (road-packs-haze.ts),
      // hiding what's far off as the map's fog hides the ground
      this.haze.obj.visible = true
      const fog = p.weather === 'fog'
      for (let i = 0; i < this.haze.n; i++) {
        const size = hazePuff(i, f.camAt, f.rider, f.heading, fog ? 0 : t, this.puff)
        this.haze.set(i, this.puff.x, this.puff.y, this.puff.z, fog ? '#e2e6ea' : '#d8a868', size > 0 ? (fog ? 0.42 : 0.32) : 0, size)
      }
      this.haze.done()
    }
    if (p.weather === 'meteors') this.drawMeteors(f, t)
    if (p.fireworks && f.bursts.length > 0) this.drawFireworks(f)
    if (p.moon) this.drawMoon(f, t)
  }

  /** Streaks across the sky ahead, high up, fading in and out (never a flash). */
  private drawMeteors(f: PacksFrame, t: number): void {
    this.meteors.visible = true
    const fwd = looking(f, this.look)
    const side = this.tmp2.crossVectors(fwd, UP).normalize()
    this.meteorPos.fill(0)
    this.meteorCol.fill(0)
    const LIFE = 1.8
    for (let k = 0; k < 7; k++) {
      const period = 4.5 + hash(k, 731) * 5
      const shifted = t + hash(k, 732) * period
      const local = ((shifted % period) + period) % period
      if (local > LIFE) continue
      const cycle = Math.floor(shifted / period)
      // low over the road ahead, where the chase camera's sky is
      const ahead = 600 + hash(cycle * 7 + k, 733) * 500
      const across = (hash(cycle * 7 + k, 734) - 0.3) * 900
      const up = 40 + hash(cycle * 7 + k, 735) * 80
      const speed = 140 + hash(k, 736) * 60
      const fade = Math.min(1, local / 0.35, (LIFE - local) / 0.6)
      const hx = f.camAt.x + fwd.x * ahead + side.x * (across - speed * local)
      const hz = f.camAt.z + fwd.z * ahead + side.z * (across - speed * local)
      const hy = f.camAt.y + up - speed * 0.3 * local
      const len = 90
      const pos = this.meteorPos
      const col = this.meteorCol
      const o = k * 6
      pos[o] = hx
      pos[o + 1] = hy
      pos[o + 2] = hz
      pos[o + 3] = hx + side.x * len
      pos[o + 4] = hy + len * 0.3
      pos[o + 5] = hz + side.z * len
      // a bright head, a tail fading to nothing (black, added, is unseen)
      col[o] = fade
      col[o + 1] = fade * 0.97
      col[o + 2] = fade * 0.86
    }
    ;(this.meteors.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
    ;(this.meteors.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
  }

  /** Soft shells over the road ahead: a rocket climbs, the shell opens from small and dim, its sparks droop and fade. */
  private drawFireworks(f: PacksFrame): void {
    this.sparks.obj.visible = true
    const fwd = looking(f, this.look)
    const side = this.tmp2.crossVectors(fwd, UP).normalize()
    let i = 0
    const sp = this.sparks
    // the newest three, as many as the sparks hold
    for (let j = Math.max(0, f.bursts.length - 3); j < f.bursts.length; j++) {
      const b = f.bursts[j]!
      const c = FIREWORKS[b.n % FIREWORKS.length]!
      // out ahead where the camera looks (a twisty road would take them out of the picture), and low: the chase
      // camera looks 15° down with 55° of view, so it sees only about 12° above the horizon. Over the road ahead's
      // height where it's known, so a climb doesn't bury them
      const ahead = 120 + hash(b.n, 701) * 50
      const across = (hash(b.n, 702) - 0.5) * 50
      const cx = f.rider.x + fwd.x * ahead + side.x * across
      const cz = f.rider.z + fwd.z * ahead + side.z * across
      const road = this.road.beside(f.atM + f.dir * ahead, 0, this.roadAhead)
      const cy = Math.max(f.rider.y, road?.y ?? f.rider.y) + 14 + hash(b.n, 703) * 5
      if (f.still) {
        // under Reduce Motion, a still star for a few seconds
        if (b.ageS > BURST_STILL_S) continue
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          const r = k % 2 ? 7 : 12
          if (i < sp.n) sp.set(i++, cx + side.x * Math.cos(a) * r, cy + Math.sin(a) * r, cz + side.z * Math.cos(a) * r, c, 0.9, 3.4)
        }
        continue
      }
      if (b.ageS > BURST_S) continue
      if (b.ageS < BURST_RISE_S) {
        const q = b.ageS / BURST_RISE_S
        if (i < sp.n) sp.set(i++, cx, f.rider.y + (cy - f.rider.y) * q, cz, '#fff6e0', 0.7, 2.6)
        continue
      }
      const q = (b.ageS - BURST_RISE_S) / (BURST_S - BURST_RISE_S)
      const open = 1 - (1 - Math.min(1, q * 1.6)) ** 2
      const a = Math.min(q / 0.12, 1 - Math.max(0, (q - 0.3) / 0.7))
      const R = (11 + hash(b.n, 704) * 4) * open
      for (let k = 0; k < 48; k++) {
        // spread over a sphere (a golden-angle spiral), drooping as it fades
        const yk = 1 - (2 * (k + 0.5)) / 48
        const rk = Math.sqrt(1 - yk * yk)
        const th = k * 2.39996 + b.n
        if (i < sp.n) sp.set(i++, cx + (side.x * Math.cos(th) + fwd.x * Math.sin(th)) * rk * R, cy + yk * R - q * q * 8, cz + (side.z * Math.cos(th) + fwd.z * Math.sin(th)) * rk * R, k % 4 === 0 && q < 0.4 ? '#fff6e0' : c, a, 1.7)
      }
    }
    for (; i < this.sparks.n; i++) this.sparks.set(i, 0, -1e5, 0, '#000000', 0, 0)
    this.sparks.done()
  }

  /** The moon: steady stars on a dome, Earth low in the sky, and dust hanging behind the rolling wheel. */
  private drawMoon(f: PacksFrame, t: number): void {
    this.stars.obj.visible = true
    for (let i = 0; i < this.stars.n; i++) {
      const az = hash(i, 41) * Math.PI * 2
      const el = 0.08 + hash(i, 42) * 1.3
      const d = 1800
      this.stars.set(i, f.camAt.x + Math.cos(az) * Math.cos(el) * d, f.camAt.y + Math.sin(el) * d, f.camAt.z + Math.sin(az) * Math.cos(el) * d, hash(i, 43) > 0.8 ? '#fff6e0' : '#cfd6e6', 0.9, 5 + hash(i, 44) * 5)
    }
    this.stars.done()
    // Earth ahead and a little to the side, low enough for the chase camera (which sees about 12° above the horizon)
    this.earth.visible = true
    const fwd = compass(f.heading + 22, this.bearing)
    const d = 2200
    this.earth.position.set(f.camAt.x + fwd.x * d, f.camAt.y + d * 0.13, f.camAt.z + fwd.z * d)
    this.earth.scale.setScalar(150)
    this.earth.rotation.y = f.still ? 0 : t * 0.01
    if (f.still || f.speedMps < 0.5) return
    this.dust.obj.visible = true
    const back = compass(f.heading + 180, this.bearing)
    for (let i = 0; i < this.dust.n; i++) {
      const a = (((t * 0.35 + i / this.dust.n) % 1) + 1) % 1
      const s = (hash(i, 51) - 0.5) * 0.5
      this.dust.set(i, f.rider.x + back.x * (0.6 + a * 2.6) + back.z * s, f.rider.y + 0.1 + Math.sin(a * Math.PI) * (0.5 + hash(i, 52) * 0.6), f.rider.z + back.z * (0.6 + a * 2.6) - back.x * s, '#c4c6cc', (1 - a) * 0.45, 0.12 + a * 0.3)
    }
    this.dust.done()
  }

  private signMat(name: string): THREE.MeshBasicMaterial {
    let m = this.signMats.get(name)
    if (!m) this.signMats.set(name, (m = new THREE.MeshBasicMaterial({ map: signTexture(name), side: THREE.DoubleSide })))
    return m
  }

  /** The fans along the steep bits near the rider, the bands at the summits, and the moon's craters; false when some ground wasn't in. */
  private setDown(f: PacksFrame): boolean {
    let whole = true
    const p = f.packs
    const at = new THREE.Vector3()
    const ahead = new THREE.Vector3()
    // fans: both sides of the road, on its steep stretches, a few holding signs that face the road
    this.fanBase = []
    let signs = 0
    for (const s of this.signs) s.visible = false
    if (p.crowd && f.names.length > 0) {
      const from = f.atM - f.dir * CROWD_BEHIND_M
      for (let k = 0; k * 2.4 < CROWD_AHEAD_M + CROWD_BEHIND_M && this.fanBase.length < MAX_FANS; k++) {
        const m = from + f.dir * k * 2.4
        if (m < 0 || m > this.road.lengthM || Math.abs(this.road.gradeAt(m)) < CROWD_PCT) continue
        const slot = Math.floor(m / 2.4)
        if (hash(slot, 61) < 0.25) continue
        const left = hash(slot, 62) < 0.5
        const side = (left ? -1 : 1) * (4 + hash(slot, 63) * 2.2)
        if (!this.road.beside(m, side, at) || !this.road.beside(m, 0, ahead)) {
          whole = false
          continue
        }
        // facing the road
        const turn = Math.atan2(ahead.x - at.x, ahead.z - at.z)
        this.fanBase.push({ at: at.clone(), turn, phase: hash(slot, 64) * Math.PI * 2 })
        if (signs < MAX_SIGNS && slot % 5 === 0) {
          const sign = this.signs[signs++]!
          sign.material = this.signMat(f.names[Math.floor(slot / 5) % f.names.length]!)
          sign.position.set(at.x, at.y + 2.15, at.z)
          sign.rotation.set(0, turn, 0)
          sign.visible = true
        }
      }
    }
    for (const m of this.fanParts) m.count = this.fanBase.length
    // bands: at the nearest summits ahead (and just behind), facing the road
    let b = 0
    if (p.mariachi)
      for (const s of this.road.summits) {
        if (b >= this.bands.length) break
        const d = (s - f.atM) * f.dir
        if (d < -BAND_BEHIND_M || d > BAND_AHEAD_M) continue
        const side = b % 2 ? -5 : 5
        if (!this.road.beside(s, side, at) || !this.road.beside(s, 0, ahead)) {
          whole = false
          continue
        }
        const band = this.bands[b++]!
        band.g.position.copy(at)
        band.g.rotation.set(0, Math.atan2(ahead.x - at.x, ahead.z - at.z), 0)
        band.g.visible = true
      }
    for (; b < this.bands.length; b++) this.bands[b]!.g.visible = false
    // craters, either side, set back from the road
    let n = 0
    if (p.moon)
      for (let k = 0; n < MAX_CRATERS && k < 120; k++) {
        const m = f.atM + f.dir * (k * 9 - 60)
        if (m < 0 || m > this.road.lengthM || hash(k + Math.floor(f.atM / 9), 71) < 0.5) continue
        const slot = Math.floor(m / 9)
        const r = 1.5 + hash(slot, 72) * 5
        const side = (hash(slot, 73) < 0.5 ? -1 : 1) * (r + 5 + hash(slot, 74) * 26)
        if (!this.road.beside(m, side, at)) {
          whole = false
          continue
        }
        this.m4.compose(at.setY(at.y + 0.06), this.q.identity(), this.tmp2.set(r, 1, r))
        this.craters.setMatrixAt(n, this.m4)
        this.m4.compose(at.setY(at.y - 0.02), this.q, this.tmp2)
        this.craterFloors.setMatrixAt(n, this.m4)
        n++
      }
    this.craters.count = this.craterFloors.count = n
    this.craters.instanceMatrix.needsUpdate = true
    this.craterFloors.instanceMatrix.needsUpdate = true
    return whole
  }

  /** The fans jump and wave, the band sways and plays, notes float up; still under Reduce Motion. */
  private animatePlaced(f: PacksFrame): void {
    const t = f.still ? 0 : f.t
    const n = this.fanBase.length
    for (let i = 0; i < n; i++) {
      const fan = this.fanBase[i]!
      const jump = f.still ? 0 : Math.max(0, Math.sin(t * 5 + fan.phase)) * 0.18
      this.q.setFromAxisAngle(UP, fan.turn)
      this.m4.compose(this.tmp.copy(fan.at).setY(fan.at.y + jump), this.q, this.one)
      this.fans.body.setMatrixAt(i, this.m4)
      this.fans.skin.setMatrixAt(i, this.m4)
      this.fans.legs.setMatrixAt(i, this.m4)
    }
    if (n > 0) for (const m of this.fanParts) m.instanceMatrix.needsUpdate = true
    for (const band of this.bands) {
      if (!band.g.visible) continue
      for (let k = 0; k < band.players.length; k++) {
        const p = band.players[k]!
        p.g.rotation.z = f.still ? 0 : Math.sin(t * Math.PI * 1.6 + k * 1.3) * 0.06
        p.arm.rotation.x = f.still ? 0 : Math.sin(t * 9 + k) * 0.08
      }
      for (let j = 0; j < band.notes.length; j++) {
        const s = band.notes[j]!
        s.visible = !f.still
        const a = (((t * 0.4 + j / band.notes.length) % 1) + 1) % 1
        s.position.set((j - 1.5) * 1.1 + Math.sin(a * 6 + j) * 0.3, 2.2 + a * 2.6, 0.3)
        ;(s.material as THREE.SpriteMaterial).opacity = Math.min(a / 0.2, (1 - a) / 0.4, 1)
      }
    }
  }

  dispose(): void {
    const geos = new Set<THREE.BufferGeometry>()
    const mats = new Set<THREE.Material>()
    for (const root of [this.placed, this.free])
      root.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) geos.add(m.geometry)
        const ms = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]
        for (const x of ms) mats.add(x)
      })
    for (const m of this.signMats.values()) mats.add(m)
    for (const g of geos) g.dispose()
    for (const m of mats) {
      const map = (m as THREE.MeshBasicMaterial).map
      if (map && !map.userData.shared) map.dispose()
      m.dispose()
    }
  }
}
