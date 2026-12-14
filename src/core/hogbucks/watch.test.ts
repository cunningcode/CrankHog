import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ArrivalBoard, announceWords, BANNER_CAP, BANNER_MS, BUNCH_MS, joinNames, watchingWords } from './arrivals'
import { COMPLIMENT_LINES, complimentLine, complimentName } from './compliments'
import { addMoment, cloudArms, discoNow, fishtail, fogAmount, lightOn, liveMoments, MAX_MOMENTS, MOMENT_OF, momentMs, mustacheDrawn, phaseAt, PHASES, riderGesture, tossActOf, TREAT_FALL_MS, waveLift, waveSwing, type Moment } from './moments'
import { SHOP } from './shop'
import { COMPLIMENT_GAP_MS, COMPLIMENT_WAIT, DARE_MODES, mustacheUntilOf, readTossPrice, SWAPS_A_RIDE, readTrayPrices, SEND_GAP_MS, sendCost, sendProblem, SHAVE_ITEM, SHAVE_PRICE, takesGifts, TIP_MAX, TIP_SENDER_EARNED, TIPS_A_DAY, TOSS_ITEM, TOSS_PRICE, tossProblem, TRAY, trayItem } from './tray'
import { PET_ACT_S } from '../pixel-road/extras/pet-acts'
import { TRAY_ICONS } from './tray-icons'
import { BASELINE_MS, COAST_HOLD_MS, SPIN_HOLD_MS, WAVE_REST_MS, WaveWatch } from './wave'
import { violatesGuardrails } from '../persona/guardrails'
import { hasBlockedWords } from '../community/filter'

const migration = readFileSync(new URL('../../../supabase/migrations/20261223020000_hogbucks_watch.sql', import.meta.url), 'utf8')

describe('the watch tray’s catalogue', () => {
  it('has ids the database takes, none a shop item’s', () => {
    const ids = TRAY.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const i of TRAY) {
      expect(i.id).toMatch(/^[a-z][a-z0-9-]{1,39}$/)
      expect(SHOP.some((s) => s.id === i.id)).toBe(false)
      expect(MOMENT_OF[i.id], i.id).toBeTruthy()
      expect(TRAY_ICONS[i.id], i.id).toBeTruthy()
    }
  })

  it('charges what the database charges, and offers only what’s drawn: the migration seeds every item the same', () => {
    const rows = [...migration.matchAll(/\('([a-z0-9-]+)', (null|\d+), '([a-z]+)', (null|\d+), (true|false), (true|false)\)/g)].map((m) => ({
      id: m[1]!,
      price: m[2] === 'null' ? null : Number(m[2]),
      kind: m[3]!,
      days: m[4] === 'null' ? null : Number(m[4]),
      active: m[5] === 'true',
      secret: m[6] === 'true',
    }))
    const tray = rows.filter((r) => r.id !== SHAVE_ITEM)
    expect(tray.map((r) => r.id).sort()).toEqual(TRAY.map((i) => i.id).sort())
    for (const r of tray) {
      const i = trayItem(r.id)!
      // on the tray (active) exactly when it's ready; its kind and price the same
      expect([r.id, r.price, r.kind, r.active, r.secret]).toEqual([i.id, i.price, i.kind, i.ready, false])
    }
    // the mustache stays a day; the shave is the rider's to buy, at 300
    expect(rows.find((r) => r.id === 'prank-mustache')!.days).toBe(1)
    expect(rows.find((r) => r.id === SHAVE_ITEM)).toMatchObject({ price: SHAVE_PRICE, kind: 'shave', active: true })
  })

  it('has Ray’s prices, and pays the rider only the bottle and tips', () => {
    expect(Object.fromEntries(TRAY.map((i) => [i.id, i.price]))).toEqual({
      'gift-bottle': 10,
      'gift-tip': null,
      'gift-compliment': 20,
      'prank-cowbell': 5,
      'prank-confetti': 15,
      'prank-banana': 20,
      'prank-chicken': 25,
      'prank-fog': 40,
      'prank-disco': 60,
      'prank-swap': 80,
      'prank-mustache': 150,
    })
    expect(TRAY.filter((i) => i.toRider).map((i) => i.id)).toEqual(['gift-bottle', 'gift-tip'])
    // the database pays the rider for the same two
    expect(migration).toMatch(/to_rider := p\.kind = 'tip' or p\.item = 'gift-bottle'/)
  })

  it('knows the four modes, and lands gifts in every one but Off', () => {
    expect(DARE_MODES).toEqual(['off', 'pranks', 'wave', 'anytime'])
    expect(DARE_MODES.filter(takesGifts)).toEqual(['pranks', 'wave', 'anytime'])
  })
})

describe('sending from the tray', () => {
  const bottle = trayItem('gift-bottle')!
  const tip = trayItem('gift-tip')!
  const ok = { watching: true, takes: true, balance: 500, owed: 0, lastSentAt: 0, now: 10_000 }
  it('says why before the database does, in its words', () => {
    expect(sendProblem(bottle, 10, 0, ok)).toBeNull()
    expect(sendProblem(bottle, 10, 0, { ...ok, watching: false })).toMatch(/not in the room/)
    expect(sendProblem(bottle, 10, 0, { ...ok, takes: false })).toMatch(/turned gifts and pranks off/)
    expect(sendProblem(bottle, 10, 0, { ...ok, balance: 4 })).toBe('6 to go')
    expect(sendProblem(bottle, 10, 0, { ...ok, balance: -3 })).toMatch(/lost a dare/)
    expect(sendProblem(bottle, 10, 0, { ...ok, owed: 40 })).toMatch(/You owe 40/)
    expect(sendProblem(bottle, 10, 0, { ...ok, lastSentAt: ok.now - SEND_GAP_MS + 1 })).toMatch(/Slow down/)
  })
  it('says tips open only once the sender has earned 1,000 training; pranks are anyone’s', () => {
    expect(sendProblem(tip, null, 5, { ...ok, earned: TIP_SENDER_EARNED - 1 })).toMatch(/Tips open once you’ve earned 1,000 Hogbucks training/)
    expect(sendProblem(bottle, 10, 0, { ...ok, earned: 10 })).toMatch(/Tips open/)
    expect(sendProblem(bottle, 10, 0, { ...ok, earned: TIP_SENDER_EARNED })).toBeNull()
    expect(sendProblem(trayItem('prank-cowbell')!, 5, 0, { ...ok, earned: 0 })).toBeNull()
  })
  it('says to wait while the rider’s coach passes on the last compliment, and when a ride has had its coach swaps', () => {
    const compliment = trayItem('gift-compliment')!
    const swap = trayItem('prank-swap')!
    expect(sendProblem(compliment, 20, 0, { ...ok, complimentAt: ok.now - COMPLIMENT_GAP_MS + 1 })).toBe(COMPLIMENT_WAIT)
    expect(sendProblem(compliment, 20, 0, { ...ok, complimentAt: ok.now - COMPLIMENT_GAP_MS })).toBeNull()
    expect(sendProblem(swap, 80, 0, { ...ok, swaps: SWAPS_A_RIDE })).toMatch(/all the coach swaps one ride can take/)
    expect(sendProblem(swap, 80, 0, { ...ok, swaps: SWAPS_A_RIDE - 1 })).toBeNull()
    // nothing else waits on them
    expect(sendProblem(trayItem('prank-cowbell')!, 5, 0, { ...ok, complimentAt: ok.now, swaps: 9 })).toBeNull()
  })
  it('takes a whole tip of 1 to 1,000 and no more', () => {
    expect(sendCost(tip, null, 50)).toBe(50)
    for (const bad of [0, -5, 2.5, TIP_MAX + 1, Number.NaN]) expect(sendCost(tip, null, bad)).toBeNull()
    expect(sendProblem(tip, null, 0, ok)).toMatch(/A tip is 1 to 1,000/)
    expect(sendProblem(tip, null, 600, ok)).toBe('100 to go')
  })
  it('reads the database’s prices for its own items, ignoring nonsense', () => {
    const p = readTrayPrices([{ item: 'prank-fog', price: 45 }, { item: 'kit-googly', price: 1 }, { item: 'prank-disco', price: -1 }, { item: 'gift-bottle', price: 2.5 }])
    expect(p.get('prank-fog')).toBe(45)
    expect(p.get('prank-disco')).toBe(60)
    expect(p.get('gift-bottle')).toBe(10)
    expect(p.has('kit-googly' as never)).toBe(false)
  })
  it('knows when the mustache runs out', () => {
    expect(mustacheUntilOf([{ item: 'prank-mustache', until: 5_000 }], 1_000)).toBe(5_000)
    expect(mustacheUntilOf([{ item: 'prank-mustache', until: 500 }], 1_000)).toBeNull()
    expect(mustacheUntilOf([{ item: 'kit-googly', until: null }], 1_000)).toBeNull()
  })
})

describe('the server’s bounds on a send', () => {
  // the migration's own words: what hogbucks_send checks, in order, before it charges
  const send = migration.slice(migration.indexOf('create or replace function public.hogbucks_send'), migration.indexOf('-- Buying'))
  it('checks the room, the tray, the pace, the balance and the key, under the watcher’s lock, before charging', () => {
    const order = [
      "ref = 'send:' || p_key", // the same tap again
      'public.watch_guest(p_rider)', // in the room as it is now
      "kind in ('gift', 'prank', 'tip')", // on the tray
      'p_amount < 1 or p_amount > 1000', // a tip's bounds
      'pg_advisory_xact_lock', // the lock
      "dares is null or dares = 'off'", // the rider's Dares
      "riding_at > now() - interval '25 minutes'", // riding now
      "interval '2 seconds'", // the pace
      'today >= 300', // the day's sends
      'bal < 0', // below zero
      'coalesce(owes, 0) > 0', // owed
      'bal < cost', // never below zero by sending
      "values (me, 'send', -cost", // then the charge
      'realtime.send', // then the room
    ]
    let at = -1
    for (const o of order) {
      const i = send.indexOf(o, at + 1)
      expect(i, o).toBeGreaterThan(at)
      at = i
    }
  })
  it('keeps made-up friends from pooling tips: 1,500 a day to a rider, senders who trained 1,000 on a week-old account', () => {
    const at = (needle: string) => send.indexOf(needle)
    expect(TIPS_A_DAY).toBe(1_500)
    // the sender minimum and the mustache cap before the balance; the day's cap under the rider's lock, before the charge
    expect(at('l.user_id = me and l.earned')).toBeGreaterThan(at('today >= 300'))
    expect(at('meter < 1000')).toBeLessThan(at('bal < 0'))
    expect(at("u.created_at <= now() - interval '7 days'")).toBeLessThan(at('bal < 0'))
    expect(at("l.detail ->> 'item' = 'prank-mustache'")).toBeLessThan(at('bal < 0'))
    expect(at('taken + cost > 1500')).toBeGreaterThan(at('bal < cost'))
    expect(at('taken + cost > 1500')).toBeLessThan(at("values (me, 'send', -cost"))
    expect(send).toMatch(/has had all the tips they can take today/)
  })
  it('charges nobody for what wouldn’t play: a compliment 30 s after the last, three coach swaps a ride, under the rider’s lock', () => {
    const at = (needle: string) => send.indexOf(needle)
    expect(send).toMatch(/rider_lock := to_rider or p\.item in \('gift-compliment', 'prank-swap'\)/)
    expect(at("interval '30 seconds'")).toBeGreaterThan(at('pg_advisory_xact_lock'))
    expect(at("interval '30 seconds'")).toBeLessThan(at('bal < 0'))
    expect(at(">= 3 then")).toBeLessThan(at('bal < 0'))
    expect(send).toMatch(/still passing on the last one/)
    expect(send).toMatch(/all the coach swaps one ride can take/)
    // the room by a hash of its key, never the key in the ledger
    expect(send).toMatch(/left\(md5\(coalesce\(pr\.watch_key, ''\)\), 16\)/)
    expect(send).toMatch(/'room', room\)/)
  })
  it('tells the bets PR what a rider may stake: the piggy bank less the last 30 days’ tips, never an app’s to call', () => {
    expect(migration).toMatch(/function public\.hogbucks_wagerable\(p_user uuid\)/)
    expect(migration).toMatch(/greatest\(0, public\.hogbucks_balance\(p_user\) - coalesce/)
    expect(migration).toContain('revoke execute on function public.hogbucks_wagerable(uuid) from public, anon, authenticated;')
    expect(migration).not.toContain('grant execute on function public.hogbucks_wagerable')
    // and a blocked sender's mustache comes off free
    expect(migration).toContain('grant execute on function public.hogbucks_shave_blocked() to authenticated;')
  })
  it('credits the rider only for a tip or the bottle, paying their owed first, never in the lifetime meter', () => {
    expect(send).toMatch(/values \(p_rider, 'tip', cost/)
    expect(send).toMatch(/hogbucks_pay_owed\(p_rider, cost/)
    // the meter is only read (the sender minimum), never written: no row here is `earned`
    expect(send).not.toMatch(/insert into public\.hogbucks_ledger \([^)]*earned/)
  })
  it('lists every ledger kind there was, and the two new ones', () => {
    // rebuilt as a union (what the check allows, the kinds in use, and these), so a re-run keeps later kinds
    const kinds = migration.slice(migration.indexOf("c.conname = 'hogbucks_ledger_kind_check'"))
    expect(kinds).toMatch(/^c\.conname = 'hogbucks_ledger_kind_check'\s+union select l\.kind from public\.hogbucks_ledger l/)
    expect(kinds).toMatch(/union select unnest\(array\['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip'\]\)/)
    expect(kinds).toMatch(/execute format\('alter table public\.hogbucks_ledger add constraint hogbucks_ledger_kind_check check \(kind in \(%s\)\)', kinds\)/)
    expect(migration).not.toMatch(/alter table public\.hogbucks_ledger add constraint hogbucks_ledger_kind_check\s+check \(kind in \('/)
  })
  it('never sells what’s on the tray, and sells the shave only with a mustache to shave', () => {
    const buy = migration.slice(migration.indexOf('create or replace function public.hogbucks_buy'))
    expect(buy).toMatch(/p\.kind not in \('wear', 'keep', 'use', 'timed', 'shave'\)/)
    expect(buy).toMatch(/There''s no mustache to shave/)
    expect(buy).toMatch(/update public\.hogbucks_owned set until = now\(\) where user_id = me and item = 'prank-mustache'/)
  })
  it('keeps every new function off anon and internal, with no search path', () => {
    for (const fn of ['hogbucks_watch_mode(text)', 'hogbucks_send(uuid, text, integer, text)', 'watch_set(boolean, boolean)', 'hogbucks_buy(text, text)']) {
      expect(migration).toContain(`revoke execute on function public.${fn} from public, anon;`)
      expect(migration).toContain(`grant execute on function public.${fn} to authenticated;`)
    }
    for (const m of migration.matchAll(/create or replace function [^$]+\$\$/g)) expect(m[0], m[0].slice(0, 60)).toMatch(/security definer set search_path = ''/)
  })
})

describe('moments', () => {
  const m = (kind: Moment['kind'], at = 0, more: Partial<Moment> = {}): Moment => ({ id: `${kind}-${at}`, kind, from: 'dana', at, ...more })
  it('walks each moment through its phases, then lets it go', () => {
    for (const kind of Object.keys(PHASES) as Moment['kind'][]) {
      const x = m(kind, 1_000)
      expect(phaseAt(x, 999)).toBeNull()
      expect(phaseAt(x, 1_000)?.phase).toBe(PHASES[kind][0]![0])
      expect(phaseAt(x, 1_000 + momentMs(kind) - 1)?.phase).toBe(PHASES[kind].at(-1)![0])
      expect(phaseAt(x, 1_000 + momentMs(kind))).toBeNull()
    }
    expect(liveMoments([m('cowbell', 0), m('fog', 0)], 3_000).map((x) => x.kind)).toEqual(['fog'])
    expect(momentMs('fog')).toBe(60_000)
    expect(momentMs('chicken')).toBe(30_000)
    expect(momentMs('swap')).toBe(5 * 60_000)
  })

  it('plays a send once, carries a fog, disco or chicken on rather than stacking, and keeps 50 at most', () => {
    const fog = m('fog', 0)
    let list = addMoment([], fog, 0)
    expect(addMoment(list, fog, 0)).toBe(list)
    // half-way into its fade, another fog takes over from there, for its full length
    list = addMoment(list, { ...m('fog', 1_000), id: 'fog-2', from: 'sam' }, 1_000)
    expect(list.filter((x) => x.kind === 'fog')).toHaveLength(1)
    expect(fogAmount(list, 1_000)).toBeCloseTo(0.5)
    expect(list[0]!.from).toBe('sam')
    // well into the hold, it carries on from the hold
    list = addMoment(list, { ...m('fog', 40_000), id: 'fog-3' }, 40_000)
    expect(fogAmount(list, 40_000)).toBe(1)
    expect(fogAmount(list, 40_000 + 55_000)).toBe(1)
    expect(fogAmount(list, 40_000 + 57_000)).toBeCloseTo(0.5)
    // a chicken starts its 30 s again
    let ch = addMoment([], m('chicken', 0), 0)
    ch = addMoment(ch, { ...m('chicken', 20_000), id: 'ch-2' }, 20_000)
    expect(ch).toHaveLength(1)
    expect(phaseAt(ch[0]!, 45_000)).not.toBeNull()
    // pranks that don't lay a layer stack as they come; a flood keeps the newest 50
    let many: Moment[] = []
    for (let i = 0; i < 80; i++) many = addMoment(many, { id: `c${i}`, kind: 'confetti', from: 'dana', at: 0 }, 0)
    expect(many).toHaveLength(MAX_MOMENTS)
    expect(many.at(-1)!.id).toBe('c79')
  })

  it('gives the rider one gesture at a time: the banana beats the bottle, which beats a wave', () => {
    expect(riderGesture([m('wave', 0)], 500)?.kind).toBe('wave')
    expect(riderGesture([m('wave', 0), m('bottle', 0)], 1_350)?.kind).toBe('catch')
    expect(riderGesture([m('bottle', 0)], 2_000)?.kind).toBe('drink')
    expect(riderGesture([m('bottle', 0)], 3_100)?.kind).toBe('toss')
    expect(riderGesture([m('wave', 1_500), m('banana', 0)], 2_000)?.kind).toBe('wobble')
    expect(riderGesture([m('cowbell', 0)], 500)).toBeNull()
  })

  it('waves three times with the hand up, and holds it up still under Reduce Motion', () => {
    const len = 1.8
    let crossings = 0
    let prev = waveSwing(0.31, len)
    for (let t = 0.31; t < 1.5; t += 0.01) {
      const v = waveSwing(t, len)
      if (Math.sign(v) !== Math.sign(prev) && v !== 0) crossings++
      prev = v
    }
    expect(crossings).toBeGreaterThanOrEqual(5)
    expect(waveLift(0.9, len)).toBe(1)
    expect(waveSwing(0.9, len, true)).toBe(0)
    expect(waveLift(0, len, true)).toBe(1)
    expect(fishtail(0.4, 1.6, true)).toBe(0)
    expect(Math.abs(fishtail(1.6, 1.6))).toBeLessThan(1e-9)
  })

  it('rolls the fog in and out, with the bike light on all the while, and steps it in whole under Reduce Motion', () => {
    const f = [m('fog', 0)]
    expect(fogAmount(f, 1_000)).toBeCloseTo(0.5)
    expect(fogAmount(f, 30_000)).toBe(1)
    expect(fogAmount(f, 59_000)).toBeCloseTo(0.5)
    expect(fogAmount(f, 1_000, true)).toBe(1)
    expect(lightOn(f, 59_900)).toBe(true)
    expect(lightOn(f, 60_000)).toBe(false)
  })

  it('knows the disco’s sender and strength, and the mustache being drawn', () => {
    expect(discoNow([m('disco', 0)], 30_000)).toMatchObject({ amount: 1, from: 'dana' })
    expect(discoNow([m('disco', 0)], 61_000)).toBeNull()
    expect(mustacheDrawn([m('mustache', 0)], 750)).toBeCloseTo(0.5)
    expect(mustacheDrawn([m('mustache', 0)], 750, true)).toBe(1)
    expect(mustacheDrawn([m('mustache', 0)], 2_000)).toBeNull()
  })

  it('has the sender throw and ring, and the greeted clouds wave back', () => {
    expect(cloudArms([m('bottle', 0)], 'dana', 200)).toBe('throw')
    expect(cloudArms([m('bottle', 0)], 'sam', 200)).toBeNull()
    expect(cloudArms([m('cowbell', 0)], 'dana', 1_000)).toBe('ring')
    // a push to send the hype train on its way, then nothing while it rolls
    expect(cloudArms([m('hype', 0)], 'dana', 200)).toBe('throw')
    expect(cloudArms([m('hype', 0)], 'dana', 1_500)).toBeNull()
    const wave: Moment = { id: 'w', kind: 'wave', from: null, at: 0, to: ['sam'] }
    expect(cloudArms([wave], 'sam', 500)).toBe('wave')
    expect(cloudArms([wave], 'dana', 500)).toBeNull()
    // a friendly wave, greeting nobody new: everyone waves back
    expect(cloudArms([{ ...wave, to: [] }], 'dana', 500)).toBe('wave')
  })
})

describe('the hands-free wave', () => {
  /** Readings once a second at `rpm` from `from` for `secs`. */
  const feed = (w: WaveWatch, from: number, secs: number, rpm: (t: number) => number | null): number[] => {
    const fired: number[] = []
    for (let s = 0; s <= secs; s++) if (w.push({ t: from + s * 1000, cadence: rpm(s) })) fired.push(s)
    return fired
  }
  it('waves on a spin-up of 15 rpm over the last ten seconds, held for two', () => {
    const w = new WaveWatch({ handsFree: true, coast: false })
    // 12 s at 85, then 101
    const fired = feed(w, 0, 20, (s) => (s < 12 ? 85 : 101))
    expect(fired).toHaveLength(1)
    // the hold is two seconds: not before
    expect(fired[0]!).toBeGreaterThanOrEqual(12 + SPIN_HOLD_MS / 1000 - 1)
  })
  it('doesn’t wave for less than 15 up, for a moment’s spike, or from a standing start', () => {
    expect(feed(new WaveWatch({ handsFree: true, coast: false }), 0, 25, (s) => (s < 12 ? 85 : 98))).toHaveLength(0)
    expect(feed(new WaveWatch({ handsFree: true, coast: false }), 0, 25, (s) => (s === 13 ? 120 : 85))).toHaveLength(0)
    // setting off: the baseline was coasting, so it's not a wave
    expect(feed(new WaveWatch({ handsFree: true, coast: false }), 0, 25, (s) => (s < 12 ? 0 : 90))).toHaveLength(0)
    // not enough of a baseline yet
    expect(feed(new WaveWatch({ handsFree: true, coast: false }), 0, 6, (s) => (s < 3 ? 85 : 110))).toHaveLength(0)
  })
  it('waves once per spin-up, and again only after coming back down and resting', () => {
    const w = new WaveWatch({ handsFree: true, coast: false })
    const fired = feed(w, 0, 60, (s) => (s < 12 ? 85 : s < 30 ? 102 : s < 45 ? 85 : 102))
    expect(fired.length).toBe(2)
    expect(fired[1]! - fired[0]!).toBeGreaterThan(WAVE_REST_MS / 1000)
  })
  it('stays off with hands-free off', () => {
    expect(feed(new WaveWatch({ handsFree: false, coast: false }), 0, 20, (s) => (s < 12 ? 85 : 101))).toHaveLength(0)
  })
  it('waves on a coast of a second and a half only when the rider turned it on', () => {
    const coast = (on: boolean) => {
      const w = new WaveWatch({ handsFree: false, coast: on })
      const fired: number[] = []
      for (let t = 0; t <= 8_000; t += 250) if (w.push({ t, cadence: t < 5_000 ? 88 : 0 })) fired.push(t)
      return fired
    }
    expect(coast(false)).toHaveLength(0)
    const fired = coast(true)
    expect(fired).toHaveLength(1)
    expect(fired[0]! - 5_000).toBeGreaterThanOrEqual(COAST_HOLD_MS)
  })
  it('forgets everything on a pause', () => {
    const w = new WaveWatch({ handsFree: true, coast: false })
    feed(w, 0, 11, () => 85)
    w.reset()
    // the spin-up after the pause has no baseline yet
    expect(feed(w, 20_000, 3, () => 110)).toHaveLength(0)
    expect(BASELINE_MS).toBe(10_000)
  })
})

describe('arrivals', () => {
  it('words the banner and the coach’s line', () => {
    expect(joinNames(['Dana'])).toBe('Dana')
    expect(joinNames(['Mia', 'Sam', 'Priya'])).toBe('Mia, Sam and Priya')
    expect(watchingWords(['Dana'])).toBe('Dana is watching')
    expect(watchingWords(['Mia', 'Sam', 'Priya'])).toBe('Mia, Sam and Priya are watching')
    expect(announceWords(['Dana'])).toBe('Dana’s watching')
    expect(announceWords(['Mia', 'Sam'])).toBe('Mia and Sam are watching')
  })
  it('bunches arrivals within ten seconds into one banner', () => {
    const b = new ArrivalBoard()
    expect(b.arrive('m', 'Mia', 0)).toBe(true)
    b.arrive('s', 'Sam', 4_000)
    b.arrive('p', 'Priya', 4_000 + BUNCH_MS - 1)
    expect(b.bannerAt(15_000)?.who.map((a) => a.name)).toEqual(['Mia', 'Sam', 'Priya'])
  })
  it('starts a new banner after a gap, and lets one go after its time', () => {
    const b = new ArrivalBoard()
    b.arrive('m', 'Mia', 0)
    expect(b.bannerAt(BANNER_MS + 1)).toBeNull()
    b.arrive('s', 'Sam', BANNER_MS + 2)
    expect(b.bannerAt(BANNER_MS + 3)?.who.map((a) => a.name)).toEqual(['Sam'])
  })
  it('past three watching, a newcomer only adds to the count: no banner, no announcement', () => {
    const b = new ArrivalBoard()
    for (let i = 0; i < BANNER_CAP; i++) b.arrive(`w${i}`, `W${i}`, i)
    b.due(0)
    b.due(100_000)
    expect(b.arrive('late', 'Late', 200_000)).toBe(false)
    expect(b.bannerAt(200_001)).toBeNull()
    expect(b.due(300_000)).toEqual([])
    // still waiting to be greeted, though
    expect(b.waiting()).toContain('late')
  })
  it('says the first arrival at once and the rest of the bunch once it settles', () => {
    const b = new ArrivalBoard()
    b.arrive('m', 'Mia', 0)
    expect(b.due(0)).toEqual(['Mia'])
    b.arrive('s', 'Sam', 1_000)
    b.arrive('p', 'Priya', 2_000)
    expect(b.due(3_000)).toEqual([])
    expect(b.due(5_000)).toEqual(['Sam', 'Priya'])
    expect(b.due(9_000)).toEqual([])
  })
  it('greets everyone waiting with one wave, and nobody twice', () => {
    const b = new ArrivalBoard()
    b.arrive('m', 'Mia', 0)
    b.arrive('s', 'Sam', 1_000)
    expect(b.wave()).toEqual(['m', 's'])
    expect(b.bannerAt(2_000)).toBeNull()
    expect(b.wave()).toEqual([])
    b.arrive('p', 'Priya', 30_000)
    expect(b.wave()).toEqual(['p'])
    // someone who leaves and comes back is greeted again
    b.leave('m')
    b.arrive('m', 'Mia', 60_000)
    expect(b.waiting()).toEqual(['m'])
  })
})

describe('the coach compliment', () => {
  it('names the sender through the word filter, and never says what the guardrail stops', () => {
    expect(complimentLine('abc', 'Dana')).toContain('Dana')
    expect(complimentLine('abc', 'Dana')).toBe(complimentLine('abc', 'Dana'))
    expect(complimentName('   ')).toBe('A friend')
    expect(complimentName('x'.repeat(80)).length).toBeLessThanOrEqual(40)
    for (const line of COMPLIMENT_LINES) {
      expect(violatesGuardrails(line.replace('{name}', 'Dana'))).toBeNull()
      expect(hasBlockedWords(line.replace('{name}', 'Dana'))).toBe(false)
      expect(line).not.toMatch(/!/)
    }
  })
})

describe('a treat for their pet', () => {
  const w = { watching: true, takes: true, pet: true, fed: 10, balance: 500, owed: 0, lastSentAt: 0, now: 100_000 }

  it('is the shop’s treat at its price, the database’s where its list has it', () => {
    expect(SHOP.find((i) => i.id === TOSS_ITEM)?.price).toBe(TOSS_PRICE)
    expect(readTossPrice(null)).toBe(TOSS_PRICE)
    expect(readTossPrice([{ item: 'gift-tip', price: 9 }, { item: TOSS_ITEM, price: 60 }])).toBe(60)
    expect(readTossPrice([{ item: TOSS_ITEM, price: -1 }])).toBe(TOSS_PRICE)
  })

  it('says why it can’t go before the database does: no pet, full, the gift rules and the pace', () => {
    expect(tossProblem(50, w)).toBeNull()
    expect(tossProblem(50, { ...w, pet: false })).toBe('They don’t have a pet with them.')
    expect(tossProblem(50, { ...w, seated: true })).toBe('Their pet’s riding on the bike, out of reach.')
    expect(tossProblem(50, { ...w, fed: 50 })).toBe('Their pet can’t eat another bite.')
    expect(tossProblem(50, { ...w, takes: false })).toBe('They’ve turned gifts and pranks off.')
    expect(tossProblem(50, { ...w, watching: false })).toBe('You’re not in the room right now.')
    expect(tossProblem(50, { ...w, balance: 20 })).toBe('30 to go')
    expect(tossProblem(50, { ...w, owed: 5 })).toMatch(/^You owe 5/)
    expect(tossProblem(50, { ...w, lastSentAt: w.now - SEND_GAP_MS + 1 })).toBe('Slow down a little.')
  })

  it('plays as the pet’s toss for as long as the act lasts, the biscuit falling first', () => {
    const m: Moment = { id: 't1', kind: 'treat', from: 'a', at: 1_000 }
    expect(momentMs('treat')).toBe(PET_ACT_S.toss * 1000)
    expect(phaseAt(m, 1_000 + TREAT_FALL_MS / 2)?.phase).toBe('fall')
    expect(phaseAt(m, 1_000 + TREAT_FALL_MS + 10)?.phase).toBe('munch')
    expect(tossActOf([m], 1_500)).toEqual({ kind: 'toss', s: 0.5 })
    expect(tossActOf([m], 1_000 + PET_ACT_S.toss * 1000)).toBeNull()
    expect(tossActOf([], 1_500)).toBeNull()
    // the watcher's figure throws it
    expect(cloudArms([m], 'a', 1_200)).toBe('throw')
  })
})
