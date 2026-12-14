// The crew page's pixel scenes, in the Pixel Road's world and palette
// (BRAND.md, "The Pixel Road"): the crew's banner, everyone standing in their
// kit under a start arch; the race poster's skyline, the bike course's hills
// (a triathlon's whole day as one landscape: the lake, the bike's hills, the
// run's path, each under its leg in the poster's bar); and the line-up, everyone on the road to the finish arch in the order of
// their predicted bike splits. Pure: the page blits the art
// (features/community/crew/).
import { Art } from '../avatar/art'
import type { Pose } from '../avatar/animate'
import { drawBackdrop, drawFigureLayers, figurePhoto } from '../avatar/figure'
import { petAlone } from '../avatar/pets'
import type { PhotoBox } from '../pixel-road/clav-head'
import { alpha, blue, green, hex, mix, pack, red, type Pixel } from '../pixel-road/color'
import { petFlies, type PetAct } from '../pixel-road/extras/pet-acts'
import type { Pen } from '../pixel-road/extras/pen'
import { bannerPet, bannerPetX, blankPetState } from './banner-pets'
import { BRAND } from '../pixel-road/palettes'
import type { ProfilePoint } from '../routes/model'
import { petSize, type Look, type PetKind } from '../wardrobe'

const NIGHT = hex(BRAND.night)
const BEAM = hex('#1b2c4f')
const TRIM = hex('#f2c230')
const POST = hex('#d9dee6')

// ---------- the crew's banner ----------

export const BANNER_W = 320
export const BANNER_H = 104
/** The banner's ground line: where everyone's feet are, art px from the top. */
export const BANNER_G = 98
/** The arch's two posts: the left edge of each, art px, and how wide they are. */
export const BANNER_POSTS = [10, BANNER_W - 18] as const
export const POST_W = 8
/** The arch's beam, where the page writes the crew's name. */
export const BEAM_BOX = { x: 22, y: 4, w: BANNER_W - 44, h: 14 } as const
/** Just over a rider's helmet on the banner, art px down: where the page hangs their name when they're pointed at. */
export const BANNER_HEAD_TOP = BANNER_G - 79

const STAND: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'down', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }

/** Half the room the race clock takes under the beam's middle, art px: nobody stands there while it hangs. */
export const CLOCK_HALF = 36

/**
 * Where each rider stands across the banner (their middle, art px), at most twelve. With the race clock hanging,
 * they stand either side of it, the extra one on the left.
 */
export function bannerSpots(n: number, clock = false): number[] {
  const k = Math.min(12, Math.max(0, n))
  if (k === 0) return []
  const left = 46
  const right = BANNER_W - 46
  const spread = (a: number, b: number, m: number) => Array.from({ length: m }, (_, i) => Math.round(m === 1 ? (a + b) / 2 : a + ((b - a) * i) / (m - 1)))
  if (!clock) return k === 1 ? [BANNER_W / 2] : spread(left, right, k)
  const mid = BANNER_W / 2
  const l = Math.ceil(k / 2)
  return [...spread(left, mid - CLOCK_HALF - 12, l), ...spread(mid + CLOCK_HALF + 12, right, k - l)]
}

/**
 * The crew under a start arch: sky by the time of day (0 day .. 1 night), the arch with its beam (the page writes the
 * name on it) and a race clock hanging from it, and the riders standing in a row, each in their pose (their own
 * avatar clock's, so they breathe, blink and wave; standing still when none is given).
 */
// the banner's stage (sky, hills, posts, beam), drawn once for each light of day and kept: only the riders move
const stages = new Map<number, Art>()
function bannerStage(night: number): Art {
  let art = stages.get(night)
  if (art) return art
  art = new Art(BANNER_W, BANNER_H)
  drawStage(art, night)
  if (stages.size >= 8) stages.clear()
  stages.set(night, art)
  return art
}

/**
 * What the crew's Hogbucks put on the banner (core/hogbucks/crew-pot.ts): hog of the week's crown, and what the captain
 * bought from the pot.
 */
export interface BannerHogbucks {
  /** Per rider, in the looks' order: wearing hog of the week's crown. */
  crowned?: readonly boolean[]
  /** What the crew pot bought: 'crew-banner' (the bunting), 'crew-boar', 'crew-jersey' (the sashes). */
  upgrades?: readonly string[]
  /** The crew's colour for the bunting and the sashes (crewColour). */
  colour?: string
  /** The time, ms, for the bunting's flutter and the boar's snort. */
  t?: number
  /** Under Reduce Motion: the bunting hangs still, the boar doesn't snort, and the pets stand still. */
  still?: boolean
  /** The crew-mates' pets playing behind them (banner-pets.ts); left out: yes. */
  pets?: boolean
}

export function drawCrewBanner(looks: readonly Look[], night: number, poses: readonly (Pose | null)[] = [], clock = false, photoHead = false, hog: BannerHogbucks = {}): Art {
  const art = new Art(BANNER_W, BANNER_H)
  art.px.set(bannerStage(night).px)
  const ups = hog.upgrades ?? []
  const colour = hex(hog.colour ?? CREW_COLOURS[0]!)
  const t = hog.still ? 0 : (hog.t ?? 0)
  // behind the riders: the bunting under the beam, and the boar at the left post's foot
  if (ups.includes('crew-banner')) drawBunting(art, colour, t, night)
  if (ups.includes('crew-boar')) drawBoar(art, BOAR_X, BANNER_G, t, !!hog.still)
  // the crew-mates' pets, playing behind them under the arch
  if (hog.pets !== false) drawBannerPets(art, looks, hog.t ?? 0, !!hog.still)
  const sash = ups.includes('crew-jersey')
  // the riders, the middle ones in front
  const spots = bannerSpots(looks.length, clock)
  const order = spots.map((x, i) => ({ x, i })).sort((a, b) => Math.abs(b.x - BANNER_W / 2) - Math.abs(a.x - BANNER_W / 2))
  for (const { x, i } of order) {
    const pose = poses[i] ?? STAND
    const { body, arms } = drawFigureLayers(looks[i]!, pose, BANNER_G, { photoHead })
    // the crew's sash across the kit, under the arms
    if (sash) drawSash(body, looks[i]!, pose, BANNER_G, colour)
    body.paste(arms)
    // the figure's middle is at x 80 of its own picture
    art.paste(body, x - 80, 0)
    // hog of the week's crown, sat on the helmet
    if (hog.crowned?.[i]) drawCrown(art, x + pose.sway, crownFoot(pose))
  }
  return art
}

// ---------- the crew-mates' pets on the banner ----------

/** Where the pets run, art px: from inside the left post to inside the right one. */
export const PET_RUN = { from: BANNER_POSTS[0] + POST_W + 20, to: BANNER_POSTS[1] - 20 } as const
/** A walker's feet on the banner, art px down: a step behind the riders' ground line. */
export const PET_FEET = BANNER_G - 3
/** Where a pet may reach: under the beam (a full one's crown too), down to the ground. */
export const PET_ROOM = { sky: BEAM_BOX.y + BEAM_BOX.h + 3, ground: BANNER_G } as const
/** Each flyer's height on the banner, art px down: its middle (the ghost and the UFO by their feet, as they're drawn). */
const FLY_Y: Partial<Record<PetKind, number>> = { drone: 40, ghost: 58, ufo: 38, drake: 46, dragon: 46, elder: 50, phoenix: 44, croc: 42 }
/** A flyer's height on the banner, art px down. */
export const petFlyY = (kind: PetKind): number => FLY_Y[kind] ?? 44

const petNow = blankPetState()
const petAct: PetAct = { kind: 'flip', s: 0 }

/**
 * Every crew-mate's pet (banner-pets.ts), drawn into the banner before the riders so they're always behind them, each
 * as big as its treats have made it, the biggest furthest back, facing the way it runs.
 */
function drawBannerPets(art: Art, looks: readonly Look[], ms: number, still: boolean): void {
  const pets = looks.flatMap((l, i) => (l.pet.kind === 'none' || i >= 12 ? [] : [{ pet: l.pet, n: 0, i }]))
  pets.forEach((p, n) => (p.n = n))
  pets.sort((a, b) => petSize(b.pet.fed ?? 0) - petSize(a.pet.fed ?? 0) || a.n - b.n)
  for (const { pet, n } of pets) {
    const s = bannerPet(n, pets.length, pet.kind, ms, still, petNow, petAct)
    const x = bannerPetX(s, PET_RUN.from, PET_RUN.to)
    const y = petFlies(pet.kind) ? petFlyY(pet.kind) + s.bob : PET_FEET
    const pen = petAlone(pet, x, y, still ? 0 : ms / 110, BANNER_W, BANNER_H, s.act, still, PET_ROOM)
    if (pen) layMirrored(art, pen, x, !s.right)
  }
}

/** Lays a pet's layers over the banner, mirrored about `cx` when it faces left (the pictures face right). */
function layMirrored(art: Art, pen: Pen, cx: number, mirror: boolean): void {
  for (const l of ['pet', 'petfx', 'back', 'front', 'backfx', 'fx'] as const) {
    const b = pen.drawn[l]
    if (b.x1 < b.x0) continue
    const src = pen.layers[l]
    for (let y = Math.max(0, b.y0); y <= Math.min(art.h - 1, b.y1); y++)
      for (let x = b.x0; x <= b.x1; x++) {
        const p = src[y * pen.w + x] ?? 0
        const a = alpha(p)
        if (!a) continue
        const tx = mirror ? 2 * cx - x : x
        if (tx < 0 || tx >= art.w) continue
        const i = y * art.w + tx
        if (a === 255) {
          art.px[i] = p
          continue
        }
        const d = art.px[i] ?? 0
        const q = a / 255
        art.px[i] = pack(Math.round(red(d) * (1 - q) + red(p) * q), Math.round(green(d) * (1 - q) + green(p) * q), Math.round(blue(d) * (1 - q) + blue(p) * q)) >>> 0
      }
  }
}

// ---------- the crew's Hogbucks on the banner ----------

/** The crews' colours, for the bunting and the sashes: none pink (only Sir Loin is) and none the rider's own blue. */
export const CREW_COLOURS = ['#f2c230', '#3d9b4f', '#e8862a', '#1fa39a', '#7a5cd6'] as const

/** A crew's colour, from its id or name: the same on every device. */
export function crewColour(key: string): string {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0
  return CREW_COLOURS[h % CREW_COLOURS.length]!
}

/** Hog of the week's crown, row by row: o gold, l its shine, d its shadow, g and t the jewels on its band. */
export const CROWN_ROWS = ['l...l...l', 'o..ooo..o', 'oo.ooo.oo', 'ooooooooo', 'dgdotodgd', 'ddddddddd'] as const
const CROWN_INK: Readonly<Record<string, string>> = { o: '#f2c230', l: '#ffe48a', d: '#b8860b', g: '#3d9b4f', t: '#1fa39a' }
export const CROWN_W = CROWN_ROWS[0].length
export const CROWN_H = CROWN_ROWS.length
/** The crown's colours, by its rows' letters (and its outline), for anything that draws it from CROWN_ROWS. */
export const CROWN_COLOURS: Readonly<Record<string, string>> = { ...CROWN_INK, outline: BRAND.night }

/** The crown drawn once, outlined, kept: pasted on each frame. */
const CROWN_ART = (() => {
  const a = new Art(CROWN_W + 2, CROWN_H + 2)
  CROWN_ROWS.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && a.dot(x + 1, y + 1, hex(CROWN_INK[ch]!))))
  a.outline(NIGHT)
  return a
})()

/** The crown's foot on a rider standing in `pose` on the banner: a pixel into the top of the helmet, art px down. */
export const crownFoot = (pose: Pose): number => BANNER_G - 78 - pose.breath + (pose.slump ? 1 : 0)

/** Draws the crown with its middle at `cx` and its bottom row at `foot`. */
export function drawCrown(art: Art, cx: number, foot: number): void {
  art.paste(CROWN_ART, Math.round(cx) - 1 - (CROWN_W >> 1), Math.round(foot) - CROWN_H)
}

/** Bunting strung under the beam from post to post, sagging a little, its pennants fluttering slowly (still at `t` 0). */
function drawBunting(art: Art, colour: Pixel, t: number, night: number): void {
  const dim = (c: Pixel) => (night >= 0.75 ? mix(c, NIGHT, 0.35) : c)
  const rope = mix(POST, NIGHT, 0.5)
  const x0 = BANNER_POSTS[0] + POST_W
  const x1 = BANNER_POSTS[1] - 1
  const top = BEAM_BOX.y + BEAM_BOX.h + 2
  const sagAt = (x: number) => top + Math.round(4 * 4 * ((x - x0) / (x1 - x0)) * (1 - (x - x0) / (x1 - x0)))
  for (let x = x0; x <= x1; x++) art.dot(x, sagAt(x), rope)
  const inks = [dim(colour), dim(TRIM), dim(hex(BRAND.board))]
  let k = 0
  for (let x = x0 + 4; x + 6 <= x1 - 2; x += 10, k++) {
    const y = sagAt(x + 3) + 1
    // the tip swings a pixel either way, once every few seconds
    const sway = t === 0 ? 0 : Math.round(Math.sin(t / 900 + k * 0.7))
    const ink = inks[k % 3]!
    for (let r = 0; r < 5; r++) {
      const w = 6 - Math.round((r * 6) / 5)
      const off = Math.round((r * sway) / 4)
      art.rect(x + Math.round((6 - w) / 2) + off, y + r, Math.max(1, w), 1, ink)
    }
  }
}

/** Where the crew's boar stands: in front of the left post's foot, clear of the first rider. */
const BOAR_X = 0
const BOAR_W = 34
const BOAR_H = 22
/** The boar, drawn once and kept: a big friendly brown boar facing into the banner, a bristly ridge down its back. */
const BOAR_ART = (() => {
  const a = new Art(BOAR_W, BOAR_H)
  const hide = hex('#7a4e2d')
  const dark = hex('#4f311c')
  const belly = hex('#9c6b43')
  const snout = hex('#a9744a')
  const disc = hex('#5e3b22')
  const ivory = hex('#efe6cf')
  const g = BOAR_H - 1
  const body = [
    [15, g - 10, 12, 6],
    [21, g - 11, 7, 6],
  ] as const
  // the far legs, the body with its shoulder hump, the belly
  a.rect(8, g - 6, 3, 6, dark)
  a.rect(23, g - 6, 3, 6, dark)
  for (const [cx, cy, rx, ry] of body) a.ellipse(cx, cy, rx, ry, hide)
  a.ellipse(15, g - 7, 9, 3, belly)
  // the ridge: dark bristles along the top of the back, taller over the shoulders
  for (let x = 5; x <= 25; x++) {
    let top = g
    for (const [cx, cy, rx, ry] of body) if (Math.abs(x - cx) <= rx) top = Math.min(top, Math.round(cy - ry * Math.sqrt(1 - ((x - cx) / (rx + 0.35)) ** 2)))
    a.dot(x, top, dark)
    if (x % 2 === 0) a.dot(x, top - 1, dark)
    if (x % 2 === 0 && x >= 16 && x <= 24) a.dot(x, top - 2, dark)
  }
  // the near legs and the hooves
  a.rect(11, g - 6, 3, 6, hide)
  a.rect(20, g - 6, 3, 6, hide)
  for (const x of [8, 11, 20, 23]) a.rect(x, g, 3, 1, NIGHT)
  // the head, the snout and its flat end, the nostrils
  a.ellipse(27, g - 11, 5, 5, hide)
  a.rect(30, g - 12, 3, 5, snout)
  a.rect(32, g - 12, 1, 5, disc)
  a.dot(32, g - 11, NIGHT)
  a.dot(32, g - 9, NIGHT)
  // a tusk curving up out of the jaw, an eye under a heavy brow, a pointed ear
  a.dot(30, g - 6, ivory)
  a.dot(31, g - 7, ivory)
  a.dot(31, g - 8, ivory)
  a.dot(28, g - 13, NIGHT)
  a.rect(27, g - 14, 3, 1, dark)
  a.rect(24, g - 16, 3, 1, dark)
  a.rect(24, g - 17, 2, 1, dark)
  a.dot(24, g - 18, dark)
  // a curly tail
  a.dot(3, g - 12, hide)
  a.dot(2, g - 13, hide)
  a.dot(1, g - 12, hide)
  a.dot(2, g - 11, hide)
  a.outline(NIGHT)
  return a
})()

/** The boar beside the arch, its feet on `ground`; every seven seconds a slow snort puffs from its snout. */
function drawBoar(art: Art, x: number, ground: number, t: number, still: boolean): void {
  art.paste(BOAR_ART, x, ground - BOAR_H + 1)
  if (still) return
  const phase = t % 7000
  if (phase > 900) return
  // a puff that grows and fades over most of a second, once
  const r = phase < 300 ? 1 : phase < 600 ? 2 : 3
  const puff = mix(hex(BRAND.board), NIGHT, phase < 600 ? 0.1 : 0.35)
  const px = x + BOAR_W + 1
  const py = ground - 9
  art.dot(px, py, puff)
  if (r > 1) art.dot(px + 1, py - 1, puff)
  if (r > 2) art.dot(px + 2, py, puff)
}

/** The torso's half-width at height `o` on the avatar (as avatar/figure.ts has it: the hem is 25, the shoulders 46). */
function torsoHalf(o: number, female: boolean): number {
  if (female) return o <= 26 ? 9 : o <= 29 ? 8 : o <= 33 ? 7 : o <= 37 ? 8 : 9
  return o <= 26 ? 8 : o <= 31 ? 7 : o <= 35 ? 8 : o <= 38 ? 9 : 10
}

/**
 * The crew's sash across a rider's kit, from the shoulder on the left of the picture to the hip on the right (the other
 * way across the back), on the figure's body layer before its arms go on: only over the torso, never the face. Side on,
 * none.
 */
export function drawSash(body: Art, look: Look, pose: Pose, g: number, colour: Pixel): void {
  if (Math.abs(pose.turn) < 0.5) return
  const female = look.body.sex === 'female'
  const dir = pose.turn > 0 ? 1 : -1
  const cx = 80 + pose.sway
  const edge = mix(colour, NIGHT, 0.35)
  for (let o = 27; o <= 45; o++) {
    const y = g - o - pose.breath
    const hw = torsoHalf(o, female)
    const u = (o - 27) / 18
    const mid = Math.round(cx + dir * ((torsoHalf(27, female) - 1) * (1 - u) - (torsoHalf(45, female) - 1) * u))
    for (let dx = -1; dx <= 1; dx++) {
      const x = mid + dx
      if (Math.abs(x - cx) > hw - 1 || !alpha(body.get(x, y))) continue
      body.dot(x, y, dx === 1 ? edge : colour)
    }
  }
}

/**
 * Where the secret rider's photo head goes on the banner, for whoever wears it (avatar/figure.ts `figurePhoto`), in the
 * order they stand front to back, so a nearer rider's goes over a farther one's. Drawn over the picture by the page
 * with `drawCrewBanner(…, photoHead)`; the hair can go up over the beam's wood, under the name the page writes on it.
 */
export function bannerPhotos(looks: readonly Look[], poses: readonly (Pose | null)[] = [], clock = false): PhotoBox[] {
  const spots = bannerSpots(looks.length, clock)
  const order = spots.map((x, i) => ({ x, i })).sort((a, b) => Math.abs(b.x - BANNER_W / 2) - Math.abs(a.x - BANNER_W / 2))
  const out: PhotoBox[] = []
  for (const { x, i } of order) {
    const p = figurePhoto(looks[i]!, poses[i] ?? STAND, BANNER_G)
    if (p) out.push({ ...p, x: p.x + x - 80 })
  }
  return out
}

function drawStage(art: Art, night: number): void {
  drawBackdrop(art, night, BANNER_G)
  // the posts, a shadow side each, feet on the grass
  for (const x of BANNER_POSTS) {
    art.rect(x, 4, POST_W, BANNER_G - 4, POST)
    art.rect(x + POST_W - 2, 4, 2, BANNER_G - 4, mix(POST, NIGHT, 0.3))
    art.rect(x - 1, BANNER_G - 3, 10, 3, mix(POST, NIGHT, 0.45))
  }
  // the beam, trimmed top and bottom
  art.rect(BEAM_BOX.x - 6, BEAM_BOX.y - 2, BEAM_BOX.w + 12, BEAM_BOX.h + 4, BEAM)
  art.rect(BEAM_BOX.x - 6, BEAM_BOX.y - 2, BEAM_BOX.w + 12, 1, TRIM)
  art.rect(BEAM_BOX.x - 6, BEAM_BOX.y + BEAM_BOX.h + 1, BEAM_BOX.w + 12, 1, TRIM)
  // checkered flags at its ends
  for (const x0 of [BEAM_BOX.x - 4, BEAM_BOX.x + BEAM_BOX.w - 4])
    for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) art.dot(x0 + x, BEAM_BOX.y + 1 + y * 3, (x + y) % 2 ? NIGHT : hex(BRAND.board))
}

// ---------- the race poster's skyline ----------

export const SKYLINE_W = 480
export const SKYLINE_H = 72

/**
 * The bike course as a skyline along the foot of the race's poster: its hills in two greens on a clear background,
 * the road along the top and the aid stations' flags, so the poster reads as the course itself.
 */
export function drawSkyline(profile: readonly ProfilePoint[], night: number, aidKm: readonly number[] = []): Art {
  const art = new Art(SKYLINE_W, SKYLINE_H)
  const lengthM = profile.at(-1)?.distM ?? 0
  const ys = skylineYs(profile)
  if (!ys) return art
  const cols = SKYLINE_W
  const dim = (c: string) => (night >= 0.75 ? mix(hex(c), NIGHT, 0.35) : hex(c))
  for (let x = 0; x < cols; x++) {
    const y = ys[x]!
    art.rect(x, y + 1, 1, SKYLINE_H - y - 1, dim('#6aae4c'))
    art.rect(x, y + 6, 1, SKYLINE_H - y - 6, dim('#5f9a55'))
    art.rect(x, y + 14, 1, SKYLINE_H - y - 14, dim('#4f8547'))
    art.rect(x, y - 1, 1, 2, dim('#6b6f7a'))
    if (x % 9 < 3) art.dot(x, y - 1, hex(BRAND.board))
  }
  for (const km of aidKm) {
    const x = Math.round(((km * 1000) / lengthM) * cols)
    if (x <= 0 || x >= cols) continue
    const y = ys[x]!
    art.rect(x, y - 10, 1, 10, dim('#d9dee6'))
    art.rect(x + 1, y - 10, 4, 3, hex('#e0383b'))
  }
  return art
}

/** The skyline's ground down every column (art px; the road runs along the row above), or null for a course too short to draw. */
export function skylineYs(profile: readonly ProfilePoint[]): number[] | null {
  const lengthM = profile.at(-1)?.distM ?? 0
  if (profile.length < 2 || lengthM <= 0) return null
  const cols = SKYLINE_W
  const perCol = lengthM / cols
  const eles = new Float64Array(cols)
  let k = 0
  for (let c = 0; c < cols; c++) {
    const d = (c + 0.5) * perCol
    while (k < profile.length - 1 && profile[k + 1]!.distM < d) k++
    eles[c] = profile[k]!.ele
  }
  const smooth = Array.from(eles, (_, c) => {
    let s = 0
    let n = 0
    for (let j = Math.max(0, c - 4); j <= Math.min(cols - 1, c + 4); j++) {
      s += eles[j]!
      n++
    }
    return s / n
  })
  const lo = Math.min(...smooth)
  const span = Math.max(Math.max(...smooth) - lo, 80)
  const top = 14
  return smooth.map((e) => Math.round(SKYLINE_H - 6 - ((e - lo) / span) * (SKYLINE_H - 6 - top)))
}

// ---------- a triathlon's day as one landscape along the poster's foot ----------

/** Where each leg's box sits across the poster, as shares of its width (the legs bar's own layout). */
export interface StripSpans {
  swim: readonly [number, number]
  bike: readonly [number, number]
  run: readonly [number, number]
}

/** Half a transition area's width, art px: T1 and T2 stand on the line between two legs' boxes. */
const T_HALF = 6
/** How far the beach runs up from the lake to T1, art px. */
const SHORE = 26
const SWIM_ARCH = '#2f6fd6'
const FINISH_ARCH = '#e0383b'
/** How tall an arch stands over the ground, art px (posts, then its beam): the highest ground keeps room for it. */
const ARCH_H = 22

/** A profile's heights at `n` evenly spaced points along it, m. */
function sampled(profile: readonly ProfilePoint[], n: number): number[] {
  const lengthM = profile.at(-1)?.distM ?? 0
  if (n <= 0) return []
  if (profile.length < 2 || lengthM <= 0) return Array.from({ length: n }, () => profile[0]?.ele ?? 0)
  const out: number[] = []
  let k = 0
  for (let c = 0; c < n; c++) {
    const d = ((c + 0.5) / n) * lengthM
    while (k < profile.length - 1 && profile[k + 1]!.distM < d) k++
    out.push(profile[k]!.ele)
  }
  return out
}

/**
 * The landscape's layout: where T1 and T2 stand (art px across), the ground's height down every column (art px; the
 * bike's hills, the run's path and the flat transition areas, one line with no step anywhere), and the lake's
 * surface. Heights share one scale, so a run lower than the bike sits lower.
 */
export function stripLayout(bike: readonly ProfilePoint[], run: readonly ProfilePoint[] | null, spans: StripSpans): { t1: number; t2: number; ys: number[]; waterY: number } {
  const w = SKYLINE_W
  const t1 = Math.round(((spans.swim[1] + spans.bike[0]) / 2) * w)
  const t2 = Math.round(((spans.bike[1] + spans.run[0]) / 2) * w)
  const b = sampled(bike, Math.max(1, t2 - T_HALF - (t1 + T_HALF)))
  const bikeStart = b[0] ?? 0
  const bikeEnd = b.at(-1) ?? bikeStart
  const r = run && run.length > 1 ? sampled(run, Math.max(1, w - (t2 + T_HALF))) : Array.from({ length: Math.max(1, w - (t2 + T_HALF)) }, () => bikeEnd)
  const eles = new Array<number>(w)
  for (let x = 0; x < w; x++) {
    if (x <= t1 + T_HALF) eles[x] = bikeStart
    else if (x < t2 - T_HALF) eles[x] = b[x - (t1 + T_HALF)] ?? bikeEnd
    else if (x < t2 + T_HALF) eles[x] = (bikeEnd + (r[0] ?? bikeEnd)) / 2
    else eles[x] = r[x - (t2 + T_HALF)] ?? r.at(-1) ?? bikeEnd
  }
  // smoothed across everything, so the legs run into each other with no wall
  const smooth = eles.map((_, c) => {
    let s = 0
    let n = 0
    for (let j = Math.max(0, c - 4); j <= Math.min(w - 1, c + 4); j++) {
      s += eles[j]!
      n++
    }
    return s / n
  })
  const land = smooth.slice(Math.max(0, t1 - T_HALF))
  const span = Math.max(Math.max(...land) - Math.min(...land), 80)
  // the lowest ground stands a little way up, so the lake under the swim has some depth
  const lo = Math.min(...land) - span * 0.3
  // the highest ground leaves room for an arch standing on it (a summit finish, a bike starting at its top)
  const top = ARCH_H + 2
  const ys = smooth.map((e) => Math.round(SKYLINE_H - 4 - ((e - lo) / (span * 1.3)) * (SKYLINE_H - 4 - top)))
  return { t1, t2, ys, waterY: (ys[t1] ?? SKYLINE_H - 8) + 3 }
}

/**
 * A triathlon's day along the foot of its poster, one landscape under the legs bar: the lake under the swim with its
 * buoys, the beach running up to the swim exit's arch at T1, the bike course's hills with the road along their top
 * and its aid stations' flags, the T2 arch, the run's path, and the finish arch at the end.
 */
export function drawRaceStrip(bike: readonly ProfilePoint[], run: readonly ProfilePoint[] | null, spans: StripSpans, night: number, aidKm: readonly number[] = []): Art {
  const art = new Art(SKYLINE_W, SKYLINE_H)
  if (bike.length < 2) return art
  const { t1, t2, ys, waterY } = stripLayout(bike, run, spans)
  const dim = (c: string) => (night >= 0.75 ? mix(hex(c), NIGHT, 0.35) : hex(c))
  const landFrom = t1 - T_HALF
  const shoreFrom = Math.max(0, landFrom - SHORE)
  for (let x = 0; x < SKYLINE_W; x++) {
    if (x < landFrom) {
      // the lake, and the beach running up out of it
      const sandY = sandTop(ys, t1, x)
      if (sandY < SKYLINE_H) art.rect(x, sandY, 1, SKYLINE_H - sandY, dim('#d8c38a'))
      for (let y = waterY; y < Math.min(sandY, SKYLINE_H); y++) art.dot(x, y, y < waterY + 5 ? dim('#3d7fc4') : y < waterY + 12 ? dim('#3470b0') : dim('#2b5f98'))
      if (x < shoreFrom - 2 && (x + Math.floor(x / 7)) % 6 === 0) art.rect(x, waterY + 2 + (x % 3), 2, 1, dim('#9cc8f0'))
      continue
    }
    const y = ys[x]!
    art.rect(x, y + 1, 1, SKYLINE_H - y - 1, dim('#6aae4c'))
    art.rect(x, y + 6, 1, SKYLINE_H - y - 6, dim('#5f9a55'))
    art.rect(x, y + 14, 1, SKYLINE_H - y - 14, dim('#4f8547'))
    if (x < t2) {
      // the bike's road, with its dashes
      art.rect(x, y - 1, 1, 2, dim('#6b6f7a'))
      if (x % 9 < 3) art.dot(x, y - 1, hex(BRAND.board))
    } else art.rect(x, y - 1, 1, 2, dim('#c9a46a'))
  }
  // the swim's buoys
  for (let x = 8; x < shoreFrom - 6; x += 18) {
    art.rect(x, waterY - 3, 3, 3, dim('#f08a2c'))
    art.dot(x + 1, waterY - 4, dim('#ffd08a'))
  }
  // the bike's aid stations
  const lengthM = bike.at(-1)?.distM ?? 0
  for (const km of aidKm) {
    if (lengthM <= 0) break
    const x = Math.round(t1 + T_HALF + ((km * 1000) / lengthM) * (t2 - T_HALF - (t1 + T_HALF)))
    if (x <= t1 + T_HALF || x >= t2 - T_HALF) continue
    const y = ys[x]!
    art.rect(x, y - 10, 1, 10, dim('#d9dee6'))
    art.rect(x + 1, y - 10, 4, 3, dim(FINISH_ARCH))
  }
  // an arch: each post down to its own ground (on a slope neither floats), the beam level over the higher one
  const arch = (x: number, color: string, w: number) => {
    const left = ys[x]!
    const right = ys[Math.min(SKYLINE_W - 1, x + w - 1)]!
    const beam = Math.max(0, Math.min(left, right) - (ARCH_H - 2))
    art.rect(x, beam, 2, left - beam, dim(color))
    art.rect(x + w - 2, beam, 2, right - beam, dim(color))
    art.rect(x, Math.max(0, beam - 2), w, 3, dim(color))
    art.rect(x + 2, Math.max(0, beam - 1), w - 4, 1, dim('#f7f0e0'))
  }
  arch(t1 - T_HALF, SWIM_ARCH, 12)
  arch(t2 - T_HALF, SWIM_ARCH, 12)
  arch(SKYLINE_W - 16, FINISH_ARCH, 14)
  return art
}

/** The top of the beach's sand at column `x` (it runs up out of the lake to T1), art px down; SKYLINE_H where there's none yet. */
function sandTop(ys: readonly number[], t1: number, x: number): number {
  const landFrom = t1 - T_HALF
  const shoreFrom = Math.max(0, landFrom - SHORE)
  const t = x < shoreFrom ? 0 : (x - shoreFrom) / Math.max(1, landFrom - shoreFrom)
  const s = t * t * (3 - 2 * t)
  return Math.round(SKYLINE_H + (ys[landFrom]! - SKYLINE_H) * s)
}

/**
 * Where the day's stages stand along the landscape, art px across: the swim from the lake's far side to the shallows,
 * up the beach through the swim exit's arch to T1, the bike between the transition areas, and the run from T2 to the
 * finish arch's middle.
 */
export function stripMarks(layout: { t1: number; t2: number }): { swimFrom: number; swimTo: number; bikeFrom: number; bikeTo: number; runFrom: number; finish: number } {
  const shoreFrom = Math.max(0, layout.t1 - T_HALF - SHORE)
  return { swimFrom: 6, swimTo: Math.max(8, shoreFrom - 4), bikeFrom: layout.t1 + T_HALF, bikeTo: layout.t2 - T_HALF, runFrom: layout.t2 + T_HALF, finish: SKYLINE_W - 9 }
}

/** The ground's top at column `x` (the beach's sand, or the land under the road), art px down, and whether it's still the lake there. */
export function stripGround(layout: { t1: number; ys: readonly number[]; waterY: number }, x: number): { y: number; water: boolean } {
  const X = Math.max(0, Math.min(SKYLINE_W - 1, Math.round(x)))
  if (X >= layout.t1 - T_HALF) return { y: layout.ys[X]! - 1, water: false }
  const sand = sandTop(layout.ys, layout.t1, X)
  return sand <= layout.waterY ? { y: sand, water: false } : { y: layout.waterY, water: true }
}

/** Where each leg's box sits across the bar when it's laid out side by side, from the legs' lengths (a leg never thinner than a fifth). */
export function stripSpansFrom(m: { swim: number; bike: number; run: number }): StripSpans {
  const grow = [m.swim, m.bike, m.run].map((x, _, all) => {
    const total = all.reduce((s, v) => s + v, 0)
    return total > 0 ? Math.max(0.2, x / total) : 1
  })
  const sum = grow[0]! + grow[1]! + grow[2]!
  const a = grow[0]! / sum
  const b = a + grow[1]! / sum
  return { swim: [0, a], bike: [a, b], run: [b, 1] }
}

// ---------- the line-up: everyone's predicted finish, on the road to the line ----------

export const LINEUP_W = 480
export const LINEUP_H = 150
/** Where the front row's feet stand, art px down. */
export const LINEUP_FEET = 136
/** The finish arch's middle, art px across: the fastest rider stands under it. */
export const LINEUP_FINISH = 438

/** The line-up's stage: sky by the time of day, hills, the road to the finish, and the finish arch on the right. */
export function drawLineup(night: number): Art {
  const art = new Art(LINEUP_W, LINEUP_H)
  drawBackdrop(art, night, LINEUP_H - 4)
  const dim = (c: string) => (night >= 0.75 ? mix(hex(c), NIGHT, 0.35) : hex(c))
  // the road, from the left edge to beyond the line, with its dashes
  art.rect(0, LINEUP_FEET - 10, LINEUP_W, 14, dim('#6b6f7a'))
  art.rect(0, LINEUP_FEET - 11, LINEUP_W, 1, dim('#8a8f9a'))
  for (let x = 0; x < LINEUP_W; x += 16) art.rect(x, LINEUP_FEET - 4, 8, 1, hex(BRAND.board))
  // the finish line across the road, checkered
  for (let y = LINEUP_FEET - 10; y < LINEUP_FEET + 4; y++) for (let x = 0; x < 4; x++) art.dot(LINEUP_FINISH + x - 2, y, (x + y) % 2 ? NIGHT : hex(BRAND.board))
  // the arch: two posts and a checkered banner
  for (const x of [LINEUP_FINISH - 30, LINEUP_FINISH + 26]) {
    art.rect(x, 14, 4, LINEUP_FEET - 14, POST)
    art.rect(x + 3, 14, 1, LINEUP_FEET - 14, mix(POST, NIGHT, 0.3))
  }
  art.rect(LINEUP_FINISH - 32, 10, 64, 12, BEAM)
  for (let y = 0; y < 2; y++) for (let x = 0; x < 28; x++) art.rect(LINEUP_FINISH - 28 + x * 2, 12 + y * 4, 2, 4, (x + y) % 2 ? NIGHT : hex(BRAND.board))
  art.rect(LINEUP_FINISH - 32, 10, 64, 1, TRIM)
  art.rect(LINEUP_FINISH - 32, 21, 64, 1, TRIM)
  return art
}

/**
 * Where each rider stands in the line-up, as shares of its width: the fastest pinned under the finish arch, the
 * slowest pinned on the left, and everyone between where their predicted time puts them. All the same time: evenly
 * spaced, in the order given.
 */
export function lineupSpots(timesS: readonly number[], finishShare = LINEUP_FINISH / LINEUP_W): number[] {
  const n = timesS.length
  if (n === 0) return []
  if (n === 1) return [finishShare]
  const left = 0.08
  const lo = Math.min(...timesS)
  const hi = Math.max(...timesS)
  if (hi - lo < 1) return timesS.map((_, i) => finishShare - (i / (n - 1)) * (finishShare - left))
  return timesS.map((t) => finishShare - ((t - lo) / (hi - lo)) * (finishShare - left))
}
