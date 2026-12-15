import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ native: false }))
vi.mock('../../platform/native', () => ({ isNative: () => h.native }))

const { drawnCoachId, UNNAMED_COACH } = await import('./watched-coach')

describe('a friend’s coach on the Watch page', () => {
  it('draws the coach their app names, when this build ships and shows them', () => {
    h.native = false
    expect(drawnCoachId('drill-sergeant')).toBe('drill-sergeant')
    expect(drawnCoachId('trump')).toBe('trump')
  })

  it('draws an unnamed coach for one their app left unnamed, one this build doesn’t know, and a parody on the iPhone', () => {
    h.native = false
    expect(drawnCoachId(null)).toBe(UNNAMED_COACH)
    expect(drawnCoachId(undefined)).toBe(UNNAMED_COACH)
    expect(drawnCoachId('a-coach-from-next-year')).toBe(UNNAMED_COACH)
    expect(drawnCoachId('constructor')).toBe(UNNAMED_COACH)
    h.native = true
    expect(drawnCoachId('trump')).toBe(UNNAMED_COACH)
    expect(drawnCoachId('drill-sergeant')).toBe('drill-sergeant')
  })
})
