import { describe, expect, it } from 'vitest'
import { activityFromRide, activityWkg, HOURS_WINDOW_DAYS, powerTrace, SHARE_WINDOW_DAYS, shouldShare, shouldShareTotals, TOTALS_ONLY_KINDS, type FeedActivity } from './activity'
import { boardEntries, challengeProgress, challengesFor, daysLeft, formatFriendCode, leaderboard, metricsFor, mixWords, monthKey, monthStart, periodWindow, timeAgo, weekStart, type Rider } from './boards'
import type { SportShare } from './garmin-share'
import type { RideSummary } from '../ride/types'

const DAY = 86_400_000
const now = new Date(2026, 11, 10, 12).getTime() // Thu 10 Dec 2026, noon

const act = (userId: string, startedAt: number, extra: Partial<FeedActivity> = {}): FeedActivity => ({
  id: `${userId}-${startedAt}`,
  userId,
  rideId: `r${startedAt}`,
  startedAt,
  name: 'Ride',
  kind: 'free',
  movingS: 3600,
  distanceM: 30_000,
  climbM: 300,
  kj: 700,
  tss: 60,
  avgPower: 200,
  np: 210,
  avgHr: 140,
  ftpW: 250,
  weightKg: 80,
  powerTrace: null,
  hasDetail: false,
  hasStreams: false,
  ...extra,
})

const rider = (userId: string, name: string, ftpW: number | null = 250, weightKg: number | null = 80): Rider => ({ userId, name, photo: null, ftpW, weightKg })

describe('what goes to the feed', () => {
  it('shares real, recent rides of a minute or more', () => {
    expect(shouldShare({ simulated: false, startedAt: now - DAY, movingS: 1800 }, now)).toBe(true)
    expect(shouldShare({ simulated: true, startedAt: now - DAY, movingS: 1800 }, now)).toBe(false)
    expect(shouldShare({ simulated: false, startedAt: now - 40 * DAY, movingS: 1800 }, now)).toBe(false)
    expect(shouldShare({ simulated: false, startedAt: now - DAY, movingS: 30 }, now)).toBe(false)
  })

  it('shares the totals of a new rider’s rides too old for the feed, as far back as Road to race day’s twelve UTC weeks reach', () => {
    const at = (days: number, extra: { simulated?: boolean; movingS?: number } = {}) => ({ simulated: false, startedAt: now - days * DAY, movingS: 1800, ...extra })
    // a rider who made their account today: the feed's rides are the feed's; past it, totals, back past the chart's first Monday
    expect(shouldShareTotals(at(1), now, now)).toBe(false)
    expect(shouldShareTotals(at(SHARE_WINDOW_DAYS + 1), now, now)).toBe(true)
    expect(shouldShareTotals(at(12 * 7), now, now)).toBe(true)
    expect(HOURS_WINDOW_DAYS).toBeGreaterThanOrEqual(12 * 7 + 6)
    expect(shouldShareTotals(at(HOURS_WINDOW_DAYS + 1), now, now)).toBe(false)
    expect(shouldShareTotals(at(50, { simulated: true }), now, now)).toBe(false)
    expect(shouldShareTotals(at(50, { movingS: 30 }), now, now)).toBe(false)
    // a rider with an account six weeks old: only rides from before it (nothing with friends is older); not known: none
    expect(shouldShareTotals(at(50), now, now - 42 * DAY)).toBe(true)
    expect(shouldShareTotals(at(40), now, now - 42 * DAY)).toBe(false)
    expect(shouldShareTotals(at(50), now, null)).toBe(false)
    // and they're never feed cards
    expect(TOTALS_ONLY_KINDS).toEqual(['synced', 'older'])
  })

  it('makes a summary with no recording in it', () => {
    const ride = { id: 'r1', name: 'Sweet spot', kind: 'workout', startedAt: 1, movingS: 3600.4, distanceM: 30123.4, elevationGainM: 412.6, kj: 701.2, tss: 61.234, avgPower: 201.27, np: 210.04, athlete: { ftpW: 250, weightKg: 79.95 } } as unknown as RideSummary
    expect(activityFromRide(ride, [1, 2])).toEqual(
      expect.objectContaining({ rideId: 'r1', startedAt: 1, name: 'Sweet spot', kind: 'workout', movingS: 3600, distanceM: 30123, climbM: 413, kj: 701, tss: 61.2, avgPower: 201.3, np: 210, avgHr: null, ftpW: 250, weightKg: 80, powerTrace: [1, 2], streamsPath: null }),
    )
    expect(activityWkg({ avgPower: 200, weightKg: 80 })).toBe(2.5)
    expect(activityWkg({ avgPower: 200, weightKg: null })).toBeNull()
  })

  it('draws power as slice averages, missing samples left out', () => {
    expect(powerTrace([100, 100, 200, 200], 2)).toEqual([100, 200])
    expect(powerTrace([100, Number.NaN, null, 300], 2)).toEqual([100, 300])
    expect(powerTrace([Number.NaN, null])).toBeNull()
    expect(powerTrace(Array.from({ length: 3600 }, (_, i) => i % 300))).toHaveLength(60)
    expect(powerTrace([])).toBeNull()
  })
})

describe('windows', () => {
  it('weeks start on Monday, months on the 1st', () => {
    expect(new Date(weekStart(now)).getDay()).toBe(1)
    expect(new Date(weekStart(now)).getDate()).toBe(7)
    expect(new Date(monthStart(now)).getDate()).toBe(1)
    expect(monthKey(now)).toBe('2026-12')
    expect(periodWindow('week', now).to - periodWindow('week', now).from).toBe(7 * DAY)
  })
})

describe('leaderboards', () => {
  const riders = [rider('a', 'Ray'), rider('b', 'Bo', 300, 75), rider('c', 'Cy', null, null)]
  const acts = [act('a', now - DAY), act('a', now - 2 * DAY, { distanceM: 10_000 }), act('b', now - DAY, { distanceM: 50_000 }), act('b', now - 30 * DAY, { distanceM: 999_000 })]
  const { from, to } = periodWindow('week', now)

  it('totals the window and ranks it, riders with nothing last', () => {
    const rows = leaderboard(riders, boardEntries(acts, []), 'ride', 'distance', from, to)
    expect(rows.map((r) => [r.rider.name, r.value, r.rank])).toEqual([
      ['Bo', 50_000, 1],
      ['Ray', 40_000, 2],
      ['Cy', 0, 0],
    ])
    expect(leaderboard(riders, boardEntries(acts, []), 'ride', 'time', from, to)[0]!.rider.name).toBe('Ray')
  })

  it('ranks FTP per kilo, riders without one unranked', () => {
    const rows = leaderboard(riders, boardEntries(acts, []), 'ride', 'wkg', from, to)
    expect(rows.map((r) => r.rider.name)).toEqual(['Bo', 'Ray', 'Cy'])
    expect(rows[0]!.value).toBe(4)
    expect(rows[2]).toEqual(expect.objectContaining({ value: null, rank: 0 }))
  })

  it('gives a tie the same rank', () => {
    const rows = leaderboard([rider('a', 'Ray'), rider('b', 'Bo')], boardEntries([act('a', now - DAY), act('b', now - DAY)], []), 'ride', 'kj', from, to)
    expect(rows.map((r) => r.rank)).toEqual([1, 1])
  })

  it('counts runs, swims and gym sessions beside rides, all together or a sport at a time', () => {
    const share = (userId: string, sport: SportShare['sport'], movingS: number, distanceM = 0): SportShare => ({ id: `${userId}-${sport}`, userId, shareId: 'garmin-1', startedAt: now - DAY, name: 'x', sport, movingS, distanceM, climbM: null, hasPage: false })
    // Cy never rides, and trains the most
    const entries = boardEntries([act('a', now - DAY)], [share('c', 'run', 6000, 19_000), share('c', 'other', 2000), share('a', 'swim', 1800, 1500), { ...share('b', 'run', 9999), startedAt: now - 30 * DAY }])
    const all = leaderboard(riders, entries, 'all', 'time', from, to)
    expect(all.map((r) => [r.rider.name, r.value, r.rank])).toEqual([
      ['Cy', 8000, 1],
      ['Ray', 5400, 2],
      ['Bo', 0, 0],
    ])
    expect(mixWords(all[0]!.counts)).toBe('1 run · 1 other')
    expect(mixWords(all[2]!.counts)).toBeNull()
    expect(leaderboard(riders, entries, 'swim', 'distance', from, to)[0]).toMatchObject({ value: 1500, sessions: 1 })
    expect(leaderboard(riders, entries, 'ride', 'time', from, to)[0]!.rider.name).toBe('Ray')
    // miles ridden and miles swum never add up
    expect(metricsFor('all').map((m) => m.id)).toEqual(['time', 'sessions'])
    expect(metricsFor('run').map((m) => m.id)).not.toContain('tss')
  })
})

describe('monthly challenges', () => {
  it('has the same three every month, and counts only that month', () => {
    const [distance, time, climb] = challengesFor('2026-12')
    expect(distance!.id).toBe('2026-12:distance')
    const acts = [act('a', now - DAY), act('a', now - 20 * DAY), act('b', now - DAY)]
    expect(challengeProgress(distance!, acts, 'a')).toBe(30_000) // the 20-days-ago ride was November
    expect(challengeProgress(time!, acts, 'a')).toBe(3600)
    expect(challengeProgress(climb!, acts, 'a')).toBe(300)
    expect(daysLeft(distance!, now)).toBe(22)
  })

  it('says how long ago a ride was', () => {
    expect(timeAgo(now - 30_000, now)).toBe('just now')
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe('3 h ago')
    expect(timeAgo(now - 30 * 3_600_000, now)).toBe('yesterday')
    expect(timeAgo(now - 4 * DAY, now)).toBe('4 days ago')
  })

  it('shows friend codes in two halves', () => {
    expect(formatFriendCode('ABCDEFGH')).toBe('ABCD-EFGH')
  })
})
