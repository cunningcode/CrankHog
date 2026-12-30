import * as THREE from 'three'
import type { Emote } from '@core/avatar/animate'
import { MercatorCoordinate, type CustomLayerInterface, type GeoJSONFeature, type Map as MapLibre, type MapSourceDataEvent } from 'maplibre-gl'
import type { RoutePoint } from '@core/routes/model'
import { bridgeAt, type Bridge } from '@core/journeys/course'
import { headingAt, pointAt } from '@core/journeys/map'
import type { Look } from '@core/wardrobe'
import { buildBridge, suspended, towersFrom, type BridgeRoad, type BuiltBridge, type Tower } from './bridges'
import { buildingMaterials, buildTown, FACADES, footprintsIn, nearBuildings, unfinished, type Footprint } from './buildings'
import { disposeTree } from './dispose'
import { RoadClearance } from './clearance'
import { featuresNear } from './features'
import { Birds, Herds } from './animals'
import { Clouds, cloudsIn } from './clouds'
import { FAR_GROUND, FAR_WATER, GroundDetail, NEAR_GROUND, NEAR_WATER, type Cover, type CoverPolygon, type GroundSource, type LonLat } from './ground'
import { ShadowCatcher, shadowIn, ShadowPace, shadows, SUN_AT, SunShadow } from './light'
import { Meadow } from './meadow'
import { plant, type Land, type Site } from './planting'
import { RoadsideThings } from './roadside'
import { RoadSurface, SURFACE_HALF_M } from './road-surface'
import { clearOfRoad, streetKind, townGround, type Street, type TownGround } from './streets'
import { builtUp, gardens, verges, yards } from './town-ground'
import { countryAt, type Country } from './country'
import { Trees, treesNearM } from './trees'
import { currentPace } from '../frame-pace'
import { naturalHeight } from '../terrain'
import { PhotoHead } from './photo-head'
import { BLOB_OPACITY, RiderRig, type Grip, type Kit, type RiderMotion } from './rider-rig'
import { OverFtp } from '@core/pixel-road/extras'
import type { Burst } from '@core/pixel-road/packs'
import { anyPack, NO_PACKS, type RoadPacks } from '@core/hogbucks/road'
import { mustacheDrawn, riderGesture, type Moment } from '@core/hogbucks/moments'
import { Extras3D, needsExtras, prepareExtras, setParticleViewport } from './wardrobe/extras-3d/frame'
import { RoadPacks3D, type PacksFrame, type PacksRoad } from './road-packs-3d'
import { GoldenStatues3D } from './golden-statue-3d'
import { statueOn } from '../../../hogbucks/big-hog-unlocks'
import { Moments3D, PEEL_X } from './moments-3d'
import { ShadeLift } from './shade-lift'
import { Silly3D, type SillyCourse } from './silly-3d'
import type { PetAct } from '@core/pixel-road/extras'
import type { ToonHead } from '../../../coach/toon/heads'

// The riders on the 3D map: a MapLibre custom layer that draws a three.js
// scene into the map's own WebGL context and depth buffer, so the terrain
// hides them behind a hill. Everything is placed in metres around an anchor
// near the rider (x east, y up, z south), moved on when the rider gets far
// from it, so the numbers stay small and the picture doesn't shimmer.

/** Where someone is on the road this frame. */
export interface Placed {
  lon: number
  lat: number
  /** Metres, as the 3D map draws the ground there (exaggeration included). */
  ele: number
  /** Compass bearing they face, degrees. */
  heading: number
  /** Road grade, %, as drawn (exaggeration included). */
  gradePct: number
  speedMps: number
  cadence: number | null
  /** Out of the saddle: a hard effort, or a steep climb at a low cadence. */
  standing: boolean
  grip: Grip
  /** How hard, as a share of FTP. */
  effort: number
  /** Leaning into a bend, degrees (positive: to the right). */
  lean: number
  /** On a bridge's deck: set down at `ele` on its slope, not on the map's ground (the water or the valley under it). */
  deck?: boolean
}

/** The journey's bridges, which the layer builds (bridges.ts). */
export interface RiderLayerRoad {
  bridges: readonly Bridge[]
  /** A bridge's deck height at `m` along the road, m, as the map's terrain draws heights (exaggeration included). */
  deckAt: (m: number) => number
  /** The colour of the road's grade at `m`, as the map paints the stripes down its edges. */
  stripeAt: (m: number) => string
  /** The road's grade at `m`, %, as the journey has it (for the road packs' fans on the steep bits). */
  gradeAt?: (m: number) => number
  /** Where the road tops out, m along it (for the road packs' bands). */
  summits?: readonly number[]
  /** Paints a town's streets and gardens on the map's ground, whenever there are more of them. */
  drawTown?: (ground: TownGround) => void
}

/** The rider's own road packs (the shop's Your road), each frame; null (a friend's ride being watched) draws none. */
export type RiderLayerPacks = () => { packs: RoadPacks; names: readonly string[]; bursts: readonly Burst[] } | null
/**
 * The shop's pets and silly shelf on the rider's own screen, each frame (hogbucks/pets.ts, hogbucks/silly.ts): what the
 * pet is doing, and the statues and named climbs along this journey. Null (a friend's ride being watched) draws none.
 */
export type RiderLayerSilly = () => { petAct: PetAct | null; course: SillyCourse | null } | null

/** A friend riding at the same time (Ride with friends), in their own look, where they ride beside the rider. */
export interface FriendOnRoad {
  id: string
  look: Look
  kit: Kit
  placed: Placed
}

/** Where a friend's name tag goes on the map's canvas, px from its top left. */
export interface FriendTagPx {
  id: string
  x: number
  y: number
}

export interface RiderLayerFrame {
  rider: Placed
  coach: Placed | null
  /** Friends riding at the same time, beside the rider (community/ride-with-friends.ts); left out, none. */
  friends?: readonly FriendOnRoad[]
  /** Where the rider is along the course, m, and which way they're going: the scenery is laid along the road from here. */
  atM: number
  dir: 1 | -1
  /**
   * What friends watching set off on the rider's road (core/hogbucks/moments.ts): a wave, the bottle, a peel, fog,
   * disco… drawn here from their phases (moments-3d.ts and the rig's gestures).
   */
  moments?: readonly Moment[]
  /** The rider's wave style from the shop (core/hogbucks/flair.ts) for their wave; left out, the plain wave. */
  waveStyle?: Emote | null
}

/** Where the rider is on the map's canvas, px from its top left, for the sky's flying props to land on (hogbucks/sky-spot.ts). */
export interface RiderSpotPx {
  /** The hand that catches (their right). */
  hands: { x: number; y: number }
  head: { x: number; y: number }
  /** The road just ahead of the front wheel, where a dropped peel lands. */
  ahead: { x: number; y: number }
}

const M_PER_DEG = 111_319.49
/** Reduce Motion, as the OS has it now: the wardrobe's pets stand still and its trails are off. */
const REDUCE_MOTION = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const reducedMotion = (): boolean => REDUCE_MOTION?.matches ?? false
/** Half the drawn road with its verge (TileMap draws it 5 m wide, plus a little either side), m. */
const ROAD_HALF_M = 3.1
/** How far back from the verge a building has to stand, m: a wall nearer than that is in the way. */
const BUILDING_SET_BACK_M = 1
/** How soon trees and buildings are tried again when some of their ground (or tiles) hadn't loaded, ms. */
const RETRY_MS = 3_000
/** How far trees are kept from a building's box, m: about a crown's width. */
const TREE_CLEAR_M = 4
/** This near a building's box is in among them, m: no walls, signs or herds there. */
const AMONG_M = 9
/** How finely other roads are noted, m, and how near the journey's line one is taken for the journey's own. */
const OTHER_ROAD_CELL_M = 3
const OWN_ROAD_M = 6
/** After a map tile arrives, how long before the buildings are counted again (so a burst of tiles is one count), ms. */
const TOWN_CHECK_MS = 1_000
/** How many of the heights the trees and buildings were set at are kept, to see whether the ground has since moved. */
const HEIGHT_SAMPLES = 48
/** How far the ground may have moved under them before they're set down again, m. */
const HEIGHT_DRIFT_M = 0.5
/** How soon after the town was built it can be built again for the few more buildings a tile brought, ms. */
const TOWN_AGAIN_MS = 4_000
/** Buildings are known again by where their corners are, to this many degrees (about 9 m): one whose other half came in with the next tile isn't new. */
const SEEN_DEG = 0.00008
const REBASE_M = 600
const TREES_EVERY_M = 250
/** Planted again for land that has just come in this often at most, ms: at the start of a ride the tiles stream in for a while, each splitting the woods into more pieces. */
const LAND_AGAIN_MS = 5_000
/** Bridges are built from this far behind the rider to this far ahead, m. */
const BRIDGES_BEHIND_M = 1500
const BRIDGES_AHEAD_M = 3000
/** The map's shapes within this of a suspension bridge's road are its towers and the like, m: they're built here instead (bridges.ts). */
const TOWER_REACH_M = 30
const ID = 'ch-riders'
/** The sun's shadows start at this on a phone or tablet, px, and at full size with a pointer (light.ts). */
const MAX_SHADOW_PX = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 1024 : 2048

/** OpenMapTiles land cover classes, as the ground detail draws them (anything else gets a fine grain). */
const COVER: Record<string, Cover> = { grass: 'grass', farmland: 'grass', wetland: 'grass', rock: 'rock', sand: 'rock', wood: 'wood', ice: 'bare' }
/** Its land use classes where nothing grows wild, and those kept as grass. The rest (housing, schools) is left to the buildings. */
const USE: Record<string, Cover> = { industrial: 'bare', commercial: 'bare', retail: 'bare', railway: 'bare', bus_station: 'bare', garages: 'bare', quarry: 'rock', pitch: 'grass', cemetery: 'grass', playground: 'grass' }

/** A piece of the land cover: what it is, its outline (and holes), and the box around it for a quick first check. */
interface LandPiece {
  land: Land | 'bare'
  /** A farmer's field. */
  farm: boolean
  bbox: [number, number, number, number]
  rings: number[][][]
}

/** What's drawn over the photo along a town's pavements where it isn't green. */
const VERGE_COLOR: Partial<Record<Country, string>> = { desert: '#a58e66', mediterranean: '#8a8650' }
/** And in front of a block of flats, a hall or a shop: paved. */
const FORECOURT_COLOR = '#a19b8d'

/** What grows at a spot: the last piece of land over it wins, as they're painted; null in a building's yard. */
function landAt(land: readonly LandPiece[], yards: readonly [number, number][][]): (lon: number, lat: number) => Land | null {
  const over = (lon: number, lat: number, w: { bbox: readonly number[]; rings: number[][][] }) =>
    lon >= w.bbox[0]! && lon <= w.bbox[2]! && lat >= w.bbox[1]! && lat <= w.bbox[3]! && inside(lon, lat, w.rings)
  const yard = yards.map((ring) => ({ bbox: bboxOf(ring), rings: [ring] }))
  return (lon, lat) => {
    for (let i = land.length - 1; i >= 0; i--) if (over(lon, lat, land[i]!)) return land[i]!.land === 'bare' ? null : (land[i]!.land as Land)
    // the map says nothing here: open country, unless it's a building's yard
    return yard.some((w) => over(lon, lat, w)) ? null : 'rough'
  }
}

function bboxOf(ring: number[][]): [number, number, number, number] {
  let w = Infinity
  let s = Infinity
  let e = -Infinity
  let n = -Infinity
  for (const [x = 0, y = 0] of ring) {
    w = Math.min(w, x)
    e = Math.max(e, x)
    s = Math.min(s, y)
    n = Math.max(n, y)
  }
  return [w, s, e, n]
}

/** Whether a point is inside a polygon (its first ring) and not in one of its holes (the rest). */
function inside(x: number, y: number, rings: number[][][]): boolean {
  let hit = false
  rings.forEach((ring, r) => {
    let c = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi = 0, yi = 0] = ring[i]!
      const [xj = 0, yj = 0] = ring[j]!
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
    }
    if (r === 0) hit = c
    else if (c) hit = false
  })
  return hit
}

/**
 * MapLibre answers 0 for the height of ground whose terrain hasn't loaded yet,
 * so a 0 means "not yet", unless the rider is down near sea level anyway
 * (Amsterdam, Zandvoort, the coasts), where it's a real height.
 */
const nearSeaLevel = (f: RiderLayerFrame) => Math.abs(f.rider.ele) < 40

let askedGl = false

/** The depth range MapLibre has set for this layer: its own record of it, as asking WebGL holds the frame up (asked only if a version stops keeping one). */
function depthRangeOf(map: MapLibre | null, renderer: THREE.WebGLRenderer): readonly [number, number] {
  const kept = (map as unknown as { painter?: { context?: { depthRange?: { current?: [number, number] } } } } | null)?.painter?.context?.depthRange?.current
  if (kept) return kept
  if (import.meta.env.DEV && !askedGl) console.warn("MapLibre no longer keeps its depth range where depthRangeOf looks: WebGL is asked every frame, which is slow")
  askedGl = true
  const gl = renderer.getContext()
  const [near = 0, far = 1] = gl.getParameter(gl.DEPTH_RANGE) as Float32Array
  return [near, far]
}

export function riderLayer(
  points: readonly RoutePoint[],
  /** The rider's and coach's kits; the rider wears `look` (their wardrobe) when given, a drawn coach `coachLook`. */
  kits: { rider: Kit; coach: Kit; look?: Look; coachLook?: Look },
  /** The coach's photo heads, for the coaches drawn from photos; the others ride in their kit's colours. */
  coachHeads: { personaId: string; heads: readonly ToonHead[] } | null = null,
  journey: RiderLayerRoad = { bridges: [], deckAt: () => 0, stripeAt: () => '#8d887c' },
  packsNow: RiderLayerPacks = () => null,
  sillyNow: RiderLayerSilly = () => null,
) {
  /** A spot `off` m to the right of the road (left if negative) at `m` along it. */
  const besideRoad = (m: number, off: number): LonLat => {
    const [lon, lat] = pointAt(points, m)
    const h = (headingAt(points, m - 5, 10) * Math.PI) / 180
    return [lon + (Math.cos(h) * off) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)), lat - (Math.sin(h) * off) / M_PER_DEG]
  }
  let map: MapLibre | null = null
  let renderer: THREE.WebGLRenderer | null = null
  const scene = new THREE.Scene()
  // the ground detail goes down first, on its own: riders, trees and buildings then draw over it, so the way it's
  // pulled toward the camera to stay clear of the terrain never lets it tint them
  const groundScene = new THREE.Scene()
  const eye = new THREE.Vector4()
  const camera = new THREE.Camera()
  let frame: RiderLayerFrame | null = null
  let anchor: { lon: number; lat: number; ele: number } | null = null
  // where the scene's origin was when the trees and the buildings were last built: the origin moves on with the
  // rider every 600 m, and a pass can stop short (the map's tiles not in yet), so each is drawn from its own
  // where the coach's name tag goes on the screen, px from the map's top left; null while they're not in the picture
  let coachTag: { x: number; y: number } | null = null
  const tagAt = new THREE.Vector3()
  const tagClip = new THREE.Vector4()
  let treesFrom: { lon: number; lat: number; ele: number } | null = null
  let townFrom: { lon: number; lat: number; ele: number } | null = null
  let rider: RiderRig | null = null
  let coach: RiderRig | null = null
  // friends riding at the same time, each in their own look (a rig built once a look), with their wardrobe's extras
  type FriendRig = { look: Look; rig: RiderRig | null; extras: Extras3D | null }
  const friendRigs = new Map<string, FriendRig>()
  let friendTags: FriendTagPx[] = []
  const dropFriend = (id: string) => {
    const e = friendRigs.get(id)
    if (!e) return
    friendRigs.delete(id)
    e.extras?.dispose()
    e.rig?.dispose()
  }
  /** Builds a rig for each friend newly out (or in a new look), and lets go of those gone. */
  const syncFriends = (list: readonly FriendOnRoad[]) => {
    for (const id of [...friendRigs.keys()]) if (!list.some((f) => f.id === id)) dropFriend(id)
    for (const f of list) {
      if (friendRigs.get(f.id)?.look === f.look) continue
      dropFriend(f.id)
      const entry: FriendRig = { look: f.look, rig: null, extras: null }
      friendRigs.set(f.id, entry)
      RiderRig.create(f.kit, f.look)
        .then(async (r) => {
          if (removed || friendRigs.get(f.id) !== entry) return r.dispose()
          r.root.visible = false
          shadows(r.root)
          scene.add(r.root)
          entry.rig = r
          if (needsExtras(f.look)) {
            // the friend is out at once, their pet a moment after (let go of in between, the rig is dropped already)
            await prepareExtras(f.look, { lite: true })
            if (removed || friendRigs.get(f.id) !== entry) return
            entry.extras = new Extras3D(r, { lite: true })
            scene.add(entry.extras.group)
            entry.extras.wear(f.look)
            shadows(entry.extras.group)
            shadows(r.root)
          }
        })
        .catch((e: unknown) => console.error('[riders] a friend could not be built', e))
    }
  }
  // the rider's wardrobe extras (a hat, a pet, a trail), when they wear any
  let riderExtras: Extras3D | null = null
  // what they wear now: a mustache can be drawn on mid-ride (a friend's prank), and shaved off
  let riderLook = kits.look
  // what friends watching set off on the road, and where the rider was on the canvas as last drawn
  const moments = new Moments3D()
  scene.add(moments.follow, moments.world)
  let riderSpot: RiderSpotPx | null = null
  const spotAt = new THREE.Vector3()
  const spotClip = new THREE.Vector4()
  // over FTP with some give, so laser eyes and a dragon's fire don't flicker at FTP in ERG
  const overFtp = new OverFtp()
  const drawing = new THREE.Vector2()
  let last = performance.now()
  let treesAtM = -Infinity
  let treesAgainAt = Infinity
  // how many buildings the town was last built from, and when to see whether newly arrived map tiles hold more
  let townCount = 0
  /** How many of them went up short of a piece. */
  let townUnfinished = 0
  let townAt = 0
  // what the town makes of the ground: how built-up each side of the road is, where other streets are, and what of
  // them and of the gardens goes in the ground's own detail
  let townSide: (m: number, side: 1 | -1) => number = () => 0
  let otherStreets: (x: number, z: number) => boolean = () => false
  let otherFrom: { lon: number; lat: number; ele: number } | null = null
  let streetsNow: Street[] = []
  let gardensNow: [number, number][][] = []
  let yardsNow: [number, number][][] = []
  /** The land cover found the last time the trees were planted, for what grows along a town's pavements. */
  let landNow: LandPiece[] | null = null
  // when each building was first seen, by its corners: it fades in from then
  const seen = new Map<string, number>()
  let landCount = 0
  let landAgainAt = 0
  let townCheckAt = Infinity
  // a few of the heights the scenery stands at, and when to compare them with the ground as the map now has it. The
  // map's elevation comes in coarse first, and coarse tiles measure the tops of woods and towns (several metres up
  // in a park or a town centre): scenery set on them floats once the finer tiles come and the ground drops
  let heightSamples: { lon: number; lat: number; ele: number }[] = []
  let heightsSeen = 0
  let groundCheckAt = Infinity
  const noteHeight = (lon: number, lat: number, ele: number) => {
    // a reservoir sample: an even spread over every height used, however many there were
    heightsSeen++
    if (heightSamples.length < HEIGHT_SAMPLES) heightSamples.push({ lon, lat, ele })
    else {
      const i = Math.floor(Math.random() * heightsSeen)
      if (i < HEIGHT_SAMPLES) heightSamples[i] = { lon, lat, ele }
    }
  }

  const sky = new THREE.HemisphereLight()
  scene.add(sky)
  const sun = new THREE.DirectionalLight()
  scene.add(sun, sun.target)
  // the sun's shadows (light.ts), fewer pixels of them (then none) on a device that can't keep up
  const sunShadow = new SunShadow(sun)
  const shadowPace = new ShadowPace(MAX_SHADOW_PX)
  const clouds = new Clouds()
  // the light as the road packs set it: golden hour low and warm, the moon's hard and bare, weather dimmer; and how bright
  // that is before a watchers' storm darkens it (moments.dim)
  let lightFor = ''
  let skyLight = 1.5
  let sunLight = 3.3
  let sunAt = SUN_AT
  const lightUp = (p: RoadPacks | null) => {
    const k = !p ? 'day' : p.moon ? 'moon' : p.sunset ? 'golden' : (p.weather ?? 'day')
    if (k === lightFor) return
    lightFor = k
    const L: Record<string, [string, string, number, string, number, readonly [number, number, number]]> = {
      // a warm sun and a blue sky's fill, with the green of the fields coming up from below
      day: ['#cfe4ff', '#74893f', 1.5, '#fff0d2', 3.3, SUN_AT],
      golden: ['#ffe2bc', '#5a4a36', 1.9, '#ffb874', 2.6, [-0.8, 0.35, 0.3]],
      moon: ['#8a90a0', '#1c1e24', 0.8, '#ffffff', 3.2, [-0.6, 0.8, 0.2]],
      snow: ['#e8eef6', '#8a9098', 2.3, '#f4f6ff', 1.5, [-0.5, 1, 0.3]],
      rain: ['#b8c2d0', '#4a5048', 1.8, '#dfe6f0', 1.1, [-0.5, 1, 0.3]],
      fog: ['#d8dce2', '#6a6e66', 2.0, '#f0f2f4', 1.2, [-0.5, 1, 0.3]],
      sandstorm: ['#f2d4a4', '#6a5038', 1.9, '#ffd8a0', 1.5, [-0.5, 1, 0.3]],
      meteors: ['#cfe4ff', '#74893f', 1.5, '#fff0d2', 3.3, SUN_AT],
    }
    const [skyC, groundC, skyI, sunC, sunI, at] = L[k] ?? L.day!
    sky.color.set(skyC)
    sky.groundColor.set(groundC)
    skyLight = skyI
    sunLight = sunI
    sun.color.set(sunC)
    sunAt = at
  }

  // what grows and lives beside the road, and what lines it (planting.ts says where): the trees, the animals, the
  // walls and signs, laid again as the rider goes on; and the grass and birds, which go along with them
  const nature = new THREE.Group()
  const trees = new Trees()
  const herds = new Herds()
  const roadside = new RoadsideThings()
  const birds = new Birds()
  const planted = [trees.group, herds.group, roadside.group]
  nature.add(...planted, birds.mesh)
  scene.add(nature)

  // the buildings along the road, walls and roofs (see buildings.ts)
  const town = buildingMaterials()
  const townWalls = FACADES.map((f) => ({ facade: f, mesh: new THREE.Mesh(new THREE.BufferGeometry(), town.walls[f]) }))
  const townRoofs = new THREE.Mesh(new THREE.BufferGeometry(), town.roofs)
  for (const m of [...townWalls.map((w) => w.mesh), townRoofs]) {
    m.frustumCulled = false
    shadows(m)
    scene.add(m)
  }

  // the bridges near the rider (bridges.ts), and along each suspension bridge the strip where the map's own shapes (its
  // towers, which the map has as buildings) are left out for the towers built with it
  const bridgeGroup = new THREE.Group()
  scene.add(bridgeGroup)
  let bridgesBuilt: BuiltBridge[] = []
  let bridgesFrom: { lon: number; lat: number; ele: number } | null = null
  let hungOver: RoadClearance[] = []
  // a suspension bridge's towers once found: the map lets go of tiles the camera has left
  const towersSeen = new Map<Bridge, Tower[]>()

  // detail on the ground over the blurry photos (see ground.ts): fine up close, bigger shapes further off
  const groundSource: GroundSource = {
    height: (lon, lat) => {
      const e = map?.queryTerrainElevation([lon, lat])
      return e === undefined || e === null || (e === 0 && !(frame && nearSeaLevel(frame))) ? null : e
    },
    cover: (box) => {
      const found = map && featuresNear(map, 'landcover', box)
      if (!found) return null
      const out: CoverPolygon[] = [...gardensNow.map((ring): CoverPolygon => ({ cover: 'grass', rings: [ring] })), ...yardsNow.map((ring): CoverPolygon => ({ cover: 'bare', rings: [ring] }))]
      const uses = (map && featuresNear(map, 'landuse', box)) ?? []
      for (const [i, f] of [...uses, ...found].entries()) {
        const cover = (i < uses.length ? USE : COVER)[String(f.properties.class)]
        if (!cover) continue
        const g = f.geometry
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
        for (const rings of polys) out.push({ cover, rings })
      }
      // and the water, which the land's detail stays off (the water's own surface goes there)
      for (const f of (map && featuresNear(map, 'water', box)) ?? []) {
        const g = f.geometry
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
        for (const rings of polys) out.push({ cover: 'water', rings })
      }
      return out
    },
    // well along the route both ways, so the bends above and below a hairpin get their asphalt too; not over a bridge
    // (its road is on the deck, and the ground under it stays as it is)
    road: () => {
      if (!frame) return []
      const last = points[points.length - 1]?.distM ?? 0
      const out: LonLat[][] = []
      let piece: LonLat[] = []
      for (let m = Math.max(0, frame.atM - 1500); m <= Math.min(last, frame.atM + 2500); m += 4) {
        if (bridgeAt(journey.bridges, m)) {
          if (piece.length > 1) out.push(piece)
          piece = []
        } else piece.push(pointAt(points, m))
      }
      if (piece.length > 1) out.push(piece)
      // through a town its pavements too, so no grass grows on them; and the town's other streets
      for (const side of [-1, 1] as const) {
        let paved: LonLat[] = []
        for (let m = Math.max(0, frame.atM - 300); m <= Math.min(last, frame.atM + 1000); m += 6) {
          if (townSide(m, side) >= 0.5) paved.push(besideRoad(m, side * (SURFACE_HALF_M - 2.7)))
          else {
            if (paved.length > 1) out.push(paved)
            paved = []
          }
        }
        if (paved.length > 1) out.push(paved)
      }
      for (const s of streetsNow) if (s.paved) out.push(s.line)
      return out
    },
  }
  // the road itself near the rider (road-surface.ts), between the lifted shade and the ground's detail
  const surface = new RoadSurface({
    at: (m, off) => {
      const [lon, lat] = besideRoad(m, off)
      return { lon, lat, ele: groundSource.height(lon, lat) }
    },
    lengthM: points[points.length - 1]?.distM ?? 0,
    bridged: (m) => !!bridgeAt(journey.bridges, m),
    stripeAt: journey.stripeAt,
    side: (m, side) => {
      const town = townSide(m, side)
      if (town < 0.5 || !anchor) return { town, joins: false }
      // one that comes in here runs on outward; one alongside doesn't break the pavement
      // in the scene as it was when they were noted
      const o = otherFrom ?? anchor
      const street = (off: number) => {
        const [lon, lat] = besideRoad(m, side * off)
        return otherStreets((lon - o.lon) * M_PER_DEG * Math.cos((o.lat * Math.PI) / 180), -(lat - o.lat) * M_PER_DEG)
      }
      return { town, joins: street(7.5) && street(15) }
    },
  })
  groundScene.add(surface.mesh)
  // the water over the map's seas, lakes and rivers (see ground.ts): at the water's own level, which where the road
  // crosses is under the embankment it was pressed into the ground on (terrain.ts), not up it
  const waterSource: GroundSource = {
    height: (lon, lat) => naturalHeight(lon, lat) ?? groundSource.height(lon, lat),
    cover: (box) => {
      const found = map && featuresNear(map, 'water', box)
      if (!found) return null
      const out: CoverPolygon[] = []
      for (const f of found) {
        const g = f.geometry
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
        for (const rings of polys) out.push({ cover: 'water', rings })
      }
      return out
    },
    road: () => [],
  }
  const grounds = [new GroundDetail(groundSource, NEAR_GROUND), new GroundDetail(groundSource, FAR_GROUND), new GroundDetail(waterSource, NEAR_WATER), new GroundDetail(waterSource, FAR_WATER)]
  for (const g of grounds) groundScene.add(g.mesh)
  // under that detail, the photo's near-black shade brought up on land, near and far
  const lifts = [new ShadeLift(grounds[0]!), new ShadeLift(grounds[1]!)]
  for (const l of lifts) groundScene.add(l.mesh)
  // behind it all, the clouds; and over the ground near the rider, the shadows on it
  groundScene.add(clouds.mesh)
  const catcher = new ShadowCatcher(grounds[0]!)
  scene.add(catcher.mesh)
  // the grass and flowers close by, on the same patch
  const meadow = new Meadow(grounds[0]!)
  nature.add(meadow.group)
  /** The wind's clock, s: it stands still under Reduce Motion. And the scale the ground's own metres go by, fixed once. */
  let wind = 0
  let groundK: number | null = null

  // the shop's statues and named climbs, made the first time there's one on this journey (silly-3d.ts)
  let silly3d: Silly3D | null = null
  let sillyFrom: { lon: number; lat: number; ele: number } | null = null
  // the golden hog statue beside the road, made the first time the community has fed the Big Hog that far (everyone's
  // scenery, not a pack: golden-statue-3d.ts), set down by the same road the packs use
  let statues3d: GoldenStatues3D | null = null
  let statuesFrom: { lon: number; lat: number; ele: number } | null = null
  const setStatuesDown = () => (statuesFrom = { ...anchor! })
  // the rider's road packs, made the first time one is on (road-packs-3d.ts)
  let packs3d: RoadPacks3D | null = null
  let packsFrom: { lon: number; lat: number; ele: number } | null = null
  const setPacksDown = () => (packsFrom = { ...anchor! })
  const packsFrame: PacksFrame = { packs: NO_PACKS, names: [], bursts: [], rider: new THREE.Vector3(), camAt: new THREE.Vector3(), heading: 0, speedMps: 0, atM: 0, dir: 1, still: false, t: 0 }
  // what the moon takes away: the trees and the town
  const scenery: THREE.Object3D[] = [nature, townRoofs, ...townWalls.map((w) => w.mesh)]
  const packsRoad: PacksRoad = {
    beside(m, side, out) {
      if (!map || !anchor) return null
      const h = (headingAt(points, m - 5, 10) * Math.PI) / 180
      const [lon0, lat0] = pointAt(points, m)
      // `side` m to the right of the way the road runs (east is +x, north +lat)
      const lon = lon0 + (Math.cos(h) * side) / (M_PER_DEG * Math.cos((lat0 * Math.PI) / 180))
      const lat = lat0 - (Math.sin(h) * side) / M_PER_DEG
      const e = map.queryTerrainElevation([lon, lat])
      // 0 is "not loaded yet", unless the road really is down by the sea (and has a height of its own by now)
      if (e === null || e === undefined || (e === 0 && !(frame && frame.rider.ele !== 0 && nearSeaLevel(frame)))) return null
      return local(lon, lat, e, out)
    },
    gradeAt: journey.gradeAt ?? (() => 0),
    summits: journey.summits ?? [],
    lengthM: points[points.length - 1]?.distM ?? 0,
  }

  // taken off the map: a rig still being built is freed as soon as it's done
  let removed = false
  RiderRig.create(kits.rider, kits.look)
    .then(async (r) => {
      if (removed) return r.dispose()
      rider = r
      shadows(r.root)
      scene.add(r.root)
      // the rider is out at once, their pet a moment after
      if (riderLook) await prepareExtras(riderLook)
      if (!removed) wearExtras()
    })
    .catch((e: unknown) => console.error('[riders] the rider could not be built', e))
  /** The rider's extras for the look they wear now, made the first time there's anything to wear. */
  const wearExtras = () => {
    if (!rider || !riderLook) return
    if (!riderExtras && needsExtras(riderLook)) {
      riderExtras = new Extras3D(rider)
      scene.add(riderExtras.group)
    }
    riderExtras?.wear(riderLook)
    // what they wear hangs on the rider or follows them: both again
    if (riderExtras) shadows(riderExtras.group)
    shadows(rider.root)
  }
  let coachFace: PhotoHead | null = null
  // the newest coach asked for wins: a swap (a friend's prank) and its end can come while one is still being built
  let coachTicket = 0
  /** Builds the coach in `kit` (and `look`, or a photo head) and puts them in place of the one riding, who goes. */
  const buildCoach = (kit: Kit, look: Look | undefined, heads: { personaId: string; heads: readonly ToonHead[] } | null) => {
    const ticket = ++coachTicket
    const face = heads && heads.heads.length > 0 ? new PhotoHead(heads.personaId, heads.heads) : null
    RiderRig.create(kit, look)
      .then((r) => {
        if (removed || ticket !== coachTicket) {
          face?.dispose()
          return r.dispose()
        }
        shadows(r.root)
        if (face) r.wearHead(face.root)
        const old = coach
        const oldFace = coachFace
        r.root.visible = old?.root.visible ?? false
        // where the one riding was, so the new one doesn't start a frame at the origin
        if (old) {
          r.root.position.copy(old.root.position)
          r.root.quaternion.copy(old.root.quaternion)
        }
        scene.add(r.root)
        coach = r
        coachFace = face
        old?.dispose()
        oldFace?.dispose()
      })
      .catch((e: unknown) => {
        face?.dispose()
        console.error('[riders] the coach could not be built', e)
      })
  }
  buildCoach(kits.coach, kits.coachLook, coachHeads)
  // for looking at the riders from the console while this is a prototype; `dev.stand` holds a pose
  const dev = { stand: null as boolean | null, grip: null as Grip | null, cam: null as { back: number; side: number; up: number } | null, shadowPx: null as number | null }
  if (import.meta.env.DEV)
    Object.assign(window, {
      __riders: {
        scene,
        groundScene,
        dev,
        rider: () => rider,
        coach: () => coach,
        frame: () => frame,
        anchor: () => anchor,
        map: () => map,
        renderer: () => renderer,
        nature,
        grounds,
        // the road packs' view of the road (a summit can be added to look at the band)
        packsRoad: () => packsRoad,
        packs: () => packs3d,
        camera,
      },
    })

  const local = (lon: number, lat: number, ele: number, out = new THREE.Vector3()) => {
    const a = anchor!
    return out.set((lon - a.lon) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180), ele - a.ele, -(lat - a.lat) * M_PER_DEG)
  }

  /** The ground as the map draws it `d` m ahead of someone, or null where it hasn't loaded (MapLibre answers 0 there). */
  const groundAhead = (p: Placed, d: number): number | null => {
    const h = (p.heading * Math.PI) / 180
    const e = map?.queryTerrainElevation([p.lon + (Math.sin(h) * d) / (M_PER_DEG * Math.cos((p.lat * Math.PI) / 180)), p.lat + (Math.cos(h) * d) / M_PER_DEG])
    return e === undefined || e === null || (e === 0 && Math.abs(p.ele) >= 40) ? null : e
  }

  const place = (rig: RiderRig, p: Placed, dt: number, own?: { fish: { yaw: number; roll: number }; motion: Pick<RiderMotion, 'gesture' | 'still'> }) => {
    // set down on the ground under both tyres, as drawn, so neither wheel sinks into the road where it
    // steepens or bends (the grade the rider was given is measured along the road, over a few metres)
    const [rearZ, frontZ] = rig.contacts
    const rear = groundAhead(p, rearZ)
    const front = groundAhead(p, frontZ)
    const fits = !p.deck && rear !== null && front !== null
    const pitch = fits ? Math.atan2(front - rear, frontZ - rearZ) : Math.atan(p.gradePct / 100)
    local(p.lon, p.lat, fits ? rear - rearZ * ((front - rear) / (frontZ - rearZ)) : p.ele, rig.root.position)
    // facing the bearing (the model faces +Z, which is south here), pitched up or down the grade, leaning into the bend
    // a fishtail on a peel swings the bike and rider about, under the road's own heading
    const yaw = Math.PI - (p.heading * Math.PI) / 180
    rig.root.rotation.set(-pitch, yaw + (own?.fish.yaw ?? 0), (p.lean * Math.PI) / 180 + (own?.fish.roll ?? 0), 'YXZ')
    if (rig.cape) rig.cape.light = shadowPace.px < MAX_SHADOW_PX
    rig.update(dt, { cadence: p.cadence, speedMps: p.speedMps, standing: dev.stand ?? p.standing, grip: dev.grip ?? p.grip, effort: p.effort, gradePct: p.gradePct, still: reducedMotion(), ...own?.motion })
    if (own) moments.place(rig.root.position, -pitch, yaw)
  }

  /** How dark the soft shadow under each bike is, as a share of its own (full on a bridge's deck, which takes no other). */
  const blobs = (k: number) => {
    const one = (rig: RiderRig | null, deck: boolean | undefined) => {
      const m = rig?.shadow instanceof THREE.Mesh ? (rig.shadow.material as THREE.Material) : null
      if (m) m.opacity = BLOB_OPACITY * (deck ? 1 : k)
    }
    one(rider, frame?.rider.deck)
    one(coach, frame?.coach?.deck)
    for (const f of frame?.friends ?? []) one(friendRigs.get(f.id)?.rig ?? null, f.placed.deck)
  }

  /** The land around a stretch of road, from the base map's land cover (the water last, over the rest); null while its tiles are still on the way. */
  const landIn = (box: [number, number, number, number]): LandPiece[] | null => {
    const found = map && featuresNear(map, 'landcover', box)
    if (!found) return null
    const out: LandPiece[] = []
    const add = (f: GeoJSONFeature, land: LandPiece['land']) => {
      const g = f.geometry
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
      for (const rings of polys) {
        const b = bboxOf(rings[0] ?? [])
        if (b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1]) out.push({ land, farm: f.properties.class === 'farmland', bbox: b, rings })
      }
    }
    const uses = (map && featuresNear(map, 'landuse', box)) ?? []
    for (const land of ['bare', 'grass', 'rock', 'wood'] as const) {
      for (const f of uses) if (USE[String(f.properties.class)] === land) add(f, land)
      for (const f of found) if (COVER[String(f.properties.class)] === land) add(f, land)
    }
    for (const f of (map && featuresNear(map, 'water', box)) ?? []) add(f, 'water')
    return out
  }

  /** The other roads and paths near the journey's, as cells of a few metres: walls stop for them, and no tree stands in one. */
  const otherRoadsIn = (box: [number, number, number, number], road: RoadClearance): ((x: number, z: number) => boolean) => {
    const cells = new Set<string>()
    const key = (x: number, z: number) => `${Math.floor(x / OTHER_ROAD_CELL_M)},${Math.floor(z / OTHER_ROAD_CELL_M)}`
    const p = new THREE.Vector3()
    const q = new THREE.Vector3()
    for (const f of (map && featuresNear(map, 'transportation', box)) ?? []) {
      const g = f.geometry
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
      for (const line of lines)
        for (let i = 1; i < line.length; i++) {
          const [ax = 0, ay = 0] = line[i - 1]!
          const [bx = 0, by = 0] = line[i]!
          if (Math.max(ax, bx) < box[0] || Math.min(ax, bx) > box[2] || Math.max(ay, by) < box[1] || Math.min(ay, by) > box[3]) continue
          local(ax, ay, 0, p)
          local(bx, by, 0, q)
          const steps = Math.min(400, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / OTHER_ROAD_CELL_M))
          for (let k = 0; k <= steps; k++) {
            const x = p.x + ((q.x - p.x) * k) / Math.max(1, steps)
            const z = p.z + ((q.z - p.z) * k) / Math.max(1, steps)
            // the journey's own road is in there too, a few metres off its line at most
            if (road.distance(x, z) > OWN_ROAD_M) cells.add(key(x, z))
          }
        }
    }
    return (x, z) => {
      if (cells.size === 0) return false
      for (const dx of [-OTHER_ROAD_CELL_M, 0, OTHER_ROAD_CELL_M]) for (const dz of [-OTHER_ROAD_CELL_M, 0, OTHER_ROAD_CELL_M]) if (cells.has(key(x + dx, z + dz))) return true
      return false
    }
  }

  /** Where the trees are looked for: round the road from a little behind to a good way ahead. */
  const landBox = (f: RiderLayerFrame): [number, number, number, number] => {
    const [w0, s0] = pointAt(points, f.atM - f.dir * 150)
    const [w1, s1] = pointAt(points, f.atM + f.dir * 1400)
    const pad = 0.01
    return [Math.min(w0, w1) - pad, Math.min(s0, s1) - pad, Math.max(w0, w1) + pad, Math.max(s0, s1) + pad]
  }

  const growTrees = (f: RiderLayerFrame) => {
    if (!map) return
    const started = import.meta.env.DEV ? performance.now() : 0
    // this pass counts as done here, even if it has to stop short: only the retry timer brings it back early,
    // never every frame (asking the map for its features is too slow for that)
    treesAtM = f.atM
    treesAgainAt = Infinity
    heightSamples = []
    heightsSeen = 0
    const box = landBox(f)
    const land = landIn(box)
    const road = roadNear(f)
    if (!land) {
      // the land cover isn't in yet: the buildings can still go up, and the trees come on the retry
      treesAgainAt = performance.now() + RETRY_MS
      growTown(f, road)
      return
    }
    landCount = land.length
    landNow = land
    landAgainAt = performance.now() + LAND_AGAIN_MS
    // the buildings first: trees are kept a crown's width clear of them, and the town is built from the same outlines
    const footprints = footprintsIn(map, townBox(f))
    const by = nearBuildings(footprints ?? [], TREE_CLEAR_M)
    const among = nearBuildings(footprints ?? [], AMONG_M)
    const m = map
    const sea = nearSeaLevel(f)
    const a = anchor!
    const spot = new THREE.Vector3()
    const farms = land.filter((w) => w.farm)
    const site: Site = {
      atM: f.atM,
      dir: f.dir,
      lengthM: points[points.length - 1]?.distM ?? 0,
      beside: (along, off) => {
        const [lon, lat] = besideRoad(along, off)
        local(lon, lat, 0, spot)
        return { lon, lat, x: spot.x, z: spot.z }
      },
      headingAt: (along) => headingAt(points, along - 5, 10),
      ground: (lon, lat) => {
        const e = m.queryTerrainElevation([lon, lat])
        // no height yet (its terrain tile hasn't loaded): left for the next pass rather than planted at sea level
        if (e === null || e === undefined || (e === 0 && !sea)) return null
        noteHeight(lon, lat, e)
        return e - a.ele
      },
      above: (y) => y + a.ele,
      land: landAt(land, yards(footprints ?? [])),
      country: countryAt,
      farmed: (lon, lat) => farms.some((w) => lon >= w.bbox[0] && lon <= w.bbox[2] && lat >= w.bbox[1] && lat <= w.bbox[3] && inside(lon, lat, w.rings)),
      wooded: land.some((w) => w.land === 'wood'),
      built: (lon, lat, how) => (how === 'by' ? by : among)(lon, lat),
      offRoad: (x, z) => road.distance(x, z),
      otherRoad: otherRoadsIn(box, road),
      bridged: (along) => !!bridgeAt(journey.bridges, along),
      town: builtUp(footprints ?? [], besideRoad),
    }
    const up = plant(site)
    trees.lay(up.trees)
    herds.lay(up.grazers)
    roadside.lay(up.roadside)
    treesFrom = { ...a }
    if (up.missing > (up.trees.length + up.missing) * 0.2) treesAgainAt = performance.now() + RETRY_MS
    growTown(f, road, footprints ?? undefined)
    if (import.meta.env.DEV) Object.assign(window, { __sceneryMs: Math.round(performance.now() - started), __planted: up })
  }

  /**
   * The journey's road around the rider as a centre line, for keeping trees and buildings off it: well
   * behind and ahead, so on a hairpin climb the bends above and below count too.
   */
  const roadNear = (f: RiderLayerFrame) => {
    const last = points[points.length - 1]?.distM ?? 0
    const a = Math.max(0, Math.min(f.atM - f.dir * 800, f.atM + f.dir * 2000))
    const b = Math.min(last, Math.max(f.atM - f.dir * 800, f.atM + f.dir * 2000))
    const line = []
    for (let m = a; m <= b; m += 4) {
      const [lon, lat] = pointAt(points, m)
      const p = local(lon, lat, 0)
      line.push({ x: p.x, z: p.z })
    }
    return new RoadClearance(line)
  }

  /** Where the town goes: a few hundred metres either side of the road, from a little behind to a good way ahead. */
  const townBox = (f: RiderLayerFrame): [number, number, number, number] => {
    const ends = [pointAt(points, f.atM - f.dir * 200), pointAt(points, f.atM + f.dir * 300), pointAt(points, f.atM + f.dir * 600), pointAt(points, f.atM + f.dir * 1000)]
    const pad = 0.003
    return [Math.min(...ends.map((e) => e[0])) - pad, Math.min(...ends.map((e) => e[1])) - pad, Math.max(...ends.map((e) => e[0])) + pad, Math.max(...ends.map((e) => e[1])) + pad]
  }

  /**
   * After map tiles arrive: built again if they hold more woods or buildings than are up. At the start
   * of a ride the first pass runs before most of the map is in, and would otherwise stand half empty
   * until the rider had gone on 250 m. Counting is quick (~8 ms); building is what's slow.
   */
  const checkTown = (f: RiderLayerFrame) => {
    if (!map) return
    // more of the woods in: without this, a ride that started before them had no trees for its first 250 m
    // (one look once the wait is over, however many tiles came in meanwhile)
    if (performance.now() < landAgainAt) townCheckAt = landAgainAt
    else if ((landIn(landBox(f))?.length ?? 0) > landCount) return growTrees(f)
    const found = footprintsIn(map, townBox(f))
    // a piece that comes in for a house already up doesn't add to the count: the house stood half built until the next stretch
    if (found && (found.length > townCount * 1.02 || unfinished(found) < townUnfinished)) {
      // many more at once, or a few after a wait: a house or two shouldn't stand missing until the next stretch, nor each have
      // the whole town built again
      const wait = found.length > townCount * 1.3 + 5 ? 0 : townAt + TOWN_AGAIN_MS - performance.now()
      if (wait > 0) townCheckAt = performance.now() + wait
      else growTown(f, roadNear(f), found)
    }
    // or a suspension bridge near the rider whose towers haven't been seen yet: built again, in case they've come in
    else if (journey.bridges.some((b) => isHung(b) && b.toM > f.atM - BRIDGES_BEHIND_M && b.fromM < f.atM + BRIDGES_AHEAD_M && !towersSeen.get(b)?.length)) growBridges(f)
  }

  /** Whether the ground under the scenery has moved since it was set down (finer elevation tiles came in). */
  const groundMoved = (): boolean => {
    if (!map) return false
    const sea = frame ? nearSeaLevel(frame) : false
    return heightSamples.some((h) => {
      const e = map!.queryTerrainElevation([h.lon, h.lat])
      return e !== null && !(e === 0 && !sea) && Math.abs(e - h.ele) > HEIGHT_DRIFT_M
    })
  }

  const isHung = (b: Bridge) => b.structure === 'suspension' || b.structure === 'simple-suspension'

  /** Where the road is `d` along it, carried on straight past either end (for a bridge the journey starts or ends on). */
  const roadAt = (d: number): [number, number] => {
    const last = points[points.length - 1]?.distM ?? 0
    if (d >= 0 && d <= last) return pointAt(points, d)
    const end = d < 0 ? 0 : last
    const brg = ((headingAt(points, d < 0 ? 0 : Math.max(0, last - 20), 20) + (d < 0 ? 180 : 0)) * Math.PI) / 180
    const off = d < 0 ? -d : d - last
    const [lon, lat] = pointAt(points, end)
    return [lon + (Math.sin(brg) * off) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)), lat + (Math.cos(brg) * off) / M_PER_DEG]
  }

  /** A suspension bridge's towers, from the map's tall shapes along it (none while its tiles are still on the way). */
  const towersOf = (b: Bridge): Tower[] => {
    if (!map) return []
    const along: { m: number; lon: number; lat: number }[] = []
    for (let m = b.fromM; m <= b.toM + 4; m += 8) {
      const [lon, lat] = roadAt(Math.min(m, b.toM))
      along.push({ m: Math.min(m, b.toM), lon, lat })
    }
    const pad = 0.0006
    const box: [number, number, number, number] = [
      Math.min(...along.map((a) => a.lon)) - pad,
      Math.min(...along.map((a) => a.lat)) - pad,
      Math.max(...along.map((a) => a.lon)) + pad,
      Math.max(...along.map((a) => a.lat)) + pad,
    ]
    const cos = Math.cos((along[0]!.lat * Math.PI) / 180)
    const hits: { m: number; top: number; colour: string | null }[] = []
    for (const f of featuresNear(map, 'building', box) ?? []) {
      const h = Number(f.properties?.render_height)
      if (!(h > 0)) continue
      const g = f.geometry
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
      for (const rings of polys) {
        const ring = rings[0]
        if (!ring?.length) continue
        let cx = 0
        let cy = 0
        for (const [x = 0, y = 0] of ring) {
          cx += x
          cy += y
        }
        cx /= ring.length
        cy /= ring.length
        let best = Infinity
        let at = 0
        for (const a of along) {
          const d = Math.hypot((cx - a.lon) * M_PER_DEG * cos, (cy - a.lat) * M_PER_DEG)
          if (d < best) {
            best = d
            at = a.m
          }
        }
        if (best > TOWER_REACH_M) continue
        const base = naturalHeight(cx, cy) ?? map.queryTerrainElevation([cx, cy]) ?? 0
        const colour = f.properties?.colour
        hits.push({ m: at, top: base + h, colour: typeof colour === 'string' ? colour : null })
      }
    }
    return towersFrom(hits, journey.deckAt)
  }

  /** The bridges from a little behind the rider to a good way ahead, built again with each pass (the ground under them comes in finer). */
  const growBridges = (f: RiderLayerFrame) => {
    if (!map) return
    for (const b of bridgesBuilt) {
      bridgeGroup.remove(b.group)
      b.dispose()
    }
    bridgesBuilt = []
    hungOver = []
    const lo = Math.min(f.atM - f.dir * BRIDGES_BEHIND_M, f.atM + f.dir * BRIDGES_AHEAD_M)
    const hi = Math.max(f.atM - f.dir * BRIDGES_BEHIND_M, f.atM + f.dir * BRIDGES_AHEAD_M)
    const m = map
    const last = points[points.length - 1]?.distM ?? 0
    const on: BridgeRoad = {
      at: roadAt,
      deck: journey.deckAt,
      // the ground under it as it is (not pressed up to the road). Where the map answers 0 it may not have loaded yet (or
      // it's the sea): noted, so the bridge is built again once the ground there moves
      ground: (lon, lat) => {
        const natural = naturalHeight(lon, lat)
        if (natural !== null) return natural
        const e = m.queryTerrainElevation([lon, lat])
        if (e !== null) noteHeight(lon, lat, e)
        return e
      },
      toLocal: (lon, lat, ele) => local(lon, lat, ele),
      stripe: journey.stripeAt,
    }
    for (const b of journey.bridges) {
      if (b.toM < lo || b.fromM > hi) continue
      const hangs = isHung(b)
      const len = b.toM - b.fromM
      const startsOn = b.fromM <= 1
      const endsOn = b.toM >= last - 1
      // a bridge the journey starts or ends on carries on past it: a little way, or for a suspension bridge to its far tower
      // and on to its anchorage
      const extend = (before: number, after: number): Bridge => ({ ...b, fromM: startsOn ? b.fromM - before : b.fromM, toM: endsOn ? b.toM + after : b.toM })
      let towers: Tower[] = []
      if (hangs) {
        const found = towersOf(extend(len * 1.5, len * 1.5))
        const seen = towersSeen.get(b) ?? []
        towers = found.length >= seen.length ? found : seen
        towersSeen.set(b, towers)
        // just the one tower found, on the journey's side (the Golden Gate's journey starts in the middle of its main span,
        // and the map hasn't the far tower in yet): the far side mirrors it
        const lone = towers[0]
        if (towers.length === 1 && lone && startsOn && lone.atM > b.fromM) towers = [{ ...lone, atM: 2 * b.fromM - lone.atM }, lone]
        else if (towers.length === 1 && lone && endsOn && lone.atM < b.toM) towers = [lone, { ...lone, atM: 2 * b.toM - lone.atM }]
      }
      const plain = Math.min(len, 150)
      const anchorage = len * 0.27
      const first = towers[0]
      const lastTower = towers[towers.length - 1]
      const whole = extend(Math.max(plain, first && first.atM < b.fromM ? b.fromM - first.atM + anchorage : 0), Math.max(plain, lastTower && lastTower.atM > b.toM ? lastTower.atM - b.toM + anchorage : 0))
      const built = buildBridge(whole, on, towers, [lo - 200, hi + 200])
      shadows(built.group)
      bridgeGroup.add(built.group)
      bridgesBuilt.push(built)
      if (built.missing) treesAgainAt = Math.min(treesAgainAt, performance.now() + RETRY_MS)
      if (suspended(whole, towers)) {
        const line: { x: number; z: number }[] = []
        for (let d = whole.fromM - TOWER_REACH_M; d <= whole.toM + TOWER_REACH_M; d += 4) {
          const [lon, lat] = roadAt(d)
          const p = local(lon, lat, 0)
          line.push({ x: p.x, z: p.z })
        }
        hungOver.push(new RoadClearance(line))
      }
    }
    bridgesFrom = { ...anchor! }
  }

  /** When a building was first seen, on the town's clock, s; under Reduce Motion it's there at once. */
  const firstSeen = (fp: Footprint): number => {
    const now = performance.now() / 1000
    const keys = fp.parts.flatMap((p) => p.rings[0]!.map(([lon = 0, lat = 0]) => `${Math.round(lon / SEEN_DEG)},${Math.round(lat / SEEN_DEG)}`))
    let born = now
    for (const k of keys) born = Math.min(born, seen.get(k) ?? now)
    for (const k of keys) seen.set(k, born)
    return reducedMotion() ? -1e6 : born
  }

  /** The streets and gardens among these buildings: on the map's ground, in the ground's detail, and for the road's own pavements. */
  const layStreets = (f: RiderLayerFrame, road: RoadClearance, footprints: readonly Footprint[]) => {
    const box = townBox(f)
    const near = (map && featuresNear(map, 'transportation', box)) ?? []
    const p = new THREE.Vector3()
    const kx = M_PER_DEG * Math.cos((f.rider.lat * Math.PI) / 180)
    const off = (lon: number, lat: number) => {
      local(lon, lat, 0, p)
      return road.distance(p.x, p.z)
    }
    const metres = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * M_PER_DEG)
    streetsNow = []
    for (const s of near) {
      const kind = streetKind(s.properties)
      if (!kind) continue
      const g = s.geometry
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
      for (const line of lines) {
        const [w, so, e, n] = bboxOf(line)
        if (w > box[2] || e < box[0] || so > box[3] || n < box[1]) continue
        for (const piece of clearOfRoad(line as [number, number][], off, metres)) streetsNow.push({ widthM: kind[0], paved: kind[1], line: piece })
      }
    }
    gardensNow = gardens(footprints)
    yardsNow = yards(footprints)
    townSide = builtUp(footprints, besideRoad)
    otherStreets = otherRoadsIn(box, road)
    otherFrom = { ...anchor! }
    const landHere = landNow && landAt(landNow, yardsNow)
    const green = VERGE_COLOR[countryAt(f.rider.lon, f.rider.lat, f.rider.ele)] ?? '#6f8a45'
    const verge = (lon: number, lat: number) => {
      if (!landHere) return null
      const l = landHere(lon, lat)
      return l === null ? FORECOURT_COLOR : l === 'water' ? null : l === 'rock' ? FORECOURT_COLOR : green
    }
    const last = points[points.length - 1]?.distM ?? 0
    const [behind, ahead] = [f.atM - f.dir * 300, f.atM + f.dir * 1000]
    const strips = verges(Math.max(0, Math.min(behind, ahead)), Math.min(last, Math.max(behind, ahead)), townSide, besideRoad, verge, off)
    journey.drawTown?.(townGround(streetsNow, gardensNow, strips))
    for (const g of grounds) g.coverChanged()
    surface.again()
  }

  /** The buildings within a few hundred metres of the road from a little behind to a good way ahead. */
  const growTown = (f: RiderLayerFrame, road: RoadClearance, known?: Footprint[]) => {
    if (!map) return
    growBridges(f)
    const found = known ?? footprintsIn(map, townBox(f))
    if (!found) {
      treesAgainAt = Math.min(treesAgainAt, performance.now() + RETRY_MS)
      return
    }
    townCount = found.length
    townUnfinished = unfinished(found)
    townAt = performance.now()
    layStreets(f, road, found)
    const m = map
    // a height of exactly 0 is what the map says before its terrain has loaded, unless the road really is at sea level
    const sea = nearSeaLevel(f)
    const built = buildTown(
      found,
      (lon, lat, ele) => local(lon, lat, ele),
      (lon, lat) => {
        const e = m.queryTerrainElevation([lon, lat])
        if (e === null || (e === 0 && !sea)) return null
        noteHeight(lon, lat, e)
        return e
      },
      (ring) => road.blocks(ring, ROAD_HALF_M + BUILDING_SET_BACK_M) || hungOver.some((c) => c.blocks(ring, TOWER_REACH_M)),
      { bornAt: firstSeen, offRoad: (x, z) => road.distance(x, z) },
    )
    for (const w of townWalls) {
      w.mesh.geometry.dispose()
      w.mesh.geometry = built.walls[w.facade]
    }
    townRoofs.geometry.dispose()
    townRoofs.geometry = built.roofs
    townFrom = { ...anchor! }
    if (built.missing > found.length * 0.25) treesAgainAt = Math.min(treesAgainAt, performance.now() + RETRY_MS)
  }

  // a base map tile has come in: once the burst is over, see whether it brought more buildings
  const onTile = (e: MapSourceDataEvent) => {
    if (!e.tile) return
    if (e.sourceId === 'openmaptiles') townCheckAt = Math.min(townCheckAt, performance.now() + TOWN_CHECK_MS)
    // and an elevation tile for the 3D ground: once the burst is over, see whether the ground moved under the scenery
    else if (e.sourceId === map?.getTerrain()?.source) groundCheckAt = Math.min(groundCheckAt, performance.now() + TOWN_CHECK_MS)
  }

  const layer: CustomLayerInterface = {
    id: ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      map = m
      m.on('sourcedata', onTile)
      renderer = new THREE.WebGLRenderer({
        canvas: m.getCanvas(),
        context: gl,
        antialias: true,
      })
      renderer.autoClear = false
      // drawn once a frame, when asked: the wardrobe's extra passes draw the scene again with the same shadows
      renderer.shadowMap.enabled = true
      renderer.shadowMap.autoUpdate = false
    },
    onRemove() {
      removed = true
      map?.off('sourcedata', onTile)
      catcher.dispose()
      for (const l of lifts) l.dispose()
      sun.shadow.dispose()
      clouds.dispose()
      for (const g of grounds) g.dispose()
      surface.dispose()
      for (const b of bridgesBuilt) b.dispose()
      riderExtras?.dispose()
      riderExtras = null
      for (const id of [...friendRigs.keys()]) dropFriend(id)
      silly3d?.dispose()
      silly3d = null
      packs3d?.dispose()
      packs3d = null
      statues3d?.dispose()
      statues3d = null
      moments.dispose()
      rider?.dispose()
      coach?.dispose()
      rider = coach = null
      coachFace?.dispose()
      // the rest of the scene: the trees and the town (their geometry, materials and the facades' textures)
      disposeTree(scene)
      trees.dispose()
      meadow.dispose()
      renderer?.dispose()
      renderer = null
      map = null
    },
    render(_gl, args) {
      if (!renderer || !frame) return
      const perf0 = performance.now()
      const now = performance.now()
      const dt = Math.min(0.1, (now - last) / 1000)
      shadowPace.frame(now, now - last, currentPace() === 'full')
      last = now
      const r = frame.rider
      const far = anchor ? Math.hypot((r.lon - anchor.lon) * M_PER_DEG * Math.cos((r.lat * Math.PI) / 180), (r.lat - anchor.lat) * M_PER_DEG) : Infinity
      // moved on when far from the rider, or when it was set before the ground under it had a height
      if (far > REBASE_M || (anchor && anchor.ele === 0 && r.ele !== 0)) {
        const was = anchor
        anchor = { lon: r.lon, lat: r.lat, ele: r.ele }
        treesAtM = -Infinity
        packs3d?.again()
        statues3d?.again()
        // the road the rider has ridden, which their trail follows, moves over with everything else
        if (was) {
          const move = (p: THREE.Vector3) => {
            const lat = was.lat - p.z / M_PER_DEG
            const lon = was.lon + p.x / (M_PER_DEG * Math.cos((was.lat * Math.PI) / 180))
            local(lon, lat, p.y + was.ele, p)
          }
          riderExtras?.rebase(move)
          birds.moved(move)
          for (const f of friendRigs.values()) f.extras?.rebase(move)
        }
      }
      // the terrain loads after the first frames, so the trees are grown again until they all have somewhere to stand
      if (now > groundCheckAt) {
        groundCheckAt = Infinity
        // set down again on the ground as it now is: the trees, and the buildings with them
        if (groundMoved()) {
          treesAtM = -Infinity
          packs3d?.again()
          statues3d?.again()
        }
      }
      if (Math.abs(frame.atM - treesAtM) > TREES_EVERY_M || now > treesAgainAt) growTrees(frame)
      else if (now > townCheckAt) {
        townCheckAt = Infinity
        checkTown(frame)
      }
      // what friends watching set off: the rider's hands and bike, then the props on the road and in the scene
      const list = frame.moments ?? []
      const momentsAt = Date.now()
      const still = reducedMotion()
      if (rider) place(rider, r, dt, { fish: moments.fish, motion: { gesture: riderGesture(list, momentsAt, frame.waveStyle ?? null), still } })
      moments.update({ list, now: momentsAt, dt, still, speedMps: r.speedMps, rider, coach, cadence: r.cadence })
      riderExtras?.drawMustache(mustacheDrawn(list, momentsAt, still))
      // the pet's trick or treat (Hogbucks), on the rider's own screen only
      const sillyIn = sillyNow()
      riderExtras?.setPetAct(sillyIn?.petAct ?? null)
      riderExtras?.update(dt, { speedMps: r.speedMps, effort: r.effort, gradePct: r.gradePct, moving: r.speedMps > 0.2, still: reducedMotion(), overFtp: overFtp.update(r.effort, now / 1000) })
      if (coach) {
        coach.root.visible = !!frame.coach
        if (frame.coach) place(coach, frame.coach, dt)
      }
      // friends riding at the same time, beside the rider
      const friendsHere = frame.friends ?? []
      syncFriends(friendsHere)
      for (const f of friendsHere) {
        const e = friendRigs.get(f.id)
        if (!e?.rig) continue
        e.rig.root.visible = true
        place(e.rig, f.placed, dt)
        e.extras?.update(dt, { speedMps: f.placed.speedMps, effort: f.placed.effort, gradePct: f.placed.gradePct, moving: f.placed.speedMps > 0.2, still })
      }
      const at = rider?.root.position ?? local(r.lon, r.lat, r.ele)
      for (const g of grounds) g.update(pointAt(points, frame.atM + frame.dir * g.level.aheadM), r.ele, local, at)
      if (treesFrom) for (const g of planted) local(treesFrom.lon, treesFrom.lat, treesFrom.ele, g.position)
      if (townFrom) for (const m of [...townWalls.map((w) => w.mesh), townRoofs]) local(townFrom.lon, townFrom.lat, townFrom.ele, m.position)
      if (bridgesFrom) local(bridgesFrom.lon, bridgesFrom.lat, bridgesFrom.ele, bridgeGroup.position)
      const a = anchor!
      const mc = MercatorCoordinate.fromLngLat([a.lon, a.lat])
      const s = mc.meterInMercatorCoordinateUnits()
      // heights go into the map's units as MapLibre's terrain does: at the latitude of the camera's centre, not
      // the anchor's. At the anchor's, 1,400 m of altitude with the anchor 600 m north or south of the camera came
      // out 15 cm off the drawn ground (more higher up), sinking the bikes and hiding the ground detail
      const up = map ? MercatorCoordinate.fromLngLat(map.getCenter()).meterInMercatorCoordinateUnits() : s
      const model = new THREE.Matrix4()
        .makeTranslation(mc.x, mc.y, a.ele * up)
        .scale(new THREE.Vector3(s, -s, up))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
      camera.projectionMatrix = new THREE.Matrix4().fromArray(Array.from(args.defaultProjectionData.mainMatrix)).multiply(model)
      renderer.resetState()
      // the camera in the scene: where the projection sends points at infinite depth from
      eye.set(0, 0, 1, 0).applyMatrix4(camera.projectionMatrix.clone().invert())
      const camAt = new THREE.Vector3(eye.x / eye.w, eye.y / eye.w, eye.z / eye.w)
      // the fog prank's banks turned to the camera
      moments.faceCamera(camAt)
      surface.update(frame.atM, frame.dir, r.ele, now, local, at, camAt)
      town.clock.value = now / 1000
      for (const g of grounds) {
        g.setEye(camAt)
        g.tick(now / 1000)
      }
      // the rider's own road packs: scenery only, nothing on the road, nothing physical
      const input = packsNow()
      const on = input && anyPack(input.packs) ? input : null
      lightUp(on?.packs ?? null)
      // a watchers' thunderstorm darkens everything on the road
      sky.intensity = skyLight * (1 - 0.45 * moments.dim)
      sun.intensity = sunLight * (1 - 0.6 * moments.dim)
      if (on && !packs3d) {
        packs3d = new RoadPacks3D(packsRoad)
        scene.add(packs3d.placed, packs3d.free)
      }
      if (packs3d) {
        packs3d.placed.visible = packs3d.free.visible = !!on
        if (on) {
          // one frame object, filled in again each frame
          const pf = packsFrame
          pf.packs = on.packs
          pf.names = on.names
          pf.bursts = on.bursts
          pf.rider.copy(at)
          pf.camAt.copy(camAt)
          pf.heading = r.heading
          pf.speedMps = r.speedMps
          pf.atM = frame.atM
          pf.dir = frame.dir
          pf.still = reducedMotion()
          pf.t = now / 1000
          packs3d.update(pf, setPacksDown)
          if (packsFrom) local(packsFrom.lon, packsFrom.lat, packsFrom.ele, packs3d.placed.position)
        } else packs3d.moon = false
      }
      // the shop's statues and named climbs beside the road (Hogbucks), set down as the road packs' bands are
      const course = sillyNow()?.course ?? null
      if (course && (course.statues.length > 0 || course.signs.length > 0) && !silly3d) {
        silly3d = new Silly3D(packsRoad)
        scene.add(silly3d.placed)
      }
      if (silly3d) {
        silly3d.placed.visible = !!course
        if (course) {
          silly3d.update(course, frame.atM, now / 1000, () => (sillyFrom = { ...anchor! }))
          if (sillyFrom) local(sillyFrom.lon, sillyFrom.lat, sillyFrom.ele, silly3d.placed.position)
        }
      }
      // the golden hog statue, once the Big Hog is big enough (read each frame: a plain getter)
      const statue = statueOn()
      if (statue && !statues3d) {
        statues3d = new GoldenStatues3D(packsRoad)
        scene.add(statues3d.placed)
      }
      if (statues3d) {
        statues3d.placed.visible = statue
        if (statue) {
          statues3d.update(frame.atM, frame.dir, now / 1000, setStatuesDown)
          if (statuesFrom) local(statuesFrom.lon, statuesFrom.lat, statuesFrom.ele, statues3d.placed.position)
        }
      }
      // on the moon: no trees, no town, none of the ground's green detail (the photos go grey in TileMap)
      const moon = !!packs3d?.moon && !!on
      for (const m of scenery) m.visible = !moon
      if (coachFace && coach?.root.visible && frame.coach) coachFace.update(now, frame.coach.cadence, camAt)
      coachTag = null
      if (coach?.root.visible && frame.coach && map) {
        coach.overHead(tagAt)
        tagClip.set(tagAt.x, tagAt.y, tagAt.z, 1).applyMatrix4(camera.projectionMatrix)
        // in front of the camera only (behind it, the projection would put them on screen mirrored)
        if (tagClip.w > 0) {
          const c = map.getCanvas()
          coachTag = { x: ((tagClip.x / tagClip.w + 1) / 2) * c.clientWidth, y: ((1 - tagClip.y / tagClip.w) / 2) * c.clientHeight }
        }
      }
      // each friend's name tag over their head, as the coach's is
      friendTags = []
      if (map && friendRigs.size > 0) {
        const c = map.getCanvas()
        for (const [id, e] of friendRigs) {
          if (!e.rig?.root.visible) continue
          e.rig.overHead(tagAt)
          tagClip.set(tagAt.x, tagAt.y, tagAt.z, 1).applyMatrix4(camera.projectionMatrix)
          if (tagClip.w > 0) friendTags.push({ id, x: ((tagClip.x / tagClip.w + 1) / 2) * c.clientWidth, y: ((1 - tagClip.y / tagClip.w) / 2) * c.clientHeight })
        }
      }
      // the rider on the canvas, for the sky's bottle, coins and peel to land on
      riderSpot = null
      // only while something's playing (a bottle or coins in the air, a peel on its way): nothing to aim at otherwise
      if (rider && map && list.length > 0) {
        const c = map.getCanvas()
        const px = (p: THREE.Vector3) => {
          spotClip.set(p.x, p.y, p.z, 1).applyMatrix4(camera.projectionMatrix)
          return spotClip.w > 0 ? { x: ((spotClip.x / spotClip.w + 1) / 2) * c.clientWidth, y: ((1 - spotClip.y / spotClip.w) / 2) * c.clientHeight } : null
        }
        const hands = px(rider.handWorld('r', spotAt))
        rider.bone('Head').getWorldPosition(spotAt)
        spotAt.y += 0.28
        const head = px(spotAt)
        const ahead = px(moments.follow.localToWorld(spotAt.set(PEEL_X, 0, moments.aheadZ)))
        if (hands && head && ahead) riderSpot = { hands, head, ahead }
      }
      // the sun and its shadows around the rider, on them, the scenery and the ground; and the sky they're under
      const shadowPx = dev.shadowPx ?? shadowPace.px
      const strength = shadowIn(lightFor) * (1 - moments.dim)
      sunShadow.update(shadowPx, strength, at, r.heading, sunAt)
      catcher.update(sun.castShadow && !moon, camAt)
      // the soft blob under each bike is most of its shadow without the sun's, and just the contact with it
      blobs(sun.castShadow ? 1 - 0.55 * strength : 1)
      clouds.update(renderer, cloudsIn(lightFor), { projection: camera.projectionMatrix, eye: camAt, sun: sunAt, dim: moments.dim, seconds: now / 1000, still })
      // drawing into the shadow map puts three's own idea of the canvas back after it, which nothing else sets here (the
      // map sizes its canvas): told each frame, without touching the canvas
      const canvas = renderer.domElement
      renderer.setViewport(0, 0, canvas.width, canvas.height)
      if (!still) wind += dt
      // under the snow pack the grass is under the snow, and the herds are in
      const snow = lightFor === 'snow'
      herds.group.visible = !snow
      for (const l of lifts) l.update(!snow, camAt, at)
      const o = anchor!
      groundK ??= Math.cos((o.lat * Math.PI) / 180)
      trees.update(camAt, wind, treesNearM(shadowPx), sky.color, sunAt)
      herds.update(wind)
      birds.update(at, r.heading, wind, dt)
      meadow.update(at, r.heading, [o.lon * M_PER_DEG * groundK, -o.lat * M_PER_DEG], camAt, wind, snow ? 0 : shadowPx >= 2048 ? 1 : shadowPx > 0 ? 0.55 : 0.3, countryAt(r.lon, r.lat, r.ele), camera.projectionMatrix)
      nature.updateMatrixWorld()
      const depth = depthRangeOf(map, renderer)
      trees.takePictures(renderer, depth)
      sunShadow.draw(renderer, scene, depth)
      if (!moon) renderer.render(groundScene, camera)
      setParticleViewport(renderer.getDrawingBufferSize(drawing).y)
      renderer.render(scene, camera)
      riderExtras?.drawPasses(renderer, scene, camera)
      if (import.meta.env.DEV) Object.assign(window, { __layerMs: Math.round(performance.now() - perf0) })
    },
  }

  return {
    layer,
    dev,
    id: ID,
    /** Where the coach's name tag goes, px from the map's top left, as of the last frame drawn; null when they're not in it. */
    coachTag: () => coachTag,
    /** Where each friend's name tag goes, px from the map's top left, as of the last frame drawn (those in front of the camera). */
    friendTags: (): readonly FriendTagPx[] => friendTags,
    /** Where the rider is on the map's canvas as of the last frame drawn (null before one, or behind the camera). */
    riderSpot: () => riderSpot,
    /** How thick the fog prank is, 0 to 1, as of the last frame drawn (the map's own sky fogs over with it). */
    fog: () => moments.fog,
    /**
     * How far the Hogfather's strides shake the ground, m, as of the last frame drawn: 0 under Reduce Motion and for every
     * other boar. The camera is the map's (TileMap's chase camera sets it), so it's for that to drop the eye by.
     */
    shake: () => moments.shake,
    /** The rider now wears `look` (a mustache drawn on mid-ride, or shaved off): only the extras change. */
    setLook(look: Look) {
      riderLook = look
      wearExtras()
    },
    /** Another coach rides in place of the one riding (a friend's coach swap, and its end): only the coach is built again. */
    swapCoach(kit: Kit, look?: Look, heads: { personaId: string; heads: readonly ToonHead[] } | null = null) {
      buildCoach(kit, look, heads)
    },
    set(f: RiderLayerFrame) {
      frame = f
    },
  }
}
