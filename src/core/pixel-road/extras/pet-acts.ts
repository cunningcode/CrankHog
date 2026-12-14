// The Hogbucks shop's pet things in pixels (core/hogbucks/shop.ts, the pets
// shelf): a hat on the pet's head, and what it does for a treat or as a trick,
// on the Pixel Road and beside the avatar alike.
//
// Each pet's drawing marks where its head is (`petArt` for the pixel-art ones,
// `markHead` for the dragons and the phoenix), in the pen's own coordinates as
// they'd be with no trick going on; the hat and anything held in the mouth are
// drawn there through the same pen, so they go wherever the trick takes the
// pet. A trick moves what's drawn in the world (`Pen.offX`, `offY`), turns the
// pixel art round (`Pen.turned`), and for a flip draws it upside down in its own
// box. Nothing moves under Reduce Motion: a howl and a treat leave a still
// picture (the word, the biscuit), a flip and a fetch nothing. Nothing blinks:
// sparkles come one at a time and stay.
import { CROWN_ART, CROWN_K, petFull, petSize, type PetHatKind, type PetKind } from '../../wardrobe'
import type { Pen, Vec } from './pen'
import { ART, C, tinyText, tinyWidth } from './shared'

/**
 * What a pet does: a trick (bought once: core/hogbucks/shop.ts `pet-tricks`), a treat (one at a time, `pet-treat`), or a
 * treat a friend watching tossed it (`toss`, core/hogbucks/moments.ts `treat`).
 */
export type PetActKind = 'flip' | 'fetch' | 'howl' | 'treat' | 'toss'
/** A pet doing something, `s` seconds in. */
export interface PetAct {
  kind: PetActKind
  s: number
}
/** How long each takes, s. */
export const PET_ACT_S: Readonly<Record<PetActKind, number>> = { flip: 1.6, fetch: 4.4, howl: 2.6, treat: 3.2, toss: 4.5 }

/**
 * A tossed treat's beats, s (Ray: "make sure the animation for it is funny"): the biscuit falls from the watcher's cloud
 * (the sky draws it until `catch`); the pet leaps comically high to meet it and catches it at the top of the leap
 * (CHOMP); lands; swells like a balloon well past its new size, wobbling and floating a little off the ground; BURPs
 * with a puff and goes down at once to its new size, one treat bigger (a full one's crown on from then); sparkles.
 */
export const TOSS = { leap: 0.55, catch: 1.0, land: 1.45, swell: 1.6, burp: 3.05, settle: 3.3, sparkle: 3.4 } as const
/** How far past its size a tossed treat swells the pet, at the most (never past the place's sky: fitFlyer caps it). */
export const TOSS_SWELL = 0.8

/**
 * How swollen a pet is `s` into a toss, times its size: 1 until the swell, up to 1 + TOSS_SWELL with a wobble, then
 * straight back down at the burp.
 */
export function tossSwell(s: number): number {
  if (s <= TOSS.swell || s >= TOSS.settle) return 1
  if (s >= TOSS.burp) return 1 + TOSS_SWELL * (1 - (s - TOSS.burp) / (TOSS.settle - TOSS.burp)) ** 2
  const u = (s - TOSS.swell) / (TOSS.burp - TOSS.swell)
  // filling up, with a wobble that grows with it (a slow one: nothing on the road blinks)
  return 1 + TOSS_SWELL * u * u * (3 - 2 * u) + 0.05 * u * Math.sin((s - TOSS.swell) * 9)
}

/** The treats a pet `s` into a toss shows: the count before this treat until the burp, then the new one. */
export const tossFed = (fed: number, s: number): number => (s < TOSS.burp ? Math.max(0, fed - 1) : fed)
/** The tricks, in the order they take turns: a backflip, fetch, a victory howl. */
export const TRICKS: readonly PetActKind[] = ['flip', 'fetch', 'howl']

/** The pets that fly: a flip is a loop, and a fetch is caught in the air. */
const FLYERS: ReadonlySet<PetKind> = new Set<PetKind>(['drone', 'ghost', 'ufo', 'drake', 'dragon', 'elder', 'phoenix', 'croc'])
export const petFlies = (kind: PetKind): boolean => FLYERS.has(kind)

// ---- hats ----

/** Each hat in pixels, standing on the head: a tiny cycling helmet, a crown, a party hat, a top hat. Never pink. */
export const PET_HAT_ART: Readonly<Record<PetHatKind, { rows: readonly string[]; pal: Readonly<Record<string, string>> }>> = {
  helmet: { rows: ['.www.', 'wbbww', 'wwwwk'], pal: { w: C.white, b: C.blue, k: C.dark } },
  crown: { rows: ['y.y.y', 'yyyyy', 'yrybr'], pal: { y: C.gold, r: C.red, b: C.azure } },
  party: { rows: ['..w..', '..b..', '.byb.', '.yby.', 'bybyb'], pal: { w: C.white, b: C.blue, y: C.yellow } },
  top: { rows: ['.kkk.', '.kkk.', '.rrr.', 'kkkkk'], pal: { k: C.ink, r: C.red } },
}

/**
 * Where each pixel-art pet's head is in its picture: the column its hat stands in the middle of, and the row the top of
 * the head is on (a frame each; the pigeon's head bobs).
 */
const HEADS = new Map<readonly string[], Vec>([
  [ART.pigeon[0]!, [7, 0]],
  [ART.pigeon[1]!, [7, 1]],
  [ART.pigeonFly[0]!, [7, 1]],
  [ART.pigeonFly[1]!, [7, 0]],
  [ART.dog[0]!, [14.5, 1]],
  [ART.dog[1]!, [14.5, 1]],
  [ART.goose[0]!, [11, 0]],
  [ART.goose[1]!, [11, 0]],
  [ART.duck[0]!, [6, 0]],
  [ART.duck[1]!, [6, 1]],
  [ART.crab[0]!, [4.5, 3]],
  [ART.crab[1]!, [4.5, 3]],
  [ART.drone[0]!, [5.5, 1]],
  [ART.drone[1]!, [5.5, 1]],
  [ART.ghost[0]!, [5.5, 0]],
  [ART.ghost[1]!, [5.5, 0]],
  [ART.ufo, [6.5, 0]],
  [ART.shark[0]!, [14.5, 3]],
  [ART.shark[1]!, [14.5, 3]],
  [ART.croc[0]!, [22, 1]],
  [ART.croc[1]!, [22, 1]],
])

/** Where a pixel-art pet's hat stands in its picture (column, row), or null for one with no head to wear it on. */
export const petHeadIn = (rows: readonly string[]): Vec | null => HEADS.get(rows) ?? null

/** The head of the pet drawn last, as it would be with no trick going on (pen coordinates), its feet, and its size. */
export const PET_MARK = { on: false, hx: 0, hy: 0, fx: 0, fy: 0, k: 1, upside: false, turned: false }

/** Draws a flip upside down in its own box (set round the pet by `beginAct`). */
let upside = false

// ---- growing (core/wardrobe/pet-growth.ts) ----

/**
 * How big the pet being drawn is, times its starting size (pet-growth.ts `petSize`), whether it's full (the crown), and
 * whether it flies: set round the pet by `beginAct`, back to 1 by `endAct`. A grown pet is drawn behind the rider
 * (`Pen.behind`), and a flyer is kept between the sky and the ground of the place it's drawn in (`fitFlyer`).
 */
const GROW = { size: 1, full: false, flyer: false, sky: -Infinity, ground: Infinity, hatRows: 0, pen: null as Pen | null, fitted: false }

/**
 * How far a grown pet's tricks reach, times a starting-size pet's: gently more as it grows (a full pet's backflip about
 * twice as high, not four times), so a trick never clears the whole picture.
 */
export const trickScale = (size: number): number => (size <= 1 ? size : 1 + (size - 1) * 0.35)

/** How big the pet being drawn is now (1 at its starting size): the dragons and the phoenix take their size times this. */
export const petGrow = (): number => GROW.size

/** What stands on a grown pet's head, in its hat's art px at its starting size: its hat, and a full one's crown on top. */
const onTop = (): number => GROW.hatRows + (GROW.full ? CROWN_ART.rows.length * CROWN_K + 1 : 0)

/**
 * A pet grown by treats, fitted under the place's sky (and a flyer over its ground): `up` and `down` are how far it
 * reaches above and below (x, y) at its starting size, in the pen's px, and `k` its hat's art px then. A flyer grows
 * about (x, y) and moves down from the sky or up off the ground as it has to; a walker (`walks`) keeps its feet where
 * they are. Neither grows more than the room allows, its hat and crown included, nor ever less than it started. Says
 * its size now (times its starting size, `petGrow` from then on) and where (x, y) goes.
 */
export function fitFlyer(y: number, up: number, down: number, k = 1, walks = false): { size: number; y: number } {
  let size = GROW.size
  if (size === 1 || !Number.isFinite(GROW.sky) || !Number.isFinite(GROW.ground)) return { size, y }
  const above = up + onTop() * k
  const room = walks ? y - GROW.sky : GROW.ground - GROW.sky
  if ((above + (walks ? 0 : down)) * size > room) size = Math.max(1, room / (above + (walks ? 0 : down)))
  GROW.size = size
  const at = walks ? y : Math.max(Math.min(y, GROW.ground - down * size), Math.min(GROW.sky + above * size, GROW.ground - down * size))
  // a trick or a toss lifting it this frame (a leap, a flip, a swell floating it up) goes no higher than the sky
  // either, its hat and crown and all
  const pen = GROW.pen
  if (pen) {
    pen.offY = Math.max(pen.offY, Math.min(0, GROW.sky - (at - above * size)))
    POSE.dy = pen.offY
  }
  return { size, y: at }
}
const reversed = new WeakMap<readonly string[], readonly string[]>()
const upsideDown = (rows: readonly string[]): readonly string[] => {
  let r = reversed.get(rows)
  if (!r) {
    r = [...rows].reverse()
    reversed.set(rows, r)
  }
  return r
}

/**
 * Draws a pixel-art pet (or one of its followers, `mark` false) and marks where its head is, upside down in its own box
 * while it flips. Its feet are at (x, y), the picture's (ax, ay).
 */
/**
 * A grown pet's size fitted under the place's sky from one of its pictures (`rows`, anchored at `ay`, `k` px each), once
 * per pet: the first picture drawn does it, or a drawer that spaces several by the pet's size asks first. Says where
 * that picture goes up or down.
 */
export function fitPicture(rows: readonly string[], y: number, ay: number, k = 1): number {
  if (GROW.size === 1 || GROW.fitted) return y
  GROW.fitted = true
  return fitFlyer(y, ay * k, (rows.length - ay) * k, k, !GROW.flyer).y
}

export function petArt(g: Pen, rows: readonly string[], pal: Readonly<Record<string, string>>, x: number, y: number, ax: number, ay: number, k = 1, mark = true): void {
  // grown by treats: bigger and smoothed, kept under the sky; the first picture drawn sets it for the rest, whichever
  // it is
  y = fitPicture(rows, y, ay, k)
  const grown = GROW.size !== 1
  k *= GROW.size
  g.art(upside ? upsideDown(rows) : rows, pal, x, y, ax, ay, false, k, grown)
  if (!mark) return
  const head = HEADS.get(rows)
  if (!head) return
  const turned = g.turned
  let hy = y + (head[1] - ay) * k
  // upside down, the head is at the foot of the same box
  if (upside) hy = 2 * (y - ay * k) + rows.length * k - hy
  setMark(x + (turned ? -1 : 1) * (head[0] - ax) * k, hy, x, y, k, upside, turned)
}

/** Marks the head of a dragon drawn at (cx, cy) at size `s` (shared.ts `dragon`): its crown between the horns. */
export function markDragon(cx: number, cy: number, s: number): void {
  setMark(cx + 12.3 * s, cy - 9.1 * s, cx, cy + 4.8 * s, Math.max(1, Math.round(s * 0.9)), false, false)
}

/** Marks the phoenix's head (drawn at (cx, cy), size `s`), under its crest. */
export function markPhoenix(cx: number, cy: number, s: number): void {
  setMark(cx + 5.4 * s, cy - 4.9 * s, cx, cy + 2.3 * s, Math.max(1, Math.round(s)), false, false)
}

function setMark(hx: number, hy: number, fx: number, fy: number, k: number, up: boolean, turned: boolean): void {
  PET_MARK.on = true
  PET_MARK.hx = hx
  PET_MARK.hy = hy
  PET_MARK.fx = fx
  PET_MARK.fy = fy
  PET_MARK.k = k
  PET_MARK.upside = up
  PET_MARK.turned = turned
}

/**
 * A hat on the marked head: standing on it, or hanging under it upside down. `lift` puts it that many of its own rows
 * higher (the crown over a hat); `k` is its size in the pet's px. Smoothed when the pet has grown.
 */
function onHead(g: Pen, a: { rows: readonly string[]; pal: Readonly<Record<string, string>> }, k: number, lift: number, smooth: boolean): void {
  const ax = Math.floor(a.rows[0]!.length / 2)
  g.use('front')
  if (PET_MARK.upside) g.art(upsideDown(a.rows), a.pal, PET_MARK.hx, PET_MARK.hy + lift, ax, 0, false, k, smooth)
  else g.art(a.rows, a.pal, PET_MARK.hx, PET_MARK.hy - lift, ax, a.rows.length, false, k, smooth)
}

/** A hat on the marked head: standing on it, or hanging under it upside down. */
export function drawPetHat(g: Pen, hat: PetHatKind): void {
  if (!PET_MARK.on) return
  onHead(g, PET_HAT_ART[hat], PET_MARK.k, 0, GROW.size !== 1)
}

/** A full pet's crown (pet-growth.ts), on its head, or on top of its hat. Always smoothed. */
export function drawPetCrown(g: Pen, hat: PetHatKind | undefined): void {
  if (!PET_MARK.on) return
  const lift = hat ? PET_HAT_ART[hat].rows.length * PET_MARK.k : 0
  onHead(g, CROWN_ART, PET_MARK.k * CROWN_K, lift, true)
}

// ---- tricks and treats ----

/** Where a pet does its tricks: the place's pixel size, which way is away from the rider, how far it fetches, the rider's hand. */
export interface ActPlace {
  k: number
  /** Away from the rider along the ground: behind on the road (-1), out to the side beside the avatar. */
  away: 1 | -1
  /** How far a fetch goes, art px at the road's size. */
  back: number
  /** Where a stick or a treat comes from, pen coordinates. */
  hand: Vec
  /** Reduce Motion. */
  still: boolean
  /** How high a grown flyer may reach and where the ground is, pen coordinates (left out: anywhere). */
  sky?: number
  ground?: number
  /** The most a pet grows here, times its starting size (a podium's narrow crop); left out, as big as its treats make it. */
  most?: number
}

/** What the trick is doing to the pet this frame (one object, filled in again each frame). */
const POSE = { dx: 0, dy: 0, upside: false, turned: false, mouth: false }

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
const clamp01 = (u: number): number => Math.max(0, Math.min(1, u))
const hop = (s: number, from: number, len: number, h: number): number => (s > from && s < from + len ? h * Math.sin((Math.PI * (s - from)) / len) : 0)

/** The fetch's moments for a walker and for a flyer: away, the stick in its mouth, back, done. */
const FETCH = {
  walk: { land: 0.7, go: [0.7, 1.7], pick: 1.85, back: [2.0, 3.0], drop: 4.1 },
  fly: { land: 0.7, go: [0.2, 0.7], pick: 0.7, back: [0.9, 1.9], drop: 4.1 },
} as const

function poseOf(act: PetAct | null, kind: PetKind, p: ActPlace): void {
  POSE.dx = 0
  POSE.dy = 0
  POSE.upside = false
  POSE.turned = false
  POSE.mouth = false
  if (!act || p.still) return
  const { s } = act
  // a grown pet's tricks are bigger, gently (trickScale)
  const k = p.k * trickScale(GROW.size)
  const flyer = FLYERS.has(kind)
  if (act.kind === 'flip') {
    const u = clamp01(s / PET_ACT_S.flip)
    if (flyer) {
      // a loop: forward and up, over the top upside down, and back down where it started
      const th = u * Math.PI * 2
      POSE.dx = -p.away * 7 * Math.sin(th) * k
      POSE.dy = -7 * (1 - Math.cos(th)) * k
      POSE.upside = th > Math.PI * 0.65 && th < Math.PI * 1.35
    } else {
      // up, over and down: upside down at the top
      POSE.dy = -14 * Math.sin(Math.PI * u) * k
      POSE.upside = u > 0.32 && u < 0.68
    }
  } else if (act.kind === 'fetch') {
    const f = flyer ? FETCH.fly : FETCH.walk
    const out = ease((s - f.go[0]) / (f.go[1] - f.go[0])) - ease((s - f.back[0]) / (f.back[1] - f.back[0]))
    POSE.dx = p.away * p.back * k * out
    // pixel art faces right: it turns to face the way it's going
    if (s > f.go[0] && s < f.go[1]) POSE.turned = p.away < 0
    else if (s > f.back[0] && s < f.back[1]) POSE.turned = p.away > 0
    POSE.mouth = s >= f.pick && s < f.drop
    POSE.dy = -hop(s, 3.2, 0.35, 2) * k
  } else if (act.kind === 'howl') POSE.dy = -hop(s, 0, 0.3, 3) * k
  else if (act.kind === 'toss') {
    // up to meet the biscuit, comically high for a walker (never as high as it is grown: the sky stays the sky), then
    // floating up off the ground as it swells, and a little bounce as it lands again after the burp
    const leap = (flyer ? 12 : 26) * p.k * trickScale(GROW.size)
    const float = 8 * p.k * Math.max(0, tossSwell(s) - 1) / TOSS_SWELL
    POSE.dy = -(hop(s, TOSS.leap, TOSS.land - TOSS.leap, leap) + float + hop(s, TOSS.settle, 0.3, 2 * p.k))
    POSE.dx = s > TOSS.swell && s < TOSS.burp ? Math.sin((s - TOSS.swell) * 6) * 1.5 * p.k : 0
    POSE.mouth = false
  } else POSE.dy = -(hop(s, 0.8, 0.4, 5) + hop(s, 1.4, 0.3, 3) + hop(s, 1.9, 0.3, 3)) * k
}

/**
 * Before a pet is drawn: where its trick takes it this frame. `procedural` pets (the dragons, the phoenix) are drawn
 * with shapes rather than a picture, so they loop and fetch but never turn upside down.
 */
export function beginAct(g: Pen, act: PetAct | null, kind: PetKind, place: ActPlace, procedural = false, fed = 0, hat?: PetHatKind): void {
  PET_MARK.on = false
  GROW.fitted = false
  // a tossed treat: the size it was until the burp, swollen up past it on the way (none of it under Reduce Motion)
  const tossing = act?.kind === 'toss' && !place.still
  const shown = tossing ? tossFed(fed, act.s) : fed
  GROW.size = Math.min(place.most ?? Infinity, petSize(shown)) * (tossing ? tossSwell(act.s) : 1)
  GROW.full = petFull(shown)
  GROW.hatRows = hat && !(GROW.full && hat === 'crown') ? PET_HAT_ART[hat].rows.length : 0
  GROW.flyer = FLYERS.has(kind)
  GROW.sky = place.sky ?? -Infinity
  GROW.ground = place.ground ?? Infinity
  GROW.pen = g
  // grown, it goes behind the rider, so it never covers them
  g.behind = GROW.size !== 1
  poseOf(act, kind, place)
  g.offX = POSE.dx
  g.offY = POSE.dy
  g.turned = POSE.turned
  upside = POSE.upside && !procedural
}

const STICK = { rows: ['dddddde'], pal: { d: C.wood, e: C.woodD } }
const BISCUIT = { rows: ['b...b', 'bbbbb', 'b...b'], pal: { b: '#d9a35b' } }

/**
 * After the pet: its hat, anything in its mouth, then (moved no more) a stick or a treat on its way, the word it says
 * and its sparkles. Call with the pen still where `beginAct` left it.
 */
export function endAct(g: Pen, act: PetAct | null, kind: PetKind, hat: PetHatKind | undefined, place: ActPlace): void {
  // a full pet wearing the shop's crown wears only the big one
  const worn = GROW.full && hat === 'crown' ? undefined : hat
  if (worn) drawPetHat(g, worn)
  if (GROW.full) drawPetCrown(g, worn)
  const size = GROW.size
  GROW.size = 1
  GROW.full = false
  GROW.pen = null
  props(g, act, kind, place, size)
  g.behind = false
}

/**
 * Where a word over a pet (a goose's HONK) goes, as high as `y` but never over the place's sky, the trick's lift on the
 * pen `g` counted: call while drawing the pet, between `beginAct` and `endAct`.
 */
export const petWordY = (g: Pen, y: number): number => Math.max(GROW.sky + 1 - g.offY, y)

/** A prop's height on its way (a stick or a biscuit in its arc, a sparkle, a puff), never over the place's sky: `above` is how far it reaches over y. */
const underSky = (y: number, above = 1): number => Math.max(GROW.sky + 1 + above, y)

/**
 * What a trick or a treat brings with it, round the pet `endAct` has just finished: things as big as the pet is (`k`),
 * going as far as its tricks do (`km`, trickScale).
 */
function props(g: Pen, act: PetAct | null, kind: PetKind, place: ActPlace, size: number): void {
  const m = PET_MARK
  const k = m.k
  const km = place.k * trickScale(size)
  if (act && m.on && POSE.mouth) {
    // the stick across the front of the head, where the mouth is
    g.use('front').art(STICK.rows, STICK.pal, m.hx + (m.turned ? -2 : 2) * k, m.hy + 2 * k, 3, 0, false, k)
  }
  const dx = g.offX
  const dy = g.offY
  g.offX = 0
  g.offY = 0
  g.turned = false
  upside = false
  if (!act || !m.on) return
  const { s } = act
  const flyer = FLYERS.has(kind)
  // over its head (a grown pet's no further up than a hat's height or so), never over the sky a grown pet keeps under
  const wordUp = k <= 2 ? 9 * k : 18 + 3 * (k - 2)
  // over its head, kept inside the picture (a pet at the avatar's edge says it a little further in)
  const word = (w: string) => tinyText(g.use('front'), w, Math.round(Math.max(1 - g.ox, Math.min(g.w - g.ox - tinyWidth(w) - 1, m.hx + dx - tinyWidth(w) / 2))), Math.round(Math.max(GROW.sky + 1, m.hy + dy - wordUp)), C.white)
  if (act.kind === 'howl') {
    if (place.still || (s > 0.3 && s < 2.4)) word('AWOO')
    return
  }
  if (act.kind === 'toss') {
    tossProps(g, s, place, dx, dy, word, km)
    return
  }
  if (act.kind === 'treat') {
    if (place.still) {
      // the biscuit at its feet and a happy word: nothing moves
      g.use('front').art(BISCUIT.rows, BISCUIT.pal, m.fx + place.away * 7 * km, m.fy, 2, 3, false, k)
      word('YUM')
      return
    }
    if (s < 0.8) {
      // tossed from the rider's hand to just over its head
      const u = s / 0.8
      const to: Vec = [m.hx, m.hy - 4 * km]
      g.use('front').art(BISCUIT.rows, BISCUIT.pal, place.hand[0] + (to[0] - place.hand[0]) * u, underSky(place.hand[1] + (to[1] - place.hand[1]) * u - Math.sin(Math.PI * u) * 12 * km, k), 2, 1, false, k)
    }
    if (s > 1.0 && s < 2.8) word('YUM')
    // sparkles round its head, one at a time, each staying
    g.use('fx')
    const spots: readonly Vec[] = [
      [-6, -3],
      [6, -5],
      [0, -12],
    ]
    for (let i = 0; i < spots.length; i++) if (s > 1.0 + i * 0.3 && s < 3.1) sparkle(g, m.hx + dx + spots[i]![0] * km, underSky(m.hy + dy + spots[i]![1] * km))
    return
  }
  if (act.kind === 'fetch' && !place.still) {
    const f = flyer ? FETCH.fly : FETCH.walk
    // where it lands: on the road behind (a walker's), or where a flyer catches it in the air
    const land: Vec = flyer ? [m.hx + place.away * place.back * km, m.hy + 2 * k] : [m.fx + place.away * place.back * km, m.fy - 1]
    if (s < f.land) {
      const u = s / f.land
      g.use('front').art(STICK.rows, STICK.pal, place.hand[0] + (land[0] - place.hand[0]) * u, underSky(place.hand[1] + (land[1] - place.hand[1]) * u - Math.sin(Math.PI * u) * 14 * km), 3, 0, false, k)
    } else if (s < f.pick) g.use('front').art(STICK.rows, STICK.pal, land[0], land[1], 3, 0, false, k)
  }
}

/** A tossed treat's props round the pet: the biscuit in its mouth as it catches it, CHOMP, the burp's puff and BURP, sparkles. */
function tossProps(g: Pen, s: number, place: ActPlace, dx: number, dy: number, word: (w: string) => void, km: number): void {
  const m = PET_MARK
  const k = m.k
  if (place.still) {
    // the biscuit at its feet, and the burp: nothing moves
    g.use('front').art(BISCUIT.rows, BISCUIT.pal, m.fx + place.away * 7 * km, m.fy, 2, 3, false, k)
    word('BURP')
    return
  }
  const hx = m.hx + dx
  const hy = m.hy + dy
  // caught at the top of the leap, crunched for a moment
  if (s >= TOSS.catch && s < TOSS.catch + 0.25) g.use('front').art(BISCUIT.rows, BISCUIT.pal, hx + (m.turned ? -3 : 3) * k, hy + 2 * k, 2, 1, false, k)
  if (s >= TOSS.catch && s < TOSS.catch + 0.8) word('CHOMP')
  if (s >= TOSS.burp && s < TOSS.burp + 0.9) {
    word('BURP')
    // the puff, drifting up and away from its mouth
    g.use('fx')
    const a = s - TOSS.burp
    for (let i = 0; i < 4; i++) g.glow(hx + (4 + i * 2 + a * 6) * km * 0.6, underSky(hy - (a * 10 + i) * km * 0.5), (1.5 + a * 2 + i * 0.4) * Math.max(1, km * 0.6), '#dfe4ea', Math.max(0, 0.8 - a * 0.8 - i * 0.12))
  }
  // sparkles round its head, one at a time, each staying
  g.use('fx')
  const spots: readonly Vec[] = [
    [-6, -3],
    [6, -5],
    [0, -12],
  ]
  for (let i = 0; i < spots.length; i++) if (s > TOSS.sparkle + i * 0.25 && s < PET_ACT_S.toss) sparkle(g, hx + spots[i]![0] * km, underSky(hy + spots[i]![1] * km))
}

function sparkle(g: Pen, x: number, y: number): void {
  g.dot(x, y, C.yellow)
  g.dot(x - 1, y, C.gold)
  g.dot(x + 1, y, C.gold)
  g.dot(x, y - 1, C.gold)
  g.dot(x, y + 1, C.gold)
}

/**
 * Which trick the pet does after the rider's `n`th finished work interval (core/pixel-road/packs.ts `finishedWork`): they
 * take turns, a backflip, fetch, then a victory howl.
 */
export const trickFor = (n: number): PetActKind => TRICKS[((n % TRICKS.length) + TRICKS.length) % TRICKS.length]!

/**
 * The trick the avatar's pet is doing at `ms` on its loop: one every 12 s in turn, with nothing in between; null at rest.
 */
export function avatarTrick(ms: number): PetAct | null {
  const LOOP_MS = 12_000
  const n = Math.floor(ms / LOOP_MS)
  const kind = trickFor(n)
  const s = (ms - n * LOOP_MS) / 1000 - 4
  return s >= 0 && s < PET_ACT_S[kind] ? { kind, s } : null
}
