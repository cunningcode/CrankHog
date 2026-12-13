// Opt-in checks of the crew race, the book and the smack board
// (supabase/migrations/*_crew_races.sql) against a Supabase stack running on
// this machine, never the hosted project:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/crew-race.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { shareCourse } from '@core/crew-race/course'
import { nextRaceCard } from '@core/crew-race/card'
import { fastestOdds, h2hOdds, lineMenu, parlayOdds } from '@core/crew-race/odds'
import { syntheticPoints } from '@core/routes/synthetic'
import type { Leg, Line } from '@core/crew-race/types'
import { CloudApi, type CloudConfig } from './api'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

const sql = (query: string): string => execFileSync('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', query], { encoding: 'utf8' }).trim()

const memoryStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function codeFor(mail: string, email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = (await res.json()) as { messages?: { ID: string; Created: string }[] }
    const fresh = (list.messages ?? []).filter((m) => Date.parse(m.Created) >= after - 10_000)
    if (fresh[0]) {
      const msg = (await (await fetch(`${mail}/api/v1/message/${fresh[0].ID}`)).json()) as { Text?: string; HTML?: string }
      const code = /\b(\d{6})\b/.exec(`${msg.Text ?? ''} ${msg.HTML ?? ''}`)?.[1]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no code arrived for ${email}`)
}

describe.skipIf(!LIVE)('crew races, the book and the smack board, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `r${Date.now().toString(36)}`
  const who = ['a', 'b', 'c', 'd'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ada-${run}@crankhog.test`, b: `ben-${run}@crankhog.test`, c: `cat-${run}@crankhog.test`, d: `dan-${run}@crankhog.test` }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage(), d: memoryStorage() }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (w: Who, path: string) => fetch(`${cfg.url}/rest/v1/${path}`, { headers: { apikey: cfg.key, authorization: `Bearer ${token(w)}` } })
  const course = shareCourse('Hill loop', syntheticPoints({ segments: [{ kind: 'flat', lengthM: 20_000 }, { kind: 'climb', lengthM: 5_000, gradePct: 5 }], spacingM: 20 }))
  const today = () => new Date().toISOString().slice(0, 10)
  let crew = ''
  let race = ''

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, stores[w])
      const at = Date.now()
      await a.sendCode(emails[w])
      await a.verifyCode(emails[w], await codeFor(cfg.mail, emails[w], at))
      api[w] = a
      await a.community.saveProfile({ displayName: { a: 'Ada', b: 'Ben', c: 'Cat', d: 'Dan' }[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
    // Ada is friends with Ben and Cat; Ben and Cat aren't friends; Dan isn't in the crew
    for (const y of ['b', 'c'] as const) {
      await api.a.community.addFriend(emails[y])
      await api[y].community.addFriend(emails.a)
    }
    crew = await api.a.community.createCrew('Race crew')
    for (const y of ['b', 'c'] as const) {
      await api.a.community.inviteToCrew(crew, uid[y])
      await api[y].community.answerCrew(crew, true)
    }
  }, 90_000)

  it('sets a race only for whoever runs the crew, and shows it only to the crew', async () => {
    const patch = { name: 'Hogback 70.3', raceOn: '2027-03-14', startsAt: Date.parse('2027-03-14T13:00:00Z'), kind: 'tri-70.3' as const, bunch: false, bikeCourse: course, swimCourse: course, info: { location: 'Dallas, TX', startTime: '07:00', swim: { distanceM: 1931, venue: 'Lake', wetsuit: null }, bike: { distanceM: 90_123, terrain: 'Rolling', aidStationsKm: [25], cutoff: null }, run: null, weather: { highC: 28, lowC: 17, waterC: 19, wind: null }, notes: [], schedule: [{ on: '2027-03-12', text: 'Packet pickup, 12 to 6 pm' }] } }
    await expect(api.b.community.race.setRace(crew, patch)).rejects.toThrow(/Only whoever runs the crew/)
    race = await api.a.community.race.setRace(crew, patch)
    const seen = await api.c.community.race.race(crew)
    expect(seen).toEqual(expect.objectContaining({ name: 'Hogback 70.3', kind: 'tri-70.3', raceOn: '2027-03-14' }))
    expect(seen!.bikeCourse!.pts.length).toBe(course.pts.length)
    expect(seen!.swimCourse!.pts.length).toBe(course.pts.length)
    expect(seen!.info.swim?.venue).toBe('Lake')
    expect(seen!.info.schedule).toEqual([{ on: '2027-03-12', text: 'Packet pickup, 12 to 6 pm' }])
    expect(await api.d.community.race.race(crew)).toBeNull()
    // what everyone wears, for the banner: the crew only
    expect((await api.c.community.race.avatars(crew)).map((r) => r.userId).sort()).toEqual([uid.a, uid.b, uid.c].sort())
    expect(await api.d.community.race.avatars(crew)).toEqual([])
    // nobody reads the tables themselves
    expect(await (await rest('b', 'crew_races?select=id')).json()).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: race })]))
  })

  it('shows a crew-mate who isn’t a friend the card only while it’s shared, and never anything else', async () => {
    for (const w of ['a', 'b', 'c'] as const) {
      await api[w].community.race.join(race, true, true)
      const card = nextRaceCard(null, { seconds: { a: 9_000, b: 9_600, c: 10_200 }[w], sigmaS: 500 }, 'building', null, { today: today(), now: Date.now(), basis: 'live' })
      await api[w].community.race.saveCard(race, card, true)
    }
    const fromCat = await api.c.community.race.entries(race)
    expect(fromCat.map((e) => e.name).sort()).toEqual(['Ada', 'Ben', 'Cat'])
    expect(fromCat.find((e) => e.userId === uid.b)!.card!.line!.centerS).toBe(9_600)
    await api.b.community.race.join(race, false, true)
    expect((await api.c.community.race.entries(race)).find((e) => e.userId === uid.b)!.card).toBeNull()
    expect((await api.b.community.race.entries(race)).find((e) => e.userId === uid.b)!.card).not.toBeNull()
    await api.b.community.race.join(race, true, true)
    expect(await api.d.community.race.entries(race)).toEqual([])
    // joining went on the smack board
    expect((await api.c.community.race.posts(crew, null, 50)).filter((p) => p.kind === 'joined')).toHaveLength(3)
  })

  it('counts everyone’s hours in the race by whole UTC week, from shared rides, for the crew only', async () => {
    const ride = (rideId: string, startedAt: number, movingS: number) => ({ rideId, startedAt, name: 'Endurance', kind: 'workout', movingS, distanceM: 30_000, climbM: 100, kj: 600, tss: 50, avgPower: 180, np: 190, avgHr: 135, ftpW: 250, weightKg: 75, powerTrace: [180, 190], detail: null, streamsPath: null })
    const now = new Date()
    const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7))
    const mondayKey = new Date(monday).toISOString().slice(0, 10)
    // Ben, who isn't Cat's friend, rides this week and last
    await api.b.community.publish([ride('h1', monday + Math.min(3_600_000, (Date.now() - monday) / 2), 5_400), ride('h2', monday - 6 * 86_400_000, 3_600)])
    const ben = (await api.c.community.race.hours(race)).filter((r) => r.userId === uid.b).sort((x, y) => x.week.localeCompare(y.week))
    expect(ben).toHaveLength(12)
    expect(ben.at(-1)).toEqual({ userId: uid.b, week: mondayKey, movingS: 5_400 })
    expect(ben.at(-2)!.movingS).toBe(3_600)
    expect(ben[0]!.movingS).toBe(0)
    // everyone in the race, and nobody outside the crew
    expect(new Set((await api.c.community.race.hours(race)).map((r) => r.userId))).toEqual(new Set([uid.a, uid.b, uid.c]))
    expect(await api.d.community.race.hours(race)).toEqual([])
    // a rider who stops sharing rides counts nothing
    await api.b.community.saveProfile({ displayName: 'Ben', photo: null, ftpW: 250, weightKg: 75, shareRides: false, status: null, card: null })
    expect((await api.c.community.race.hours(race)).filter((r) => r.userId === uid.b).every((r) => r.movingS === 0)).toBe(true)
    await api.b.community.saveProfile({ displayName: 'Ben', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
  })

  it('adds lines to the race lists for whoever runs the crew, and lets anyone else ask', async () => {
    const cleats = await api.a.community.race.addListItem(race, 'pack', 'bike', 'Spare cleats')
    const dinner = await api.c.community.race.addListItem(race, 'week', '2027-03-13', 'Crew dinner, 7 pm')
    // what's added, everyone sees; an ask, only its asker and whoever runs the crew
    expect((await api.b.community.race.list(race)).map((l) => l.body)).toEqual(['Spare cleats'])
    expect((await api.c.community.race.list(race)).find((l) => l.id === dinner)).toMatchObject({ status: 'asked', authorName: 'Cat', slot: '2027-03-13' })
    expect((await api.a.community.race.listAsks()).map((x) => x.id)).toEqual([dinner])
    expect(await api.b.community.race.listAsks()).toEqual([])
    await expect(api.b.community.race.answerListItem(dinner, true)).rejects.toThrow(/Only whoever runs the crew/)
    await api.a.community.race.answerListItem(dinner, true)
    expect((await api.b.community.race.list(race)).map((l) => l.body).sort()).toEqual(['Crew dinner, 7 pm', 'Spare cleats'])
    expect(await api.a.community.race.listAsks()).toEqual([])
    // only whoever runs the crew takes a line off; anyone takes back their own ask
    await api.b.community.race.dropListItem(cleats)
    expect(await api.b.community.race.list(race)).toHaveLength(2)
    const glide = await api.b.community.race.addListItem(race, 'pack', null, 'Anti-chafe')
    await api.b.community.race.dropListItem(glide)
    expect((await api.a.community.race.list(race)).some((l) => l.id === glide)).toBe(false)
    const no = await api.b.community.race.addListItem(race, 'pack', 'run', 'A second pair of shoes')
    await api.a.community.race.answerListItem(no, false)
    expect((await api.b.community.race.list(race)).some((l) => l.id === no)).toBe(false)
    // nobody outside the crew adds or reads
    await expect(api.d.community.race.addListItem(race, 'pack', null, 'Gels')).rejects.toThrow()
    expect(await api.d.community.race.list(race)).toEqual([])
    // a reported line is held back from everyone but whoever wrote it, and goes once the moderator takes it down
    await api.b.community.report('crew_list_item', dinner, 'offensive', null)
    expect((await api.b.community.race.list(race)).some((l) => l.id === dinner)).toBe(false)
    expect((await api.a.community.race.list(race)).some((l) => l.id === dinner)).toBe(false)
    expect((await api.c.community.race.list(race)).some((l) => l.id === dinner)).toBe(true)
    sql(`select public.moderate((select id from public.reports where kind = 'crew_list_item' and target_id = '${dinner}'), 'remove')`)
    expect((await api.c.community.race.list(race)).some((l) => l.id === dinner)).toBe(false)
  })

  // the riders' lines as their cards set them (Ada 2:30, Ben 2:40, Cat 2:50, give or take 500 s), and legs priced off them
  const LINE_S = { a: 9_000, b: 9_600, c: 10_200 } as const
  const lineOfRider = (w: 'a' | 'b' | 'c'): Line => ({ userId: uid[w], centerS: LINE_S[w], sigmaS: 500 })
  const ou = (w: 'a' | 'b' | 'c', side: 'under' | 'over', lineS: number = LINE_S[w]): Extract<Leg, { market: 'ou' }> => {
    const menu = lineMenu(lineOfRider(w))
    const o = [menu.main, ...menu.more].find((x) => x?.lineS === lineS)!
    return { market: 'ou', rider: uid[w], side, lineS, odds: side === 'under' ? o.under : o.over }
  }
  const h2h = (w: 'a' | 'b' | 'c', other: 'a' | 'b' | 'c'): Leg => ({ market: 'h2h', rider: uid[w], other: uid[other], odds: h2hOdds(lineOfRider(w), lineOfRider(other))!.a })

  it('never pays anyone for their own slow ride, and puts bets on the smack board', async () => {
    await expect(api.b.community.race.placeBet(race, 'offer', [ou('b', 'over')], ou('b', 'over').odds, 10)).rejects.toThrow(/bet on yourself going slower/)
    await expect(api.b.community.race.placeBet(race, 'offer', [h2h('a', 'b')], h2h('a', 'b').odds, 10)).rejects.toThrow(/yourself going slower/)
    await expect(api.b.community.race.placeBet(race, 'offer', [ou('c', 'under'), ou('c', 'under')], 300, 10)).rejects.toThrow(/different rider/)
    await expect(api.b.community.race.placeBet(race, 'offer', [ou('c', 'under')], ou('c', 'under').odds, 101)).rejects.toThrow(/\$1 to \$100/)
    const offer = await api.b.community.race.placeBet(race, 'offer', [ou('c', 'under')], ou('c', 'under').odds, 10)
    await expect(api.c.community.race.takeBet(offer)).rejects.toThrow(/win by riding slower/)
    await expect(api.b.community.race.takeBet(offer)).rejects.toThrow(/your own bet/)
    await expect(api.d.community.race.takeBet(offer)).rejects.toThrow()
    await api.a.community.race.takeBet(offer)
    // the same taker again is the same tap (a Hogbucks bet's stake is held once): nothing more happens
    await expect(api.a.community.race.takeBet(offer)).resolves.toBeUndefined()
    const bets = await api.c.community.race.bets(race)
    expect(bets.find((x) => x.id === offer)).toEqual(expect.objectContaining({ bettor: uid.b, counter: uid.a, via: 'offer', stake: 10, odds: ou('c', 'under').odds }))
    const lines = (await api.c.community.race.posts(crew, null, 50)).map((p) => p.kind)
    expect(lines).toContain('bet')
    expect(lines).toContain('took')
    // a parlay of two riders, at its legs' odds multiplied
    const legs = [ou('a', 'under'), ou('b', 'over')]
    await api.c.community.race.placeBet(race, 'offer', legs, parlayOdds(legs.map((l) => l.odds)), 5)
  })

  it('prices every bet itself: whole odds near the fair price, lines on the board, a parlay its legs multiplied', async () => {
    const fair = ou('a', 'under')
    const refused = (legs: Leg[], odds: number, why: RegExp) => expect(api.c.community.race.placeBet(race, 'offer', legs, odds, 100)).rejects.toThrow(why)
    // a million to one on a sure thing, odds that can't be, or not whole: none of them is a bet the book offers
    await refused([{ ...fair, odds: 1_000_000 }], 1_000_000, /isn.t a bet the book offers/)
    await refused([{ ...fair, odds: 0 }], 100, /isn.t a bet the book offers/)
    await refused([{ ...fair, odds: -1 }], 100, /isn.t a bet the book offers/)
    await refused([{ ...fair, odds: 150.5 }], 150, /isn.t a bet the book offers/)
    // a line that isn't on the board, a time no line is near, and odds far from the fair price
    await refused([{ ...fair, lineS: 9_001 }], fair.odds, /isn.t on the board/)
    await refused([{ ...fair, lineS: 48 * 3600 }], fair.odds, /isn.t on the board/)
    await refused([{ ...fair, odds: fair.odds > 0 ? fair.odds * 3 : 300 }], fair.odds > 0 ? fair.odds * 3 : 300, /odds have moved/)
    // a parlay's odds are its legs' multiplied, and a fastest bet goes on its own
    await refused([ou('a', 'under'), ou('b', 'over')], 5000, /don.t match its legs/)
    await refused([{ market: 'fastest', rider: uid.a, odds: 150 }, ou('c', 'over')], 400, /on its own/)
    // a rider in the book can't back anyone to be fastest
    await refused([{ market: 'fastest', rider: uid.a, odds: 150 }], 150, /in the book yourself/)
    // a leg goes in as its checked fields, nothing else
    const id = await api.c.community.race.placeBet(race, 'offer', [{ ...ou('a', 'under'), note: 'x' } as unknown as Leg], ou('a', 'under').odds, 1)
    expect(sql(`select legs::text from public.crew_bets where id = '${id}'`)).not.toContain('note')
    await api.c.community.race.cancelBet(id)
    // out of the book (no taken bets name him), Ben can back the fastest, at the fair price
    await api.b.community.race.join(race, true, false)
    const field = [lineOfRider('a'), lineOfRider('c')]
    const fast = fastestOdds(field).find((f) => f.userId === uid.a)!
    // a longer price than the fair one is refused: the database works the chance out as the app does
    const longer = fast.odds > 0 ? Math.round((fast.odds * 1.25) / 5) * 5 : -100
    await expect(api.b.community.race.placeBet(race, 'offer', [{ market: 'fastest', rider: uid.a, odds: longer }], longer, 1)).rejects.toThrow(/odds have moved/)
    const f = await api.b.community.race.placeBet(race, 'offer', [{ market: 'fastest', rider: uid.a, odds: fast.odds }], fast.odds, 1)
    await api.b.community.race.cancelBet(f)
    await api.b.community.race.join(race, true, true)
  })

  it('asks a bookie, who says yes, and keeps the bookie out of bets that name them', async () => {
    await expect(api.b.community.race.askBookie(race, uid.c)).rejects.toThrow(/picks the bookie/)
    await api.a.community.race.askBookie(race, uid.b)
    expect((await api.b.community.race.bookieAsks()).map((x) => x.raceId)).toContain(race)
    await expect(api.c.community.race.placeBet(race, 'book', [ou('a', 'under')], ou('a', 'under').odds, 10)).rejects.toThrow(/no bookie/)
    await api.b.community.race.answerBookie(race, true)
    expect((await api.c.community.race.race(crew))!.bookieStatus).toBe('accepted')
    const booked = await api.c.community.race.placeBet(race, 'book', [ou('a', 'under')], ou('a', 'under').odds, 10)
    expect((await api.a.community.race.bets(race)).find((x) => x.id === booked)!.counter).toBe(uid.b)
    await expect(api.c.community.race.placeBet(race, 'book', [ou('b', 'under')], ou('b', 'under').odds, 10)).rejects.toThrow(/names the bookie/)
    await expect(api.b.community.race.placeBet(race, 'book', [ou('c', 'under')], ou('c', 'under').odds, 10)).rejects.toThrow(/bookie bets person to person/)
    await expect(api.a.community.race.askBookie(race, uid.c)).rejects.toThrow(/stays until the race is over/)
    await expect(api.b.community.race.dropBookie(race)).rejects.toThrow(/stays until the race is over/)
    // a bet on yourself goes person to person: the book never takes on a line you set yourself
    await expect(api.c.community.race.placeBet(race, 'book', [ou('c', 'under')], ou('c', 'under').odds, 10)).rejects.toThrow(/person to person, not to the book/)
    // with a taken bet on her (Cat's booked under), Ada stays in the book and in the race
    await expect(api.a.community.race.join(race, true, false)).rejects.toThrow(/bets on you/)
    await expect(api.a.community.race.leave(race)).rejects.toThrow(/bets on you/)
    // a bettor and a bookie kept apart don't bet with each other
    await api.c.community.block(uid.b)
    await expect(api.c.community.race.placeBet(race, 'book', [ou('a', 'under')], ou('a', 'under').odds, 10)).rejects.toThrow(/bookie can.t take your bets/)
    await api.c.community.unblock(uid.b)
  })

  it('holds lines to the app’s rules: once a week, a tenth at most, and stale once the race changes', async () => {
    const card = (seconds: number) => nextRaceCard(null, { seconds, sigmaS: 500 }, 'building', null, { today: today(), now: Date.now(), basis: 'live' })
    // the same week, a line moves only by the coach's take
    await expect(api.c.community.race.saveCard(race, card(LINE_S.c * 1.2), true)).rejects.toThrow(/tenth at most/)
    await api.c.community.race.saveCard(race, card(LINE_S.c * 1.03), true)
    await api.c.community.race.saveCard(race, card(LINE_S.c), true)
    // the owner changes what lines ride on: every line is stale, and off the board, until its rider's app sets a new one
    await api.a.community.race.setRace(crew, { bunch: true })
    await expect(api.b.community.race.placeBet(race, 'offer', [ou('c', 'under')], ou('c', 'under').odds, 5)).rejects.toThrow(/isn.t in the book/)
    for (const w of ['a', 'b', 'c'] as const) await api[w].community.race.saveCard(race, card(LINE_S[w]), true)
    await api.a.community.race.setRace(crew, { bunch: false })
    for (const w of ['a', 'b', 'c'] as const) await api[w].community.race.saveCard(race, card(LINE_S[w]), true)
    const offer = await api.b.community.race.placeBet(race, 'offer', [ou('c', 'under')], ou('c', 'under').odds, 5)
    await api.b.community.race.cancelBet(offer)
  })

  it('keeps each rider’s last line through a card with no line and leaving, and moves it a tenth only after six days', async () => {
    const card = (seconds: number | null) => nextRaceCard(null, seconds === null ? null : { seconds, sigmaS: 500 }, 'building', null, { today: today(), now: Date.now(), basis: 'live' })
    const lastOf = async (w: Who, of: Who) => (await api[w].community.race.entries(race)).find((e) => e.userId === uid[of])!.lastLine
    // the database tells a rider their own last line, and nobody else
    expect(await lastOf('b', 'b')).toEqual(expect.objectContaining({ centerS: LINE_S.b }))
    expect(await lastOf('c', 'b')).toBeNull()
    // a card with no line doesn't clear it: the next line is held to it
    await api.b.community.race.saveCard(race, card(null), true)
    await expect(api.b.community.race.saveCard(race, card(LINE_S.b * 1.2), true)).rejects.toThrow(/tenth at most/)
    // nor does leaving and joining again
    await api.b.community.race.leave(race)
    await api.b.community.race.join(race, true, true)
    expect(await lastOf('b', 'b')).toEqual(expect.objectContaining({ centerS: LINE_S.b }))
    await expect(api.b.community.race.saveCard(race, card(LINE_S.b * 1.2), true)).rejects.toThrow(/tenth at most/)
    await api.b.community.race.saveCard(race, card(LINE_S.b), true)
    // six days after the anchor was set a line may move a tenth, and sets a new one; then a twentieth until six more days
    const sixDaysOn = () => sql(`update public.crew_race_lines set anchor_at = now() - interval '6 days' where race_id = '${race}' and user_id = '${uid.c}'`)
    await expect(api.c.community.race.saveCard(race, card(Math.floor(LINE_S.c * 1.099)), true)).rejects.toThrow(/tenth at most/)
    sixDaysOn()
    await api.c.community.race.saveCard(race, card(Math.floor(LINE_S.c * 1.099)), true)
    await expect(api.c.community.race.saveCard(race, card(LINE_S.c), true)).rejects.toThrow(/tenth at most/)
    sixDaysOn()
    await api.c.community.race.saveCard(race, card(LINE_S.c), true)
    // with a taken bet on her (Cat's, with the book), Ada can't stop sharing or put up a card with no line
    await expect(api.a.community.race.saveCard(race, card(LINE_S.a), false)).rejects.toThrow(/bets on you/)
    // a card with no line carries no line model, so it counts as an older app's: the database leaves hers as it is,
    // line and all (crew_card_model), rather than refusing it
    await api.a.community.race.saveCard(race, card(null), true)
    expect(Number(sql(`select card #>> '{line,centerS}' from public.crew_race_entries where race_id = '${race}' and user_id = '${uid.a}'`))).toBe(LINE_S.a)
  })

  it('holds every line in the week to the anchor, so small moves never add up, and keeps the spread in its bands', async () => {
    const card = (seconds: number, sigmaS = 500) => {
      const c = nextRaceCard(null, { seconds, sigmaS: 500 }, 'building', null, { today: today(), now: Date.now(), basis: 'live' })
      return { ...c, line: { ...c.line!, sigmaS } }
    }
    // a twentieth up is fine; another twentieth on top of it isn't, however soon after
    await api.b.community.race.saveCard(race, card(Math.floor(LINE_S.b * 1.049)), true)
    await expect(api.b.community.race.saveCard(race, card(Math.floor(LINE_S.b * 1.049 * 1.049)), true)).rejects.toThrow(/tenth at most/)
    // a spread outside 2 % to 16 % of the centre is never one the app sets, and in the week it moves a quarter at most
    await expect(api.b.community.race.saveCard(race, card(LINE_S.b, Math.round(LINE_S.b * 0.3)), true)).rejects.toThrow(/isn.t one the app sets/)
    await expect(api.b.community.race.saveCard(race, card(LINE_S.b, 800), true)).rejects.toThrow(/spread moves/)
    await api.b.community.race.saveCard(race, card(LINE_S.b), true)
    // the race says whether a bet was taken, for a device without the book
    expect((await api.b.community.race.race(crew))!.betsTaken).toBe(true)
    // no chance to price is never a price
    expect(() => sql('select public.crew_american(null)')).toThrow()
  })

  it('stores its own price on each leg, and caps what the book pays on a bet and owes on a rider', async () => {
    // a price a step from the fair one is taken, and the bet keeps the fair one
    const fair = ou('a', 'under')
    const asked = fair.odds > 0 ? fair.odds + 5 : fair.odds - 5
    const id = await api.c.community.race.placeBet(race, 'offer', [{ ...fair, odds: asked }], asked, 1)
    expect(sql(`select (legs -> 0 ->> 'odds') || ' ' || odds from public.crew_bets where id = '${id}'`)).toBe(`${fair.odds} ${fair.odds}`)
    await api.c.community.race.cancelBet(id)
    // the book (Ben) pays $500 at most on a bet
    const long = ou('a', 'under', 8_400)
    expect(long.odds * 100).toBeGreaterThan(50_000)
    await expect(api.c.community.race.placeBet(race, 'book', [long], long.odds, 100)).rejects.toThrow(/\$500 at most/)
    // and owes $1,000 at most on Ada across its bets (Cat's $10 at evens was on her already)
    const stake = Math.floor(50_000 / long.odds)
    await api.c.community.race.placeBet(race, 'book', [long], long.odds, stake)
    await api.c.community.race.placeBet(race, 'book', [long], long.odds, stake)
    await expect(api.c.community.race.placeBet(race, 'book', [fair], fair.odds, 50)).rejects.toThrow(/taken all it will/)
    // offered to the crew, it can go
    await api.c.community.race.cancelBet(await api.c.community.race.placeBet(race, 'offer', [fair], fair.odds, 50))
  })

  it('writes every rider a taken bet names into the field at the gun, with their last line', async () => {
    // even a rider out of the book by then (here by hand, in a transaction that's rolled back)
    const named = sql(
      `begin; update public.crew_race_entries set in_book = false where race_id = '${race}' and user_id = '${uid.a}'; ` +
        `update public.crew_races set starts_at = now() - interval '1 hour', race_on = current_date where id = '${race}'; ` +
        `select public.crew_close_field('${race}'); select center_s from public.crew_race_field where race_id = '${race}' and user_id = '${uid.a}'; rollback;`,
    )
    expect(named.split('\n')).toContain(String(LINE_S.a))
  })

  it('drops a rider who leaves the crew out of its race: their card, hours and result, and any new bet on them', async () => {
    await api.a.community.addFriend(emails.d)
    await api.d.community.addFriend(emails.a)
    await api.a.community.inviteToCrew(crew, uid.d)
    await api.d.community.answerCrew(crew, true)
    await api.d.community.race.join(race, true, true)
    await api.d.community.race.saveCard(race, nextRaceCard(null, { seconds: 9_900, sigmaS: 500 }, 'building', null, { today: today(), now: Date.now(), basis: 'live' }), true)
    expect((await api.c.community.race.entries(race)).map((e) => e.userId)).toContain(uid.d)
    await api.d.community.leaveCrew(crew)
    expect((await api.c.community.race.entries(race)).map((e) => e.userId)).not.toContain(uid.d)
    expect((await api.c.community.race.hours(race)).map((h) => h.userId)).not.toContain(uid.d)
    const dLine: Line = { userId: uid.d, centerS: 9_900, sigmaS: 500 }
    const m = lineMenu(dLine).main!
    await expect(api.c.community.race.placeBet(race, 'offer', [{ market: 'ou', rider: uid.d, side: 'under', lineS: m.lineS, odds: m.under }], m.under, 5)).rejects.toThrow(/isn.t in the book/)
  })

  it('sets the race at the start: no changes, joins or new lines, the field written down, results only from then', async () => {
    await expect(api.c.community.race.saveResult(race, 'finished', 9_500)).rejects.toThrow(/from the start/)
    await expect(api.a.community.race.setRace(crew, { raceOn: '2020-01-01' })).rejects.toThrow(/today or later/)
    sql(`update public.crew_races set starts_at = now() - interval '1 hour', race_on = current_date where id = '${race}'`)
    // a rider leaving the crew before anyone has looked still leaves the field as it was at the gun
    const left = sql(`begin; delete from public.crew_members where crew_id = '${crew}' and user_id = '${uid.c}'; select count(*) from public.crew_race_field where race_id = '${race}' and user_id = '${uid.c}'; rollback;`)
    expect(left.split('\n')).toContain('1')
    await expect(api.c.community.race.placeBet(race, 'offer', [ou('a', 'under')], ou('a', 'under').odds, 5)).rejects.toThrow(/Betting closed/)
    // the day, start, kind and courses stay; the name can still change
    await expect(api.a.community.race.setRace(crew, { kind: 'road' })).rejects.toThrow(/has started/)
    await expect(api.a.community.race.setRace(crew, { startsAt: Date.now() + 86_400_000 })).rejects.toThrow(/has started/)
    await api.a.community.race.setRace(crew, { name: 'Hogback 70.3' })
    // nobody joins, leaves, stops sharing or puts up a new line
    await expect(api.c.community.race.join(race, false, false)).rejects.toThrow(/field is set/)
    await expect(api.c.community.race.leave(race)).rejects.toThrow(/in it until it.s over/)
    await expect(api.c.community.race.saveCard(race, nextRaceCard(null, { seconds: 1_000, sigmaS: 50 }, null, null, { today: today(), now: Date.now(), basis: 'x' }), true)).rejects.toThrow(/lines stay as they are/)
    // the field as it was at the gun, the same for everyone (kept-apart or not)
    const fromCat = await api.c.community.race.field(race)
    const fromAda = await api.a.community.race.field(race)
    expect(fromCat.closed).toBe(true)
    expect(fromCat.riders.map((r) => r.userId).sort()).toEqual([uid.a, uid.b, uid.c].sort())
    expect(fromAda.riders.map((r) => r.userId).sort()).toEqual(fromCat.riders.map((r) => r.userId).sort())
    expect(fromCat.riders.find((r) => r.userId === uid.a)).toEqual(expect.objectContaining({ centerS: 9_000, sigmaS: 500 }))
    await api.c.community.race.saveResult(race, 'finished', 9_500)
    await api.b.community.race.saveResult(race, 'dnf', null)
    expect((await api.a.community.race.entries(race)).find((e) => e.userId === uid.c)!.result).toEqual({ userId: uid.c, status: 'finished', seconds: 9_500 })
    expect((await api.a.community.race.field(race)).riders.find((r) => r.userId === uid.c)!.result).toEqual({ userId: uid.c, status: 'finished', seconds: 9_500 })
    // settling up: only with a crew-mate there's a taken bet with, for no more than it could pay
    await expect(api.c.community.race.markSquare(race, uid.c, 10, true)).rejects.toThrow()
    await expect(api.c.community.race.markSquare(race, uid.a, 22, true)).rejects.toThrow(/debt to settle/)
    await expect(api.c.community.race.markSquare(race, uid.b, 9_999, true)).rejects.toThrow(/debt to settle/)
    await api.c.community.race.markSquare(race, uid.b, 10, true)
    expect(await api.a.community.race.squares(race)).toEqual([expect.objectContaining({ payer: uid.b, payee: uid.c, amount: 10 })])
    // marking it again, or off and on, adds no more lines
    await api.c.community.race.markSquare(race, uid.b, 10, false)
    await api.c.community.race.markSquare(race, uid.b, 10, true)
    expect((await api.a.community.race.posts(crew, null, 100)).filter((p) => p.kind === 'square')).toHaveLength(1)
    expect((await api.a.community.race.posts(crew, null, 50)).map((p) => p.kind)).toEqual(expect.arrayContaining(['result', 'square']))
  })

  it('keeps the smack board in the crew, mentions in the Inbox, and reported posts held back', async () => {
    const id = crypto.randomUUID()
    await api.b.community.race.post(crew, { id, body: 'See you on the climb @Cat', sticker: 'chapeau', picture: false, mentions: [uid.c, uid.d] })
    const cat = await api.c.community.race.posts(crew, null, 50)
    expect(cat.find((p) => p.id === id)).toEqual(expect.objectContaining({ body: 'See you on the climb @Cat', sticker: 'chapeau', mentions: [uid.c] }))
    expect((await api.c.community.race.mentions(Date.now() - 60_000)).map((m) => m.id)).toContain(id)
    expect(await api.d.community.race.posts(crew, null, 50)).toEqual([])
    await api.a.community.race.react(id, 'fire', true)
    expect((await api.c.community.race.posts(crew, null, 50)).find((p) => p.id === id)!.reactions).toEqual([{ userId: uid.a, kind: 'fire' }])
    // a reported post is held back from everyone but its author, then taken down
    await api.c.community.report('crew_post', id, 'offensive', null)
    expect((await api.a.community.race.posts(crew, null, 50)).map((p) => p.id)).not.toContain(id)
    expect((await api.b.community.race.posts(crew, null, 50)).map((p) => p.id)).toContain(id)
    sql(`select public.moderate((select id from public.reports where kind = 'crew_post' and target_id = '${id}'), 'remove')`)
    expect((await api.b.community.race.posts(crew, null, 50)).map((p) => p.id)).not.toContain(id)
    // whoever runs the crew takes a post down; nobody else can take down someone else's
    const cats = crypto.randomUUID()
    await api.c.community.race.post(crew, { id: cats, body: 'Ben is sandbagging', sticker: null, picture: false, mentions: [] })
    await api.b.community.race.deletePost(cats)
    expect((await api.a.community.race.posts(crew, null, 50)).map((p) => p.id)).toContain(cats)
    await api.a.community.race.deletePost(cats)
    expect((await api.c.community.race.posts(crew, null, 50)).map((p) => p.id)).not.toContain(cats)
    expect(await (await rest('b', 'crew_posts?select=id')).json()).not.toEqual(expect.arrayContaining([expect.anything()]))
  })

  it('shows a smack board picture to the crew while its post is up, and to nobody else', async () => {
    const id = crypto.randomUUID()
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
    await api.b.putBlob(`crew/${id}.jpg`, jpeg)
    await api.b.community.race.post(crew, { id, body: null, sticker: null, picture: true, mentions: [] })
    const path = `${uid.b}/crew/${id}.jpg`
    expect(Array.from((await api.c.community.race.picture(path)) ?? [])).toEqual(Array.from(jpeg))
    expect(await api.d.community.race.picture(path)).toBeNull()
    // a report names the picture's eTag, so a picture swapped since (were it possible) is a new report
    await api.c.community.report('crew_post', id, 'offensive', null)
    expect(sql(`select content from public.reports where kind = 'crew_post' and target_id = '${id}'`)).toMatch(/eTag/)
    sql(`select public.moderate((select id from public.reports where kind = 'crew_post' and target_id = '${id}'), 'dismiss')`)
    // a picture goes up once: it can't be swapped for another under the same post
    await expect(api.b.putBlob(`crew/${id}.jpg`, new Uint8Array([0xff, 0xd8, 9, 9, 0xff, 0xd9]))).rejects.toThrow()
    await api.b.community.race.deletePost(id)
    expect(await api.c.community.race.picture(path)).toBeNull()
    // and it goes from Storage with its post
    expect(sql(`select count(*) from storage.objects where name = '${path}'`)).toBe('0')
  })

  it('hides a blocked rider’s posts, card and bets', async () => {
    const id = crypto.randomUUID()
    await api.b.community.race.post(crew, { id, body: 'Hello', sticker: null, picture: false, mentions: [] })
    await api.c.community.block(uid.b)
    expect((await api.c.community.race.posts(crew, null, 50)).map((p) => p.author)).not.toContain(uid.b)
    expect((await api.c.community.race.entries(race)).map((e) => e.userId)).not.toContain(uid.b)
    expect((await api.c.community.race.bets(race)).some((x) => x.bettor === uid.b || x.counter === uid.b)).toBe(false)
    await api.c.community.unblock(uid.b)
  })

  it('holds a reported race name back, and keeps it down once the moderator takes it down', async () => {
    await api.c.community.report('crew_race', race, 'offensive', null)
    expect((await api.c.community.race.race(crew))!.name).toBe('Race')
    expect((await api.a.community.race.race(crew))!.name).toBe('Hogback 70.3')
    sql(`select public.moderate((select id from public.reports where kind = 'crew_race' and target_id = '${race}'), 'remove')`)
    expect((await api.b.community.race.race(crew))!.name).toBe('Race')
    await expect(api.a.community.race.setRace(crew, { name: 'Hogback again' })).rejects.toThrow(/taken down/)
    // a race with bets taken stays for a month after race day, for everyone to settle up; then clearing it takes its
    // entries and bets with it
    await expect(api.a.community.race.clearRace(crew)).rejects.toThrow(/settle up/)
    sql(`update public.crew_races set race_on = current_date - 40 where id = '${race}'`)
    await api.a.community.race.clearRace(crew)
    expect(await api.b.community.race.race(crew)).toBeNull()
    expect(sql(`select count(*) from public.crew_bets where race_id = '${race}'`)).toBe('0')
  })
})
