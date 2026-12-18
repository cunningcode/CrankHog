import { describe, expect, it } from 'vitest'
import { blackAt, overlayAt } from './overlay'
import { ESCAPE_AT_S, MEDAL_AT_S, REWARD_AT_S, SPRINTS, STEALTH_AT_S } from './script'

const S = STEALTH_AT_S

const quiet = { noise: 0, spotted: false, closeCallAtS: null, spottedAtS: null, scene: 'climb' as const }

describe('blackAt', () => {
  it('fades out to each scene change, holds black a second, then fades back in', () => {
    expect(blackAt(30)).toBe(0)
    expect(blackAt(S - 1.5)).toBe(0)
    expect(blackAt(S - 0.75)).toBeCloseTo(0.5)
    expect(blackAt(S + 0.5)).toBe(1)
    expect(blackAt(S + 1.75)).toBeCloseTo(0.5)
    expect(blackAt(S + 2.6)).toBe(0)
    expect(blackAt(ESCAPE_AT_S + 0.2)).toBe(1)
    expect(blackAt(MEDAL_AT_S + 0.5)).toBe(1)
  })
})

describe('overlayAt', () => {
  it('opens on the title card with the first objective', () => {
    const o = overlayAt(1, quiet)
    expect(o.card?.lines[0]).toBe('OPERATION HOARFROST')
    expect(o.objective).toBe('Objective: reach the summit.')
  })

  it('puts the next scene’s card on the black', () => {
    expect(overlayAt(S + 0.5, { ...quiet, scene: 'stealth' }).card?.lines).toEqual(['2210 hrs · Boar fuel depot'])
    expect(overlayAt(ESCAPE_AT_S + 0.5, { ...quiet, scene: 'escape' }).card?.lines).toEqual(['Objective: lose them.'])
  })

  it('counts down 3, 2, 1 to each gust and sprint', () => {
    expect(overlayAt(13.5, quiet).countdown).toEqual({ label: 'GUST INBOUND · hold it', n: 3 })
    expect(overlayAt(15.5, quiet).countdown?.n).toBe(1)
    expect(overlayAt(16, quiet).countdown).toBeNull()
    expect(overlayAt(SPRINTS[1]!.atS - 2, { ...quiet, scene: 'escape' }).countdown).toEqual({ label: 'SPRINT', n: 2 })
  })

  it('shows the noise meter in the depot until the rider is spotted, and the loud words for a few seconds', () => {
    expect(overlayAt(S + 10, { ...quiet, scene: 'stealth', noise: 30 }).noise).toBe(30)
    expect(overlayAt(S + 10, { ...quiet, scene: 'stealth', noise: 55, closeCallAtS: S + 9 }).alert).toBe('FREEZE.')
    const spotted = { ...quiet, scene: 'stealth' as const, noise: 100, spotted: true, closeCallAtS: S + 6, spottedAtS: S + 9 }
    expect(overlayAt(S + 10, spotted).alert).toBe('YOU’VE BEEN SPOTTED.')
    expect(overlayAt(S + 10, spotted).noise).toBeNull()
    expect(overlayAt(S + 15, spotted).alert).toBeNull()
  })

  it('gives Sir Loin the medal and brings up the reward over a dimmed last frame', () => {
    expect(overlayAt(MEDAL_AT_S + 3, { ...quiet, scene: 'medal' }).card?.lines).toEqual(['The Hog Medal of Honor', 'awarded to Sir Loin'])
    const r = overlayAt(REWARD_AT_S + 6, { ...quiet, scene: 'reward' })
    expect(r.reward).toBe(true)
    expect(r.dim).toBeCloseTo(0.7)
  })
})
