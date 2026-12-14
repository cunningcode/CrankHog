// The extras in the world behind and over the rider: trails off the back
// wheel, pets and auras. Walkers walk on the road where it is behind the rider
// (up or down a hill), at the rider's pace, and stand still when the rider
// does; flyers keep their height off the rider. Trails stream only while the
// rider rolls, and never under Reduce Motion.
import type { AuraKind, PetKind, TrailKind } from '../../wardrobe'
import { bez, fade, mhash, type Pen, type Vec } from './pen'
import { ART, C, CROC, DRAGON, ELDER, HATCH_S, SHARK, dragon, overFtp, tinyText, wing, type Moment } from './shared'
import { fitFlyer, markDragon, markPhoenix, petArt, petGrow } from './pet-acts'

type Draw = (g: Pen, m: Moment, grow: number) => void

/** The road's y (rider space) at x behind or ahead of the rider (where a trail drawn at x really is, shifted back). */
const floor = (g: Pen, x: number): number => -g.ground(x + g.shiftX)
/** A walker's step: its legs move as the rider rolls, and stop with them. */
const pace = (m: Moment): number => (m.moving && !m.still ? m.step : 0)
const easing = (m: Moment): boolean => m.preview || (m.effort !== null && m.effort < 0.5)
const climbing = (m: Moment, at: number): boolean => m.preview || m.gradePct >= at
/** The wings beat with the cadence while pedalling, and glide slowly otherwise. */
const beat = (m: Moment, speed: number): number => (m.preview || !m.moving || m.effort === 0 ? Math.sin(m.t * speed) : Math.sin((m.stroke / 8) * Math.PI * 2))

function dust(g: Pen, t: number, col: string, n: number, speed: number, size: number): void {
  g.use('backfx')
  for (let i = 0; i < n; i++) {
    const age = (t * speed + i * (34 / n)) % 34
    const x = -18 - age * 2.6
    const y = floor(g, x) - 1 - age * 0.35 - mhash(i, 3) * 2
    g.glow(x, y, size + age * 0.12, col, 0.85 - age / 40)
  }
}

export const TRAILS: Readonly<Record<Exclude<TrailKind, 'none' | 'afterimage'>, Draw>> = {
  sixseven(g, m) {
    // sixes and sevens off the back wheel, tumbling up and fading
    g.use('backfx')
    const cols = ['#fffb00', '#a83bff', '#00ffea']
    for (let i = 0; i < 8; i++) {
      const age = (m.t * 0.6 + i * 4.5) % 36
      const x = Math.round(-20 - age * 2.3)
      const y = Math.round(floor(g, x) - 6 - age * 0.9 + Math.sin(age * 0.4 + i) * 2)
      tinyText(g, i % 2 ? '7' : '6', x, y, fade(cols[i % 3]!, 1 - age / 40))
    }
  },
  dust(g, m) {
    dust(g, m.t, '#d8c7a0', 7, 1, 1.4)
  },
  bubbles(g, m) {
    g.use('backfx')
    for (let i = 0; i < 9; i++) {
      const age = (m.t * 0.8 + i * 4) % 36
      const x = -18 - age * 2.2
      const y = -6 - age * 1.1 + Math.sin(age * 0.5 + i) * 2
      const r = 1.4 + mhash(i, 9) * 1.8
      g.ring(x, y, r, r, fade('#bfe9ff', 0.9 - age / 45))
      g.soft(x - r * 0.4, y - r * 0.4, C.white, 0.9 - age / 45)
    }
  },
  rainbow(g, m) {
    g.use('backfx')
    const cols = [C.red, C.orange, C.gold, C.green, '#2997fe', '#7a4bd1']
    for (let x = -18; x > -150; x--) {
      const a = Math.min(1, (x + 150) / 60)
      const w = Math.round(Math.sin((x + m.t * 4) / 9) * 1.5)
      const y0 = floor(g, x)
      cols.forEach((c, i) => g.soft(x, y0 - 11 + i + w, c, 0.92 * a))
    }
  },
  flames(g, m) {
    if (m.noFire) return
    g.use('backfx')
    for (let x = -17; x > -84; x--) {
      const d = (-17 - x) / 67
      const h = (3 + mhash(x, m.t) * 7 + Math.sin(x * 0.7 + m.t) * 2) * (1 - d * 0.9)
      const y0 = floor(g, x)
      for (let y = 0; y < h; y++) {
        const q = y / h
        g.soft(x, y0 - y, q < 0.3 ? C.yellow : q < 0.65 ? '#ff9a3a' : C.red, (1 - d * 0.7) * (1 - q * 0.6))
      }
    }
  },
  lightning(g, m) {
    // always on, the bolts reshaping under twice a second (nothing on the road flashes)
    g.use('backfx')
    for (let b = 0; b < 3; b++) {
      let x = -18
      let y = -7 + b * 2
      const pts: Vec[] = [[x, y]]
      const seed = Math.floor(m.t / 5) * 7 + b
      for (let i = 0; i < 9; i++) {
        x -= 4 + mhash(seed, i) * 5
        y += (mhash(seed + 3, i) - 0.5) * 9
        const road = floor(g, x)
        y = Math.min(road, Math.max(road - 24, y))
        pts.push([x, y])
      }
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1]!
        const [x1, y1] = pts[i]!
        const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0))
        for (let k = 0; k <= n; k++) {
          const px = x0 + ((x1 - x0) * k) / n
          const py = y0 + ((y1 - y0) * k) / n
          g.soft(px, py, '#f4fbff', 0.95)
          g.soft(px, py - 1, '#8fdcff', 0.5)
          g.soft(px, py + 1, '#8fdcff', 0.5)
        }
      }
    }
  },
}

/** The egg hatching on the road behind the rider, `s` seconds in: shaking, cracking, then the shell flying apart. */
export function hatching(g: Pen, s: number): void {
  const x = -30
  const y0 = floor(g, x) - 5
  g.world()
  if (s < HATCH_S * 0.8) {
    const q = s / (HATCH_S * 0.8)
    const wob = Math.round(Math.sin(s * (8 + q * 22)) * (0.5 + q * 1.5))
    g.use('front')
    g.ell(x + wob, y0, 3.7, 5, '#efe6cf')
    g.use('fx')
    for (const [dx, dy] of [
      [-1, -3],
      [1, -1],
      [-2, 1],
      [2, 2],
    ] as const)
      g.dot(x + wob + dx, y0 + dy, '#5f8f4a')
    const crack: Vec[] = [
      [1, -4],
      [2, -3],
      [1, -2],
      [3, -1],
      [2, 1],
      [3, 2],
      [1, 3],
    ]
    g.path(
      crack.slice(0, 2 + Math.floor(q * 5)).map(([dx, dy]): Vec => [x + wob + dx, y0 + dy]),
      '#6b5a3a',
      1,
    )
    g.use('backfx')
    g.glow(x, y0, 6 + q * 6, '#9ff2a8', 0.2 + 0.4 * q * (0.5 + 0.5 * Math.sin(s * 14)))
    return
  }
  // the shell flies apart, with a flash
  const k = Math.min(1, (s - HATCH_S * 0.8) / (HATCH_S * 0.5))
  g.use('front')
  for (const d of [-1, 1]) {
    const hx = x + d * (2 + k * 9)
    const hy = y0 - 2 - Math.sin(k * Math.PI) * 6 + k * 5
    if (k < 1) g.art(d < 0 ? ['w.w.', 'www.', '.ww.'] : ['.w.w', '.www', '.ww.'], { w: '#efe6cf' }, hx, hy, 2, 1)
  }
  g.use('fx')
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    g.soft(x + Math.cos(a) * (3 + k * 12), y0 + Math.sin(a) * (3 + k * 8), i % 2 ? C.white : '#9ff2a8', 1 - k)
  }
  g.use('backfx')
  g.glow(x, y0, 10, '#f4fbff', 0.6 * (1 - k))
}

const PIGEON = { g: '#8a94a8', w: '#c9d1dc', n: '#3f8f86', o: C.orange, b: C.dark, f: '#c0604a', d: '#5b616b' }
const GOOSE = { w: C.white, s: C.shade, o: C.orange, k: C.ink }
const DOG = { b: '#8b4a22', e: '#5e2f14', d: '#5e2f14', k: C.ink, t: C.red }
const CRAB = { w: C.white, k: C.ink, r: C.red, d: C.redD }
const DUCK = { b: '#8a6a4a', d: '#5a3a1e', k: C.ink, o: C.orange }
const DUCKLING = { y: '#f5d33a', k: C.ink, o: C.orange }
const DRONE = { g: '#8a94a8', k: C.dark, c: C.azure, r: C.red }
const GHOST = { w: '#eef3fa', k: C.ink, o: '#5b616b' }
const UFO_GOLD = { c: C.azure, w: C.white, s: '#c9ccd1', d: '#8a94a8', y: C.gold }
const UFO_PALE = { ...UFO_GOLD, y: '#fff3b0' }

/** A pet's picture standing still: its rows, their colours, and where its feet are (the art's anchor). */
export interface PetPicture {
  rows: readonly string[]
  pal: Readonly<Record<string, string>>
  ax: number
  ay: number
}

/**
 * The pets that ride along on a bike with a seat for them (wardrobe/bike-kinds.ts: the tandem's back seat, the
 * cruiser's basket), standing still in the pictures they walk in. The ducks' and the geese's first rides.
 */
export const RIDING_PET_PICTURES: Readonly<Partial<Record<PetKind, PetPicture>>> = {
  pigeon: { rows: ART.pigeon[0]!, pal: PIGEON, ax: 4, ay: 6 },
  dog: { rows: ART.dog[0]!, pal: { b: '#8b4a22', e: '#5e2f14', d: '#5e2f14', k: C.ink, t: C.red }, ax: 8, ay: 5 },
  crab: { rows: ART.crab[0]!, pal: { w: C.white, k: C.ink, r: C.red, d: C.redD }, ax: 4, ay: 6 },
  goose: { rows: ART.goose[0]!, pal: GOOSE, ax: 7, ay: 10 },
  geese: { rows: ART.goose[0]!, pal: GOOSE, ax: 7, ay: 10 },
  ducks: { rows: ART.duck[0]!, pal: { b: '#8a6a4a', d: '#5a3a1e', k: C.ink, o: C.orange }, ax: 4, ay: 6 },
  ghost: { rows: ART.ghost[0]!, pal: { w: '#eef3fa', k: C.ink, o: '#5b616b' }, ax: 5, ay: 7 },
  shark: { rows: ART.shark[0]!, pal: SHARK, ax: 9, ay: 11 },
}

/** What still walks behind when the pet rides on the bike: the ducklings, and the other two geese. */
export function followersOfRidingPet(g: Pen, m: Moment, kind: PetKind, grow: number): void {
  const p = pace(m)
  g.world()
  g.use('front')
  if (kind === 'ducks')
    for (let i = 0; i < 4 + grow; i++) {
      const x = -32 - i * 8
      g.art(ART.duckling[(Math.floor(p / 2) + i) % 2]!, { y: '#f5d33a', k: C.ink, o: C.orange }, x, floor(g, x), 2, 4)
    }
  if (kind === 'geese') [-34, -52].forEach((x, i) => g.art(ART.goose[(Math.floor(p / 2) + i) % 2]!, GOOSE, x, floor(g, x), 7, 10))
}

export const PETS: Readonly<Record<Exclude<PetKind, 'none'>, Draw>> = {
  shark(g, m) {
    const x = -34
    g.use('front')
    petArt(g, ART.shark[Math.floor(pace(m) / 2) % 2]!, SHARK, x, floor(g, x), 9, 11)
  },
  croc(g, m) {
    // flies top cover, propellers turning
    const b = Math.round(Math.sin(m.t * 0.35) * 2)
    g.use('front')
    petArt(g, ART.croc[m.still ? 0 : m.t % 2]!, CROC, -30, -60 + b, 14, 5)
  },
  pigeon(g, m) {
    const x = -32
    g.use('front')
    // it flaps up off the road when you sprint
    if (!m.preview && (m.effort ?? 0) >= 1.5 && !m.still) {
      petArt(g, ART.pigeonFly[m.t % 2]!, PIGEON, x, floor(g, x) - 4, 4, 6)
      return
    }
    const p = pace(m)
    const hop = m.moving && !m.still ? [0, 1, 0, 0][p % 4]! : 0
    petArt(g, ART.pigeon[Math.floor(p / 2) % 2]!, PIGEON, x, floor(g, x) - hop, 4, 6)
  },
  dog(g, m) {
    const x = -36
    g.use('front')
    petArt(g, ART.dog[pace(m) % 2]!, DOG, x, floor(g, x), 8, 5)
  },
  crab(g, m) {
    const x = -32
    g.use('front')
    petArt(g, ART.crab[pace(m) % 2]!, CRAB, x, floor(g, x), 4, 6)
  },
  goose(g, m) {
    const x = -34
    g.use('front')
    petArt(g, ART.goose[Math.floor(pace(m) / 2) % 2]!, GOOSE, x, floor(g, x), 7, 10)
    // it honks when you ease off
    if (easing(m) && !m.still && m.t % 16 < 7) tinyText(g, 'HONK', -40, floor(g, x) - 14 - 10 * petGrow(), C.white)
  },
  ducks(g, m, grow) {
    const p = pace(m)
    g.use('front')
    petArt(g, ART.duck[Math.floor(p / 2) % 2]!, DUCK, -30, floor(g, -30), 4, 6)
    // four ducklings when they come, one more for every 1,000 minutes after (as big as their mother, fed or not)
    for (let i = 0; i < 4 + grow; i++) {
      const x = -30 - (10 + i * 8) * petGrow()
      petArt(g, ART.duckling[(Math.floor(p / 2) + i) % 2]!, DUCKLING, x, floor(g, x), 2, 4, 1, false)
    }
  },
  drone(g, m) {
    const b = Math.round(Math.sin(m.t * 0.5) * 1.5)
    g.use('front')
    petArt(g, ART.drone[m.t % 2]!, DRONE, -26, -50 + b, 5, 3)
    // a flash when you sprint (on the Wardrobe, now and then)
    // one flash every few seconds (nothing on the road blinks)
    const flash = m.preview ? m.t % 20 < 2 : (m.effort ?? 0) >= 1.5 && m.t % 27 < 2
    if (flash) {
      g.use('fx')
      g.glow(-25, -50 + b, 9, C.white, 0.95)
    }
  },
  ghost(g, m) {
    const b = Math.round(Math.sin(m.t * 0.4) * 2)
    g.use('front')
    petArt(g, ART.ghost[Math.floor(m.t / 3) % 2]!, GHOST, -32, -18 + b, 5, 7)
    // brighter at night
    g.use('backfx')
    g.glow(-32, -22 + b, (9 + 3 * m.night) * petGrow(), '#bfe9ff', 0.25 + 0.35 * m.night)
  },
  hatchling(g, m) {
    const x = -30
    const p = pace(m)
    const G = petGrow()
    const hop = (m.moving && !m.still ? [0, 1, 2, 2, 1, 0, 0, 0][p % 8]! : 0) * G
    dragon(g, x, floor(g, x) - 3.2 * G - hop, 0.6 * G, DRAGON, p, { walk: true, shell: true, wingK: 0.5, speed: 1.6, flap: m.still ? 0 : undefined })
    markDragon(x, floor(g, x) - 3.2 * G - hop, 0.6 * G)
  },
  ufo(g, m) {
    const b = Math.round(Math.sin(m.t * 0.4) * 1.5)
    // grown by treats, kept under the sky (its art 4 rows up from where it's placed, 1 down)
    const { y: Y, size: G } = fitFlyer(-71 + b, 4, 1)
    // the beam comes down on a climb (on the Wardrobe, always)
    if (climbing(m, 2)) {
      g.use('fx')
      const p = 0.18 + 0.06 * Math.sin(m.t * 0.7)
      g.poly(
        [
          [9 - 4 * G, Y],
          [9 + 4 * G, Y],
          [26, -1],
          [-8, -1],
        ],
        fade('#b7f0ff', p),
      )
      for (let k = 0; k < 5; k++) {
        // (rising the beam's height; an ungrown UFO's as ever)
        const y = -4 - ((m.t * 2 + k * 13) % (G === 1 ? 60 : Math.max(8, -4 - Y)))
        g.dot(2 + k * 4 + Math.sin(y) * 2, y, fade(C.white, 0.8))
      }
    }
    g.use('front')
    petArt(g, ART.ufo, Math.floor(m.t / 9) % 2 ? UFO_GOLD : UFO_PALE, 9, Y, 6, 4)
  },
  drake(g, m) {
    // puffs smoke when you nail an interval
    const smoke = m.preview ? m.t % 30 < 12 : overFtp(m)
    const { size, y: cy } = fitFlyer(-17 + Math.round(Math.sin(m.t * 0.3) * 1.5), 15 * 0.82, 5 * 0.82, 0.82 * 0.9)
    const x = -40 - 8 * (size - 1)
    dragon(g, x, cy, 0.82 * size, DRAGON, m.t, { speed: 0.9, smoke, flap: beat(m, 0.9) })
    markDragon(x, cy, 0.82 * size)
  },
  geese(g, m) {
    const p = pace(m)
    g.use('front')
    // the lead goose wears the hat, and is drawn first: the two behind are spaced for the size it fitted to
    ;[0, 1, 2].forEach((i) => {
      const x = -34 - 18 * i * petGrow()
      petArt(g, ART.goose[(Math.floor(p / 2) + i) % 2]!, GOOSE, x, floor(g, x), 7, 10, 1, i === 0)
    })
    const G = petGrow()
    if (easing(m) && !m.still && m.t % 12 < 6) tinyText(g, 'HONK', -34 - 12 * G, floor(g, -34 - 18 * G) - 16 - 10 * G, C.white)
  },
  dragon(g, m) {
    // fire over FTP
    const { size, y: cy } = fitFlyer(-50 + Math.round(Math.sin(m.t * 0.25) * 2), 15 * 1.15, 5 * 1.15, 1.15 * 0.9)
    const x = -58 - 8 * (size - 1)
    dragon(g, x, cy, 1.15 * size, DRAGON, m.t, { flap: beat(m, 0.5), fire: overFtp(m) && !m.noFire ? 34 * size : 0 })
    markDragon(x, cy, 1.15 * size)
  },
  elder(g, m) {
    // fire on every climb
    const { size, y: cy } = fitFlyer(-50 + Math.round(Math.sin(m.t * 0.2) * 2), 15 * 1.7, 5 * 1.7, 1.7 * 0.9)
    const x = -92 - 8 * (size - 1)
    dragon(g, x, cy, 1.7 * size, ELDER, m.t, { flap: beat(m, 0.35), fire: climbing(m, 3) && !m.noFire ? 40 * size : 0 })
    markDragon(x, cy, 1.7 * size)
  },
  phoenix(g, m) {
    const { size, y: cy } = fitFlyer(-48 + Math.round(Math.sin(m.t * 0.3) * 2), 18 * 1.1, 8 * 1.1, 1.1)
    const cx = -52 - 8 * (size - 1)
    const s = 1.1 * size
    const f = Math.sin(m.t * 0.55)
    const S = (x: number, y: number): Vec => [cx + x * s, cy + y * s]
    g.use('backfx')
    // its glow and its embers (none where nothing may burn: the bird flies on)
    if (!m.noFire) g.glow(cx, cy, 22 * size, '#ff9a3a', 0.25)
    for (let k = 0; k < (m.noFire ? 0 : 30); k++) {
      const age = (m.t * 1.2 + k * 1.7) % 26
      const x = cx - 6 * s - age * 2.3 * size
      const y = cy + 1 + Math.sin(age * 0.5 + k) * (1 + age * 0.15) * size
      g.soft(x, y, age < 6 ? C.yellow : age < 14 ? '#ff9a3a' : C.red, 1 - age / 26)
    }
    g.use('back')
    wing(g, S(1, -1.6), S(-3, -0.8), 15 * s, f, '#e0383b', null, 1, { dth: -0.14, scallops: 4, feather: true })
    g.use('front')
    g.taper(bez(S(-4, 0.5), S(-10, 3 + f), S(-16, 2 - f), 10), C.red, 2.4 * s, 0.6)
    g.taper(bez(S(-4, 0), S(-11, -2 - f), S(-17, -3 + f), 10), C.orange, 2 * s, 0.6)
    g.ell(cx, cy, 4.8 * s, 2.3 * s, C.orange)
    g.disc(...S(5.4, -3), 1.9 * s, '#ff9a3a')
    g.poly([S(7, -3.4), S(9.4, -2.6), S(7, -2)], C.gold)
    g.line(...S(4.6, -4.6), ...S(2, -7.5), C.gold, 1)
    g.line(...S(5.4, -4.8), ...S(4, -8.2), C.yellow, 1)
    wing(g, S(1.6, -1.4), S(-2.6, -0.4), 16 * s, f, '#ffb347', C.red, 1, { scallops: 4, feather: true })
    g.use('fx')
    g.dot(...S(6, -3.4), C.ink)
    markPhoenix(cx, cy, s)
  },
}

export const AURAS: Readonly<Record<Exclude<AuraKind, 'none'>, Draw>> = {
  farming(g, m) {
    g.use('backfx')
    g.glow(1, -22, 22, '#b04bff', 0.28 + 0.06 * Math.sin(m.t * 0.3))
    g.use('fx')
    for (let k = 0; k < 8; k++) {
      const age = (m.t * 0.7 + k * 5) % 30
      g.soft(-14 + mhash(k, 5) * 30 - age * 0.5, -6 - mhash(k, 6) * 34 - age * 0.9, '#e2a8ff', 1 - age / 30)
    }
    // +1000 now and then, rising off the rider
    const age = m.t % 40
    if (age < 22) tinyText(g, '+1000', -6, Math.round(-46 - age * 0.8), fade('#fffb00', 1 - age / 22))
  },
  raincloud(g, m) {
    g.use('front')
    g.art(ART.cloud, { g: '#8a94a8', w: '#aeb7c4', d: '#5b616b' }, 9, -53, 6, 4)
    g.use('fx')
    for (let k = 0; k < 7; k++) {
      const x = 3 + k * 2
      const y = -48 + ((m.t * 2 + k * 5) % 15)
      g.line(x, y, x, y + 1, fade(C.azure, 0.85), 1)
    }
  },
  gold(g, m) {
    // the glow round the rider is compose.ts's; these are the sparks lifting off
    g.use('fx')
    for (let k = 0; k < 8; k++) {
      const age = (m.t * 0.7 + k * 5) % 30
      const x = -14 + mhash(k, 5) * 30 - age * 0.6
      const y = -6 - mhash(k, 6) * 34 - age * 0.9
      g.soft(x, y, '#fff3b0', 1 - age / 30)
      g.soft(x, y - 1, C.gold, 0.6 - age / 50)
    }
  },
  ascended(g, m) {
    g.use('backfx')
    const p = 0.75 + 0.25 * Math.sin(m.t * 0.4)
    for (let y = -96; y <= 0; y++) {
      const w = 13 + (y + 96) * 0.06
      for (let x = -w; x <= w; x++) g.soft(1 + x, y, '#fff3b0', p * 0.28 * (1 - Math.abs(x) / w) * Math.min(1, (y + 110) / 40))
    }
    g.use('fx')
    for (let k = 0; k < 10; k++) {
      const age = (m.t + k * 7) % 40
      g.soft(-10 + mhash(k, 2) * 22, -2 - age * 2.2, C.white, 1 - age / 40)
    }
  },
}
