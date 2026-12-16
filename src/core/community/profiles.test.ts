import { describe, expect, it } from 'vitest'
import type { FeedActivity } from './activity'
import { sharedExtras } from './extras'
import { CARD_DB_BYTES, CARD_MAX_BYTES, SPORT_BIT, buildProfileCard, fitCard, formWord, funFacts, jsonbBytes, readCard, yearDays, type CardInput } from './profile-card'
import { coffeeOwed, currentDuel, duelOutcome, duelWeek, duelsWon, headToHead, hillBoard, hillsHeld, lastWeek, weekKey, weeklyRecap, type Duel, type DuelScore } from './social'

const DAY = 86_400_000
const NOW = new Date(2026, 11, 9, 12).getTime() // Wed 9 Dec 2026, noon local

// The listed words are ROT13 here too, like the list (filter.ts says how to read them).
const BAD = 'shpx'.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))

/** A value as Postgres writes jsonb out as text: a space after each ',' and ':' between items. */
function pgText(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(pgText).join(', ')}]`
  if (v && typeof v === 'object')
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${JSON.stringify(k)}: ${pgText(x)}`)
      .join(', ')}}`
  return JSON.stringify(v)
}

const WRAPPED: NonNullable<CardInput['wrapped']> = {
  year: 2026,
  rides: 3,
  distanceM: 1,
  climbM: 1,
  movingS: 1,
  kj: 1,
  topMonth: null,
  longest: null,
  biggestClimb: null,
  bestPower: [],
  ftp: { from: null, to: null },
  streakDays: 1,
  favouriteDay: null,
  favouriteHour: null,
  journeysFinished: [],
  awards: 0,
  coach: null,
  otherSports: { run: 0, swim: 0, other: 0 },
}

const pmc = (days: number) =>
  Array.from({ length: days }, (_, i) => {
    const d = new Date(NOW - (days - 1 - i) * DAY)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { date, tss: i % 2 ? 80.4 : 0, ctl: 50 + i / 100, atl: 60, tsb: -10 }
  })

const base = (extra: Partial<CardInput> = {}): CardInput => ({
  now: NOW,
  rides: [
    { startedAt: NOW - 400 * DAY, movingS: 3600, distanceM: 30_000, elevationGainM: 200, kj: 700, mmp: [{ durationS: 300, watts: 400 }] },
    {
      startedAt: NOW - 2 * DAY,
      movingS: 7200,
      distanceM: 60_000,
      elevationGainM: 900,
      kj: 1500,
      mmp: [{ durationS: 300, watts: 310 }, { durationS: 1200, watts: 270 }, { durationS: 7, watts: 999 }],
      extras: { climbs: [{ courseId: 'ventoux', climbId: 'c1-218', seconds: 4000 }, { courseId: 'route:home', climbId: 'x', seconds: 100 }] },
    },
    { startedAt: NOW - DAY, movingS: 3000, distanceM: 20_000, elevationGainM: null, kj: 500, mmp: [], extras: { climbs: [{ courseId: 'ventoux', climbId: 'c1-218', seconds: 3800 }] } },
  ],
  activities: [{ startedAt: NOW - 3 * DAY, group: 'run', movingS: 1800 }],
  pmc: pmc(400),
  levels: { endurance: 5 },
  coach: { id: 'drill-sergeant', name: 'Sergeant' },
  passport: [
    { courseId: 'ventoux', name: 'Ventoux', kind: 'drop', lengthM: 43_000, progressM: 43_000, finishedAt: NOW - DAY, stamps: 2 },
    { courseId: 'route:home', name: 'Home', kind: 'drop', lengthM: 1, progressM: 1, finishedAt: null, stamps: 0 },
  ],
  awards: [{ id: 'first-ride', tier: 1, at: NOW - 400 * DAY }],
  pinned: ['first-ride', 'not-earned'],
  race: null,
  wrapped: null,
  shareCurve: true,
  ...extra,
})

describe('buildProfileCard', () => {
  it('credits Garmin and the device when the card counted Garmin Connect’s activities, and friends read only such a line', () => {
    const c = buildProfileCard(base({ garmin: 'Includes data from Garmin Forerunner 965.' }))
    expect(readCard(c)!.garmin).toBe('Includes data from Garmin Forerunner 965.')
    expect(buildProfileCard(base()).garmin).toBeUndefined()
    expect(readCard({ ...c, garmin: 'Visit my site' })!.garmin).toBeUndefined()
  })

  it('reads which totals-only rides the Activities tab lists, only ever as two switches', () => {
    const c = buildProfileCard(base())
    expect(readCard({ ...c, list: { synced: false, older: true } })!.list).toEqual({ synced: false, older: true })
    // a card from before the switches lists both (rider-activities.ts hiddenKinds)
    expect(readCard(c)!.list).toBeUndefined()
    expect(readCard({ ...c, list: { synced: 'no', extra: 1 } })!.list).toEqual({ synced: true, older: true })
  })

  it('totals the whole History and the last year by sport', () => {
    const c = buildProfileCard(base())
    expect(c.totals).toEqual({ rides: 3, distanceM: 110_000, climbM: 1100, movingS: 13_800, kj: 2700, longestM: 60_000, longestS: 7200 })
    expect(c.since).toBe(NOW - 400 * DAY)
    expect(c.sports).toEqual({ ride: 2.8, run: 0.5, swim: 0, other: 0 })
  })

  it('dates "Riding with CrankHog since" from the account, not the oldest ride, and the first ride without one', () => {
    // synced outdoor rides go back to before the rider used CrankHog: the account's day wins over the oldest of them
    expect(buildProfileCard(base({ joinedAt: NOW - 30 * DAY })).since).toBe(NOW - 30 * DAY)
    expect(buildProfileCard(base({ joinedAt: null })).since).toBe(NOW - 400 * DAY)
    expect(buildProfileCard(base({ joinedAt: undefined })).since).toBe(NOW - 400 * DAY)
    expect(buildProfileCard(base({ joinedAt: null, rides: [] })).since).toBeNull()
  })

  it('starts the year of squares on a Monday and ends it today', () => {
    const c = buildProfileCard(base())
    expect(new Date(`${c.year!.from}T12:00:00Z`).getUTCDay()).toBe(1)
    expect(c.year!.load.length).toBe(53 * 7 - 6 + 2) // a Wednesday
    expect(c.year!.load.every((x) => Number.isInteger(x))).toBe(true)
  })

  it('marks which days had a ride and which only other sports', () => {
    const c = buildProfileCard(base())
    const { sports } = c.year!
    expect(sports!.length).toBe(c.year!.load.length)
    // today is the last square: yesterday and the day before had rides, the day before that a run
    expect(sports!.slice(-4)).toEqual([SPORT_BIT.run, SPORT_BIT.ride, SPORT_BIT.ride, 0])
    expect(sports!.filter((b) => b !== 0).length).toBe(3)
  })

  it('keeps the minutes trained each day, every sport', () => {
    const { minutes, load } = buildProfileCard(base()).year!
    expect(minutes!.length).toBe(load.length)
    // a 30-minute run, a two-hour ride, a 50-minute ride, then today
    expect(minutes!.slice(-4)).toEqual([30, 120, 50, 0])
  })

  it('counts days with a ride apart from days with other sports only', () => {
    const year = { from: '2026-12-07', load: [40, 30, 0, 55, 0], sports: [SPORT_BIT.ride | SPORT_BIT.run, SPORT_BIT.run, SPORT_BIT.swim, SPORT_BIT.other, 0] }
    // a day with an activity but no load still counts
    expect(yearDays(year)).toEqual({ days: 4, rideDays: 1, otherDays: 3 })
    // a card from 1.8.0 can't say
    expect(yearDays({ from: '2026-12-07', load: [40, 0, 10] })).toEqual({ days: 2, rideDays: null, otherDays: null })
  })

  it('reads the year from a card, dropping sports or minutes that don’t line up', () => {
    const c = buildProfileCard(base())
    expect(readCard(c)!.year).toEqual(c.year)
    expect(readCard({ ...c, year: { ...c.year, sports: [1, 2] } })!.year).toEqual({ from: c.year!.from, load: c.year!.load, minutes: c.year!.minutes })
    expect(readCard({ ...c, year: { ...c.year, minutes: [5] } })!.year).toEqual({ from: c.year!.from, load: c.year!.load, sports: c.year!.sports })
    // a card from before minutes reads as it always did
    const { minutes: _m, ...older } = c.year!
    expect(readCard({ ...c, year: older })!.year).toEqual(older)
    expect(readCard({ ...c, year: { from: 3, load: [] } })!.year).toBeNull()
  })

  it('keeps the last year’s bests at the standard durations, only when the whole ride is shared', () => {
    expect(buildProfileCard(base()).curve).toEqual([
      { s: 300, w: 310 },
      { s: 1200, w: 270 },
    ])
    expect(buildProfileCard(base({ shareCurve: false })).curve).toBeNull()
  })

  it('keeps the best time up each climb, never an imported route’s, and drops pinned awards not held', () => {
    const c = buildProfileCard(base())
    expect(c.hills).toEqual([{ courseId: 'ventoux', climbId: 'c1-218', seconds: 3800, at: NOW - DAY }])
    expect(c.passport.map((p) => p.courseId)).toEqual(['ventoux'])
    expect(c.pinned).toEqual(['first-ride'])
    expect(c.form!.ctl.length).toBe(90)
  })

  it('stays under the database’s size limit, measured the way the database measures it', () => {
    // labels beyond ASCII take more than one byte each, and jsonb puts a space after every ',' and ':'
    const big = { ...buildProfileCard(base()), awards: Array.from({ length: 400 }, (_, i) => ({ id: `challenge:2026-01:distance${i}`, tier: 1, at: i, label: 'é'.repeat(120) })) }
    expect(JSON.stringify(big).length).toBeLessThan(CARD_DB_BYTES)
    expect(jsonbBytes(big)).toBeGreaterThan(CARD_DB_BYTES)
    const fitted = fitCard(big)
    expect(jsonbBytes(fitted)).toBeLessThanOrEqual(CARD_MAX_BYTES)
    expect(new TextEncoder().encode(pgText(fitted)).length).toBe(jsonbBytes(fitted))
  })

  it('counts bytes as jsonb text does', () => {
    for (const v of [null, 1.5, 'a', '', [], {}, [1, 2, 3], { a: 1, b: [true, null] }, { 'k,:"': 'v,: "x" \\ é 🐗 \n' }, [{ x: 'Côte d’Azur' }, 'naïve']]) {
      expect(jsonbBytes(v)).toBe(new TextEncoder().encode(pgText(v)).length)
    }
  })

  it('masks listed words in what the rider wrote, going up and coming down', () => {
    const c = buildProfileCard(
      base({
        passport: [{ courseId: 'ventoux', name: `Mont ${BAD}`, kind: 'drop', lengthM: 21_000, progressM: 21_000, finishedAt: NOW, stamps: 3 }],
        coach: { id: 'custom:abc', name: `Coach ${BAD}` },
        wrapped: { ...WRAPPED, longest: { name: `Long ${BAD}`, distanceM: 1, movingS: 1, at: 1 }, biggestClimb: { name: `Up ${BAD}`, climbM: 1, at: 1 }, journeysFinished: [`Trip ${BAD}`], coach: `Coach ${BAD}` },
      }),
    )
    expect(c.passport[0]!.name).toBe('Mont ****')
    expect(buildProfileCard(base({ awards: [{ id: 'journey:ventoux', tier: 1, at: 1, label: `Mont ${BAD}` }] })).awards[0]!.label).toBe('Mont ****')
    expect(c.coach!.name).toBe('Coach ****')
    expect(c.wrapped).toEqual(expect.objectContaining({ longest: expect.objectContaining({ name: 'Long ****' }), biggestClimb: expect.objectContaining({ name: 'Up ****' }), journeysFinished: ['Trip ****'], coach: 'Coach ****' }))
    // a card straight from the API, unmasked, is masked as it's read
    const raw = { ...JSON.parse(JSON.stringify(c)), awards: [{ id: 'journey:ventoux', tier: 1, at: 1, label: `Mont ${BAD}` }], passport: [{ ...c.passport[0], name: `Mont ${BAD}` }], coach: { id: 'custom:abc', name: `Coach ${BAD}` }, wrapped: { ...c.wrapped, longest: { name: `Long ${BAD}`, distanceM: 1, movingS: 1, at: 1 } } }
    const read = readCard(raw)!
    expect(read.passport[0]!.name).toBe('Mont ****')
    expect(read.awards[0]!.label).toBe('Mont ****')
    expect(read.coach!.name).toBe('Coach ****')
    expect(read.wrapped!.longest!.name).toBe('Long ****')
  })

  it('carries the CrankHog-only year beside the whole one, masked, and lets it go first when the card is too big', () => {
    const own = { ...WRAPPED, rides: 1, longest: { name: `Own ${BAD}`, distanceM: 1, movingS: 1, at: 1 } }
    const c = buildProfileCard(base({ wrapped: WRAPPED, wrappedOwn: own }))
    expect(c.wrappedOwn?.longest?.name).toBe('Own ****')
    expect(readCard(JSON.parse(JSON.stringify(c)))!.wrappedOwn).toEqual(expect.objectContaining({ rides: 1 }))
    // never without the year itself, and nothing from a card before it
    expect(buildProfileCard(base({ wrapped: null, wrappedOwn: own })).wrappedOwn).toBeUndefined()
    expect(readCard(JSON.parse(JSON.stringify(buildProfileCard(base({ wrapped: WRAPPED })))))!.wrappedOwn).toBeNull()
    const big = { ...c, wrappedOwn: { ...own, journeysFinished: Array.from({ length: 4000 }, (_, i) => `Journey number ${i}`) } }
    const fitted = fitCard(big)
    expect(fitted.wrappedOwn).toBeNull()
    expect(fitted.wrapped).toEqual(c.wrapped)
  })

  it('reads a card back, and refuses junk', () => {
    const c = buildProfileCard(base())
    expect(readCard(JSON.parse(JSON.stringify(c)))?.totals.rides).toBe(3)
    expect(readCard({ v: 99 })).toBeNull()
    expect(readCard('nope')).toBeNull()
  })

  it('reads the form gauge and the fun facts', () => {
    expect(formWord(50, 40).word).toBe('Fresh')
    expect(formWord(50, 55).word).toBe('Steady')
    expect(formWord(50, 70).word).toBe('Building')
    expect(formWord(50, 90).word).toBe('Cooked')
    expect(funFacts({ distanceM: 40_075_000, climbM: 8_849, kj: 2_200 })).toEqual(expect.objectContaining({ everests: 1, earthLaps: 1, pizzas: 2 }))
  })
})

describe('sharedExtras', () => {
  it('leaves imported routes and an unshared shout-out out', () => {
    const x = sharedExtras(
      { journey: { courseId: 'route:home', fromM: 0, toM: 10 }, climbs: [{ courseId: 'route:home', climbId: 'a', seconds: 1 }], shoutout: { coachId: 'c', coachName: 'C', text: 'Nice', for: 'ftp' } },
      { shoutout: false },
    )
    expect(x).toBeNull()
    expect(sharedExtras({ bridges: 3, shoutout: { coachId: 'c', coachName: 'C', text: 'Nice', for: 'ftp' } }, { shoutout: true })).toEqual({ bridges: 3, shoutout: { coachId: 'c', coachName: 'C', text: 'Nice', for: 'ftp' } })
  })

  it('masks listed words in the shout-out and the coach’s name on the way up', () => {
    const x = sharedExtras({ shoutout: { coachId: 'custom:abc', coachName: `Coach ${BAD}`, text: `What a ${BAD} ride`, for: 'ftp' } }, { shoutout: true })
    expect(x!.shoutout).toEqual(expect.objectContaining({ coachName: 'Coach ****', text: 'What a **** ride' }))
  })
})

const duel = (id: string, challenger: string, opponent: string, startsAt: number, extra: Partial<Duel> = {}): Duel => ({
  id,
  challenger,
  opponent,
  metric: 'distance',
  startsAt,
  endsAt: startsAt + 7 * DAY,
  status: 'accepted',
  createdAt: startsAt,
  ...extra,
})

describe('duels', () => {
  const week = duelWeek(NOW)
  const lastMonday = week.startsAt - 7 * DAY

  it('finds the duel on now between two riders, whatever hour their Monday started', () => {
    // a friend nine hours ahead asked on their Monday, not this rider's
    const theirs = duel('tz', 'bo', 'me', week.startsAt - 9 * 3600_000, { status: 'pending' })
    expect(currentDuel([theirs], 'me', 'bo', NOW)?.id).toBe('tz')
    expect(currentDuel([theirs], 'me', 'cy', NOW)).toBeUndefined()
    // one that's over, or turned down, doesn't count; one on now comes before one waiting
    const over = duel('old', 'me', 'bo', lastMonday - 7 * DAY)
    const on = duel('on', 'me', 'bo', week.startsAt)
    expect(currentDuel([over], 'me', 'bo', NOW)).toBeUndefined()
    expect(currentDuel([duel('no', 'me', 'bo', week.startsAt, { status: 'declined' })], 'me', 'bo', NOW)).toBeUndefined()
    expect(currentDuel([theirs, on, over], 'me', 'bo', NOW)?.id).toBe('on')
  })
  const scores = new Map<string, DuelScore>([
    ['old', { id: 'old', challengerTotal: 100_000, opponentTotal: 80_000 }],
    ['now', { id: 'now', challengerTotal: 10_000, opponentTotal: 20_000 }],
  ])

  it('runs Monday to Monday', () => {
    expect(new Date(week.startsAt).getDay()).toBe(1)
    expect(new Date(week.startsAt).getHours()).toBe(0)
    expect(week.endsAt - week.startsAt).toBeGreaterThanOrEqual(7 * DAY - 3600_000)
  })

  it('says who leads, and who won once the week is over', () => {
    expect(duelOutcome(duel('now', 'a', 'b', week.startsAt), scores.get('now'), 'a', NOW)).toEqual({ state: 'live', leader: 'b', margin: 10_000, mine: 10_000, theirs: 20_000 })
    expect(duelOutcome(duel('old', 'a', 'b', lastMonday), scores.get('old'), 'b', NOW)).toEqual(expect.objectContaining({ state: 'won', leader: 'a', mine: 80_000 }))
    expect(duelOutcome(duel('p', 'a', 'b', week.startsAt, { status: 'pending' }), undefined, 'a', NOW)).toEqual({ state: 'pending' })
  })

  it('makes the loser owe a coffee until the next duel', () => {
    const old = duel('old', 'a', 'b', lastMonday)
    expect(coffeeOwed([old], scores, 'b', NOW)).toEqual({ to: 'a', duelId: 'old' })
    expect(coffeeOwed([old], scores, 'a', NOW)).toBeNull()
    expect(coffeeOwed([old, duel('now', 'b', 'c', week.startsAt, { status: 'pending' })], scores, 'b', NOW)).toBeNull()
    expect(coffeeOwed([old, duel('now', 'c', 'b', week.startsAt, { status: 'declined' })], scores, 'b', NOW)).toEqual({ to: 'a', duelId: 'old' })
  })

  it('counts wins and the record against one friend', () => {
    const ds = [duel('old', 'a', 'b', lastMonday), duel('now', 'a', 'b', week.startsAt)]
    expect(duelsWon(ds, scores, 'a', NOW)).toBe(1)
    expect(headToHead(ds, scores, 'b', 'a', NOW)).toEqual({ won: 0, lost: 1, drawn: 0 })
  })
})

const act = (userId: string, startedAt: number, extra: Partial<FeedActivity> = {}): FeedActivity => ({
  id: `${userId}${startedAt}`,
  userId,
  rideId: 'r',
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
  avgHr: null,
  ftpW: null,
  weightKg: null,
  powerTrace: null,
  hasDetail: false,
  hasStreams: false,
  ...extra,
})

describe('the Monday recap', () => {
  it('adds up last week and names who led each', () => {
    const { from, to } = lastWeek(NOW)
    const riders = [
      { userId: 'a', name: 'Ann', photo: null, ftpW: null, weightKg: null },
      { userId: 'b', name: 'Bo', photo: null, ftpW: null, weightKg: null },
    ]
    const r = weeklyRecap(riders, [act('a', from + DAY), act('b', from + 2 * DAY, { climbM: 900, distanceM: 10_000 }), act('a', to + DAY), act('z', from + DAY)], from, to)
    expect(r).toEqual(expect.objectContaining({ rides: 2, riders: 2, distanceM: 40_000, climbM: 1200 }))
    expect(r.top.distance?.name).toBe('Ann')
    expect(r.top.climb?.name).toBe('Bo')
    expect(weekKey(from)).not.toBe(weekKey(to))
    expect(weekKey(to)).toBe(weekKey(NOW))
  })
})

describe('Hog of the hill', () => {
  it('ranks everyone’s best time up each climb, and counts the climbs a rider holds', () => {
    const board = hillBoard([
      { userId: 'a', hills: [{ courseId: 'ventoux', climbId: 'c', seconds: 4000, at: 1 }, { courseId: 'stelvio', climbId: 'c', seconds: 5000, at: 1 }] },
      { userId: 'b', hills: [{ courseId: 'ventoux', climbId: 'c', seconds: 3900, at: 2 }, { courseId: 'ventoux', climbId: 'c', seconds: 3950, at: 3 }] },
    ])
    expect(board.find((r) => r.courseId === 'ventoux')!.times.map((t) => [t.userId, t.seconds])).toEqual([
      ['b', 3900],
      ['a', 4000],
    ])
    expect(hillsHeld(board, 'a')).toBe(1)
    expect(hillsHeld(board, 'b')).toBe(1)
  })
})
