// The cast, drawn in pixels from a skeleton: the bike, then the legs solved to
// the pedals with two-bone IK, so the pedalling matches any cadence exactly.
// Each sprite is outlined in the brand's Night and cached by its pose.
//
// Sir Loin keeps his marks where the pixels allow (BRAND.md): the cap in the
// accent with the track's red and white stripes, a flat heavy lid, a monocle
// glint and its cord, and a tusk up in clear air that never touches the snout.
//
// A friend's ghost (a shared ride raced again) is the rider's own figure in
// greys with no hue to speak of, so it is never his pink, the coach's colours
// or your blue; the frame lays it over the road see-through (frame.ts). A friend
// riding at the same time (Ride with friends) rides in their own look.
import { BRAND } from './palettes'
import { alpha, hex, hsl, type Pixel } from './color'
import { clamp, mod } from './noise'
import { riderOf, type Look } from '../wardrobe'
import { Canvas, H, OX, OY, PART, W, type Kit } from './sprite-parts'
import * as Wd from './sprites-wardrobe'
import { SHOP_SPRITES, type Skeleton } from './sprites-shop'
import { rocketPack } from './sprites-shop-more'
import { photoOver, type PhotoBox } from './clav-head'

export type CastKind = 'rider' | 'coach' | 'hog' | 'ghost' | 'friend'
export const CAST_KINDS: readonly CastKind[] = ['rider', 'coach', 'hog', 'ghost', 'friend']

export const PEDAL_FRAMES = 8
export const SPOKE_FRAMES = 3
export const TILT_DEG = 3
export const TILT_MAX = 5
/** Stand on the pedals above this drawn grade, sit again below the lower one, so the pose never flickers. */
export const STAND_ON_PCT = 4.5
export const STAND_OFF_PCT = 3.5
const WHEEL_R_M = 0.34

export type Vec = readonly [number, number]

/** The knee for a hip and a pedal, bending forward, with the bones kept at their lengths (the leg straightens when the pedal is out of reach). */
export function solveKnee(hip: Vec, pedal: Vec, l1: number, l2: number): Vec {
  const dx = pedal[0] - hip[0]
  const dy = pedal[1] - hip[1]
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 1e-6)
  const th = Math.atan2(dy, dx)
  const al = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
  return [hip[0] + Math.cos(th - al) * l1, hip[1] + Math.sin(th - al) * l1]
}

export function pedalFrame(crankRad: number): number {
  return mod(Math.floor((crankRad / (Math.PI * 2)) * PEDAL_FRAMES), PEDAL_FRAMES)
}

/** Spokes cross every quarter turn, so the frames cycle over a quarter of a wheel's travel. */
export function spokeFrame(wheelM: number): number {
  return mod(Math.floor((wheelM / WHEEL_R_M / (Math.PI / 2)) * SPOKE_FRAMES), SPOKE_FRAMES)
}

/** The drawn slope as tilt steps of TILT_DEG, nose up on a climb. */
export function tiltStep(slope: number): number {
  return clamp(Math.round(-Math.atan(slope) / ((TILT_DEG * Math.PI) / 180)), -TILT_MAX, TILT_MAX) || 0
}

export function standingNext(prev: boolean, visualPct: number): boolean {
  return prev ? visualPct > STAND_OFF_PCT : visualPct > STAND_ON_PCT
}

/**
 * The rider's hands off the bars for a moment on a watched ride (core/hogbucks/moments.ts `Gesture`): the near arm
 * raised and waving (`raise` on the way up, then `waveR` and `waveL` either side of `waveUp`), up to catch a bottle,
 * the bottle to the mouth, tossing it back over the shoulder, or both arms windmilling on a banana peel (eight frames).
 * The head and the shoulder stay where the skeleton has them, so the wardrobe's hats and faces stay on.
 */
export type GestureFrame =
  | 'raise'
  | 'waveUp'
  | 'waveR'
  | 'waveL'
  | 'catch'
  | 'drink'
  | 'toss'
  | 'wob0'
  | 'wob1'
  | 'wob2'
  | 'wob3'
  | 'wob4'
  | 'wob5'
  | 'wob6'
  | 'wob7'
  // a wave in a style from the Hogbucks shop (core/hogbucks/flair.ts): a dab, a salute, a flex, finger guns and their
  // kick, the moonwalk's hand on the hat
  | 'dab'
  | 'salute'
  | 'flex'
  | 'guns'
  | 'gunsUp'
  | 'moon'
  // the dares' (PR 4): both arms flexed at the clouds and a thumbs up, swatting mosquitoes, arms stiff in a bolt's
  // x-ray, slumped on the bars after a fail, tucked into a headwind, straining with Sir Loin on the rack, posing for the
  // paparazzi, sitting up in a tailwind
  | 'flexBoth'
  | 'thumbs'
  | 'swat0'
  | 'swat1'
  | 'zap'
  | 'slump'
  | 'tuck'
  | 'strain'
  | 'pose'
  | 'situp'

/** The near arm's elbow and hand for a gesture, from the shoulder (rider space), and whether it's drawn over the head. */
const GESTURE_ARM: Readonly<Record<Exclude<GestureFrame, `wob${number}`>, { elbow: Vec; hand: Vec; front: boolean }>> = {
  raise: { elbow: [3, 0], hand: [6, -6], front: true },
  waveUp: { elbow: [-1, -6], hand: [0, -13], front: true },
  waveR: { elbow: [-1, -6], hand: [4, -12], front: true },
  waveL: { elbow: [-1, -6], hand: [-4, -12], front: true },
  catch: { elbow: [4, -4], hand: [9, -9], front: true },
  drink: { elbow: [7, 3], hand: [7, -3], front: true },
  toss: { elbow: [-4, -4], hand: [-9, -8], front: false },
  dab: { elbow: [4, -6], hand: [10, -13], front: true },
  salute: { elbow: [10, -1], hand: [8, -7], front: true },
  flex: { elbow: [10, 2], hand: [11, -6], front: true },
  guns: { elbow: [6, 3], hand: [13, 4], front: true },
  gunsUp: { elbow: [6, 2], hand: [13, 1], front: true },
  moon: { elbow: [-3, -8], hand: [3, -11], front: true },
  flexBoth: { elbow: [5, -3], hand: [4, -10], front: true },
  thumbs: { elbow: [4, -3], hand: [8, -8], front: true },
  swat0: { elbow: [5, -5], hand: [9, -10], front: true },
  swat1: { elbow: [3, -6], hand: [2, -12], front: true },
  zap: { elbow: [6, -2], hand: [11, -4], front: true },
  slump: { elbow: [3, 7], hand: [7, 10], front: false },
  tuck: { elbow: [5, 6], hand: [8, 10], front: false },
  strain: { elbow: [7, 3], hand: [6, 11], front: false },
  pose: { elbow: [3, 4], hand: [-3, 9], front: false },
  situp: { elbow: [0, 6], hand: [-2, 11], front: false },
}

/**
 * The far arm, where a gesture takes both hands off the bars (from the shoulder): a style's dab, bent up in front of the
 * face; the dares' flex at the clouds and a bolt's x-ray. The rest leave it on the bars.
 */
const GESTURE_FAR: Partial<Record<GestureFrame, { elbow: Vec; hand: Vec }>> = {
  dab: { elbow: [7, -5], hand: [3, -9] },
  flexBoth: { elbow: [-4, -2], hand: [-3, -9] },
  zap: { elbow: [-4, -2], hand: [-9, -4] },
}

/**
 * The near arm's shoulder, elbow and hand for a gesture, rider space (seated or standing): what the dares' x-ray lays its
 * bones along. Null for no gesture, or a windmill.
 */
export function gestureArm(g: GestureFrame | null | undefined, standing: boolean): { shoulder: Vec; elbow: Vec; hand: Vec; far: { elbow: Vec; hand: Vec } | null } | null {
  if (!g || isWobble(g)) return null
  const sh: Vec = standing ? [8, -31] : [5, -31]
  const a = GESTURE_ARM[g]
  const f = GESTURE_FAR[g]
  const at = (d: Vec): Vec => [sh[0] + d[0], sh[1] + d[1]]
  return { shoulder: sh, elbow: at(a.elbow), hand: at(a.hand), far: f ? { elbow: at(f.elbow), hand: at(f.hand) } : null }
}

/** The arms for a windmill frame `k` (0 to 7), from the shoulder: the near arm, and the far one half a turn behind. */
function windmill(k: number): { near: { elbow: Vec; hand: Vec }; far: { elbow: Vec; hand: Vec } } {
  const arm = (a: number) => ({ elbow: [Math.cos(a - 0.5) * 6, Math.sin(a - 0.5) * 6] as Vec, hand: [Math.cos(a) * 11, Math.sin(a) * 11] as Vec })
  const a = (k / 8) * Math.PI * 2
  return { near: arm(a), far: arm(a + Math.PI) }
}

const isWobble = (g: GestureFrame): g is `wob${number}` & GestureFrame => g.startsWith('wob')

/** Where a gesture puts the near hand, rider space (seated, or standing), for what's held in it (a bottle). */
export function gestureHand(g: GestureFrame | null | undefined, standing: boolean): Vec {
  const sh: Vec = standing ? [8, -31] : [5, -31]
  if (!g) return [11, -20]
  const d = isWobble(g) ? windmill(Number(g.slice(3))).near.hand : GESTURE_ARM[g].hand
  return [sh[0] + d[0], sh[1] + d[1]]
}

/** Where the rider's head is, rider space (seated, or standing). */
export const riderHead = (standing: boolean): Vec => (standing ? [12, -34] : [9, -34])

/** An open hand at the end of a waving or catching arm, so it reads as a hand at the road's size. */
function openHand(L: (a: Vec, b: Vec, c: Pixel, th?: number) => void, g: GestureFrame | null, hand: Vec, K: Kit): void {
  if (g === 'waveUp' || g === 'waveR' || g === 'waveL' || g === 'catch' || g === 'salute' || g === 'dab' || g === 'swat0' || g === 'swat1' || g === 'zap') L(hand, [hand[0], hand[1] - 1], K.skin, 2)
  // finger guns: the finger out, the thumb up
  if (g === 'guns' || g === 'gunsUp') {
    L(hand, [hand[0] + 2, hand[1]], K.skin, 1)
    L(hand, [hand[0], hand[1] - 2], K.skin, 1)
  }
  // a fist, and for a thumbs up the thumb standing up off it
  if (g === 'flexBoth' || g === 'thumbs') L(hand, [hand[0] + 1, hand[1]], K.skin, 2)
  if (g === 'thumbs') L([hand[0], hand[1] - 1], [hand[0], hand[1] - 3], K.skin, 1)
}

/**
 * A gesture's arms on a shop bike, from the shoulder the bike seats the rider at: the near arm raised (over the hands it
 * draws on its own bars), or on a peel both arms windmilling. Drawn after the head, nearer than it.
 */
function shopGesture(g: GestureFrame, shoulder: Vec, look: Look, K: Kit, P: (x: number, y: number) => Vec, body: Canvas): () => void {
  const L = (a: Vec, b: Vec, c: Pixel, th = 2) => {
    const A = P(a[0], a[1])
    const B = P(b[0], b[1])
    body.line(A[0], A[1], B[0], B[1], c, th)
  }
  const pen: Wd.Pen = { body, P, L }
  const at = (d: Vec): Vec => [shoulder[0] + d[0], shoulder[1] + d[1]]
  const far = GESTURE_FAR[g]
  const arms = isWobble(g) ? [windmill(Number(g.slice(3))).near, windmill(Number(g.slice(3))).far] : far ? [GESTURE_ARM[g], far] : [GESTURE_ARM[g]]
  return () => {
    for (const a of arms) Wd.arm(pen, look.jersey, K, shoulder, at(a.elbow), at(a.hand))
    openHand(L, g, at(arms[0]!.hand), K)
  }
}

export interface SpriteKey {
  kind: CastKind
  frame: number
  spoke: number
  tilt: number
  standing: boolean
  /** The coach's jersey, from the persona's hue. */
  jerseyHue?: number
  /** The rider's wardrobe (core/wardrobe), a friend's, or a drawn coach's (core/avatar/coaches.ts); Sir Loin and the ghost ignore it. */
  look?: Look
  /**
   * What a shop bike moves with time rather than the pedals (extras/bikes.ts `bikePhase`): the cruiser's basket
   * bouncing, the recumbent's flag, the unicycle's arms, the trolley's shimmying wheel, the Big Wheel's blur. 0 is at rest.
   */
  phase?: number
  /**
   * The secret rider's photo head goes on over this sprite (the renderer has the photo in): the pixel head is left off,
   * the photo covering where it was. Left out, the pixel head is drawn, so a rider is never headless. Nobody else has one.
   */
  photoHead?: boolean
  /** The rider's hands off the bars for a moment (a wave, a bottle, a banana peel); left out, both on the bars. */
  gesture?: GestureFrame
}

/** Pixel parts, kept beside the colours so tests can check how Sir Loin is put together. */
export { PART } from './sprite-parts'

export interface Sprite {
  w: number
  h: number
  /** The anchor (the road contact between the wheels) inside the sprite. */
  ox: number
  oy: number
  px: Uint32Array
  part: Uint8Array
  /** The bounds of its opaque pixels, relative to the anchor. */
  box: { x0: number; y0: number; x1: number; y1: number }
  /** Where the secret rider's photo head goes, art px relative to the anchor (clav-head.ts `photoOver`); nobody else has one. */
  photo?: PhotoBox
}


const NIGHT = hex(BRAND.night)
const BASE = {
  shorts: hex('#2e3a5c'),
  shortsFar: hex('#1f2842'),
  tire: hex('#171b26'),
  spoke: hex('#8a94a8'),
  hub: hex('#c8cfdb'),
}

/**
 * The coach's jersey from their hue. Hues are squeezed into 20°..290° first, so no coach ever rides in a pink,
 * magenta or rose (Sir Loin is the only pink thing on the road, BRAND.md), and they skip 200°..240°, the rider's
 * own Stayer Blue, so the coach never looks like you.
 */
export const JERSEY_HUES = { from: 20, to: 290, skip: [200, 240] } as const
export function coachJersey(hue: number): { jersey: Pixel; shade: Pixel } {
  const [s0, s1] = JERSEY_HUES.skip
  const span = JERSEY_HUES.to - JERSEY_HUES.from - (s1 - s0)
  let h = JERSEY_HUES.from + (mod(hue, 360) / 360) * span
  if (h >= s0) h += s1 - s0
  return { jersey: hsl(h, 0.72, 0.5), shade: hsl(h, 0.72, 0.36) }
}

/** The ghost's greys, kept here so a test can check none of them has a colour. */
export const GHOST_KIT = {
  jersey: '#d6d9de',
  jerseyShade: '#a8acb2',
  shorts: '#7c8088',
  shortsFar: '#5f6269',
  skin: '#e7e8eb',
  skinFar: '#babdc2',
  shoe: '#5f6269',
  frame: '#eff0f2',
  frameFar: '#a8acb2',
  tire: '#4b4e54',
  spoke: '#91959c',
  hub: '#cacdd2',
  helmet: '#f5f6f7',
  stripe: '#babdc2',
} as const

/** Who rides in a look: the rider, a friend riding beside them, and a coach drawn as an avatar. */
const wearsLook = (kind: CastKind): boolean => kind === 'rider' || kind === 'coach' || kind === 'friend'

function kit(k: SpriteKey): Kit {
  if (k.kind === 'ghost') {
    const g = GHOST_KIT
    return {
      jersey: hex(g.jersey), jerseyShade: hex(g.jerseyShade), shorts: hex(g.shorts), shortsFar: hex(g.shortsFar), skin: hex(g.skin), skinFar: hex(g.skinFar), shoe: hex(g.shoe),
      frame: hex(g.frame), frameFar: hex(g.frameFar), tire: hex(g.tire), spoke: hex(g.spoke), hub: hex(g.hub), helmet: hex(g.helmet), stripe: hex(g.stripe), head: 'human',
    }
  }
  if (wearsLook(k.kind) && k.look) return Wd.lookKit(k.look)
  if (k.kind === 'rider')
    return { ...BASE, jersey: hex(BRAND.stayer), jerseyShade: hex('#153f99'), skin: hex('#efb98f'), skinFar: hex('#c9906a'), shoe: hex('#1a2034'), frame: hex('#dfe5ee'), frameFar: hex('#9aa6b8'), helmet: hex('#f2f6fb'), stripe: hex(BRAND.azure), head: 'human' }
  // a coach, or a friend whose look hasn't come: a jersey of their hue
  if (k.kind === 'coach' || k.kind === 'friend') {
    const { jersey, shade } = coachJersey(k.jerseyHue ?? 40)
    return { ...BASE, jersey, jerseyShade: shade, skin: hex('#a8754f'), skinFar: hex('#865a3a'), shoe: hex('#f2f6fb'), frame: hex('#2a2f3c'), frameFar: hex('#1b1f29'), helmet: hex('#1a2034'), stripe: jersey, head: 'human' }
  }
  return hogKit()
}

/** Sir Loin's colours: his hide, his shade, the cap in the accent with the sprinter's stripe (and the rickshaw's passenger's). */
export function hogKit(): Kit {
  return { ...BASE, jersey: hex(BRAND.hog), jerseyShade: hex(BRAND.hogShade), skin: hex(BRAND.hog), skinFar: hex(BRAND.hogShade), shoe: hex('#4a2e36'), frame: hex(BRAND.board), frameFar: hex('#a9b4c4'), helmet: hex(BRAND.azure), stripe: hex(BRAND.sprinter), head: 'hog' }
}

/**
 * Sir Loin's head at (X, Y), square to the screen, before the outline: the snout low at mouth height and its nose, the
 * cap over the crown with its peak forward and its stripes, the ear flopped forward, the tusk up in clear air.
 */
export function hogHead(body: Canvas, X: number, Y: number, K: Kit): void {
  const hr = 6
  body.disc(X, Y, hr, K.skin)
  // the snout, low at mouth height, and the nose on the end of it
  body.rect(X + 3, Y + 1, 6, 4, K.skin, PART.snout)
  body.rect(X + 9, Y + 1, 2, 4, K.skinFar, PART.snout)
  body.rect(X - 3, Y + hr - 1, 6, 1, K.skinFar)
  // the cap over the crown, its peak forward
  for (let dy = -Math.ceil(hr + 1); dy <= -2; dy++) {
    const q = (hr + 0.6) * (hr + 0.6) - dy * dy
    if (q < 0) continue
    const w = Math.round(Math.sqrt(q))
    body.rect(X - w, Y + dy, 2 * w + 1, 1, K.helmet)
  }
  body.rect(X + hr - 1, Y - 3, 4, 1, K.helmet)
  body.rect(X - 6, Y - 3, 12, 1, K.stripe)
  body.rect(X - 5, Y - 4, 10, 1, hex(BRAND.board))
  // the ear, flopped forward over the cap
  body.rect(X - 4, Y - 6, 3, 1, K.skinFar)
  body.rect(X - 3, Y - 5, 3, 1, K.skinFar)
  body.rect(X - 2, Y - 4, 3, 1, K.skinFar)
  // the tusk, up from the jaw into clear air: a row of air between it and the snout
  body.rect(X + 7, Y - 2, 1, 2, hex(BRAND.tusk), PART.tusk)
  body.dot(X + 8, Y - 3, hex(BRAND.tusk), PART.tusk)
}

/** Sir Loin's face after the outline, so it stays crisp: a heavy lid, flat across the eye; a monocle glint and its cord. */
export function hogFace(body: Canvas, X: number, Y: number): void {
  body.rect(X + 1, Y - 1, 4, 1, NIGHT)
  body.rect(X + 2, Y, 2, 1, NIGHT)
  body.dot(X + 4, Y, hex(BRAND.board))
  body.dot(X + 1, Y + 2, NIGHT)
  body.dot(X, Y + 3, NIGHT)
  body.dot(X + 10, Y + 2, NIGHT, PART.snout)
  body.dot(X + 10, Y + 4, NIGHT, PART.snout)
}

export function rasterSprite(key: SpriteKey): Sprite {
  const look = wearsLook(key.kind) ? key.look : undefined
  // a costume (or the skeleton's ribcage) is drawn in stand-in colours, then painted over them (Wd.costume)
  const dressed = look ? Wd.paintedOver(look.jersey) : null
  // the shop's riders: a whole other body (core/wardrobe/riders.ts has what they put over the rest of the look)
  const rider = look ? riderOf(look.jersey) : null
  const K = dressed ? { ...kit(key), jersey: Wd.COSTUME_STAND_IN.jersey, jerseyShade: Wd.COSTUME_STAND_IN.shade } : kit(key)
  const tilt = (key.tilt * TILT_DEG * Math.PI) / 180
  const cs = Math.cos(tilt)
  const sn = Math.sin(tilt)
  const P = (x: number, y: number): Vec => [OX + x * cs - y * sn, OY + x * sn + y * cs]
  const wheels = new Canvas()
  const body = new Canvas()

  // a shop bike (the penny-farthing, the tandem and the rest) draws its own frame and seats the rider on it
  const shop = look ? SHOP_SPRITES[look.bike.frame] : undefined
  let hip: Vec
  let shoulder: Vec
  let head: Vec
  // what a shop bike adds after the outline (Sir Loin's face in the rickshaw), and how far it's spun round (the chair)
  let details: Skeleton['details']
  let turn: Skeleton['turn']
  // a gesture on a watched ride (a wave, a bottle, a banana peel) takes the near hand off the bars; one raised over the
  // head is drawn after it, nearer than the head
  const g = key.kind === 'rider' ? (key.gesture ?? null) : null
  let lateArm: (() => void) | null = null
  if (shop && look) {
    ({ hip, shoulder, head, details, turn } = shop({ key, look, K, P, body, wheels }))
    // a shop bike seats the rider its own way and draws their hands on its own bars: the gesture's arms go over it
    if (g) lateArm = shopGesture(g, shoulder, look, K, P, body)
  } else {
    // wheels, spokes turning in quarter turns
    const r = 7
    const sa = (key.spoke / SPOKE_FRAMES) * (Math.PI / 2)
    for (const hx of [-11, 11]) {
      const [cx, cy] = P(hx, -7)
      wheels.circle(cx, cy, r, K.tire, PART.wheel)
      wheels.circle(cx, cy, r - 1, K.tire, PART.wheel)
      if (look && Wd.wheelExtras(wheels, cx, cy, r, look.bike, hx < 0, K.tire, sa)) continue
      for (const a of [sa, sa + Math.PI / 2]) {
        const dx = Math.cos(a) * (r - 1.5)
        const dy = Math.sin(a) * (r - 1.5)
        wheels.line(cx - dx, cy - dy, cx + dx, cy + dy, K.spoke, 1, PART.wheel)
      }
      wheels.dot(cx, cy, K.hub, PART.wheel)
    }

    // the skeleton, seated or standing
    const st = key.standing
    const BB: Vec = [-1, -6]
    hip = st ? [0, -26] : [-5, -23]
    shoulder = st ? [8, -31] : [5, -31]
    head = K.head === 'hog' ? (st ? [12, -36] : [9, -36]) : st ? [12, -34] : [9, -34]
    const elbow: Vec = st ? [11, -25] : [8, -26]
    const hand: Vec = [11, -20]
    // a gesture takes the near hand off the bars (and on a peel, the far one too); the far arm then shows, to the bars
    const wob = g && isWobble(g) ? windmill(Number(g.slice(3))) : null
    const gArm = g && !isWobble(g) ? GESTURE_ARM[g] : null
    const nearArm = wob ? wob.near : gArm
    const nearElbow: Vec = nearArm ? [shoulder[0] + nearArm.elbow[0], shoulder[1] + nearArm.elbow[1]] : elbow
    const nearHand: Vec = nearArm ? [shoulder[0] + nearArm.hand[0], shoulder[1] + nearArm.hand[1]] : hand
    const styleFar = g ? GESTURE_FAR[g] : undefined
    const farArm: readonly [Vec, Vec] | null = wob
      ? [[shoulder[0] + wob.far.elbow[0], shoulder[1] + wob.far.elbow[1]], [shoulder[0] + wob.far.hand[0], shoulder[1] + wob.far.hand[1]]]
      : styleFar
        ? [[shoulder[0] + styleFar.elbow[0], shoulder[1] + styleFar.elbow[1]], [shoulder[0] + styleFar.hand[0], shoulder[1] + styleFar.hand[1]]]
        : g
          ? [[shoulder[0] + 3, shoulder[1] + 5], hand]
          : null
    const armOverHead = (gArm?.front ?? false) || (wob !== null && wob.near.hand[1] < -6)
    const ang = (key.frame / PEDAL_FRAMES) * Math.PI * 2
    const pedal = (a: number): Vec => [BB[0] + Math.cos(a) * 4, BB[1] + Math.sin(a) * 4]
    const near = pedal(ang)
    const far = pedal(ang + Math.PI)
    const L = (a: Vec, b: Vec, c: Pixel, th = 2) => {
      const A = P(a[0], a[1])
      const B = P(b[0], b[1])
      body.line(A[0], A[1], B[0], B[1], c, th)
    }
    const pen: Wd.Pen = { body, P, L }
    const leg = (p: Vec, isFar: boolean) => {
      const kn = solveKnee(hip, p, 10, 10)
      if (look) return Wd.leg(pen, look.pants, K, { hip, knee: kn, pedal: p, far: isFar, rider })
      L(hip, kn, isFar ? K.shortsFar : K.shorts, 3)
      L(kn, p, isFar ? K.skinFar : K.skin, 2)
      L(p, [p[0] + 3, p[1]], K.shoe, 2)
    }
    if (look) Wd.cape(pen, look.jersey, shoulder)
    leg(far, true)
    L(BB, far, K.frameFar, 1)
    const seatTop: Vec = [-5, -19]
    const headTop: Vec = [7, -18]
    const headBot: Vec = [8, -14]
    const tube = look ? Wd.tubeWidth(look.bike) : 2
    L(BB, seatTop, K.frame, tube)
    L(seatTop, headTop, K.frame)
    L(BB, headBot, K.frame, tube)
    L(headTop, headBot, K.frame)
    L(headBot, [11, -7], K.frame)
    if (look) Wd.fork(pen, look.bike, headBot, [11, -7])
    L(BB, [-11, -7], K.frame, 1)
    L(seatTop, [-11, -7], K.frame, 1)
    L([-8, -21], [-3, -21], K.shorts)
    L(headTop, [9, -20], K.frameFar, 1)
    if (look) {
      Wd.bars(pen, look.bike, K.frameFar)
      Wd.lugs(pen, look.bike, [seatTop, headTop, headBot])
      if (look.bike.frame === 'chariot') Wd.chariot(pen, look.bike)
      // the rocket bike is a road bike with a rocket on a rack over the back wheel (its flame is an extra: extras/bikes.ts)
      if (look.bike.frame === 'rocket') rocketPack(pen, look.bike)
    } else {
      L([9, -20], [12, -20], K.frameFar, 1)
      L([12, -20], [12, -17], K.frameFar, 1)
    }
    // the far arm, in shade behind the torso: only while the near hand is off the bars
    if (farArm) {
      L(shoulder, farArm[0], look && look.jersey.pattern === 'cuirass' ? K.skinFar : K.jerseyShade)
      L(farArm[0], farArm[1], K.skinFar)
    }
    // the torso on a canvas of its own, so a jersey's pattern reaches only its pixels (never a frame in the same white)
    const torso = new Canvas()
    const T = (a: Vec, b: Vec, c: Pixel, th: number) => {
      const A = P(a[0], a[1])
      const B = P(b[0], b[1])
      torso.line(A[0], A[1], B[0], B[1], c, th)
    }
    T(hip, shoulder, K.jersey, 4)
    T([hip[0] + 1, hip[1] + 2], [shoulder[0] + 1, shoulder[1] + 2], K.jerseyShade, 1)
    if (look) Wd.jerseyPattern({ ...pen, body: torso }, look.jersey, K, hip, shoulder)
    body.paste(torso)
    leg(near, false)
    if (look) Wd.tunic(pen, look.pants, hip)
    {
      const c = P(BB[0], BB[1])
      body.circle(c[0], c[1], 2, K.frameFar)
    }
    L(BB, near, K.hub, 1)
    const nearArmDraw = () => {
      if (look) Wd.arm(pen, look.jersey, K, shoulder, nearElbow, nearHand)
      else {
        L(shoulder, nearElbow, K.jersey)
        L(nearElbow, nearHand, K.skin)
      }
      openHand(L, g, nearHand, K)
    }
    if (armOverHead) lateArm = nearArmDraw
    else nearArmDraw()
    if (look && look.bike.frame === 'chariot') Wd.horse(pen, look.bike)
  }

  const [hx, hy] = P(head[0], head[1])
  const X = Math.round(hx)
  const Y = Math.round(hy)
  let photo: PhotoBox | undefined
  if (rider === 'clav') {
    // the approved photo head in place of the head and the helmet both: the photo itself, over the pixel head's box (the
    // renderer draws it), or the pixel head when the photo isn't going on
    const b = Wd.clavHeadBox(X, Y)
    photo = photoOver(b.x - OX, b.y - OY, b.w, b.h)
    if (!key.photoHead) Wd.clavHead(body, X, Y)
  } else if (K.head === 'human') {
    const hr = 3.6
    body.disc(X, Y, hr, K.skin)
    // the shop's riders have no hair of their own
    if (look && !rider) Wd.hair(body, look.body, X, Y)
    if (rider === 'hog-rider') Wd.hogHead(body, X, Y)
    if (!look || !Wd.dome(body, look.helmet, X, Y)) {
      for (let dy = -Math.ceil(hr + 1); dy <= 0; dy++) {
        const q = (hr + 1) * (hr + 1) - dy * dy
        if (q < 0) continue
        const w = Math.round(Math.sqrt(q))
        body.rect(X - w, Y + dy - 1, 2 * w + 1, 1, K.helmet)
      }
      body.rect(Math.round(X + hr), Y - 2, 2, 1, K.helmet)
    }
    if (look) Wd.helmet(body, look.helmet, X, Y, key.spoke)
  } else hogHead(body, X, Y, K)

  // a hand waved over the head is nearer than the head
  lateArm?.()

  if (dressed) {
    // the canvas pixel's centre back to rider space, untilted
    const toRider = (px: number, py: number): Vec => {
      const dx = px - OX
      const dy = py - OY
      return [dx * cs + dy * sn, -dx * sn + dy * cs]
    }
    Wd.costume(body, dressed, toRider, hip, shoulder, look?.body.skin)
  }

  body.outline(NIGHT)

  // details after the outline, so they stay crisp
  if (look) {
    Wd.helmetDetails(body, look.helmet, X, Y, K, look.eyewear, Wd.faceStyle(look.jersey))
    if (look.bike.frame === 'chariot') Wd.horseEye({ body, P, L: () => undefined })
  } else if (K.head === 'human') {
    body.rect(X - 2, Y - 4, 3, 1, K.stripe)
    body.rect(X + 1, Y, 3, 1, NIGHT)
  } else hogFace(body, X, Y)
  details?.(body)

  const px = new Uint32Array(W * H)
  const part = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const b = body.px[i] ?? 0
    const w = wheels.px[i] ?? 0
    if (alpha(b)) {
      px[i] = b
      part[i] = body.part[i] ?? 0
    } else if (alpha(w)) {
      px[i] = w
      part[i] = PART.wheel
    }
  }
  if (turn) turnAbout(px, part, P(turn.axis, 0)[0], turn.angle)
  let x0 = W
  let y0 = H
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (alpha(px[y * W + x] ?? 0)) {
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
      }
  const sprite: Sprite = { w: W, h: H, ox: OX, oy: OY, px, part, box: { x0: x0 - OX, y0: y0 - OY, x1: x1 - OX, y1: y1 - OY } }
  if (photo) sprite.photo = turn ? turnedPhoto(photo, P(turn.axis, 0)[0] - OX, turn.angle) : photo
  return sprite
}

/**
 * The photo head's box turned as turnAbout turns the sprite round its axis (rider-relative x): narrowed by the angle's
 * cosine, and past a half turn the back of the head, turned round.
 */
function turnedPhoto(p: PhotoBox, axis: number, angle: number): PhotoBox {
  const c = Math.cos(angle)
  const k = Math.sign(c || 1) * Math.max(0.2, Math.abs(c))
  const a = axis + (p.x - axis) * k
  const b = axis + (p.x + p.w - axis) * k
  const turned: PhotoBox = { x: Math.min(a, b), y: p.y, w: Math.abs(b - a), h: p.h }
  if (k < 0) turned.back = true
  return turned
}

/**
 * Turns a finished sprite round a vertical axis at canvas column `axis` by `angle` radians, the way a card turns: each
 * column pulled in toward the axis by the angle's cosine, the far side of a half turn mirrored, never thinner than a
 * fifth of its width (the office chair spinning at the top of a climb).
 */
function turnAbout(px: Uint32Array, part: Uint8Array, axis: number, angle: number): void {
  const c = Math.cos(angle)
  const k = Math.sign(c || 1) * Math.max(0.2, Math.abs(c))
  const src = px.slice()
  const srcPart = part.slice()
  px.fill(0)
  part.fill(0)
  for (let x = 0; x < W; x++) {
    const from = Math.round(axis + (x - axis) / k)
    if (from < 0 || from >= W) continue
    for (let y = 0; y < H; y++) {
      px[y * W + x] = src[y * W + from]!
      part[y * W + x] = srcPart[y * W + from]!
    }
  }
}

/** Sprites by pose, oldest dropped first once it holds `max`. A ride uses a few dozen. */
/** Sprites one rider cycles through on a stretch of road: eight pedal frames by three spoke frames, at two tilts. */
export const SPRITES_PER_RIDER = 48

export class SpriteCache {
  private readonly map = new Map<string, Sprite>()
  private max: number
  constructor(private readonly least = 256) {
    this.max = least
  }
  get size(): number {
    return this.map.size
  }
  /** Room for a cast of `riders` (friends riding along make it bigger), never under what it started with. */
  fit(riders: number): void {
    this.max = Math.max(this.least, riders * SPRITES_PER_RIDER)
  }
  /** Lets every sprite go, for when the view closes or the ride ends. */
  clear(): void {
    this.map.clear()
  }
  get(k: SpriteKey): Sprite {
    const look = wearsLook(k.kind) ? k.look : undefined
    // the photo head changes only the secret rider's sprite
    const photo = k.photoHead && look && riderOf(look.jersey) === 'clav' ? 1 : 0
    const key = `${k.kind}|${k.frame}|${k.spoke}|${k.tilt}|${k.standing ? 1 : 0}|${k.kind === 'coach' ? Math.round(k.jerseyHue ?? 40) : ''}|${k.kind === 'rider' ? (k.gesture ?? '') : ''}|${look ? Wd.lookKey(look) : ''}|${k.phase ?? 0}|${photo}`
    let s = this.map.get(key)
    if (s) {
      this.map.delete(key)
      this.map.set(key, s)
      return s
    }
    s = rasterSprite(k)
    this.map.set(key, s)
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value
      if (oldest !== undefined) this.map.delete(oldest)
    }
    return s
  }
}
