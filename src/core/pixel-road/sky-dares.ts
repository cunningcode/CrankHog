// The dares in the sky (core/hogbucks/moments.ts, PR 4), drawn by sky-props.ts
// into the see-through picture behind the clouds, on the rider's screen and a
// watcher's alike, over the Pixel Road, the map and 3D: the sender's cloud lit
// through a dare's warning, a crackling bolt held up, cheeks puffing a wind,
// a ×2 for a double dare, a cloud frazzled and smoking when its bolt comes
// back off a lightning rod; a storm cloud gathering over the rider and the
// bolt itself, jagged from the sender's cloud with one small white flash where
// it lands; the watchers' thunderstorm darkening the top of the sky and
// raining, a bolt at each strike; and the coins that change hands at the end.
//
// Pure: the same input draws the same pixels; a bolt's shape is fixed by its
// moment's id, so it never flickers. Under Reduce Motion nothing moves or
// flashes: a bolt is a still symbol beside its sender's cloud, the storm's sky
// and rain hold, and nothing pulses.
import { cloudArms, cloudLit, FLASH_MS, isDareMoment, phaseAt, stormNow, type Moment, type Phase } from '../hogbucks/moments'
import { hex, type Pixel } from './color'
import { BOLT_ICON, DARE_INK, TIMES2, TIMES2_BADGE, WIND_ICON } from './dare-props'
import { hash, mod } from './noise'
import { COIN, coinAt, HEART } from './props'
import type { Paint } from './sky-paint'
import type { SkyCloud, SkyPropsInput } from './sky-props'

const TAU = Math.PI * 2
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3
const easeIn = (t: number): number => clamp01(t) ** 3
const P = (c: string): Pixel => hex(c) >>> 0

const WHITE = P('#ffffff')
const GLOW = P('#fff3b0')
const ARC = P(DARE_INK.arc)
const ARC_LIGHT = P(DARE_INK.arcLight)
const STORM = P(DARE_INK.storm)
const STORM_DARK = P(DARE_INK.stormDark)
const STORM_LIGHT = P(DARE_INK.stormLight)
const RAIN = P('#a9bfdc')
const SMOKE = P('#c9ccd1')
const SMOKE_SHADE = P('#8a8f99')
const SOOT = P('#3a3d44')
const PUFF = P('#eef4fb')

/** Under a cloud's middle, where things hang from it or fly out of it; and its middle. */
const under = (c: SkyCloud): [number, number] => [c.x + c.w / 2, c.y + c.h * 0.9]
const centre = (c: SkyCloud): [number, number] => [c.x + c.w / 2, c.y + c.h * 0.62]
/** Where the rider's head is in the sky's picture, or the road's usual place. */
const headOf = (s: SkyPropsInput): readonly [number, number] => s.target?.head ?? [s.w * 0.33, s.h * 0.78]
/** Where a lightning rod's tip stands over the rider's head (dare-moments.ts ROD_TIP_AT, from the head), art px. */
const rodTip = (s: SkyPropsInput): [number, number] => {
  const [hx, hy] = headOf(s)
  return [hx - 16, hy - 16]
}

/** A number from a moment's id, for its bolt's shape: the same id always strikes the same way. */
function idSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % 100_000
}

// The clouds -----------------------------------------------------------------------------------------------------------

/**
 * What a watcher's cloud shows of the dares, behind it: lit through their dare's warning (a steady glow, never a pulse),
 * a ×2 badge while their double dare plays, and what their figure is doing (a crackling bolt held up, wind puffing from
 * them, a ×2 card held over their head, smoke off a frazzled cloud).
 */
export function cloudDares(g: Paint, s: SkyPropsInput, c: SkyCloud): void {
  const [cx, cy] = centre(c)
  const lit = cloudLit(s.moments, c.id, s.now, s.still)
  if (lit > 0) {
    g.softDisc(cx, cy, c.w * 0.56, GLOW, 0.14 * lit)
    g.softArc(cx, cy, c.w * 0.62, c.h * 0.52, 0, TAU, GLOW, 0.85 * lit)
    g.softArc(cx, cy, c.w * 0.62 + 1, c.h * 0.52 + 1, 0, TAU, GLOW, 0.45 * lit)
  }
  if (playingDouble(s.moments, c.id, s.now)) g.blitC(TIMES2_BADGE, c.x + 8, c.y + c.h * 0.42)
  const t = s.still ? 0 : s.now / 1000
  switch (cloudArms(s.moments, c.id, s.now)) {
    case 'point': {
      // the bolt held up in the raised hand, crackling: a soft glow and three sparks going round it
      const hx = c.x + c.w * 0.8
      const hy = c.y + c.h * 0.16
      g.softDisc(hx, hy, 6, GLOW, 0.35)
      g.blitC(BOLT_ICON, hx, hy)
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + (i / 3) * TAU
        g.soft(hx + Math.cos(a) * 6, hy + Math.sin(a) * 5, i % 2 ? ARC_LIGHT : GLOW, 0.9)
      }
      break
    }
    case 'sign':
      // the ×2 card held up over the cloud
      g.blitC(TIMES2, cx, c.y - 2)
      break
    case 'blow':
      if (s.still) g.blitC(WIND_ICON, c.x - 6, c.y + c.h * 0.55)
      else puffs(g, s, c, t)
      break
    case 'zapped':
      frazzle(g, c, t, s.still)
      break
    default:
      break
  }
}

/** A double dare of theirs playing now (its ×2 on their cloud). */
function playingDouble(list: readonly Moment[], watcher: string, now: number): boolean {
  for (const m of list) if (m.from === watcher && m.double && isDareMoment(m.kind) && phaseAt(m, now)) return true
  return false
}

/** Wind puffing from a cloud toward the rider: short streaks setting off from its mouth, each over most of a second. */
function puffs(g: Paint, s: SkyPropsInput, c: SkyCloud, t: number): void {
  const sx = c.x + c.w * 0.3
  const sy = c.y + c.h * 0.58
  const [hx, hy] = headOf(s)
  const dx = hx - sx
  const dy = hy - sy
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  for (let i = 0; i < 3; i++) {
    const ph = mod(t / 0.8 + i / 3, 1)
    const d = 4 + ph * 26
    const off = (i - 1) * 4
    const x = sx + ux * d - uy * off
    const y = sy + uy * d + ux * off
    g.softLine(x, y, x + ux * 6, y + uy * 6, PUFF, 0.8 * (1 - ph))
  }
}

/** A cloud zapped by its own bolt: soot on it, and smoke curling up off it. Under Reduce Motion, one puff, held. */
function frazzle(g: Paint, c: SkyCloud, t: number, still: boolean): void {
  const [cx] = centre(c)
  for (let i = 0; i < 6; i++) g.soft(c.x + c.w * (0.2 + hash(i, 81) * 0.6), c.y + c.h * (0.62 + hash(i, 82) * 0.3), SOOT, 0.8)
  for (let i = 0; i < 3; i++) {
    const ph = still ? 0.3 : mod(t * 0.7 + i / 3, 1)
    const x = cx - 8 + i * 8 + Math.sin(t * 2 + i) * (still ? 0 : 1.5)
    const y = c.y + 6 - ph * 16
    g.softDisc(x + 1, y + 1, 2 + ph * 2, SMOKE_SHADE, 0.6 * (1 - ph))
    g.softDisc(x, y, 1.5 + ph * 2, SMOKE, 0.7 * (1 - ph))
  }
}

// The moments ----------------------------------------------------------------------------------------------------------

/** A dare's moment in the sky (bolt, storm, rod, tailwind, a dare's end): called by drawSkyProps for each one playing. */
export function skyDare(g: Paint, s: SkyPropsInput, m: Moment, p: Phase, from: SkyCloud | null): void {
  switch (m.kind) {
    case 'bolt':
      bolt(g, s, m, p, from)
      break
    case 'rod':
      rod(g, s, m, p, from)
      break
    case 'storm':
      storm(g, s, m)
      break
    case 'tailwind':
      // a small heart drifting over from the sender
      if (s.still || p.t < 2.2) heart(g, s, from, p.t, 2.2)
      break
    case 'pass':
    case 'fail':
      ended(g, s, m, p, from)
      break
    default:
      break
  }
}

/**
 * A storm cloud over the rider: dark puffs gathering (`k` 0 to 1), the darker for `dark`. Steady, never rumbling in place.
 */
function stormCloud(g: Paint, cx: number, cy: number, k: number): void {
  if (k <= 0.05) return
  const R = 3 + 9 * k
  for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * R * 0.75
    const oy = i === 2 ? -R * 0.35 : Math.abs(i - 2) * 1.2
    g.softDisc(cx + ox, cy + oy + 1, R * (i === 2 ? 0.95 : 0.7), STORM_DARK, 0.92)
  }
  for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * R * 0.75
    const oy = i === 2 ? -R * 0.35 : Math.abs(i - 2) * 1.2
    g.softDisc(cx + ox, cy + oy - 1, R * (i === 2 ? 0.8 : 0.55), STORM, 0.95)
  }
  g.softDisc(cx - R * 0.6, cy - R * 0.5, R * 0.3, STORM_LIGHT, 0.9)
}

/**
 * A jagged bolt from (x0, y0) to (x1, y1), its shape fixed by `seed`: a white core with a blue halo, a fork or two off it,
 * see-through by `a`.
 */
function jagged(g: Paint, x0: number, y0: number, x1: number, y1: number, seed: number, a: number, forks = true): void {
  if (a <= 0) return
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  const n = Math.max(3, Math.round(len / 7))
  const nx = -dy / len
  const ny = dx / len
  let px = x0
  let py = y0
  for (let i = 1; i <= n; i++) {
    const u = i / n
    const j = i === n ? 0 : (hash(seed, i) - 0.5) * 12
    const qx = x0 + dx * u + nx * j
    const qy = y0 + dy * u + ny * j
    g.softLine(px - 1, py, qx - 1, qy, ARC, 0.5 * a)
    g.softLine(px + 1, py, qx + 1, qy, ARC, 0.5 * a)
    g.softLine(px, py, qx, qy, WHITE, a)
    if (forks && i < n - 1 && hash(seed, i + 40) > 0.72) g.softLine(qx, qy, qx + nx * (hash(seed, i + 60) - 0.5) * 20 + dx * 0.06, qy + 8 + hash(seed, i + 70) * 6, ARC_LIGHT, 0.7 * a)
    px = qx
    py = qy
  }
}

/** One small white flash where a bolt lands: a white dot and a blue ring, in the strike's first FLASH_MS only. */
function flash(g: Paint, x: number, y: number, e: number): void {
  if (e < 0 || e >= FLASH_MS) return
  const k = 1 - e / FLASH_MS
  g.softDisc(x, y, 4, WHITE, 0.9 * k)
  g.softArc(x, y, 7, 7, 0, TAU, ARC_LIGHT, 0.7 * k)
}

/** How long a bolt is seen after it strikes, s, fading. */
const BOLT_SEEN_S = 0.36

/**
 * A dare's bolt: through the warning a storm cloud gathers over the rider (the sender holds the bolt up, cloudDares);
 * the strike comes jagged from the sender's cloud onto the rider's head with one small white flash, and the cloud hangs
 * on through the effort, thinning away in its pass or fail. Under Reduce Motion: the storm cloud over the rider and a bolt
 * symbol beside the sender's cloud, all the way through.
 */
function bolt(g: Paint, s: SkyPropsInput, m: Moment, p: Phase, from: SkyCloud | null): void {
  const [hx, hy] = headOf(s)
  const cy = Math.max(8, hy - 34)
  if (s.still) {
    stormCloud(g, hx, cy, 1)
    if (from) g.blitC(BOLT_ICON, from.x + from.w + 4, from.y + from.h * 0.6)
    return
  }
  stormCloud(g, hx, cy, p.phase === 'warn' ? easeOut(p.u) : 1)
  if (p.phase === 'strike' && p.t < BOLT_SEEN_S) {
    const [sx, sy] = from ? under(from) : [hx, cy]
    jagged(g, sx, sy, hx, hy - 4, idSeed(m.id), Math.round((1 - p.t / BOLT_SEEN_S) * 8) / 8)
  }
  if (p.phase === 'strike') flash(g, hx, hy - 4, p.t * 1000)
}

/**
 * The lightning rod: the bolt from the sender's cloud hits the rod's tip over the rider (one small flash there), then goes
 * straight back up, zig-zagging, into the sender's cloud, which is left frazzled and smoking (cloudDares). Under Reduce
 * Motion: a bolt symbol beside the sender's cloud.
 */
function rod(g: Paint, s: SkyPropsInput, m: Moment, p: Phase, from: SkyCloud | null): void {
  if (s.still) {
    if (from) g.blitC(BOLT_ICON, from.x + from.w + 4, from.y + from.h * 0.6)
    return
  }
  const [tx, ty] = rodTip(s)
  const [sx, sy] = from ? under(from) : [tx + 30, 4]
  const seed = idSeed(m.id)
  if (p.phase === 'strike') {
    if (p.t > 0.08) jagged(g, sx, sy, tx, ty, seed, Math.round(Math.min(1, 1.6 - p.t * 1.6) * 8) / 8)
    flash(g, tx, ty, p.t * 1000)
    g.softDisc(tx, ty, 4, ARC_LIGHT, 0.6)
  } else {
    // back up the way it came, and into the sender's cloud
    const u = clamp01(p.t / 0.25)
    if (p.t < 0.55) jagged(g, tx, ty, lerp(tx, sx, u), lerp(ty, sy, u), seed + 99, Math.round((1 - Math.max(0, p.t - 0.3) / 0.25) * 8) / 8, false)
    if (u >= 1 && p.t < 1) g.softDisc(sx, sy - 10, 14, ARC_LIGHT, 0.4 * (1 - p.t))
  }
}

/**
 * The watchers' thunderstorm (stormNow): the top of the sky dark with storm cloud from side to side and rain falling to
 * just over the riders, and at each strike a bolt from the cloud onto the rider with one small flash. Under Reduce Motion
 * the cloud and the rain hold still.
 */
function storm(g: Paint, s: SkyPropsInput, m: Moment): void {
  const st = stormNow(s.moments, s.now, s.still)
  if (!st || st.from.id !== m.id) return
  const k = st.amount
  const [hx, hy] = headOf(s)
  // the cloud across the top
  for (let x = -6; x < s.w + 14; x += 13) {
    const y = 6 + hash(x, 91) * 6
    g.softDisc(x, y + 2, 10 + hash(x, 92) * 4, STORM_DARK, 0.85 * k)
    g.softDisc(x + 4, y - 1, 8 + hash(x, 93) * 3, STORM, 0.9 * k)
  }
  // rain falling to just over the riders
  const floor = hy - 24
  const t = s.still ? 0 : s.now / 1000
  const n = Math.round(((70 * k * s.w) / 240) | 0)
  for (let i = 0; i < n; i++) {
    const x = mod(hash(i, 95) * s.w * 2 - t * 40, s.w + 10) - 5
    const y = 14 + mod(hash(i, 96) * 200 + t * (180 + hash(i, 97) * 60), Math.max(1, floor - 14))
    g.softLine(x, y, x - 1, y + 3, RAIN, 0.7 * k)
  }
  if (s.still || !st.strike) return
  const e = st.strike.e
  if (e < BOLT_SEEN_S * 1000) {
    const x0 = hx + (hash(idSeed(m.id), st.strike.index) - 0.5) * 60
    jagged(g, x0, 14, hx, hy - 4, idSeed(m.id) + st.strike.index * 13, Math.round((1 - e / (BOLT_SEEN_S * 1000)) * 8) / 8)
  }
  flash(g, hx, hy - 4, e)
}

/** A heart drifting from the sender's cloud to the rider over `len` s; under Reduce Motion, beside the cloud. */
function heart(g: Paint, s: SkyPropsInput, from: SkyCloud | null, t: number, len: number): void {
  if (s.still) {
    if (from) g.blitC(HEART, from.x + from.w + 4, from.y + from.h * 0.6)
    return
  }
  const [sx, sy] = from ? under(from) : [s.w - 16, 4]
  const [hx, hy] = headOf(s)
  const u = clamp01(t / len)
  g.blitC(HEART, lerp(sx, hx, u) + Math.sin(u * Math.PI * 3) * 4, lerp(sy, hy - 12, u))
}

/**
 * A dare's end: ridden, coins from the sender's cloud to the rider (who keeps the stake); failed, coins from the rider up
 * to the sender's cloud (paid out). A bolt's storm cloud thins away over it. A storm's bolts trade with the storm cloud.
 * Under Reduce Motion, a coin beside the sender's cloud.
 */
function ended(g: Paint, s: SkyPropsInput, m: Moment, p: Phase, from: SkyCloud | null): void {
  const [hx, hy] = headOf(s)
  if (s.still) {
    if (from) g.blitC(COIN[0]!, from.x + from.w + 4, from.y + from.h * 0.6)
    return
  }
  if (m.dare === 'bolt' && !stormNow(s.moments, s.now, false)) stormCloud(g, hx, Math.max(8, hy - 34), 1 - easeIn(p.u))
  const [sx, sy] = from ? under(from) : [hx, 8]
  const pass = m.kind === 'pass'
  // a ridden bolt's coins come once its arcs have gone into the road
  const t0 = pass ? (m.dare === 'bolt' ? 0.1 : 0) : 0.3
  const len = pass ? (m.dare === 'bolt' ? 0.8 : 0.5) : 1.2
  for (let i = 0; i < 5; i++) {
    const u = clamp01((p.t - t0 - i * 0.08) / len)
    if (u <= 0 || u >= 1) continue
    const x = pass ? lerp(sx, hx - 6 + i * 3, u) : lerp(hx - 6 + i * 3, sx, u)
    const y = (pass ? lerp(sy, hy - 14, u) : lerp(hy - 14, sy, u)) - Math.sin(u * Math.PI) * (20 + i * 3)
    g.blitC(coinAt(p.t + i * 0.15), x, y)
  }
}
