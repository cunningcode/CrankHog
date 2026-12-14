import { describe, expect, it } from 'vitest'
import { BOARS, STAMPEDE } from './boars'
import { DARES, STORM, TAILWIND } from './dares'
import { SHOP } from './shop'
import { TRAY } from './tray'
import { readSendPrices, SEND_GROUPS, WATCH_SENDS } from './watch-sends'

describe('what a watcher sends, as the shop lists it', () => {
  it('lists every dare, boar, gift and prank the trays offer, once, in a known group, never as something the shop sells', () => {
    const ids = WATCH_SENDS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of [...DARES.filter((d) => d.ready).map((d) => d.id), STORM.id, ...BOARS.filter((b) => b.ready).map((b) => b.id), STAMPEDE.id, TAILWIND.id, ...TRAY.filter((t) => t.ready).map((t) => t.id)]) expect(ids).toContain(id)
    for (const s of WATCH_SENDS) {
      expect(SEND_GROUPS.some((g) => g.id === s.group)).toBe(true)
      expect(SHOP.some((i) => i.id === s.id), s.id).toBe(false)
      // a price, or its own words for one
      expect(s.price !== null || !!s.priceWords, s.id).toBe(true)
    }
  })

  it('takes the trays’ prices: the lightning bolt 50, the Hogfather 500, the pooled storm and stampede', () => {
    const p = readSendPrices(null)
    expect([p.get('dare-bolt'), p.get('boar-father'), p.get('prank-mustache'), p.get(STORM.id), p.get(STAMPEDE.id)]).toEqual([50, 500, 150, 200, 300])
    expect(WATCH_SENDS.find((s) => s.id === STORM.id)?.pooled).toBe(true)
  })

  it('reads the database’s price where its list has the item, as the trays do, and leaves a tip as any amount', () => {
    const p = readSendPrices([
      { item: 'dare-bolt', price: 60 },
      { item: 'gift-tip', price: 5 },
      { item: 'not-a-send', price: 1 },
      { item: 'boar-wild', price: -3 },
    ])
    expect(p.get('dare-bolt')).toBe(60)
    expect(p.get('gift-tip')).toBeNull()
    expect(p.has('not-a-send')).toBe(false)
    expect(p.get('boar-wild')).toBe(100)
  })

  it('lists a treat for their pet, priced as the shop’s treat', () => {
    expect(readSendPrices(null).get('pet-toss')).toBe(50)
    expect(readSendPrices([{ item: 'pet-treat', price: 70 }]).get('pet-toss')).toBe(70)
  })
})
