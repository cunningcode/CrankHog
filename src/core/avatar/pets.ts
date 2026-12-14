// The rider's pet with their avatar (Ray's call, December 2026: the placement
// mockup's default). Beside the standing avatar it's drawn at twice the road's
// pixel size, small walkers at the rider's left hand and wide ones (the dog,
// the ducks, the hatchling) on the grass in front of the bike, flyers in the
// sky over the bike; the goose gang's other two wait back in the scenery,
// hazed. Riding now, it follows on the road behind at the road's own size; on
// a crew podium it stands small at the rider's feet or over their shoulder.
// Head-only crops and the wave toast have no pet.
import { petSize, type PetLook } from '../wardrobe'
import { alpha, blue, green, pack, red } from '../pixel-road/color'
import { bez, layOver, Pen, type Vec } from '../pixel-road/extras/pen'
import { ART, C, CROC, DRAGON, ELDER, SHARK, dragon, tinyText, wing } from '../pixel-road/extras/shared'
import { beginAct, endAct, fitFlyer, fitPicture, markDragon, markPhoenix, petArt, petGrow, petWordY, type ActPlace, type PetAct } from '../pixel-road/extras/pet-acts'
import type { Art } from './art'

type PetId = Exclude<PetLook['kind'], 'none'>
interface DrawOpts {
  /** A dragon's or the phoenix's size (the road's is about 0.6 to 1.7). */
  s?: number
  /** Pixels per art pixel. */
  k: number
  /** No honking. */
  quiet: boolean
  /** Where the goose gang's other two go, hazed in the scenery behind. */
  gang?: { pen: Pen; x: number; y: number }
}

const PAL = {
  pigeon: { g: '#8a94a8', w: '#c9d1dc', n: '#3f8f86', o: C.orange, b: C.dark, f: '#c0604a', d: '#5b616b' },
  dog: { b: '#8b4a22', e: '#5e2f14', d: '#5e2f14', k: C.ink, t: C.red },
  crab: { w: C.white, k: C.ink, r: C.red, d: C.redD },
  goose: { w: C.white, s: C.shade, o: C.orange, k: C.ink },
  duck: { b: '#8a6a4a', d: '#5a3a1e', k: C.ink, o: C.orange },
  duckling: { y: '#f5d33a', k: C.ink, o: C.orange },
  drone: { g: '#8a94a8', k: C.dark, c: C.azure, r: C.red },
  ghost: { w: '#eef3fa', k: C.ink, o: '#5b616b' },
  ufo: { c: C.azure, w: C.white, s: '#c9ccd1', d: '#8a94a8', y: C.gold },
}
const F2 = (t: number, n = 2) => Math.floor(t / n) % 2
const UFO_GOLD = { ...PAL.ufo, y: C.gold }
const UFO_PALE = { ...PAL.ufo, y: '#fff3b0' }

/**
 * A dragon, its head marked for a hat (pixel-road/extras/pet-acts.ts), as big as its treats have made it and kept under
 * the picture's sky, moving back from the rider as it grows.
 */
function dragonAt(g: Pen, x: number, y: number, s: number, P: Parameters<typeof dragon>[4], t: number, o: Parameters<typeof dragon>[6]): void {
  const fit = fitFlyer(y, 15 * s, 5 * s, s * 0.9)
  const X = grownX(x, 12.3 * s * fit.size, fit.size)
  dragon(g, X, fit.y, s * fit.size, P, t, o)
  markDragon(X, fit.y, s * fit.size)
}

/** The phoenix, smaller and with a shorter trail than on the road. */
function phoenix(g: Pen, x: number, y: number, s0: number, t: number): void {
  const fit = fitFlyer(y, 18 * s0, 8 * s0, s0)
  const s = s0 * fit.size
  const cx = grownX(x, 5.4 * s, fit.size)
  const cy = fit.y
  const f = Math.sin(t * 0.55)
  const S = (x: number, y: number): Vec => [cx + x * s, cy + y * s]
  g.use('backfx')
  g.glow(cx, cy, 16 * s, '#ff9a3a', 0.25)
  for (let k = 0; k < 18; k++) {
    const age = (t * 1.2 + k * 1.7) % 22
    g.soft(cx - 6 * s - age * 1.8 * s, cy + 1 + Math.sin(age * 0.5 + k) * (1 + age * 0.12), age < 6 ? C.yellow : age < 13 ? '#ff9a3a' : C.red, 1 - age / 22)
  }
  g.use('back')
  wing(g, S(1, -1.6), S(-3, -0.8), 15 * s, f, '#e0383b', null, 1, { dth: -0.14, scallops: 4, feather: true })
  g.use('front')
  g.taper(bez(S(-4, 0.5), S(-10, 3 + f), S(-16, 2 - f), 10), C.red, 2.4 * s, 0.6)
  g.taper(bez(S(-4, 0), S(-11, -2 - f), S(-17, -3 + f), 10), C.orange, 2 * s, 0.6)
  g.ell(cx, cy, 4.8 * s, 2.3 * s, C.orange)
  g.disc(...S(5.4, -3), 1.9 * s, '#ff9a3a')
  g.poly([S(7, -3.4), S(9.4, -2.6), S(7, -2)], C.gold)
  wing(g, S(1.6, -1.4), S(-2.6, -0.4), 16 * s, f, '#ffb347', C.red, 1, { scallops: 4, feather: true })
  g.use('fx')
  g.dot(...S(6, -3.4), C.ink)
  markPhoenix(cx, cy, s)
}

/**
 * Where a grown flyer goes across, its head `head` px ahead of (x): beside the avatar and on a podium its head ends up
 * just past the rider's (HEAD_TO), its body behind them, as the mockup had it; riding now, it drops further back.
 */
let headTo: number | null = null
const grownX = (x: number, head: number, size: number): number => (size === 1 ? x : headTo === null ? x - (head / size) * 0.5 * (size - 1) : x + (headTo - head - x) * Math.min(1, (size - 1) / 3))
/** How far ahead of where it's placed each pet's head is, its art px at its starting size (pet-acts.ts HEADS). */
const HEAD_OFF: Partial<Record<PetId, number>> = { pigeon: 3, dog: 6.5, crab: 0.5, goose: 4, geese: 4, ducks: 2, drone: 0.5, ghost: 0.5, ufo: 0.5, shark: 5.5, croc: 8, hatchling: 12.3 }
/** Where a grown flyer's head ends up in each place (null: further back). */
const HEAD_TO: Record<PetPlace, number | null> = { avatar: 100, podium: 124, riding: null }

/** Each pet at (x, y): a walker's feet, a flyer's middle. */
const DRAW: Record<PetId, (g: Pen, x: number, y: number, t: number, o: DrawOpts) => void> = {
  pigeon: (g, x, y, t, o) => petArt(g.use('front'), ART.pigeon[F2(t)]!, PAL.pigeon, x, y - [0, 1, 0, 0][t % 4]! * o.k, 4, 6, o.k),
  dog: (g, x, y, t, o) => petArt(g.use('front'), ART.dog[t % 2]!, PAL.dog, x, y, 8, 5, o.k),
  crab: (g, x, y, t, o) => petArt(g.use('front'), ART.crab[t % 2]!, PAL.crab, x + Math.round(Math.sin(t * 0.3) * 2), y, 4, 6, o.k),
  goose(g, x, y, t, o) {
    petArt(g.use('front'), ART.goose[F2(t)]!, PAL.goose, x, y, 7, 10, o.k)
    if (!o.quiet && t > 0 && t % 30 < 8) tinyText(g, 'HONK', x - 8, petWordY(g, y - 11 * o.k * petGrow() - 8), C.white)
  },
  ducks(g, x, y, t, o) {
    petArt(g.use('front'), ART.duck[F2(t)]!, PAL.duck, x, y, 4, 6, o.k)
    for (let i = 0; i < 2; i++) petArt(g, ART.duckling[(F2(t) + i) % 2]!, PAL.duckling, x - (8 + i * 6) * o.k * petGrow(), y, 2, 4, o.k, false)
  },
  drone(g, x, y, t, o) {
    const b = Math.round(Math.sin(t * 0.5) * 1.5)
    petArt(g.use('front'), ART.drone[t % 2]!, PAL.drone, x, y + b, 5, 3, o.k)
    if (t > 0 && t % 40 < 2) g.use('fx').glow(x, y + b, 8 * o.k, C.white, 0.9)
  },
  ghost(g, x, y, t, o) {
    const b = Math.round(Math.sin(t * 0.4) * 2)
    petArt(g.use('front'), ART.ghost[F2(t, 3)]!, PAL.ghost, x, y + b, 5, 7, o.k)
    g.use('backfx').glow(x, y - 4 * o.k + b, 8 * o.k, '#bfe9ff', 0.25)
  },
  hatchling(g, x, y, t, o) {
    const s = (o.s ?? 0.6) * fitFlyer(y, 21 * (o.s ?? 0.6), 0, (o.s ?? 0.6) * 0.9, true).size
    const hop = ([0, 1, 2, 2, 1, 0, 0, 0][t % 8]! * s) / 0.6
    dragon(g, x, y - 5.3 * s - hop, s, DRAGON, t, { walk: true, shell: true, wingK: 0.5, speed: 1.6 })
    markDragon(x, y - 5.3 * s - hop, s)
  },
  ufo(g, x, y, t, o) {
    const b = Math.round(Math.sin(t * 0.4) * 1.5)
    petArt(g.use('front'), ART.ufo, Math.floor(t / 13) % 2 ? UFO_GOLD : UFO_PALE, x, y + b, 6, 4, o.k)
  },
  drake: (g, x, y, t, o) => dragonAt(g, x, y + Math.round(Math.sin(t * 0.3) * 1.5), o.s ?? 0.5, DRAGON, t, { speed: 0.9 }),
  geese(g, x, y, t, o) {
    // fitted first, so the two behind the lead are spaced for the size it's drawn at, from the highest of the three (the
    // other two stand up to 3 px higher, with no hat or crown over them)
    fitPicture(ART.goose[0]!, y - 3, 10, o.k)
    if (o.gang) {
      const far = o.gang
      far.pen.use('back')
      ;[
        [far.x, far.y],
        [far.x - 11, far.y + 1],
      ].forEach(([gx, gy], i) => far.pen.art(ART.goose[(F2(t) + i) % 2]!, PAL.goose, gx!, gy!, 7, 10))
    } else
      [
        [x - 9 * o.k * petGrow(), y - 3],
        [x + 8 * o.k * petGrow(), y - 2],
      ].forEach(([gx, gy], i) => petArt(g.use('front'), ART.goose[(F2(t) + i + 1) % 2]!, PAL.goose, gx!, gy!, 7, 10, o.k, false))
    // the lead goose wears the hat
    petArt(g.use('front'), ART.goose[F2(t)]!, PAL.goose, x, y, 7, 10, o.k)
    if (!o.quiet && t > 0 && t % 24 < 7) tinyText(g, 'HONK', x - 8, petWordY(g, y - 11 * o.k * petGrow() - 8), C.white)
  },
  dragon: (g, x, y, t, o) => dragonAt(g, x, y + Math.round(Math.sin(t * 0.25) * 2), o.s ?? 0.75, DRAGON, t, { speed: 0.5 }),
  elder: (g, x, y, t, o) => dragonAt(g, x, y + Math.round(Math.sin(t * 0.2) * 2), o.s ?? 1.05, ELDER, t, { speed: 0.35 }),
  phoenix: (g, x, y, t, o) => phoenix(g, x, y + Math.round(Math.sin(t * 0.3) * 2), o.s ?? 0.7, t),
  shark: (g, x, y, t, o) => petArt(g.use('front'), ART.shark[F2(t)]!, SHARK, x, y, 9, 11, o.k),
  croc: (g, x, y, t, o) => petArt(g.use('front'), ART.croc[t % 2]!, CROC, x, y + Math.round(Math.sin(t * 0.35) * 1.5), 14, 5, o.k),
}

/** [x, y, size, pixels per art pixel] in the avatar's 120 px picture (the feet on row 113, the rider at x 80, the bike to their left). */
type Spot = readonly [number, number, number, number]
const BESIDE: Record<PetId, Spot> = {
  pigeon: [107, 113, 0, 2],
  crab: [107, 113, 0, 2],
  goose: [106, 113, 0, 2],
  dog: [44, 116, 0, 2],
  ducks: [62, 116, 0, 2],
  hatchling: [40, 116, 1.0, 1],
  geese: [106, 113, 0, 2],
  drone: [106, 36, 0, 2],
  ghost: [107, 94, 0, 2],
  ufo: [100, 13, 0, 2],
  drake: [30, 46, 0.85, 1],
  dragon: [34, 30, 1.1, 1],
  elder: [38, 36, 1.45, 1],
  phoenix: [32, 26, 1.0, 1],
  shark: [46, 116, 0, 2],
  croc: [40, 22, 0, 1],
}
/** Where the goose gang's other two stand, back in the scenery. */
const GANG = { x: 98, y: 99 }
/** Riding now (64 px, the road's sprite at x 30 on row 56): behind on the road, or up over it, at the road's size. */
const RIDING: Partial<Record<PetId, Spot>> = {
  drone: [12, 18, 0, 1],
  ghost: [10, 34, 0, 1],
  ufo: [14, 9, 0, 1],
  drake: [11, 30, 0.4, 1],
  dragon: [14, 16, 0.42, 1],
  elder: [18, 16, 0.55, 1],
  phoenix: [13, 15, 0.42, 1],
  croc: [14, 14, 0, 1],
  ducks: [16, 56, 0, 1],
  geese: [16, 56, 0, 1],
}
const RIDING_GROUND: Spot = [10, 56, 0.4, 1]
/** On a podium (the figure's picture widened to PODIUM_W): at the feet, or over the shoulder. */
const PODIUM: Partial<Record<PetId, Spot>> = {
  dog: [114, 113, 0, 2],
  ducks: [126, 113, 0, 2],
  hatchling: [112, 113, 0.9, 1],
  geese: [112, 113, 0, 2],
  drone: [110, 44, 0, 2],
  ghost: [110, 84, 0, 2],
  ufo: [106, 22, 0, 2],
  drake: [108, 62, 0.55, 1],
  dragon: [106, 42, 0.6, 1],
  elder: [104, 40, 0.72, 1],
  phoenix: [108, 40, 0.6, 1],
  shark: [116, 113, 0, 2],
  croc: [106, 40, 0, 1],
}
const PODIUM_FEET: Spot = [108, 113, 0, 2]
/** The podium's picture: the avatar's, widened on the right for the pet. */
export const PODIUM_W = 144
/** What a podium shows of it: the whole figure, and the pet beside it. */
export const PODIUM_CROP = { x: 50, y: 13, w: PODIUM_W - 50, h: 104 } as const

export type PetPlace = 'avatar' | 'riding' | 'podium'

export interface PetLayers {
  pen: Pen
  /** The goose gang's other two, back in the scenery (the avatar only). */
  far: Pen | null
}

/** Where the rider's hand is in each place, for a stick or a treat tossed to the pet: beside the avatar, riding now. */
const HAND: Record<'avatar' | 'riding', readonly [number, number]> = { avatar: [86, 76], riding: [38, 36] }
/**
 * How high a pet grown by treats may reach in each place and where its ground is, the picture's px: under the banner a
 * full pet's words go on (the avatar's top 14 rows), and off the picture's top edge otherwise.
 */
const ROOM: Record<PetPlace, { sky: number; ground: number; most?: number }> = {
  avatar: { sky: 14, ground: 113 },
  riding: { sky: 2, ground: 56 },
  // the podium shows the figure and a little beside it (PODIUM_CROP): a full pet's back half would be cut off past this
  podium: { sky: 14, ground: 113, most: 2.2 },
}
const PROCEDURAL: ReadonlySet<string> = new Set(['hatchling', 'drake', 'dragon', 'elder', 'phoenix'])

/**
 * The pet drawn for a place in a picture `w` × `h`, at animation tick `t` (about nine a second); null for none. Its hat
 * from the shop goes on wherever it's drawn; a trick or a treat (`act`, pixel-road/extras/pet-acts.ts) plays beside the
 * avatar and riding now, never on a podium. `still`: Reduce Motion.
 */
export function petLayers(pet: PetLook, place: PetPlace, t: number, w: number, h: number, act: PetAct | null = null, still = false): PetLayers | null {
  // (a pet grown by treats, pet.fed, is bigger and smoothed, flyers under the place's sky: lay it behind the rider)
  if (pet.kind === 'none') return null
  const id = pet.kind
  const spot = place === 'avatar' ? BESIDE[id] : place === 'riding' ? (RIDING[id] ?? RIDING_GROUND) : (PODIUM[id] ?? PODIUM_FEET)
  const pen = penFor(`${place}:${w}x${h}`, w, h)
  const far = place === 'avatar' && id === 'geese' ? penFor(`${place}:${w}x${h}:far`, w, h) : null
  const [x0, y, s, k] = spot
  // grown by treats, it moves in behind the rider, its head ending up just past theirs (the dragons and the phoenix
  // place themselves, dragonAt and phoenix)
  const size = Math.min(ROOM[place].most ?? Infinity, petSize(pet.fed ?? 0))
  headTo = HEAD_TO[place]
  const x = headTo === null || size === 1 || !(id in HEAD_OFF) ? x0 : x0 + (headTo - HEAD_OFF[id]! * (k || 1) * size - x0) * Math.min(1, (size - 1) / 3)
  const playing = place === 'podium' ? null : act
  const at: ActPlace = { k: k || 1, away: place === 'riding' || x < 80 ? -1 : 1, back: place === 'riding' ? 10 : 14, hand: HAND[place === 'riding' ? 'riding' : 'avatar'], still, ...ROOM[place] }
  beginAct(pen, playing, id, at, PROCEDURAL.has(id), pet.fed ?? 0, pet.hat)
  DRAW[id](pen, x, y, Math.max(0, Math.floor(t)), { s: s || undefined, k, quiet: place !== 'avatar', gang: far ? { pen: far, ...GANG } : undefined })
  endAct(pen, playing, id, pet.hat, at)
  pen.outline()
  far?.outline()
  return { pen, far }
}

/**
 * One pet on its own (the crew's banner, core/crew-race/banner-pets.ts), at the avatar's size: its feet (a flyer: its
 * middle) at (x, y) in a picture `w` × `h`, facing right, as big as its treats have made it and kept between `room`'s
 * sky and ground, its hat and crown on, doing `act` or nothing. One pen is shared by every pet drawn this way: lay it
 * over the picture before drawing the next.
 */
export function petAlone(pet: PetLook, x: number, y: number, t: number, w: number, h: number, act: PetAct | null, still: boolean, room: { sky: number; ground: number }): Pen | null {
  if (pet.kind === 'none') return null
  const id = pet.kind
  const [, , s, k] = BESIDE[id]
  const pen = penFor(`alone:${w}x${h}`, w, h)
  headTo = null
  const at: ActPlace = { k: k || 1, away: -1, back: 14, hand: [x + 24, y - 40], still, ...room }
  beginAct(pen, act, id, at, PROCEDURAL.has(id), pet.fed ?? 0, pet.hat)
  DRAW[id](pen, x, y, Math.max(0, Math.floor(t)), { s: s || undefined, k: k || 1, quiet: true })
  endAct(pen, act, id, pet.hat, at)
  pen.outline()
  return pen
}

/** One pen per picture a pet goes in, cleared and drawn again each frame (a podium redraws every 80 ms). */
const pens = new Map<string, Pen>()
function penFor(key: string, w: number, h: number): Pen {
  let pen = pens.get(key)
  if (!pen) {
    pen = new Pen({ x0: 0, x1: w, y0: 0, y1: h })
    pens.set(key, pen)
  }
  pen.reset()
  pen.world()
  return pen
}

/** Lays a pet's layers over a picture: in front of everything there. */
export function layPet(art: Art, pen: Pen): void {
  for (const l of ['pet', 'petfx', 'back', 'front', 'backfx', 'fx'] as const) layOver(art.px, art.w, art.h, pen, l, 0, 0)
}

/**
 * Puts a pet into a see-through picture only where it's empty (behind a figure with nothing round it, on a podium),
 * keeping its glows see-through there rather than blending them with nothing.
 */
export function layPetBehind(art: Art, pen: Pen): void {
  const { back, front, backfx, fx, pet, petfx } = pen.layers
  for (let y = 0; y < Math.min(art.h, pen.h); y++)
    for (let x = 0; x < Math.min(art.w, pen.w); x++) {
      const i = y * art.w + x
      if (alpha(art.px[i]!)) continue
      const j = y * pen.w + x
      const v = front[j] || back[j] || pet[j] || fx[j] || backfx[j] || petfx[j] || 0
      if (v) art.px[i] = v
    }
}

const HAZE = { day: [175, 214, 240], night: [36, 54, 94] } as const
/** Lays the far geese into the scenery, hazed toward the sky's colour so they read as further off. */
export function layHazed(art: Art, pen: Pen, night: number): void {
  const [hr, hg, hb] = night >= 0.5 ? HAZE.night : HAZE.day
  const k = 0.42
  for (const l of ['back', 'front'] as const) {
    const src = pen.layers[l]
    for (let i = 0; i < src.length && i < art.px.length; i++) {
      const p = src[i]!
      if (!alpha(p)) continue
      const r = red(p) + (hr - red(p)) * k
      const g = green(p) + (hg - green(p)) * k
      const b = blue(p) + (hb - blue(p)) * k
      art.px[i] = pack(Math.round(r), Math.round(g), Math.round(b)) >>> 0
    }
  }
}
