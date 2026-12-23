import { afterAll, describe, expect, it } from 'vitest'
import { isZone, zonedDate, zonedIntl } from './zoned-date'

const TZ = process.env.TZ
afterAll(() => {
  if (TZ === undefined) delete process.env.TZ
  else process.env.TZ = TZ
})

const ZONES = ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Asia/Tokyo', 'UTC']

describe('zonedDate', () => {
  // Date itself, on a machine in that zone, is the answer to match
  it.each(ZONES)('reads and sets local time as a machine in %s does, clock changes and all', (zone) => {
    process.env.TZ = zone
    const Z = zonedDate(zone)
    const reads = (d: Date) => [d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getTimezoneOffset()]
    // every 7 hours and a bit over 18 months, and through each quarter hour of days clocks change on
    const at: number[] = []
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 6, 1); t += 7 * 3_600_000 + 1_234_567) at.push(t)
    for (const day of [Date.UTC(2026, 2, 8), Date.UTC(2026, 10, 1), Date.UTC(2026, 2, 29), Date.UTC(2026, 9, 25), Date.UTC(2026, 3, 4), Date.UTC(2026, 9, 3)]) for (let t = day; t < day + 86_400_000; t += 900_000) at.push(t)
    for (const t of at) {
      expect(reads(new Z(t))).toEqual(reads(new Date(t)))
      const d = new Date(t)
      const args = [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()] as const
      expect(new Z(...args).getTime()).toBe(new Date(...args).getTime())
      const a = new Date(t)
      const b = new Z(t)
      a.setDate(a.getDate() + 1)
      b.setDate(b.getDate() + 1)
      a.setHours(2, 30, 0, 0)
      b.setHours(2, 30, 0, 0)
      expect(b.getTime()).toBe(a.getTime())
    }
    for (const text of ['2026-12-21T06:00:00', '2026-12-21T06:00', '2026-12-21', '2026-12-21T06:00:00Z', '2026-12-21T06:00:00-05:00', 'nonsense']) expect(new Z(text).getTime()).toEqual(new Date(text).getTime())
    expect(new Z(Date.UTC(2026, 11, 22, 1)).toLocaleDateString('en-US')).toBe(new Date(Date.UTC(2026, 11, 22, 1)).toLocaleDateString('en-US'))
  })

  it('makes an evening in Boston today, on a server where it is already tomorrow', () => {
    process.env.TZ = 'UTC'
    const Z = zonedDate('America/New_York')
    expect([new Date('2026-12-22T01:00:00Z').getDate(), new Z('2026-12-22T01:00:00Z').getDate()]).toEqual([22, 21])
    expect(new Z(NaN).getFullYear()).toBeNaN()
    expect(new Z() instanceof Date).toBe(true)
    expect(new (zonedIntl('America/New_York').DateTimeFormat)('en-US', { hour: 'numeric' }).format(Date.UTC(2026, 11, 22, 1))).toBe('8 PM')
  })
})

it('isZone knows a zone from anything else', () => {
  expect(isZone('America/New_York')).toBe(true)
  expect([isZone('Mars/Olympus'), isZone(''), isZone(5), isZone('x'.repeat(65))]).toEqual([false, false, false, false])
})
