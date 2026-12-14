import { describe, expect, it } from 'vitest'
import { PET_KINDS, resolveLook, withPetFed, withPetHat, type Look } from '../wardrobe'
import { hex } from '../pixel-road/color'
import { Pen } from '../pixel-road/extras/pen'
import { drawExtras } from '../pixel-road/extras/compose'
import { previewMoment } from '../pixel-road/extras/shared'
import { drawAvatarScene } from './figure'
import type { Pose } from './animate'
import { petLayers } from './pets'

// Pets grown by treats (core/wardrobe/pet-growth.ts), as the avatar and the Pixel Road draw them.
const STAND: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'rest', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }
const look = (pet: string, fed: number, hat = false): Look => withPetFed(withPetHat(resolveLook({ pet: `pet.${pet}` }, '#2456c9'), hat ? 'top' : null), fed)
const solid = (pen: Pen): number => (['pet', 'back', 'front'] as const).reduce((n, l) => n + pen.layers[l].reduce((m, p) => m + (p >>> 24 === 255 ? 1 : 0), 0), 0)
/** The top row anything solid is drawn on, in the pen. */
function topRow(pen: Pen): number {
  let top = Infinity
  for (const l of ['pet', 'back', 'front'] as const) if (pen.drawn[l].x1 >= pen.drawn[l].x0) top = Math.min(top, pen.drawn[l].y0)
  return top
}
const CROWN_SHADE = hex('#b8862b') >>> 0
const has = (pen: Pen, c: number): boolean => (['pet', 'back', 'front'] as const).some((l) => pen.layers[l].some((p) => p >>> 0 === c))

describe('pets grown by treats', () => {
  it('are drawn just as before with none', () => {
    for (const pet of ['dog', 'goose', 'dragon', 'ghost']) {
      const before = drawAvatarScene(resolveLook({ pet: `pet.${pet}` }, '#2456c9'), STAND, { night: 0, t: 3 })
      const none = drawAvatarScene(look(pet, 0), STAND, { night: 0, t: 3 })
      expect(none.px).toEqual(before.px)
    }
  })

  it('get bigger with each treat', () => {
    for (const pet of ['dog', 'goose', 'pigeon', 'hatchling']) {
      const sizes = [0, 10, 25].map((fed) => solid(petLayers(look(pet, fed).pet, 'avatar', 3, 120, 120)!.pen))
      expect(sizes[1]!).toBeGreaterThan(sizes[0]!)
      expect(sizes[2]!).toBeGreaterThan(sizes[1]!)
    }
  })

  it('go behind the rider, never over them', () => {
    for (const pet of PET_KINDS) {
      const pen = petLayers(look(pet, 30).pet, 'avatar', 3, 120, 120)!.pen
      // on layers of their own, never the rider's front or back ones
      for (const l of ['front', 'fx', 'back', 'backfx'] as const) expect(pen.drawn[l].x1 < pen.drawn[l].x0, `${pet} ${l}`).toBe(true)
    }
  })

  it('stay under the avatar’s sky, a top hat and the crown included', () => {
    for (const pet of PET_KINDS)
      for (const place of ['avatar', 'podium'] as const) {
        const pen = petLayers(look(pet, 50, true).pet, place, 3, 144, 120)!.pen
        // (the Night outline goes a pixel past)
        expect(topRow(pen), `${pet} ${place}`).toBeGreaterThanOrEqual(13)
      }
  })

  it('wear the crown at 50, and only then', () => {
    for (const pet of ['dog', 'goose', 'dragon', 'drone']) {
      expect(has(petLayers(look(pet, 49).pet, 'avatar', 3, 120, 120)!.pen, CROWN_SHADE), pet).toBe(false)
      expect(has(petLayers(look(pet, 50).pet, 'avatar', 3, 120, 120)!.pen, CROWN_SHADE), pet).toBe(true)
    }
  })

  it('on the road, fly no higher than the sky allows and walk behind the rider', () => {
    const m = { ...previewMoment(3), preview: false, moving: true }
    for (const pet of PET_KINDS) {
      const pen = new Pen()
      drawExtras(pen, look(pet, 50, true), { standing: false, tilt: 0, bob: 0 }, m)
      // the pen's rows from its top: -110 rider px; the sky is 100 over the road, the outline a pixel past
      expect(topRow(pen) - pen.oy, pet).toBeGreaterThanOrEqual(-101)
      expect(pen.drawn.front.x1 < pen.drawn.front.x0, pet).toBe(true)
      expect(has(pen, CROWN_SHADE), pet).toBe(true)
    }
  })
})
