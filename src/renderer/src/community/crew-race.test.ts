import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrewRace, RaceEntry } from '@cloud/crew-race'
import { addedRaceAt } from '@core/crew-race/calibrate'
import { LAG_HOLD_MS, LINE_MODEL, nextRaceCard, PACES_WAIT_MS, RETAKE_MOVE, takeDue, WEEKLY_MOVE, type RaceCard } from '@core/crew-race/card'
import { shareCourse } from '@core/crew-race/course'
import { EMPTY_INFO } from '@core/crew-race/info'
import { syntheticPoints } from '@core/routes/synthetic'
import { groupOfIntervalsType } from '@core/sport/group'
import { dateKey } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { community } from './client'
import type { RideSummary } from '@core/ride/types'
import { NO_INPUTS } from '@core/crew-race/inputs'
import { profileFromRecords } from '@core/crew-race/pace'
import { paceKey } from './race-pace'
import type * as RacePace from './race-pace'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { settingsStore } from '../stores/settings'
import { estimateAt, estimatedFtpAt, forgetRidersAtRaces, myOutdoorRides, myPastRaces, myPrediction, myTuning, lineFeed, paceSignature, publishCrewRaces, publishRaceCard, raceBasis, readRacePaces, riderAt } from './crew-race'

vi.mock('./client', () => ({ community: { saveRaceCard: vi.fn(async () => undefined), retuneRaceLine: vi.fn(async () => undefined), crewRace: vi.fn(), raceEntries: vi.fn() } }))
// reading a race's ride: recorded here, the summary put where the real one would put it
const reads = vi.hoisted(() => ({ ids: [] as string[], fail: null as null | 'refuse' | 'network' | 'failed', failOn: null as string | null }))
vi.mock('./race-pace', async (importOriginal) => {
  const actual = await importOriginal<typeof RacePace>()
  return {
    ...actual,
    fetchRacePace: vi.fn(async (race: { id: string }) => {
      reads.ids.push(race.id)
      const failing = reads.fail && (!reads.failOn || reads.failOn === race.id)
      if (failing && reads.fail === 'refuse') throw new actual.PaceRefused('intervals.icu won’t pass this ride’s file on.')
      if (failing && reads.fail === 'network') throw new actual.PaceHiccup('Network error calling intervals.icu: fetch failed')
      if (failing && reads.fail === 'failed') throw new Error('intervals.icu returned 500')
      const { profileFromRecords } = await import('@core/crew-race/pace')
      const p = profileFromRecords(Array.from({ length: 3001 }, (_, i) => ({ distance: i * 10, altitude: 50 })), 'intervals', 1)!
      await db().kv.put({ key: actual.paceKey(race.id), value: p })
      return p
    }),
  }
})
// no AI here unless a test says so: the line goes on the model alone
const ai = vi.hoisted(() => ({ ready: false }))
vi.mock('../coach/quips', () => ({ aiReady: async () => ai.ready }))
// the coach's prompt needs nothing real: with no bridge in tests, the call itself fails, as a take that failed does
vi.mock('../ai/client', async (importOriginal) => ({ ...(await importOriginal<object>()), coachContext: async () => '', coachVoiceForFriends: () => '' }))

const DAY = 86_400_000
/** A Wednesday, so a line set on it isn't Monday's move. */
const NOW = new Date(2026, 11, 9, 12).getTime()

const race: CrewRace = {
  id: 'r1',
  crewId: 'c1',
  name: 'Made-up Olympic',
  raceOn: dateKey(NOW + 90 * DAY),
  startsAt: NOW + 90 * DAY,
  kind: 'tri-olympic',
  bunch: false,
  info: EMPTY_INFO,
  bikeCourse: shareCourse('Bike', syntheticPoints({ segments: [{ kind: 'flat', lengthM: 40_000 }], spacingM: 25 })),
  runCourse: null,
  swimCourse: null,
  bookie: null,
  bookieStatus: null,
  bookieName: null,
  setBy: null,
  updatedAt: 0,
  basisAt: null,
  betsTaken: false,
}

/** A card this model put up on `day`, with `tuned` the races that tuned it. */
function modelTwoCard(centerS: number, tuned: string, day: number): RaceCard {
  const c = nextRaceCard(null, { seconds: centerS, sigmaS: 300 }, null, null, { today: dateKey(day), now: day, basis: raceBasis(race), tuned })
  expect(c.model).toBe(LINE_MODEL)
  return c
}

/** A card the old model put up on Monday: no line model or past races written on it. */
function oldCard(centerS: number): RaceCard {
  const c = nextRaceCard(null, { seconds: centerS, sigmaS: 300 }, null, null, { today: dateKey(NOW - 2 * DAY), now: NOW - 2 * DAY, basis: raceBasis(race) })
  return { ...c, model: 1, tuned: null }
}

const entry = (card: RaceCard | null): RaceEntry => ({
  userId: 'me',
  name: 'Me',
  photo: null,
  avatar: null,
  shares: true,
  inBook: true,
  card,
  result: null,
  joinedAt: NOW - 3 * DAY,
  lastLine: card?.line ? { centerS: card.line.centerS, sigmaS: card.line.sigmaS, at: card.line.at } : null,
})

beforeEach(async () => {
  ai.ready = false
  settingsStore.setState(DEFAULT_SETTINGS, true)
  forgetRidersAtRaces()
  vi.mocked(community.saveRaceCard).mockClear().mockResolvedValue(undefined)
  vi.mocked(community.retuneRaceLine).mockClear().mockResolvedValue(undefined)
  await db().delete()
  await db().open()
  await db().ftpHistory.add({ date: NOW - 30 * DAY, ftpW: 250, source: 'manual' })
  await db().profile.add({ from: NOW - 30 * DAY, weightKg: 75 })
})

describe('putting up a rider’s card', () => {
  it('leaves alone a card a newer version of the app set', async () => {
    const newer = { ...oldCard(3000), model: LINE_MODEL + 1 }
    expect(await publishRaceCard(race, entry(newer), NOW)).toBe(newer)
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    expect(community.retuneRaceLine).not.toHaveBeenCalled()
  })

  it('retunes an older model’s line at once, at any distance, recalculating the weeks before it', async () => {
    const card = await publishRaceCard(race, entry(oldCard(3000)), NOW)
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    const sent = vi.mocked(community.retuneRaceLine).mock.calls[0]![1]
    expect(sent).toBe(card)
    expect(sent.line).toEqual(expect.objectContaining({ retuned: true }))
    expect(sent.model).toBe(LINE_MODEL)
    // no past races here: its fingerprint says so
    expect(sent.tuned).toBe('none')
    // 40 km flat at 250 W is nowhere near 3,000 s on this model: the line went the whole way, not a twentieth
    expect(Math.abs(sent.line!.centerS - 3000)).toBeGreaterThan(3000 * RETAKE_MOVE)
    expect(sent.rebuiltAt).toBe(NOW)
  })

  it('falls back to the week’s band where the database has no retune yet, keeping the old fingerprint to try again', async () => {
    vi.mocked(community.retuneRaceLine).mockRejectedValueOnce(new Error('Could not find the function public.retune_race_line'))
    const before = oldCard(3000)
    const card = (await publishRaceCard(race, entry(before), NOW))!
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
    expect(card.tuned).toBeNull()
    expect(card.line!.retuned).toBeUndefined()
    // a newer model moves an older line at once, but only inside the week's band
    expect(Math.abs(card.line!.centerS - 3000)).toBeLessThanOrEqual(Math.ceil(3000 * RETAKE_MOVE))
  })

  it('leaves a line this model set, with the same races tuning it, as it is until Monday', async () => {
    await publishRaceCard(race, entry(oldCard(3000)), NOW)
    const set = vi.mocked(community.retuneRaceLine).mock.calls[0]![1]
    vi.mocked(community.retuneRaceLine).mockClear()
    const later = await publishRaceCard(race, { ...entry(set), lastLine: { centerS: set.line!.centerS, sigmaS: set.line!.sigmaS, at: set.line!.at } }, NOW + 3_600_000)
    expect(community.retuneRaceLine).not.toHaveBeenCalled()
    expect(later!.line!.centerS).toBe(set.line!.centerS)
  })

  it('retunes a line this model set when the races tuning it changed', async () => {
    const card = modelTwoCard(3000, 'some-other-races', NOW - 2 * DAY)
    await publishRaceCard(race, entry(card), NOW)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    expect(vi.mocked(community.retuneRaceLine).mock.calls[0]![1].tuned).toBe('none')
  })

  it('moves a line this model set, with the same races, on a later Monday inside the week’s band', async () => {
    const card = modelTwoCard(3000, 'none', NOW - 9 * DAY)
    const monday = new Date(2026, 11, 14, 9).getTime()
    const next = (await publishRaceCard(race, entry(card), monday))!
    expect(community.retuneRaceLine).not.toHaveBeenCalled()
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
    expect(next.line!.centerS).toBe(Math.floor(3000 * (1 + WEEKLY_MOVE)))
    expect(next.line!.retuned).toBeUndefined()
  })

  it('fills a late joiner’s chart back to its first week, from the weeks they had an FTP, once', async () => {
    const card = (await publishRaceCard(race, entry(null), NOW))!
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
    expect(vi.mocked(community.saveRaceCard).mock.calls[0]![1]).toBe(card)
    expect(card.filledFrom).toBe('2026-09-14')
    // their FTP and weight go back 30 days: the weeks before that stay empty, the ones since are there
    expect(card.weeks.every((w) => w.week >= '2026-11-02')).toBe(true)
    expect(card.weeks.map((w) => w.week)).toEqual(expect.arrayContaining(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']))
    // the same rider all along (no rides to move the FTP): a flat line, and joining is no move
    expect(new Set(card.weeks.map((w) => w.s)).size).toBe(1)
    expect(card.line!.prevS).toBeNull()
    // the next sync has nothing more to fill or put up
    vi.mocked(community.saveRaceCard).mockClear()
    await publishRaceCard(race, { ...entry(card), lastLine: { centerS: card.line!.centerS, sigmaS: card.line!.sigmaS, at: card.line!.at } }, NOW + 3_600_000)
    expect(community.saveRaceCard).not.toHaveBeenCalled()
  })
})

describe('a line that follows what it’s worked out from', () => {
  // as intervals.icu's sync stores them: its type as the sport, and the group it says
  const synced = (id: string, startedAt: number, sport: string, npW: number | null = null): OtherActivity => ({ id, startedAt, sport, subSport: null, name: id, movingS: 3600, elapsedS: 3600, distanceM: 35_000, climbM: 100, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group: groupOfIntervalsType(sport), externalId: id.replace('icu-', ''), npW })
  const anchored = (card: RaceCard, anchor: RaceCard): RaceEntry => ({ ...entry(card), lastLine: { centerS: anchor.line!.centerS, sigmaS: anchor.line!.sigmaS, at: anchor.line!.at } })

  it('changes with a ride (CrankHog’s, outdoors or another trainer’s), the FTP, the weight, the bike and the day, and nothing else', async () => {
    const at = NOW + 3_600_000
    const base = await lineFeed(race, at)
    // a run and a simulated ride change nothing
    await db().activities.put(synced('icu-run', NOW - DAY, 'Run'))
    await db().rides.put({ id: 'sim', startedAt: NOW - DAY, simulated: true, mmp: [] } as unknown as RideSummary)
    expect(await lineFeed(race, at)).toEqual(base)
    const steps: [string, () => Promise<unknown>][] = [
      ['an outdoor ride', () => db().activities.put(synced('icu-road', NOW - 3 * DAY, 'Ride', 210))],
      ['a CrankHog ride', () => db().rides.put({ id: 'r1', startedAt: NOW - 2 * DAY, simulated: false, mmp: [] } as unknown as RideSummary)],
      ['another app’s trainer ride', () => db().activities.put(synced('icu-zwift', NOW - DAY, 'VirtualRide', 230))],
      ['intervals.icu’s power for a ride', () => db().activities.put(synced('icu-road', NOW - 3 * DAY, 'Ride', 215))],
      ['an FTP', () => db().ftpHistory.add({ date: NOW, ftpW: 256, source: 'manual' })],
      ['a weight', () => db().profile.add({ from: NOW + 60_000, weightKg: 74 })],
      ['the bike', async () => settingsStore.setState({ trainer: { ...settingsStore.getState().trainer, bikeKg: 7.2 } })],
    ]
    let last = base
    for (const [what, step] of steps) {
      await step()
      const next = await lineFeed(race, at)
      expect(next, what).not.toBe(last)
      last = next
    }
    // the race-day heat, and a new UTC day (power leaving the 90 days, the race coming closer)
    expect(await lineFeed({ ...race, info: { ...race.info, weather: { highC: 31 } } as typeof race.info }, at)).not.toBe(last)
    expect(await lineFeed(race, at + DAY)).not.toBe(last)
    // the same data makes the same fingerprint
    expect(await lineFeed(race, at)).toBe(last)
  })

  it('moves mid-week when the FTP or the weight changes, with no ride, and holds when nothing has', async () => {
    const first = (await publishRaceCard(race, entry(null), NOW))!
    expect(first.fed).toBeDefined()
    vi.mocked(community.saveRaceCard).mockClear()
    // nothing changed: nothing goes up
    await publishRaceCard(race, anchored(first, first), NOW + 3_600_000)
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    // a higher FTP: the line follows the model at once, inside the week's band around the first line (the anchor)
    await db().ftpHistory.add({ date: NOW + 3_600_000, ftpW: 256, source: 'manual' })
    const later = NOW + 2 * 3_600_000
    const faster = (await publishRaceCard(race, anchored(first, first), later))!
    const model = (await myPrediction(race, later))!
    expect(faster.line!.centerS).toBe(Math.max(Math.round(model.prediction.seconds), Math.ceil(first.line!.centerS * (1 - RETAKE_MOVE))))
    expect(faster.line!.centerS).toBeLessThan(first.line!.centerS - 10)
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
    expect(community.retuneRaceLine).not.toHaveBeenCalled()
    // a few kilos heavier a minute on: it waits out the five minutes after the last move, then slows the line again
    vi.mocked(community.saveRaceCard).mockClear()
    await db().profile.add({ from: later + 60_000, weightKg: 80 })
    expect((await publishRaceCard(race, anchored(faster, first), later + 2 * 60_000))!.line!.centerS).toBe(faster.line!.centerS)
    const heavier = (await publishRaceCard(race, anchored(faster, first), later + LAG_HOLD_MS + 60_000))!
    expect(heavier.line!.centerS).toBeGreaterThan(faster.line!.centerS + 10)
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
  })

  it('puts nothing up for a change that hardly moves the model, so crew-mates never see a ride that didn’t move it', async () => {
    const first = (await publishRaceCard(race, entry(null), NOW))!
    vi.mocked(community.saveRaceCard).mockClear()
    // an easy CrankHog ride: nothing in the model changes, so the line and what it was worked out from stay as they are
    await db().rides.put({ id: 'easy', startedAt: NOW + 3_600_000, simulated: false, mmp: [{ durationS: 1200, watts: 150 }] } as unknown as RideSummary)
    const noted = (await publishRaceCard(race, anchored(first, first), NOW + 2 * 3_600_000))!
    expect(noted.line).toEqual(first.line)
    expect(noted.fed).toBe(first.fed)
    // the training word may go up (it always has), never what the line was worked out from
    for (const [, sent] of vi.mocked(community.saveRaceCard).mock.calls) expect(sent.fed).toBe(first.fed)
    // the next sync doesn't work it out again; a real change after it still moves the line
    await db().ftpHistory.add({ date: NOW + 3 * 3_600_000, ftpW: 256, source: 'manual' })
    const moved = (await publishRaceCard(race, anchored(noted, first), NOW + 4 * 3_600_000))!
    expect(moved.line!.centerS).toBeLessThan(first.line!.centerS - 10)
    expect(moved.fed).not.toBe(first.fed)
  })

  it('moves the line when a device with AI can’t get this week’s take from its coach', async () => {
    // set this week without a take (a device without AI), so a device with AI owes the week's take
    const first = (await publishRaceCard(race, entry(null), NOW))!
    expect(first.coach).toBeNull()
    vi.mocked(community.saveRaceCard).mockClear()
    ai.ready = true
    expect(takeDue(first, NOW + 2 * 3_600_000)).toBe(true)
    // the coach's call fails (and waits a day): the FTP change still moves the line
    await db().ftpHistory.add({ date: NOW + 3_600_000, ftpW: 256, source: 'manual' })
    const moved = (await publishRaceCard(race, anchored(first, first), NOW + 2 * 3_600_000))!
    expect(moved.coach).toBeNull()
    expect(moved.line!.centerS).toBeLessThan(first.line!.centerS - 10)
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
  })
})

describe('the rider’s own numbers', () => {
  it('ride the prediction with the FTP, weight and effort the rider set', async () => {
    const before = (await myPrediction(race, NOW))!
    expect(before.effort.from).toBe('usual')
    expect(before.ftp.usedW).toBe(250)
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, ftpW: 300, weightKg: 70, effortPct: { 'tri-olympic': 80 } } } })
    const after = (await myPrediction(race, NOW))!
    expect(after.ftp).toMatchObject({ setW: 250, autoW: 250, usedW: 300 })
    expect(after.rider).toMatchObject({ weightKg: 70, autoWeightKg: 75 })
    expect(after.effort.from).toBe('own')
    expect(after.prediction.intensity).toBeCloseTo(0.8, 2)
    expect(after.prediction.seconds).toBeLessThan(before.prediction.seconds)
  })

  it('set the line again at once, at any distance, when the rider sets one', async () => {
    const card = modelTwoCard(3000, 'none', NOW - 2 * DAY)
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, ftpW: 300 } } })
    await publishRaceCard(race, entry(card), NOW)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    const set = vi.mocked(community.retuneRaceLine).mock.calls[0]![1]
    expect(set.tuned).not.toBe('none')
    expect(set.line!.centerS).toBe((await myPrediction(race, NOW))!.prediction.seconds)
  })
})

describe('a line at past race pace', () => {
  const flatRide = () => {
    const out: { distance: number; altitude: number }[] = []
    for (let i = 0; i <= 3800; i++) out.push({ distance: i * 10.5, altitude: 50 })
    return out
  }
  const withPace = () =>
    settingsStore.setState({
      community: {
        ...settingsStore.getState().community,
        pastRaces: [{ id: 'added-o', name: 'Old Olympic', on: dateKey(NOW - 60 * DAY), kind: 'tri-olympic', distanceM: 40_000, climbM: 0, splitS: 3900 }],
        prediction: { ...NO_INPUTS, basis: 'pace' },
      },
    })

  it('stays on the model until a past race’s ride is read, then rides the course at its pace by grade', async () => {
    withPace()
    const before = (await myPrediction(race, NOW))!
    expect(before.pace.chosen).toBe(true)
    expect(before.pace.result).toBeNull()
    expect(before.prediction.seconds).toBe(before.pace.modelSeconds)
    await db().kv.put({ key: paceKey('added-o'), value: profileFromRecords(flatRide(), 'fit', NOW)! })
    const after = (await myPrediction(race, NOW))!
    expect(after.pace.result!.coverage).toBeGreaterThan(0.95)
    expect(after.prediction.seconds).toBe(after.pace.result!.seconds)
    // its own pace, moved by how the power the model says they'd hold now compares with what that race took
    expect(Math.abs(after.prediction.seconds / (40_000 / 10.5) - 1)).toBeLessThan(0.08)
    expect(after.pace.result!.trusted).toBe(true)
    // a percent faster when asked
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, basis: 'pace', pacePct: 2 } } })
    const quicker = (await myPrediction(race, NOW))!
    expect(quicker.prediction.seconds / after.prediction.seconds).toBeCloseTo(1 / 1.02, 2)
  })

  it('rides at one race’s pace when the rider picks it, and at all of them otherwise', async () => {
    const ride = (mps: number) => profileFromRecords(Array.from({ length: 3801 }, (_, i) => ({ distance: i * mps, altitude: 50 })), 'fit', NOW)!
    settingsStore.setState({
      community: {
        ...settingsStore.getState().community,
        pastRaces: [
          { id: 'added-a', name: 'Fast one', on: dateKey(NOW - 30 * DAY), kind: 'tri-olympic', distanceM: 40_000, climbM: 0, splitS: 3600 },
          { id: 'added-b', name: 'Slow one', on: dateKey(NOW - 200 * DAY), kind: 'tri-olympic', distanceM: 40_000, climbM: 0, splitS: 4200 },
        ],
        prediction: { ...NO_INPUTS },
      },
    })
    await db().kv.bulkPut([
      { key: paceKey('added-a'), value: ride(11) },
      { key: paceKey('added-b'), value: ride(9) },
    ])
    const all = (await myPrediction(race, NOW))!
    expect(all.pace.chosen).toBe(true)
    expect(all.pace.result!.picked).toBe(false)
    expect(all.pace.result!.from.sort()).toEqual(['added-a', 'added-b'])
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, paceFrom: 'added-b' } } })
    const slow = (await myPrediction(race, NOW))!
    expect(slow.pace.result!.picked).toBe(true)
    expect(slow.pace.result!.from).toEqual(['added-b'])
    expect(slow.prediction.seconds).toBeGreaterThan(all.prediction.seconds)
    // a picked race whose ride isn't read: all of them instead
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, paceFrom: 'gone' } } })
    expect((await myPrediction(race, NOW))!.pace.result!.picked).toBe(false)
  })

  it('rides on the model, by default on race pace, until a ride is read', async () => {
    expect(DEFAULT_SETTINGS.community.prediction.basis).toBe('pace')
    const p = (await myPrediction(race, NOW))!
    expect(p.pace.chosen).toBe(true)
    expect(p.pace.result).toBeNull()
    expect(p.prediction.seconds).toBe(p.pace.modelSeconds)
  })

  it('holds a pace far from the model’s (a ride misread) at a fifth faster, never jumping to the model’s', async () => {
    withPace()
    await db().kv.put({ key: paceKey('added-o'), value: profileFromRecords(Array.from({ length: 2001 }, (_, i) => ({ distance: i * 22, altitude: 50 })), 'fit', NOW)! })
    const p = (await myPrediction(race, NOW))!
    expect(p.pace.result!.trusted).toBe(false)
    expect(p.pace.result!.seconds).toBeLessThan(p.pace.modelSeconds * 0.8)
    expect(p.prediction.seconds).toBeCloseTo(p.pace.modelSeconds * 0.8, 3)
    expect(p.pace.result!.usedS).toBe(p.prediction.seconds)
  })

  it('puts the stops the races made back on top of the pace, and paces the ride for its moving time', async () => {
    withPace()
    const summary = profileFromRecords(flatRide(), 'fit', NOW)!
    await db().kv.put({ key: paceKey('added-o'), value: summary })
    const p = (await myPrediction(race, NOW))!
    const r = p.pace.result!
    // the race took 3,900 s from start to finish, 3,800 s of them moving
    expect(summary.movingS).toBe(3800)
    expect(r.stops).toBeCloseTo(3900 / 3800 - 1, 6)
    expect(r.seconds).toBeCloseTo(r.movingS * (1 + r.stops), 3)
    expect(p.prediction.seconds).toBeCloseTo(r.usedS, 3)
    // the power is what that much moving takes, nothing more for the stops
    const noStops = { ...settingsStore.getState().community.pastRaces[0]!, splitS: 3800 }
    settingsStore.setState({ community: { ...settingsStore.getState().community, pastRaces: [noStops] } })
    const q = (await myPrediction(race, NOW))!
    expect(q.pace.result!.stops).toBe(0)
    expect(q.prediction.seconds).toBeLessThan(p.prediction.seconds)
  })

  /** A line set on the device that read the race's ride (the Mac), then this device before the summary syncs to it. */
  const setOnTheMac = async () => {
    withPace()
    await db().kv.put({ key: paceKey('added-o'), value: profileFromRecords(flatRide(), 'fit', NOW)! })
    const card = (await publishRaceCard(race, entry(null), NOW))!
    expect(card.paces).toBe(1)
    expect(card.tunedBase).toBeTruthy()
    await db().kv.delete(paceKey('added-o'))
    vi.mocked(community.retuneRaceLine).mockClear()
    vi.mocked(community.saveRaceCard).mockClear()
    return { ...entry(card), lastLine: { centerS: card.line!.centerS, sigmaS: card.line!.sigmaS, at: card.line!.at } }
  }

  it('leaves a line set from more ride summaries than this device has to the device that has them, for a while', async () => {
    const mine = await setOnTheMac()
    const kept = await publishRaceCard(race, mine, NOW + 3_600_000)
    expect(kept).toBe(mine.card)
    expect(community.retuneRaceLine).not.toHaveBeenCalled()
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    // a summary that never comes can't freeze the line: a day after it was set, this device sets its own
    await publishRaceCard(race, mine, NOW + PACES_WAIT_MS + 60_000)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
  })

  it('never holds the rider’s own choice: the model instead of race pace, or a race turned off', async () => {
    const mine = await setOnTheMac()
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, basis: 'model' } } })
    const model = await publishRaceCard(race, mine, NOW + 3_600_000)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    expect(model!.paces).toBeUndefined()
    vi.mocked(community.retuneRaceLine).mockClear()
    withPace()
    settingsStore.setState({ community: { ...settingsStore.getState().community, pastRacesOff: ['added-o'] } })
    await publishRaceCard(race, mine, NOW + 3_600_000)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
  })

  it('counts a turned-off race’s summary, so turning a race off never looks like one still syncing', async () => {
    withPace()
    await db().kv.put({ key: paceKey('added-o'), value: profileFromRecords(flatRide(), 'fit', NOW)! })
    const tuned = await myTuning(NOW)
    const on = await paceSignature(tuned)
    settingsStore.setState({ community: { ...settingsStore.getState().community, pastRacesOff: ['added-o'] } })
    const off = await paceSignature(await myTuning(NOW))
    expect(on.count).toBe(1)
    expect(off.count).toBe(1)
    expect(on.sig).not.toBe('')
    expect(off.sig).toBe('')
  })

  it('sets the line again at once when a race’s ride is read', async () => {
    withPace()
    const first = (await publishRaceCard(race, entry(null), NOW))!
    vi.mocked(community.retuneRaceLine).mockClear()
    await db().kv.put({ key: paceKey('added-o'), value: profileFromRecords(flatRide(), 'fit', NOW)! })
    await publishRaceCard(race, { ...entry(first), lastLine: { centerS: first.line!.centerS, sigmaS: first.line!.sigmaS, at: first.line!.at } }, NOW + 3_600_000)
    expect(community.retuneRaceLine).toHaveBeenCalledTimes(1)
    const set = vi.mocked(community.retuneRaceLine).mock.calls[0]![1]
    expect(set.tuned).not.toBe(first.tuned)
    expect(set.paces).toBe(1)
  })
})

describe('reading race rides in the background', () => {
  const triathlon = async (day: number, tag = '') => {
    const leg = (id: string, sport: string, group: 'swim' | 'ride' | 'run', startedAt: number, movingS: number, distanceM: number | null) =>
      db().activities.put({ id: id + tag, startedAt, sport, subSport: null, name: id, movingS, elapsedS: movingS, distanceM, climbM: 150, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group, externalId: (id + tag).replace('icu-', '') })
    await leg('icu-swim', 'OpenWaterSwim', 'swim', day, 2400, 1900)
    await leg('icu-bike', 'Ride', 'ride', day + 2_700_000, 10_000, 90_000)
    await leg('icu-run', 'Run', 'run', day + 2_700_000 + 10_000_000 + 300_000, 7200, 21_100)
  }
  beforeEach(() => {
    reads.ids = []
    reads.fail = null
    reads.failOn = null
  })

  it('reads a found race’s ride once, and leaves one intervals.icu wouldn’t give for a week', async () => {
    await triathlon(NOW - 40 * DAY)
    expect(await readRacePaces(NOW)).toBe(1)
    expect(reads.ids).toEqual(['icu-bike'])
    // read: not asked for again
    expect(await readRacePaces(NOW + DAY)).toBe(0)
    expect(reads.ids).toEqual(['icu-bike'])
    await db().kv.delete(paceKey('icu-bike'))
    reads.fail = 'refuse'
    expect(await readRacePaces(NOW + 2 * DAY)).toBe(0)
    expect(reads.ids).toEqual(['icu-bike', 'icu-bike'])
    // refused: left alone for a week, then tried again
    await readRacePaces(NOW + 5 * DAY)
    expect(reads.ids).toHaveLength(2)
    await readRacePaces(NOW + 10 * DAY)
    expect(reads.ids).toHaveLength(3)
  })

  it('leaves a ride that failed some other way six hours, and goes on to the next race', async () => {
    await triathlon(NOW - 40 * DAY)
    await triathlon(NOW - 80 * DAY, '-old')
    reads.fail = 'failed'
    reads.failOn = 'icu-bike'
    // the newest one fails (intervals.icu failing on that ride): the older one is still read
    expect(await readRacePaces(NOW)).toBe(1)
    expect(reads.ids.sort()).toEqual(['icu-bike', 'icu-bike-old'])
    reads.fail = null
    await readRacePaces(NOW + 3_600_000)
    expect(reads.ids).toHaveLength(2)
    expect(await readRacePaces(NOW + 7 * 3_600_000)).toBe(1)
    expect(reads.ids).toHaveLength(3)
  })

  it('asks again next sync after a hiccup, rather than waiting a week', async () => {
    await triathlon(NOW - 40 * DAY)
    reads.fail = 'network'
    expect(await readRacePaces(NOW)).toBe(0)
    reads.fail = null
    expect(await readRacePaces(NOW + 60_000)).toBe(1)
    expect(reads.ids).toEqual(['icu-bike', 'icu-bike'])
  })

  it('puts up no line in the pass that read a ride, so its summary reaches the account first', async () => {
    await triathlon(NOW - 40 * DAY)
    vi.mocked(community.crewRace).mockResolvedValue(race)
    vi.mocked(community.raceEntries).mockResolvedValue([entry(null)])
    await publishCrewRaces('me', ['c1'], NOW)
    expect(reads.ids).toEqual(['icu-bike'])
    expect(community.saveRaceCard).not.toHaveBeenCalled()
    // the next pass has nothing new to read: the line goes up
    await publishCrewRaces('me', ['c1'], NOW + 60_000)
    expect(community.saveRaceCard).toHaveBeenCalledTimes(1)
  })

  it('leaves alone a race the rider turned off', async () => {
    await triathlon(NOW - 40 * DAY)
    settingsStore.setState({ community: { ...settingsStore.getState().community, pastRacesOff: ['icu-bike'] } })
    expect(await readRacePaces(NOW)).toBe(0)
    expect(reads.ids).toEqual([])
  })
})

describe('past races on this device', () => {
  it('finds a race bike imported as a FIT file between a swim and a run synced from intervals.icu', async () => {
    const day = NOW - 60 * DAY
    const leg = (id: string, sport: string, group: 'swim' | 'run', startedAt: number, movingS: number) =>
      db().activities.put({ id, startedAt, sport, subSport: null, name: id, movingS, distanceM: null, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group, externalId: id })
    await leg('icu-swim', 'OpenWaterSwim', 'swim', day, 2400)
    await leg('icu-run', 'Run', 'run', day + 2_700_000 + 10_186_000 + 300_000, 7200)
    await db().rides.put({ id: 'ride-fit', name: 'Race bike', startedAt: day + 2_700_000, endedAt: day + 2_700_000 + 10_186_000, elapsedS: 10_186, movingS: 10_080, distanceM: 90_100, elevationGainM: 158, simulated: false, imported: { fileName: 'race.fit' }, mmp: [] } as unknown as RideSummary)
    expect(await myPastRaces(NOW)).toEqual([expect.objectContaining({ id: 'ride-fit', from: 'found', kind: 'tri-70.3', climbM: 158, splitS: 10_186 })])
  })
})

describe('what a crew race line weighs against the rider’s own FTP', () => {
  const outdoor = (id: string, at: number, eftpW: number | null): OtherActivity => ({
    id,
    startedAt: at,
    sport: 'Ride',
    subSport: null,
    name: 'Morning ride',
    movingS: 7200,
    distanceM: 60_000,
    avgHr: 140,
    maxHr: 170,
    hrLoad: null,
    trainingEffect: null,
    garminLoad: null,
    device: null,
    source: 'intervals',
    group: 'ride',
    icuLoad: 110,
    externalId: id,
    climbM: 640,
    avgW: 190,
    npW: 215,
    eftpW,
    indoor: false,
  })

  beforeEach(async () => {
    await db().delete()
    await db().open()
    forgetRidersAtRaces()
  })

  it('takes the FTP the outdoor rides the rider rated show, and leaves out one they turned off', async () => {
    await db().profile.add({ from: NOW - 300 * DAY, weightKg: 80 })
    // no power meter on these: their power is worked out from speed and climbing
    const noMeter = (id: string, daysAgo: number) => ({ ...outdoor(id, NOW - daysAgo * DAY, null), avgW: null, npW: null })
    await db().activities.bulkPut([noMeter('icu-a', 10), noMeter('icu-b', 20), noMeter('icu-c', 30)])
    // nothing rated (and no threshold heart rate): the rides say nothing yet
    expect(await estimatedFtpAt(NOW, 250)).toBeNull()
    const rides = await myOutdoorRides(NOW - 90 * DAY, NOW)
    expect(rides.map((r) => r.id)).toEqual(['icu-a', 'icu-b', 'icu-c'])
    expect(rides.every((r) => !r.measured && r.powerW! > 100 && r.ftpW === null)).toBe(true)
    settingsStore.setState({ community: { ...settingsStore.getState().community, prediction: { ...NO_INPUTS, rides: { 'icu-a': { hardness: 'hard' }, 'icu-b': { hardness: 'hard' }, 'icu-c': { hardness: 'all-out', off: true } } } } })
    const rated = await myOutdoorRides(NOW - 90 * DAY, NOW)
    expect(rated.find((r) => r.id === 'icu-c')!.ftpW).toBeNull()
    const shows = rated.find((r) => r.id === 'icu-a')!.ftpW!
    expect(await estimateAt(NOW, 250)).toEqual({ w: Math.round(shows), from: 'rides' })
    // under 85 % of a higher set FTP, they don't count
    expect(await estimatedFtpAt(NOW, Math.ceil(shows / 0.8))).toBeNull()
  })

  it('takes intervals.icu’s eFTP from the newest ride synced from there, from 85 % of the set FTP', async () => {
    await db().activities.bulkPut([outdoor('icu-1', NOW - 20 * DAY, 262), outdoor('icu-2', NOW - 3 * DAY, 268), outdoor('icu-3', NOW - 2 * DAY, null)])
    expect(await estimatedFtpAt(NOW, 250)).toBe(268)
    expect(await estimatedFtpAt(NOW, 315)).toBe(268)
    // under 85 % of the FTP set: how little hard riding there's been, not what they can do
    expect(await estimatedFtpAt(NOW, 330)).toBeNull()
    // as of a past race: only what was known then
    expect(await estimatedFtpAt(NOW - 10 * DAY, 250)).toBe(262)
  })

  it('takes the higher of it and CrankHog’s own best efforts, never a simulated ride’s', async () => {
    await db().activities.put(outdoor('icu-1', NOW - 3 * DAY, 268))
    await db().rides.put({ id: 'r1', startedAt: NOW - 5 * DAY, simulated: false, mmp: [{ durationS: 1200, watts: 290 }] } as unknown as RideSummary)
    await db().rides.put({ id: 'sim', startedAt: NOW - DAY, simulated: true, mmp: [{ durationS: 1200, watts: 500 }] } as unknown as RideSummary)
    expect(await estimatedFtpAt(NOW, 250)).toBe(Math.round(0.95 * 290))
  })

  it('leaves a past race’s own day out of the FTP it’s graded with', async () => {
    // a found race: its bike leg synced from intervals.icu (eFTP as of it) and its FIT file in the history
    const bikeAt = NOW - 30 * DAY
    await db().activities.bulkPut([outdoor('icu-before', bikeAt - 10 * DAY, 262), outdoor('icu-race', bikeAt, 300)])
    await db().rides.put({ id: 'fit-race', startedAt: bikeAt, simulated: false, mmp: [{ durationS: 1200, watts: 330 }] } as unknown as RideSummary)
    expect(await estimatedFtpAt(bikeAt, 280)).toBe(Math.round(0.95 * 330))
    expect(await estimatedFtpAt(bikeAt, 280, { at: bikeAt })).toBe(262)
    // an added race, on its date wherever it was raced: Sydney's race morning is the evening before in UTC
    await db().activities.clear()
    await db().rides.clear()
    const day = '2026-11-01'
    const sydney = Date.UTC(2026, 10, 1) - 3 * 3_600_000
    await db().activities.bulkPut([outdoor('icu-before-2', sydney - 10 * DAY, 258), outdoor('icu-sydney', sydney, 305)])
    expect(await estimatedFtpAt(addedRaceAt(day), 280, { at: addedRaceAt(day), day })).toBe(258)
  })

  it('rides the line halfway between a set FTP and an eFTP well below it (285 set, 243 eFTP)', async () => {
    await db().ftpHistory.add({ date: NOW - 90 * DAY, ftpW: 285, source: 'manual' })
    await db().profile.add({ from: NOW - 90 * DAY, weightKg: 75 } as never)
    await db().activities.put(outdoor('icu-1', NOW - 3 * DAY, 243))
    expect(await riderAt(NOW)).toMatchObject({ setW: 285, estimatedW: 243, rider: { ftpW: 264 } })
  })
})
