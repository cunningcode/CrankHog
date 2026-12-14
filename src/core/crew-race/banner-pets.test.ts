import { describe, expect, it } from 'vitest'
import { bannerPet, bannerPetX, blankPetState, CHASE_PX, FLY_S, PAUSE_S, RUN_S } from './banner-pets'

const P = 2 * (RUN_S + PAUSE_S)

describe('the crew-mates’ pets on the banner', () => {
  it('stand still at their own spots under Reduce Motion, facing the way their pictures do', () => {
    for (const t of [0, 4_000, 31_000]) {
      const xs = [0, 1, 2].map((i) => {
        const s = bannerPet(i, 3, 'dog', t, true)
        expect(s).toMatchObject({ right: true, moving: false, act: null, bob: 0 })
        return bannerPetX(s, 30, 290)
      })
      expect(xs).toEqual([73, 160, 247])
    }
  })

  it('run across, stop for a trick facing right, run back, and only do a wordless one facing back', () => {
    const seen = { right: new Set<string>(), left: new Set<string>() }
    let last = -1
    let turns = 0
    for (let ms = 0; ms < 6 * P * 1000; ms += 100) {
      const s = bannerPet(0, 1, 'dog', ms, false)
      expect(s.u).toBeGreaterThanOrEqual(0)
      expect(s.u).toBeLessThanOrEqual(1)
      if (s.act) (s.right ? seen.right : seen.left).add(s.act.kind)
      if (s.act) expect(s.moving).toBe(false)
      const dir = s.right ? 1 : 0
      if (last !== -1 && dir !== last) turns++
      last = dir
    }
    expect(turns).toBeGreaterThanOrEqual(10)
    expect([...seen.right].sort()).toEqual(['fetch', 'flip', 'howl'])
    // a howl's AWOO would print backwards in a mirrored picture
    expect([...seen.left].sort()).toEqual(['fetch', 'flip'])
  })

  it('send the second of a pair chasing the first a moment behind, stopping short of it', () => {
    const lead = blankPetState()
    const chase = blankPetState()
    // halfway across to the right: the chaser is further back
    bannerPet(0, 2, 'goose', (RUN_S / 2) * 1000, false, lead)
    bannerPet(1, 2, 'goose', (RUN_S / 2) * 1000, false, chase)
    expect(chase.right && lead.right).toBe(true)
    expect(bannerPetX(chase, 30, 290)).toBeLessThan(bannerPetX(lead, 30, 290))
    // stopped at the right end, it waits a step short of the one it chased
    bannerPet(0, 2, 'goose', (RUN_S + 2) * 1000, false, lead)
    bannerPet(1, 2, 'goose', (RUN_S + 2) * 1000, false, chase)
    expect(bannerPetX(lead, 30, 290) - bannerPetX(chase, 30, 290)).toBe(CHASE_PX)
  })

  it('spread the pairs round the run, so a crew’s pets aren’t all in one place', () => {
    const xs = [0, 2, 4].map((i) => bannerPetX(bannerPet(i, 6, 'dog', 1_000, false), 30, 290))
    expect(new Set(xs).size).toBe(3)
  })

  it('fly more slowly, bobbing a pixel or two', () => {
    let bobs = new Set<number>()
    for (let ms = 0; ms < 2 * (FLY_S + PAUSE_S) * 1000; ms += 250) bobs.add(bannerPet(0, 1, 'dragon', ms, false).bob)
    expect(Math.max(...bobs)).toBeLessThanOrEqual(2)
    expect(bobs.size).toBeGreaterThan(1)
    bobs = new Set([0, 9_000].map((ms) => bannerPet(0, 1, 'dog', ms, false).bob))
    expect([...bobs]).toEqual([0])
  })
})
