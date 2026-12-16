import { describe, expect, it } from 'vitest'
import type { FeedActivity } from './activity'
import type { SportShare } from './garmin-share'
import { byMonth, garminTitle, hiddenKinds, pageAsk, pageOf, rideLine, sportLine, withPage, type RiderActivity } from './rider-activities'

const ride = (over: Partial<FeedActivity> = {}): FeedActivity => ({
  id: 'a1',
  userId: 'u1',
  rideId: 'r1',
  startedAt: Date.UTC(2026, 11, 9, 8),
  name: 'Tempo',
  kind: 'ride',
  movingS: 3600,
  distanceM: 30_000,
  climbM: 200,
  kj: 700,
  tss: 70,
  avgPower: 190,
  np: 200,
  avgHr: 140,
  ftpW: 250,
  weightKg: 70,
  powerTrace: null,
  hasDetail: true,
  hasStreams: true,
  ...over,
})

const sport = (over: Partial<SportShare> = {}): SportShare => ({
  id: 's1',
  userId: 'u1',
  shareId: 'garmin-1',
  startedAt: Date.UTC(2026, 11, 8, 7),
  name: 'Run · Garmin Forerunner 265',
  sport: 'run',
  movingS: 1800,
  distanceM: 6000,
  climbM: 40,
  hasPage: true,
  ...over,
})

/** A line at a time, for the paging tests. */
const at = (key: string, t: number): RiderActivity => ({ ...rideLine(ride({ id: key, startedAt: t }), false), key })

describe('a ride’s line', () => {
  it('opens the friend’s ride page, or the rider’s own ride in History', () => {
    expect(rideLine(ride(), false).page).toEqual({ to: 'ride', activityId: 'a1' })
    expect(rideLine(ride(), true).page).toEqual({ to: 'history', rideId: 'r1' })
    // the feed card alone: nothing to open
    expect(rideLine(ride({ hasDetail: false }), false).page).toBeNull()
  })

  it('opens a Garmin ride’s page by its feed card, only when its copy is up', () => {
    expect(rideLine(ride({ kind: 'garmin' }), false).page).toEqual({ to: 'garmin', activityId: 'a1', sport: false })
    expect(rideLine(ride({ kind: 'garmin' }), true).page).toEqual({ to: 'garmin', activityId: 'a1', sport: false })
    expect(rideLine(ride({ kind: 'garmin', hasStreams: false }), false).page).toBeNull()
  })

  it('lists a ride that went up as its totals with no page, power or kudos', () => {
    for (const kind of ['synced', 'older']) {
      const l = rideLine(ride({ kind, avgPower: 180 }), true, { kudos: 3, comments: 1 })
      expect(l).toMatchObject({ totalsOnly: true, page: null, avgPower: null, kudos: null, comments: null })
      expect(l.distanceM).toBe(30_000)
    }
    expect(rideLine(ride(), false).totalsOnly).toBe(false)
  })

  it('credits a Garmin ride’s totals as it does its card', () => {
    expect(rideLine(ride({ kind: 'synced', rideId: 'garmin-1765000000000', name: 'Ride · Garmin Edge 840' }), false)).toMatchObject({ name: 'Ride', credit: 'Garmin Edge 840', totalsOnly: true })
    // intervals.icu's, under its kind of ride's name alone
    expect(rideLine(ride({ kind: 'synced', rideId: 'synced-1765000000000', name: 'Gravel ride' }), false).credit).toBeNull()
  })

  it('credits a Garmin ride to Garmin and the device under its title, never CrankHog’s own', () => {
    expect(rideLine(ride({ kind: 'garmin', name: 'Ride · Garmin Edge 840' }), false)).toMatchObject({ name: 'Ride', credit: 'Garmin Edge 840' })
    expect(rideLine(ride(), false).credit).toBeNull()
  })

  it('carries its kudos and comments', () => {
    expect(rideLine(ride(), false, { kudos: 4, comments: 2 })).toMatchObject({ kudos: 4, comments: 2 })
    expect(rideLine(ride(), false)).toMatchObject({ kudos: 0, comments: 0 })
  })
})

describe('another sport’s line', () => {
  it('opens its Garmin page as a sport, when its copy is up', () => {
    expect(sportLine(sport()).page).toEqual({ to: 'garmin', activityId: 's1', sport: true })
    expect(sportLine(sport({ hasPage: false })).page).toBeNull()
    expect(sportLine(sport({ sport: 'swim' }))).toMatchObject({ sport: 'swim', kudos: null, key: 'sport:s1' })
  })

  it('goes under its type, credited to Garmin and the device', () => {
    expect(sportLine(sport())).toMatchObject({ name: 'Run', credit: 'Garmin Forerunner 265' })
  })
})

describe('what a rider keeps off their list', () => {
  it('lists both kinds of totals unless the rider turned one off', () => {
    expect(hiddenKinds({ list: { synced: true, older: true } })).toEqual([])
    expect(hiddenKinds({ list: { synced: false, older: true } })).toEqual(['synced'])
    expect(hiddenKinds({ list: { synced: true, older: false } })).toEqual(['older'])
    expect(hiddenKinds({ list: { synced: false, older: false } })).toEqual(['synced', 'older'])
  })

  it('lists both from a card made before the switches, and neither with no card up', () => {
    expect(hiddenKinds({})).toEqual([])
    // “Show my awards and totals” off: they keep their totals to themselves
    expect(hiddenKinds(null)).toEqual(['synced', 'older'])
  })
})

describe('a Garmin activity’s credit', () => {
  it('reads the device from the name, and credits Garmin alone where the name has none', () => {
    expect(garminTitle('Pool swim · Garmin Forerunner 965')).toEqual({ title: 'Pool swim', credit: 'Garmin Forerunner 965' })
    expect(garminTitle('Run · Garmin')).toEqual({ title: 'Run', credit: 'Garmin' })
    // a row named otherwise (an older or odd build's) is never left uncredited
    expect(garminTitle('Morning ride')).toEqual({ title: 'Morning ride', credit: 'Garmin' })
  })
})

describe('a page of the list', () => {
  it('asks each table for one more than the page', () => {
    expect(pageAsk(30)).toBe(31)
  })

  it('takes the newest of both tables and starts the next page after the last', () => {
    // a page of 3: each table asked for 4
    const rides = [at('r5', 50), at('r3', 30), at('r1', 10)]
    const sports = [at('s4', 40), at('s2', 20)]
    const p = pageOf([...rides, ...sports], 3)
    expect(p.items.map((x) => x.key)).toEqual(['r5', 's4', 'r3'])
    expect(p.before).toBe(30)
  })

  it('says it’s all there when nothing was left over', () => {
    const p = pageOf([at('a', 20), at('b', 10)], 30)
    expect(p.items).toHaveLength(2)
    expect(p.before).toBeNull()
    expect(pageOf([at('a', 20), at('b', 10)], 2).before).toBeNull()
    expect(pageOf([], 30)).toEqual({ items: [], before: null })
  })

  it('goes on when a table gave its extra row', () => {
    const p = pageOf([at('a', 30), at('b', 20), at('c', 10)], 2)
    expect(p.items.map((x) => x.key)).toEqual(['a', 'b'])
    expect(p.before).toBe(20)
  })

  it('stops short of a millisecond with one left over at it, so the next page has them all', () => {
    // two at 30 from one table, or one from each: the page stopping between them
    const p = pageOf([at('a', 50), at('b', 30), at('c', 30)], 2)
    expect(p.items.map((x) => x.key)).toEqual(['a'])
    expect(p.before).toBe(31)
  })

  it('never stalls on a page that is all one millisecond', () => {
    const p = pageOf([at('a', 30), at('b', 30), at('c', 30)], 2)
    expect(p.items).toHaveLength(2)
    expect(p.before).toBe(30)
  })

  it('lists each activity once as pages come in', () => {
    const one = [at('a', 50), at('b', 40)]
    expect(withPage(one, [at('b', 40), at('c', 30)]).map((x) => x.key)).toEqual(['a', 'b', 'c'])
  })
})

describe('the list by month', () => {
  const t = (m: number, d: number) => new Date(2026, m, d, 9).getTime()

  it('groups newest first and totals only the months that are whole', () => {
    const items = [at('a', t(11, 9)), at('b', t(11, 2)), at('c', t(10, 20))]
    const g = byMonth(items, false)
    expect(g.map((x) => x.key)).toEqual(['2026-12', '2026-11'])
    expect(g[0]!.totals).toEqual({ count: 2, movingS: 7200, distanceM: 60_000, climbM: 400 })
    // more pages may add to November
    expect(g[1]!.totals).toBeNull()
    expect(byMonth(items, true)[1]!.totals?.count).toBe(1)
    expect(g[1]!.start).toBe(new Date(2026, 10, 1).getTime())
  })

  it('counts a missing climb as none', () => {
    const g = byMonth([{ ...at('a', t(11, 9)), climbM: null }], true)
    expect(g[0]!.totals?.climbM).toBe(0)
  })
})
