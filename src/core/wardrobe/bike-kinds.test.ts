import { describe, expect, it } from 'vitest'
import { canStand, carriesBaguette, directDrive, HOP, hopAt, isShopFrame, petRides, previewHop, SHOP_FRAMES } from './bike-kinds'
import { itemById } from './catalog'
import { shopItem } from '../hogbucks/shop'
import type { BikeLook, PetKind } from './look'

const bike = (frame: BikeLook['frame']): BikeLook => ({ frame, colour: '#000000', trim: '#000000', wheels: 'spoked' })
const with_ = (frame: BikeLook['frame'], pet: PetKind) => ({ bike: bike(frame), pet: { kind: pet } })

/** A road up a steady climb to a crest at 200 m, over the top and down the other side. */
const crest = (m: number): number => (m < 190 ? 5 : m < 210 ? 5 - (m - 190) * 0.5 : -5)

describe('the shop’s bikes, as every renderer rides them', () => {
  it('are the shop’s own wardrobe items, under the ids the shop opens', () => {
    for (const f of SHOP_FRAMES) {
      const i = itemById(`bike.${f}`)
      expect(i?.look, f).toMatchObject({ frame: f })
      expect(isShopFrame(f)).toBe(true)
      const shop = shopItem(f === 'gold' ? 'bike-gold' : `bike-${f}`)
      expect(shop?.wardrobe, f).toBe(`bike.${f}`)
      expect(i?.unlock, f).toEqual({ kind: 'bought', price: shop!.price })
    }
    expect(isShopFrame('road')).toBe(false)
  })

  it('lets the rider stand only where a real one could', () => {
    expect(SHOP_FRAMES.filter(canStand)).toEqual(['tandem', 'bmx', 'rocket', 'gold'])
    expect(canStand('road')).toBe(true)
  })

  it('turns the penny-farthing’s, the unicycle’s and the Big Wheel’s wheel with the cranks', () => {
    expect(SHOP_FRAMES.filter(directDrive)).toEqual(['penny', 'unicycle', 'bigwheel'])
  })

  it('carries the pet on the tandem’s back seat and in the cruiser’s basket, the flyers still flying, and a baguette with no pet', () => {
    expect(petRides(with_('tandem', 'dog'))).toBe(true)
    expect(petRides(with_('cruiser', 'goose'))).toBe(true)
    expect(petRides(with_('cruiser', 'dragon'))).toBe(false)
    expect(petRides(with_('tandem', 'hatchling'))).toBe(false)
    expect(petRides(with_('road', 'dog'))).toBe(false)
    expect(carriesBaguette(with_('cruiser', 'none'))).toBe(true)
    expect(carriesBaguette(with_('cruiser', 'phoenix'))).toBe(true)
    expect(carriesBaguette(with_('cruiser', 'pigeon'))).toBe(false)
    expect(carriesBaguette(with_('tandem', 'none'))).toBe(false)
  })

  it('hops the BMX over the top of a climb, and nowhere else', () => {
    const lifts = Array.from({ length: 400 }, (_, i) => hopAt(i, crest))
    const up = lifts.map((l, i) => (l > 0 ? i : -1)).filter((i) => i >= 0)
    expect(up.length).toBeGreaterThan(0)
    // all of it within the hop's length of the crest, the grade's zero at 200 m
    for (const m of up) expect(Math.abs(m - 200)).toBeLessThanOrEqual(HOP.m / 2)
    expect(Math.max(...lifts)).toBeGreaterThan(0.9)
    expect(Math.max(...lifts)).toBeLessThanOrEqual(1)
    // never on the flat, nor over a ripple with no climb up to it
    for (let m = 0; m < 400; m += 0.5) {
      expect(hopAt(m, () => 0)).toBe(0)
      expect(hopAt(m, (d) => Math.sin(d / 3) * 0.8)).toBe(0)
    }
  })

  it('hops on a loop off the bike, in the air a little of the time', () => {
    let air = 0
    for (let s = 0; s < HOP.previewS * 4; s += 0.05) {
      const h = previewHop(s)
      expect(h).toBeGreaterThanOrEqual(0)
      expect(h).toBeLessThanOrEqual(1)
      if (h > 0) air++
    }
    expect(air / (HOP.previewS * 4 / 0.05)).toBeCloseTo(HOP.airS / HOP.previewS, 1)
  })
})
