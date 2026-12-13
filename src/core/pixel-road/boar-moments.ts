// Boar chases on the Pixel Road (core/hogbucks/boars.ts, drawn from the
// moments, core/hogbucks/moments.ts), round the riders as the dares are: all
// of it under them, in the rider's lane behind them, so a boar never covers a
// rider, the coach or Sir Loin, even as it trots past with its coin.
//
// Through the warning the hedge behind the rider rustles, leaves falling, and
// two eyes glint in its dark; in its last moment the boar crashes out in a
// spray of leaves with its name tag. Then it gallops after the rider (the
// six-frame gallop, ears flapping, snout steam on every stride, a dust trail
// behind) as far back as the chase's track says: red eyes under RED_SHARE
// (latched, never a flicker), a lunge with its jaw snapping under
// LUNGE_SHARE. The Hogfather shakes the ground with his strides, a pixel and
// only on some of them, never under Reduce Motion. A stampede is three or four
// boars at once, staggered. Caught: the lunge, the headbutt on the back wheel
// (the rider's wobble is the sprite's), coins spilling from their pocket, and
// the boar trotting off past them, smug, a coin in its mouth. Escaped: it runs
// out of steam, skids, sits panting with its tongue out, and flops on its
// back. A bacon decoy: a rasher flies off the road and the boar veers after it
// (Sir Loin plays no part in it: he's never in a joke about what he's made of).
//
// Pure: the same moments, clock and stage always draw the same pixels, and
// nothing is made per frame (the frames are baked, boar-art.ts). Under Reduce
// Motion each beat is one still picture, the boar's place stepped once a
// second at most.
import { boarFrames, HEDGE_EYES, INK, RASHER, STEAM, type BoarFrame, type BoarFrames } from './boar-art'
import { BURST_MS, LUNGE_SHARE, RUSTLE_MS, SHAKE_PX, tagText, type BoarTag } from '../hogbucks/boars'
import { chaseNow, phaseAt, playing, type Moment, type Phase } from '../hogbucks/moments'
import { hex, type Pixel } from './color'
import { LEAVES } from './dare-props'
import { drawText, textWidth } from './font'
import { LANE } from './layout'
import type { MomentsStage, RoadMoments } from './moments'
import { hash, mod } from './noise'
import { coinAt, type Block } from './props'
import type { Raster } from './raster'

const px = (c: string): Pixel => hex(c) >>> 0
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3

const NIGHT = px('#1b1d22')
const RED = px(INK.red)
const RED_HOT = px(INK.redHot)
const DUST = px(INK.dust)
const HEDGE = px(INK.hedge)
const HEDGE_D = px(INK.hedgeDark)
const HEDGE_L = px(INK.hedgeLight)
const TAG = px(INK.tag)
const TAG_EDGE = px(INK.tagEdge)
const TAG_TEXT = px(INK.tagText)
const GLINT = px(INK.glint)
const LEAF: readonly Pixel[] = LEAVES.map(px)

/** The gallop's frame rate, frames a second (six frames a stride). */
const GALLOP_FPS = 14
/** The back wheel's back edge, rider space x: where a boar's snout meets the bike. */
const REAR_EDGE = -17

/** The moments' clock in seconds, frozen under Reduce Motion so every still picture holds. */
const clockS = (m: RoadMoments): number => (m.still ? 0 : m.now / 1000)

/** A baked frame's pixels with its anchor at (x, y), facing right (or turned to face left, `flip`). */
function blitFrame(r: Raster, f: BoarFrame, x: number, y: number, flip = false): void {
  const X0 = Math.round(x) - (flip ? f.w - 1 - f.ax : f.ax)
  const Y0 = Math.round(y) - f.ay
  for (let j = 0; j < f.h; j++) {
    const ty = Y0 + j
    if (ty < 0 || ty >= r.h) continue
    for (let i = 0; i < f.w; i++) {
      const p = f.px[j * f.w + (flip ? f.w - 1 - i : i)]!
      if (p >>> 24 === 0) continue
      const tx = X0 + i
      if (tx < 0 || tx >= r.w) continue
      r.px[ty * r.w + tx] = p
    }
  }
}

/** A block's opaque pixels, centred on (cx, cy). */
function blitC(r: Raster, b: Block, cx: number, cy: number): void {
  const X = Math.round(cx - b.w / 2)
  const Y = Math.round(cy - b.h / 2)
  for (let j = 0; j < b.h; j++) {
    const ty = Y + j
    if (ty < 0 || ty >= r.h) continue
    for (let i = 0; i < b.w; i++) {
      const p = b.px[j * b.w + i]!
      if (p >>> 24 === 0) continue
      const tx = X + i
      if (tx < 0 || tx >= r.w) continue
      r.px[ty * r.w + tx] = p
    }
  }
}

/** The ground of the rider's lane at screen column x, art px. */
const laneAt = (s: MomentsStage, x: number): number => s.roadTop(x) + LANE.rider

/** How far behind the back wheel the boar can be drawn at most (the start's gap), art px. */
const spanOf = (s: MomentsStage): number => Math.max(40, Math.min(160, s.riderX - 46))
/** Where the snout is for a gap share (0 at the back wheel, 1 the start's gap). */
const snoutAt = (s: MomentsStage, share: number): number => s.X + REAR_EDGE - 2 - share * spanOf(s)

const sizeOf = (t: BoarTag | undefined, kind: string): BoarTag['size'] => t?.size ?? (kind === 'piglet' ? 'piglet' : kind === 'razorback' ? 'razorback' : kind === 'hogfather' ? 'hogfather' : 'wild')
const framesOf = (t: BoarTag | undefined, kind: string): BoarFrames => boarFrames(sizeOf(t, kind), !!t?.of)

/** A stampede's boars behind its lead: how far back each runs as a share of the boar ahead's length, and its row. */
const HERD_GAP = 0.62
const HERD_ROW: readonly number[] = [0, -2, 1, -1]
/** How far behind the lead a stampede's `i`th boar runs, art px (the ones ahead's lengths, overlapping a little). */
function herdBack(herd: readonly BoarTag[] | undefined, i: number, kind: string): number {
  let back = 0
  for (let k = 0; k < i; k++) back += framesOf(herd?.[k], kind).run[0]!.w * HERD_GAP
  return Math.round(back)
}

// The name tag, steam, dust and leaves --------------------------------------------------------------------------------

/** The name tag hung over a boar: its name in capitals on a dark plate, edged. */
function nameTag(r: Raster, text: string, cx: number, bottom: number): void {
  const w = textWidth(text) + 4
  const x = Math.round(cx - w / 2)
  const y = Math.round(bottom - 9)
  r.rect(x, y, w, 9, TAG_EDGE)
  r.rect(x + 1, y + 1, w - 2, 7, TAG)
  drawText(r, text, x + 2, y + 2, TAG_TEXT)
  // its string down to the boar
  r.set(cx, bottom, TAG_EDGE)
}

/** A puff of dust at (x, y), `u` 0 to 1 through its life. */
function dust(r: Raster, x: number, y: number, u: number, big: number): void {
  if (u >= 1) return
  const rad = (1 + u * 3) * big
  r.blendDisc(x, y - rad * 0.6, rad, DUST, 0.6 * (1 - u))
}

/** Snout steam, drifting back and up from where it was puffed. */
function steam(r: Raster, x: number, y: number, u: number): void {
  if (u >= 1) return
  blitC(r, STEAM[u < 0.4 ? 0 : 1]!, x - u * 6, y - u * 4)
}

/** A leaf, falling or flung, turned by `k`. */
function leaf(r: Raster, x: number, y: number, k: number): void {
  const c = LEAF[k % LEAF.length]!
  r.set(x, y, c)
  r.set(x + (k % 2 === 0 ? 1 : 0), y + (k % 2 === 0 ? 0 : 1), c)
}

// The hedge ----------------------------------------------------------------------------------------------------------

/** The hedge at the roadside a boar bursts out of: round clumps of leaves on the verge, `w` wide, shaking with `shake`. */
function hedge(r: Raster, x: number, base: number, w: number, shake: number, seed: number): void {
  const n = Math.max(3, Math.round(w / 7))
  for (let i = 0; i < n; i++) {
    const cx = x + (i / (n - 1) - 0.5) * w + (i % 2 === 0 ? shake : -shake)
    const rad = w / n + 1.5 + hash(seed, i) * 2
    r.disc(cx, base - rad + 1, rad + 1, NIGHT)
  }
  for (let i = 0; i < n; i++) {
    const cx = x + (i / (n - 1) - 0.5) * w + (i % 2 === 0 ? shake : -shake)
    const rad = w / n + 1.5 + hash(seed, i) * 2
    r.disc(cx, base - rad + 1, rad, HEDGE)
    r.disc(cx - 1, base - rad, rad * 0.6, HEDGE_L)
  }
  // its dark inside, where the eyes are
  r.rect(Math.round(x - w * 0.28), Math.round(base - 6), Math.round(w * 0.56), 5, HEDGE_D)
}

// The chase ----------------------------------------------------------------------------------------------------------

/** Red eyes and an angry brow over a frame's eye. */
function redEyes(r: Raster, f: BoarFrame, x: number, y: number, big: boolean): void {
  const ex = Math.round(x + f.eye[0])
  const ey = Math.round(y + f.eye[1])
  r.rect(ex - (big ? 1 : 0), ey, big ? 3 : 2, big ? 2 : 1, RED)
  r.set(ex, ey, RED_HOT)
  for (let i = -2; i <= (big ? 3 : 2); i++) r.set(ex + i, ey - 2 + (i > 0 ? 1 : 0), NIGHT)
}

/** Smug eyes: half shut, for the trot off with the coin. */
function smugEyes(r: Raster, f: BoarFrame, x: number, y: number): void {
  const ex = Math.round(x + f.eye[0])
  const ey = Math.round(y + f.eye[1])
  r.rect(ex - 1, ey - 1, 3, 1, NIGHT)
  r.rect(ex, ey, 2, 1, NIGHT)
}

/**
 * One boar galloping with its snout at x on the lane's ground: its frame from the clock, the steam and dust of its
 * strides, red eyes when close, a lunge when very close. `seed` keeps a stampede's boars out of step.
 */
function galloper(r: Raster, m: RoadMoments, s: MomentsStage, fr: BoarFrames, x: number, share: number, red: boolean, seed: number, row: number, tag: string | null): void {
  const t = clockS(m) + seed * 0.13
  const lunge = share < LUNGE_SHARE && !m.still
  const g = m.still ? 2 : mod(Math.floor(t * GALLOP_FPS), 6)
  const f = lunge ? fr.lunge[mod(Math.floor(t * 6), 2)]! : fr.run[g]!
  const X = x + (lunge ? 2 : 0)
  const y = laneAt(s, X) + row
  // the dust trail behind: a puff each time a hoof lands, drifting back as the boar runs on
  if (!m.still) {
    const stride = 6 / GALLOP_FPS
    for (let k = 0; k < 3; k++) {
      const age = mod(t, stride) + k * stride
      dust(r, X + f.rear - 2 - age * 18, y, age / (stride * 3), f.w > 50 ? 1.6 : 1)
    }
  }
  blitFrame(r, f, X, y)
  if (red) redEyes(r, f, X, y, f.w > 50)
  // steam from the snout on every stride
  if (!m.still) {
    const stride = 6 / GALLOP_FPS
    const age = mod(t, stride)
    steam(r, X + f.mouth[0] + 1, y + f.mouth[1] - 1, age / stride)
  }
  if (tag) nameTag(r, tag, X + f.top[0], y + f.top[1] - 2)
}

/** A chase's warning and its boars: the hedge, the burst, the gallop. */
function chase(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = chaseNow(m.list, m.now)
  if (!c) return
  const { m: mo, p } = c
  const lead = mo.herd?.[0] ?? mo.boar
  const fr = framesOf(lead, mo.kind)
  const span = spanOf(s)
  const start = s.X + REAR_EDGE - 2 - span
  const seed = idSeed(mo.id)
  if (p.phase === 'warn') {
    const e = p.t * 1000
    const w = Math.max(24, fr.run[0]!.w * 1.05)
    // (all of it on screen, however near the rider sits to the left edge)
    const hx = Math.max(w / 2 + 3, start - fr.run[0]!.ax * 0.4)
    const base = s.roadTop(hx) + 1
    const out = e >= RUSTLE_MS
    // the hedge rustles (shaking a pixel either way, four times a second), leaves dropping; still under Reduce Motion
    const shake = m.still || out ? 0 : mod(Math.floor(e / 125), 2) === 0 ? 1 : -1
    hedge(r, hx, base, w, shake, seed)
    if (!m.still && !out) for (let k = 0; k < 5; k++) leaf(r, hx - w / 2 + hash(seed, k) * w, base - 10 + mod(e / 40 + k * 7, 14), k)
    // two eyes glint in its dark: on from a second in and held (never blinking), and out with the burst
    if ((m.still || e > 1000) && !out) {
      const ex = Math.round(hx - w * 0.28 + HEDGE_EYES[0])
      const ey = Math.round(base - 5)
      r.set(ex, ey, GLINT)
      r.set(ex + 3, ey, GLINT)
      r.set(ex + 1, ey, RED_HOT)
      r.set(ex + 4, ey, RED_HOT)
    }
    if (!out) return
    // the burst: out of the hedge in a leap, down onto the lane, leaves flying, a puff of dust as it lands
    const u = clamp01((e - RUSTLE_MS) / BURST_MS)
    const herd = mo.herd && mo.herd.length > 0 ? mo.herd : null
    const n = herd ? herd.length : 1
    for (let i = n - 1; i >= 0; i--) {
      const t = herd ? herd[i] : mo.boar
      const f = framesOf(t, mo.kind)
      const k = clamp01(u * 1.2 - i * 0.12)
      const x = lerp(hx - 4, start, easeOut(k)) - herdBack(herd ?? undefined, i, mo.kind) * k
      const ground = laneAt(s, x) + (HERD_ROW[i] ?? 0)
      const y = lerp(base - 4, ground, k * k) - Math.sin(k * Math.PI) * 8
      blitFrame(r, f.run[1]!, x, y)
      if (k > 0.85) dust(r, x + f.run[1]!.rear, ground, (k - 0.85) / 0.4, 1)
      if (i === 0 && t) nameTag(r, tagText(t), x + f.run[1]!.top[0], y + f.run[1]!.top[1] - 2)
    }
    if (!m.still) for (let k = 0; k < 10; k++) leaf(r, hx + (hash(seed + 1, k) - 0.5) * w * (0.5 + u * 1.5), base - 8 - Math.sin(u * Math.PI) * (6 + hash(seed + 2, k) * 10) + u * 6, k)
    return
  }
  // the chase: where its track says, stepped once a second under Reduce Motion
  const at = m.still ? Math.floor(m.now / 1000) * 1000 : m.now
  const share = mo.track ? mo.track.shareAt(at) : 1
  const red = mo.track ? mo.track.redAt(at) : false
  const x = snoutAt(s, share)
  const herd = mo.herd && mo.herd.length > 0 ? mo.herd : null
  if (herd) {
    for (let i = herd.length - 1; i >= 0; i--) {
      const t = herd[i]!
      galloper(r, m, s, framesOf(t, mo.kind), x - herdBack(herd, i, mo.kind), share + herdBack(herd, i, mo.kind) / spanOf(s), red && i === 0, i, HERD_ROW[i] ?? 0, i === 0 ? tagText(t) : null)
    }
  } else {
    // a sibling brings the boar it came for, trotting along behind (smaller, out of step)
    if (mo.boar?.of) {
      const small = boarFrames(mo.boar.size, false)
      galloper(r, m, s, small, x - 24, share + 24 / spanOf(s), false, 3, -2, null)
    }
    galloper(r, m, s, fr, x, share, red, 0, 0, mo.boar ? tagText(mo.boar) : null)
  }
}

// How it ended --------------------------------------------------------------------------------------------------------

/** Where the back pocket is on screen (coins come out of it). */
const pocketAt = (s: MomentsStage): [number, number] => [s.X - 3, s.Y - 24 - s.bob]

/** Caught: the lunge, the headbutt, coins spilling onto the road, and the trot off past the rider with one in its mouth. */
function caught(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = playing(m.list, 'caught', m.now)
  if (!c) return
  const { m: mo, p } = c
  const lead = mo.herd?.[0] ?? mo.boar
  const fr = framesOf(lead, 'wildboar')
  const contact = s.X + REAR_EDGE + 1
  const y0 = laneAt(s, contact)
  if (m.still) {
    // the boar at the back wheel, a coin in its mouth, looking pleased with itself
    const f = fr.trot[0]!
    blitFrame(r, f, contact - 2, y0)
    smugEyes(r, f, contact - 2, y0)
    blitC(r, coinAt(0), contact - 2 + f.mouth[0] + 2, y0 + f.mouth[1])
    if (lead) nameTag(r, tagText(lead), contact - 2 + f.top[0], y0 + f.top[1] - 2)
    return
  }
  const t = clockS(m)
  if (p.phase === 'lunge') {
    const f = fr.lunge[mod(Math.floor(t * 8), 2)]!
    blitFrame(r, f, lerp(contact - 6, contact, p.u), y0)
    redEyes(r, f, lerp(contact - 6, contact, p.u), y0, f.w > 50)
    return
  }
  if (p.phase === 'butt') {
    const f = fr.butt
    blitFrame(r, f, contact + 1, y0)
    // a little star of impact at the wheel
    const ix = contact + 2
    const iy = y0 - 6
    for (let k = 1; k <= 3; k++) {
      r.set(ix - k, iy, GLINT)
      r.set(ix + k, iy, GLINT)
      r.set(ix, iy - k, GLINT)
    }
    return
  }
  if (p.phase === 'spill') {
    // coins hop out of the back pocket and land on the road behind; the boar stands and picks one up
    const [qx, qy] = pocketAt(s)
    for (let k = 0; k < 5; k++) {
      const u = clamp01((p.t - k * 0.12) / 0.6)
      if (u <= 0) continue
      const lx = contact - 8 - k * 5
      const x = lerp(qx, lx, u)
      const y = lerp(qy, laneAt(s, lx) - 2, u) - Math.sin(u * Math.PI) * 12
      blitC(r, coinAt(t + k * 0.3), x, y)
    }
    const f = fr.trot[0]!
    blitFrame(r, f, contact - 4, y0)
    if (p.u > 0.55) blitC(r, coinAt(0), contact - 4 + f.mouth[0] + 2, y0 + f.mouth[1])
    if (lead) nameTag(r, tagText(lead), contact - 4 + f.top[0], y0 + f.top[1] - 2)
    return
  }
  // the trot: past the rider (behind them: the rider's sprite goes over it) and off ahead, smug, tail wagging, the coin
  const f = fr.trot[mod(Math.floor(t * 8), 4)]!
  const x = lerp(contact - 4, r.w + 40, p.u * p.u)
  const y = laneAt(s, x)
  blitFrame(r, f, x, y)
  smugEyes(r, f, x, y)
  blitC(r, coinAt(0), x + f.mouth[0] + 2, y + f.mouth[1])
}

/** Escaped: out of steam, it skids, sits panting with its tongue out and steaming, then flops on its back, left behind. */
function escaped(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const e = playing(m.list, 'escaped', m.now)
  if (!e) return
  const { m: mo, p } = e
  const lead = mo.herd?.[0] ?? mo.boar
  const fr = framesOf(lead, 'wildboar')
  const share = mo.track ? mo.track.shareAt(mo.at) : 0.6
  const from = snoutAt(s, share)
  if (m.still) {
    const f = fr.flop[0]!
    blitFrame(r, f, from, laneAt(s, from))
    if (lead) nameTag(r, tagText(lead), from + f.top[0], laneAt(s, from) - f.h - 1)
    return
  }
  // left behind as the rider rides on (slowly, so the beats can be seen)
  const allT = (m.now - mo.at) / 1000
  const x = from - allT * 14
  const y = laneAt(s, x)
  const t = clockS(m)
  const herd = mo.herd && mo.herd.length > 0 ? mo.herd : [lead]
  for (let i = herd.length - 1; i >= 0; i--) {
    const bf = framesOf(herd[i], 'wildboar')
    const bx = x - herdBack(herd as BoarTag[], i, 'wildboar')
    const by = laneAt(s, bx) + (HERD_ROW[i] ?? 0)
    let f: BoarFrame
    if (p.phase === 'skid') {
      f = bf.skid
      dust(r, bx + f.rear + 2, by, p.u, 1.4)
      dust(r, bx - 4, by, clamp01(p.u * 1.3), 1.2)
    } else if (p.phase === 'pant') f = bf.sit[mod(Math.floor(t * 2.5), 2)]!
    else f = bf.flop[mod(Math.floor(t * 4), 2)]!
    blitFrame(r, f, bx, by)
    if (p.phase === 'pant' && i === 0) for (let k = 0; k < 2; k++) steam(r, bx + f.mouth[0], by + f.mouth[1] - 2, mod(t * 1.2 + k * 0.5, 1))
  }
  if (lead && p.phase !== 'flop') nameTag(r, tagText(lead), x + fr.sit[0]!.top[0], y + fr.sit[0]!.top[1] - 2)
}

/** A bacon decoy: the rasher flies off the road onto the verge, and the boar coming veers off after it. */
function decoy(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const d = playing(m.list, 'decoy', m.now)
  if (!d) return
  const { m: mo, p } = d
  const fr = framesOf(mo.boar, 'wildboar')
  const [qx, qy] = pocketAt(s)
  const lx = s.X - 34
  const ly = s.roadTop(lx) - 4
  if (m.still) {
    blitC(r, RASHER, lx, ly)
    const f = fr.trot[0]!
    blitFrame(r, f, lx - 6, ly + 3)
    if (mo.boar) nameTag(r, tagText(mo.boar), lx - 6 + f.top[0], ly + 3 + f.top[1] - 2)
    return
  }
  const t = clockS(m)
  if (p.phase === 'toss') {
    const u = p.u
    blitC(r, RASHER, lerp(qx, lx, u), lerp(qy, ly, u) - Math.sin(u * Math.PI) * 18)
    return
  }
  if (p.phase === 'veer') {
    blitC(r, RASHER, lx, ly)
    // in from behind along the lane, then up off the road after the rasher
    const u = p.u
    const x = lerp(s.X + REAR_EDGE - spanOf(s), lx - 4, Math.min(1, u * 1.3))
    const y = lerp(laneAt(s, x), ly + 3, clamp01((u - 0.45) / 0.4))
    const f = u > 0.85 ? fr.trot[mod(Math.floor(t * 6), 4)]! : fr.run[mod(Math.floor(t * GALLOP_FPS), 6)]!
    blitFrame(r, f, x, y)
    if (mo.boar) nameTag(r, tagText(mo.boar), x + f.top[0], y + f.top[1] - 2)
    return
  }
  // gone: off into the trees behind with it in its mouth (turned away, to the left)
  const x = lx - 4 - p.u * 60
  const f = fr.trot[mod(Math.floor(t * 8), 4)]!
  blitFrame(r, f, x, ly + 3 - p.u * 4, true)
  blitC(r, RASHER, x - f.mouth[0] - 2, ly + 3 - p.u * 4 + f.mouth[1])
}

/** The chases' pictures, under the riders (moments.ts calls this from drawMomentsUnder). */
export function drawBoarsUnder(r: Raster, m: RoadMoments, s: MomentsStage): void {
  decoy(r, m, s)
  escaped(r, m, s)
  chase(r, m, s)
  caught(r, m, s)
}

/**
 * How far the Hogfather shakes the ground this frame, art px: SHAKE_PX for a moment on every other stride while he
 * gallops (about once a second), else 0; never under Reduce Motion.
 */
export function boarShake(m: RoadMoments): number {
  if (m.still) return 0
  const c = chaseNow(m.list, m.now)
  if (!c || c.p.phase !== 'chase') return 0
  const big = c.m.kind === 'hogfather' || c.m.boar?.size === 'hogfather'
  if (!big) return 0
  const stride = 6 / GALLOP_FPS
  const k = Math.floor((m.now / 1000) / stride)
  if (k % 2 !== 0) return 0
  return mod(m.now / 1000, stride) < 0.07 ? SHAKE_PX : 0
}

/** Shakes the finished frame down by `dy` art px (the top row held), for the Hogfather's stride. */
export function shakeFrame(r: Raster, dy: number): void {
  if (dy <= 0) return
  const n = Math.min(dy, r.h - 1) * r.w
  r.px.copyWithin(n, 0, r.px.length - n)
}

/** A moment's phase, for a test. */
export const chasePhase = (mo: Moment, now: number): Phase | null => phaseAt(mo, now)

/** A number from a moment's id: the same id always shakes and scatters the same way. */
function idSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % 100_000
}
