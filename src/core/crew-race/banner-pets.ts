// The crew-mates' pets on the crew's banner (December 2026, Ray: "make sure
// the characters pets are included in the epic of the crew's section, they
// should be playing in the background"): every pet a crew-mate has with them
// plays behind the crew, under the arch, at the size its treats have made it
// (core/wardrobe/pet-growth.ts, the avatar card's `petFed`) and with its crown
// when it's full. They run across and back in pairs, one chasing the other a
// moment behind; at each end they stop and do a trick (at the right end any of
// them, at the left end, facing back, only the ones without a word, which a
// mirrored picture would print backwards), then run back. Flyers do the same
// higher up, more slowly, bobbing. Under Reduce Motion each stands still at its
// own spot. Pure: scenes.ts draws them in pixels, crew-banner-3d.ts in 3D, both
// from the same path, so the two banners agree.
import { PET_ACT_S, petFlies, trickFor, type PetAct, type PetActKind } from '../pixel-road/extras/pet-acts'
import type { PetKind } from '../wardrobe'

/** Where a pet on the banner is and what it's doing now (one object, filled in again each call). */
export interface BannerPetState {
  /** Across its run, 0 at the left end to 1 at the right. */
  u: number
  /** Facing right (the pictures' own way); left, they're drawn mirrored. */
  right: boolean
  /** Running (its legs going), or stopped at an end. */
  moving: boolean
  /** A trick at an end, or nothing. */
  act: PetAct | null
  /** How far in from each end of the run it turns, art px: a chaser stops short of the one it chases. */
  inset: number
  /** A flyer's bob, art px (down positive); 0 for a walker. */
  bob: number
}

/** Seconds to run across, for a walker and a flyer. */
export const RUN_S = 9
export const FLY_S = 13
/** Seconds stopped at each end: long enough for the longest trick, a fetch. */
export const PAUSE_S = 5
/** How far behind the one it chases a chaser runs, s, and how far short of it it stops, art px. */
export const CHASE_S = 0.7
export const CHASE_PX = 16

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
/** The tricks with no word to say: all a pet facing back (left) does. */
const WORDLESS: readonly PetActKind[] = ['flip', 'fetch']

export const blankPetState = (): BannerPetState => ({ u: 0.5, right: true, moving: false, act: null, inset: 0, bob: 0 })

/**
 * Pet `i` of the `n` on the banner (in the crew's order) at `ms`: pairs spread round the run, the second of each pair
 * chasing the first. `still`: Reduce Motion, each at its own spot facing right, nothing playing. A grown pet's
 * tricks stay under the place's sky (pet-acts.ts keeps them there). Fills in `out` (and its `act`, kept for
 * reuse) and returns it.
 */
export function bannerPet(i: number, n: number, kind: PetKind, ms: number, still: boolean, out: BannerPetState = blankPetState(), act: PetAct = { kind: 'flip', s: 0 }): BannerPetState {
  const flyer = kind !== 'none' && petFlies(kind)
  out.inset = 0
  out.bob = 0
  out.act = null
  if (still || n <= 0) {
    out.u = n <= 0 ? 0.5 : (i + 0.5) / n
    out.right = true
    out.moving = false
    return out
  }
  const run = flyer ? FLY_S : RUN_S
  const P = 2 * (run + PAUSE_S)
  const pairs = Math.ceil(n / 2)
  const chaser = i % 2 === 1
  const at = ms / 1000 - (chaser ? CHASE_S : 0) + (Math.floor(i / 2) / pairs) * P
  const lap = Math.floor(at / P)
  const tau = at - lap * P
  if (tau < run) {
    out.u = ease(tau / run)
    out.right = true
    out.moving = true
  } else if (tau < run + PAUSE_S) {
    out.u = 1
    out.right = true
    out.moving = false
    const k = trickFor(lap + i)
    const s = tau - run
    if (s < PET_ACT_S[k]) {
      act.kind = k
      act.s = s
      out.act = act
    }
  } else if (tau < 2 * run + PAUSE_S) {
    out.u = 1 - ease((tau - run - PAUSE_S) / run)
    out.right = false
    out.moving = true
  } else {
    out.u = 0
    out.right = false
    out.moving = false
    const k = WORDLESS[(lap + i) % WORDLESS.length]!
    const s = tau - 2 * run - PAUSE_S
    if (s < PET_ACT_S[k]) {
      act.kind = k
      act.s = s
      out.act = act
    }
  }
  if (chaser) out.inset = CHASE_PX
  if (flyer) out.bob = Math.round(Math.sin(ms / 700 + i * 1.3) * 2)
  return out
}

/** A pet's x on the banner (its feet, or a flyer's middle), art px, for a run from `from` to `to`. */
export function bannerPetX(s: BannerPetState, from: number, to: number): number {
  return Math.round(from + s.inset + (to - from - 2 * s.inset) * s.u)
}
