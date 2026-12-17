import { describe, expect, it } from 'vitest'
import { friendWeeks, myWeek, weekStart } from './week-totals'

// Thursday 17 December 2026, 6 pm local
const NOW = new Date(2026, 11, 17, 18).getTime()
const MON = new Date(2026, 11, 14).getTime()
const H = 3_600_000

const ride = (startedAt: number, km: number, extra: Partial<{ simulated: boolean; movingS: number }> = {}) => ({ startedAt, movingS: extra.movingS ?? 3600, distanceM: km * 1000, simulated: extra.simulated ?? false })
const synced = (startedAt: number, km: number, sport = 'cycling', movingS = 3600) => ({ startedAt, movingS, distanceM: km * 1000, sport })

describe('the week', () => {
  it('starts on Monday at midnight', () => {
    expect(weekStart(NOW)).toBe(MON)
    expect(weekStart(MON)).toBe(MON)
  })
})

describe('your week', () => {
  it('adds up your real rides since Monday, and nothing from before', () => {
    const w = myWeek([ride(MON + 8 * H, 30), ride(MON + 32 * H, 20), ride(MON - H, 99), ride(MON + 10 * H, 50, { simulated: true })], [], NOW)
    expect(w).toEqual({ distanceM: 50_000, movingS: 7200, rides: 2 })
  })

  it('counts rides synced from elsewhere, but not a watch’s copy of a CrankHog ride, nor a run', () => {
    const w = myWeek([ride(MON + 8 * H, 30)], [synced(MON + 8 * H + 60_000, 31), synced(MON + 30 * H, 60), synced(MON + 40 * H, 10, 'running')], NOW)
    expect(w).toEqual({ distanceM: 90_000, movingS: 7200, rides: 2 })
  })

  it('is nothing at all with no ride this week', () => {
    expect(myWeek([ride(MON - H, 40)], [synced(MON + H, 8, 'running')], NOW)).toBeNull()
  })
})

describe('friends’ weeks', () => {
  it('adds up each friend’s rides since Monday and leaves out anyone who isn’t a friend', () => {
    const rows = [
      { userId: 'jo', ...ride(MON + 2 * H, 40) },
      { userId: 'jo', ...ride(MON + 26 * H, 24) },
      { userId: 'jo', ...ride(MON - 2 * H, 99) },
      { userId: 'me', ...ride(MON + 5 * H, 10) },
      { userId: 'sam', startedAt: MON + 3 * H, movingS: 1800, distanceM: null },
    ]
    const w = friendWeeks(rows, new Set(['jo', 'sam']), NOW)
    expect(w.get('jo')).toEqual({ distanceM: 64_000, movingS: 7200, rides: 2 })
    expect(w.get('sam')).toEqual({ distanceM: 0, movingS: 1800, rides: 1 })
    expect(w.has('me')).toBe(false)
  })
})
