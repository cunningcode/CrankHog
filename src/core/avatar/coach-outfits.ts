// The Hogbucks shop's coach outfits (core/hogbucks/coach-shop.ts) on the
// rider's own coach: a tracksuit, a toga with a laurel wreath, Santa's suit and
// hat, a lifeguard's vest. An avatar coach (coaches.ts) wears it in pixels and
// in 3D, standing in Settings → Coach and on the Home infield, and on the bike
// beside the rider; a photo coach (a caricature) wears it as their bobblehead's
// body, the hat over the photo. Their own face stays theirs; Santa's hat and
// the wreath take the place of a hat they had. The colours keep the coach's
// rule (pixel-road/colour-rules.ts): never pink, never the rider's blue.
import { hex, mix } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { COACH_INK, type Look, type PantsLook } from '../wardrobe'
import type { CoachOutfit } from '../hogbucks/coach-shop'
import { Art } from './art'
import type { CoachAvatar, CoachFace } from './coaches'

/** What an outfit puts on the body: the jersey (its costume pattern) and the legs. */
function dressLook(look: Look, outfit: CoachOutfit): Look {
  const skin = look.body.skin
  switch (outfit) {
    case 'tracksuit': {
      const k = COACH_INK.tracksuit
      const pants: PantsLook = { pattern: 'tights', base: k.base, trim: k.stripe, socks: k.base, shoes: '#f4f4f0' }
      return { ...look, jersey: { pattern: 'tracksuit', base: k.base, trim: [k.stripe] }, pants }
    }
    case 'toga': {
      const k = COACH_INK.toga
      // the cloth to the knee, bare shins and sandals
      const pants: PantsLook = { pattern: 'knickers', base: k.cloth, trim: k.cloth, socks: skin, shoes: k.sandal }
      return { ...look, jersey: { pattern: 'toga', base: k.cloth, trim: [k.border] }, pants }
    }
    case 'santa': {
      const k = COACH_INK.santa
      const pants: PantsLook = { pattern: 'tights', base: k.red, trim: k.red, socks: k.boots, shoes: k.boots }
      return { ...look, jersey: { pattern: 'santa', base: k.red, trim: [k.fur] }, pants }
    }
    case 'lifeguard': {
      // the coach's own vest (look.ts `guard`), in a deep red: the shop's lifeguard costume's red counts as pink beside the riders
      const k = COACH_INK.guard
      const pants: PantsLook = { pattern: 'bibs', base: k.red, trim: k.red, socks: '#f4f4f0' }
      return { ...look, jersey: { pattern: 'guard', base: k.top, trim: [k.red] }, pants }
    }
  }
}

/** The hat an outfit brings, over (or in place of) the coach's own. */
export function outfitHat(outfit: CoachOutfit | null): Pick<CoachFace, 'hat' | 'hatColour' | 'hatTrim'> | null {
  if (outfit === 'santa') return { hat: 'santa', hatColour: COACH_INK.santa.red, hatTrim: COACH_INK.santa.fur }
  if (outfit === 'toga') return { hat: 'laurel', hatColour: '#3f8a3a', hatTrim: '#2a6a2a' }
  return null
}

/** An avatar coach in an outfit (or as they are, with none). */
export function dressCoachAvatar(a: CoachAvatar, outfit: CoachOutfit | null): CoachAvatar {
  if (!outfit) return a
  const hat = outfitHat(outfit)
  return { look: dressLook(a.look, outfit), face: hat ? { ...a.face, ...hat } : a.face }
}

/** A coach's look on the bike in an outfit: the body dressed, their own helmet and bike kept. */
export const dressCoachLook = (look: Look, outfit: CoachOutfit | null): Look => (outfit ? dressLook(look, outfit) : look)

/** A photo coach's bobblehead body in an outfit (coach-talk.ts bobbleLook): the suit swapped for it, the gloves kept. */
export const dressBobble = (look: Look, outfit: CoachOutfit | null): Look => (outfit ? dressLook(look, outfit) : look)

/** A bobblehead's hat, art px: as wide as the photo head (coach-talk.ts BOBBLE_HEAD), its brim on the bottom row. */
export const BOBBLE_HAT = { w: 36, h: 22 } as const

/**
 * The hat an outfit puts on a photo coach's head, in pixels with the Night outline (Santa's hat, the toga's wreath), or
 * null: the renderer lays it over the photo, turning with the head on its spring.
 */
export function bobbleHat(outfit: CoachOutfit | null): Art | null {
  const hat = outfitHat(outfit)
  if (!hat) return null
  const { w, h } = BOBBLE_HAT
  const a = new Art(w, h)
  const cx = w / 2
  const night = hex(BRAND.night)
  if (hat.hat === 'santa') {
    const red = hex(COACH_INK.santa.red)
    const fur = hex(COACH_INK.santa.fur)
    a.poly(
      [
        [2, h - 4],
        [6, h - 12],
        [13, h - 17],
        [22, h - 18],
        [30, h - 14],
        [33, h - 9],
        [28, h - 10],
        [26, h - 4],
      ],
      red,
    )
    a.line(9, h - 10, 20, h - 15, mix(red, night, 0.25))
    a.rect(1, h - 5, w - 2, 5, fur)
    a.ellipse(32, h - 8, 3, 3, fur)
  } else {
    // two sprays of leaves meeting at the top of the head, a gold tie where they meet
    const leaf = hex(hat.hatColour ?? '#3f8a3a')
    const dark = hex(hat.hatTrim ?? '#2a6a2a')
    for (const s of [-1, 1] as const)
      for (let i = 0; i < 7; i++) {
        const x = Math.round(cx + s * (15 - i * 2))
        const y = h - 3 - Math.round(Math.sin((i / 6) * (Math.PI / 2)) * 7)
        a.rect(s < 0 ? x : x - 1, y, 2, 2, i % 2 ? dark : leaf)
        a.dot(x + s, y - 1, leaf)
      }
    a.rect(cx - 1, h - 11, 2, 2, hex('#d9a82a'))
  }
  a.outline(night)
  return a
}
