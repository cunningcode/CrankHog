import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TrainerController } from '../control/trainer-controller'
import {
  BOAR_NAMES,
  boarLabel,
  BOARS,
  chaseEffortS,
  ChaseJudge,
  chaseMomentOf,
  chaseOverlay,
  ChaseTrack,
  chaseWarnWords,
  chaseWireLine,
  COVER_SHARE,
  ERG_GIVE,
  GAP_START_M,
  gapShare,
  legAt,
  legEndS,
  OVERLAY_SPARE_MS,
  paceWatts,
  paceShare,
  readBoarTag,
  readHerd,
  RED_HOLD_MS,
  RedLatch,
  SIBLING_PACE,
  STAMPEDE,
  STAMPEDE_ID,
  trophyWords,
  chaseTrend,
  trendGap,
  type ChaseItem,
} from './boars'
import { dareProblem, forcedS, isLineItem, itemName, momentOfItem, offerNow, PASS_SHARE, playMs, type DareAsk, type FitContext } from './dares'
import { momentMs, PHASES, WARN_MS } from './moments'
import { EARNED_TITLES, flairSlot, readFlair, titleText } from './flair'
import { SHOP } from './shop'

const migration = readFileSync(new URL('../../../supabase/migrations/20261223080000_hogbucks_boars.sql', import.meta.url), 'utf8')
const shopSeed = readFileSync(new URL('../../../supabase/migrations/20261223010000_hogbucks_shop.sql', import.meta.url), 'utf8')
const ITEMS: readonly ChaseItem[] = [...BOARS.map((b) => b.id), STAMPEDE_ID]
/** A sender who can send anything: rich, long past the grace and the cooldown. */
const SENDER: Omit<DareAsk, 'room'> = { name: 'Jack', takes: true, balance: 10_000, rode: true, owed: 0, joinedAt: 0, daredAt: 0, now: 10_000_000 }

describe('the boars on the tray', () => {
  it('match the database’s prices, kinds and active flags', () => {
    const rows = new Map<string, { price: number; kind: string; active: boolean }>()
    for (const m of migration.matchAll(/\('(boar-[a-z]+)', (\d+), '([a-z]+)', null, (true|false), false\)/g)) rows.set(m[1]!, { price: Number(m[2]), kind: m[3]!, active: m[4] === 'true' })
    for (const b of BOARS) expect(rows.get(b.id)).toEqual({ price: b.price, kind: 'boar', active: b.ready })
    expect(rows.get(STAMPEDE_ID)).toEqual({ price: STAMPEDE.price, kind: 'herd', active: STAMPEDE.ready })
  })

  it('are priced as the spec says, and the decoy is a ready Dares shelf item in the shop seed', () => {
    expect(BOARS.map((b) => [b.id, b.price])).toEqual([
      ['boar-piglet', 40],
      ['boar-wild', 100],
      ['boar-razor', 200],
      ['boar-father', 500],
    ])
    expect(STAMPEDE.price).toBe(300)
    const decoy = SHOP.find((x) => x.id === 'counter-decoy')!
    expect(decoy).toMatchObject({ shelf: 'dares', price: 200, kind: 'use', ready: true })
    expect(shopSeed).toContain("('counter-decoy', 200, 'use', null, true, false)")
  })

  it('last as long as the spec says, the moments and the database alike', () => {
    expect(BOARS.map((b) => chaseEffortS(b.id))).toEqual([45, 60, 75, 90])
    expect(chaseEffortS(STAMPEDE_ID)).toBe(60)
    for (const item of ITEMS) {
      const kind = chaseMomentOf(item)
      expect(PHASES[kind][0]).toEqual(['warn', WARN_MS])
      expect(momentMs(kind)).toBe(WARN_MS + chaseEffortS(item) * 1000)
      expect(playMs(item)).toBe(momentMs(kind))
      expect(forcedS(item)).toBe(chaseEffortS(item))
      expect(momentOfItem(item)).toBe(kind)
      expect(isLineItem(item)).toBe(true)
    }
    // the database's own effort for each (hogbucks_boar's case, and the stampede's 60 s)
    expect(migration).toContain("effort := case p_item when 'boar-piglet' then 45 when 'boar-wild' then 60 when 'boar-razor' then 75 else 90 end;")
    expect(migration).toContain("values (p_rider, null, 'boar-stampede', 300, 'pool', 60, 63, taken.room)")
    expect(itemName('boar-father')).toBe('The Hogfather')
  })

  it('name the same boars as the database', () => {
    for (const [size, list] of Object.entries(BOAR_NAMES)) {
      const sql = `[${list.map(([a, b, c]) => `["${a}","${b}","${c}"]`).join(',')}]`
      expect(migration, size).toContain(sql)
    }
  })

  it('are offered on any way of riding with power, never in an FTP test or without power', () => {
    const base: FitContext = { control: 'erg', power: true, cadence: true, rickshaw: false, ftpTest: false }
    for (const c of ['erg', 'slope', 'road', 'basic'] as const) expect(offerNow({ ...base, control: c })).toEqual(expect.arrayContaining([...ITEMS]))
    expect(offerNow({ ...base, ftpTest: true })).toEqual([])
    expect(offerNow({ ...base, power: false }).some((i) => i.startsWith('boar-'))).toBe(false)
  })

  it('need a real FTP, as does everything else paced by it; the tray says why', () => {
    const base: FitContext = { control: 'slope', power: true, cadence: true, rickshaw: false, ftpTest: false }
    const standIn = offerNow({ ...base, ftp: false })
    for (const item of [...ITEMS, 'dare-bolt', 'dare-wall', 'counter-storm'] as const) expect(standIn, item).not.toContain(item)
    // the headwind and the hitch pace from the step's target or the rider's own last two minutes, never the FTP
    expect(standIn).toEqual(expect.arrayContaining(['dare-headwind', 'dare-hitch', 'dare-mosquito', 'dare-paparazzi', 'gift-tailwind']))
    expect(offerNow({ ...base, ftp: true })).toEqual(expect.arrayContaining([...ITEMS, 'dare-bolt', 'dare-wall', 'counter-storm']))
    const ask = (room: Partial<NonNullable<DareAsk['room']>>): DareAsk => ({ ...SENDER, room: { open: true, shield: null, offer: offerNow({ ...base, ftp: room.ftp }), line: [], mode: 'anytime', staked: true, ...room } })
    expect(dareProblem('boar-wild', 100, ask({ ftp: false }))).toBe('Jack hasn’t set an FTP yet, so nothing paced by it.')
    expect(dareProblem('dare-bolt', 50, ask({ ftp: false }))).toBe('Jack hasn’t set an FTP yet, so nothing paced by it.')
    expect(dareProblem('dare-headwind', 50, ask({ ftp: false }))).toBeNull()
    expect(dareProblem('boar-wild', 100, ask({}))).toBeNull()
  })

  it('come in ERG on any trainer, and an older app’s ERG-only rider still gets its reason', () => {
    const base: FitContext = { control: 'erg', power: true, cadence: true, rickshaw: false, ftpTest: false }
    for (const c of ['erg', 'slope', 'road', 'basic'] as const) expect(offerNow({ ...base, control: c })).toEqual(expect.arrayContaining([...ITEMS]))
    // an app before 2.21.4 keeps chases out of its offer and says why
    const room = { open: true, shield: null, offer: ['dare-bolt'], line: [], mode: 'anytime', staked: true, sim: false }
    expect(dareProblem('boar-razor', 200, { ...SENDER, room })).toBe('Jack’s trainer can’t take a chase in ERG.')
  })
})

describe('what the room hears of a chase', () => {
  it('without power shared, only how it’s going, which a watcher’s track follows a step at a time', () => {
    expect(chaseTrend(20, 18)).toBe('closing')
    expect(chaseTrend(20, 20.2)).toBe('holding')
    expect(chaseTrend(20, 22)).toBe('away')
    expect(trendGap(20, 'closing')).toBe(18.5)
    expect(trendGap(20, 'holding')).toBe(20)
    expect(trendGap(29.5, 'away')).toBe(GAP_START_M)
    // never drawn as caught from a trend alone (the rider's app says when it is)
    expect(trendGap(2.5, 'closing')).toBe(2)
    // a watcher's track fed from trends: closing a step a second from the start
    const t = new ChaseTrack(0)
    expect(t.last()).toBe(GAP_START_M)
    for (let k = 1; k <= 4; k++) t.push(k * 1000, trendGap(t.last(), 'closing'))
    expect(t.last()).toBe(GAP_START_M - 6)
    expect(t.gapAt(4000)).toBe(GAP_START_M - 6)
  })
})

describe('the chase', () => {
  /** Rides `item` for `s` seconds at `power` (a function of t), four readings a second. */
  const ride = (j: ChaseJudge, s: number, power: (t: number) => number | null) => {
    for (let t = 0; t <= s; t += 0.25) j.push(t, power(t))
  }

  it('keeps the boar where it started when the rider holds its pace, and lets it close when they don’t', () => {
    const hold = new ChaseJudge('boar-wild', 250, 75)
    ride(hold, 60, () => 225)
    expect(hold.gapM).toBeCloseTo(GAP_START_M, 0)
    expect(hold.verdict()).toBe('pass')
    const soft = new ChaseJudge('boar-wild', 250, 75)
    ride(soft, 60, () => 150)
    expect(soft.caught).not.toBeNull()
    expect(soft.caught!).toBeLessThan(40)
    expect(soft.verdict()).toBe('fail')
    // a little under for a minute still escapes: the 30 m are the rider's give
    const close = new ChaseJudge('boar-wild', 250, 75)
    ride(close, 60, () => 215)
    expect(close.verdict()).toBe('pass')
    expect(close.state(60).gap).toBeLessThan(1)
  })

  it('pulls away when the rider goes harder, and gains the same for a heavier rider pushing the same watts', () => {
    const hard = new ChaseJudge('boar-wild', 250, 75)
    ride(hard, 30, () => 300)
    expect(hard.gapM).toBeGreaterThan(GAP_START_M + 20)
    const light = new ChaseJudge('boar-wild', 250, 60)
    const heavy = new ChaseJudge('boar-wild', 250, 100)
    ride(light, 30, () => 200)
    ride(heavy, 30, () => 200)
    expect(light.gapM).toBeLessThan(GAP_START_M)
    expect(heavy.gapM).toBeLessThan(GAP_START_M)
  })

  it('never counts a missing reading as a loss, and calls off a chase with too few readings', () => {
    const gaps = new ChaseJudge('boar-wild', 250, 75)
    ride(gaps, 60, (t) => (t % 4 < 3 ? 225 : null))
    expect(gaps.gapM).toBeCloseTo(GAP_START_M, 0)
    expect(gaps.verdict()).toBe('pass')
    const sparse = new ChaseJudge('boar-wild', 250, 75)
    ride(sparse, 60, (t) => (t < 60 * (COVER_SHARE - 0.1) ? 225 : null))
    expect(sparse.verdict()).toBeNull()
    expect(new ChaseJudge('boar-wild', 250, 75).verdict()).toBeNull()
  })

  it('never closes on a rider who has stopped (no power, no cadence), however long: that’s the stop rule’s to call off', () => {
    const j = new ChaseJudge('boar-wild', 250, 75)
    for (let t = 0; t <= 20; t += 0.25) j.push(t, t < 5 ? 225 : 0, t < 5 ? 90 : 0)
    expect(j.caught).toBeNull()
    expect(j.gapM).toBeCloseTo(GAP_START_M, 0)
    // spinning with no load is still pedalling: zero watts with cadence lets it close
    const spin = new ChaseJudge('boar-wild', 250, 75)
    for (let t = 0; t <= 20; t += 0.25) spin.push(t, 0, 80)
    expect(spin.caught).not.toBeNull()
  })

  it('runs the Hogfather’s two legs, and a sibling a little faster', () => {
    expect(paceShare('boar-father', 10)).toBe(1.2)
    expect(paceShare('boar-father', 40)).toBe(0.9)
    expect(legAt('boar-father', 29.9)).toBe(0)
    expect(legAt('boar-father', 30)).toBe(1)
    expect(legEndS('boar-father', 0)).toBe(30)
    expect(legEndS('boar-father', 1)).toBe(90)
    expect(paceShare('boar-wild', 10, true)).toBeCloseTo(0.9 * SIBLING_PACE)
    const sib = new ChaseJudge('boar-wild', 250, 75, true)
    ride(sib, 60, () => 225)
    expect(sib.gapM).toBeLessThan(GAP_START_M - 5)
  })

  it('raises only ERG, to the watts the boar runs at, for that leg alone', () => {
    for (const c of ['slope', 'road', 'basic'] as const) expect(chaseOverlay('boar-wild', c, 250, 0)).toBeNull()
    const o = chaseOverlay('boar-wild', 'erg', 250, 0)!
    expect(o).toMatchObject({ ergScale: 1, ergFloorW: 225 })
    expect(o).not.toHaveProperty('until')
    expect(chaseOverlay('boar-father', 'erg', 250, 0)!.ergFloorW).toBe(300)
    expect(chaseOverlay('boar-father', 'erg', 250, 1)!.ergFloorW).toBe(225)
    // the trainer, the banner and the boar agree, a bigger sibling too
    for (const id of ITEMS) for (const sib of [false, true]) expect(chaseOverlay(id, 'erg', 263, 0, sib)!.ergFloorW).toBe(paceWatts(id, 0, 263, sib))
  })

  /**
   * A chase in ERG with the real controller and a trainer that takes a few seconds to bring its load up (and reads
   * `reads` of it): the rider only keeps pedalling. Laid leg by leg, as the dare host does.
   */
  function ergChase(item: ChaseItem, ftpW: number, wasW: number, { reads = 1, sib = false, kg = 75 } = {}) {
    const c = new TrainerController()
    let held = wasW
    const sent: number[] = []
    c.bind({ send: async (cmd) => (sent.push(cmd.kind === 'erg' ? cmd.watts : -1), 'ok') })
    c.setDesired({ mode: 'erg', watts: wasW })
    let now = 0
    const tick = () => {
      now += 250
      c.tick({ now, cadence: 88, power: held, hr: null, paused: false, speedMps: 8 })
      const e = c.snapshot.effective
      if (e.kind === 'erg') held += (e.watts * reads - held) * (1 - Math.exp(-0.25 / 3))
      return e
    }
    for (let k = 0; k < 60; k++) tick()
    const j = new ChaseJudge(item, ftpW, kg, sib, true)
    const from = now
    let leg = -1
    const asked: number[] = []
    while (now - from < j.effortS * 1000) {
      const t = (now - from) / 1000
      if (legAt(item, t) !== leg) {
        leg = legAt(item, t)
        c.setOverlay(chaseOverlay(item, 'erg', ftpW, leg, sib), (legEndS(item, leg) - t) * 1000 + OVERLAY_SPARE_MS)
      }
      const e = tick()
      asked.push(e.kind === 'erg' ? e.watts : -1)
      j.push((now - from) / 1000, held)
    }
    c.setOverlay(null)
    const after = tick()
    return { j, asked, after }
  }

  it('is escaped in ERG by a rider who just keeps pedalling: every boar, from an easy spin, on a slow trainer', () => {
    for (const item of ITEMS)
      for (const ftp of [150, 250, 380])
        for (const sib of [false, true]) {
          const { j, asked, after } = ergChase(item, ftp, Math.round(ftp * 0.45), { sib })
          expect(asked[0], item).toBe(paceWatts(item, 0, ftp, sib))
          expect(j.verdict(), `${item} at ${ftp} W`).toBe('pass')
          // and straight back to what the ride was asking
          expect(after).toEqual({ kind: 'erg', watts: Math.round(ftp * 0.45) })
        }
  })

  it('gives ERG the 5 % every dare does, so pedals reading a little under the trainer still escape', () => {
    expect(ERG_GIVE).toBe(PASS_SHARE)
    for (const item of ITEMS) for (const ftp of [150, 380]) expect(ergChase(item, ftp, Math.round(ftp * 0.45), { reads: 0.92 }).j.verdict(), item).toBe('pass')
    // soft-pedalling well under it is still caught
    expect(ergChase('boar-wild', 250, 110, { reads: 0.6 }).j.verdict()).toBe('fail')
  })

  it('never lowers a step that already asks more than the boar', () => {
    expect(ergChase('boar-piglet', 250, 240).asked.every((w) => w === 240)).toBe(true)
  })
})

describe('red eyes', () => {
  it('come on close, go off a little further back, and never change within a second', () => {
    const r = new RedLatch()
    expect(r.read(0, 0.5)).toBe(false)
    expect(r.read(100, 0.25)).toBe(true)
    // twitching back over the line straight away changes nothing
    expect(r.read(200, 0.4)).toBe(true)
    expect(r.read(100 + RED_HOLD_MS - 1, 0.4)).toBe(true)
    expect(r.read(100 + RED_HOLD_MS, 0.4)).toBe(false)
    // a gap sitting just over the on line never turns them on, and just under the off line never turns them off
    const s = new RedLatch()
    expect(s.read(0, 0.31)).toBe(false)
    expect(s.read(2_000, 0.2)).toBe(true)
    expect(s.read(4_000, 0.33)).toBe(true)
  })
})

describe('the track a chase is drawn from', () => {
  it('eases between the samples a little behind the clock, and holds the last', () => {
    const t = new ChaseTrack(0)
    expect(t.gapAt(0)).toBe(GAP_START_M)
    t.push(1_000, 30)
    t.push(2_000, 20)
    expect(t.gapAt(1_500)).toBeCloseTo(25)
    expect(t.gapAt(5_000)).toBe(20)
    expect(t.shareAt(5_000)).toBeCloseTo(gapShare(20))
    // a sample out of order is ignored; the ring keeps the newest
    t.push(1_500, 0)
    expect(t.gapAt(1_500)).toBeCloseTo(25)
    for (let k = 0; k < 40; k++) t.push(3_000 + k * 100, 10)
    expect(t.gapAt(10_000)).toBe(10)
  })
})

describe('names and words', () => {
  it('read a boar off the wire, leaving out anything odd', () => {
    expect(readBoarTag({ size: 'wild', name: 'Gary' })).toEqual({ size: 'wild', name: 'Gary' })
    expect(readBoarTag({ size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' })).toEqual({ size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' })
    expect(readBoarTag({ size: 'pink', name: 'Gary' })).toBeNull()
    expect(readBoarTag({ size: 'wild', name: '<b>' })).toBeNull()
    expect(readBoarTag(null)).toBeNull()
    expect(readHerd([{ size: 'wild', name: 'Gary' }, { size: 'nope' }, 3])).toEqual([{ size: 'wild', name: 'Gary' }])
  })

  it('say who the boar is, and what the crew wire says about a ride’s chases', () => {
    expect(boarLabel({ size: 'razorback', name: 'Gary' })).toBe('Gary the razorback')
    expect(boarLabel({ size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' })).toBe('Gareth, Gary’s brother')
    expect(boarLabel({ size: 'hogfather', name: 'Sir Oinksalot' })).toBe('Sir Oinksalot the Hogfather')
    expect(chaseWireLine('Jack', { escaped: [{ size: 'razorback', name: 'Gary' }], caught: [] })).toBe('Jack escaped Gary the razorback.')
    expect(chaseWireLine('Jack', { escaped: [{ size: 'piglet', name: 'Kevin' }, { size: 'razorback', name: 'Gary' }, { size: 'wild', name: 'Doug' }], caught: [] })).toBe('Jack escaped Gary the razorback and two more boars.')
    expect(chaseWireLine('Jack', { escaped: [], caught: [{ size: 'razorback', name: 'Big Tusk Tony' }] })).toBe('Big Tusk Tony the razorback caught Jack.')
    expect(chaseWireLine('Jack', { escaped: [], caught: [] })).toBeNull()
    expect(trophyWords(12, 3)).toBe('Boars escaped 12 · caught 3')
    expect(chaseWarnWords('boar-wild', { size: 'wild', name: 'Gary' }, 'Dana', false)).toBe('Gary the wild boar, from Dana, in 3… 2… 1.')
    expect(chaseWarnWords('boar-wild', { size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' }, 'Dana', true)).toBe('Double dare: Gary’s brother Gareth, from Dana, in 3… 2… 1.')
    expect(chaseWarnWords(STAMPEDE_ID, null, 'Dana', false)).toBe('A stampede, from the crowd, in 3… 2… 1.')
  })
})

describe('the earned titles', () => {
  it('are the database’s never-for-sale rows, granted at 25 boars and 10 bolts, and read as titles friends see', () => {
    // the boars' two (social's Arsonist is its own migration's, in the same shape)
    const ours = EARNED_TITLES.filter((t) => t.id === 'title-whisperer' || t.id === 'title-lightning')
    expect(ours.map((t) => t.id)).toEqual(['title-whisperer', 'title-lightning'])
    for (const t of ours) {
      expect(migration).toContain(`('${t.id}', null, 'keep', null, false, false)`)
      expect(titleText(t.id)).toBe(t.text)
      expect(flairSlot(t.id)).toBe('title')
    }
    expect(migration).toContain("if t.escaped >= 25 then")
    expect(migration).toContain("if t.grounded >= 10 then")
    expect(readFlair({ title: 'title-whisperer' }).title).toBe('Boar Whisperer')
    // never in the shop's own list (nothing buys them)
    for (const t of EARNED_TITLES) expect(SHOP.some((x) => x.id === t.id)).toBe(false)
  })
})
