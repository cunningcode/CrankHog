import { describe, expect, it } from 'vitest'
import type { PmcRow } from '../metrics/pmc'
import { boundTake, CARD_WEEKS, CHART_WEEKS, clipNote, earlierWeeks, followDue, LAG_HOLD_MS, LINE_MODEL, LIVE_MIN_MOVE_S, lineDue, lineMove, lineNews, retuneDue, lineOf, nextRaceCard, previousLine, readRaceCard, RETAKE_MOVE, SPREAD_MAX, SPREAD_MIN, SPREAD_MOVE, takeDue, trainingStatus, WEEKLY_MOVE, withEarlierWeeks, type CoachTake, type RaceCard } from './card'
import { linesByWeek } from './road'
import { addDays, dateKeyToMs } from '../workout/schedule'
import { courseRoute, readCourse, shareCourse } from './course'
import { cleanInfo, hasHeights, infoHasBlockedWords, raceWebsite, readInfo, websiteHost } from './info'
import { syntheticPoints } from '../routes/synthetic'

const pmc = (ctls: number[], atl = (c: number) => c, tsb = 0): PmcRow[] => ctls.map((ctl, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, tss: 50, ctl, atl: atl(ctl), tsb }))

describe('trainingStatus', () => {
  it('says building when fitness climbs, behind when it falls', () => {
    expect(trainingStatus(pmc(Array.from({ length: 30 }, (_, i) => 40 + i * 0.6)), 60)).toBe('building')
    expect(trainingStatus(pmc(Array.from({ length: 30 }, (_, i) => 60 - i * 0.4)), 60)).toBe('behind')
    expect(trainingStatus(pmc(Array.from({ length: 30 }, () => 55)), 60)).toBe('on-track')
  })

  it('says fresh in race week with positive form, raced after it', () => {
    expect(trainingStatus(pmc(Array.from({ length: 30 }, () => 55), (c) => c, 5), 2)).toBe('fresh')
    expect(trainingStatus(pmc([50]), -1)).toBe('raced')
    expect(trainingStatus([], 30)).toBeNull()
  })
})

describe('nextRaceCard', () => {
  const take: CoachTake = { shiftPct: 2, spread: 1.2, note: 'Long rides fading.', coachName: 'Coach', coachId: 'sergeant', at: 1 }
  /** Noon on a day, so the day is the same in any time zone the tests run in. */
  const on = (day: string, basis = 'race') => ({ today: day, now: dateKeyToMs(day) + 12 * 3_600_000, basis })
  const model = (seconds: number) => ({ seconds, sigmaS: 500 })

  it('moves the model by the coach’s take and keeps the week’s value', () => {
    const c = nextRaceCard(null, model(10_000), 'building', take, on('2026-12-09'))
    expect(c.line).toEqual({ centerS: 10_200, sigmaS: 600, note: 'Long rides fading.', coachName: 'Coach', coachId: 'sergeant', at: on('2026-12-09').now, prevS: null })
    expect(c.weeks).toEqual([{ week: '2026-12-07', s: 10_200 }])
    expect(lineMove(c)).toBeNull()
  })

  it('holds the line all week, whatever the model says, and moves it on Monday', () => {
    const tue = nextRaceCard(null, model(10_000), 'building', null, on('2026-12-01'))
    expect(lineDue(tue, on('2026-12-03').now, 'race')).toBe(false)
    const thu = nextRaceCard(tue, model(9_800), 'on-track', null, on('2026-12-03'))
    expect(thu.line!.centerS).toBe(10_000)
    expect(thu.status).toBe('on-track')
    expect(lineDue(thu, on('2026-12-07').now, 'race')).toBe(true)
    const mon = nextRaceCard(thu, model(9_870), 'on-track', null, on('2026-12-07'))
    expect(mon.line).toEqual(expect.objectContaining({ centerS: 9_870, prevS: 10_000 }))
    expect(lineMove(mon)).toBe(-130)
    expect(previousLine('u1', mon)).toEqual({ userId: 'u1', centerS: 10_000, sigmaS: 500 })
    expect(mon.weeks.map((w) => w.week)).toEqual(['2026-11-30', '2026-12-07'])
  })

  it('sets again at once, inside the week’s band, a line an older model set, and says which model set it', () => {
    const tue = nextRaceCard(null, model(10_000), null, null, on('2026-12-08'))
    expect(tue.model).toBe(LINE_MODEL)
    expect(lineDue(tue, on('2026-12-09').now, 'race')).toBe(false)
    // a card from before the model was written down counts as model 1
    const old = readRaceCard({ ...tue, model: undefined })!
    expect(old.model).toBe(1)
    expect(lineDue(old, on('2026-12-09').now, 'race')).toBe(true)
    const wed = nextRaceCard(old, model(11_700), null, null, on('2026-12-09'))
    expect(wed.line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
    expect(wed.model).toBe(LINE_MODEL)
    // a newer model's line is never set again by this one
    expect(lineDue({ ...wed, model: LINE_MODEL + 1 }, on('2026-12-10').now, 'race')).toBe(false)
  })

  it('sets a fresh line at once when the race changes', () => {
    const c = nextRaceCard(null, model(10_000), null, null, on('2026-12-08'))
    expect(lineDue(c, on('2026-12-09').now, 'new course')).toBe(true)
    expect(nextRaceCard(c, model(11_000), null, null, on('2026-12-09', 'new course')).line!.centerS).toBe(11_000)
  })

  it('keeps the coach inside their bounds', () => {
    expect(boundTake({ shiftPct: 40, spread: 9 })).toEqual({ shiftPct: 5, spread: 1.5 })
    expect(boundTake({ shiftPct: Number.NaN, spread: 0 })).toEqual({ shiftPct: 0, spread: 0.8 })
  })

  it('reads a card back, and makes a line from it', () => {
    const c = nextRaceCard(null, model(10_000), 'on-track', null, on('2026-12-09'))
    const back = readRaceCard(JSON.parse(JSON.stringify(c)))
    expect(back).toEqual(c)
    expect(lineOf('u1', back)).toEqual({ userId: 'u1', centerS: 10_000, sigmaS: 500 })
    expect(readRaceCard({ v: 99 })).toBeNull()
    // no prediction on the same race (the FTP gone from this device): the line holds
    expect(nextRaceCard(c, null, null, null, on('2026-12-14')).line!.centerS).toBe(10_000)
    // no course any more (the race changed): no line, the history kept
    const none = nextRaceCard(c, null, null, null, on('2026-12-10', 'no course'))
    expect(none.line).toBeNull()
    expect(none.weeks).toEqual(c.weeks)
  })
})

describe('how far a line may move', () => {
  const on = (day: string, hour = 12) => ({ today: day, now: dateKeyToMs(day) + hour * 3_600_000, basis: 'race' })
  const model = (seconds: number) => ({ seconds, sigmaS: 500 })

  it('moves a tenth six days or more after it was set, a twentieth sooner, as the database does', () => {
    // set on a Tuesday: the next Monday is six days on
    const tue = nextRaceCard(null, model(10_000), null, null, on('2026-12-01'))
    expect(nextRaceCard(tue, model(12_000), null, null, on('2026-12-07')).line!.centerS).toBe(Math.floor(10_000 * (1 + WEEKLY_MOVE)))
    // set on a Wednesday: five days to Monday, so only the smaller move
    const wed = nextRaceCard(null, model(10_000), null, null, on('2026-12-02'))
    expect(nextRaceCard(wed, model(12_000), null, null, on('2026-12-07')).line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
    expect(nextRaceCard(wed, model(8_000), null, null, on('2026-12-07')).line!.centerS).toBe(Math.ceil(10_000 * (1 - RETAKE_MOVE)))
  })

  it('stays inside the bounds in whole seconds, however small the line', () => {
    const c = nextRaceCard(null, model(109), null, null, on('2026-12-01'))
    const next = nextRaceCard(c, model(200), null, null, on('2026-12-08')).line!.centerS
    expect(next).toBe(119)
    expect(Math.abs(next - 109)).toBeLessThanOrEqual(109 * 0.1)
  })

  it('holds the line to the database’s record of the last one, through a card with no line and leaving', () => {
    // the card has no line (left and joined again, or a week with no FTP), but the database kept 10,000 s from Thursday
    const last = { centerS: 10_000, sigmaS: 500, at: on('2026-12-03').now }
    const back = nextRaceCard(null, model(13_000), null, null, { ...on('2026-12-07'), last })
    expect(back.line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
    // a week on from it, the bigger move
    expect(nextRaceCard(null, model(13_000), null, null, { ...on('2026-12-10'), last }).line!.centerS).toBe(Math.floor(10_000 * (1 + WEEKLY_MOVE)))
  })

  it('holds every line in the week to the anchor, not the last line, so small moves never add up', () => {
    const anchor = { centerS: 10_000, sigmaS: 500, at: on('2026-12-07').now }
    const tue = nextRaceCard(null, model(12_000), null, null, { ...on('2026-12-08'), last: anchor, retake: false })
    expect(tue.line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
    // the next try the same week starts from the anchor again, not from Tuesday's line
    const wed = nextRaceCard({ ...tue, line: { ...tue.line!, at: 0 } }, model(13_000), null, null, { ...on('2026-12-09'), last: anchor })
    expect(wed.line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
  })

  it('keeps the spread within a quarter of the anchor’s in the week, and always 2 % to 16 % of the centre', () => {
    const anchor = { centerS: 10_000, sigmaS: 500, at: on('2026-12-07').now }
    const wide = nextRaceCard(null, { seconds: 10_000, sigmaS: 2_000 }, null, null, { ...on('2026-12-08'), last: anchor })
    expect(wide.line!.sigmaS).toBe(Math.round(500 * (1 + SPREAD_MOVE)))
    // six days on, only the share of the centre holds it
    const later = nextRaceCard(null, { seconds: 10_000, sigmaS: 2_000 }, null, null, { ...on('2026-12-14'), last: anchor })
    expect(later.line!.sigmaS).toBe(Math.round(later.line!.centerS * SPREAD_MAX))
    const first = nextRaceCard(null, { seconds: 10_000, sigmaS: 10 }, null, null, on('2026-12-08'))
    expect(first.line!.sigmaS).toBe(Math.round(10_000 * SPREAD_MIN))
  })

  it('keeps to the in-week band when told the database refused a week’s move', () => {
    const anchor = { centerS: 10_000, sigmaS: 500, at: on('2026-12-01').now }
    expect(nextRaceCard(null, model(12_000), null, null, { ...on('2026-12-07'), last: anchor }).line!.centerS).toBe(Math.floor(10_000 * (1 + WEEKLY_MOVE)))
    expect(nextRaceCard(null, model(12_000), null, null, { ...on('2026-12-07'), last: anchor, tight: true }).line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
  })

  it('puts up no line the database wouldn’t take, holding the last one', () => {
    const c = nextRaceCard(null, model(62), null, null, on('2026-12-01'))
    expect(nextRaceCard(null, model(40), null, null, on('2026-12-01')).line).toBeNull()
    // a tenth down from 62 s is under a minute: the 62 s line holds
    expect(nextRaceCard(c, model(40), null, null, on('2026-12-08')).line!.centerS).toBe(62)
  })
})

describe('the shared course', () => {
  it('thins a long course, keeps its ends, and leaves times behind', () => {
    const points = syntheticPoints({ segments: [{ kind: 'climb', lengthM: 100_000, gradePct: 1 }], spacingM: 5, speedKmh: 30 })
    const c = shareCourse('Big day', points)
    expect(c.pts.length / 3).toBeLessThanOrEqual(4000)
    expect(JSON.stringify(c)).not.toContain('"t"')
    const back = readCourse(JSON.parse(JSON.stringify(c)))!
    const route = courseRoute(back, 'x')
    expect(route.distanceM).toBeGreaterThan(99_000)
    expect(route.elevationGainM).toBeGreaterThan(900)
  })

  it('refuses what isn’t a course', () => {
    expect(readCourse({ v: 1, pts: [1, 2] })).toBeNull()
    expect(readCourse({ v: 1, pts: [100, 0, 0, 1, 1, 1] })).toBeNull()
    expect(readCourse('nope')).toBeNull()
  })
})

describe('race facts', () => {
  it('keeps what’s in shape and drops the rest', () => {
    const i = readInfo({
      location: 'Dallas, TX',
      startTime: '07:00',
      swim: { distanceM: 1931, venue: 'Lake', wetsuit: 'Legal under 76.1 °F' },
      bike: { distanceM: 90_123, terrain: 'Rolling', aidStationsKm: [50, 25, 25, -3, 'x'], cutoff: null },
      weather: { highC: 28.3, lowC: 17.2, waterC: 19, wind: null },
      notes: ['Two transitions', 42],
    })
    expect(i.bike?.aidStationsKm).toEqual([25, 50])
    expect(i.notes).toEqual(['Two transitions'])
    expect(i.startTime).toBe('07:00')
    expect(readInfo({ startTime: '25:00' }).startTime).toBeNull()
  })

  it('keeps the bike’s and run’s heights when they’re on the earth, and drops the rest', () => {
    const i = readInfo({ bike: { distanceM: 90_000, startElevM: 165.2, finishElevM: 165.2, gainM: 441.4 }, run: { distanceM: 21_100, startElevM: 99_999, gainM: -3 } })
    expect(i.bike).toEqual(expect.objectContaining({ startElevM: 165.2, finishElevM: 165.2, gainM: 441.4 }))
    expect(i.run).toEqual(expect.objectContaining({ startElevM: null, finishElevM: null, gainM: null }))
    expect(hasHeights(i.bike)).toBe(true)
    expect(hasHeights(i.run)).toBe(false)
  })

  it('keeps a race’s web page only as a plain https address', () => {
    expect(raceWebsite('ironman.com/races/im703-dallas')).toBe('https://ironman.com/races/im703-dallas')
    expect(raceWebsite('https://www.ironman.com/im703-dallas')).toBe('https://www.ironman.com/im703-dallas')
    for (const bad of ['http://ironman.com', 'javascript:alert(1)', 'https://user:pw@ironman.com', 'localhost', 'https://ironman', 'iron man.com', 7, null, `https://x.com/${'a'.repeat(300)}`]) expect(raceWebsite(bad)).toBeNull()
    expect(readInfo({ website: 'ironman.com' }).website).toBe('https://ironman.com/')
    expect(readInfo({ website: 'ftp://ironman.com' }).website).toBeNull()
    expect(websiteHost('https://www.ironman.com/im703-dallas')).toBe('ironman.com')
    expect(websiteHost('https://ironman.com:8443/x')).toBe('ironman.com:8443')
  })

  it('never keeps another kind of address, an IP address or a name from a home network', () => {
    for (const bad of [
      'data:text/html,<b>hi</b>',
      'file:///etc/passwd',
      'https://127.0.0.1/',
      'https://0x7f000001/',
      '2130706433',
      'https://127.1/',
      '192.168.1.1/admin',
      'https://169.254.169.254/latest',
      'printer.local',
      'https://router.lan/',
      'https://db.internal/',
      'https://[::1]/',
    ])
      expect([bad, raceWebsite(bad)]).toEqual([bad, null])
  })

  it('writes an address out the way the parser does, and checks its length as stored', () => {
    // a backslash or a doubled slash is the same address
    expect(raceWebsite('https:\\ironman.com\\race')).toBe('https://ironman.com/race')
    expect(raceWebsite('//ironman.com/race')).toBe('https://ironman.com/race')
    // a look-alike name in another script shows as its punycode
    const lookalike = raceWebsite('https://ironm\u0430n.com/')
    expect(lookalike).toMatch(/^https:\/\/xn--/)
    expect(websiteHost(lookalike!)).toMatch(/^xn--/)
    // 112 characters typed, over 600 once encoded
    expect(raceWebsite(`ironman.com/${'\u00e9'.repeat(100)}`)).toBeNull()
  })

  it('drops a website with a listed word on the way down, and refuses it going up', () => {
    // the listed words are ROT13 (core/community/filter.ts)
    const word = 'shpx'.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))
    const info = readInfo({ website: `https://${word}.com/race` })
    expect(info.website).toBe(`https://${word}.com/race`)
    expect(infoHasBlockedWords(info)).toBe(true)
    expect(cleanInfo(info).website).toBeNull()
    expect(cleanInfo(readInfo({ website: 'https://ironman.com/' })).website).toBe('https://ironman.com/')
  })

  it('checks and masks listed words', () => {
    const i = readInfo({ location: 'Somewhere', notes: ['A fine race'] })
    expect(infoHasBlockedWords(i)).toBe(false)
    expect(cleanInfo(i)).toEqual(i)
  })
})

describe('a line tuned again to the rider’s past races', () => {
  const on = (day: string) => ({ today: day, now: dateKeyToMs(day) + 12 * 3_600_000, basis: 'race' })
  const model = (seconds: number) => ({ seconds, sigmaS: 500 })

  it('is due when the races tuning it change, and for a card from before tuning, never for a card with no line or on another race', () => {
    const tue = nextRaceCard(null, model(10_000), null, null, { ...on('2026-12-08'), tuned: 'none' })
    expect(tue.tuned).toBe('none')
    expect(retuneDue(tue, 'race', 'none')).toBe(false)
    expect(retuneDue(tue, 'race', '1:abc')).toBe(true)
    expect(retuneDue({ ...tue, tuned: undefined }, 'race', 'none')).toBe(true)
    expect(retuneDue({ ...tue, line: null }, 'race', '1:abc')).toBe(false)
    expect(retuneDue(tue, 'new course', '1:abc')).toBe(false)
  })

  it('moves any distance at once and says so, the next ordinary move held to it', () => {
    const tue = nextRaceCard(null, model(10_000), null, null, { ...on('2026-12-08'), tuned: 'none', last: null })
    const wed = nextRaceCard(tue, { seconds: 12_500, sigmaS: 1_100 }, null, null, { ...on('2026-12-09'), tuned: '1:abc', retune: true, last: { centerS: 10_000, sigmaS: 500, at: tue.line!.at } })
    expect(wed.line).toEqual(expect.objectContaining({ centerS: 12_500, sigmaS: 1_100, retuned: true }))
    expect(wed.tuned).toBe('1:abc')
    expect(wed.rebuiltAt).toBe(on('2026-12-09').now)
    // the same week: no earlier line to have moved from, so no move to show
    expect(wed.line!.prevS).toBeNull()
    expect(lineMove(wed)).toBeNull()
    // read back as it went up
    expect(readRaceCard(JSON.parse(JSON.stringify(wed)))).toEqual(wed)
    const mon = nextRaceCard(wed, model(14_000), null, null, { ...on('2026-12-15'), tuned: '1:abc', last: { centerS: 12_500, sigmaS: 1_100, at: wed.line!.at } })
    expect(mon.line!.centerS).toBe(Math.floor(12_500 * (1 + WEEKLY_MOVE)))
    expect(mon.line!.retuned).toBeUndefined()
    expect(mon.tuned).toBe('1:abc')
    expect(mon.rebuiltAt).toBe(wed.rebuiltAt)
  })

  it('recalculates the weeks before it, so the chart shows the training rather than the correction', () => {
    // three Mondays of lines from the old model: 10:00 → 9:50 → 9:45 (in seconds × 1000 for the test's sake)
    let c = nextRaceCard(null, model(10_000), null, null, { ...on('2026-11-23'), tuned: 'none' })
    c = nextRaceCard(c, model(9_833), null, null, { ...on('2026-11-30'), tuned: 'none', last: { centerS: 10_000, sigmaS: 500, at: c.line!.at } })
    c = nextRaceCard(c, model(9_750), null, null, { ...on('2026-12-07'), tuned: 'none', last: { centerS: 9_833, sigmaS: 500, at: c.line!.at } })
    expect(c.weeks.map((w) => w.s)).toEqual([10_000, 9_833, 9_750])
    // a retune on the Wednesday: the model now says 11,700, and could ride two of the earlier Mondays again
    const history = { '2026-11-23': 12_000, '2026-11-30': null }
    const r = nextRaceCard(c, { seconds: 11_700, sigmaS: 900 }, null, null, { ...on('2026-12-09'), tuned: '1:abc', retune: true, history })
    // 23 Nov ridden again; 30 Nov couldn't be, so scaled as the line was (11,700 / 9,750); this week the new line
    expect(r.weeks).toEqual([
      { week: '2026-11-23', s: 12_000 },
      { week: '2026-11-30', s: Math.round(9_833 * (11_700 / 9_750)) },
      { week: '2026-12-07', s: 11_700 },
    ])
    // the move shown is from last week as it's recalculated, not from the old model's line
    expect(r.line!.prevS).toBe(Math.round(9_833 * (11_700 / 9_750)))
    expect(lineMove(r)).toBe(11_700 - Math.round(9_833 * (11_700 / 9_750)))
  })

  it('is news on the wire as a retune, with no move given, and an ordinary move as a move', () => {
    const c = nextRaceCard(null, model(10_000), null, null, { ...on('2026-11-30'), tuned: 'none' })
    const r = nextRaceCard(c, model(11_700), null, null, { ...on('2026-12-09'), tuned: '1:abc', retune: true, history: { '2026-11-30': 11_400 } })
    const week = 7 * 86_400_000
    expect(lineNews(r, on('2026-12-09').now, week)).toEqual({ retuned: true, toRaces: true, centerS: 11_700 })
    // a line only worked out again on the newer model, with no race of the rider's tuning it
    const none = nextRaceCard(c, model(11_700), null, null, { ...on('2026-12-09'), tuned: 'none', retune: true })
    expect(lineNews(none, on('2026-12-09').now, week)).toEqual({ retuned: true, toRaces: false, centerS: 11_700 })
    expect(lineNews(r, on('2026-12-20').now, week)).toBeNull()
    const mon = nextRaceCard(r, model(11_500), null, null, { ...on('2026-12-15'), tuned: '1:abc', last: { centerS: 11_700, sigmaS: 500, at: r.line!.at } })
    expect(lineNews(mon, on('2026-12-15').now, week)).toEqual({ retuned: false, centerS: 11_500, move: -200 })
  })

  it('keeps the coach’s note and spread but not their move when the rider turned that off', () => {
    const take: CoachTake = { shiftPct: 4, spread: 1.2, note: 'Saddle time.', coachName: 'Coach', coachId: 'sergeant', at: on('2026-12-09').now }
    const off = nextRaceCard(null, model(10_000), null, take, { ...on('2026-12-09'), noShift: true })
    expect(off.line!.centerS).toBe(10_000)
    expect(off.line!.note).toBe('Saddle time.')
    expect(off.line!.sigmaS).toBe(600)
    expect(off.coach!.shiftPct).toBe(0)
    // and a take kept from before, on a device without AI, moves it no more
    const kept = nextRaceCard({ ...off, coach: take }, model(10_000), null, null, { ...on('2026-12-15'), noShift: true })
    expect(kept.line!.centerS).toBe(10_000)
    expect(nextRaceCard(null, model(10_000), null, take, on('2026-12-09')).line!.centerS).toBe(10_400)
  })

  it('takes the coach’s take into the weeks it recalculates, as into the line', () => {
    const c = nextRaceCard(null, model(10_000), null, null, { ...on('2026-11-30'), tuned: 'none' })
    const take: CoachTake = { shiftPct: 2, spread: 1, note: null, coachName: null, coachId: null, at: on('2026-12-09').now }
    const r = nextRaceCard(c, model(11_000), null, take, { ...on('2026-12-09'), tuned: '1:abc', retune: true, history: { '2026-11-30': 11_500 } })
    expect(r.weeks).toEqual([
      { week: '2026-11-30', s: Math.round(11_500 * 1.02) },
      { week: '2026-12-07', s: 11_220 },
    ])
  })
})

describe('the weeks before a rider’s first line', () => {
  const on = (day: string) => ({ today: day, now: dateKeyToMs(day) + 12 * 3_600_000, basis: 'race' })
  const model = (seconds: number) => ({ seconds, sigmaS: 500 })
  const raceOn = '2027-02-14'

  it('asks for the chart’s weeks before a late joiner’s first line, a week early for the UTC weeks', () => {
    const c = nextRaceCard(null, model(10_000), null, null, on('2026-12-09'))
    const due = earlierWeeks(c, raceOn, '2026-12-09')!
    // the chart is the twelve weeks to this one (21 Sep to 7 Dec), and a week before it
    expect(due.from).toBe('2026-09-14')
    expect(due.weeks).toHaveLength(CHART_WEEKS)
    expect(due.weeks[0]).toBe('2026-09-14')
    expect(due.weeks.at(-1)).toBe('2026-11-30')
    // no line, nothing to fill
    expect(earlierWeeks({ ...c, line: null }, raceOn, '2026-12-09')).toBeNull()
  })

  it('fills them with the training then, the coach’s take as the line has it, and leaves the line as it was', () => {
    const take: CoachTake = { shiftPct: 2, spread: 1, note: null, coachName: null, coachId: null, at: on('2026-12-09').now }
    const c = nextRaceCard(null, model(10_000), null, take, on('2026-12-09'))
    const due = earlierWeeks(c, raceOn, '2026-12-09')!
    // fitter each week from 11,000; the first two weeks they had no FTP in CrankHog yet
    const history = Object.fromEntries(due.weeks.map((w, i) => [w, i < 2 ? null : 11_000 - i * 80]))
    const f = withEarlierWeeks(c, history, due.from)
    expect(f.weeks).toHaveLength(due.weeks.length - 2 + 1)
    expect(f.weeks[0]).toEqual({ week: '2026-09-28', s: Math.round((11_000 - 2 * 80) * 1.02) })
    expect(f.weeks.at(-1)).toEqual({ week: '2026-12-07', s: 10_200 })
    expect(f.line).toEqual(c.line)
    expect(lineMove(f)).toBeNull()
    expect(f.filledFrom).toBe('2026-09-14')
    // read back as it went up, and not asked for again, this week or next
    expect(readRaceCard(JSON.parse(JSON.stringify(f)))).toEqual(f)
    expect(earlierWeeks(f, raceOn, '2026-12-09')).toBeNull()
    const mon = nextRaceCard(f, model(9_900), null, null, { ...on('2026-12-14'), last: { centerS: 10_200, sigmaS: 500, at: f.line!.at } })
    expect(mon.filledFrom).toBe('2026-09-14')
    expect(earlierWeeks(mon, raceOn, '2026-12-14')).toBeNull()
    // the chart has a line in every week but the one before their first FTP
    const chart = Array.from({ length: CHART_WEEKS }, (_, i) => addDays('2026-09-21', i * 7))
    expect(linesByWeek(chart, f.weeks).map((s) => s !== null)).toEqual([false, ...Array<boolean>(CHART_WEEKS - 1).fill(true)])
  })

  it('fills only the weeks before a card’s first line, once, for a card from before this', () => {
    let c = nextRaceCard(null, model(10_000), null, null, on('2026-11-23'))
    c = nextRaceCard(c, model(9_900), null, null, { ...on('2026-11-30'), last: { centerS: 10_000, sigmaS: 500, at: c.line!.at } })
    const due = earlierWeeks(c, raceOn, '2026-12-02')!
    expect(due.weeks.at(-1)).toBe('2026-11-16')
    const f = withEarlierWeeks(c, Object.fromEntries([...due.weeks, '2026-11-23'].map((w) => [w, 10_500])), due.from)
    // the weeks it had stay as they were
    expect(f.weeks.filter((w) => w.week >= '2026-11-23')).toEqual(c.weeks)
    expect(f.weeks).toHaveLength(due.weeks.length + 2)
    // an older version wrote it back without saying it was filled: nothing left to fill
    const older: RaceCard = { ...f }
    delete older.filledFrom
    expect(earlierWeeks(older, raceOn, '2026-12-02')).toBeNull()
  })

  it('keeps no more weeks than the card holds', () => {
    const c = nextRaceCard(null, model(10_000), null, null, on('2026-12-09'))
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [addDays('2026-05-04', i * 7), 10_500]))
    expect(withEarlierWeeks(c, many, '2026-05-04').weeks).toHaveLength(CARD_WEEKS)
  })
})

describe('the coach’s take across devices', () => {
  const take: CoachTake = { shiftPct: -3, spread: 0.9, note: 'Long rides are back.', coachName: 'Coach', coachId: 'sergeant', at: 0 }
  const on = (day: string) => ({ today: day, now: dateKeyToMs(day) + 12 * 3_600_000, basis: 'race' })
  const model = { seconds: 10_000, sigmaS: 500 }

  it('keeps last week’s take when a device without AI moves the line', () => {
    const lastWeek = nextRaceCard(null, model, null, { ...take, at: on('2026-11-30').now }, on('2026-11-30'))
    const mon = nextRaceCard(lastWeek, model, null, null, on('2026-12-07'))
    expect(mon.line!.centerS).toBe(9_700)
    expect(mon.coach?.note).toBe('Long rides are back.')
  })

  it('lets a device with AI give this week’s take after one without set the line', () => {
    const iphone = nextRaceCard(null, model, null, null, on('2026-12-07'))
    expect(takeDue(iphone, on('2026-12-07').now)).toBe(true)
    const mac = nextRaceCard(iphone, model, null, { ...take, at: on('2026-12-07').now }, { ...on('2026-12-07'), retake: true })
    expect(mac.line).toEqual(expect.objectContaining({ centerS: 9_700, prevS: null, note: 'Long rides are back.' }))
    expect(mac.weeks).toEqual([{ week: '2026-12-07', s: 9_700 }])
    expect(takeDue(mac, on('2026-12-08').now)).toBe(false)
    // once the week has its take, another retake changes nothing
    expect(nextRaceCard(mac, model, null, { ...take, shiftPct: 4, at: on('2026-12-08').now }, { ...on('2026-12-08'), retake: true }).line!.centerS).toBe(9_700)
  })

  it('reads a take back cleaned and bounded, and cuts a long note at a word', () => {
    const card = readRaceCard({ v: 1, at: 1, line: null, weeks: [], status: null, basis: null, coach: { shiftPct: 30, spread: 1, note: 'x', coachName: 7, at: 2 } })
    expect(card!.coach).toEqual({ shiftPct: 5, spread: 1, note: 'x', coachName: null, coachId: null, at: 2 })
    expect(readRaceCard({ v: 1, at: 1, line: null, weeks: [], status: null, basis: null, coach: { note: 'no numbers' } })!.coach).toBeNull()
    const long = 'Steady miles all month and the long rides are finally sticking, so the under looks fair to me, though the heat on race day could still bite hard'
    expect(clipNote(long, 60)).toBe('Steady miles all month and the long rides are finally…')
  })
})

describe('how far a line moves', () => {
  const on = (day: string, basis = 'race') => ({ today: day, now: dateKeyToMs(day) + 12 * 3_600_000, basis })
  it('by a tenth at most a week on the same race, and freely when the race changes', () => {
    const first = nextRaceCard(null, { seconds: 10_000, sigmaS: 500 }, null, null, on('2026-11-30'))
    // a big FTP jump: the line comes down by a tenth this week, and the rest next week
    const jump = nextRaceCard(first, { seconds: 8_000, sigmaS: 500 }, null, null, on('2026-12-07'))
    expect(jump.line!.centerS).toBe(Math.round(10_000 * (1 - WEEKLY_MOVE)))
    // the race's course changed: a fresh line, wherever the model puts it
    expect(nextRaceCard(first, { seconds: 8_000, sigmaS: 500 }, null, null, on('2026-12-02', 'new course')).line!.centerS).toBe(8_000)
  })
})

describe('a line that follows what it’s worked out from', () => {
  const take: CoachTake = { shiftPct: 2, spread: 1, note: 'Long rides are back.', coachName: 'Coach', coachId: 'sergeant', at: 0 }
  const on = (day: string, hour = 12) => ({ today: day, now: dateKeyToMs(day) + hour * 3_600_000, basis: 'race' })
  const model = (seconds: number) => ({ seconds, sigmaS: 500 })
  /** Last week's line with the coach's take, and this Monday's line from it (no new take: a device without AI). */
  function monday() {
    const lastWeek = nextRaceCard(null, model(10_000), null, { ...take, at: on('2026-11-30').now }, on('2026-11-30'))
    return nextRaceCard(lastWeek, model(10_000), null, null, { ...on('2026-12-07'), fed: 'a' })
  }

  it('is due when what this device would work it out from differs, never when it’s the same', () => {
    const mon = monday()
    const later = on('2026-12-09').now
    expect(mon.fed).toBe('a')
    expect(followDue(mon, 'a', later)).toBe(false)
    // a new FTP, a weight, a ride, an FTP taken back: the fingerprint moves
    expect(followDue(mon, 'b', later)).toBe(true)
    // a card from before `fed` is worked out again once
    expect(followDue({ ...mon, fed: undefined }, 'a', later)).toBe(true)
    expect(followDue({ ...mon, line: null }, 'b', later)).toBe(false)
    expect(followDue(mon, null, later)).toBe(false)
  })

  it('leaves a line alone for five minutes after it was set, whichever device set it', () => {
    const set = monday()
    const setAt = set.line!.at
    // a device that hasn't synced what set it yet would only move it back
    expect(followDue(set, 'old', setAt + 60_000)).toBe(false)
    expect(followDue(set, 'old', setAt + LAG_HOLD_MS)).toBe(true)
    // a save of the training word alone since doesn't push the hold out
    expect(followDue({ ...set, at: setAt + 4 * 60_000, status: 'behind' }, 'old', setAt + LAG_HOLD_MS)).toBe(true)
  })

  it('follows the model mid-week with the week’s coach’s take, counting the move from last week’s line', () => {
    const mon = monday()
    expect(mon.line).toEqual(expect.objectContaining({ centerS: 10_200, prevS: 10_200 }))
    const wed = nextRaceCard(mon, model(9_800), 'on-track', null, { ...on('2026-12-09'), follow: true, fed: 'b' })
    // 9,800 s with the coach's +2 %, inside the week's band
    expect(wed.line).toEqual(expect.objectContaining({ centerS: 9_996, prevS: 10_200, note: 'Long rides are back.', at: on('2026-12-09').now }))
    expect(lineMove(wed)).toBe(-204)
    expect(wed.fed).toBe('b')
    expect(wed.coach?.note).toBe('Long rides are back.')
    expect(wed.weeks.at(-1)).toEqual({ week: '2026-12-07', s: 9_996 })
    // another change the same week still counts from last week's line
    const fri = nextRaceCard(wed, model(9_700), 'on-track', null, { ...on('2026-12-11'), follow: true, fed: 'c' })
    expect(fri.line).toEqual(expect.objectContaining({ centerS: 9_894, prevS: 10_200 }))
    expect(lineNews(fri, on('2026-12-11').now, 3_600_000)).toEqual({ retuned: false, centerS: 9_894, move: -306 })
    // next Monday's line moves from Sunday's
    const next = nextRaceCard(fri, model(9_700), 'on-track', null, on('2026-12-14'))
    expect(next.line!.prevS).toBe(9_894)
    expect(next.fed).toBe('c')
  })

  it('leaves the line, and what it was worked out from, as they are for a change that moves it by less than ten seconds', () => {
    const mon = monday()
    const tue = nextRaceCard(mon, model(10_000 - 5), 'building', null, { ...on('2026-12-08'), follow: true, fed: 'b' })
    expect(Math.abs(Math.round((10_000 - 5) * 1.02) - 10_200)).toBeLessThan(LIVE_MIN_MOVE_S)
    expect(tue.line).toEqual(mon.line)
    expect(tue.status).toBe('building')
    // crew-mates never see something changed without the line moving
    expect(tue.fed).toBe('a')
  })

  it('holds a change’s move to the week’s band around the anchor, a tenth once the anchor is six days old', () => {
    const anchor = { centerS: 10_000, sigmaS: 500, at: on('2026-12-07').now }
    const set = nextRaceCard(null, model(10_000), null, null, { ...on('2026-12-07'), last: anchor })
    const wed = nextRaceCard(set, model(12_000), null, null, { ...on('2026-12-09'), last: anchor, follow: true, fed: 'b' })
    expect(wed.line!.centerS).toBe(Math.floor(10_000 * (1 + RETAKE_MOVE)))
    const sun = nextRaceCard(set, model(12_000), null, null, { ...on('2026-12-13', 13), last: anchor, follow: true, fed: 'b' })
    expect(sun.line!.centerS).toBe(Math.floor(10_000 * (1 + WEEKLY_MOVE)))
  })

  it('reads back what a line was worked out from, and nothing more', () => {
    const card = nextRaceCard(null, model(10_000), null, null, { ...on('2026-12-07'), fed: '1a2b3c4d' })
    expect(readRaceCard(JSON.parse(JSON.stringify(card)))!.fed).toBe('1a2b3c4d')
    expect(readRaceCard({ ...card, fed: 7 })!.fed).toBeUndefined()
    // a card from a build that carried when the newest change was: that's left behind
    expect(Object.keys(readRaceCard({ ...card, seen: 1_765_000_000_000 })!)).not.toContain('seen')
  })
})
