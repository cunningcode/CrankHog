// The avatar in pixels: the rider standing face on, big-headed like a Mii,
// in their kit, beside their bike, on a little backdrop of the Pixel Road's
// sky and grass. Every piece of the wardrobe is drawn here face on (the
// Pixel Road draws it side on, sprites-wardrobe.ts), from the same look, so
// the avatar is always dressed as the rider rides. The pose (animate.ts)
// moves it; turning round shows its back, jersey pockets and all.
//
// Coordinates: art px, y down. The feet stand on row `g`; heights up the
// body are counted from there (`o`, up).
import { CLAV_HAIR, GLOVES, HIDE_DARK, HOOF, LONG_SLEEVES, petRides, riderOf, shopCostume, SNOUT, SNOUT_DISC, TUSK, type BikeLook, type EyewearLook, type HelmetLook, type JerseyLook, type Look, type PantsLook, type RiderPattern } from '../wardrobe'
import { hex, mix, type Pixel } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { pedalFrame, SpriteCache, spokeFrame } from '../pixel-road/sprites'
import { bikeLift, bikePhase, drawExtras, layOver, Pen, previewMoment, wearsExtras } from '../pixel-road/extras'
import { extrasOffsets } from '../pixel-road/sprites-shop'
import { drawShopBike, goldShine, rocketPack } from './shop-bikes'
import type { ArmPose, AvatarFocus, Pose } from './animate'
import { Art } from './art'
import { CLAV_AVATAR, photoOver, type PhotoBox } from '../pixel-road/clav-head'
import { costumeAt, drawBackExtra, drawFaceExtra, drawFaceShape, drawHatExtra, drawHatOver, drawMarkerMustache, foamFinger } from './extras'
import { costumeCoversHelmet, drawCostumeBehind, drawCostumeBike, drawCostumeDetails, drawCostumeFront, drawCostumeHat } from './costumes'
import { layHazed, layPet, layPetBehind, petLayers, PODIUM_W } from './pets'
import type { PetAct } from '../pixel-road/extras/pet-acts'
import { coachDetails, coachHasHair, coachHead } from './coach-face'
import type { CoachFace } from './coaches'

export const AVATAR_W = 120
export const AVATAR_H = 120
/** The row the feet stand on. */
const GROUND = 113
/** Across the middle of the figure. */
const CX = 80
export { GROUND as FIGURE_GROUND, CX as FIGURE_CX }

const NIGHT = hex(BRAND.night)
const WHITE = hex('#ffffff')
const EYE = hex('#1b1d22')
const MOUTH = hex('#7a3b2e')
const SHOE = hex('#1a2034')
const SADDLE = hex('#1b1d22')
const TAPE = hex('#2a2f3c')
const TYRE = hex('#171b26')
const RIM = hex('#3b4252')
const DISC = hex('#2a2f3c')
const HUB = hex('#c8cfdb')
const STEEL = hex('#c9ccd1')

const shade = (c: Pixel, t = 0.28): Pixel => mix(c, NIGHT, t)
const light = (c: Pixel, t = 0.35): Pixel => mix(c, WHITE, t)

type Vec = readonly [number, number]

/** The torso's half-width at height `o` (the hem is 25, the shoulders 46). */
function halfWidth(o: number, female: boolean): number {
  if (female) return o <= 26 ? 9 : o <= 29 ? 8 : o <= 33 ? 7 : o <= 37 ? 8 : 9
  return o <= 26 ? 8 : o <= 31 ? 7 : o <= 35 ? 8 : o <= 38 ? 9 : 10
}

/** Hand and elbow from the shoulder of the arm on the right of the screen (x outward); the left arm mirrors it. */
const ARMS: Record<ArmPose, { e: Vec; h: Vec }> = {
  down: { e: [1, 10], h: [2, 19] },
  rest: { e: [3, 9], h: [8, 16] },
  // swung forward mid-stride, seen face on: the hand up a little and out
  walk: { e: [2, 9], h: [4, 16] },
  hip: { e: [6, 8], h: [0, 15] },
  wave1: { e: [6, -4], h: [9, -12] },
  wave2: { e: [6, -4], h: [4, -13] },
  up: { e: [3, -9], h: [5, -18] },
  flex: { e: [8, 2], h: [7, -7] },
  watch: { e: [2, 10], h: [-7, 12] },
  chin: { e: [5, 6], h: [-4, -6] },
  mouth: { e: [5, 7], h: [-7, -8] },
  stretch: { e: [10, -1], h: [19, -3] },
  // the shop's wave styles: a dab (one arm up and out, the other bent across the face), a salute to the brow
  dabUp: { e: [8, -6], h: [16, -13] },
  dabFace: { e: [8, -9], h: [-7, -13] },
  salute: { e: [9, -8], h: [0, -17] },
  // finger guns, pointed out at whoever's looking, and the kick of one going off
  gun: { e: [6, 5], h: [12, 1] },
  gunUp: { e: [6, 4], h: [12, -4] },
  // a coach's hand signals (coach-talk.ts): hands cupped either side of the mouth, a megaphone held to it, a point out
  // at the track and the jab that goes with it, a fist pump, a clap, a beckon, the "keep it rolling" roll, arms folded
  cup: { e: [7, 4], h: [-5, -8] },
  megaphone: { e: [6, 4], h: [-1, -5] },
  point: { e: [7, -2], h: [16, -5] },
  jab: { e: [6, 0], h: [12, -3] },
  pump: { e: [4, -9], h: [3, -18] },
  pumpLow: { e: [8, 0], h: [6, -9] },
  clap: { e: [5, 9], h: [-8, 5] },
  clapOpen: { e: [6, 8], h: [-3, 3] },
  beckon: { e: [8, 2], h: [15, -3] },
  beckonIn: { e: [8, 2], h: [10, -8] },
  roll1: { e: [4, 9], h: [-5, 3] },
  roll2: { e: [4, 9], h: [-7, 9] },
  fold: { e: [2, 10], h: [-13, 8] },
}

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

/** The jersey's colour at (x across from the middle, o up from the feet); `arm` for a sleeve, `back` from behind. */
export function jerseyAt(j: JerseyLook, x: number, o: number, arm: boolean, skin?: string, back = false): Pixel {
  const dressed = costumeAt(j, x, o, arm, skin, back)
  if (dressed !== null) return dressed
  const base = hex(j.base)
  const t = j.trim.map(hex)
  const v = (o - 25) / 21
  const X = x + 40
  switch (j.pattern) {
    case 'band':
      return !arm && v > 0.5 && v < 0.78 ? t[0]! : base
    case 'hoops':
      return Math.floor(o / 2) % 2 === 1 ? t[0]! : base
    case 'sash':
      return !arm && Math.abs(x - (-9 + (1 - v) * 17)) < 1.8 ? t[0]! : base
    case 'dots': {
      const row = Math.floor(o / 4)
      return o % 4 < 2 && (X + (row % 2) * 2) % 4 < 2 ? t[0]! : base
    }
    case 'lanes': {
      const i = 43 - o
      return !arm && i >= 0 && i < 4 ? (t[i] ?? base) : base
    }
    case 'cuirass':
      return base
    case 'stripes':
      return X % 3 === 0 ? t[0]! : base
    case 'chevron':
      return !arm && Math.abs(o - (34 + Math.abs(x) * 0.9)) < 1.6 ? t[0]! : base
    case 'halves':
      return x >= 0 ? t[0]! : base
    // the secret rider's brainrot kit is the deep-fried fade
    case 'clav':
    case 'fade':
      return (BAYER[o % 4]![X % 4]! + 0.5) / 16 < Math.max(0, Math.min(1, arm ? 0.85 : v * 1.15 - 0.05)) ? t[0]! : base
    case 'checker':
      return (Math.floor(X / 3) + Math.floor(o / 3)) % 2 === 1 ? t[0]! : base
    case 'flames': {
      if (arm) return base
      const h = 4 + 3 * Math.abs(Math.sin(x * 0.8)) + 2.5 * Math.abs(Math.sin(x * 0.33 + 1.3))
      const up = o - 25
      return up < h - 2.5 ? (t[1] ?? t[0]!) : up < h ? t[0]! : base
    }
    default:
      return base
  }
}

/** Where the pants stop and the skin, socks and shoes take over, up the leg (o from the ground). */
export function legAt(p: PantsLook, o: number, skin: Pixel): Pixel {
  const base = hex(p.base)
  const socks = hex(p.socks)
  if (o <= 3) return p.pattern === 'greaves' ? skin : p.shoes ? hex(p.shoes) : SHOE
  switch (p.pattern) {
    case 'tights':
      return base
    case 'warmers':
      return o >= 11 ? base : o >= 8 ? skin : socks
    case 'knickers':
      return o >= 12 ? base : socks
    case 'greaves':
      return o >= 18 ? base : skin
    case 'baggies':
      return o >= 12 ? base : o >= 8 ? skin : socks
    case 'jeans':
      return o >= 6 ? base : socks
    default:
      return o >= 16 ? base : o >= 8 ? skin : socks
  }
}

export interface FigureOptions {
  /** Its back to us (turning round). */
  back?: boolean
  /** A coach off the bike (core/avatar/coaches.ts): their hat or hair and their own face, in place of the helmet, the rider's face and the shades. */
  face?: CoachFace
  /** A bobblehead (a photo coach's head goes on top, coach-talk.ts): no head drawn, a spring on the collar instead. */
  bobble?: Bobble
  /**
   * The renderer draws the secret rider's photo head over the figure (`figurePhoto`): the pixel head is left off under
   * it, the neck kept for its chin. Left out, or from behind, the pixel head is drawn, so a figure is never headless.
   */
  photoHead?: boolean
}

/** A body for a photo head to sit on: its hands, its tie, and where the head's mouth will be. */
export interface Bobble {
  /** Cartoon gloves, so no skin has to match the photo. */
  hands: string
  tie?: { colour: string; length: number }
  /** The mouth's height over the feet, art px, and its half-width: cupped hands and a megaphone go there. */
  mouthO: number
  mouthHalf: number
}

/** The spring a bobblehead's chin sits on, art px tall, on the collar. */
export const SPRING_H = 4

/** The rider standing, face on (or from behind), feet on `g`, in `look`. */
export function drawFigure(look: Look, pose: Pose, g: number, opts: FigureOptions = {}): Art {
  const { body, arms } = drawFigureLayers(look, pose, g, opts)
  body.paste(arms)
  return body
}

/** The figure in two layers: the arms on their own, so something can go between (a bobblehead's photo head). */
export function drawFigureLayers(look: Look, pose: Pose, g: number, opts: FigureOptions = {}): { body: Art; arms: Art } {
  const back = !!opts.back
  const bobble = opts.bobble
  const coach = bobble ? undefined : opts.face
  const female = look.body.sex === 'female'
  /** The torso's half-width: a build wider than most for some coaches. */
  const hwAt = (o: number) => halfWidth(o, female) + (coach?.wide ? 2 : 0)
  const skin = hex(look.body.skin)
  const hair = hex(look.body.hair)
  const j = look.jersey
  const p = look.pants
  const body = new Art(AVATAR_W, AVATAR_H)
  const arms = new Art(AVATAR_W, AVATAR_H)
  const cx = CX + pose.sway
  const lift = pose.breath
  /** A row on the upper body: lifted by the breath. */
  const U = (o: number) => g - o - lift
  const bare = j.pattern === 'cuirass'
  const pantsBase = hex(p.base)
  // the shop's riders: a skull or a hog's head under the helmet, or the secret rider's photo head in place of both
  const rider: RiderPattern | null = coach || bobble ? null : riderOf(j)

  // a shop costume, on a rider (never a coach's own look or a bobblehead)
  const shop = coach || bobble ? null : shopCostume(j)
  // ---- behind everything: what's strapped to the back (face on), a cape, a ponytail
  if (!back && !coach) drawBackExtra(body, look, cx, U, false)
  if (!back && shop) drawCostumeBehind(body, look, cx, U, false, pose)
  if (j.cape) {
    const c = hex(j.cape)
    body.poly(
      [
        [cx - 9, U(45)],
        [cx + 9, U(45)],
        [cx + 13, g - 5],
        [cx + 6, g - 7],
        [cx, g - 5],
        [cx - 6, g - 7],
        [cx - 13, g - 5],
      ],
      back ? c : shade(c, 0.35),
    )
  }
  const { hx, hy } = headAt(pose, g)
  if (female && !back && !bobble && !rider && (!coach || coachHasHair(coach))) {
    // the ponytail out the back of the helmet, swinging behind the head
    const s = pose.swing
    body.line(hx + 8, hy - 6, hx + 13 + s, hy + 1, hair, 4)
    body.line(hx + 13 + s, hy + 1, hx + 12 + s * 2, hy + 8, hair, 3)
    body.dot(hx + 11 + s * 2, hy + 10, hair)
  }

  // ---- legs, feet first
  const legW = p.pattern === 'baggies' ? 7 : 5
  for (const side of [-1, 1] as const) {
    const lx = cx - pose.sway + side * 4
    // mid-step, that foot is up off the ground
    const up = pose.step === side ? 2 : 0
    const hog = rider === 'hog-rider'
    for (let o = 0; o <= 24; o++) {
      // the hog's legs are its hide down to the trotters
      const c = hog && o <= 3 ? hex(HOOF) : legAt(p, o, skin)
      const w = o <= 3 ? 6 : o > 11 || p.pattern !== 'baggies' ? legW : 5
      const x0 = o <= 3 ? (side < 0 ? lx - 4 : lx - 1) : lx - Math.floor(w / 2)
      body.rect(x0, g - o - up, w, 1, c)
      // each leg's right-hand edge a shade darker, lit from the left
      body.dot(x0 + w - 1, g - o - up, shade(c, 0.18))
    }
    // the hips join over the crotch
    for (let o = 21; o <= 24; o++) body.rect(cx - hwAt(25), g - o, hwAt(25) * 2 + 1, 1, pantsBase)
    if (p.pattern === 'panel') for (let o = 16; o <= 23; o++) body.dot(lx + side * 2, g - o, hex(p.trim))
    if (p.pattern === 'baggies') body.rect(side < 0 ? lx - 3 : lx + 2, g - 19, 2, 4, hex(p.trim))
    if (p.pattern === 'jeans') {
      body.rect(lx - 3, g - 7, 7, 2, hex(p.trim))
      body.dot(lx + side, g - 15, shade(pantsBase, 0.35))
    }
    if (p.pattern === 'knickers')
      for (const [dx, o] of [
        [0, 6],
        [-1, 9],
        [1, 9],
      ] as const)
        body.dot(lx + dx, g - o, hex(p.trim))
    if (p.pattern === 'greaves') {
      body.rect(lx - 2, g - 13, 5, 8, hex(p.trim))
      body.rect(lx - 2, g - 13, 1, 8, light(hex(p.trim)))
      body.rect(lx - 2, g - 3, 5, 1, hex(p.socks))
      body.rect(lx - 1, g - 1, 3, 1, hex(p.socks))
    }
    if (hog) {
      // bristles down the leg, and the trotter's cleft
      for (const [dx, o] of [
        [-1, 8],
        [1, 13],
        [-1, 17],
        [0, 21],
      ] as const)
        body.dot(lx + dx * side, g - o - up, hex(HIDE_DARK))
      body.rect(side < 0 ? lx - 1 : lx + 1, g - 1 - up, 1, 2, light(hex(HOOF), 0.18))
    } else if (p.pattern !== 'greaves') body.rect(side < 0 ? lx - 3 : lx, g - 2, 3, 1, hex('#3a4256'))
    if (rider === 'skeleton') {
      // the thigh bone, the kneecap and the shin bone printed down the suit
      const up = pose.step === side ? 2 : 0
      for (let o = 5; o <= 23; o++) if (o !== 12) body.dot(lx, g - o - up, o > 12 ? skin : shade(skin, 0.1))
      body.rect(lx - 1, g - 13 - up, 3, 2, skin)
    }
  }

  // ---- the torso
  for (let o = 25; o <= 46; o++) {
    const hw = hwAt(o)
    for (let x = -hw; x <= hw; x++) body.dot(cx + x, U(o), jerseyAt(j, back ? -x : x, o, false, look.body.skin, back))
    body.dot(cx + hw, U(o), shade(body.get(cx + hw, U(o)), 0.2))
  }
  if (p.pattern === 'greaves') {
    // the tunic's skirt flares out under the breastplate, its hem in scallops
    for (let o = 17; o <= 26; o++) {
      const hw = hwAt(26) + Math.round((26 - o) * 0.35)
      for (let x = -hw; x <= hw; x++) if (o > 17 || (x + 40) % 3 !== 0) body.dot(cx + x, U(o), pantsBase)
    }
  }
  if (bare) cuirass(body, j, cx, U, back)
  if (back) {
    // three pockets across the back of the jersey
    const hw = hwAt(28)
    for (let x = -hw + 1; x <= hw - 1; x++) body.dot(cx + x, U(30), shade(body.get(cx + x, U(30)), 0.3))
    for (const x of [-hw + 1 + Math.round((2 * hw - 2) / 3), -hw + 1 + Math.round((2 * (2 * hw - 2)) / 3)]) for (let o = 26; o <= 30; o++) body.dot(cx + x, U(o), shade(body.get(cx + x, U(o)), 0.3))
  }
  if (j.cape && back) body.poly([[cx - 9, U(45)], [cx + 9, U(45)], [cx + 12, U(20)], [cx - 12, U(20)]], hex(j.cape))
  if (shop) drawCostumeFront(body, look, cx, U, back, pose)
  if (rider === 'hog-rider' && back) {
    // from behind: the darker stripe down its back, and the curly tail
    for (let o = 27; o <= 46; o++) body.rect(cx - (o > 32 && o < 44 ? 1 : 0), U(o), o > 32 && o < 44 ? 3 : 1, 1, hex(HIDE_DARK))
    body.ring(cx + 1, U(23), 2, skin)
    body.dot(cx + 3, U(26), skin)
  }

  // ---- neck and head (a bobblehead's photo head goes on later, on a spring)
  const faceRx = female ? 10 : 11
  if (bobble) {
    const steel = hex('#9aa3b2')
    for (let i = 0; i < SPRING_H; i++) body.rect(hx - 2 + (i % 2), U(47 + i), 4, 1, i % 2 ? steel : shade(steel, 0.3))
  } else if (rider === 'clav') {
    body.rect(hx - 3, U(49), 7, 4, shade(skin, 0.22))
    // the photo itself goes over the neck (figurePhoto), the back of it from behind; until it's in, the pixel head
    if (!opts.photoHead) clavHead(body, hx, hy, back)
  } else {
    body.rect(hx - 3, U(49), 7, 4, shade(skin, 0.22))
    body.ellipse(hx, hy, faceRx, 11, skin)
    for (const s of [-1, 1] as const) body.rect(s < 0 ? hx - faceRx - 1 : hx + faceRx, hy - 1, 2, 4, shade(skin, 0.15))
  }
  if (bobble || rider) {
    // no head, or no hair: a skull, a hog, a photo
  } else if (coach && !coachHasHair(coach)) {
    // bald (a fringe of hair round the back and sides), or no hair at all
    if (coach.hair === 'bald') {
      if (back) body.ellipse(hx, hy - 1, faceRx, 8, hair, (_x, y) => y >= hy - 3 && y <= hy + 4)
      else for (const s of [-1, 1] as const) body.rect(s < 0 ? hx - faceRx : hx + faceRx - 1, hy - 4, 2, 4, hair)
    }
  } else if (back) {
    // the back of the head under the helmet: short hair, or long down to the collar
    body.ellipse(hx, hy - 1, faceRx, female ? 10 : 8, hair, (_x, y) => y <= hy + (female ? 9 : 5))
    if (female) {
      body.line(hx + pose.swing, hy - 3, hx + pose.swing * 2, hy + 14, hair, 4)
      body.dot(hx + pose.swing * 2, hy + 16, hair)
    }
  } else if (female) {
    // hair down past the ears
    for (const s of [-1, 1] as const) body.rect(s < 0 ? hx - faceRx - 2 : hx + faceRx - 1, hy - 5, 3, 11, hair)
  } else {
    for (const s of [-1, 1] as const) body.rect(s < 0 ? hx - faceRx : hx + faceRx - 1, hy - 5, 2, 3, hair)
  }

  if (back && !coach && !bobble) drawBackExtra(body, look, cx, U, true)
  if (bobble || rider === 'clav') {
    // nothing over the collar but the spring, or the photo head
  } else if (coach) coachHead(body, coach, hx, hy, faceRx, skin, hair, back)
  else {
    // the hog's ears flop out from under the helmet
    if (rider === 'hog-rider') hogEars(body, hx, hy, skin)
    helmetShape(body, look.helmet, hx, hy, hair, back, pose)
    // the minutes ladder's hat over the helmet (or a shop costume's own headgear), and a beard under the chin
    drawHatExtra(body, look, hx, hy)
    if (shop) drawCostumeHat(body, look, hx, hy, back, pose)
    if (!back) drawFaceShape(body, look, hx, hy)
  }
  body.outline(NIGHT)

  // ---- details inside the outline
  if (!bare && !back) {
    // the collar and the zip
    for (let o = 37; o <= 46; o++) body.dot(cx, U(o), shade(body.get(cx, U(o)), 0.25))
    body.rect(cx - 2, U(46), 5, 1, shade(body.get(cx - 2, U(46)), 0.3))
  }
  if (bobble) {
    if (!back) body.poly([[hx - 3, U(46)], [hx + 3, U(46)], [hx, U(40)]], WHITE)
    if (bobble.tie && !back) {
      // the suit's tie, from the knot at the collar
      const c = hex(bobble.tie.colour)
      const len = Math.round(11 * bobble.tie.length)
      body.rect(hx - 1, U(46), 3, 2, c)
      body.line(hx, U(44), hx, U(44) + len, c, 2)
      body.dot(hx, U(44) + len + 1, shade(c, 0.2))
    }
  } else if (coach) coachDetails(body, coach, pose, hx, hy, faceRx, skin, hair, U(46), back)
  else if (rider === 'clav') {
    // the photo has its own face
  } else {
    if (!back) face(body, look, pose, hx, hy)
    if (!back) drawFaceExtra(body, look, hx, hy)
    // a friend's marker-pen mustache (Hogbucks), over whatever's worn on the face
    if (!back && look.mustache) drawMarkerMustache(body, hx, hy)
    // shades go on under the helmet's details: a track visor's lens over them, and none under the helm's cheek guards
    // (as on the Pixel Road)
    if (!back && look.helmet.shape !== 'crested') eyewear(body, look.eyewear, hx, hy)
    // from behind, goggles show only their strap
    else if (back && look.eyewear.shape === 'goggles') body.rect(hx - faceRx, hy, faceRx * 2 + 1, 2, shade(hex(look.eyewear.frame), 0.2))
    // a costume's hat or hood over the helmet keeps its vents and stripes under it
    if (!costumeCoversHelmet(look)) helmetDetails(body, look.helmet, hx, hy, back, hair, skin)
    if (shop) drawCostumeDetails(body, look, cx, U, hx, hy, back, pose)
    drawHatOver(body, look, hx, hy)
  }

  // ---- arms, on a layer of their own so an arm across the body keeps its outline
  // a bobblehead's mouth is up in the photo, wider than a pixel one: cupped hands and the megaphone go there
  const mouthX = bobble ? bobble.mouthHalf : 3
  const mouthY = bobble ? U(bobble.mouthO) : hy + 7
  for (const side of [-1, 1] as const) {
    const posed = back ? (side < 0 ? pose.armR : pose.armL) : side < 0 ? pose.armL : pose.armR
    // the shop's foam finger, in the right hand: held up, and waved at whoever's watching when the avatar waves
    const foam = look.bits.kind === 'foam-finger' && !coach && !bobble && (back ? side < 0 : side > 0)
    const pose1: ArmPose = foam && posed !== 'wave1' && posed !== 'wave2' ? 'up' : posed
    const a = bobble && pose1 === 'cup' ? bobbleCup(hwAt(46), bobble, U(45) - mouthY) : ARMS[pose1]
    const hw = hwAt(46)
    const sh: Vec = [cx + side * (hw - 1), U(45)]
    const el: Vec = [sh[0] + side * a.e[0], sh[1] + a.e[1]]
    const hand: Vec = [sh[0] + side * a.h[0], sh[1] + a.h[1]]
    if (pose1 === 'megaphone') megaphone(arms, hx + side * mouthX, mouthY, side)
    // a suit's sleeves go all the way down
    const arm = bobble ? hex(j.base) : skin
    arms.line(sh[0], sh[1], el[0], el[1], arm, 3)
    arms.line(el[0], el[1], hand[0], hand[1], arm, 3)
    if (bobble) {
      // sleeves to the wrist
    } else if (bare) {
      // a bronze bracer on the forearm
      arms.line(el[0] + (hand[0] - el[0]) * 0.3, el[1] + (hand[1] - el[1]) * 0.3, el[0] + (hand[0] - el[0]) * 0.75, el[1] + (hand[1] - el[1]) * 0.75, hex(j.base), 3)
    } else {
      // the short sleeve, in the jersey's pattern (a shop costume's long sleeve, to the wrist)
      const long = shop !== null && LONG_SLEEVES.has(shop)
      const sx = long ? hand[0] : sh[0] + (el[0] - sh[0]) * 0.5
      const sy = long ? hand[1] : sh[1] + (el[1] - sh[1]) * 0.5
      if (long) arms.line(el[0], el[1], sx, sy, WHITE, 3)
      arms.line(sh[0], sh[1], long ? el[0] : sx, long ? el[1] : sy, WHITE, 4)
      arms.each(
        (_x, _y, c) => c === WHITE >>> 0,
        (x, y) => jerseyAt(j, (back ? -1 : 1) * (x - cx), g - y - lift, true, look.body.skin, back),
      )
    }
    if (pose1 === 'flex') arms.rect(Math.round(el[0] - side * 3), Math.round(el[1] - 3), 3, 2, skin)
    const hx0 = Math.round(hand[0])
    const hy0 = Math.round(hand[1])
    // a coach off the bike has bare hands (a bobblehead, cartoon gloves); a cupped one is taller, its palm round the
    // mouth; a point has a finger out
    const palm = bobble ? hex(bobble.hands) : coach ? shade(skin, 0.06) : rider === 'hog-rider' ? hex(HOOF) : hex(GLOVES)
    if (foam) foamFinger(arms, el, hx0, hy0, side * (pose1 === 'wave1' ? 0.7 : pose1 === 'wave2' ? -0.7 : 0.2))
    else if (rider === 'hog-rider') {
      // a trotter, cloven
      arms.rect(hx0 - 1, hy0 - 1, 3, 3, palm)
      arms.rect(hx0, hy0, 1, 2, light(palm, 0.18))
    } else if (pose1 === 'cup') arms.rect(hx0 - 1, hy0 - 2, 3, 5, palm)
    else arms.rect(hx0 - 1, hy0 - 1, 3, 3, palm)
    if (pose1 === 'point' || pose1 === 'jab' || pose1 === 'gun' || pose1 === 'gunUp') arms.rect(side < 0 ? hx0 - 4 : hx0 + 2, hy0 - 1, 2, 1, bobble ? palm : skin)
    // finger guns: the thumb cocked up off the fist
    if (pose1 === 'gun' || pose1 === 'gunUp') arms.dot(hx0, hy0 - 2, bobble ? palm : skin)
  }
  arms.outline(NIGHT)
  return { body, arms }
}

/** Hands cupped either side of a bobblehead's mouth: `up` is how far the mouth is over the shoulders. */
function bobbleCup(hw: number, b: Bobble, up: number): { e: Vec; h: Vec } {
  const sh = hw - 1
  return { e: [8, 2 - Math.round(up / 3)], h: [b.mouthHalf + 1 - sh, -up] }
}

/** A coach's megaphone, its mouthpiece at (x, y), the bell out to `side`, seen side on. */
function megaphone(art: Art, x: number, y: number, side: -1 | 1): void {
  const shell = hex(BRAND.board)
  const band = hex(BRAND.sprinter)
  const len = 12
  const at = (d: number) => x + side * d
  art.poly(
    [
      [at(0), y - 1],
      [at(len), y - 5],
      [at(len), y + 5],
      [at(0), y + 1],
    ],
    shell,
  )
  // a red band round the middle, the bell's open end in shadow
  for (let d = 6; d <= 7; d++) art.line(at(d), y - 1 - Math.round((d * 4) / len), at(d), y + 1 + Math.round((d * 4) / len), band)
  art.line(at(len), y - 5, at(len), y + 5, shade(shell, 0.35))
}

/** The breastplate's sculpting, a shine down one side, bare shoulders. */
function cuirass(body: Art, j: JerseyLook, cx: number, U: (o: number) => number, back: boolean): void {
  const shadow = hex(j.trim[0] ?? '#7a5a1e')
  const shine = hex(j.trim[1] ?? '#e8c374')
  if (back) {
    for (let o = 28; o <= 44; o++) body.dot(cx, U(o), shine)
    return
  }
  for (let x = -6; x <= 6; x++) body.dot(cx + x, U(39 - Math.round(x * x * 0.08)), shadow)
  for (let o = 29; o <= 38; o++) body.dot(cx, U(o), shadow)
  for (const o of [31, 34]) body.rect(cx - 3, U(o), 7, 1, shadow)
  body.rect(cx - 7, U(26), 15, 1, shadow)
  for (let o = 40; o <= 44; o++) body.dot(cx - 6, U(o), shine)
  body.dot(cx - 5, U(44), shine)
}

/** The head's middle: across the figure (with its sway), and 60 up from the feet (with the breath, and a slump's nod). The chin is 11 under it. */
export function headAt(pose: Pose, g: number): { hx: number; hy: number } {
  return { hx: CX + pose.sway, hy: g - 60 - pose.breath + (pose.slump ? 1 : 0) }
}

/** The secret rider's pixel head's box (pixel-road/clav-head.ts CLAV_AVATAR), its chin on the neck; from behind, turned round. */
function clavHeadBox(hx: number, hy: number, back = false): PhotoBox {
  const { rows, chin } = CLAV_AVATAR
  const w = rows[0]!.length
  return { x: back ? hx + chin - (w - 1) : hx - chin, y: hy + 11 - rows.length, w, h: rows.length }
}

/**
 * Where the secret rider's photo head goes on a figure drawn as `drawFigure(look, pose, g, opts)` would draw it, art px
 * in its picture (pixel-road/clav-head.ts `photoOver`, over the pixel head's box), marked `back` from behind: null for
 * anyone else.
 */
export function figurePhoto(look: Look, pose: Pose, g: number, opts: FigureOptions = {}): PhotoBox | null {
  if (opts.face || opts.bobble || riderOf(look.jersey) !== 'clav') return null
  const { hx, hy } = headAt(pose, g)
  const b = clavHeadBox(hx, hy, opts.back)
  const p = photoOver(b.x, b.y, b.w, b.h)
  return opts.back ? { ...p, back: true } : p
}

/** The secret rider's pixel head (pixel-road/clav-head.ts), its chin on the neck; from behind, its hair. The photo's fallback. */
export function clavHead(body: Art, hx: number, hy: number, back: boolean): void {
  const { rows, pal, chin } = CLAV_AVATAR
  const top = clavHeadBox(hx, hy).y
  const hair = hex(CLAV_HAIR)
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]!]
      if (!c) continue
      // seen from behind, the same head turned round: all hair down to the nape, the neck under it
      const x = back ? hx + chin - i : hx - chin + i
      body.dot(x, top + j, back ? (j < rows.length * 0.78 ? hair : shade(hex(c), 0.1)) : hex(c))
    }
  })
}

/** The hog rider's ears, standing up either side of the helmet, pointed, their insides darker. */
function hogEars(body: Art, hx: number, hy: number, skin: Pixel): void {
  for (const s of [-1, 1] as const) {
    body.poly(
      [
        [hx + s * 7, hy - 10],
        [hx + s * 14, hy - 8],
        [hx + s * 15, hy - 26],
      ],
      s < 0 ? skin : shade(skin, 0.12),
    )
    body.poly(
      [
        [hx + s * 10, hy - 11],
        [hx + s * 13, hy - 10],
        [hx + s * 14, hy - 21],
      ],
      hex(HIDE_DARK),
    )
  }
}

/**
 * The hog's face: small eyes set wide under a heavy brow, the snout's brown disc right in the middle with its two
 * nostrils, the tusks curling up either side of it, and a mouth under it that opens like anyone's.
 */
function hogFace(body: Art, pose: Pose, hx: number, hy: number): void {
  const lx = pose.look
  const dy = pose.lookDown ? 1 : 0
  for (const s of [-1, 1] as const) {
    const ex = hx + s * 6 + lx - (s > 0 ? 1 : 0)
    const ey = hy - 2 + dy
    body.rect(ex - (s < 0 ? 1 : 0), ey - 2, 3, 1, hex(HIDE_DARK))
    if (pose.eyes === 'open') body.rect(ex, ey, 2, 2, EYE)
    else body.rect(ex, ey + 1, 2, 1, EYE)
  }
  const sx = hx + lx
  const sy = hy + 4 + dy
  body.ellipse(sx, sy, 6.5, 5, hex(SNOUT))
  body.ellipse(sx, sy, 5, 3.8, hex(SNOUT_DISC))
  for (const s of [-1, 1] as const) body.rect(sx + s * 2 - (s < 0 ? 1 : 0), sy - 1, 2, 3, EYE)
  for (const s of [-1, 1] as const) {
    const tx = sx + s * 7
    body.dot(tx, sy + 4, hex(TUSK))
    body.dot(tx, sy + 3, hex(TUSK))
    body.dot(tx + s, sy + 2, hex(TUSK))
  }
  const open = pose.mouth === 'open' || pose.mouth === 'yawn'
  body.rect(sx - (open ? 1 : 2), sy + 6, open ? 3 : 5, open ? 2 : 1, MOUTH)
}

/** The skeleton's face: two deep sockets, the nose's hole, a row of teeth that drops open with the mouth. */
function skull(body: Art, pose: Pose, hx: number, hy: number): void {
  const lx = pose.look
  const dy = pose.lookDown ? 1 : 0
  for (const s of [-1, 1] as const) body.ellipse(hx + s * 4 + lx - (s > 0 ? 1 : 0), hy - 1 + dy, 2.5, 2.8, EYE)
  body.dot(hx + lx, hy + 3 + dy, EYE)
  body.rect(hx + lx - 1, hy + 4 + dy, 3, 1, EYE)
  const open = pose.mouth === 'open' || pose.mouth === 'yawn' || pose.mouth === 'grin' ? 1 : 0
  const my = hy + 6 + dy
  body.rect(hx + lx - 4, my, 9, 1 + open, EYE)
  for (const x of [-3, -1, 1, 3]) body.dot(hx + lx + x, my + 1 + open, EYE)
}

function face(body: Art, look: Look, pose: Pose, hx: number, hy: number): void {
  const r = riderOf(look.jersey)
  if (r === 'skeleton') return skull(body, pose, hx, hy)
  if (r === 'hog-rider') return hogFace(body, pose, hx, hy)
  const lx = pose.look
  const dy = pose.lookDown ? 1 : 0
  const female = look.body.sex === 'female'
  const hair = hex(look.body.hair)
  const skin = hex(look.body.skin)
  for (const s of [-1, 1] as const) {
    const ex = hx + s * 4 + lx - (s > 0 ? 1 : 0)
    const ey = hy - 1 + dy
    // brows, then the eye: open with a glint, half shut, or shut
    body.rect(ex - (s < 0 ? 1 : 0), ey - 3, 3, 1, hair)
    if (pose.eyes === 'open') {
      body.rect(ex, ey, 2, 3, EYE)
      body.dot(ex, ey, WHITE)
      if (female) body.dot(s < 0 ? ex - 1 : ex + 2, ey - 1, EYE)
    } else if (pose.eyes === 'half') {
      body.rect(ex, ey + 1, 2, 2, EYE)
      body.rect(ex - 1, ey + 1, 4, 1, shade(skin, 0.3))
    } else {
      body.rect(ex - (s < 0 ? 1 : 0), ey + 2, 3, 1, EYE)
    }
  }
  body.dot(hx + lx, hy + 4 + dy, shade(skin, 0.25))
  const my = hy + 7 + dy
  const mx = hx + lx
  switch (pose.mouth) {
    case 'smile':
      body.dot(mx - 2, my - 1, MOUTH)
      body.dot(mx + 2, my - 1, MOUTH)
      body.rect(mx - 1, my, 3, 1, MOUTH)
      break
    case 'grin':
      body.rect(mx - 2, my - 1, 5, 1, MOUTH)
      body.rect(mx - 1, my, 3, 1, MOUTH)
      body.rect(mx - 1, my - 1, 3, 1, WHITE)
      break
    case 'open':
      body.rect(mx - 1, my - 1, 3, 2, MOUTH)
      body.dot(mx, my, shade(MOUTH, 0.4))
      break
    case 'yawn':
      body.ellipse(mx, my, 1.4, 2, MOUTH)
      body.dot(mx, my + 1, shade(MOUTH, 0.5))
      break
    case 'flat':
      body.rect(mx - 1, my, 3, 1, MOUTH)
      break
  }
}

/** The helmet's outline shape: everything that changes the silhouette (the plume, a peak, the propeller), before the outline. */
function helmetShape(body: Art, h: HelmetLook, hx: number, hy: number, hair: Pixel, back: boolean, pose: Pose): void {
  const shell = hex(h.shell)
  const trim = hex(h.trim)
  const under = (rim: number) => (_x: number, y: number) => y <= rim
  switch (h.shape) {
    case 'aero':
      body.ellipse(hx, hy - 7, 12, 12, shell, under(hy - 5))
      break
    case 'leather':
      // a hairnet: the hair shows between leather strips
      body.ellipse(hx, hy - 6, 12, 10, hair, under(hy - 5))
      break
    case 'crested':
      body.ellipse(hx, hy - 5, 13, 11, shell, under(hy - 3))
      body.ellipse(hx, hy - 20, 3.5, 6.5, hex(h.crest ?? h.trim))
      if (!back)
        for (const s of [-1, 1] as const)
          body.poly(
            [
              [hx + s * 12, hy - 4],
              [hx + s * 8, hy - 4],
              [hx + s * 8, hy + 5],
              [hx + s * 11, hy + 4],
            ],
            shell,
          )
      break
    case 'cap':
      // a cotton cap sits lower than a helmet, hair at the temples; the short peak flipped up at the front
      body.ellipse(hx, hy - 6, 11.5, 8, shell, under(hy - 5))
      if (!back)
        body.poly(
          [
            [hx - 6, hy - 8],
            [hx + 6, hy - 8],
            [hx + 5, hy - 13],
            [hx - 5, hy - 13],
          ],
          trim,
        )
      break
    case 'propeller': {
      body.ellipse(hx, hy - 6, 12, 9.5, shell, under(hy - 5))
      body.rect(hx - 1, hy - 18, 3, 2, trim)
      body.rect(hx, hy - 21, 1, 3, TAPE)
      const half = [6, 3, 0, 3][pose.spin % 4]!
      body.rect(hx - half, hy - 22, half * 2 + 1, 2, hex(h.crest ?? h.trim))
      break
    }
    case 'mtb':
      body.ellipse(hx, hy - 6, 13, 11, shell, under(hy - 5))
      if (!back)
        body.poly(
          [
            [hx - 12, hy - 7],
            [hx + 12, hy - 7],
            [hx + 13, hy - 4],
            [hx - 13, hy - 4],
          ],
          trim,
        )
      break
    default:
      // road and visor
      body.ellipse(hx, hy - 6, 13, 11, shell, under(hy - 5))
  }
  // straps down to the chin (caps and the helm don't have them)
  if (!back && (h.shape === 'road' || h.shape === 'aero' || h.shape === 'visor' || h.shape === 'mtb' || h.shape === 'leather'))
    for (const s of [-1, 1] as const) body.line(hx + s * 10, hy - 4, hx + s * 6, hy + 9, h.shape === 'leather' ? shell : TAPE)
}

/** Vents, stripes, bands, the lens: inside the helmet, after the outline. */
function helmetDetails(body: Art, h: HelmetLook, hx: number, hy: number, back: boolean, hair: Pixel, skin: Pixel): void {
  const shell = hex(h.shell)
  const trim = hex(h.trim)
  const vents = (ys: readonly [number, number][]) => {
    for (const [dx, dy] of ys) body.rect(hx + dx, hy + dy, 2, 3, shade(shell, 0.55))
  }
  const shine = () => {
    body.rect(hx - 8, hy - 13, 2, 1, light(shell, 0.55))
    body.rect(hx - 9, hy - 12, 1, 2, light(shell, 0.45))
  }
  switch (h.shape) {
    case 'road':
      if (h.dots) for (const [dx, dy] of [[-7, -10], [-2, -14], [3, -11], [7, -8], [-4, -7], [1, -8]] as const) body.rect(hx + dx, hy + dy, 2, 2, trim)
      else body.rect(hx - 1, hy - 16, 2, 11, trim)
      vents([
        [-7, -13],
        [5, -13],
        [-5, -16],
        [3, -16],
      ])
      shine()
      return
    case 'aero':
      body.rect(hx - 11, hy - 6, 23, 1, trim)
      shine()
      return
    case 'leather':
      for (const dx of [-8, -3, 2, 7]) for (let y = hy - 16; y <= hy - 5; y++) if (body.get(hx + dx, y) === hair >>> 0) body.rect(hx + dx, y, 2, 1, shell)
      body.rect(hx - 11, hy - 6, 23, 1, shell)
      return
    case 'visor':
      if (!back) {
        body.poly(
          [
            [hx - 11, hy - 4],
            [hx + 11, hy - 4],
            [hx + 10, hy + 3],
            [hx - 10, hy + 3],
          ],
          trim,
        )
        body.line(hx - 6, hy + 2, hx - 2, hy - 3, light(trim, 0.5))
      }
      shine()
      return
    case 'crested':
      body.rect(hx - 12, hy - 5, 25, 1, trim)
      body.dot(hx - 6, hy - 12, hex('#e8c374'))
      body.dot(hx - 5, hy - 13, hex('#e8c374'))
      return
    case 'cap':
      body.rect(hx - 11, hy - 7, 23, 2, trim)
      return
    case 'propeller':
      body.rect(hx - 11, hy - 9, 23, 2, trim)
      return
    case 'mtb':
      vents([
        [-6, -14],
        [4, -14],
      ])
      // the peak's shadow on the brow
      if (!back) for (let x = hx - 9; x <= hx + 9; x++) if (body.get(x, hy - 3) === skin >>> 0) body.dot(x, hy - 3, shade(skin, 0.3))
      shine()
      return
  }
}

function eyewear(body: Art, e: EyewearLook, hx: number, hy: number): void {
  if (e.shape === 'none') return
  const frame = hex(e.frame)
  const lens = hex(e.lens)
  const ey = hy - 1
  switch (e.shape) {
    case 'wrap':
      body.rect(hx - 11, ey - 1, 23, 1, frame)
      for (const s of [-1, 1] as const) {
        body.rect(s < 0 ? hx - 10 : hx + 1, ey, 10, 3, lens)
        body.rect(s < 0 ? hx - 9 : hx + 2, ey, 2, 1, light(lens, 0.5))
      }
      body.dot(hx, ey, frame)
      return
    case 'shield':
      body.rect(hx - 11, ey - 2, 23, 1, frame)
      body.rect(hx - 11, ey - 1, 23, 4, lens)
      body.rect(hx - 10, ey + 3, 21, 1, lens)
      body.line(hx - 8, ey + 2, hx - 5, ey - 1, light(lens, 0.5))
      return
    case 'round':
    case 'goggles': {
      const r = e.shape === 'round' ? 2.5 : 3
      for (const s of [-1, 1] as const) {
        const ex = hx + s * 4 + (s < 0 ? 0 : -1) + 0.5
        body.each(
          (x, y) => Math.hypot(x - ex, y - (ey + 1)) <= r - 0.3,
          (_x, _y, c) => mix(c, lens, 0.5),
        )
        body.ring(ex, ey + 1, r, frame, e.shape === 'goggles' ? 2 : 1)
      }
      body.rect(hx - 1, ey + 1, 2, 1, frame)
      if (e.shape === 'goggles') for (const s of [-1, 1] as const) body.rect(s < 0 ? hx - 12 : hx + 9, ey, 4, 2, shade(frame, 0.2))
      return
    }
  }
}

// ---------- the bike, side on, facing left, its saddle where the rider's hand rests ----------

/** A box in the avatar picture, art px, the far edges inclusive. */
export interface ArtBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Where the parked bike is in the avatar picture: what the bike's close-up frames. Null with nothing drawn. */
export function bikeBox(b: BikeLook): ArtBox | null {
  const art = drawBike(b, GROUND)
  let box: ArtBox | null = null
  for (let y = 0; y < art.h; y++)
    for (let x = 0; x < art.w; x++) {
      if (!art.px[y * art.w + x]) continue
      if (!box) box = { x0: x, y0: y, x1: x, y1: y }
      else {
        box.x0 = Math.min(box.x0, x)
        box.x1 = Math.max(box.x1, x)
        box.y0 = Math.min(box.y0, y)
        box.y1 = Math.max(box.y1, y)
      }
    }
  return box
}

export function drawBike(b: BikeLook, g: number): Art {
  // the Hogbucks shop's bikes have drawings of their own (shop-bikes.ts)
  const shop = drawShopBike(b, g, AVATAR_W, AVATAR_H)
  if (shop) return shop
  const art = new Art(AVATAR_W, AVATAR_H)
  const frame = hex(b.colour)
  const trim = hex(b.trim)
  const Sx = CX - 18
  const R: Vec = [Sx + 5, g - 12]
  const F: Vec = [Sx - 34, g - 12]
  const BB: Vec = [Sx - 6, g - 11]
  const T: Vec = [Sx + 1, b.frame === 'mtb' ? g - 23 : g - 26]
  const H1: Vec = [Sx - 26, b.frame === 'steel' || b.frame === 'track' ? g - 26 : g - 28]
  const H2: Vec = [Sx - 28, g - 21]
  const th = b.frame === 'aero' || b.frame === 'tt' ? 3 : 2

  if (b.frame === 'chariot') return chariot(art, b, g)

  for (const [c, rear] of [
    [F, false],
    [R, true],
  ] as const)
    wheel(art, b, c[0], c[1], rear)
  // the frame
  const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
  L(R, T, shade(frame, 0.15))
  L(R, BB, shade(frame, 0.15))
  L(BB, T, frame, th)
  L(BB, H2, frame, th)
  L(T, H1, frame, b.frame === 'tt' || b.frame === 'aero' ? 3 : 2)
  L(H1, H2, frame, 2)
  if (b.frame === 'mtb') {
    // a suspension fork: the stanchions in the frame's colour, fat lowers in the trim
    L(H2, [F[0] + 1, g - 19 + 4], STEEL, 2)
    L([F[0] + 1, g - 15], F, trim, 3)
  } else L(H2, F, frame, 2)
  if (b.frame === 'steel') for (const [x, y] of [T, H1, H2, BB]) art.rect(x - 1, y - 1, 2, 2, trim)
  else if (b.frame !== 'mtb') art.line(BB[0] + 3, BB[1] - 3, BB[0] + 10, BB[1] - 9, trim, 1)
  // the saddle and its post
  art.line(T[0], T[1], Sx, g - 28, STEEL, 1)
  art.rect(Sx - 4, g - 30, 9, 2, SADDLE)
  // the cranks
  art.ring(BB[0], BB[1], 2.5, STEEL)
  art.line(BB[0], BB[1], BB[0] + 3, BB[1] + 4, STEEL, 1)
  art.rect(BB[0] + 2, BB[1] + 4, 3, 1, TAPE)
  // the stem and bars
  const stem: Vec = [H1[0] - 3, H1[1] - 2]
  L(H1, stem, TAPE, 2)
  switch (b.frame) {
    case 'mtb':
      L([stem[0] - 3, stem[1] - 1], [stem[0] + 3, stem[1] - 1], TAPE, 2)
      break
    case 'tt':
      L(stem, [stem[0] - 4, stem[1]], TAPE, 2)
      L([stem[0] - 4, stem[1]], [stem[0] - 5, stem[1] - 3], TAPE, 2)
      L([stem[0], stem[1] - 2], [stem[0] - 9, stem[1] - 2], TAPE, 1)
      break
    case 'track':
      L(stem, [stem[0] - 3, stem[1]], TAPE, 2)
      L([stem[0] - 3, stem[1]], [stem[0] - 4, stem[1] + 4], TAPE, 2)
      L([stem[0] - 4, stem[1] + 4], [stem[0] - 1, stem[1] + 5], TAPE, 2)
      break
    default: {
      const flare = b.frame === 'gravel' ? 1 : 0
      L(stem, [stem[0] - 3, stem[1]], TAPE, 2)
      L([stem[0] - 3, stem[1]], [stem[0] - 4 - flare, stem[1] + 3], TAPE, 2)
      L([stem[0] - 4 - flare, stem[1] + 3], [stem[0] - 2, stem[1] + 5], TAPE, 2)
    }
  }
  art.outline(NIGHT)
  goldShine(art, b, g)
  rocketPack(art, b, g)
  return art
}

function wheel(art: Art, b: BikeLook, cx: number, cy: number, rear: boolean): void {
  const r = 12
  const fat = b.frame === 'mtb' || b.frame === 'gravel'
  if (b.wheels === 'disc' && rear) {
    art.ellipse(cx, cy, r - 1, r - 1, DISC)
    for (const a of [-2.3, -1.9, -1.5]) art.rect(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 2, 2, hex(b.trim))
  } else {
    const spokes = hex(b.spokes ?? '#8a94a8')
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI + 0.3
      art.line(cx - Math.cos(a) * (r - 2), cy - Math.sin(a) * (r - 2), cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2), spokes, 1)
    }
    if (b.wheels === 'deep' || b.wheels === 'disc') {
      art.ring(cx, cy, r - 2, RIM, 3)
      art.rect(cx - 1, cy - r + 2, 3, 1, hex(b.trim))
    }
  }
  art.ring(cx, cy, r, TYRE, fat ? 3 : 2)
  if (b.frame === 'mtb') for (let i = 0; i < 16; i++) art.dot(cx + Math.cos((i / 16) * Math.PI * 2) * (r + 1), cy + Math.sin((i / 16) * Math.PI * 2) * (r + 1), TYRE)
  art.rect(cx - 1, cy - 1, 2, 2, HUB)
}

/** The Roman set's chariot: a bronze car over one big wheel, a red rail, a horse's head out front. */
function chariot(art: Art, b: BikeLook, g: number): Art {
  const bronze = hex(b.trim)
  const red = hex(b.spokes ?? '#a8212b')
  const wood = hex(b.colour)
  const cx = CX - 16
  const cy = g - 13
  const spokes = red
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.4
    art.line(cx - Math.cos(a) * 11, cy - Math.sin(a) * 11, cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, spokes, 1)
  }
  art.ring(cx, cy, 13, wood, 2)
  art.ring(cx, cy, 11, bronze, 1)
  art.rect(cx - 1, cy - 1, 3, 3, bronze)
  art.poly(
    [
      [cx - 14, cy - 2],
      [cx - 14, cy - 13],
      [cx - 10, cy - 17],
      [cx + 6, cy - 17],
      [cx + 6, cy - 2],
    ],
    bronze,
  )
  art.rect(cx - 13, cy - 14, 18, 1, red)
  // the pole out to the horse
  art.line(cx - 14, cy - 4, cx - 40, cy - 10, wood, 2)
  art.poly(
    [
      [cx - 40, cy - 8],
      [cx - 44, cy - 20],
      [cx - 50, cy - 18],
      [cx - 52, cy - 14],
      [cx - 46, cy - 12],
      [cx - 44, cy - 6],
    ],
    bronze,
  )
  art.line(cx - 41, cy - 9, cx - 42, cy - 21, red, 2)
  art.outline(NIGHT)
  art.dot(cx - 48, cy - 16, NIGHT)
  return art
}

// ---------- the backdrop ----------

/** The backdrop's sky, top to bottom, by the light of day. */
export const SKY = {
  day: ['#6fb7ec', '#8fcaf2', '#b2dcf6', '#d4ecfa'],
  dusk: ['#3b4a8c', '#7a5a9a', '#d77a6a', '#f2b06a'],
  night: ['#0d1730', '#14223f', '#1b2c4f', '#24365e'],
}

/** The backdrop's lights in the sky: every fifth star bright, the rest faint; the moon; the sun by day and at dusk. */
export const SKY_LIGHTS = { star: '#ffffff', faintStar: '#9fb0d0', moon: '#eef2f7', sun: '#fff2b0', duskSun: '#ffd08a' } as const

/** A little stretch of the Pixel Road's world behind the avatar: sky by the time of day (0 day, 0.5 dusk, 1 night), hills, grass. */
export function drawBackdrop(art: Art, night: number, g: number, scroll = 0): void {
  const sky = night < 0.25 ? SKY.day : night < 0.75 ? SKY.dusk : SKY.night
  const horizon = g - 34
  // four bands, dithered into each other over the last rows of each
  for (let y = 0; y < horizon; y++) {
    const band = Math.min(3, Math.floor((y / horizon) * 4))
    const t = (y / horizon) * 4 - band
    for (let x = 0; x < art.w; x++) {
      const into = band < 3 && (BAYER[y % 4]![x % 4]! + 0.5) / 16 < (t - 0.6) * 2.5
      art.dot(x, y, hex(sky[into ? band + 1 : band]!))
    }
  }
  if (night >= 0.75) {
    // stars that stay put, and a moon
    let s = 7
    for (let i = 0; i < 26; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff
      const x = s % art.w
      const y = (s >> 8) % (horizon - 6)
      art.dot(x, y, hex(i % 5 === 0 ? SKY_LIGHTS.star : SKY_LIGHTS.faintStar))
    }
    art.ellipse(18, 16, 5, 5, hex(SKY_LIGHTS.moon))
    art.ellipse(20, 14, 4, 4, hex(sky[0]!))
  } else art.ellipse(20, 18, 6, 6, hex(night >= 0.25 ? SKY_LIGHTS.duskSun : SKY_LIGHTS.sun))
  const dim = (c: string) => (night >= 0.75 ? mix(hex(c), hex('#0d1730'), 0.55) : night >= 0.25 ? mix(hex(c), hex('#3b2a4a'), 0.25) : hex(c))
  // far hills, then near ones, rolling by when the scene moves
  for (let x = 0; x < art.w; x++) {
    const X = x + scroll * 0.25
    const far = Math.round(horizon - 6 - 5 * Math.sin(X * 0.05) - 3 * Math.sin(X * 0.13 + 1))
    art.rect(x, far, 1, horizon - far + 8, dim('#8fb7a0'))
    const X2 = x + scroll * 0.5
    const near = Math.round(horizon + 2 - 4 * Math.sin(X2 * 0.07 + 2) - 2 * Math.sin(X2 * 0.19))
    art.rect(x, near, 1, art.h - near, dim('#5f9a55'))
  }
  // the grass the rider stands on, and tufts
  for (let y = g - 14; y < art.h; y++) art.rect(0, y, art.w, 1, dim(y < g - 11 ? '#6aae4c' : '#62a245'))
  for (let x = 3; x < art.w; x += 9) {
    const X = (((x + Math.round(scroll)) % art.w) + art.w) % art.w
    art.dot(X, g - 2, dim('#7cc25a'))
    art.dot(X + 1, g - 3, dim('#7cc25a'))
  }
}

/** The shadow under the rider, smaller as they leave the ground. */
export function drawShadow(art: Art, lift: number, g: number): void {
  const rx = Math.max(6, 13 - lift)
  for (let y = g - 1; y <= g + 1; y++)
    for (let x = CX - rx; x <= CX + rx; x++) {
      const u = (x - CX) / (rx + 0.3)
      const v = (y - g) / 1.6
      if (u * u + v * v <= 1) art.dot(x, y, mix(art.get(x, y), NIGHT, 0.35))
    }
}

/** 0 by day, 0.5 at dusk or dawn, 1 at night, by the local hour. */
export function nightAt(d: Date): number {
  const h = d.getHours()
  return h >= 7 && h < 18 ? 0 : (h >= 18 && h < 20) || (h >= 5 && h < 7) ? 0.5 : 1
}

/**
 * Where the picture closes in for a focus, as a CSS zoom of the whole picture: the scale, and the shift (shares of
 * its size) that brings the part to the middle without showing past an edge.
 */
export function focusZoom(focus: AvatarFocus, bike: ArtBox | null = null): { scale: number; x: number; y: number } {
  const at: Record<typeof focus, [number, number, number]> = {
    all: [1, 0.5, 0.5],
    head: [2.6, CX / AVATAR_W, 46 / AVATAR_H],
    // higher and wider than the head, for what stands up off the helmet (a duck, a cone, a propeller)
    hat: [2, CX / AVATAR_W, 40 / AVATAR_H],
    eyes: [3.2, CX / AVATAR_W, 52 / AVATAR_H],
    torso: [2, CX / AVATAR_W, 78 / AVATAR_H],
    back: [2, CX / AVATAR_W, 78 / AVATAR_H],
    legs: [2, CX / AVATAR_W, 101 / AVATAR_H],
    // the bike drawn (`bike`, bikeBox: a shop bike can be a penny-farthing or a tandem) with a little room round it,
    // else the road bike's own frame
    bike: bike ? [Math.min(1.6, Math.max(1, Math.min(AVATAR_W / (bike.x1 - bike.x0 + 14), AVATAR_H / (bike.y1 - bike.y0 + 14)))), (bike.x0 + bike.x1) / 2 / AVATAR_W, (bike.y0 + bike.y1) / 2 / AVATAR_H] : [1.4, 47 / AVATAR_W, 92 / AVATAR_H],
  }
  const [scale, fx, fy] = at[focus]
  const room = (scale - 1) / (2 * scale)
  const clamp = (f: number) => Math.min(0.5 + room, Math.max(0.5 - room, f))
  return { scale, x: -scale * (clamp(fx) - 0.5), y: -scale * (clamp(fy) - 0.5) }
}

export interface SceneOptions {
  /** 0 day .. 1 night. */
  night: number
  bike?: boolean
  /** A coach, off the bike: their face and hat (FigureOptions.face). */
  face?: CoachFace
  /** Animation ticks (about nine a second) for the pet; 0 holds it still. */
  t?: number
  /** The pet beside the rider (left out of the wave toast). */
  pets?: boolean
  /** The renderer draws the secret rider's photo head over the picture (`scenePhoto`), so the pixel head is left off. */
  photoHead?: boolean
  /** The pet doing a trick or eating a treat (Hogbucks: pixel-road/extras/pet-acts.ts); `still` under Reduce Motion. */
  petAct?: PetAct | null
  still?: boolean
}

/** How far round the figure is turned for a pose (1 face on, -1 its back to us), never quite edge on. */
const sceneTurn = (pose: Pose): number => (Math.abs(pose.turn) < 0.18 ? Math.sign(pose.turn || 1) * 0.18 : pose.turn)

/**
 * Where the secret rider's photo head goes in `drawAvatarScene(look, pose, opts)`'s picture, art px, narrowed as the
 * figure turns round (the back of it from behind); null for anyone else.
 */
export function scenePhoto(look: Look, pose: Pose, opts: SceneOptions): PhotoBox | null {
  const turn = sceneTurn(pose)
  const b = figurePhoto(look, pose, GROUND - pose.lift, { back: turn < 0, face: opts.face })
  if (!b) return null
  const k = Math.abs(turn)
  return { ...b, x: CX + (b.x - CX) * k + Math.round(pose.slide ?? 0), w: b.w * k }
}

/** The whole picture: backdrop, bike, shadow and the rider in their pose. */
export function drawAvatarScene(look: Look, pose: Pose, opts: SceneOptions): Art {
  const art = new Art(AVATAR_W, AVATAR_H)
  drawBackdrop(art, opts.night, GROUND)
  // the pet beside the rider (pets.ts): the goose gang's other two back in the scenery, the rest in front of everything
  const pet = opts.pets === false || opts.face ? null : petLayers(look.pet, 'avatar', opts.t ?? 0, AVATAR_W, AVATAR_H, opts.petAct ?? null, opts.still ?? false)
  if (pet?.far) layHazed(art, pet.far, opts.night)
  // grown by treats, it stands behind the rider and the bike (pet-growth.ts), never covering them
  const grown = !!look.pet.fed
  if (pet && grown) layPet(art, pet.pen)
  // (the pet stands beside the avatar, never in a shop bike's basket or on its back seat, which carries a baguette)
  if (opts.bike !== false) {
    art.paste(drawBike(look.bike, GROUND))
    // what a shop costume carries on the bike (a briefcase on a rack, a whisk in the cage)
    if (!opts.face && shopCostume(look.jersey)) {
      const kit = new Art(AVATAR_W, AVATAR_H)
      drawCostumeBike(kit, look, CX, GROUND)
      kit.outline(NIGHT)
      art.paste(kit)
    }
  }
  drawShadow(art, pose.lift, GROUND)
  const turn = sceneTurn(pose)
  const figure = drawFigure(look, { ...pose, armL: opts.bike === false && pose.armL === 'rest' ? 'down' : pose.armL }, GROUND - pose.lift, { back: turn < 0, face: opts.face, photoHead: opts.photoHead })
  // a moonwalk slides the whole figure (and its shadow stays put, as it would on a polished floor)
  art.paste(figure, Math.round(pose.slide ?? 0), 0, Math.abs(turn), CX)
  if (pet && !grown) layPet(art, pet.pen)
  return art
}

/**
 * The figure alone (as a crew podium shows it), widened to PODIUM_W with the rider's pet beside them, behind the figure;
 * `photoHead` as drawFigure takes it (the photo goes where `figurePhoto(look, pose, GROUND)` says).
 */
export function drawPodiumFigure(look: Look, pose: Pose, t: number, photoHead = false): Art {
  const fig = drawFigure(look, pose, GROUND, { photoHead })
  const art = new Art(PODIUM_W, AVATAR_H)
  art.paste(fig)
  const pet = petLayers(look.pet, 'podium', t, PODIUM_W, AVATAR_H)
  if (pet) layPetBehind(art, pet.pen)
  return art
}

// ---------- a coach's portrait: head and shoulders, for their icon ----------

/** The portrait's size, art px (square). */
export const PORTRAIT = 40
/** Standing still, arms down, smiling: the portrait's pose. */
const STILL: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'down', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }

/** A coach's head and shoulders, hat and all, on nothing (the icon puts their colour behind). */
export function drawCoachPortrait(look: Look, face: CoachFace): Art {
  const figure = drawFigure(look, STILL, GROUND, { face })
  const art = new Art(PORTRAIT, PORTRAIT)
  // the head's middle is 60 up from the feet; a crown's points and a campaign hat go up 18 above it (40 px is twice
  // over in a 40 px icon on a Retina screen)
  const x0 = CX - PORTRAIT / 2
  const y0 = GROUND - 60 - 20
  for (let y = 0; y < PORTRAIT; y++) art.px.set(figure.px.subarray((y0 + y) * AVATAR_W + x0, (y0 + y) * AVATAR_W + x0 + PORTRAIT), y * PORTRAIT)
  return art
}

// ---------- riding now: the Pixel Road's own rider, pedalling on a little road ----------

export const RIDING_W = 64
export const RIDING_H = 64
const RIDING_GROUND = 55
const sprites = new SpriteCache(96)

/** Where the rider's wheels touch the riding scene's road, art px. */
const RIDING_AT = { x: 30, y: RIDING_GROUND + 1 } as const

/** The rider's sprite in the riding scene at `ms`, and how far a shop bike lifts it. */
function ridingSprite(look: Look, ms: number, photoHead: boolean) {
  const metres = (ms / 1000) * 8.5
  const crank = (ms / 1000) * ((85 / 60) * Math.PI * 2)
  // a shop bike shows off what it does, as on the Wardrobe (extras/bikes.ts): the basket bouncing, the BMX hopping
  const m = previewMoment(Math.floor(ms / 110))
  const phase = bikePhase(look.bike.frame, m)
  const lift = bikeLift(look.bike.frame, m, 0, () => 0)
  // the pet follows on the road behind, as everywhere on the avatar, never riding on a shop bike's seat or in its basket
  const s = sprites.get({ kind: 'rider', frame: pedalFrame(crank), spoke: spokeFrame(metres), tilt: 0, standing: false, look: petAside(look), phase, photoHead })
  return { s, m, lift, crank, metres, phase }
}

/** Where the secret rider's photo head goes in `drawRidingScene(look, ms, …)`'s picture, art px; null for anyone else. */
export function ridingPhoto(look: Look, ms: number, photoHead = false): PhotoBox | null {
  const { s, lift } = ridingSprite(look, ms, photoHead)
  return s.photo ? { ...s.photo, x: RIDING_AT.x + s.photo.x, y: RIDING_AT.y - lift + s.photo.y } : null
}

/**
 * The rider on their bike, pedalling at 85 rpm along a road that rolls by: half the avatar's resolution, so the road's
 * sprite fills it. `photoHead`: the renderer draws the secret rider's photo head over it (`ridingPhoto`).
 */
export function drawRidingScene(look: Look, ms: number, night: number, photoHead = false, petAct: PetAct | null = null, still = false): Art {
  const art = new Art(RIDING_W, RIDING_H)
  const metres = (ms / 1000) * 8.5
  drawBackdrop(art, night, RIDING_GROUND, metres * 6)
  // the pet follows on the road behind, at the road's own size (grown by treats, behind the rider: laid first)
  const pet = petLayers(look.pet, 'riding', Math.floor(ms / 110), RIDING_W, RIDING_H, petAct, still)
  // the road, its dashes rolling by
  const road = hex(night >= 0.75 ? '#2b2f3a' : '#4a4e58')
  art.rect(0, RIDING_GROUND - 3, art.w, art.h - RIDING_GROUND + 3, road)
  art.rect(0, RIDING_GROUND - 4, art.w, 1, shade(road, 0.35))
  const dash = hex(BRAND.board)
  const off = Math.floor(metres * 6) % 16
  for (let x = -off; x < art.w; x += 16) art.rect(x, RIDING_GROUND + 3, 7, 1, dash)
  if (pet && look.pet.fed) layPet(art, pet.pen)
  const { s, m, lift, crank, phase } = ridingSprite(look, ms, photoHead)
  const sprite = new Art(s.w, s.h)
  sprite.px.set(s.px)
  // the minutes ladder's extras that go on the rider and the bike (pets, trails and auras stay on the road)
  const worn: Look = { ...look, pet: { kind: 'none' }, trail: { kind: 'none' }, aura: { kind: 'none' } }
  const { x: X, y: Y } = RIDING_AT
  const extras = wearsExtras(worn) ? (ridingPen ??= new Pen()) : null
  if (extras) {
    drawExtras(extras, worn, { standing: false, tilt: 0, bob: lift, ...extrasOffsets(look.bike.frame, false, pedalFrame(crank), phase) }, m, s)
    layOver(art.px, art.w, art.h, extras, 'back', X, Y)
    layOver(art.px, art.w, art.h, extras, 'backfx', X, Y)
  }
  art.paste(sprite, X - s.ox, Y - s.oy - lift)
  if (extras) {
    layOver(art.px, art.w, art.h, extras, 'front', X, Y)
    layOver(art.px, art.w, art.h, extras, 'fx', X, Y)
  }
  if (pet && !look.pet.fed) layPet(art, pet.pen)
  return art
}
let ridingPen: Pen | null = null

/** A look whose pet would ride on its bike, with the pet left off the bike (kept per look, so the sprites cache by it). */
const aside = new WeakMap<Look, Look>()
function petAside(look: Look): Look {
  if (!petRides(look)) return look
  let l = aside.get(look)
  if (!l) {
    l = { ...look, pet: { kind: 'none' } }
    aside.set(look, l)
  }
  return l
}
