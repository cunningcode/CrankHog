import { describe, expect, it } from 'vitest'
import { coachFeetAt, CX1, CX2, CY, HOG_LAP_S, INFIELD_R, lanePoint, MAX_FRIENDS_ON_TRACK, placeTags, TAG_H, weekTrack } from './track'

describe('lanePoint', () => {
  it('goes all the way round the lane and back to the start', () => {
    const a = lanePoint(0, 150)
    const b = lanePoint(1, 150)
    expect(b.x).toBeCloseTo(a.x)
    expect(b.y).toBeCloseTo(a.y)
    expect(a).toEqual({ x: 384, y: 362 })
  })

  it('stays on the lane', () => {
    for (let t = 0; t < 1; t += 0.037) {
      const p = lanePoint(t, 150)
      const dx = p.x < 384 ? p.x - 384 : p.x > 640 ? p.x - 640 : 0
      expect(Math.hypot(dx, p.y - 512)).toBeCloseTo(150, 5)
    }
  })

  it('races anticlockwise: just after the start it is on the left end, not the right', () => {
    expect(lanePoint(0.05, 150).x).toBeLessThan(384)
  })
})

describe('where the coach stands on the infield', () => {
  const STANDS = 150

  it('keeps them on the blue, head and all, wherever they roam', () => {
    for (let x = -1; x <= 1; x += 0.1)
      for (let y = 0; y <= 1; y += 0.1) {
        const feet = coachFeetAt({ x, y }, STANDS)
        // how deep the infield is where they stand: all of it on the straights, less round the bends
        const beyond = Math.max(0, Math.abs(feet.x - (CX1 + CX2) / 2) - (CX2 - CX1) / 2)
        const half = Math.sqrt(INFIELD_R ** 2 - beyond ** 2)
        expect(feet.y).toBeLessThanOrEqual(CY + half)
        expect(feet.y - STANDS).toBeGreaterThanOrEqual(CY - half - 1e-9)
      }
  })

  it('goes up and down the infield as well as across it', () => {
    const back = coachFeetAt({ x: 0, y: 0 }, STANDS)
    const front = coachFeetAt({ x: 0, y: 1 }, STANDS)
    expect(front.y - back.y).toBeGreaterThan(30)
    expect(coachFeetAt({ x: 1, y: 0.5 }, STANDS).x - coachFeetAt({ x: -1, y: 0.5 }, STANDS).x).toBeGreaterThan(250)
  })
})

describe('one head per rider this week', () => {
  const week = (km: number, rides = 1) => ({ distanceM: km * 1000, movingS: 3600 * rides, rides })

  it('puts you first, then friends furthest first, each with their distance over their head', () => {
    const riders = weekTrack({ id: 'me', name: 'You', week: week(30, 2) }, [
      { id: 'jo', name: 'Jo', week: week(64, 3) },
      { id: 'sam', name: 'Sam', week: week(41) },
    ], 'metric')
    expect(riders.map((r) => r.tag)).toEqual([
      { name: 'You', value: '30 km' },
      { name: 'Jo', value: '64 km' },
      { name: 'Sam', value: '41 km' },
    ])
    expect(riders.map((r) => r.friend)).toEqual([undefined, true, true])
    expect(riders[0]!.label).toContain('2 rides')
  })

  it('says miles to a rider who uses them', () => {
    expect(weekTrack({ id: 'me', name: 'You', week: week(1.609344 * 24) }, [], 'imperial')[0]!.tag).toEqual({ name: 'You', value: '24 mi' })
  })

  it('laps faster the further you rode, never faster than Sir Loin', () => {
    const [me, jo] = weekTrack({ id: 'me', name: 'You', week: week(10) }, [{ id: 'jo', name: 'Jo', week: week(80) }], 'metric')
    expect(jo!.lapS).toBeLessThan(me!.lapS)
    expect(jo!.lapS).toBeGreaterThan(HOG_LAP_S)
  })

  it('leaves you off a week you haven’t ridden, and keeps the track to the friends who rode furthest', () => {
    const friends = Array.from({ length: MAX_FRIENDS_ON_TRACK + 3 }, (_, i) => ({ id: `f${i}`, name: `F${i}`, week: week(i + 1) }))
    const riders = weekTrack(null, friends, 'metric')
    expect(riders).toHaveLength(MAX_FRIENDS_ON_TRACK)
    expect(riders[0]!.id).toBe(`friend-f${friends.length - 1}`)
    expect(riders.some((r) => r.id === 'me')).toBe(false)
  })
})

describe('Hogbucks this week over every head', () => {
  const week = (km: number, rides = 1) => ({ distanceM: km * 1000, movingS: 3600 * rides, rides })

  it('ranks by Hogbucks with a coin on each tag, and crowns the week’s top one', () => {
    const riders = weekTrack({ id: 'me', name: 'You', week: week(80), hogbucks: 87 }, [
      { id: 'jo', name: 'Jo', week: week(10), hogbucks: 412 },
      { id: 'sam', name: 'Sam', week: week(90), hogbucks: 318 },
    ], 'metric', { hogbucks: true })
    expect(riders.map((r) => r.tag)).toEqual([
      { name: 'You', value: '87', coin: true },
      { name: 'Jo', value: '412', coin: true },
      { name: 'Sam', value: '318', coin: true },
    ])
    expect(riders.map((r) => !!r.crown)).toEqual([false, true, false])
    expect(riders[1]!.lapS).toBeLessThan(riders[2]!.lapS)
    expect(riders[1]!.label).toContain('412 Hogbucks')
  })

  it('shows only the name of a friend who keeps their Hogbucks to themselves, last in line', () => {
    const riders = weekTrack(null, [
      { id: 'jo', name: 'Jo', week: week(80), hogbucks: null },
      { id: 'sam', name: 'Sam', week: week(5), hogbucks: 20 },
    ], 'metric', { hogbucks: true })
    expect(riders.map((r) => r.tag)).toEqual([{ name: 'Sam', value: '20', coin: true }, { name: 'Jo' }])
  })

  it('crowns nobody on a tie, or alone on the track', () => {
    const tie = weekTrack(null, [
      { id: 'jo', name: 'Jo', week: week(5), hogbucks: 50 },
      { id: 'sam', name: 'Sam', week: week(5), hogbucks: 50 },
    ], 'metric', { hogbucks: true })
    expect(tie.some((r) => r.crown)).toBe(false)
    expect(weekTrack({ id: 'me', name: 'You', week: week(5), hogbucks: 50 }, [], 'metric', { hogbucks: true })[0]!.crown).toBeFalsy()
  })
})

describe('placing name tags', () => {
  const overlaps = (a: { x: number; y: number; w: number }, b: { x: number; y: number; w: number }) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < TAG_H

  it('puts a tag straight over its head when nothing is in the way', () => {
    const [spot] = placeTags([{ x: 500, y: 600, r: 28, w: 80, lift: 42 }], [{ x: 500, y: 600, r: 28 }])
    expect(spot).toEqual({ x: 500, y: 558, moved: false })
  })

  it('moves two riders’ tags apart, never over another head, and says which moved', () => {
    const heads = [
      { x: 500, y: 600, r: 28 },
      { x: 510, y: 605, r: 28 },
      { x: 520, y: 560, r: 30 },
    ]
    const wants = heads.slice(0, 2).map((h) => ({ ...h, w: 100, lift: 42 }))
    const spots = placeTags(wants, heads)
    expect(spots[0]!.moved || spots[1]!.moved).toBe(true)
    expect(overlaps({ ...spots[0]!, w: 100 }, { ...spots[1]!, w: 100 })).toBe(false)
    for (const s of spots)
      for (const h of heads) {
        const own = wants.some((w) => w.x === h.x && w.y === h.y && Math.abs(w.x - s.x) < 60)
        if (own) continue
        expect(Math.abs(h.x - s.x) >= h.r + 50 || Math.abs(h.y - s.y) >= h.r + TAG_H / 2).toBe(true)
      }
  })
})
