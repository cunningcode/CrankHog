import * as THREE from 'three'
import { BELLY, BONE, COSTUME_PATTERNS, darken, GLOVES, HIDE, HIDE_DARK, HOOF, shopCostume, SUIT, type CostumePattern, type JerseyLook, type Look, type PantsLook } from '@core/wardrobe'
import { leanBody } from './lean'
import { isSpartan, spartanBody, type Spartan } from './spartan'
import { furrow } from './spartan/body'
import { tailor, type Piece } from './tailor'
import { COACH_COSTUME_GLSL, COSTUME_LEGS, LONG_SLEEVES, SHOP_COSTUME_GLSL } from './costume-paints'

// Paints the rider's body in a look. The model has no texture coordinates, so
// each vertex gets its kit region from the bone that moves it most and its
// height in the rest pose; jersey patterns are drawn per pixel by a small
// shader from the rest-pose position (so they stay put however the body is
// posed). jerseyPatternAt is the same pattern in TypeScript, for the tests.
// Rest pose: metres, Y up, facing +Z; knee at 0.54, ankle 0.09, shoulder joint at x 0.21.
// Those heights are the male body's. Another body is painted through a paint
// frame (paintFrame) that maps its own landmarks onto these, so a band sits
// across her chest and her socks stop where his do, without stretching the
// patterns sideways.

export type Region = 'jersey' | 'shorts' | 'skin' | 'gloves' | 'shoes' | 'socks'

/** How high up the calf each pattern's pants come down to, m (bibs stop at the knee). */
const CALF_PANTS: Record<PantsLook['pattern'], number> = { bibs: 9, panel: 9, tights: 0.11, warmers: 0.36, knickers: 0.44, greaves: 9, baggies: 0.45, jeans: 0.13 }
/** Where the socks reach up to, m. */
const SOCKS_TOP: Record<PantsLook['pattern'], number> = { bibs: 0.2, panel: 0.2, tights: 0.2, warmers: 0.2, knickers: 0.44, greaves: 0.13, baggies: 0.22, jeans: 0.2 }
/** How deep the jeans' rolled cuff is, m up from their hem. */
export const CUFF_M = 0.045

/** Which part of the kit a vertex wears, from the bone that moves it most and how high it is. */
export function regionOf(bone: string, y: number, pants: PantsLook['pattern'] = 'bibs'): Region {
  if (/^(foot|ball)/.test(bone)) return 'shoes'
  if (/^calf/.test(bone)) return y >= CALF_PANTS[pants] ? 'shorts' : y < SOCKS_TOP[pants] ? 'socks' : 'skin'
  // a tunic stops well above the knee
  if (/^thigh/.test(bone) && pants === 'greaves') return y > 0.74 ? 'shorts' : 'skin'
  if (/^(thigh|pelvis|root)/.test(bone)) return 'shorts'
  if (/^(spine|clavicle|upperarm)/.test(bone)) return 'jersey'
  if (/^(hand|index|middle|ring|pinky|thumb)/.test(bone)) return 'gloves'
  // the neck's skin reaches down the upper back: below the collar it's jersey
  if (/^neck/.test(bone) && y < 1.53) return 'jersey'
  return 'skin'
}

/** In the pants' trim rather than their base: the side panel and the jeans' rolled cuff (the baggies' pocket is sewn on, armour.ts). */
export function pantsTrimAt(p: { x: number; y: number }, bone: string, pants: PantsLook['pattern']): boolean {
  if (pants === 'panel') return /^thigh/.test(bone) && Math.abs(p.x) > 0.178
  if (pants === 'jeans') return /^calf/.test(bone) && p.y < CALF_PANTS.jeans + CUFF_M
  return false
}

// ---- the paint frame: another body's landmarks onto the male's ----

/** Rest-pose landmarks, m: heights up the body, and how far out the shoulder joint is. */
export interface Landmarks {
  ankle: number
  knee: number
  hip: number
  waist: number
  chest: number
  shoulder: number
  neck: number
  head: number
  top: number
  shoulderX: number
}

/** The male body's landmarks (rider.glb), the ones every threshold here was tuned to. */
export const MALE_LANDMARKS: Landmarks = {
  ankle: 0.0865,
  knee: 0.5424,
  hip: 0.9712,
  waist: 1.072,
  chest: 1.3109,
  shoulder: 1.4555,
  neck: 1.5205,
  head: 1.5998,
  top: 1.8101,
  shoulderX: 0.212,
}

const HEIGHTS = ['ankle', 'knee', 'hip', 'waist', 'chest', 'shoulder', 'neck', 'head', 'top'] as const

/** How a body's rest pose maps onto the male's for painting: heights piece by piece between landmarks, arms moved out to his shoulders. */
export interface PaintFrame {
  from: readonly number[]
  to: readonly number[]
  /** How far out to move an arm, m, so its shoulder joint lands on his. */
  armShift: number
}

/** The frame for a body with these landmarks; null when they're the male's (within a millimetre), which paints as always. */
export function paintFrame(l: Landmarks): PaintFrame | null {
  const same = [...HEIGHTS, 'shoulderX' as const].every((k) => Math.abs(l[k] - MALE_LANDMARKS[k]) < 1e-3)
  if (same) return null
  return { from: [0, ...HEIGHTS.map((k) => l[k])], to: [0, ...HEIGHTS.map((k) => MALE_LANDMARKS[k])], armShift: MALE_LANDMARKS.shoulderX - l.shoulderX }
}

/** A height on this body as the matching height on the male's: straight lines between landmarks, carried on past the last. */
export function referenceHeight(y: number, f: PaintFrame): number {
  const { from, to } = f
  let i = 1
  while (i < from.length - 1 && y > from[i]!) i++
  const [a, b, c, d] = [from[i - 1]!, from[i]!, to[i - 1]!, to[i]!]
  return c + ((y - a) * (d - c)) / (b - a)
}

/** Whether a bone is the arm's own (it moves out with the shoulder), not the torso's. */
const isArm = (bone: string) => /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(bone)

/** A rest-pose point on this body where the same point is on the male's, for the patterns. */
export function toReference(p: { x: number; y: number; z: number }, bone: string, f: PaintFrame | null): { x: number; y: number; z: number } {
  if (!f) return p
  const x = isArm(bone) ? p.x + Math.sign(p.x) * f.armShift : p.x
  return { x, y: referenceHeight(p.y, f), z: p.z }
}

// ---- hair, painted on the scalp under the helmet ----

/** How far above the eyes a bald head is bare, m. */
const BALD_ABOVE = 0.045

/** Where the eyes are in a body's rest pose: either side of the middle, at the front of the face. */
export interface EyeLine {
  x: number
  y: number
  z: number
}

/**
 * Hair on the head (rest pose): above the forehead, back from the temples, and behind the ears down to the nape
 * (lower when `long`, gathered into a ponytail). Under a helmet only the edges show. A `bald` head keeps only the
 * fringe round the back and sides.
 */
export function hairAt(p: { x: number; y: number; z: number }, eyes: EyeLine, long: boolean, bald = false): boolean {
  const up = p.y - eyes.y
  if (bald && up > BALD_ABOVE) return false
  if (up > 0.05) return true
  // the temples, back from the brow
  if (up > 0.012 && p.z < eyes.z - 0.045) return true
  // round the back, from behind the ears down to the nape
  return p.z < -0.035 && up > (long ? -0.085 : -0.065)
}

// ---- the jersey's patterns ----

/** Arm, not torso: past the shoulder joint, in the rest pose's T. */
const ARM_X = 0.21
const HOOP = 0.07
const DOT_CELL = 0.08
const DOT_R = 0.024
const LANES = [1.37, 1.335, 1.3, 1.265]
const LANE_HALF = 0.011
const BAND = [1.25, 1.33] as const
/** The cuirass's sculpting: the rim at the waist, the curve under the chest (y = PEC_Y - PEC_K x²), the belly's ridges. */
const RIM = [0.985, 1.005] as const
const PEC_Y = 1.34
const PEC_K = 1.6
const ABS = [1.12, 1.19]
const LINE = 0.0055
/** The middle of the torso, front to back (z), m: angles round the body are taken about it. */
const TORSO_Z = -0.01
/** The arm's axis in the T: its height and depth, m. Angles round a sleeve are taken about it. */
const ARM_Y = 1.4555
const ARM_Z = -0.065
/** Pinstripes: their spacing across the torso, m, how many round a sleeve, and how much of each step is the stripe. */
const STRIPE_STEP = 0.036
const SLEEVE_STRIPES = 8
const STRIPE_W = 0.2
/** The chevron: the point's height, how steeply its arms rise (m up per m out) and half its thickness, m. */
const CHEVRON = { y: 1.2, k: 0.95, half: 0.04 }
/** The fade: base up to the waist, all trim from the shoulders. */
const FADE = [1.0, 1.42] as const
/** Checks: how many round a sleeve, and their size, m. */
const SLEEVE_CHECKS = 4
const CHECK_M = 0.075
/** Flames: the hem they rise from, their tongues round the body, the lowest and tallest licks, and the hot middle's share of each. */
const FLAMES = { hem: 0.96, tongues: 7, low: 0.09, high: 0.25, wobble: 0.04, hot: 0.55 }
/** The jersey's colours, in the order the pattern indexes them: base, the trims, then skin (a bare arm under a breastplate). */
export const PALETTE_SIZE = 6
const SKIN_I = 5

const TAU = Math.PI * 2
const fract = (n: number) => n - Math.floor(n)
/** GLSL's mod: never negative for a positive divisor, unlike %. */
const mod = (n: number, m: number) => n - m * Math.floor(n / m)
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** How far round the torso a point is, 0..1 from the front, about its middle. */
const roundTorso = (p: { x: number; z: number }) => fract(Math.atan2(p.x, p.z - TORSO_Z) / TAU)
/** How far round its sleeve a point on an arm is, 0..1. */
const roundSleeve = (p: { y: number; z: number }) => fract(Math.atan2(p.y - ARM_Y, p.z - ARM_Z) / TAU)
/** The flames' height above the hem, m, a share `u` of the way round the body. */
const flameTip = (u: number) => {
  const c = 0.5 + 0.5 * Math.cos(TAU * FLAMES.tongues * u)
  return FLAMES.low + FLAMES.high * c * c * c + FLAMES.wobble * Math.sin(TAU * 3 * u + 1)
}

/**
 * Which palette colour a jersey point (rest pose, on the male's frame) wears: 0 is the base, 1.. the trims, 5 skin.
 * A fade is the one in between: its share of the way from the base (0) to the first trim (1).
 */
export function jerseyPatternAt(p: { x: number; y: number; z: number }, j: JerseyLook): number {
  const arm = Math.abs(p.x) > ARM_X
  switch (j.pattern) {
    case 'plain':
      return 0
    case 'band':
      return !arm && p.y > BAND[0] && p.y < BAND[1] ? 1 : 0
    case 'hoops':
      return mod(Math.floor((arm ? Math.abs(p.x) - ARM_X : p.y - 0.9) / HOOP), 2) === 1 ? 1 : 0
    case 'sash':
      return !arm && Math.abs(p.y - 1.2 - 1.1 * p.x) < 0.05 ? 1 : 0
    case 'dots': {
      const f = [p.x, p.y, p.z].map((c) => fract(c / DOT_CELL) - 0.5)
      return Math.hypot(...f) * DOT_CELL < DOT_R ? 1 : 0
    }
    case 'lanes': {
      if (arm) return 0
      const i = LANES.findIndex((y) => Math.abs(p.y - y) < LANE_HALF)
      return i < 0 ? 0 : i + 1
    }
    case 'cuirass': {
      if (Math.abs(p.x) > 0.23) return SKIN_I
      if (p.y > RIM[0] && p.y < RIM[1]) return 1
      if (p.z <= 0) return Math.abs(p.x) < 0.03 && p.y > 1.05 && p.y < 1.42 ? 2 : 0
      const ax = Math.abs(p.x)
      if (ax < 0.17 && Math.abs(p.y - (PEC_Y - PEC_K * p.x * p.x)) < LINE) return 1
      if (ax < LINE && p.y > 1.05 && p.y < PEC_Y) return 1
      if (ax < 0.09 && ABS.some((y) => Math.abs(p.y - y) < LINE * 0.8)) return 1
      return 0
    }
    case 'stripes':
      // straight up and down the torso, front and back, one down the middle (taken round the body they'd fan in to the
      // neck); along the sleeves
      return fract((arm ? roundSleeve(p) * SLEEVE_STRIPES : p.x / STRIPE_STEP) + STRIPE_W / 2) < STRIPE_W ? 1 : 0
    case 'chevron':
      return !arm && Math.abs(p.y - CHEVRON.y - CHEVRON.k * Math.abs(p.x)) < CHEVRON.half ? 1 : 0
    case 'halves':
      // the rider's right (-x) in the trim
      return p.x < 0 ? 1 : 0
    // the secret rider's brainrot kit is the deep-fried fade
    case 'clav':
    case 'fade':
      return smoothstep(FADE[0], FADE[1], p.y)
    // the skeleton's suit and the hog's hide are their own paints, all over the body (SUITS)
    case 'skeleton':
    case 'hog-rider':
      return 0
    case 'checker': {
      const across = arm ? Math.floor(roundSleeve(p) * SLEEVE_CHECKS) + Math.floor((Math.abs(p.x) - ARM_X) / CHECK_M) : Math.floor(p.x / CHECK_M + 0.5) + Math.floor(p.y / CHECK_M)
      return mod(across, 2) === 1 ? 1 : 0
    }
    case 'flames': {
      if (arm) return 0
      const h = p.y - FLAMES.hem
      const tip = flameTip(roundTorso(p))
      return h < tip * FLAMES.hot ? 2 : h < tip ? 1 : 0
    }
    // the costumes paint themselves (costumeGlsl): the minutes ladder's and the Hogbucks shop's (costume-paints.ts)
    case 'hivis':
    case 'hawaiian':
    case 'muscles':
    case 'tux':
    case 'surcoat':
    case 'tourist':
    case 'farmer':
    case 'suit':
    case 'banana':
    case 'hotdog':
    case 'dino':
    case 'astro':
    case 'jester':
    case 'hogsuit':
    case 'chef':
    case 'lifeguard':
    case 'tracksuit':
    case 'toga':
    case 'santa':
    case 'guard':
      return 0
  }
}

const PATTERN_ID: Record<JerseyLook['pattern'], number> = {
  plain: 0,
  band: 1,
  hoops: 2,
  sash: 3,
  dots: 4,
  lanes: 5,
  cuirass: 6,
  stripes: 7,
  chevron: 8,
  halves: 9,
  fade: 10,
  checker: 11,
  flames: 12,
  // plain until the 3D costumes come
  hivis: 0,
  hawaiian: 0,
  muscles: 0,
  tux: 0,
  surcoat: 0,
  tourist: 0,
  farmer: 0,
  suit: 0,
  banana: 0,
  hotdog: 0,
  dino: 0,
  astro: 0,
  jester: 0,
  hogsuit: 0,
  chef: 0,
  lifeguard: 0,
  tracksuit: 0,
  toga: 0,
  santa: 0,
  guard: 0,
  // the shop's riders: the skeleton's suit and the hog's hide paint themselves (SUITS), the secret rider's kit is the fade
  skeleton: 0,
  'hog-rider': 0,
  clav: 10,
}
/** The pattern's number in the shader. */
export const patternId = (p: JerseyLook['pattern']): number => PATTERN_ID[p]
const f = (n: number) => n.toFixed(6)

/**
 * jerseyPatternAt, in GLSL: `kitShade` is its number (a whole palette index, or the fade's share). Written in a plain
 * subset (no vector maths, every helper a function) so the test can run it as JavaScript and hold the two in step.
 */
export const KIT_SHADE_GLSL = /* glsl */ `
float kitRoundTorso(vec3 p) { return fract(atan(p.x, p.z - ${f(TORSO_Z)}) / ${f(TAU)}); }
float kitRoundSleeve(vec3 p) { return fract(atan(p.y - ${f(ARM_Y)}, p.z - ${f(ARM_Z)}) / ${f(TAU)}); }
float kitFlameTip(float u) {
  float c = 0.5 + 0.5 * cos(${f(TAU * FLAMES.tongues)} * u);
  return ${f(FLAMES.low)} + ${f(FLAMES.high)} * c * c * c + ${f(FLAMES.wobble)} * sin(${f(TAU * 3)} * u + 1.0);
}
float kitShade(vec3 p, int pattern) {
  bool arm = abs(p.x) > ${f(ARM_X)};
  float ax = abs(p.x);
  if (pattern == 1) return (!arm && p.y > ${f(BAND[0])} && p.y < ${f(BAND[1])}) ? 1.0 : 0.0;
  if (pattern == 2) return mod(floor((arm ? ax - ${f(ARM_X)} : p.y - 0.9) / ${f(HOOP)}), 2.0) == 1.0 ? 1.0 : 0.0;
  if (pattern == 3) return (!arm && abs(p.y - 1.2 - 1.1 * p.x) < 0.05) ? 1.0 : 0.0;
  if (pattern == 4) return length(vec3(fract(p.x / ${f(DOT_CELL)}) - 0.5, fract(p.y / ${f(DOT_CELL)}) - 0.5, fract(p.z / ${f(DOT_CELL)}) - 0.5)) * ${f(DOT_CELL)} < ${f(DOT_R)} ? 1.0 : 0.0;
  if (pattern == 5) {
    if (arm) return 0.0;
    ${LANES.map((y, i) => `if (abs(p.y - ${f(y)}) < ${f(LANE_HALF)}) return ${f(i + 1)};`).join('\n    ')}
    return 0.0;
  }
  if (pattern == 6) {
    if (ax > 0.23) return ${f(SKIN_I)};
    if (p.y > ${f(RIM[0])} && p.y < ${f(RIM[1])}) return 1.0;
    if (p.z <= 0.0) return (ax < 0.03 && p.y > 1.05 && p.y < 1.42) ? 2.0 : 0.0;
    if (ax < 0.17 && abs(p.y - (${f(PEC_Y)} - ${f(PEC_K)} * p.x * p.x)) < ${f(LINE)}) return 1.0;
    if (ax < ${f(LINE)} && p.y > 1.05 && p.y < ${f(PEC_Y)}) return 1.0;
    if (ax < 0.09 && (${ABS.map((y) => `abs(p.y - ${f(y)}) < ${f(LINE * 0.8)}`).join(' || ')})) return 1.0;
    return 0.0;
  }
  if (pattern == 7) return fract((arm ? kitRoundSleeve(p) * ${f(SLEEVE_STRIPES)} : p.x / ${f(STRIPE_STEP)}) + ${f(STRIPE_W / 2)}) < ${f(STRIPE_W)} ? 1.0 : 0.0;
  if (pattern == 8) return (!arm && abs(p.y - ${f(CHEVRON.y)} - ${f(CHEVRON.k)} * ax) < ${f(CHEVRON.half)}) ? 1.0 : 0.0;
  if (pattern == 9) return p.x < 0.0 ? 1.0 : 0.0;
  if (pattern == 10) return smoothstep(${f(FADE[0])}, ${f(FADE[1])}, p.y);
  if (pattern == 11) {
    float across = arm ? floor(kitRoundSleeve(p) * ${f(SLEEVE_CHECKS)}) + floor((ax - ${f(ARM_X)}) / ${f(CHECK_M)}) : floor(p.x / ${f(CHECK_M)} + 0.5) + floor(p.y / ${f(CHECK_M)});
    return mod(across, 2.0) == 1.0 ? 1.0 : 0.0;
  }
  if (pattern == 12) {
    if (arm) return 0.0;
    float h = p.y - ${f(FLAMES.hem)};
    float tip = kitFlameTip(kitRoundTorso(p));
    return h < tip * ${f(FLAMES.hot)} ? 2.0 : h < tip ? 1.0 : 0.0;
  }
  return 0.0;
}
`

/** The colour from the shade: the palette entry it names, or for a fade, the base mixed toward the first trim. */
const GLSL = /* glsl */ `
uniform vec3 uKit[${PALETTE_SIZE}];
uniform int uKitPattern;
varying vec3 vRest;
varying float vKitJersey;
${KIT_SHADE_GLSL}
vec3 kitColour(vec3 p) {
  float s = kitShade(p, uKitPattern);
  if (uKitPattern == ${PATTERN_ID.fade}) return mix(uKit[0], uKit[1], s);
  int i = int(s + 0.5);
  ${Array.from({ length: PALETTE_SIZE }, (_, i) => `if (i == ${i}) return uKit[${i}];`).join('\n  ')}
  return uKit[0];
}
`

/** The jersey's palette for the shader: base, up to four trims (missing ones repeat the base), skin. */
function palette(j: JerseyLook, skin: string): THREE.Color[] {
  const out = [j.base, ...[0, 1, 2, 3].map((i) => j.trim[i] ?? j.trim[0] ?? j.base), skin].map((c) => new THREE.Color(c))
  return out
}

export interface PaintOptions {
  /** Maps this body onto the male's for the patterns (paintFrame); none for the male. */
  frame?: PaintFrame | null
  /**
   * Paints hair on the scalp in this colour, round these eyes (`long` gathers it lower at the nape; `bald` leaves the top
   * of the head bare, a fringe round the back and sides).
   */
  hair?: { colour: string; eyes: EyeLine; long: boolean; bald?: boolean } | null
  /** Draws the eyes and brows here (none without: a face that's covered, or not a face). */
  eyes?: EyeLine | null
}

// ---------- the minutes ladder's costumes ----------
// Their own paints over the jersey, in the same rest-pose frame (the approved 3D mockups' shaders): a hi-vis vest over
// the rider's blue sleeves, a Hawaiian shirt, a muscle suit, a tuxedo, and a knight's surcoat over chainmail.

/** The rider's own blue, under the hi-vis vest. */
const BRAND_STAYER = '#1e59cd'
const lin = (hex: string): string => {
  const c = new THREE.Color(hex)
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
}
const COSTUME_GLSL: Record<CostumePattern, string> = {
  hivis: `vec3 costume(vec3 p){ bool arm = abs(p.x) > 0.21; if (arm) return ${lin(BRAND_STAYER)};
    if ((p.y > 1.12 && p.y < 1.16) || (p.y > 1.30 && p.y < 1.34) || (abs(p.x) > 0.075 && abs(p.x) < 0.105 && p.y > 1.16)) return ${lin('#e3e8ee')};
    return ${lin('#c8f02a')}; }`,
  hawaiian: `vec3 costume(vec3 p){ vec2 q = vec2(abs(p.x) > 0.21 ? abs(p.x) * 1.0 + p.z : atan(p.x, p.z + 0.01) * 0.25, p.y) * 14.0; vec2 c = floor(q); vec2 f = fract(q) - 0.5; float h = jh(c); float d = length(f);
    if (h < 0.42) { float pet = d - 0.28 - 0.1 * cos(atan(f.y, f.x) * 5.0); if (d < 0.1) return ${lin('#f2c230')}; if (pet < 0.0) return h < 0.14 ? ${lin('#f4f4f0')} : h < 0.28 ? ${lin('#e0383b')} : ${lin('#ffb347')}; }
    else if (h < 0.62 && abs(f.x * 0.8 - f.y) < 0.09 && d < 0.42) return ${lin('#2fa35a')};
    return ${lin('#127f86')}; }`,
  muscles: `vec3 costume(vec3 p){ vec3 skin = SKIN_TONE; vec3 line = SKIN_LINE; float ax = abs(p.x);
    if (ax > 0.21) { return (abs(ax - 0.33) < 0.006) ? line : skin; }
    if (p.z > 0.0) { if (ax < 0.17 && abs(p.y - (1.34 - 1.6 * p.x * p.x)) < 0.006) return line; if (ax < 0.006 && p.y > 1.05 && p.y < 1.34) return line;
      if (ax < 0.09 && (abs(p.y - 1.12) < 0.005 || abs(p.y - 1.19) < 0.005 || abs(p.y - 1.26) < 0.005)) return line; }
    else if (p.y > 1.18 && p.y < 1.21 && ax < 0.16) return ${lin('#2a2f3c')};
    return skin; }`,
  tux: `vec3 costume(vec3 p){ float ax = abs(p.x); vec3 jacket = ${lin('#15161a')};
    if (ax > 0.21) return ax > 0.6 ? ${lin('#f4f4f0')} : jacket;
    if (p.z > 0.02 && p.y > 1.0 && ax < max(0.012, (p.y - 1.0) * 0.27)) { if (p.y > 1.43 && ax < 0.05) return ${lin('#c8102e')}; if (ax < 0.008 && fract(p.y * 18.0) < 0.3) return ${lin('#1b1d22')}; return ${lin('#f4f4f0')}; }
    return jacket; }`,
  surcoat: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) { vec2 q = fract(vec2(ax * 60.0, p.y * 60.0 + floor(ax * 60.0) * 0.5)); return length(q - 0.5) < 0.32 ? ${lin('#b9c0c8')} : ${lin('#6d747c')}; }
    if (p.y > 0.99 && p.y < 1.03) return ${lin('#5a3a1e')};
    if (ax < 0.19 && abs(p.y - (1.16 + ax * 0.9)) < 0.03) return ${lin('#f2c230')};
    return ${lin('#7a1f2e')}; }`,
  ...SHOP_COSTUME_GLSL,
  ...COACH_COSTUME_GLSL,
}

// ---------- the shop's skeleton rider ----------
// A black suit printed with bones all over the body, in the same rest-pose frame (the male body's: knee 0.54, hips at
// 0.97, shoulders 1.46, the arm's axis at y 1.4555 out past x 0.21 in the T, the eyes at 1.699 either side of x 0.033):
// ribs round the chest and a breastbone, the spine down the back, the pelvis's rim, a bone down the front and back of
// each arm and leg knobbed at the joints, kneecaps, bone hands, and the skull, its sockets, nose and teeth. The jaw
// that rattles is a model on the head (extras-3d/riders.ts). `region` is the kit region's number (KIT_REGION).

export const KIT_REGION: Record<Region, number> = { jersey: 0, shorts: 1, skin: 2, gloves: 3, shoes: 4, socks: 5 }

export const SKELETON_GLSL = /* glsl */ `
vec3 skeleton(vec3 p, float region) {
  vec3 bone = ${lin(BONE)};
  vec3 suit = ${lin(SUIT)};
  vec3 dark = ${lin('#1b1d22')};
  float ax = abs(p.x);
  if (region > 2.5) return bone;
  if (p.y > 1.6) {
    if (p.z > 0.04 && length(vec2(ax - 0.035, (p.y - 1.697) * 0.85)) < 0.02) return dark;
    if (p.z > 0.06 && p.y > 1.648 && p.y < 1.672 && ax < (1.672 - p.y) * 0.45) return dark;
    if (p.z > 0.05 && ax < 0.03 && abs(p.y - 1.628) < 0.004) return dark;
    if (p.z > 0.05 && ax < 0.03 && p.y > 1.612 && p.y < 1.626) return fract(p.x / 0.0105) < 0.22 ? dark : bone;
    return bone;
  }
  if (p.y > 1.52 && ax < 0.21) return (p.z < -0.02 && fract(p.y * 45.0) < 0.6) || (p.z > 0.0 && ax < 0.012) ? bone : suit;
  if (ax > 0.21) {
    float knob = max(1.0 - smoothstep(0.0, 0.05, abs(ax - 0.47)), 1.0 - smoothstep(0.0, 0.04, abs(ax - 0.71)));
    return abs(p.y - 1.4555) < 0.012 + 0.012 * knob ? bone : suit;
  }
  if (p.y < 0.97) {
    float cx = 0.09 + (0.97 - p.y) * 0.025;
    float knee = 1.0 - smoothstep(0.0, 0.05, abs(p.y - 0.54));
    if (p.z > 0.0 && length(vec2(ax - cx, p.y - 0.545)) < 0.032) return bone;
    return abs(ax - cx) < 0.013 + 0.01 * knee && p.y > 0.12 ? bone : suit;
  }
  if (p.y < 1.07) return p.z > -0.03 && ax < 0.16 && abs(p.y - 0.99 - 0.25 * ax) < 0.018 ? bone : suit;
  if (p.z < -0.02) {
    if (ax < 0.016 && fract(p.y * 30.0) < 0.62) return bone;
    if (p.y > 1.12 && p.y < 1.4 && ax > 0.03 && ax < 0.16 && fract((p.y + ax * 0.35) / 0.045) < 0.33) return bone;
    return suit;
  }
  if (ax < 0.014 && p.y > 1.16 && p.y < 1.43) return bone;
  if (p.y > 1.12 && p.y < 1.41 && ax > 0.022 && ax < 0.17 && fract((p.y + ax * ax * 2.2) / 0.045) < 0.36) return bone;
  return suit;
}
`

// ---------- the shop's hog rider ----------
// An animal's hide over the whole body, in the same frame: brown with bristles everywhere (short dark strokes in a
// scatter of cells, on every side), a darker stripe down the back from the head to the tail, a paler belly, the lower
// legs darkening toward trotters, and the hands and feet as dark hooves. No bare skin anywhere and no shorts. The
// hog's head, snout, ears, tail, trotters and round body are models (extras-3d/riders.ts); the light on the hide is
// flattened a little (HOG_FLAT), so the human body's muscles under it don't read through.

export const HOG_GLSL = /* glsl */ `
float hogBristle(vec3 p) {
  vec3 q = p * vec3(70.0, 36.0, 70.0);
  vec3 c = floor(q);
  vec3 f = q - c;
  float h = fract(sin(c.x * 127.1 + c.y * 311.7 + c.z * 74.7) * 43758.5453);
  return (h > 0.62 && f.y > 0.15 && f.y < 0.85 && (abs(f.x - 0.5) < 0.055 || abs(f.z - 0.5) < 0.055)) ? 1.0 : 0.0;
}
vec3 hog(vec3 p, float region) {
  vec3 hide = ${lin(HIDE)};
  vec3 dark = ${lin(HIDE_DARK)};
  vec3 belly = ${lin(BELLY)};
  if (region > 2.5 && region < 4.5) return ${lin(HOOF)};
  float ax = abs(p.x);
  vec3 c = hide;
  if (p.z < -0.02 && ax < 0.055 && p.y > 0.95 && p.y < 1.8) c = dark;
  else if (ax < 0.2 && p.z > 0.0 && (p.x / 0.13) * (p.x / 0.13) + ((p.y - 1.2) / 0.21) * ((p.y - 1.2) / 0.21) < 1.0) c = belly;
  if (region > 4.5 || p.y < 0.2) c = mix(c, dark, 0.45);
  if (hogBristle(p) > 0.5) c = mix(c, dark * 0.7, 0.8);
  return c;
}
`
/** How much of the hog's hide shows lit whatever the light (an emissive share of its own colour), to soften the muscles. */
const HOG_FLAT = 0.42

/** The riders whose paint covers the whole body: its GLSL, the call, whether it paints the shoes, and how flat its light. */
const SUITS: Partial<Record<JerseyLook['pattern'], { glsl: string; call: string; shoes: boolean; flat: number }>> = {
  skeleton: { glsl: SKELETON_GLSL, call: 'skeleton(vRest, vKitCloth.x)', shoes: false, flat: 0 },
  'hog-rider': { glsl: HOG_GLSL, call: 'hog(vRest, vKitCloth.x)', shoes: true, flat: HOG_FLAT },
}

/**
 * The costume's paint, as GLSL: a `costume(vRest)` for the jersey's pixels, with the hash it scatters flowers by (the
 * muscle suit and the lifeguard's bare arms painted in the rider's own skin, a shade darker for the suit's lines).
 */
export const costumeGlsl = (p: CostumePattern, skin = '#efb98f'): string =>
  `#define SKIN_TONE ${lin(skin)}\n#define SKIN_LINE ${lin(darken(skin, 0.82))}\nfloat jh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n${COSTUME_GLSL[p]}`

// ---------- the clothes ----------
// The kit isn't only paint: the jersey, shorts, socks and gloves are cut out of the body and stood off it (tailor.ts),
// and one shader paints them all, with each cloth's own sheen, its creases, and the seams, zip and pockets of a jersey.

/** What each piece of the kit is to the shader. */
export const PART = { skin: 0, jersey: 1, shorts: 2, socks: 3, gloves: 4, shoes: 5 } as const

/** Costumes that are the rider's own skin, or show it: painted on, never stood off the body. */
const PAINTED_ON: ReadonlySet<JerseyLook['pattern']> = new Set(['muscles', 'lifeguard', 'toga'])
/** Patterns that aren't a cycling jersey: no zip, pockets or seams. */
const NOT_LYCRA: ReadonlySet<JerseyLook['pattern']> = new Set([...COSTUME_PATTERNS, 'cuirass', 'skeleton', 'hog-rider'])

/** Where the arm ends its parts out from the middle, m, in the paint's frame: the elbow and the wrist. */
export interface Arm {
  elbow: number
  wrist: number
}

/** The jersey's lower edge, over the top of the shorts, and how high the shorts come up under it, m. */
const JERSEY_HEM = 0.985
const SHORTS_TOP = 1.045
/** Where each pattern's legs end, m up from the ground: bibs above the knee, a tunic well above. */
const LEG_HEM: Record<PantsLook['pattern'], number> = { ...CALF_PANTS, bibs: 0.605, panel: 0.605, greaves: 0.74 }
/** Below this the leg is in its shoe, m. */
const SHOE_TOP = 0.078
/** How far one piece runs on under the next, m, so no gap opens between them as the body bends. */
const UNDER = 0.03

/** The collar's height, m: higher at the nape, dipping at the throat. */
const collar = (p: { z: number }) => 1.527 + smoothstep(-0.02, 0.06, -p.z) * 0.034 - smoothstep(0, 0.07, p.z) * 0.022

/** Whether the look goes in cycling shoes (rider-rig.ts puts them on), rather than sandals or hooves. */
export const wearsShoes = (look: Look): boolean => look.pants.pattern !== 'greaves' && !SUITS[look.jersey.pattern]?.shoes

/** The pieces of a look's kit, inside their hems, and the skin that shows between them. */
function piecesOf(look: Look, arm: Arm, pal: Record<Region, THREE.Color>, trim: THREE.Color, skinColour: (corner: number) => THREE.Color): Piece[] {
  const pants = look.pants
  const pattern = look.jersey.pattern
  const shop = shopCostume(look.jersey)
  const painted = PAINTED_ON.has(pattern)
  const legs = shop !== null && COSTUME_LEGS.has(shop)
  const bareHands = pants.pattern === 'greaves'
  // the breastplate is a plate over bare skin (spartan/), so there's no jersey, and the skin runs on up under it
  const plated = pattern === 'cuirass'
  const cuff = plated ? 0.16 : shop !== null && LONG_SLEEVES.has(shop) ? arm.wrist - 0.008 : painted ? arm.elbow : ARM_X + (arm.elbow - ARM_X) * 0.8
  const legHem = legs ? 0.12 : LEG_HEM[pants.pattern]
  const sockTop = bareHands ? 0 : Math.max(SOCKS_TOP[pants.pattern], legHem < 0.25 ? 0.22 : 0)
  const loose = pants.pattern === 'baggies' ? 0.013 : pants.pattern === 'jeans' ? 0.008 : 0.0045
  const ax = (p: { x: number }) => Math.abs(p.x)
  // the skin tucks in under what covers it
  const tuck = (d: number) => -0.012 * (1 - smoothstep(0, UNDER, d))
  // and well under the breastplate, whose neck stands high at the throat and is cut low behind
  const under = (d: number) => -0.022 * (1 - smoothstep(0, 0.03, d))
  const plateNeck = (p: { z: number }) => 0.022 + 0.1 * smoothstep(-0.01, 0.05, -p.z)
  const flat = (c: THREE.Color) => () => c
  const out: Piece[] = [
    { from: 'skin', hems: [(p) => p.y - collar(p) + (plated ? plateNeck(p) : UNDER * 0.6), (p) => 0.12 - ax(p)], off: plated ? under : tuck, lip: 0, part: PART.skin, jersey: false, colour: skinColour },
    { from: 'skin', hems: [(p) => ax(p) - cuff + UNDER, ...(bareHands ? [] : [(p: { x: number }) => arm.wrist + UNDER - ax(p)])], off: tuck, lip: 0, part: PART.skin, jersey: false, colour: skinColour },
    { from: 'skin', hems: [(p) => legHem + UNDER - p.y, (p) => p.y - sockTop + UNDER * 0.6], off: tuck, lip: 0, part: PART.skin, jersey: false, colour: skinColour },
  ]
  if (!plated)
    out.push({
      from: painted ? 'skin' : 'drape',
      hems: [(p) => cuff - ax(p), (p) => (ax(p) > 0.17 ? 1 : collar(p) - p.y), (p) => p.y - JERSEY_HEM],
      off: (d) => (painted ? 0.001 : 0.0065 + 0.004 * (1 - smoothstep(0, 0.12, d))),
      lip: painted ? 0 : 0.006,
      part: PART.jersey,
      jersey: true,
      colour: flat(pal.jersey),
    })
  const side = (p: { x: number; y: number }) => (pants.pattern === 'panel' ? Math.min(ax(p) - 0.178, 0.95 - p.y) : pants.pattern === 'jeans' ? CALF_PANTS.jeans + CUFF_M - p.y : -1)
  const leg = (colour: THREE.Color, extra: Piece['hems'], lip: number): Piece => ({
    from: 'skin',
    hems: [(p) => SHORTS_TOP - p.y, (p) => p.y - legHem, (p) => 0.3 - ax(p), ...extra],
    // drawn in under the jersey
    off: (_, p) => loose - (loose + 0.008) * smoothstep(0.95, 0.985, p.y),
    lip,
    part: PART.shorts,
    jersey: legs,
    colour: flat(colour),
  })
  const trimmed = pants.pattern === 'panel' || pants.pattern === 'jeans'
  out.push(leg(pal.shorts, trimmed ? [(p) => -side(p)] : [], 0.004))
  if (trimmed) out.push(leg(trim, [side], 0.004))
  if (!bareHands) out.push({ from: 'skin', hems: [(p) => sockTop - p.y, ...(wearsShoes(look) ? [(p: { y: number }) => p.y - SHOE_TOP] : [])], off: () => 0.0032, lip: 0.003, part: PART.socks, jersey: false, colour: flat(pal.socks) })
  if (!bareHands) out.push({ from: 'skin', hems: [(p) => ax(p) - arm.wrist], off: () => 0.0022, lip: 0.002, part: PART.gloves, jersey: false, colour: flat(pal.gloves) })
  return out
}

const CLOTH_PARS = /* glsl */ `
varying vec2 vKitCloth;
uniform vec3 uKitEyes;
uniform vec3 uKitHair;
float kitHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float kitNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(kitHash(i), kitHash(i + vec3(1, 0, 0)), f.x), mix(kitHash(i + vec3(0, 1, 0)), kitHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(kitHash(i + vec3(0, 0, 1)), kitHash(i + vec3(1, 0, 1)), f.x), mix(kitHash(i + vec3(0, 1, 1)), kitHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// a line w wide at d = 0, no thinner than the screen can show, fading out where it's finer than a pixel
float kitLine(float d, float w) { float px = fwidth(d) + 1e-5; return (1.0 - smoothstep(w, w + px, abs(d))) * min(1.0, w * 3.0 / px); }
vec3 kitBump(vec3 n, vec3 view, float h) {
  vec3 sx = dFdx(view); vec3 sy = dFdy(view);
  vec3 r1 = cross(sy, n); vec3 r2 = cross(n, sx);
  float d = dot(sx, r1);
  return normalize(abs(d) * n - sign(d) * (dFdx(h) * r1 + dFdy(h) * r2));
}
`
/** Seams and stitching over the paint; the zip and the three back pockets are a cycling jersey's. */
const CLOTH_PAINT = /* glsl */ `
int kitPart = int(vKitCloth.x + 0.5);
float kitAx = abs(vRest.x);
if (kitPart == ${PART.jersey}) {
  float ln = 0.6 * kitLine(vKitCloth.y - 0.02, 0.0009);
#ifdef KIT_LYCRA
  float back = step(vRest.z, -0.03) * step(kitAx, 0.16);
  ln = max(ln, back * kitLine(vRest.y - 1.112, 0.0013));
  ln = max(ln, back * step(vRest.y, 1.112) * kitLine(kitAx - 0.05, 0.001));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), 0.8 * step(0.0, vRest.z) * kitLine(vRest.x, 0.0022));
  diffuseColor.rgb *= 1.0 - 0.22 * back * smoothstep(1.095, 1.112, vRest.y) * step(vRest.y, 1.112);
#endif
  diffuseColor.rgb *= 1.0 - 0.5 * ln;
} else if (kitPart == ${PART.shorts}) {
  float ln = max(0.7 * kitLine(vKitCloth.y - 0.028, 0.0011), step(0.11, kitAx) * kitLine(vRest.z + 0.03, 0.0011));
  diffuseColor.rgb *= 1.0 - 0.4 * ln;
  diffuseColor.rgb += 0.05 * ln;
} else if (kitPart == ${PART.socks}) {
  diffuseColor.rgb *= 0.95 + 0.05 * sin(atan(vRest.z + 0.06, kitAx - 0.114) * 44.0) * (1.0 - smoothstep(0.0, 0.004, fwidth(vRest.y)));
} else if (kitPart == ${PART.skin}) {
  // a little life in the skin: warmer at the cheeks, nose, ears, elbows and knees; the lips; and the eyes and brows
  vec3 e = vRest - uKitEyes;
  e.x = kitAx - uKitEyes.x;
  float face = step(uKitEyes.y - 0.12, vRest.y) * smoothstep(-0.05, 0.0, e.z);
  float warm = face * (0.5 * (1.0 - smoothstep(0.012, 0.034, length(e - vec3(0.016, -0.036, 0.0)))) + 0.35 * (1.0 - smoothstep(0.006, 0.02, length(vec3(vRest.x, e.y + 0.034, 0.0)))));
  warm += 0.35 * (1.0 - smoothstep(0.02, 0.07, abs(vRest.y - 0.545)));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 0.8, 0.76), clamp(warm, 0.0, 1.0));
  float lips = face * (1.0 - smoothstep(0.55, 1.0, length(vec2(vRest.x / 0.025, (e.y + 0.0685) / 0.0085))));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.52, 0.5), lips * 0.75);
  if (face > 0.0) {
    float aa = fwidth(vRest.y) + 1e-5;
    vec2 q = e.xy;
    float lid = 0.0054 * sqrt(max(0.0, 1.0 - pow(q.x / 0.0138, 2.0)));
    float open = step(abs(q.x), 0.0138) * (1.0 - smoothstep(-aa, aa, abs(q.y) - lid));
    float iris = length(vec2(q.x, q.y - 0.0004));
    vec3 eye = mix(vec3(0.9, 0.9, 0.88), uKitHair * 0.5 + vec3(0.05, 0.04, 0.03), 1.0 - smoothstep(0.0056 - aa, 0.0056 + aa, iris));
    eye = mix(eye, vec3(0.01), 1.0 - smoothstep(0.0026 - aa, 0.0026 + aa, iris));
    diffuseColor.rgb = mix(diffuseColor.rgb, eye, open);
    float lash = step(abs(q.x), 0.0145) * (1.0 - smoothstep(0.0012, 0.0012 + aa, abs(q.y - lid - 0.0004)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.02), lash * 0.85);
    float arch = 0.0215 - 9.0 * (q.x - 0.003) * (q.x - 0.003);
    float brow = smoothstep(0.021, 0.015, abs(q.x - 0.001)) * (1.0 - smoothstep(0.0024, 0.0024 + aa, abs(q.y - arch)));
    diffuseColor.rgb = mix(diffuseColor.rgb, uKitHair, brow * 0.85);
  }
}
`
/** Creases across the waist and under the arms, and a soft unevenness to all of it. Gone where they'd be finer than a pixel. */
const CLOTH_NORMAL = /* glsl */ `
if (kitPart > 0) {
  float h = kitNoise(vRest * 30.0) * 0.0012;
  if (kitPart == ${PART.jersey}) {
    float waist = smoothstep(1.17, 1.03, vRest.y) * step(kitAx, 0.2);
    float pit = smoothstep(0.13, 0.19, kitAx) * smoothstep(1.34, 1.45, vRest.y);
    h += sin(vRest.y * 150.0 + kitNoise(vRest * 22.0) * 9.0 + vRest.x * 14.0) * 0.0006 * waist;
    h += sin((kitAx - vRest.y * 0.7) * 170.0 + kitNoise(vRest * 24.0) * 8.0) * 0.0006 * pit;
#ifdef KIT_LYCRA
    h += 0.0025 * step(vRest.z, -0.03) * step(kitAx, 0.16) * smoothstep(1.112, 1.105, vRest.y);
#endif
  } else h *= 0.5;
  normal = kitBump(normal, -vViewPosition, h * (1.0 - smoothstep(0.004, 0.012, fwidth(vRest.y))));
}
`
const CLOTH_ROUGHNESS = /* glsl */ `
roughnessFactor = kitPart == ${PART.shorts} ? 0.55 : kitPart == ${PART.skin} ? 0.6 : kitPart == ${PART.gloves} ? 0.65 : 0.74;
`
/** Cloth scatters the sun rather than mirroring it: without this a low sun behind the rider bleaches dark kit to grey. */
const CLOTH_GLARE = /* glsl */ `
reflectedLight.directSpecular *= kitPart == ${PART.skin} ? 0.6 : 0.25;
`
/** Light caught along an edge: a bloom on cloth, a warm glow through skin. By the light that falls there, so never at night. */
const CLOTH_RIM = /* glsl */ `
float kitRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
outgoingLight += kitRim * (reflectedLight.indirectDiffuse + 0.35 * reflectedLight.directDiffuse) * (kitPart == ${PART.skin} ? vec3(1.1, 0.5, 0.35) : vec3(0.7));
`

/**
 * Dresses the skinned body in the look: its clothes cut, stood off the body and painted, the jersey's pattern and all.
 * Hands back the body built up for the Spartan's armour, for whoever wears any of it.
 */
export function paintLook(mesh: THREE.SkinnedMesh, look: Look, skin: string, opts: PaintOptions = {}): Spartan | null {
  const names = mesh.skeleton.bones.map((b) => b.name)
  const pants = look.pants
  const frame = opts.frame ?? null
  const suit = SUITS[look.jersey.pattern] ?? null
  const joint = (n: string) => mesh.skeleton.bones[names.indexOf(n)]!.getWorldPosition(new THREE.Vector3())
  const lean = leanBody(mesh, joint, frame !== null)
  // the Spartan's bare arms and legs are built up, his plates put on over them afterwards (rider-rig.ts)
  const spartan = isSpartan(look) ? spartanBody(lean, names, look, frame) : null
  const body = spartan?.bare ?? lean
  const pal: Record<Region, THREE.Color> = {
    jersey: new THREE.Color(look.jersey.base),
    shorts: new THREE.Color(pants.base),
    skin: new THREE.Color(skin),
    gloves: new THREE.Color(pants.pattern === 'greaves' ? skin : GLOVES),
    shoes: new THREE.Color(shoeColour(look)),
    socks: new THREE.Color(pants.socks),
  }
  // the rest pose as the patterns see it: the body itself for the male, mapped onto his for anyone else
  const at = (from: Float32Array, i: number) => ({ x: from[i * 3]!, y: from[i * 3 + 1]!, z: from[i * 3 + 2]! })
  const mapped = (from: Float32Array) => {
    const out = new Float32Array(body.count * 3)
    for (let i = 0; i < body.count; i++) {
      const p = toReference(at(from, i), names[body.main[i]!]!, frame)
      out.set([p.x, p.y, p.z], i * 3)
    }
    return out
  }
  const rest = mapped(body.rest)
  const hair = opts.hair ? new THREE.Color(opts.hair.colour) : null
  const scalp = (i: number) => (hair && opts.hair && names[body.main[i]!] === 'Head' && hairAt(at(body.rest, i), opts.hair.eyes, opts.hair.long, opts.hair.bald) ? hair : pal.skin)
  const bare = mapped(body.skin)
  /** Skin in shade: where a built-up arm's muscles meet, and the face inside a closed helm. */
  const shaded = (i: number) => {
    const c = scalp(i)
    const dark = (spartan?.build.arms ? 1 - 0.3 * furrow(at(bare, i)) : 1) * (look.helmet.shape === 'crested' ? 1 - 0.58 * smoothstep(1.555, 1.63, rest[i * 3 + 1]!) : 1)
    return dark < 1 ? c.clone().multiplyScalar(dark) : c
  }
  const arm: Arm = { elbow: Math.abs(toReference(joint('lowerarm_l'), 'lowerarm_l', frame).x), wrist: Math.abs(toReference(joint('hand_l'), 'hand_l', frame).x) }
  // a rider's suit (the skeleton's bones, the hog's hide) paints the whole body, and needs to know each part
  const region = (i: number) => regionOf(names[body.main[i]!]!, rest[i * 3 + 1]!, pants.pattern)
  const pieces: Piece[] = suit
    ? [{ from: 'skin', hems: [], off: () => 0, lip: 0, part: (i) => KIT_REGION[region(i)], jersey: (i) => suit.shoes || region(i) !== 'shoes', colour: (i) => pal[region(i)] }]
    : piecesOf(look, arm, pal, new THREE.Color(pants.trim), shaded)
  const g = tailor(body, suit ? { skin: rest, drape: rest } : { skin: bare, drape: mapped(body.drape) }, pieces)

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 })
  // a costume paints itself; every other pattern is the kit shader's
  const dressed = (COSTUME_PATTERNS as readonly string[]).includes(look.jersey.pattern) ? (look.jersey.pattern as CostumePattern) : null
  const lycra = !NOT_LYCRA.has(look.jersey.pattern)
  const eyes = opts.eyes ? toReference(opts.eyes, 'Head', frame) : { x: 0, y: 99, z: 0 }
  const uniforms = {
    uKit: { value: palette(look.jersey, skin) },
    uKitPattern: { value: PATTERN_ID[look.jersey.pattern] },
    uKitEyes: { value: new THREE.Vector3(eyes.x, eyes.y, eyes.z) },
    uKitHair: { value: new THREE.Color(look.body.hair) },
  }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute float kitJersey;\nattribute vec2 kitCloth;\nvarying vec3 vRest;\nvarying float vKitJersey;\nvarying vec2 vKitCloth;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest;\nvKitJersey = kitJersey;\nvKitCloth = kitCloth;')
    const pars = 'varying vec3 vRest;\nvarying float vKitJersey;\n'
    const paint = suit ? `${pars}varying vec2 vKitCloth;\n${suit.glsl}` : `${dressed ? `${pars}${costumeGlsl(dressed, skin)}` : GLSL}\n${CLOTH_PARS}`
    const call = suit ? suit.call : dressed ? 'costume(vRest)' : 'kitColour(vRest)'
    const defines = `${lycra ? '#define KIT_LYCRA\n' : ''}`
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${defines}${paint}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nif (vKitJersey > 0.5) diffuseColor.rgb = ${call};\n${suit ? '' : CLOTH_PAINT}`)
    if (suit?.flat) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nif (vKitJersey > 0.5) totalEmissiveRadiance += diffuseColor.rgb * ${suit.flat.toFixed(2)};`)
    if (!suit)
      f = f
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${CLOTH_ROUGHNESS}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${CLOTH_NORMAL}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${CLOTH_GLARE}`)
        .replace('#include <opaque_fragment>', `${CLOTH_RIM}\n#include <opaque_fragment>`)
    shader.fragmentShader = f
  }
  mat.customProgramCacheKey = () =>
    suit ? `crankhog-kit-${look.jersey.pattern}` : dressed ? `crankhog-kit-costume-${dressed}${dressed === 'muscles' || dressed === 'lifeguard' || dressed === 'toga' || dressed === 'guard' ? `-${skin}` : ''}` : 'crankhog-kit-jersey'
  mesh.geometry = g
  mesh.material = mat
  mesh.frustumCulled = false
  mesh.castShadow = false
  return spartan
}

/** The shoes' colour: the pants' own, or navy like the Pixel Road's; a tunic's sandals go by its socks. */
export const shoeColour = (look: Look): string => (look.pants.pattern === 'greaves' ? look.pants.socks : (look.pants.shoes ?? '#1a2034'))
