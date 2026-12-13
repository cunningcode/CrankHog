// The Hogbucks shop's riders (look.ts's RiderPattern), worn in the jersey slot.
// Each is a whole other body rather than a costume over the rider's, so it
// also puts things over the rest of the outfit, in the look every renderer
// draws from (resolveLook): the skin, and for some the pants, the shades and
// what goes on the head. The outfit keeps its own ids, so taking the rider off
// puts everything back as it was.
import { RIDER_PATTERNS, type JerseyLook, type Look, type RiderPattern } from './look'

/** The brainrot set's deep-fried colours: violet where the app's brainrot mode has hot pink, as Sir Loin is the only pink thing on the road. */
export const DEEP = { purple: '#2b0046', violet: '#a83bff', yellow: '#fffb00', cyan: '#00ffea' } as const

/** The skeleton's bone, and the black suit the bones are printed on. */
export const BONE = '#e9e4d4'
export const SUIT = '#15161a'
/**
 * The hog rider's hide, the darker stripe down its back and its bristles, its paler belly, the snout's tan and its
 * brown disc, the tusks and the trotters: brown all over, never pink (Sir Loin is the only pink thing).
 */
export const HIDE = '#8a5a3a'
export const HIDE_DARK = '#5e3b24'
export const BELLY = '#b08560'
export const SNOUT = '#a8744c'
export const SNOUT_DISC = '#7d4f32'
export const TUSK = '#efe6cf'
export const HOOF = '#2a1d15'
/** The secret rider's skin and hair, from the approved photo head (pixel-road/clav-head.ts), for the arms and neck under it. */
export const CLAV_SKIN = '#c78e6d'
export const CLAV_HAIR = '#1b1511'

export const isRider = (j: JerseyLook): j is JerseyLook & { pattern: RiderPattern } => (RIDER_PATTERNS as readonly string[]).includes(j.pattern)

/** Which rider a jersey is, or null for a jersey. */
export const riderOf = (j: JerseyLook): RiderPattern | null => (isRider(j) ? j.pattern : null)

/**
 * The look as drawn with a rider on: the skeleton's suit down the legs and bone for skin, the skull keeping the head's
 * shape and place so helmets, hats, faces and shades sit on it as they always do; the hog's hide all over a hog's body,
 * a hog's head under the helmet (a hat still goes on, nothing goes on its face); the secret rider's brainrot kit (the
 * deep-fried side-panel tights), no shades, hat or face over the photo head, and its own skin. Any other jersey changes
 * nothing.
 */
export function riderOver(look: Look): Look {
  switch (riderOf(look.jersey)) {
    case 'skeleton':
      return { ...look, pants: { pattern: 'tights', base: SUIT, trim: SUIT, socks: SUIT }, body: { ...look.body, skin: BONE } }
    case 'hog-rider':
      // an animal all over: hide down to the trotters (no shorts, no human skin anywhere), on a hog's barrel of a body
      // whoever wears it, the hog's own face with nothing on it but the helmet and a hat
      return {
        ...look,
        pants: { pattern: 'tights', base: HIDE, trim: HIDE_DARK, socks: HIDE },
        eyewear: { ...look.eyewear, shape: 'none' },
        face: { kind: 'none' },
        body: { ...look.body, sex: 'male', skin: HIDE },
      }
    case 'clav':
      return {
        ...look,
        pants: { pattern: 'panel', base: DEEP.purple, trim: DEEP.cyan, socks: DEEP.yellow },
        eyewear: { ...look.eyewear, shape: 'none' },
        hat: { kind: 'none' },
        face: { kind: 'none' },
        body: { sex: 'male', skin: CLAV_SKIN, hair: CLAV_HAIR },
      }
    default:
      return look
  }
}
