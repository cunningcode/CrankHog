import { describe, expect, it } from 'vitest'
import { FIRST_ROAST_S, ROAST_GAP_S, roastDue, ROASTS_A_RIDE, takesRoasts } from './roasts'
import { hypeKey } from './hype'

describe('roasts on a ride', () => {
  it('waits four minutes for the first, three between the rest, three a ride at most', () => {
    expect(roastDue(FIRST_ROAST_S - 1, 0, null)).toBe(false)
    expect(roastDue(FIRST_ROAST_S, 0, null)).toBe(true)
    expect(roastDue(FIRST_ROAST_S + ROAST_GAP_S - 1, 1, FIRST_ROAST_S)).toBe(false)
    expect(roastDue(FIRST_ROAST_S + ROAST_GAP_S, 1, FIRST_ROAST_S)).toBe(true)
    expect(roastDue(99_999, ROASTS_A_RIDE, 0)).toBe(false)
  })

  it('takes none with Dares Off or Pranks and gifts only', () => {
    expect([takesRoasts('off'), takesRoasts('pranks'), takesRoasts('wave'), takesRoasts('anytime')]).toEqual([false, false, true, true])
  })
})

describe('the hype man', () => {
  it('spends one per ride, by a key the database takes', () => {
    for (const id of ['3f8c2a10-0b2b-4c3e-9e3f-0c1d2e3f4a5b', 'r1', 'ride:2026/12/13 07:00']) {
      const k = hypeKey(id)
      expect(k, id).toMatch(/^[A-Za-z0-9-]{8,64}$/)
      expect(hypeKey(id)).toBe(k)
    }
    expect(hypeKey('a')).not.toBe(hypeKey('b'))
  })
})
