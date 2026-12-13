import { describe, expect, it } from 'vitest'
import { hex } from '../pixel-road/color'
import { hslOf, pinkJersey, riderBlue } from '../pixel-road/colour-rules'
import { COACH_INK } from '../wardrobe'
import { rasterSprite } from '../pixel-road/sprites'
import type { CoachOutfit } from '../hogbucks/coach-shop'
import { CoachClock, drawBobbleScene, drawCoachScene, bobbleFor, bobbleLook, COACH_SCENE } from './coach-talk'
import { BOBBLE_HAT, bobbleHat, dressBobble, dressCoachAvatar, dressCoachLook, outfitHat } from './coach-outfits'
import { drawRide, rideGlides, rideLift } from './coach-rides'
import { COACH_AVATARS, type CoachAvatar } from './coaches'

const OUTFITS: CoachOutfit[] = ['tracksuit', 'toga', 'santa', 'lifeguard']
const all = Object.entries(COACH_AVATARS) as [string, CoachAvatar][]
const colours = (o: unknown, out: string[] = []): string[] => {
  if (typeof o === 'string' && o.startsWith('#')) out.push(o)
  else if (o && typeof o === 'object') for (const v of Object.values(o)) colours(v, out)
  return out
}
const m = new CoachClock(3, 0, { roam: false }).at(500, { still: true, lookAt: 0 })

describe('the coach outfits', () => {
  it('keep the coach’s rule: never pink, never the rider’s blue, in any coach’s look', () => {
    for (const [id, a] of all)
      for (const o of OUTFITS) for (const c of colours([dressCoachAvatar(a, o).look, outfitHat(o)])) expect(pinkJersey(hex(c)) || riderBlue(hex(c)), `${id} ${o} ${c}`).toBe(false)
  })

  it('add no pink to any picture of any coach: on the bike, on the infield, and as a bobblehead', () => {
    /** The pixels the coach rule counts as pink (some coaches' own faces have one already: the comic's bowtie). */
    const pink = (px: Uint32Array) => {
      const out = new Set<number>()
      for (let i = 0; i < px.length; i++) if (px[i]! >>> 24 !== 0 && pinkJersey(px[i]!)) out.add(i)
      return out
    }
    const bike = (look: CoachAvatar['look']) => rasterSprite({ kind: 'coach', frame: 2, spoke: 0, tilt: 0, standing: false, look }).px
    for (const [id, a] of all) {
      const plainBike = pink(bike(a.look))
      const plainInfield = pink(drawCoachScene(a.look, a.face, m, 500).px)
      for (const o of OUTFITS) {
        const d = dressCoachAvatar(a, o)
        for (const i of pink(bike(d.look))) expect(plainBike.has(i), `${id} ${o} on the bike at ${i}`).toBe(true)
        for (const i of pink(drawCoachScene(d.look, d.face, m, 500).px)) expect(plainInfield.has(i), `${id} ${o} on the infield at ${i}`).toBe(true)
      }
    }
    for (const o of OUTFITS) {
      const sc = drawBobbleScene(dressBobble(bobbleLook(), o), bobbleFor(), m, 500)
      expect(pink(sc.body.px).size + pink(sc.arms.px).size, `bobblehead ${o}`).toBe(0)
    }
  })

  it('keep their reds well clear of the coach rule’s cutoff', () => {
    for (const c of [COACH_INK.santa.red, COACH_INK.guard.red]) expect(hslOf(hex(c)).l, c).toBeLessThan(0.32)
  })

  it('change the clothes and leave the face, the helmet and the bike', () => {
    for (const o of OUTFITS) {
      const a = COACH_AVATARS['drill-sergeant']
      const d = dressCoachAvatar(a, o)
      expect(d.look.jersey).not.toEqual(a.look.jersey)
      expect([d.look.helmet, d.look.bike, d.look.body]).toEqual([a.look.helmet, a.look.bike, a.look.body])
      expect({ ...d.face, hat: a.face.hat, hatColour: a.face.hatColour, hatTrim: a.face.hatTrim }).toEqual(a.face)
      expect(dressCoachLook(a.look, o)).toEqual(d.look)
    }
    expect(dressCoachAvatar(COACH_AVATARS.zen, null)).toBe(COACH_AVATARS.zen)
    // Santa's hat and the toga's wreath take the place of a hat; the tracksuit and the lifeguard keep their own
    expect(dressCoachAvatar(COACH_AVATARS['drill-sergeant'], 'santa').face.hat).toBe('santa')
    expect(dressCoachAvatar(COACH_AVATARS['drill-sergeant'], 'toga').face.hat).toBe('laurel')
    expect(dressCoachAvatar(COACH_AVATARS['drill-sergeant'], 'tracksuit').face.hat).toBe('campaign')
    expect(outfitHat('lifeguard')).toBeNull()
  })

  it('are drawn on the infield, standing and on the bike, each its own picture', () => {
    for (const o of OUTFITS) {
      const a = COACH_AVATARS['hype-coach']
      const d = dressCoachAvatar(a, o)
      expect(drawCoachScene(d.look, d.face, m, 500).px.join(), o).not.toBe(drawCoachScene(a.look, a.face, m, 500).px.join())
      const bike = (look: typeof a.look) => rasterSprite({ kind: 'coach', frame: 2, spoke: 0, tilt: 0, standing: false, look }).px.join()
      expect(bike(d.look), o).not.toBe(bike(a.look))
      const sc = drawBobbleScene(dressBobble(bobbleLook(), o), bobbleFor(), m, 500)
      expect(sc.body.px.join(), o).not.toBe(drawBobbleScene(bobbleLook(), bobbleFor(), m, 500).body.px.join())
    }
  })

  it('put a hat on a bobblehead’s photo for Santa and the toga, sized to the head', () => {
    for (const o of ['santa', 'toga'] as const) {
      const h = bobbleHat(o)!
      expect([h.w, h.h]).toEqual([BOBBLE_HAT.w, BOBBLE_HAT.h])
      expect(h.px.some((c) => c >>> 24 !== 0)).toBe(true)
      for (let i = 0; i < h.px.length; i++) if (h.px[i]! >>> 24 !== 0) expect(pinkJersey(h.px[i]!), `${o} at ${i}`).toBe(false)
    }
    expect(bobbleHat('tracksuit')).toBeNull()
    expect(bobbleHat(null)).toBeNull()
  })
})

describe('the coach’s rides', () => {
  it('stand them on the Segway, sit them in the golf cart, walk them behind the hot dog cart', () => {
    expect([rideLift('segway'), rideLift('golfcart'), rideLift('hotdogcart'), rideLift(null)]).toEqual([3, -7, 0, 0])
    expect([rideGlides('segway'), rideGlides('golfcart'), rideGlides('hotdogcart')]).toEqual([true, true, false])
  })

  it('draw in the scene with nothing pink, and change the picture', () => {
    const a = COACH_AVATARS.professional
    const plain = drawCoachScene(a.look, a.face, m, 500).px.join()
    for (const r of ['golfcart', 'hotdogcart', 'segway'] as const) {
      expect(drawCoachScene(a.look, a.face, m, 500, r).px.join(), r).not.toBe(plain)
      for (const layer of ['back', 'front'] as const) {
        const art = drawRide(r, layer, 160, 120, 80, 113, true)
        for (const c of art.px) if (c >>> 24 !== 0) expect(pinkJersey(c), r).toBe(false)
      }
    }
  })

  it('keep a canopy off a bobblehead, whose photo head stands too tall for one', () => {
    for (const r of ['golfcart', 'hotdogcart'] as const) {
      expect(drawRide(r, 'back', 160, 120, 80, 113, true).px.some((c) => c >>> 24 !== 0), r).toBe(true)
      expect(drawRide(r, 'back', 160, 120, 80, 113, false).px.some((c) => c >>> 24 !== 0), r).toBe(false)
    }
  })

  it('fit the infield’s picture', () => {
    expect(COACH_SCENE.w).toBeGreaterThanOrEqual(56)
  })
})
