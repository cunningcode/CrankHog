import { describe, expect, it } from 'vitest'
import { choices, countCatalogue, dailySeries, dareSummary, eventLabel, hogbucksByKind, hogbucksFlow, latestVersions, pct, propCounts, readReport, screenLabel, valueLabel, wornBySlot, type DareRow, type HogbucksWeekRow } from './report'

// what usage_report() returns, as PostgREST hands it over (counts as numbers, dates as strings)
const RAW = {
  at: '2026-12-20T12:00:00Z',
  overview: { accounts: 12, riders: 9, new_30d: 9, active_1d: 3, active_7d: 6, active_30d: 8, stats_off: 1, hogbucks_wallets: 5, spenders_30d: 2, items_owned: 4, dares_30d: 7, watchers_30d: 3, cheers_30d: 12 },
  daily: [{ day: '2026-12-19', riders: 4, mac: 2, web: 1, iphone: 1, sittings: 6, screens: 40, events: 70 }],
  versions: [
    { platform: 'mac', version: '2.3.4', riders: 3 },
    { platform: 'mac', version: '2.3.10', riders: 1 },
    { platform: 'web', version: null, riders: 1 },
  ],
  sittings: [{ platform: 'mac', sittings: 10, median_minutes: 22.5, p90_minutes: null, avg_screens: 6.1 }],
  screens: [{ screen: '/you', tab: 'shop', riders_7d: 3, visits_7d: 9, riders_30d: 4, visits_30d: 20 }],
  events: [{ name: 'watch.join', riders_7d: 2, events_7d: 5, riders_30d: 3, events_30d: 9, last_at: '2026-12-20T10:00:00Z' }],
  props: [
    { name: 'ride.start', key: 'view', value: 'road', riders_30d: 3, events_30d: 4 },
    { name: 'ride.start', key: 'view', value: '3d', riders_30d: 5, events_30d: 11 },
    { name: 'shop.look', key: 'item', value: 'hat-crown', riders_30d: 2, events_30d: 3 },
  ],
  rides: { rides: 15, median_minutes: 45, p90_minutes: 90 },
  hogbucks_weekly: [
    { week: '2026-12-14', kind: 'earn', riders: 5, entries: 20, hogbucks: 5000 },
    { week: '2026-12-14', kind: 'buy', riders: 2, entries: 3, hogbucks: -1200 },
    { week: '2026-12-07', kind: 'earn', riders: 4, entries: 10, hogbucks: 2000 },
    { week: '2026-12-14', kind: 'send', riders: 1, entries: 1, hogbucks: -100 },
  ],
  hogbucks_30d: { earned: 7000, spent: 1300, in_bank: 5700 },
  spending: [{ item: 'hat-crown', kind: 'buy', riders: 2, times: 2, hogbucks: 1200, times_30d: 2 }],
  shop: [{ item: 'hat-crown', price: 600, owners: 2, buys: 2, lookers_30d: 3 }],
  worn: [
    { slot: 'helmet', item: 'helmet.basic', riders: 5 },
    { slot: 'helmet', item: 'helmet.aero', riders: 2 },
    { slot: 'bike', item: 'bike.road', riders: 7 },
  ],
  dares: [],
  watch: [{ week: '2026-12-14', joins: 9, watchers: 3, median_minutes: 12.5, cheers: 12, cheerers: 2 }],
  coaches: [{ coach: 'angry-goose', riders: 4, chatters_30d: 2, messages_30d: 30 }],
  not_counted: 3,
}

describe('usage report', () => {
  it('reads what the database sends, and nothing that isn’t a report', () => {
    const r = readReport(RAW)!
    expect(r.overview.riders).toBe(9)
    expect(r.overview.wallets).toBe(5)
    expect(r.overview.accounts).toBe(12)
    expect(r.notCounted).toBe(3)
    expect(r.coaches[0]).toEqual({ coach: 'angry-goose', riders: 4, chatters30d: 2, messages30d: 30 })
    expect(r.versions[2]).toEqual({ platform: 'web', version: null, riders: 1 })
    // missing is not zero
    expect(r.sittings[0]!.p90Minutes).toBeNull()
    expect(r.rides.medianMinutes).toBe(45)
    expect(readReport(null)).toBeNull()
    expect(readReport({})).toBeNull()
    expect(readReport([])).toBeNull()
    // a later database's extra fields, or a list missing, read as empty rather than failing the page
    expect(readReport({ at: RAW.at, extra: 1 })!.daily).toEqual([])
  })

  it('puts screens and events into words', () => {
    expect(screenLabel('/you', 'shop')).toBe('You · Shop')
    expect(screenLabel('/you', 'hogbucks')).toBe('You · Piggy bank')
    expect(screenLabel('/you', 'locker')).toBe('You · Locker')
    expect(screenLabel('/trough', 'bike')).toBe('Trough · Bike')
    expect(screenLabel('/trough', 'road')).toBe('Trough · Your road')
    expect(screenLabel('/community/rider/$userId', null)).toBe('A rider’s profile')
    expect(screenLabel('/community/crew/$crewId', 'smack')).toBe('A crew · Smack board')
    expect(screenLabel('/somewhere-new', null)).toBe('/somewhere-new')
    expect(eventLabel('watch.join')).toBe('Joined a watch-along')
    expect(eventLabel('future.thing')).toBe('future.thing')
  })

  it('fills the days with nothing as zeros', () => {
    const r = readReport(RAW)!
    const days = dailySeries(r.daily, 3, Date.parse('2026-12-20T12:00:00Z'))
    expect(days.map((d) => d.day)).toEqual(['2026-12-18', '2026-12-19', '2026-12-20'])
    expect(days.map((d) => d.riders)).toEqual([0, 4, 0])
  })

  it('sums Hogbucks in and out by week and by kind', () => {
    const weekly = readReport(RAW)!.hogbucksWeekly
    expect(hogbucksFlow(weekly)).toEqual([
      { week: '2026-12-07', in: 2000, out: 0 },
      { week: '2026-12-14', in: 5000, out: 1300 },
    ])
    const kinds = hogbucksByKind(weekly as HogbucksWeekRow[])
    expect(kinds.map((k) => k.kind)).toEqual(['earn', 'buy', 'send'])
    expect(kinds[0]).toEqual({ kind: 'earn', hogbucks: 7000, riders: 5, entries: 30 })
  })

  it('tells how dares went', () => {
    const d = (status: string, item: string, dares: number): DareRow => ({ week: '2026-12-14', item, status, dares, doubles: 0, senders: 1, ridersDared: 1, staked: 0 })
    const sum = dareSummary([d('passed', 'dare-bolt', 3), d('failed', 'dare-bolt', 1), d('void', 'dare-wall', 2)])
    expect(sum.total).toBe(6)
    expect(sum.survivedPct).toBe(75)
    expect(sum.byItem[0]).toEqual({ item: 'dare-bolt', dares: 4 })
    expect(dareSummary([]).survivedPct).toBeNull()
  })

  it('groups what’s worn by slot and counts props', () => {
    const r = readReport(RAW)!
    const slots = wornBySlot(r.worn)
    expect(slots.find((s) => s.slot === 'helmet')!.items.map((i) => i.item)).toEqual(['helmet.basic', 'helmet.aero'])
    expect(propCounts(r.props, 'ride.start', 'view').map((p) => p.value)).toEqual(['3d', 'road'])
  })

  it('knows the newest version on each platform, by number not by letters', () => {
    expect(latestVersions(readReport(RAW)!.versions).get('mac')).toBe('2.3.10')
    expect(pct(1, 3)).toBe(33)
    expect(pct(1, 0)).toBeNull()
  })
})

describe('what’s new shows up by itself', () => {
  it('lists a whole catalogue, unpicked ones as 0, and ids only a newer app knows', () => {
    const counts = [
      { value: 'oval', events: 3, riders: 2 },
      { value: 'next-year', events: 1, riders: 1 },
    ]
    expect(countCatalogue(counts, ['big-fat-hog', 'oval', 'bolt'])).toEqual([
      { value: 'oval', events: 3, riders: 2 },
      { value: 'next-year', events: 1, riders: 1 },
      { value: 'big-fat-hog', events: 0, riders: 0 },
      { value: 'bolt', events: 0, riders: 0 },
    ])
  })

  it('makes a choice of every event’s prop in the report, one it doesn’t know too', () => {
    const row = (name: string, key: string, value: string, events30d: number) => ({ name, key, value, riders30d: 1, events30d })
    const got = choices([row('ride.start', 'flat', 'oval', 1), row('ride.start', 'flat', 'bolt', 4), row('hat.throw', 'how_far', 'far', 2)])
    expect(got.map((c) => c.label)).toEqual(['Flat courses', 'hat.throw: how far'])
    expect(got[0]!.rows.map((x) => x.value)).toEqual(['bolt', 'oval'])
  })

  it('puts values in words', () => {
    expect(valueLabel('ride.start', 'workout', 'false')).toBe('Free ride')
    expect(valueLabel('coach.chat', 'photo', 'true')).toBe('Yes')
    expect(valueLabel('ride.start', 'kind', 'ftp-test')).toBe('FTP test')
    expect(valueLabel('connect', 'service', 'calendar')).toBe('Plan around my calendar')
    expect(valueLabel('load.warning', 'kinds', 'long-run,run-volume')).toBe('Long run, Run volume')
  })

  it('reads connections, an undated one as unknown rather than 0', () => {
    const r = readReport({ at: '2026-12-24T12:00:00Z', connections: [{ service: 'garmin', riders: 4, new_30d: 1 }, { service: 'ai-hosted', riders: 1, new_30d: null }] })!
    expect(r.connections).toEqual([
      { service: 'garmin', riders: 4, new30d: 1 },
      { service: 'ai-hosted', riders: 1, new30d: null },
    ])
    expect(readReport({ at: '2026-12-24T12:00:00Z' })!.connections).toEqual([])
  })
})
