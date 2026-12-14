// The sky over a watched ride, between the clouds and the rider (core/hogbucks/
// moments.ts): a newcomer's cloud trailing in and landing with a puff, the
// soft ring round a cloud not yet waved at and the tick on one that was, the
// cowbell swinging under its sender's cloud, the disco ball hanging from
// one, and what's thrown from a cloud to the rider: the water bottle into
// their hands, a tip's coins, a banana peel onto the road ahead, the
// compliment's heart, the hype train rolling down to them, and a treat lobbed to their pet. Drawn into a see-through picture laid over the sky
// (features/watch/WatchSky.tsx), at the clouds' own art scale, on the rider's
// screen and a watcher's alike, over the Pixel Road, the map and 3D.
//
// Hogbucks' Your cloud (core/hogbucks/sky.ts): a cloud that arrives by an
// entrance has what goes with it drawn here (sky-entrances.ts: the bolt, the
// canopy, the rocket, the rainbow); a storm cloud rains a little and grumbles
// a small bolt under itself when its watcher cheers; and whatever a UFO's
// watcher sends comes down its tractor beam rather than being thrown.
//
// Pure: the same input draws the same pixels. Under Reduce Motion (`still`)
// nothing moves, flashes or pulses: a cloud is simply there, the ring holds,
// and each thrown thing is a still picture beside its sender's cloud. The
// dares' sky (a lit cloud, the bolt and its one small flash, the storm) is
// sky-dares.ts.
import type { SkyRide } from '../community/watch-rides'
import { RUMBLE_MS } from '../community/watch-rides'
import { phaseAt, type Moment } from '../hogbucks/moments'
import { hex, type Pixel } from './color'
import { drawText } from './font'
import { PEEL_LANDS } from './moments'
import { BISCUIT, BISCUIT_TURNS, BOTTLE, BOTTLE_TURNS, CHIMNEY, COIN, coinAt, COWBELL_TURNS, DISCO, discoBall, HEART, PEEL_FLAT, PEEL_TURNS, TICK, TRAIN_ENGINE, TRAIN_WAGON, turnOf } from './props'
import { cloudDares, skyDare } from './sky-dares'
import { BRAND } from './palettes'
import { Paint } from './sky-paint'
import { ARRIVE_MS, BOLT, drawEntrance, type SkyEntrance } from './sky-entrances'

export { ARRIVE_MS, arrivalEase, arrivalFrom } from './sky-entrances'

/** A cloud on the sky, art px in the picture: its box where it is now, and while it floats in, where it came from. */
export interface SkyCloud {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Floating in: how far (0 to 1), and the box's centre it set off from (an entrance's cloud: how far through it). */
  arriving?: { u: number; fromX: number; fromY: number } | null
  /** What its watcher sits in (a plain cloud without). */
  ride?: SkyRide | null
  /** How it arrived (floating in without), and where its box lands. */
  entrance?: SkyEntrance | null
  homeX?: number
  homeY?: number
  /** When its watcher last cheered or sent an emote, ms: a storm cloud rumbles. */
  rumbleAt?: number | null
}

export interface SkyTarget {
  hands: readonly [number, number]
  ahead: readonly [number, number]
  head: readonly [number, number]
}

export interface SkyPropsInput {
  /** The picture's size, art px. */
  w: number
  h: number
  clouds: readonly SkyCloud[]
  moments: readonly Moment[]
  /** When each watcher was greeted by a wave, ms. */
  greeted: Readonly<Record<string, number>>
  /** When each watcher's cloud came onto the sky, ms. */
  arrived: Readonly<Record<string, number>>
  /** The moments' clock, ms (Date.now()). */
  now: number
  still: boolean
  /** Where the rider is in the picture, art px, as the view drawing them last said; null when it hasn't (things then fly toward the road's usual place). */
  target: SkyTarget | null
  /**
   * The clouds' band, art px: nothing a cloud's arrival draws goes over its top (the window's controls, the panel's
   * numbers), and a rocket rises from its bottom. The whole picture when left out.
   */
  ceiling?: number
  floor?: number
}

/** How long a greeted cloud shows its tick, ms. */
export const TICK_MS = 8_000

const TAU = Math.PI * 2
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3
const easeInOut = (t: number): number => {
  const x = clamp01(t)
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2
}

const P = (c: string): Pixel => hex(c) >>> 0
const NIGHT = P(BRAND.night)
const RING = P('#fff3b0')
const PUFF = P('#fbfdff')
const PUFF_SHADE = P('#c9dcf2')
const ROPE = P('#7a5230')
const STRING = P('#8a94a8')
const GOLD_LIGHT = P('#fff3b0')
const WHITE = P('#ffffff')
const RAIN = P('#5f86b8')
const BEAM = P('#bdf7e6')
const BEAM_EDGE = P('#e6fff6')

/** Draws the sky's props into `px` (w × h, cleared first). */
export function drawSkyProps(px: Uint32Array, s: SkyPropsInput): void {
  px.fill(0)
  const g = new Paint(px, s.w, s.h)
  const byId = new Map(s.clouds.map((c) => [c.id, c]))
  for (const c of s.clouds) {
    cloudMarks(g, s, c)
    cloudDares(g, s, c)
  }
  // arrivals stay in the band: nothing over the window's controls or the panel's numbers
  if (s.ceiling !== undefined && s.ceiling > 0) px.fill(0, 0, Math.min(s.h, Math.floor(s.ceiling)) * s.w)
  for (const m of s.moments) {
    const p = phaseAt(m, s.now)
    if (!p) continue
    const from = m.from ? (byId.get(m.from) ?? null) : null
    switch (m.kind) {
      case 'cowbell':
        cowbell(g, s, from, p.t)
        break
      case 'disco':
        disco(g, s, from, m, p.phase, p.u)
        break
      case 'bottle':
        if (p.phase === 'throw') thrown(g, s, from, 'bottle', p.t, p.len)
        break
      case 'tip':
        if (p.phase === 'throw') thrown(g, s, from, 'coins', p.t, p.len)
        break
      case 'banana':
        if (p.phase === 'drop' && (s.still || p.u < PEEL_LANDS)) thrown(g, s, from, 'peel', p.t, p.len * PEEL_LANDS)
        break
      case 'compliment':
        if (s.still || p.u < 0.55) thrown(g, s, from, 'heart', p.t, p.len * 0.55)
        break
      case 'treat':
        // down to the pet behind the rider, which leaps up and catches it as it gets there (its own act, pet-acts.ts)
        if (p.phase === 'fall' || s.still) thrown(g, s, from, 'biscuit', p.t, p.len)
        break
      case 'hype':
        if (p.phase === 'roll' || s.still) hypeTrain(g, s, from, p.phase === 'roll' ? p.u : 1, p.t)
        // gone in a puff of steam where it pulled up, as its coins drop into the rider's pocket (the road's)
        else if (!s.still && p.t < 0.5) trainPuff(g, s, from, 1 - p.t / 0.5)
        break
      default:
        // the dares: bolts, the storm, the rod, the tailwind's heart, the coins at a dare's end
        skyDare(g, s, m, p, from)
        break
    }
  }
}

/** Under a cloud's middle, where things hang from it, art px. */
const under = (c: SkyCloud): [number, number] => [c.x + c.w / 2, c.y + c.h * 0.9]
const centre = (c: SkyCloud): [number, number] => [c.x + c.w / 2, c.y + c.h * 0.62]

/** A cloud's trail and puff as it floats in, its ring while it waits to be waved at, its tick once it has been. */
function cloudMarks(g: Paint, s: SkyPropsInput, c: SkyCloud): void {
  const [cx, cy] = centre(c)
  const arrived = s.arrived[c.id]
  if (c.entrance && arrived !== undefined) {
    // an entrance draws its own way in, and its own landing (or a still picture of it)
    const homeX = c.homeX ?? c.x
    const homeY = c.homeY ?? c.y
    drawEntrance(g, { id: c.id, homeX, homeY, w: c.w, h: c.h }, c.entrance, arrived, s.now, s.still, { boxW: s.w, left: homeX, top: homeY, w: c.w, h: c.h, ceiling: s.ceiling ?? 0, floor: s.floor ?? s.h })
  } else if (!s.still && arrived !== undefined) {
    const e = (s.now - arrived) / ARRIVE_MS
    // a short trail of little puffs behind it as it comes in
    if (c.arriving && c.arriving.u < 1) {
      const dx = c.arriving.fromX - cx
      const dy = c.arriving.fromY - cy
      const len = Math.hypot(dx, dy) || 1
      for (let k = 1; k <= 5; k++) {
        const back = k * 7
        const fade = (1 - k / 6) * (1 - c.arriving.u) * 0.85
        g.softDisc(cx + (dx / len) * (back + c.w * 0.3), cy + (dy / len) * (back + c.w * 0.3), 4 - k * 0.5, PUFF, fade)
      }
    }
    // landing: a ring of little puffs bursting out round its bottom and fading
    if (e > 0.8 && e < 1.5) {
      const u = (e - 0.8) / 0.7
      const a = (1 - u) * 0.9
      for (let k = 0; k < 7; k++) {
        const ang = Math.PI * (0.05 + (k / 6) * 0.9)
        const rad = c.w * 0.32 + u * 10
        const x = cx + Math.cos(ang) * rad * (k % 2 ? 1 : -1)
        const y = c.y + c.h * 0.88 + Math.sin(ang) * 3 - u * 2
        g.softDisc(x, y, 3 - u * 1.5, PUFF_SHADE, a * 0.7)
        g.softDisc(x, y - 1, 2.4 - u * 1.2, PUFF, a)
      }
    }
  }
  if (c.ride === 'storm' && c.rumbleAt !== undefined && c.rumbleAt !== null) rumble(g, s, c, (s.now - c.rumbleAt) / RUMBLE_MS)
  const greetedAt = s.greeted[c.id]
  if (greetedAt === undefined) {
    // waiting to be waved at: a soft ring, breathing once every two seconds (held still under Reduce Motion)
    const a = s.still ? 0.4 : 0.28 + 0.22 * (0.5 + 0.5 * Math.sin((s.now / 2000) * TAU))
    if (!c.arriving || c.arriving.u >= 1) {
      g.softArc(cx, cy, c.w * 0.62, c.h * 0.5, 0, TAU, RING, a)
      g.softArc(cx, cy, c.w * 0.62 + 1, c.h * 0.5 + 1, 0, TAU, RING, a * 0.45)
    }
  } else if (s.now - greetedAt < TICK_MS) {
    g.blitC(TICK, c.x + c.w * 0.86, c.y + c.h * 0.36)
  }
}

/**
 * A storm cloud grumbling as its watcher cheers, `u` 0 to 1 through: a short shower under it and one small bolt that
 * shows and fades once (never a flash). Kept above the rider. Still: the bolt and a few drops, held.
 */
function rumble(g: Paint, s: SkyPropsInput, c: SkyCloud, u: number): void {
  if (u < 0 || u >= 1) return
  const x0 = c.x + c.w * 0.2
  const top = c.y + c.h * 0.9
  const floor = s.target ? Math.min(top + 12, s.target.head[1] - 10) : top + 12
  if (floor <= top) return
  if (s.still) {
    g.blitC(BOLT, c.x + c.w * 0.5, Math.min(floor - 3, top + 4))
    for (let k = 0; k < 4; k++) g.softLine(x0 + k * c.w * 0.2, top + 2, x0 + k * c.w * 0.2 - 1, top + 4, RAIN, 0.8)
    return
  }
  const fade = 1 - clamp01((u - 0.7) / 0.3)
  for (let k = 0; k < 7; k++) {
    const fall = ((u * 2.6 + k * 0.37) % 1) * (floor - top)
    const x = x0 + ((k * 5.3) % (c.w * 0.6)) - fall * 0.2
    g.softLine(x, top + fall, x - 1, top + fall + 2, RAIN, 0.75 * fade)
  }
  const b = (u - 0.1) / 0.35
  if (b > 0 && b < 1) g.blitC(BOLT, c.x + c.w * 0.55, top + 3) // drawn whole, then gone: one small bolt, no flashing
}

/** The cowbell swinging on a rope under its sender's cloud, CLANG at the end of each swing. Still: hanging there. */
function cowbell(g: Paint, s: SkyPropsInput, from: SkyCloud | null, t: number): void {
  const [ax, ay] = from ? under(from) : [s.w - 24, 8]
  const amp = s.still ? 0 : 0.9 * Math.min(1, t / 0.2) * (1 - clamp01((t - 1.7) / 0.5))
  const ang = Math.sin((t * TAU) / 0.7) * amp
  const len = 12
  const bx = ax + Math.sin(ang) * len
  const by = ay + Math.cos(ang) * len
  g.r.set(ax, ay, ROPE)
  for (let k = 1; k <= len; k++) g.r.set(ax + Math.sin(ang) * k, ay + Math.cos(ang) * k, ROPE)
  const bell = turnOf(COWBELL_TURNS, -ang)
  const cx = bx + Math.sin(ang) * 6
  const cy = by + Math.cos(ang) * 6
  g.blitC(bell, cx, cy)
  if (s.still || amp < 0.2) return
  // the clang: one ring of sound rolling out either side as it first swings (never a pulse faster than 0.5 Hz), and the word
  const ph = t / 1.1
  if (ph < 1)
    for (let k = 0; k < 2; k++) {
      const rr = 7 + ph * 20 + k * 6
      const a = (1 - ph) * 0.7
      g.softArc(cx, cy, rr, rr * 0.9, -0.85, 0.85, GOLD_LIGHT, a)
      g.softArc(cx, cy, rr, rr * 0.9, Math.PI - 0.85, Math.PI + 0.85, GOLD_LIGHT, a)
    }
  if (t < 1.2) {
    const word = 'CLANG'
    const x = Math.round(cx + 10)
    const y = Math.round(cy - 12 - Math.min(1, t / 0.25) * 3)
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const)
      drawText(g.r, word, x + dx, y + dy, NIGHT)
    drawText(g.r, word, x, y, P('#ffe27a'))
  }
}

/** The disco ball lowered on a string from its sender's cloud, slow beams of colour fanning down from it. */
function disco(g: Paint, s: SkyPropsInput, from: SkyCloud | null, m: Moment, phase: string, u: number): void {
  const [ax, ay] = from ? under(from) : [s.w - 24, 8]
  const k = s.still ? 1 : phase === 'in' ? easeOut(u) : phase === 'out' ? 1 - u : 1
  const by = ay + 16 * k
  for (let y = ay; y < by - 5; y++) g.r.set(ax, y, STRING)
  const t = (s.now - m.at) / 1000
  const ball = discoBall(5, t, s.still)
  g.r.blit(ball, Math.round(ax - ball.w / 2), Math.round(by - ball.h / 2))
  if (s.still) return
  // five beams turning slowly, each in a colour it keeps, stopping short of the riders
  const floor = s.target ? s.target.head[1] - 24 : Infinity
  for (let i = 0; i < 5; i++) {
    const a = t * 0.4 + i * 1.25
    const len = Math.min(1, (floor - by) / (36 + Math.abs(Math.sin(a)) * 50))
    if (len <= 0) continue
    const ex = ax + Math.cos(a) * 70 * len
    const ey = by + (36 + Math.abs(Math.sin(a)) * 50) * len
    g.softLine(ax, by, ex, ey, P(DISCO[i]!), 0.22 * k)
  }
}

/** What a cloud throws: the water bottle, a tip's coins, a banana peel, the compliment's heart, a treat for the pet. */
type Thrown = 'bottle' | 'coins' | 'peel' | 'heart' | 'biscuit'

/**
 * Where the rider's pet is, near enough, from where the rider is: behind them on the road (as far back as the road ahead
 * is in front, and more), a little over it. The pet's own act takes the biscuit from there.
 */
function petSpot(t: SkyTarget): readonly [number, number] {
  const [hx, hy] = t.hands
  const [ax, ay] = t.ahead
  return [hx - (ax - hx) * 2.4, hy + (ay - hy) * 0.6]
}

/** Something thrown from a cloud to the rider over `len` seconds: an arc into their hands, coins, a peel dropping onto the road, a heart drifting over. */
function thrown(g: Paint, s: SkyPropsInput, from: SkyCloud | null, what: Thrown, t: number, len: number): void {
  if (from?.ride === 'ufo') return beamed(g, s, from, what, t, len)
  const [sx, sy] = from ? under(from) : [s.w - 16, 4]
  if (s.still) {
    // a still picture beside the cloud: what's coming, and from whom
    const b = what === 'bottle' ? BOTTLE : what === 'coins' ? COIN[0]! : what === 'peel' ? PEEL_FLAT : what === 'biscuit' ? BISCUIT : HEART
    g.blitC(b, from ? from.x + from.w + 4 : sx - 10, from ? from.y + from.h * 0.6 : sy + 8)
    return
  }
  const target = s.target
  const dest = (k: 'hands' | 'ahead' | 'head'): readonly [number, number] => target?.[k] ?? [s.w * 0.33, s.h * 0.82]
  if (what === 'biscuit') {
    // lobbed high, tumbling end over end, falling faster as it comes down to the pet
    const u = clamp01(t / Math.max(0.1, len))
    const [tx, ty] = target ? petSpot(target) : [s.w * 0.2, s.h * 0.8]
    g.blitC(turnOf(BISCUIT_TURNS, t * 10), lerp(sx, tx, u), lerp(sy, ty, u * u) - Math.sin(u * Math.PI) * 22)
  } else if (what === 'bottle') {
    // held up a moment, then lobbed in an arc
    const u = clamp01((t - 0.3) / Math.max(0.1, len - 0.3))
    if (u <= 0) {
      g.blitC(BOTTLE, sx, sy + 4)
      return
    }
    const [tx, ty] = dest('hands')
    g.blitC(turnOf(BOTTLE_TURNS, t * 14), lerp(sx, tx, u), lerp(sy, ty - 4, u) - Math.sin(u * Math.PI) * 34)
  } else if (what === 'coins') {
    const [tx, ty] = dest('head')
    for (let i = 0; i < 5; i++) {
      const u = clamp01((t - i * 0.1) / Math.max(0.1, len - 0.4))
      if (u <= 0 || u >= 1) continue
      const x = lerp(sx, tx - 6 + i * 3, u)
      const y = lerp(sy, ty + 8, u) - Math.sin(u * Math.PI) * (26 + i * 3)
      g.blitC(coinAt(t + i * 0.15), x, y)
      if (i === 0 && u > 0.1) g.soft(x + 3, y - 3, WHITE, 0.8)
    }
  } else if (what === 'peel') {
    // dropped, spinning, falling faster as it goes, onto the road just ahead
    const u = clamp01(t / Math.max(0.1, len))
    const [tx, ty] = dest('ahead')
    g.blitC(turnOf(PEEL_TURNS, t * 18), lerp(sx, tx, u), lerp(sy + 6, ty, u * u))
  } else {
    // drifting over on a gentle sway
    const u = clamp01(t / Math.max(0.1, len))
    const [tx, ty] = dest('head')
    g.blitC(HEART, lerp(sx, tx, u) + Math.sin(u * Math.PI * 3) * 4, lerp(sy, ty - 12, u))
  }
}

/** How far behind the engine each wagon runs, art px along its way. */
const WAGONS_BEHIND = [14, 25] as const
/** Where the hype train pulls up: over the rider's head and a little ahead, never on them. */
const trainStop = (s: SkyPropsInput): [number, number] => {
  const [hx, hy] = s.target?.head ?? [s.w * 0.33, s.h * 0.82]
  return [hx + 12, hy - 22]
}
/** Which way the hype train runs: toward the rider, from its sender's cloud (left unless the rider is to its right). */
const trainLeft = (s: SkyPropsInput, from: SkyCloud | null): boolean => trainStop(s)[0] <= (from ? under(from)[0] : s.w - 16)

/**
 * The hype train `u` (0 to 1) through its run, `t` s in: a little engine pulling two wagons heaped with coins, out of
 * the sender's cloud and down a gentle dip to over the rider's head, its wheels turning (two frames, four a second),
 * puffs of steam trailing from its chimney; pulled up, the coins hop off the wagons toward the rider (the road drops
 * them in the pocket), and it goes in a puff of steam. Still: the train parked beside the sender's cloud, no steam.
 */
function hypeTrain(g: Paint, s: SkyPropsInput, from: SkyCloud | null, u: number, t: number): void {
  const [sx, sy] = from ? under(from) : [s.w - 16, 4]
  const [tx, ty] = trainStop(s)
  const left = trainLeft(s, from)
  const engine = left ? TRAIN_ENGINE.left : TRAIN_ENGINE.right
  const wagon = left ? TRAIN_WAGON.left : TRAIN_WAGON.right
  // + is behind the engine, across the screen
  const back = left ? 1 : -1
  if (s.still) {
    // parked clear of the cloud, its last wagon short of the cloud's side
    const clear = WAGONS_BEHIND[WAGONS_BEHIND.length - 1]! + 12
    const x = from ? (left ? from.x - clear : from.x + from.w + clear) : sx - 30
    const y = from ? from.y + from.h * 0.62 : sy + 8
    g.blitC(engine[0]!, x, y)
    for (const d of WAGONS_BEHIND) g.blitC(wagon, x + back * d, y + 1)
    return
  }
  // out of the cloud and down to its stop by 80 % of the way, then pulled up while the coins hop off
  const pathAt = (k: number): [number, number] => {
    const e = easeInOut(clamp01(k / 0.8))
    return [lerp(sx, tx, e), lerp(sy + 4, ty, e) + Math.sin(e * Math.PI) * 8]
  }
  const [ex, ey] = pathAt(u)
  // the way it's heading (level once it has pulled up), for setting the wagons behind it
  const [px0, py0] = pathAt(Math.max(0, u - 0.02))
  let dx = ex - px0
  let dy = ey - py0
  const d = Math.hypot(dx, dy)
  if (u >= 0.8 || d < 0.01) {
    dx = -back
    dy = 0
  } else {
    dx /= d
    dy /= d
  }
  const gone = Math.hypot(ex - sx, ey - sy - 4)
  // steam first, behind everything: a few puffs left where the chimney was, fading (none once it's pulled up)
  if (u < 0.8)
    for (let k = 1; k <= 4; k++) {
      const kk = u - k * 0.035
      if (kk <= 0) continue
      const [x, y] = pathAt(kk)
      g.softDisc(x + CHIMNEY[0] * back, y + CHIMNEY[1] - k * 1.5, 1.6 + k * 0.5, PUFF, 0.55 * (1 - k / 5))
    }
  // the wagons, once there's room for them out of the cloud
  for (let w = WAGONS_BEHIND.length - 1; w >= 0; w--) {
    const dist = WAGONS_BEHIND[w]!
    if (gone < dist) continue
    g.blitC(wagon, ex - dx * dist, ey - dy * dist + 1)
  }
  g.blitC(u >= 0.8 ? engine[0]! : engine[Math.floor(t * 4) % 2]!, ex, ey)
  // pulled up: the coins hop off the wagons toward the rider's head
  if (u > 0.8) {
    const k = (u - 0.8) / 0.2
    const [hx, hy] = s.target?.head ?? [s.w * 0.33, s.h * 0.82]
    for (let i = 0; i < 4; i++) {
      const c = clamp01(k * 1.4 - i * 0.12)
      if (c <= 0 || c >= 1) continue
      const x0 = tx + back * WAGONS_BEHIND[i % 2]!
      g.blitC(coinAt(t + i * 0.2), lerp(x0, hx, c), lerp(ty - 3, hy, c) - Math.sin(c * Math.PI) * 10)
    }
  }
  // as the run ends, the steam it goes in starts to gather
  if (u > 0.92) trainPuff(g, s, from, (u - 0.92) / 0.08)
}

/** The puff of steam the hype train goes in, over where it pulled up, `a` (0 to 1) thick. */
function trainPuff(g: Paint, s: SkyPropsInput, from: SkyCloud | null, a: number): void {
  const [tx, ty] = trainStop(s)
  const mid = tx + (trainLeft(s, from) ? 1 : -1) * 12
  for (let k = 0; k < 7; k++) {
    const ang = (k / 7) * TAU
    const x = mid + Math.cos(ang) * 12
    const y = ty + Math.sin(ang) * 4
    g.softDisc(x, y, 5, PUFF_SHADE, 0.6 * a)
    g.softDisc(x, y - 1, 4, PUFF, 0.85 * a)
  }
}

/** Under a UFO's saucer, where its tractor beam starts, art px. */
const saucer = (c: SkyCloud): [number, number] => [c.x + c.w / 2, c.y + c.h * 0.8]

/**
 * What a UFO's watcher sends comes down its tractor beam: a soft see-through cone from under the saucer toward the
 * rider, stopping short above them so it never covers them, and the thing sliding down it, then dropping the last bit
 * into their hands (or onto the road ahead). The beam fades in and out with it, steady, never flickering. Still: a
 * short beam under the saucer with the thing in it.
 */
function beamed(g: Paint, s: SkyPropsInput, from: SkyCloud, what: Thrown, t: number, len: number): void {
  const [sx, sy] = saucer(from)
  const pic = what === 'bottle' ? BOTTLE : what === 'coins' ? COIN[0]! : what === 'peel' ? PEEL_FLAT : what === 'biscuit' ? BISCUIT : HEART
  if (s.still) {
    cone(g, sx, sy, sx, sy + 16, 0.25)
    g.blitC(pic, sx, sy + 10)
    return
  }
  const target = s.target
  const key = what === 'bottle' ? 'hands' : what === 'peel' ? 'ahead' : 'head'
  const [tx, ty] = what === 'biscuit' && target ? petSpot(target) : (target?.[key] ?? [s.w * 0.33, s.h * 0.82])
  // stop above the rider's head (or above the road ahead), never on them
  const stop = Math.max(sy + 6, Math.min(ty, target ? target.head[1] : ty) - 10)
  const k = (stop - sy) / Math.max(1, ty - sy)
  const ex = lerp(sx, tx, Math.min(1, k))
  const a = 0.28 * Math.min(1, t / 0.15) * Math.min(1, (len - t) / 0.15 + 0.2)
  cone(g, sx, sy, ex, stop, a)
  const u = clamp01((t - 0.15) / Math.max(0.1, len - 0.15))
  // down the beam over most of it, then the last drop into their hands
  const [x, y] = u < 0.8 ? [lerp(sx, ex, easeInOut(u / 0.8)), lerp(sy, stop, easeInOut(u / 0.8))] : [lerp(ex, tx, (u - 0.8) / 0.2), lerp(stop, ty - (what === 'bottle' ? 4 : 0), ((u - 0.8) / 0.2) ** 2)]
  if (what === 'coins')
    for (let i = 0; i < 3; i++) g.blitC(coinAt(t + i * 0.15), x - 3 + i * 3, y - i * 4)
  else g.blitC(what === 'bottle' ? turnOf(BOTTLE_TURNS, t * 3) : what === 'peel' ? turnOf(PEEL_TURNS, t * 4) : what === 'biscuit' ? turnOf(BISCUIT_TURNS, t * 4) : pic, x, y)
}

/** The tractor beam: a cone widening down from (x0, y0) to (x1, y1), softly lit, brighter along its edges. */
function cone(g: Paint, x0: number, y0: number, x1: number, y1: number, a: number): void {
  if (a <= 0) return
  const rows = Math.max(1, Math.round(y1 - y0))
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    const cx = lerp(x0, x1, v)
    const half = 4 + v * 7
    for (let dx = -half; dx <= half; dx++) g.soft(cx + dx, y0 + j, BEAM, a * (0.7 + 0.3 * (1 - v)))
    g.soft(cx - half - 1, y0 + j, BEAM_EDGE, a * 1.6)
    g.soft(cx + half + 1, y0 + j, BEAM_EDGE, a * 1.6)
  }
}
