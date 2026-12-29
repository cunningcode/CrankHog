import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EarnResult, HogbucksMe, LedgerRow } from '@cloud/hogbucks'

const DAY = 86_400_000
const NOW = Date.now()
const START = NOW - 40 * DAY

const me = (over: Partial<HogbucksMe> = {}): HogbucksMe => ({
  startedAt: START,
  balance: 0,
  earned: 0,
  earnedYear: 0,
  lastWorkout: null,
  hungryFrom: null,
  hungryBase: null,
  carryMilli: 0,
  owed: 0,
  rates: [1, 2, 3, 5, 7],
  ftpPerWatt: 10,
  ...over,
})

let rides: { id: string; startedAt: number; simulated: boolean; movingS: number; avgHr: number | null; np: number | null; avgPower: number | null; athlete: { ftpW: number }; name: string; imported?: unknown }[] = []
let activities: { id: string; startedAt: number; movingS: number; avgHr: number | null; source: string; name: string; sport: string; group: string; device?: string | null; garmin?: object }[] = []
let synced: { id: string; kind: string; key: string; rev: number; deleted?: boolean; localId?: number }[] = []
const calls: string[] = []
const earn = vi.fn(async (_kind: string, key: string): Promise<EarnResult> => (key === 'twin-run' ? { paid: 0, kept: 0, ref: `workout:x:${key}`, reason: 'twin', twin: 'workout:db:rides:r1' } : { paid: 42, kept: 42, ref: `workout:x:${key}` }))
const toasts: string[] = []
let ledgerPage: (after?: number, n?: number) => Promise<LedgerRow[]> = async () => []

const table = <T extends { startedAt?: number }>(rows: () => T[]) => ({
  where: () => ({
    aboveOrEqual: () => ({ toArray: async () => rows(), filter: () => ({ toArray: async () => [] }) }),
    anyOf: (ids: string[] | string, ...more: string[]) => ({
      toArray: async () => synced,
      primaryKeys: async () => (Array.isArray(ids) ? ids : [ids, ...more]).filter((id) => id !== 'no-streams'),
    }),
  }),
  get: async (id: string) => (rows() as unknown as { id: string }[]).find((r) => r.id === id),
})

vi.mock('../db/db', () => ({
  db: () => ({
    rides: table(() => rides),
    activities: table(() => activities),
    syncState: table(() => synced as unknown as { startedAt?: number }[]),
    rideStreams: { ...table(() => []), get: async () => undefined },
    ftpHistory: table(() => []),
  }),
}))
vi.mock('../platform/web-profiles', () => ({ profileKey: (k: string) => k }))
vi.mock('../stores/ride', () => ({ pushToast: (t: { title: string }) => toasts.push(t.title) }))
vi.mock('./zone-inputs', () => ({
  payZonesNow: async () => ({
    best: { maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' },
    pay: { maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set', at: 0, loweredAt: null },
  }),
  rememberSeen: async () => undefined,
}))
vi.mock('./client', () => ({
  hogbucksCloud: {
    me: async (feed: boolean) => {
      calls.push(feed ? 'me(feed)' : 'me')
      return me()
    },
    paidRefs: async () => {
      calls.push('paidRefs')
      return [{ ref: 'workout:db:rides:already', status: 'paid' }]
    },
    earn: (kind: string, key: string, ...rest: unknown[]) => {
      calls.push(`earn ${key}`)
      return earn(kind, key, ...(rest as []))
    },
    ftp: async () => ({ paid: 0 }),
    // the shop's (hogbucks/shop.ts): read once a launch, for the wardrobe's bought items
    owned: async () => [],
    prices: async () => [],
    // the rider's own flair from the profile shelf, read with them
    myFlair: async () => ({ title: null, frame: null, wave: null, goldUntil: null }),
    // roasts that never played, given back
    roastsBack: async () => 0,
    ledger: (after?: number, n?: number) => {
      calls.push('ledger')
      return ledgerPage(after, n)
    },
  },
}))

const { runEarnPass, moreLedger } = await import('./earn-pass')
const { hogbucksStore, EMPTY } = await import('./store')

const ride = (id: string, daysAgo: number, extra: object = {}) => ({ id, startedAt: NOW - daysAgo * DAY, simulated: false, movingS: 3600, avgHr: 140, np: null, avgPower: null, athlete: { ftpW: 250 }, name: 'Ride', ...extra })
const run = (id: string, daysAgo: number) => ({ id, startedAt: NOW - daysAgo * DAY, movingS: 1800, avgHr: 150, source: 'intervals', name: 'Morning run', sport: 'Run', group: 'run' })
const inCloud = (kind: string, key: string) => ({ id: `${kind}|${key}`, kind, key, rev: 3 })

beforeEach(() => {
  localStorage.clear()
  calls.length = 0
  toasts.length = 0
  earn.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  ledgerPage = async () => []
  hogbucksStore.setState(EMPTY)
})

describe('the earn pass', () => {
  it('reads without feeding the hog, pays what’s new, then lets the hog eat, and toasts imports', async () => {
    rides = [ride('r1', 2), ride('already', 3), ride('sim', 1, { simulated: true }), ride('old', 60)]
    activities = [run('icu-9', 1)]
    synced = [inCloud('db:rides', 'r1'), inCloud('db:rides', 'already'), inCloud('db:activities', 'icu-9'), inCloud('db:rides', 'sim')]
    await runEarnPass()
    expect(calls[0]).toBe('me')
    expect(calls).toContain('paidRefs')
    // what another device already got paid isn't asked; simulated and pre-start never are; oldest first
    expect(calls.filter((c) => c.startsWith('earn'))).toEqual(['earn r1', 'earn icu-9'])
    expect(calls.indexOf('me(feed)')).toBeGreaterThan(calls.indexOf('earn icu-9'))
    // Garmin's five zones, with the max heart rate they hang on, the same for the ride and the run
    for (const c of earn.mock.calls as unknown[][]) expect([(c[2] as number[]).length, c[4]]).toEqual([5, 190])
    // the ride recorded here showed its Hogbucks on its saved card; the run from intervals.icu gets a toast
    expect(toasts).toEqual(['Your 30-min morning run from intervals.icu paid 42 Hogbucks'])
    // something paid: the list is read again
    expect(calls).toContain('ledger')
  })

  it('gives a backlog one toast, not one a workout', async () => {
    rides = [ride('r1', 9)]
    activities = [run('icu-1', 8), run('icu-2', 7), run('icu-3', 6)]
    synced = [inCloud('db:rides', 'r1'), ...['icu-1', 'icu-2', 'icu-3'].map((k) => inCloud('db:activities', k))]
    await runEarnPass()
    expect(calls.filter((c) => c.startsWith('earn'))).toEqual(['earn r1', 'earn icu-1', 'earn icu-2', 'earn icu-3'])
    expect(toasts).toEqual(['4 workouts paid 168 Hogbucks'])
  })

  it('pays a Garmin Connect activity under its own record kind, and credits Garmin and the device', async () => {
    rides = []
    activities = [{ ...run('garmin-77', 1), source: 'garmin', device: 'Forerunner 965' }]
    synced = [inCloud('db:garminActivities', 'garmin-77')]
    await runEarnPass()
    expect(earn.mock.calls.map((c) => `${c[0]} ${c[1]}`)).toEqual(['db:garminActivities garmin-77'])
    expect(toasts).toEqual(['Your 30-min morning run from Garmin Forerunner 965 paid 42 Hogbucks'])
  })

  // Ray, 2026-12-13: the exact time in each zone, from the seconds at each heart rate Garmin's samples give
  it('pays a Garmin activity by the second at each heart rate once its samples are in, and waits a while for them', async () => {
    rides = []
    // ended a minute ago with no samples yet: it waits for them
    activities = [{ ...run('garmin-78', 0), startedAt: NOW - 1_860_000, source: 'garmin' }]
    synced = [inCloud('db:garminActivities', 'garmin-78')]
    await runEarnPass()
    expect(earn).not.toHaveBeenCalled()
    // half the run at 130, half at 172: Zone 2 and Zone 5 to the second (Garmin's zones from a max of 190), where its
    // average (150) would be all Zone 3
    activities = [{ ...activities[0]!, garmin: { hrHist: { lo: 130, s: [900, ...new Array(41).fill(0), 900] } } }]
    await runEarnPass()
    expect(earn.mock.calls.map((c) => (c as unknown[]).slice(0, 4))).toEqual([['db:garminActivities', 'garmin-78', [0, 900, 0, 0, 900], 'hr']])
  })

  it('doesn’t ask for a workout with no time in it yet, and pays it once its time is in', async () => {
    rides = []
    activities = [{ ...run('garmin-79', 1), source: 'garmin', movingS: 0, garmin: { hrHist: { lo: 130, s: [900] } } }]
    synced = [inCloud('db:garminActivities', 'garmin-79')]
    await runEarnPass()
    expect(earn).not.toHaveBeenCalled()
    activities = [{ ...activities[0]!, movingS: 900 }]
    await runEarnPass()
    expect(earn).toHaveBeenCalledTimes(1)
  })

  it('remembers what was paid on this device, so the next pass asks nothing', async () => {
    rides = [ride('r1', 2)]
    activities = []
    synced = [inCloud('db:rides', 'r1')]
    await runEarnPass()
    calls.length = 0
    await runEarnPass()
    expect(calls).toEqual(['me', 'me(feed)'])
  })

  it('lets a twin wait while the workout it twins stands, and asks again once that one is gone', async () => {
    rides = [ride('r1', 2)]
    activities = [run('twin-run', 2)]
    synced = [inCloud('db:rides', 'r1'), inCloud('db:activities', 'twin-run')]
    await runEarnPass()
    expect(earn).toHaveBeenCalledTimes(2)
    earn.mockClear()
    await runEarnPass()
    expect(earn).not.toHaveBeenCalled()
    // the ride is deleted (the database takes its pay back): the run is asked again (once the twin's wait is up)
    rides = []
    synced = [inCloud('db:activities', 'twin-run')]
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW + 7 * 3_600_000)
    await runEarnPass()
    expect(earn.mock.calls.map((c) => c[1])).toEqual(['twin-run'])
  })

  it('backs off a workout that failed, rather than asking every sync', async () => {
    rides = [ride('r1', 2)]
    activities = []
    synced = [inCloud('db:rides', 'r1')]
    earn.mockRejectedValueOnce(new Error('offline'))
    await runEarnPass()
    earn.mockClear()
    await runEarnPass()
    expect(earn).not.toHaveBeenCalled()
  })

  it('doesn’t ask for workouts that haven’t reached the cloud, nor read the list when nothing paid', async () => {
    rides = [ride('r1', 2)]
    activities = []
    synced = []
    await runEarnPass()
    expect(calls).toEqual(['me', 'me(feed)'])
  })
})

describe('the piggy bank list, a page at a time', () => {
  const row = (id: number): LedgerRow => ({ id, at: NOW - id * DAY, kind: 'earn', amount: 10, earned: true, dated: NOW - id * DAY, ref: `r${id}`, detail: null })
  const ids = () => hogbucksStore.getState().ledger.map((r) => r.id)

  it('adds the next page under the list it follows', async () => {
    hogbucksStore.setState({ ledger: [row(1), row(2)], more: true })
    ledgerPage = async () => [row(3)]
    await moreLedger()
    expect(ids()).toEqual([1, 2, 3])
    expect(hogbucksStore.getState().more).toBe(false)
  })

  it('drops a page that comes after the list was read again', async () => {
    hogbucksStore.setState({ ledger: [row(1), row(2)], more: true })
    let land!: (rows: LedgerRow[]) => void
    ledgerPage = () => new Promise((resolve) => (land = resolve))
    const page = moreLedger()
    // a payment reads the newest page again while the next one is on its way
    hogbucksStore.setState({ ledger: [row(0), row(1), row(2)], more: true })
    land([row(3)])
    await page
    expect(ids()).toEqual([0, 1, 2])
  })
})
