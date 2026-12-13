// A watched ride's moments on the Pixel Road (core/hogbucks/moments.ts): what
// watchers' gifts and pranks do on the rider's road. The frame (frame.ts)
// draws them in two goes, round the riders: under them, what's on or beyond
// the road (the disco's lights, the cow in the grass, a banana peel in the
// rider's lane); over them, what's held, thrown or bursting (the bottle in
// their hand, coins (a tip's, the hype train's), confetti, the rubber chicken on the bars, the marker pen,
// the smoke of a coach swap, the fog rolling over the road). What flies
// between a cloud and the rider is the sky's (sky-props.ts). The rider's own
// arms (a wave, a catch, a windmill on the peel) are the sprite's
// (sprites.ts `gesture`), chosen here.
//
// Pure: the same moments, clock and stage always draw the same pixels. Under
// Reduce Motion (`still`) nothing moves or flashes: each moment is one still
// picture for as long as it plays (a peel lying in the lane, the cow up, the
// bottle held up, a coin over the rider), and the disco's colours hold.
import type { Emote } from '../avatar/animate'
import { fishtail, fogAmount, lightOn, mustacheDrawn, playing, riderGesture, waveLift, waveSwing, type Gesture, type Moment } from '../hogbucks/moments'
import { hex, mix, type Pixel } from './color'
import { hash, mod } from './noise'
import { bake, BOTTLE, BOTTLE_TURNS, coinAt, CONFETTI, COW_LOOKS, DISCO, HEART, INK, PEEL_FLAT, PEEL_TURNS, PEN, turnOf, type Block } from './props'
import { BRAND } from './palettes'
import type { Raster } from './raster'
import { PX_PER_M } from './road'
import { gestureHand, riderHead, type GestureFrame, type Vec } from './sprites'
import { ART } from './extras/shared'
import { drawDaresBeforeRider, drawDaresOver, drawDaresUnder } from './dare-moments'
import { drawBoarsUnder } from './boar-moments'

export interface RoadMoments {
  list: readonly Moment[]
  /** The moments' clock, ms (Date.now()). */
  now: number
  /** Reduce Motion: one still picture for each moment, nothing moving or flashing. */
  still: boolean
  /**
   * The camera's distance when each moment was first drawn (by id), m: a peel dropped on the road and a cow in the grass
   * stay where they were put while the road scrolls past. Left out, where the camera is now.
   */
  seenAt?: ReadonlyMap<string, number>
  /** The rider's wave style from the shop (core/hogbucks/flair.ts), worn now, for their wave; left out, the plain wave. */
  waveStyle?: Emote | null
  /** The rider's cadence, rpm, or null unknown: the mosquitoes fall behind at MOSQUITO_RPM and more. */
  cadence?: number | null
}

/** Where the frame put the rider and the coach, for the moments to be drawn round them. */
export interface MomentsStage {
  cameraM: number
  riderX: number
  /** The rider's wheels' contact, art px. */
  X: number
  Y: number
  standing: boolean
  /** The rider's drawn tilt, radians (nose up negative). */
  tilt: number
  /** Art px a standing rider is lifted. */
  bob: number
  gesture: GestureFrame | null
  crankRad: number
  /** The coach's wheels' contact, art px, when they're on screen. */
  coach: { x: number; y: number } | null
  /** The road's top (its curb row) at screen column x, art px. */
  roadTop: (x: number) => number
  /** The roadside grass's colour at screen column x. */
  grass: (x: number) => Pixel
}

/** How far ahead of the rider's wheels a peel lands, art px; the sky drops it there (sky-props.ts aims at `ahead`). */
export const PEEL_AHEAD_PX = 30
/** How far through the drop the peel is on the road: the sky shows it falling until then. */
export const PEEL_LANDS = 0.6
/** How far ahead the cow pops up, m. */
const COW_AHEAD_M = 14

const TAU = Math.PI * 2
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3
const easeIn = (t: number): number => clamp01(t) ** 3
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const px = (c: string): Pixel => hex(c) >>> 0
const NIGHT = px(BRAND.night)

// The rider's arms and bike ------------------------------------------------------------------------------------------

/** The sprite's gesture frame for the rider's gesture now. Under Reduce Motion a wave is the hand held up, a bottle held up, and a peel nothing. */
export function gestureFrame(g: Gesture | null, still: boolean): GestureFrame | null {
  if (!g) return null
  switch (g.kind) {
    case 'wave': {
      if (g.style) return styleFrame(g.style, g.t, still)
      if (still) return 'waveUp'
      if (waveLift(g.t) < 0.7) return 'raise'
      const s = waveSwing(g.t)
      return s > 0.35 ? 'waveR' : s < -0.35 ? 'waveL' : 'waveUp'
    }
    case 'catch':
      return 'catch'
    case 'drink':
      return still ? 'catch' : 'drink'
    case 'toss':
      return still ? 'catch' : 'toss'
    case 'wobble':
      return still ? null : (`wob${mod(Math.floor(g.t * 10), 8)}` as GestureFrame)
    // a bolt's x-ray is a strike, so under Reduce Motion it isn't drawn: the bolt is a still symbol
    case 'zapped':
      return still ? null : 'zap'
    case 'swat':
      return still ? 'swat0' : mod(Math.floor(g.t * 4), 2) === 0 ? 'swat0' : 'swat1'
    // up a wall the rider stands on the pedals (the frame's own standing pose, momentsStanding): no arm of its own
    case 'stand':
      return null
    // the dares' flex at the clouds is both arms (the shop's flex wave style is the near arm's own frame)
    case 'flex':
      return 'flexBoth'
    default:
      return g.kind
  }
}

/**
 * A wave in a style from the shop, side on, on the bike: the hand comes up (`raise`), then the style's pose, held for
 * the rest of the wave (finger guns kick, a little more than three times a second, as the avatar's do); under Reduce
 * Motion the pose itself, held still.
 */
function styleFrame(style: Emote, t: number, still: boolean): GestureFrame {
  if (!still && waveLift(t) < 0.7) return 'raise'
  switch (style) {
    case 'dab':
      return 'dab'
    case 'salute':
      return 'salute'
    case 'flex':
      return 'flex'
    case 'finger-guns':
      return still || Math.floor(t / 0.3) % 2 === 0 ? 'guns' : 'gunsUp'
    case 'moonwalk':
      return 'moon'
    default:
      return 'waveUp'
  }
}

/** Up a surprise wall: the rider stands on the pedals (on a bike that lets them stand), with the frame's own standing pose. */
export const momentsStanding = (m: RoadMoments): boolean => riderGesture(m.list, m.now)?.kind === 'stand'

/** The rider's gesture frame from the moments playing (their wave in their style from the shop, where they wear one). */
export const momentsGesture = (m: RoadMoments): GestureFrame | null => gestureFrame(riderGesture(m.list, m.now, m.waveStyle ?? null), m.still)

/** Extra tilt steps for the rider fishtailing on a peel (none under Reduce Motion). */
export function momentsTilt(m: RoadMoments): number {
  const g = riderGesture(m.list, m.now)
  return g?.kind === 'wobble' ? Math.round(fishtail(g.t, undefined, m.still) * 2) : 0
}

/** How thick the prank's fog is, 0 to 1, for the frame's weather. */
export const momentsFog = (m: RoadMoments): number => fogAmount(m.list, m.now, m.still)

/** The rider's bike light: on while the prank's fog is over their road. */
export const momentsLight = (m: RoadMoments): boolean => lightOn(m.list, m.now)

/** The mustache being drawn on, 0 to 1, or null when no pen is drawing (the look says whether it's there). */
export const momentsScribble = (m: RoadMoments): number | null => mustacheDrawn(m.list, m.now, m.still)

// Drawing helpers ----------------------------------------------------------------------------------------------------

/** A block's opaque pixels with its top left at (x, y), stopping above row `clipY` (things rising out of the grass). */
function blit(r: Raster, b: Block, x: number, y: number, clipY = Infinity): void {
  const X = Math.round(x)
  const Y = Math.round(y)
  for (let j = 0; j < b.h; j++) {
    const ty = Y + j
    if (ty < 0 || ty >= r.h || ty >= clipY) continue
    for (let i = 0; i < b.w; i++) {
      const p = b.px[j * b.w + i]!
      if (p >>> 24 === 0) continue
      const tx = X + i
      if (tx < 0 || tx >= r.w) continue
      r.px[ty * r.w + tx] = p
    }
  }
}
const blitC = (r: Raster, b: Block, cx: number, cy: number, clipY = Infinity): void => blit(r, b, Math.round(cx - b.w / 2), Math.round(cy - b.h / 2), clipY)

/** A rider-space point on screen, tilted with the bike round the wheels' contact and lifted with a standing rider. */
function at(s: MomentsStage, p: Vec): Vec {
  const cs = Math.cos(s.tilt)
  const sn = Math.sin(s.tilt)
  return [s.X + p[0] * cs - p[1] * sn, s.Y + p[0] * sn + p[1] * cs - s.bob]
}

/** Where the moment's things were put on the road: the camera then, or now. */
const seen = (m: RoadMoments, s: MomentsStage, id: string): number => m.seenAt?.get(id) ?? s.cameraM
/** A world distance's column on screen. */
const columnOf = (s: MomentsStage, worldM: number): number => s.riderX + (worldM - s.cameraM) * PX_PER_M

/** A little four-point star of sparkle, in gold. */
function sparkle(r: Raster, x: number, y: number, size: number): void {
  const c = px(INK.goldLight)
  r.set(x, y, px('#ffffff'))
  for (let k = 1; k <= size; k++) {
    r.set(x - k, y, c)
    r.set(x + k, y, c)
    r.set(x, y - k, c)
    r.set(x, y + k, c)
  }
}

// Under the riders ----------------------------------------------------------------------------------------------------

/** What's on or beyond the road, drawn before the riders: the disco's lights, the cow in the grass, a peel in the lane. */
export function drawMomentsUnder(r: Raster, m: RoadMoments, s: MomentsStage): void {
  disco(r, m, s)
  cow(r, m, s)
  peelOnRoad(r, m, s)
  drawDaresUnder(r, m, s)
  // a friend's boar chasing the rider, in their lane behind them (boar-moments.ts)
  drawBoarsUnder(r, m, s)
}

/** The road's colour from the disco ball: two rows of tiles that change colour slowly (each held two seconds, crossfaded), and spots of light drifting over it. */
function disco(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const d = playing(m.list, 'disco', m.now)
  if (!d) return
  const amount = m.still ? 1 : d.p.phase === 'in' ? d.p.u : d.p.phase === 'out' ? 1 - d.p.u : 1
  if (amount <= 0) return
  const t = m.still ? 0 : (m.now - d.m.at) / 1000
  const step = Math.floor(t / 2)
  // the last half second of each two crossfades to the next: never a jump faster than 0.5 Hz
  const fade = m.still ? 0 : clamp01((t - step * 2 - 1.5) / 0.5)
  const camPx = s.cameraM * PX_PER_M - s.riderX
  const a = 0.42 * amount
  const cols = DISCO.map(px)
  for (let x = 0; x < r.w; x++) {
    const top = Math.round(s.roadTop(x))
    const L = Math.floor((camPx + x) / 14)
    const edge = mod(Math.floor(camPx + x), 14) === 0
    for (let row = 0; row < 2; row++) {
      const c0 = cols[mod(L + row * 3 + step * 2, cols.length)]!
      const c1 = cols[mod(L + row * 3 + (step + 1) * 2, cols.length)]!
      const c = fade > 0 ? mix(c0, c1, fade) : c0
      r.blendRect(x, top + 1 + row * 5, 1, 5, edge ? NIGHT : c, edge ? a * 0.6 : a)
    }
  }
  // spots of light drifting slowly along the road and the roadside, each holding its colour two seconds
  for (let k = 0; k < 7; k++) {
    const dir = k % 2 ? 1 : -1
    const x = mod(hash(k, 3) * r.w * 3 + t * (6 + hash(k, 4) * 8) * dir, r.w + 20) - 10
    const top = s.roadTop(Math.max(0, Math.min(r.w - 1, Math.round(x))))
    const y = top - 6 + hash(k, 5) * 18 + (m.still ? 0 : Math.sin(t * 0.6 + k) * 3)
    const c = cols[mod(k + step, cols.length)]!
    const rad = 3 + hash(k, 6) * 3
    r.blendDisc(x, y, rad, c, 0.45 * amount)
    r.blendDisc(x, y, rad * 0.45, px('#ffffff'), 0.3 * amount)
  }
}

/** The cow, popping up out of the grass beyond the road as the rider comes by: it looks round, then ducks back down. */
function cow(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = playing(m.list, 'cowbell', m.now)
  if (!c) return
  const t = c.p.t
  const up = m.still ? 1 : t < 0.3 ? 0 : t < 0.6 ? easeOut((t - 0.3) / 0.3) : t < 1.7 ? 1 : 1 - easeIn((t - 1.7) / 0.35)
  if (up <= 0) return
  // ahead of the riders in the far lane, so they don't hide it as it comes up
  const x = Math.round(m.still ? s.X + 100 : columnOf(s, seen(m, s, c.m.id) + COW_AHEAD_M))
  if (x < -10 || x > r.w + 10) return
  const top = Math.round(s.roadTop(Math.max(0, Math.min(r.w - 1, x))))
  const clip = top - 1
  const block = m.still || t < 1.1 ? COW_LOOKS.left : COW_LOOKS.right
  const y = Math.round(clip - up * (block.h - 2))
  blit(r, block, x - Math.floor(block.w / 2), y, clip)
  // grass blades in front of its neck
  const g = s.grass(Math.max(0, Math.min(r.w - 1, x)))
  for (let k = -7; k <= 7; k += 2) r.set(x + k, clip - 1 - (mod(k + 8, 3) === 0 ? 1 : 0), g)
}

/** Where the peel lies on the road now (art px), or null while it's in the air or gone. */
function peelSpot(m: RoadMoments, s: MomentsStage): { x: number; y: number; bounce: number } | null {
  const b = playing(m.list, 'banana', m.now)
  if (!b) return null
  const y = s.Y - 2
  if (m.still) return { x: s.X + PEEL_AHEAD_PX, y, bounce: 0 }
  const { phase, u } = b.p
  if (phase === 'drop' && u < PEEL_LANDS) return null
  if (phase === 'slip' || phase === 'gone') return null
  // it lands where the sky dropped it, then stays put on the road while the rider rolls up to it
  const landM = seen(m, s, b.m.id) + PEEL_AHEAD_PX / PX_PER_M
  const front = s.X + 12
  const onRoad = Math.max(front, columnOf(s, landM))
  if (phase === 'drop') {
    const since = (u - PEEL_LANDS) * b.p.len
    return { x: onRoad, y, bounce: since < 0.15 ? Math.round(Math.sin((since / 0.15) * Math.PI) * 3) : 0 }
  }
  // rolling onto it: the front wheel reaches it as the roll ends
  return { x: lerp(onRoad, front, easeIn(u)), y, bounce: 0 }
}

function peelOnRoad(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const p = peelSpot(m, s)
  if (p) blitC(r, PEEL_FLAT, p.x, p.y - p.bounce)
}

// Over the riders -----------------------------------------------------------------------------------------------------

/** What's held, thrown or bursting, drawn after the riders. */
export function drawMomentsOver(r: Raster, m: RoadMoments, s: MomentsStage): void {
  chicken(r, m, s)
  bottle(r, m, s)
  coins(r, m, s)
  heart(r, m, s)
  confetti(r, m, s)
  peelOff(r, m, s)
  pen(r, m, s)
  drawDaresOver(r, m, s)
  fogBanks(r, m, s)
}

/** What happens to the coach, drawn straight after them and before the rider in front: the smoke of a coach swap. */
export function drawCoachMoments(r: Raster, m: RoadMoments, s: MomentsStage): void {
  swapPuff(r, m, s)
}

/** What the rider holds out in front of them, drawn after everyone in the far lane and before the rider: the umbrella. */
export function drawMomentsBeforeRider(r: Raster, m: RoadMoments, s: MomentsStage): void {
  drawDaresBeforeRider(r, m, s)
}

/** The hand the gesture holds things in, on screen. */
const handAt = (s: MomentsStage): Vec => at(s, gestureHand(s.gesture, s.standing))
const headAt = (s: MomentsStage): Vec => at(s, riderHead(s.standing))

/** The bottle caught, squirted and tossed away over the shoulder, with a coin sparkle. Still: held up, a coin over the rider. */
function bottle(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const b = playing(m.list, 'bottle', m.now)
  if (!b) return
  const { phase, t, u } = b.p
  if (phase === 'throw') return
  const [hx, hy] = handAt(s)
  const [cx, cy] = headAt(s)
  if (m.still) {
    blitC(r, BOTTLE, hx, hy - 4)
    blitC(r, coinAt(0), cx, cy - 13)
    return
  }
  if (phase === 'catch') {
    blitC(r, BOTTLE, hx, hy - 4)
    return
  }
  if (phase === 'drink') {
    // tipped up to the mouth, cap to the lips, and a squirt arcing in
    const tip = turnOf(BOTTLE_TURNS, (Math.PI * 3) / 4)
    blitC(r, tip, hx + 2, hy - 3)
    if (t > 0.15 && t < 1.2) {
      const c = px(INK.azure)
      for (let i = 0; i < 4; i++) {
        const k = mod(t * 6 + i / 4, 1)
        r.set(lerp(hx - 1, cx + 3, k), lerp(hy - 1, cy + 2, k) - Math.sin(k * Math.PI) * 2, c)
      }
    }
    return
  }
  // toss: away behind, spinning, as a coin pops up over the rider's head
  const x = hx - u * 70
  const y = hy - Math.sin(Math.min(1, u) * Math.PI) * 26 + u * u * 30
  blitC(r, turnOf(BOTTLE_TURNS, t * 14), x, y)
  if (u < 0.7) {
    const k = u / 0.7
    blitC(r, coinAt(t), cx, cy - 10 - k * 10)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.4
      const rad = 4 + k * 10
      r.set(cx + Math.cos(a) * rad, cy - 12 + Math.sin(a) * rad * 0.7, px(i % 2 ? INK.gold : INK.goldLight))
    }
  }
}

/** A tip's coins (or the hype train's, off its wagons) dropping into the rider's back pocket with a sparkle. Still: a coin over their back. */
function coins(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = playing(m.list, 'tip', m.now) ?? playing(m.list, 'hype', m.now)
  if (!c) return
  const pocket = at(s, s.standing ? [0, -25] : [-3, -24])
  if (m.still) {
    blitC(r, coinAt(0), pocket[0], pocket[1] - 12)
    sparkle(r, Math.round(pocket[0]) + 5, Math.round(pocket[1]) - 15, 1)
    return
  }
  if (c.p.phase !== 'coins') return
  const t = c.p.t
  for (let i = 0; i < 5; i++) {
    const k = (t - i * 0.12) / 0.45
    if (k <= 0 || k >= 1) continue
    const x = pocket[0] - 6 + i * 3 + Math.sin(i) * 2
    const y = lerp(pocket[1] - 22, pocket[1], easeIn(k))
    blitC(r, coinAt(t + i * 0.2), x, y)
  }
  if (t > 0.3 && t < 0.85) sparkle(r, Math.round(pocket[0]), Math.round(pocket[1]) - 2, t < 0.55 ? 2 : 1)
}

/** The compliment's heart, arrived from the sender's cloud, rising off the rider. Still: a heart over their head. */
function heart(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const h = playing(m.list, 'compliment', m.now)
  if (!h) return
  const [cx, cy] = headAt(s)
  if (m.still) {
    blitC(r, HEART, cx, cy - 13)
    return
  }
  const u = h.p.u
  if (u < 0.55) return
  const k = (u - 0.55) / 0.45
  blitC(r, HEART, cx, cy - 12 - k * 10)
  if (k < 0.6) {
    r.set(cx - 5, cy - 14 - k * 8, px(INK.goldLight))
    r.set(cx + 5, cy - 16 - k * 8, px(INK.goldLight))
  }
}

/** Confetti and fake gold coins bursting over the rider, fluttering down. Still: the burst stopped in the air. */
function confetti(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = playing(m.list, 'confetti', m.now)
  if (!c) return
  const [hx, hy] = headAt(s)
  const x0 = hx - 2
  const y0 = hy - 10
  const seed = idSeed(c.m.id)
  const t = m.still ? 0.45 : c.p.t
  const len = c.p.len
  const k = 1.8
  for (let i = 0; i < 56; i++) {
    const a = -Math.PI / 2 + (hash(seed + i, 11) - 0.5) * 2.6
    const v = 55 + hash(seed + i, 12) * 105
    const tt = Math.max(0, t - hash(seed + i, 13) * 0.08)
    // out fast, slowed by the air, then fluttering down
    const out = (v / k) * (1 - Math.exp(-k * tt))
    const x = x0 + Math.cos(a) * out + Math.sin(tt * 5 + i) * 1.5
    const y = y0 + Math.sin(a) * out + 26 * tt * tt
    // the last of it goes a piece at a time
    if (!m.still && tt > len - 0.5 && hash(seed + i, 14) < (tt - (len - 0.5)) / 0.5) continue
    const col = px(CONFETTI[i % CONFETTI.length]!)
    // each piece tumbling as it falls (a turn, never a flash)
    const flat = m.still ? i % 2 === 0 : mod(Math.floor(tt * 4 + i), 2) === 0
    r.rect(x, y, flat ? 2 : 1, flat ? 1 : 2, col)
  }
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (hash(seed + i, 21) - 0.5) * 2.2
    const v = 70 + hash(seed + i, 22) * 60
    const tt = Math.max(0, t - i * 0.03)
    const x = x0 + Math.cos(a) * v * tt * 0.8
    const y = y0 + Math.sin(a) * v * tt + 110 * tt * tt
    if (y > r.h + 8) continue
    blitC(r, coinAt(m.still ? 0 : tt + i * 0.1), x, y)
  }
}

/** The peel flying off behind, spinning, as the rider fishtails, and a few stars off the front wheel. */
function peelOff(r: Raster, m: RoadMoments, s: MomentsStage): void {
  if (m.still) return
  const b = playing(m.list, 'banana', m.now)
  if (!b || b.p.phase !== 'slip') return
  const t = b.p.t
  const u = t / 1.1
  if (u < 1) {
    const x = s.X + 4 - u * 90
    const y = s.Y - 3 - Math.sin(u * Math.PI) * 38 + u * 10
    blitC(r, turnOf(PEEL_TURNS, t * 20), x, y)
  }
  if (t < 0.3) {
    const w = px('#ffffff')
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI / 2 + (i - 1.5) * 0.6
      const rad = 3 + (t / 0.3) * 7
      r.set(s.X + 12 + Math.cos(a) * rad, s.Y - 3 + Math.sin(a) * rad, w)
    }
  }
}

/** The rubber chicken, its body upright, taped to the bars: squashed on each pedal stroke (still: just taped there). */
const CHICKEN_UP = [...ART.chicken].reverse()
const CHICKEN_PAL = { o: '#ec7a1c', y: '#f5d33a', r: '#e0383b', t: '#c9d1dc' }
const CHICKEN: Block = bakeChicken(CHICKEN_UP)
// squashed: the middle of its body pressed flat and a pixel wider each side
const CHICKEN_SQUASH: Block = bakeChicken([CHICKEN_UP[0]!, CHICKEN_UP[1]!, CHICKEN_UP[2]!, '.yyyyy.', 'yyyyyyy', '.yyyyy.', CHICKEN_UP[8]!, CHICKEN_UP[9]!].map((row, i) => (i < 3 || i > 5 ? `.${row}.` : row)))

function bakeChicken(rows: readonly string[]): Block {
  // a strip of tape across its middle, holding it on
  const mid = Math.floor(rows.length / 2)
  return bake(rows.map((row, i) => (i === mid ? row.replace(/y/g, 't') : row)), CHICKEN_PAL)
}

function chicken(r: Raster, m: RoadMoments, s: MomentsStage): void {
  if (!playing(m.list, 'chicken', m.now)) return
  // a squash on every stroke: twice a turn of the cranks
  const frame = mod(Math.floor((s.crankRad / TAU) * 8), 8)
  const squash = !m.still && frame % 4 === 0
  const b = squash ? CHICKEN_SQUASH : CHICKEN
  const [bx, by] = at(s, [14, -20])
  blit(r, b, Math.round(bx - b.w / 2), Math.round(by - b.h + 1))
}

/** The marker pen coming down, tracing the mustache, and lifting away. Still: the pen beside the face. */
const MARKER_TRACE: readonly Vec[] = [
  [10, -34],
  [11, -32],
  [13, -31],
  [14, -32],
  [16, -33],
  [16, -34],
]
function pen(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const d = playing(m.list, 'mustache', m.now)
  if (!d) return
  const head = s.standing ? 3 : 0
  const tip = (p: Vec) => at(s, [p[0] + head, p[1]])
  let p: Vec
  if (m.still) p = tip([18, -36])
  else {
    const u = d.p.u
    if (u < 0.2) {
      const [x, y] = tip(MARKER_TRACE[0]!)
      p = [x + 6, lerp(y - 40, y, easeOut(u / 0.2))]
    } else if (u < 0.85) {
      const k = ((u - 0.2) / 0.65) * (MARKER_TRACE.length - 1)
      const i = Math.min(MARKER_TRACE.length - 2, Math.floor(k))
      const a = tip(MARKER_TRACE[i]!)
      const b = tip(MARKER_TRACE[i + 1]!)
      p = [lerp(a[0], b[0], k - i), lerp(a[1], b[1], k - i)]
    } else {
      const [x, y] = tip(MARKER_TRACE.at(-1)!)
      const k = easeIn((u - 0.85) / 0.15)
      p = [x + k * 6, y - k * 40]
    }
  }
  // the pen's tip is its bottom-left pixel
  blit(r, PEN, Math.round(p[0]) - 1, Math.round(p[1]) - PEN.h + 2)
}

/** A puff of smoke round the coach as they're swapped for another. Still: a small puff beside them. */
function swapPuff(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const w = playing(m.list, 'swap', m.now)
  if (!w || w.p.phase !== 'poof' || !s.coach) return
  const cx = s.coach.x + 3
  const cy = s.coach.y - 22
  const light = px(INK.smoke)
  const shade = px(INK.smokeShade)
  if (m.still) {
    r.blendDisc(cx + 14, cy - 12, 4, shade, 0.75)
    r.blendDisc(cx + 13, cy - 13, 3, light, 0.75)
    return
  }
  const u = w.p.u
  // puffs bursting out round the coach and thinning away in eighths; the rider, drawn after, stays in front of them
  const a = Math.round((1 - u) * 0.85 * 8) / 8
  if (a <= 0) return
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * TAU + u * 0.8
    const rad = 6 + u * 9
    const x = cx + Math.cos(ang) * rad
    const y = cy + Math.sin(ang) * rad * 1.1
    const size = 2.5 + u * 3 + (i % 2)
    r.blendDisc(x + 1, y + 1, size, shade, a)
    r.blendDisc(x, y, size - 1, light, a)
  }
}

/** Fog banks rolling low over the road and the rider, see-through (the frame's weather fogs the scenery behind). */
function fogBanks(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const k = fogAmount(m.list, m.now, m.still)
  if (k <= 0) return
  const f = playing(m.list, 'fog', m.now)
  const t = m.still || !f ? 0 : (m.now - f.m.at) / 1000
  const c = px('#dfe4ea')
  // rolling in from the left over the first phase
  const slide = !m.still && f && f.p.phase === 'in' ? (1 - easeOut(f.p.u)) * r.w : 0
  const banks: readonly (readonly [number, number, number])[] = [
    [-8, 10, 14],
    [6, 12, 24],
    [16, 10, 34],
  ]
  for (const [dy, th, sp] of banks) {
    for (let x = 0; x < r.w; x++) {
      if (x < slide - 20) continue
      const edge = x < slide ? (x - (slide - 20)) / 20 : 1
      const top = s.roadTop(x)
      const wv = Math.sin((x + t * sp) * 0.045 + dy) * 3 + Math.sin((x - t * sp * 0.6) * 0.11 + dy * 2) * 1.5
      const y0 = Math.round(top + dy - th / 2 + wv)
      // soft at its top and bottom, a quarter at most, so the riders always show through
      r.blendRect(x, y0, 1, 2, c, Math.round(0.1 * k * edge * 8) / 8)
      r.blendRect(x, y0 + 2, 1, th - 4, c, Math.round(0.22 * k * edge * 8) / 8)
      r.blendRect(x, y0 + th - 2, 1, 2, c, Math.round(0.1 * k * edge * 8) / 8)
    }
  }
}

/** A number from a moment's id, for its particles' paths: the same id always throws the same confetti. */
function idSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % 100_000
}

/** Notes where each new moment was first drawn (the camera's distance), for `RoadMoments.seenAt`; forgets the ones over. */
export function noteSeen(seenAt: Map<string, number>, list: readonly Moment[], cameraM: number): void {
  const ids = new Set(list.map((x) => x.id))
  for (const id of seenAt.keys()) if (!ids.has(id)) seenAt.delete(id)
  for (const x of list) if (!seenAt.has(x.id)) seenAt.set(x.id, cameraM)
}
