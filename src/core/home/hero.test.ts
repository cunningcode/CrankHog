import { describe, expect, it } from 'vitest'
import { dayCall } from './day-call'
import { heroWords, partOfDay } from './hero'

const tue = (h: number) => new Date(2026, 8, 29, h)

describe('heroWords', () => {
  it('names the day and the part of it', () => {
    expect(heroWords({ now: tue(7), ridesThisWeek: 0, ridesEver: 0, tsb: null }).eyebrow).toBe('Tuesday morning')
    expect(partOfDay(23)).toBe('night')
    expect(partOfDay(15)).toBe('afternoon')
  })

  it('reads the week and the form', () => {
    expect(heroWords({ now: tue(7), ridesThisWeek: 0, ridesEver: 0, tsb: null }).title).toBe("You're not on the track yet.")
    expect(heroWords({ now: tue(7), ridesThisWeek: 0, ridesEver: 12, tsb: 3 }).title).toBe("You're not on the track this week.")
    expect(heroWords({ now: tue(7), ridesThisWeek: 2, ridesEver: 12, tsb: -30 }).title).toBe("You've earned an easy one.")
    expect(heroWords({ now: tue(7), ridesThisWeek: 1, ridesEver: 12, tsb: 9 })).toMatchObject({ title: 'Fresh legs. Spend them.', sub: expect.stringContaining('1 ride on the track') })
    expect(heroWords({ now: tue(7), ridesThisWeek: 5, ridesEver: 12, tsb: -5 }).title).toBe('The track is getting crowded.')
  })

  it('puts last night’s recovery before form', () => {
    const at = { now: tue(7), ridesThisWeek: 1, ridesEver: 12, tsb: 9 }
    expect(heroWords({ ...at, day: dayCall({ tsb: 9, recovery: 'rest' }) })).toMatchObject({ title: 'Go easy today.', sub: "Form is +9, but last night's recovery was low: spin, or take the day off." })
    expect(heroWords({ ...at, day: dayCall({ tsb: 9, recovery: 'steady' }) }).title).toBe('Keep it steady today.')
    expect(heroWords({ ...at, tsb: -30, day: dayCall({ tsb: -30, recovery: 'steady' }) }).title).toBe("You've earned an easy one.")
    expect(heroWords({ ...at, ridesThisWeek: 0, day: dayCall({ tsb: 9, recovery: 'rest' }) }).title).toBe('Go easy today.')
    expect(heroWords({ ...at, tsb: null, day: dayCall({ tsb: null, recovery: 'rest' }) }).sub).not.toContain('Form')
    expect(heroWords({ ...at, day: dayCall({ tsb: 9, recovery: 'ready' }) }).title).toBe('Fresh legs. Spend them.')
    // nothing to say go hard on until last night has been read
    expect(heroWords({ ...at, reading: true }).title).toBe('Keep the wheels turning.')
  })

  it('never shouts', () => {
    for (const ridesThisWeek of [0, 1, 5]) for (const tsb of [null, -40, 0, 20]) for (const recovery of [null, 'steady', 'rest'] as const) expect(JSON.stringify(heroWords({ now: tue(20), ridesThisWeek, ridesEver: 3, tsb, day: dayCall({ tsb, recovery }) }))).not.toContain('!')
  })
})
