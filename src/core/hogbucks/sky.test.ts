import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveLook } from '../wardrobe'
import { SKY_RIDE_KINDS } from '../community/watch-rides'
import { SKY_ENTRANCE_KINDS } from '../pixel-road/sky-entrances'
import { shopItem, SHOP } from './shop'
import { drawSkyPreview } from './sky-preview'
import { entranceOf, readSkyChoice, rideOf, sameSky, SKY_ENTRANCE_ID, SKY_ENTRANCE_IDS, SKY_RIDE_ID, SKY_RIDE_IDS, skyItemOn, skyNow, withSkyItem } from './sky'

// Hogbucks' Your cloud: what a watcher rides and arrives by, one of each at a time, only what they own.

const own = (...items: string[]) => items.map((item) => ({ item, uses: 0, until: null }))
const migration = readFileSync(new URL('../../../supabase/migrations/20261223040000_hogbucks_clouds.sql', import.meta.url), 'utf8')

describe('Your cloud', () => {
  it('sells every ride and entrance on the cloud shelf, kept for good, at Ray’s prices', () => {
    const shelf = SHOP.filter((i) => i.shelf === 'cloud').map((i) => i.id)
    expect([...SKY_RIDE_IDS, ...SKY_ENTRANCE_IDS].sort()).toEqual(shelf.sort())
    for (const id of shelf) {
      expect(shopItem(id)!.kind, id).toBe('keep')
      expect(shopItem(id)!.ready, id).toBe(true)
    }
    // under 1,000 as listed, 1,000 to 10,000 half again: 7,500 is in that band, so the throne is 11,250
    expect(Object.fromEntries(shelf.map((id) => [id, shopItem(id)!.price]))).toEqual({
      'cloud-storm': 500,
      'cloud-tub': 3_000,
      'cloud-blimp': 3_750,
      'cloud-ufo': 6_000,
      'cloud-throne': 11_250,
      'cloud-chair': 4_500,
      'entrance-lightning': 600,
      'entrance-parachute': 600,
      'entrance-rocket': 600,
      'entrance-rainbow': 600,
    })
  })

  it('draws every ride and plays every entrance it sells', () => {
    expect(SKY_RIDE_IDS.map((id) => rideOf(id)).sort()).toEqual([...SKY_RIDE_KINDS].sort())
    expect(SKY_ENTRANCE_IDS.map(entranceOf).sort()).toEqual([...SKY_ENTRANCE_KINDS].sort())
    // a newer build's is a plain cloud, floating in
    expect(rideOf('cloud-unicorn')).toBeNull()
    expect(entranceOf('entrance-teleport')).toBeNull()
  })

  it('keeps the cuck chair out of the iPhone build: never told to a room there, and drawn there as a plain cloud', () => {
    expect(shopItem('cloud-chair')!.noPhone).toBe(true)
    expect(rideOf('cloud-chair')).toBe('chair')
    expect(rideOf('cloud-chair', true)).toBeNull()
    expect(rideOf('cloud-throne', true)).toBe('throne')
    const c = { ride: 'cloud-chair', entrance: 'entrance-rocket' }
    expect(skyNow(c, own('cloud-chair', 'entrance-rocket'), 0)).toEqual(c)
    expect(skyNow(c, own('cloud-chair', 'entrance-rocket'), 0, true)).toEqual({ ride: null, entrance: 'entrance-rocket' })
  })

  it('takes the same ids as the database does', () => {
    for (const id of SKY_RIDE_IDS) expect(id).toMatch(SKY_RIDE_ID)
    for (const id of SKY_ENTRANCE_IDS) expect(id).toMatch(SKY_ENTRANCE_ID)
    expect('kit-googly').not.toMatch(SKY_RIDE_ID)
    expect(migration).toContain(`'^cloud-[a-z0-9-]{1,32}$'`)
    expect(migration).toContain(`'^entrance-[a-z0-9-]{1,32}$'`)
    expect(SKY_RIDE_ID.source).toBe('^cloud-[a-z0-9-]{1,32}$')
    expect(SKY_ENTRANCE_ID.source).toBe('^entrance-[a-z0-9-]{1,32}$')
  })

  it('keeps one ride and one entrance on at a time, and reads only what it knows from kv', () => {
    let c = readSkyChoice({ ride: 'cloud-blimp', entrance: 'entrance-teleport', extra: 1 })
    expect(c).toEqual({ ride: 'cloud-blimp', entrance: null })
    expect(readSkyChoice('nonsense')).toEqual({ ride: null, entrance: null })
    c = withSkyItem(c, 'cloud-ufo', true)
    expect(c.ride).toBe('cloud-ufo')
    c = withSkyItem(c, 'entrance-rocket', true)
    expect(skyItemOn(c, 'entrance-rocket')).toBe(true)
    c = withSkyItem(c, 'cloud-blimp', false)
    expect(c.ride).toBe('cloud-ufo')
    c = withSkyItem(c, 'cloud-ufo', false)
    expect(c).toEqual({ ride: null, entrance: 'entrance-rocket' })
    expect(withSkyItem(c, 'road-snow', true)).toBe(c)
  })

  it('tells the room only what the rider owns', () => {
    const c = { ride: 'cloud-throne', entrance: 'entrance-rainbow' }
    expect(skyNow(c, own('entrance-rainbow'), 0)).toEqual({ ride: null, entrance: 'entrance-rainbow' })
    expect(skyNow(c, own('cloud-throne', 'entrance-rainbow'), 0)).toEqual(c)
    expect(sameSky(skyNow(c, [], 0), { ride: null, entrance: null })).toBe(true)
  })
})

describe('the shop’s preview', () => {
  const look = resolveLook({}, '#2456c9')
  const W = 112
  const H = 64
  const picture = (item: string, t: number, still = false) => {
    const px = new Uint32Array(W * H)
    drawSkyPreview(px, { item, look, name: 'DANA', ride: null, t, still, w: W, h: H })
    return px
  }
  it('shows the rider in every ride, and every entrance’s still picture on the shelf', () => {
    const sky = picture('burn', 0).join()
    for (const id of [...SKY_RIDE_IDS, ...SKY_ENTRANCE_IDS]) {
      expect(picture(id, 0, true).join(), id).not.toBe(sky)
      // still: the same whenever
      expect(picture(id, 0, true).join(), id).toBe(picture(id, 2.7, true).join())
    }
  })
  it('plays an entrance on a loop', () => {
    expect(picture('entrance-parachute', 0.2).join()).not.toBe(picture('entrance-parachute', 1.4).join())
  })
})
