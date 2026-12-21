import { describe, expect, it } from 'vitest'
import { dayRooms, tightDays } from './busy'

const t = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
const NOW = t(20, 12)

describe('dayRooms', () => {
  it('finds the longest stretch free in one go, between waking hours', () => {
    const [r] = dayRooms([{ start: t(21, 9), end: t(21, 12) }, { start: t(21, 13), end: t(21, 17, 30) }], '2026-12-21', '2026-12-21', NOW)
    // 5 to 9, 12 to 13, 17:30 to 21
    expect(r).toEqual({ date: '2026-12-21', longestFreeMin: 240, freeFrom: '05:00', busyMin: 450 })
  })

  it('counts meetings that overlap once, and ones that run over midnight on both days', () => {
    const rooms = dayRooms([{ start: t(21, 5), end: t(21, 18) }, { start: t(21, 10), end: t(21, 11) }, { start: t(21, 20), end: t(22, 7) }], '2026-12-21', '2026-12-22', NOW)
    expect(rooms[0]).toMatchObject({ longestFreeMin: 120, freeFrom: '18:00', busyMin: 14 * 60 })
    expect(rooms[1]).toMatchObject({ longestFreeMin: 14 * 60, freeFrom: '07:00', busyMin: 120 })
  })

  it('has no room on a day away, and the whole of an empty one', () => {
    expect(dayRooms([{ start: t(21, 0), end: t(22, 0) }], '2026-12-21', '2026-12-22', NOW)).toMatchObject([{ longestFreeMin: 0, freeFrom: null }, { longestFreeMin: 960, busyMin: 0 }])
  })

  it('leaves out the hours of today that have gone', () => {
    expect(dayRooms([], '2026-12-20', '2026-12-20', NOW)[0]).toMatchObject({ longestFreeMin: 540, freeFrom: '12:00' })
    expect(dayRooms([], '2026-12-20', '2026-12-20', t(20, 22))[0]).toMatchObject({ longestFreeMin: 0, freeFrom: null, busyMin: 0 })
  })
})

describe('tightDays', () => {
  const rooms = [{ date: '2026-12-21', longestFreeMin: 80, freeFrom: '06:00', busyMin: 0 }]
  const plan = (durationS: number | null, date = '2026-12-21') => [{ id: 'a', date, name: 'Threshold run', durationS }]

  it('wants room to get changed as well as the session', () => {
    expect(tightDays(rooms, plan(3600))).toEqual([])
    expect(tightDays(rooms, plan(3660))).toEqual([{ id: 'a', date: '2026-12-21', name: 'Threshold run', sessionMin: 61, longestFreeMin: 80 }])
  })

  it('says nothing about a day it hasn’t read, or a session with no length', () => {
    expect(tightDays(rooms, plan(9000, '2026-12-25'))).toEqual([])
    expect(tightDays(rooms, plan(null))).toEqual([])
  })
})
