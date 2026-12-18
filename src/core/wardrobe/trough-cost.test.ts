import { describe, expect, it } from 'vitest'
import { CATALOG } from './catalog'
import { ACHIEVEMENT_MIN, minutesShown, troughCost } from './trough-cost'
import { achievementDescription } from '../metrics/achievements'

describe('what an item costs in the Trough', () => {
  it('counts minutes of riding the same as Hogbucks', () => {
    expect(troughCost({ kind: 'minutes', min: 1_000 })).toBe(1_000)
    expect(troughCost({ kind: 'bought', price: 1_000 })).toBe(1_000)
    expect(troughCost({ kind: 'hours', hours: 100 })).toBe(6_000)
    expect(troughCost({ kind: 'free' })).toBe(0)
  })

  it('works out what isn’t counted in time from an easy ride', () => {
    expect(troughCost({ kind: 'rides', count: 10 })).toBe(600)
    expect(troughCost({ kind: 'distance', km: 300 })).toBe(600)
    expect(troughCost({ kind: 'climb', m: 600 })).toBe(60)
    expect(troughCost({ kind: 'solo', id: 'workout-2h' })).toBe(120)
  })

  it('puts an achievement where how hard it is puts it', () => {
    const cost = (id: string) => troughCost({ kind: 'achievement', ids: [id] })
    // a ride's worth, a week's, then what takes training
    expect(cost('ftp-test')).toBe(60)
    expect(cost('week-5')).toBe(300)
    expect(cost('wkg-3.5')).toBeLessThan(cost('wkg-4'))
    expect(cost('wkg-4')).toBeLessThan(cost('wkg-4.5'))
    // never ahead of 300-Hogbuck googly eyes
    for (const id of ['wkg-4.5', 'sprint-1000']) expect(cost(id)).toBeGreaterThan(300)
    // both of two, added up
    expect(troughCost({ kind: 'achievement', ids: ['early-bird', 'night-owl'] })).toBe(120)
  })

  it('knows every achievement a wardrobe item asks for', () => {
    for (const id of Object.keys(ACHIEVEMENT_MIN)) expect(achievementDescription(id), id).toBeTruthy()
    for (const i of CATALOG) if (i.unlock.kind === 'achievement') for (const id of i.unlock.ids) expect(ACHIEVEMENT_MIN[id], `${i.id}: ${id}`).toBeGreaterThan(0)
  })

  it('has a cost for every item a rider can see, and never one for a secret or for a mission’s kit', () => {
    for (const i of CATALOG) {
      const c = troughCost(i.unlock)
      if (i.unlock.kind === 'secret' || i.unlock.kind === 'mission') expect(c, i.id).toBe(Infinity)
      else expect(Number.isFinite(c) && c >= 0, i.id).toBe(true)
    }
  })

  it('shows minutes only where time is the whole rule', () => {
    expect(minutesShown({ kind: 'minutes', min: 240 })).toBe(240)
    expect(minutesShown({ kind: 'hours', hours: 2 })).toBe(120)
    expect(minutesShown({ kind: 'rides', count: 3 })).toBeNull()
  })
})
