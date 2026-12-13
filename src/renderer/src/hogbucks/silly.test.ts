import { describe, expect, it, vi } from 'vitest'
import type { SillyRoad } from '@core/hogbucks/silly'

// The silly shelf at runtime: what's on the road, placed along the ride the Pixel Road and the 3D view show.
vi.mock('@core/journeys/climbs', () => ({ climbsOf: () => [{ id: 's215', name: 'Mont Ventoux', fromM: 20_000, toM: 40_000, gainM: 1500, avgGradePct: 7 }] }))

const { NO_SILLY } = await import('@core/hogbucks/silly')
const { rideStore } = await import('../stores/ride')
const silly = await import('./silly')

const A = '00000000-0000-0000-0000-00000000000a'
const course = { id: 'ventoux', lengthM: 45_000 } as never
const road: SillyRoad = {
  stars: [{ id: 's', user: A, name: 'Annie’s star', mine: true }],
  hills: [{ id: 'h', user: A, name: 'Mont Ann', course: 'ventoux', climb: 's215', at: 0, mine: false }],
  statues: [{ user: A, course: 'ventoux', atM: 200, name: 'Ann Able', avatar: null, mine: false }, { user: A, course: 'elsewhere', atM: 10, name: 'Ann', avatar: null, mine: false }],
  boards: [{ id: 'b', user: A, words: 'Pedal faster Bob', name: 'Ann Able', avatar: null, until: Date.now() + 86_400_000 }],
}
const ride = (positionM: number, distanceM: number, reversed = false) =>
  rideStore.setState({ journeyCourse: course, snapshot: { distanceM } as never, plan: { journey: { courseId: 'ventoux', positionM, reversed } } as never })

describe('the silly shelf on the ride', () => {
  it('draws nothing before the road has been read', () => {
    silly.sillyStore.setState({ road: NO_SILLY, at: 0 })
    expect(silly.pixelSilly(0)).toBeNull()
  })

  it('names the stars, puts friends’ boards up in capitals, and stands statues and signs along the journey', () => {
    silly.sillyStore.setState({ road, at: 1 })
    ride(100, 1_000)
    const s = silly.pixelSilly(1_000)!
    expect(s.stars.map((x) => x.name)).toEqual(["ANNIE'S STAR"])
    expect(s.stars[0]!.x).toBeGreaterThanOrEqual(0)
    expect(s.boards.map((b) => [b.lines, b.name])).toEqual([[['PEDAL FASTER', 'BOB'], 'ANN ABLE']])
    // the statue 200 m into the course is 100 m on from the dot, which is at the ride's 1,000 m
    expect(s.statues.map((x) => [x.m, x.name])).toEqual([[1_100, 'ANN ABLE']])
    // the named climb's sign at its foot
    expect(s.signs.map((x) => [x.m, x.name])).toEqual([[1_000 + 20_000 - 100, 'MONT ANN']])
    // the same objects as the ride goes on, moved
    ride(150, 1_050)
    const t = silly.pixelSilly(1_050)!
    expect(t).toBe(s)
    expect(t.statues[0]!.m).toBe(1_100)
  })

  it('stands the sign at the climb’s top when the journey is ridden the other way', () => {
    silly.sillyStore.setState({ road: { ...road }, at: 2 })
    ride(44_000, 500, true)
    const s = silly.pixelSilly(500)!
    expect(s.signs[0]!.m).toBe(500 + (44_000 - 40_000))
    expect(s.statues[0]!.m).toBe(500 + (44_000 - 200))
  })

  it('keeps statues and signs off a ride that isn’t on a journey', () => {
    silly.sillyStore.setState({ road: { ...road }, at: 3 })
    rideStore.setState({ journeyCourse: null, snapshot: { distanceM: 300 } as never, plan: null })
    const s = silly.pixelSilly(300)!
    expect(s.statues.length + s.signs.length).toBe(0)
    expect(s.stars).toHaveLength(1)
  })

  it('gives the 3D view the course’s statues and signs, in course metres', () => {
    silly.sillyStore.setState({ road: { ...road }, at: 4 })
    const c = silly.sillyCourse3d(course, false)!
    expect(c.statues.map((s) => s.courseM)).toEqual([200])
    expect(c.signs.map((s) => [s.courseM, s.name])).toEqual([[20_000, 'Mont Ann']])
    expect(silly.sillyCourse3d(course, false)).toBe(c)
  })

  it('draws only what the filter passes in the drawn form, the rider’s own star first, and keys pictures by what’s drawn', () => {
    const rude = 'shpx'.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))
    const B = '00000000-0000-0000-0000-00000000000b'
    const sneaky: SillyRoad = {
      ...road,
      stars: [{ id: 's2', user: B, name: 'Bobstar', mine: false }, { id: 's1', user: A, name: [...rude].join('_'), mine: true }, { id: 's3', user: A, name: 'Mine', mine: true }],
      boards: [{ id: 'b', user: B, words: `${[...rude].join('_')} you`, name: '', avatar: null, until: Date.now() + 1 }],
    }
    silly.sillyStore.setState({ road: sneaky, at: 5 })
    ride(100, 1_000)
    const s = silly.pixelSilly(1_000)!
    // the masked name has nothing left to draw; the rider's own named star comes first
    expect(s.stars.map((x) => x.name)).toEqual(['MINE', 'BOBSTAR'])
    expect(s.boards[0]!.lines).toEqual(['YOU'])
    expect(s.boardIds).toEqual(['b'])
    const key = s.boards[0]!.key
    // a name held back (or changed) is a new picture
    silly.sillyStore.setState({ road: { ...sneaky, boards: [{ ...sneaky.boards[0]!, name: 'Rider' }] }, at: 6 })
    expect(silly.pixelSilly(1_000)!.boards[0]!.key).not.toBe(key)
    // the 3D view's statue and sign keys change with their names too
    silly.sillyStore.setState({ road: { ...road }, at: 7 })
    const one = silly.sillyCourse3d(course, false)!
    silly.sillyStore.setState({ road: { ...road, statues: [{ ...road.statues[0]!, name: 'Rider' }], hills: [{ ...road.hills[0]!, name: 'Other' }] }, at: 8 })
    const two = silly.sillyCourse3d(course, false)!
    expect(two.statues[0]!.key).not.toBe(one.statues[0]!.key)
    expect(two.signs[0]!.key).not.toBe(one.signs[0]!.key)
  })

  it('knows which items buy from their own panel: the well and the billboard', () => {
    expect(silly.buysItself('billboard')).toBe(true)
    expect(silly.buysItself('star')).toBe(false)
  })
})
