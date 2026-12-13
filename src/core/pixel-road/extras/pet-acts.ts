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
import type { PetHatKind, PetKind } from '../../wardrobe'
import type { Pen, Vec } from './pen'
import { ART, C, tinyText } from './shared'

/** What a pet does: a trick (bought once: core/hogbucks/shop.ts `pet-tricks`) or a treat (one at a time, `pet-treat`). */
export type PetActKind = 'flip' | 'fetch' | 'howl' | 'treat'
/** A pet doing something, `s` seconds in. */
export interface PetAct {
  kind: PetActKind
  s: number
}
/** How long each takes, s. */
export const PET_ACT_S: Readonly<Record<PetActKind, number>> = { flip: 1.6, fetch: 4.4, howl: 2.6, treat: 3.2 }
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
export function petArt(g: Pen, rows: readonly string[], pal: Readonly<Record<string, string>>, x: number, y: number, ax: number, ay: number, k = 1, mark = true): void {
  g.art(upside ? upsideDown(rows) : rows, pal, x, y, ax, ay, false, k)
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

/** A hat on the marked head: standing on it, or hanging under it upside down. */
export function drawPetHat(g: Pen, hat: PetHatKind): void {
  if (!PET_MARK.on) return
  const a = PET_HAT_ART[hat]
  const ax = Math.floor(a.rows[0]!.length / 2)
  g.use('front')
  if (PET_MARK.upside) g.art(upsideDown(a.rows), a.pal, PET_MARK.hx, PET_MARK.hy, ax, 0, false, PET_MARK.k)
  else g.art(a.rows, a.pal, PET_MARK.hx, PET_MARK.hy, ax, a.rows.length, false, PET_MARK.k)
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
  const k = p.k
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
  else POSE.dy = -(hop(s, 0.8, 0.4, 5) + hop(s, 1.4, 0.3, 3) + hop(s, 1.9, 0.3, 3)) * k
}

/**
 * Before a pet is drawn: where its trick takes it this frame. `procedural` pets (the dragons, the phoenix) are drawn
 * with shapes rather than a picture, so they loop and fetch but never turn upside down.
 */
export function beginAct(g: Pen, act: PetAct | null, kind: PetKind, place: ActPlace, procedural = false): void {
  PET_MARK.on = false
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
  if (hat) drawPetHat(g, hat)
  const m = PET_MARK
  const k = m.k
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
  const word = (w: string) => tinyText(g.use('front'), w, Math.round(m.hx + dx - w.length * 2), Math.round(m.hy + dy - 9 * k), C.white)
  if (act.kind === 'howl') {
    if (place.still || (s > 0.3 && s < 2.4)) word('AWOO')
    return
  }
  if (act.kind === 'treat') {
    if (place.still) {
      // the biscuit at its feet and a happy word: nothing moves
      g.use('front').art(BISCUIT.rows, BISCUIT.pal, m.fx + place.away * 7 * k, m.fy, 2, 3, false, k)
      word('YUM')
      return
    }
    if (s < 0.8) {
      // tossed from the rider's hand to just over its head
      const u = s / 0.8
      const to: Vec = [m.hx, m.hy - 4 * k]
      g.use('front').art(BISCUIT.rows, BISCUIT.pal, place.hand[0] + (to[0] - place.hand[0]) * u, place.hand[1] + (to[1] - place.hand[1]) * u - Math.sin(Math.PI * u) * 12 * k, 2, 1, false, k)
    }
    if (s > 1.0 && s < 2.8) word('YUM')
    // sparkles round its head, one at a time, each staying
    g.use('fx')
    const spots: readonly Vec[] = [
      [-6, -3],
      [6, -5],
      [0, -12],
    ]
    for (let i = 0; i < spots.length; i++) if (s > 1.0 + i * 0.3 && s < 3.1) sparkle(g, m.hx + dx + spots[i]![0] * k, m.hy + dy + spots[i]![1] * k)
    return
  }
  if (act.kind === 'fetch' && !place.still) {
    const f = flyer ? FETCH.fly : FETCH.walk
    // where it lands: on the road behind (a walker's), or where a flyer catches it in the air
    const land: Vec = flyer ? [m.hx + place.away * place.back * k, m.hy + 2 * k] : [m.fx + place.away * place.back * k, m.fy - 1]
    if (s < f.land) {
      const u = s / f.land
      g.use('front').art(STICK.rows, STICK.pal, place.hand[0] + (land[0] - place.hand[0]) * u, place.hand[1] + (land[1] - place.hand[1]) * u - Math.sin(Math.PI * u) * 14 * k, 3, 0, false, k)
    } else if (s < f.pick) g.use('front').art(STICK.rows, STICK.pal, land[0], land[1], 3, 0, false, k)
  }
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
