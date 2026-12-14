// Putting the extras round the rider's sprite, the way the approved mockups
// did: every worn extra drawn into the pen's layers in slot order (auras at the
// back, hats on top), the solid layers outlined in Night, then laid over the
// frame in two goes, behind the sprite and in front of it. With nothing extra
// worn nothing is drawn, so the default rider is the road's old rider.
import { BONE, costumeHat, fireFree, hasWheels, petRides, shopCostume, type Look } from '../../wardrobe'
import { alpha } from '../color'
import type { Raster } from '../raster'
import type { Sprite } from '../sprites'
import { sleeveColour } from '../sprites-wardrobe'
import { bodyMap, COSTUME_PROPS } from './costume'
import { layOver, type Pen } from './pen'
import { BACKS, BITS, FACES, FOAM_ELBOW, HATS, markerMustache, WHEELS } from './rider'
import { HATCH_S, HIP, SHOULDER, STAND_BACK, STAND_HEAD, STAND_HIP, STAND_SHOULDER, type Moment } from './shared'
import { AURAS, followersOfRidingPet, hatching, PETS, TRAILS } from './world'
import { bikeExtras, bikeHasExtras, trailShift } from './bikes'
import { beginAct, endAct, type ActPlace } from './pet-acts'
import { wheelSpots } from '../sprites-shop'

export interface ExtrasPose {
  standing: boolean
  /** The road's tilt, radians (nose up is negative). */
  tilt: number
  /** Art px a standing rider rises on the down stroke (and the BMX's hop). */
  bob: number
  /**
   * Where the head and the middle of the back are, from where the mockups' seated rider has them, on a shop bike that
   * seats the rider its own way (sprites-shop.ts `extrasOffsets`); left out, the road bike's, seated or standing.
   */
  head?: readonly [number, number]
  back?: readonly [number, number]
  /** The hips and shoulders on such a bike, for a costume's props, which turn with the torso. */
  hip?: readonly [number, number]
  shoulder?: readonly [number, number]
}

/** Whether a look wears anything the sprite doesn't draw itself (the skeleton's jaw rattles round it too). */
export function wearsExtras(look: Look, m?: Pick<Moment, 'hatchS'>): boolean {
  return (
    (m?.hatchS !== undefined && m.hatchS !== null) ||
    // a shop costume's props (extras/costume.ts)
    shopCostume(look.jersey) !== null ||
    look.jersey.pattern === 'skeleton' ||
    look.hat.kind !== 'none' ||
    look.face.kind !== 'none' ||
    look.back.kind !== 'none' ||
    look.bits.kind !== 'none' ||
    look.wheels.kind !== 'none' ||
    look.trail.kind !== 'none' ||
    look.pet.kind !== 'none' ||
    look.aura.kind !== 'none' ||
    // the gold bike's glint, the rocket's flame, the mower's stripe, the tub's bubbles, the hoverboard's glow
    bikeHasExtras(look.bike.frame) ||
    // a friend's marker-pen mustache (Hogbucks)
    look.mustache === true
  )
}

/**
 * Where a pet does its tricks on the road: behind the rider, a stick or a treat tossed back from the near hand. A flyer
 * grown by treats stays under the pen's sky (its top, crown and all, under 100 px over the road: never up over the ride's
 * banner).
 */
const ROAD_PLACE: ActPlace = { k: 1, away: -1, back: 28, hand: [8, -22], still: false, sky: -100, ground: 0 }
/** The pets drawn in shapes rather than pictures: they loop rather than flip. */
const PROCEDURAL: ReadonlySet<string> = new Set(['hatchling', 'drake', 'dragon', 'elder', 'phoenix'])

/** Whether the trail shows now: only while the rider rolls, and never under Reduce Motion. */
export const trailShows = (look: Look, m: Moment): boolean => look.trail.kind !== 'none' && (m.preview || (m.moving && !m.still))

/** Draws every extra in `look` into the pen (cleared first), ready to lay over a frame. */
export function drawExtras(pen: Pen, look: Look, pose: ExtrasPose, moment: Moment, sprite?: Sprite): void {
  pen.reset(pose.tilt, pose.bob)
  // nothing burns on the rickshaw, which carries Sir Loin (never cooked): what's only fire (the fire trail, the flaming
  // wheels: bike-kinds.ts FIRE_ONLY) is left off, and the rest goes out
  const noFire = fireFree(look.bike.frame)
  const m = noFire && !moment.noFire ? { ...moment, noFire: true } : moment
  const head = pose.head ?? (pose.standing ? STAND_HEAD : ([0, 0] as const))
  const back = pose.back ?? (pose.standing ? STAND_BACK : ([0, 0] as const))
  const { aura, trail, pet, wheels, bits, face, hat } = look
  // back to front, the order the mockups were approved in
  pen.world()
  if (aura.kind !== 'none') AURAS[aura.kind](pen, m, aura.grow ?? 0)
  if (aura.kind === 'gold' && sprite) auraGlow(pen, sprite, pose.bob, m.t)
  if (trailShows(look, m) && trail.kind !== 'none' && trail.kind !== 'afterimage' && !(noFire && trail.kind === 'flames')) {
    // starting behind a bike longer than the road bike (the tandem, the rickshaw's cab), never under it
    pen.shiftX = trailShift(look.bike.frame)
    TRAILS[trail.kind](pen, m, trail.grow ?? 0)
    pen.shiftX = 0
  }
  // the egg hatching on this ride: the hatchling hops out of it and follows from then on, whatever else was following
  const hatch = m.hatchS ?? null
  if (hatch !== null && hatch < HATCH_S * 1.3) hatching(pen, hatch)
  if (hatch !== null) {
    if (hatch >= HATCH_S * 0.8) PETS.hatchling(pen, m, 0)
  } else if (pet.kind !== 'none') {
    // a pet that rides on the bike (the tandem's back seat, the cruiser's basket) is drawn by the sprite (its hat too);
    // only what follows it still walks
    if (petRides(look)) followersOfRidingPet(pen, m, pet.kind, pet.grow ?? 0)
    else if (pet.hat || m.petAct || pet.fed) {
      // a hat from the shop on its head, a trick or a treat (pet-acts.ts), and how big its treats have made it
      const place = ROAD_PLACE
      place.still = m.still
      beginAct(pen, m.petAct ?? null, pet.kind, place, PROCEDURAL.has(pet.kind), pet.fed ?? 0, pet.hat)
      PETS[pet.kind](pen, m, pet.grow ?? 0)
      endAct(pen, m.petAct ?? null, pet.kind, pet.hat, place)
    } else PETS[pet.kind](pen, m, pet.grow ?? 0)
  }
  pen.attach(back[0], back[1])
  // an egg worn on the back is the one that hatched
  if (look.back.kind !== 'none' && !(hatch !== null && look.back.kind === 'egg')) BACKS[look.back.kind](pen, m, look.back.grow ?? 0)
  // a shop costume's props: on the body (turned with the torso), the bike and the head (its headgear only with no hat
  // worn over it)
  const costume = shopCostume(look.jersey)
  if (costume) {
    const hip = pose.hip ?? (pose.standing ? STAND_HIP : HIP)
    const shoulder = pose.shoulder ?? (pose.standing ? STAND_SHOULDER : SHOULDER)
    COSTUME_PROPS[costume](pen, m, { head, body: bodyMap(hip, shoulder), hip: [hip[0] - HIP[0], hip[1] - HIP[1]], bike: look.bike.frame }, costumeHat(look))
  }
  pen.attach()
  // on the bike's own wheels (none on a horse, a war hog, a hoverboard or castors)
  if (wheels.kind !== 'none' && hasWheels(look.bike.frame) && !(noFire && wheels.kind === 'flames')) WHEELS[wheels.kind](pen, m, wheelSpots(look.bike.frame))
  if (bits.kind === 'foam-finger') {
    // held up off the bars in the near hand, the arm going with the shoulders when the rider stands
    pen.attach(head[0], head[1])
    pen.use('front')
    pen.line(SHOULDER[0], SHOULDER[1], FOAM_ELBOW[0], FOAM_ELBOW[1], sleeveColour(look), 2)
  }
  if (bits.kind !== 'none') BITS[bits.kind](pen, m, bits.grow ?? 0)
  bikeExtras(pen, look, m)
  pen.attach()
  pen.attach(head[0], head[1])
  if (look.jersey.pattern === 'skeleton') skullJaw(pen, m)
  if (face.kind !== 'none') FACES[face.kind](pen, m, face.grow ?? 0)
  // a friend's marker-pen mustache, over whatever's worn (Hogbucks)
  if (look.mustache) markerMustache(pen, m.scribble ?? 1)
  if (hat.kind !== 'none') HATS[hat.kind](pen, m, hat.grow ?? 0)
  pen.outline()
}

/**
 * The skeleton's jaw, rattling on the bumps: now and then while riding (every few seconds, on a loop on the Wardrobe)
 * it drops open twice, a pixel down off the skull, about a second apart (nothing blinks faster). Shut, the sprite's
 * own teeth show; never under Reduce Motion.
 */
export function jawOpen(m: Moment): boolean {
  if (m.still || !(m.moving || m.preview)) return false
  const c = m.t % (m.preview ? 20 : 40)
  return c < 14 && c % 10 < 4
}

function skullJaw(pen: Pen, m: Moment): void {
  if (!jawOpen(m)) return
  pen.use('fx')
  // the mouth open under the teeth, the jaw a pixel lower
  pen.rect(8, -31, 4, 1, '#1b1d22')
  pen.rect(8, -30, 4, 1, BONE)
}

/** The layers that go behind the rider, laid over a frame with the rider's wheels touching at (X, Y). */
export function layBehind(r: Raster, pen: Pen, X: number, Y: number): void {
  // a pet grown by treats furthest back, behind the rider's own cape and wings
  layOver(r.px, r.w, r.h, pen, 'pet', X, Y)
  layOver(r.px, r.w, r.h, pen, 'petfx', X, Y)
  layOver(r.px, r.w, r.h, pen, 'back', X, Y)
  layOver(r.px, r.w, r.h, pen, 'backfx', X, Y)
}

/** The layers that go in front of the rider. */
export function layInFront(r: Raster, pen: Pen, X: number, Y: number): void {
  layOver(r.px, r.w, r.h, pen, 'front', X, Y)
  layOver(r.px, r.w, r.h, pen, 'fx', X, Y)
}

/** The afterimages: three fading copies of the rider behind, a bike length apart (in eighths, as the road blends). */
export const AFTERIMAGES: readonly { dx: number; alpha: number; frame: number }[] = [
  { dx: 42, alpha: 1 / 8, frame: 5 },
  { dx: 28, alpha: 2 / 8, frame: 6 },
  { dx: 14, alpha: 3 / 8, frame: 7 },
]

/** How far each pixel round a sprite is from it (up to 3), worked out once per sprite. */
const AURA_REACH = 3
const reach = new WeakMap<Sprite, Float32Array>()
function distances(s: Sprite): Float32Array {
  let d = reach.get(s)
  if (d) return d
  d = new Float32Array(s.w * s.h).fill(9)
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && alpha(s.px[y * s.w + x] ?? 0) > 0
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      if (solid(x, y)) continue
      let best = 9
      for (let dy = -AURA_REACH; dy <= AURA_REACH; dy++) for (let dx = -AURA_REACH; dx <= AURA_REACH; dx++) if (solid(x + dx, y + dy)) best = Math.min(best, Math.hypot(dx, dy))
      d[y * s.w + x] = best
    }
  reach.set(s, d)
  return d
}

/** The golden aura's glow, hugging the rider's own outline. */
function auraGlow(pen: Pen, s: Sprite, bob: number, t: number): void {
  const d = distances(s)
  const pulse = 0.8 + 0.2 * Math.sin(t * 0.5)
  pen.use('backfx')
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const best = d[y * s.w + x] ?? 9
      if (best > AURA_REACH) continue
      pen.soft(x - s.ox, y - s.oy - bob, best <= 1.5 ? '#ffe27a' : '#f2c230', (0.85 - best * 0.22) * pulse)
    }
}
