// Opt-in checks of Hogbucks' integrity (supabase/migrations/*_hogbucks.sql, src/cloud/hogbucks.ts) against a Supabase
// stack running on this machine, never the hosted project. Every record a rider's device writes is theirs to make up,
// so this is where the bounds live: a made-up workout can't mint more than the time it claims could, time pays once,
// the top zones are capped, deleting and adding back makes nothing, the FTP jackpot needs a real paid test ride, and
// friends see the meter only while it's shared. Sending from the watch tray (*_hogbucks_watch.sql) is bounded the same
// way: only a guest of the rider's room, only while they ride with Dares on, never below zero or while owed, once per
// tap, at a pace; a tip reaches the rider and pays off what they owe first. Sends tell the room through Realtime, so
// the stack needs it running:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks.live.test.ts
import { execFileSync } from 'node:child_process'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { CloudApi, type CloudConfig } from './api'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'
const DAY = 86_400_000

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

describe.skipIf(!LIVE)('Hogbucks against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `h${Date.now().toString(36)}`
  const who = ['cheat', 'friend'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const now = Date.now()
  let n = 0
  const put = async (w: Who, kind: string, key: string, data: Record<string, unknown>, deleted = false) => {
    await api[w].push([{ scope: 'data', kind, key, data: deleted ? null : data, blobPath: null, deleted, hash: `h${++n}`, changedAt: Date.now() + n, deviceId: 'live' }])
  }

  beforeAll(async () => {
    cfg = localStack()
    // everyone started earning 60 days ago
    sql(`update public.hogbucks_config set epoch = now() - interval '60 days'`)
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
      // accounts made today start today; these riders are older than Hogbucks
      sql(`update auth.users set created_at = now() - interval '400 days' where id = '${uid[w]}'`)
    }
    await api.cheat.community.addFriend(`friend-${run}@crankhog.test`)
    await api.friend.community.answerFriend(uid.cheat, true)
  }, 120_000)

  it('refuses a made-up ten-million-second workout, a future one, and more seconds than it lasted', async () => {
    const h = api.cheat.community.hogbucks
    await put('cheat', 'db:activities', 'mint', { startedAt: now - 30 * DAY, movingS: 10_000_000 })
    expect((await h.earn('db:activities', 'mint', [0, 0, 0, 0, 10_000_000], 'hr', 190)).reason).toBe('long')
    await put('cheat', 'db:activities', 'later', { startedAt: now - 60_000, movingS: 3600 })
    expect((await h.earn('db:activities', 'later', [0, 3600, 0, 0, 0], 'hr', 190)).reason).toBe('early')
    await put('cheat', 'db:activities', 'short', { startedAt: now - 20 * DAY, movingS: 600 })
    await expect(h.earn('db:activities', 'short', [0, 0, 0, 0, 3600], 'hr', 190)).rejects.toThrow(/More time in zones/)
  })

  it('refuses a workout under a minute, and pays a minute’s rounding over as the workout’s own length', async () => {
    const h = api.cheat.community.hogbucks
    await put('cheat', 'db:activities', 'blink', { startedAt: now - 25 * DAY, movingS: 0.001, maxHr: 200 })
    expect((await h.earn('db:activities', 'blink', [0, 0, 0, 0, 61], 'hr', 190)).reason).toBe('short')
    await put('cheat', 'db:activities', 'round', { startedAt: now - 24 * DAY, movingS: 600, maxHr: 160 })
    const r = await h.earn('db:activities', 'round', [0, 660, 0, 0, 0], 'hr', 190)
    // 600 s at Z2 is 20 (21 with a carry), never the 22 the extra minute would make
    expect(r.paid).toBeLessThanOrEqual(21)
  })

  it('pays only the part of a workout that doesn’t overlap time already paid', async () => {
    const h = api.cheat.community.hogbucks
    const at = now - 23 * DAY
    await put('cheat', 'db:activities', 'first', { startedAt: at, movingS: 3600, maxHr: 160 })
    await h.earn('db:activities', 'first', [0, 3600, 0, 0, 0], 'hr', 190)
    // starts 50 minutes in, an hour long: its first 10 minutes were paid already
    await put('cheat', 'db:activities', 'second', { startedAt: at + 3_000_000, movingS: 3600, maxHr: 160 })
    const r = await h.earn('db:activities', 'second', [0, 3600, 0, 0, 0], 'hr', 190)
    expect(r.paid).toBeGreaterThanOrEqual(99)
    expect(r.paid).toBeLessThanOrEqual(101)
  })

  it('caps what an hour can pay, however hard it says it was', async () => {
    const h = api.cheat.community.hogbucks
    // no heart rate or power: Zone 2 at most
    await put('cheat', 'db:activities', 'nohr', { startedAt: now - 19 * DAY, movingS: 3600 })
    expect((await h.earn('db:activities', 'nohr', [0, 0, 0, 0, 3600], 'hr', 190)).paid).toBeLessThanOrEqual(121)
    // a real-looking max heart rate: Zone 5 an hour and half the workout at most, the rest Zone 4 (30 min at 7, 30 at 5)
    await put('cheat', 'db:activities', 'hard', { startedAt: now - 18 * DAY, movingS: 3600, avgHr: 180, maxHr: 200 })
    expect((await h.earn('db:activities', 'hard', [0, 0, 0, 0, 3600], 'hr', 190)).paid).toBeLessThanOrEqual(361)
    // the record's own max heart rate bounds it: 160 of 190 is Zone 4
    await put('cheat', 'db:activities', 'steady', { startedAt: now - 22 * DAY, movingS: 3600, avgHr: 150, maxHr: 160 })
    expect((await h.earn('db:activities', 'steady', [0, 0, 0, 0, 3600], 'hr', 190)).paid).toBeLessThanOrEqual(301)
    // and the max it sends must be one
    await expect(h.earn('db:activities', 'steady', [0, 0, 0, 0, 3600], 'hr', 100)).rejects.toThrow(/Not a max heart rate/)
  })

  it('still pays a 2.3.0 app’s seven zones and LTHR as it did, Friel’s caps and all', async () => {
    // the app's own client sends five zones and a max; a 2.3.0 app sent seven and an LTHR, by name
    const client = (api.cheat as unknown as { client: SupabaseClient }).client
    await put('cheat', 'db:activities', 'old-app', { startedAt: now - 21 * DAY, movingS: 3600, avgHr: 180, maxHr: 200 })
    const { data, error } = await client.rpc('hogbucks_earn', { p_kind: 'db:activities', p_key: 'old-app', p_zone_s: [0, 0, 0, 0, 0, 0, 3600], p_basis: 'hr', p_lthr: 150 })
    expect(error).toBeNull()
    // 30 min of Z5c at most, Z5b and Z5c 40 % at most: 2,160 s at 5 and 1,440 at 7
    expect((data as { paid: number }).paid).toBeGreaterThanOrEqual(348)
    expect((data as { paid: number }).paid).toBeLessThanOrEqual(349)
    expect(sql(`select detail ->> 'zones' from public.hogbucks_ledger where user_id = '${uid.cheat}' and ref = 'workout:db:activities:old-app'`)).toBe('7')
  })

  it('pays time once: copies of a paid hour pay nothing, however many keys they come under', async () => {
    const h = api.cheat.community.hogbucks
    const at = now - 17 * DAY
    await put('cheat', 'db:activities', 'real', { startedAt: at, movingS: 3600, avgHr: 150, maxHr: 170 })
    expect((await h.earn('db:activities', 'real', [0, 3600, 0, 0, 0], 'hr', 190)).paid).toBe(120)
    for (let i = 0; i < 3; i++) {
      await put('cheat', 'db:activities', `copy-${i}`, { startedAt: at + i * 1000, movingS: 3600, avgHr: 150, maxHr: 170 })
      const r = await h.earn('db:activities', `copy-${i}`, [0, 3600, 0, 0, 0], 'hr', 190)
      expect(r.reason).toBe('twin')
      expect(r.twin).toBe('workout:db:activities:real')
    }
  })

  it('makes nothing from deleting a spent workout and adding it back', async () => {
    const h = api.cheat.community.hogbucks
    const before = (await h.me(false))!
    const at = now - 16 * DAY
    await put('cheat', 'db:activities', 'spend', { startedAt: at, movingS: 30_000, avgHr: 150, maxHr: 170 })
    const paid = (await h.earn('db:activities', 'spend', [0, 30_000, 0, 0, 0], 'hr', 190)).paid
    // spend it all (as the shop will), then delete the workout
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.cheat}', 'adjust', -${before.balance + paid}, 'live:spent:${run}')`)
    await put('cheat', 'db:activities', 'spend', {}, true)
    const mid = (await h.me(false))!
    expect(mid.balance).toBe(0)
    expect(mid.owed).toBe(paid)
    // add it back under a new key: it pays, but the owed comes out first
    await put('cheat', 'db:activities', 'spend-again', { startedAt: at, movingS: 30_000, avgHr: 150, maxHr: 170 })
    const again = await h.earn('db:activities', 'spend-again', [0, 30_000, 0, 0, 0], 'hr', 190)
    expect(again.paid).toBe(paid)
    expect(again.kept).toBe(0)
    expect((await h.me(false))!.balance).toBe(0)
    // the original restored under its own key is a twin of the copy; with the copy gone it pays again, under its next ref
    await put('cheat', 'db:activities', 'spend', { startedAt: at, movingS: 30_000, avgHr: 150, maxHr: 170 })
    expect((await h.earn('db:activities', 'spend', [0, 30_000, 0, 0, 0], 'hr', 190)).reason).toBe('twin')
    await put('cheat', 'db:activities', 'spend-again', {}, true)
    const restored = await h.earn('db:activities', 'spend', [0, 30_000, 0, 0, 0], 'hr', 190)
    expect(restored.ref).toBe('workout:db:activities:spend#2')
  })

  it('pays a Garmin Connect activity from what Garmin pushed, and never one workout twice across Garmin, intervals.icu and CrankHog', async () => {
    const h = api.cheat.community.hogbucks
    // what the webhook keeps (garmin_activities is the server's, never a rider's to write)
    const garmin = (id: string, at: number, secs: number, extra = '') =>
      sql(`insert into public.garmin_activities (user_id, activity_id, started_at, data) values ('${uid.cheat}', '${id}', to_timestamp(${at / 1000}),
        '{"activityId": "${id}", "type": "ROAD_BIKING", "start": ${at / 1000}, "durationS": ${secs}, "movingS": ${secs}, "avgHr": 150, "maxHr": 170, "device": "Forerunner 965"${extra}}'::jsonb)`)
    const row = (id: string, at: number) => put('cheat', 'db:garminActivities', `garmin-${id}`, { startedAt: at, movingS: 3600, maxHr: 999, source: 'garmin', group: 'ride' })
    const hour = [0, 3600, 0, 0, 0]
    // a row Garmin never pushed pays nothing, whatever it says
    await row('g0', now - 15 * DAY)
    expect((await h.earn('db:garminActivities', 'garmin-g0', hour, 'hr', 190)).reason).toBe('gone')
    // 1. Garmin first, then intervals.icu's copy: the copy is a twin, across record kinds
    const a1 = now - 15 * DAY + 3 * 3_600_000
    garmin('g1', a1, 3600)
    await row('g1', a1)
    const g1 = await h.earn('db:garminActivities', 'garmin-g1', hour, 'hr', 190)
    expect(g1.paid).toBe(120)
    await put('cheat', 'db:activities', 'icu-g1', { startedAt: a1 + 20_000, movingS: 3580, avgHr: 150, maxHr: 170 })
    const copy = await h.earn('db:activities', 'icu-g1', [0, 3580, 0, 0, 0], 'hr', 190)
    expect(copy.reason).toBe('twin')
    expect(copy.twin).toBe('workout:db:garminActivities:garmin-g1')
    // 2. the swap: intervals.icu's copy paid, Garmin's row takes its place, the copy is deleted: the payment moves, nothing is taken back
    const a2 = now - 14 * DAY
    await put('cheat', 'db:activities', 'icu-g2', { startedAt: a2, movingS: 3600, avgHr: 150, maxHr: 170 })
    expect((await h.earn('db:activities', 'icu-g2', hour, 'hr', 190)).paid).toBe(120)
    const before = (await h.me(false))!
    garmin('g2', a2 + 10_000, 3600)
    await row('g2', a2)
    await put('cheat', 'db:activities', 'icu-g2', {}, true)
    expect((await h.me(false))!.earned).toBe(before.earned)
    expect((await h.earn('db:garminActivities', 'garmin-g2', hour, 'hr', 190)).reason).toBe('paid')
    expect((await h.paidRefs(a2 - DAY)).find((r) => r.ref === 'workout:db:garminActivities:garmin-g2')?.status).toBe('paid')
    const listed = (await h.ledger(undefined, 200)).find((r) => r.ref === 'workout:db:activities:icu-g2')
    expect(listed?.detail?.credit).toBe('Garmin Forerunner 965')
    // 3. disconnecting takes Garmin's back; intervals.icu's copies brought back pay once more, never twice
    sql(`select public.garmin_drop_activities('${uid.cheat}')`)
    expect((await h.me(false))!.earned).toBe(before.earned - 240)
    await put('cheat', 'db:activities', 'icu-g2', { startedAt: a2, movingS: 3600, avgHr: 150, maxHr: 170 })
    expect((await h.earn('db:activities', 'icu-g2', hour, 'hr', 190)).ref).toBe('workout:db:activities:icu-g2#2')
    expect((await h.earn('db:activities', 'icu-g2', hour, 'hr', 190)).reason).toBe('paid')
    expect((await h.earn('db:activities', 'icu-g1', [0, 3580, 0, 0, 0], 'hr', 190)).paid).toBeGreaterThan(0)
    // one payment each again (the 3,580 s copy pays 119 and its fraction carries)
    expect((await h.me(false))!.earned - (before.earned - 240)).toBeGreaterThanOrEqual(239)
    expect((await h.me(false))!.earned - (before.earned - 240)).toBeLessThanOrEqual(240)
    // 4. a CrankHog ride recorded on the watch too: the ride is paid, Garmin's copy is its twin
    const a4 = now - 13 * DAY
    await put('cheat', 'db:rides', 'watch-ride', { startedAt: a4, movingS: 3600, simulated: false, avgHr: 150, maxHr: 170, maxPower: 300, athlete: { ftpW: 250 } })
    expect((await h.earn('db:rides', 'watch-ride', hour, 'hr', 190)).paid).toBe(120)
    garmin('g4', a4 - 30_000, 3660)
    await row('g4', a4)
    const g4 = await h.earn('db:garminActivities', 'garmin-g4', [0, 3660, 0, 0, 0], 'hr', 190)
    expect(g4.reason).toBe('twin')
    expect(g4.twin).toBe('workout:db:rides:watch-ride')
    // 5. two devices asking at once: paid once
    const a5 = now - 12 * DAY
    garmin('g5', a5, 3600)
    await row('g5', a5)
    const both = await Promise.all([h.earn('db:garminActivities', 'garmin-g5', hour, 'hr', 190), h.earn('db:garminActivities', 'garmin-g5', hour, 'hr', 190)])
    expect(both.map((r) => r.paid).sort()).toEqual([0, 120])
    // no backpay: from before the account was made (400 days back here)
    garmin('g6', now - 500 * DAY, 3600)
    await row('g6', now - 500 * DAY)
    expect((await h.earn('db:garminActivities', 'garmin-g6', hour, 'hr', 190)).reason).toBe('before')
  })

  it('pays the FTP jackpot only for a real, paid test ride, a little at a time', async () => {
    const h = api.cheat.community.hogbucks
    await put('cheat', 'db:ftpHistory', 'live.1', { ftpW: 2000, date: now - 10 * DAY, source: 'test-ramp' })
    expect((await h.ftp('live.1')).paid).toBe(0)
    const at = now - 9 * DAY
    await put('cheat', 'db:rides', 'test-ride', { startedAt: at, movingS: 1800, simulated: false, maxHr: 185, athlete: { ftpW: 250 }, ftpTest: { ftpW: 330 } })
    await put('cheat', 'db:ftpHistory', 'live.2', { ftpW: 330, date: at + 1_900_000, source: 'test-ramp', rideId: 'test-ride' })
    expect((await h.ftp('live.2')).paid).toBe(0)
    await h.earn('db:rides', 'test-ride', [0, 1800, 0, 0, 0], 'hr', 190)
    const r = await h.ftp('live.2')
    // from the ride's own 250 W, at most 30 W a test
    expect(r.paid).toBe(300)
    expect(r.to).toBe(280)
  })

  it('shows friends the meter only while it’s shared, and never the balance or the day they started', async () => {
    expect(await api.friend.community.hogbucks.card(uid.cheat)).toBeNull()
    // never to a stranger, whatever the card says
    const stranger = new CloudApi(cfg, memoryStorage())
    const email = `stranger-${run}@crankhog.test`
    const at = Date.now()
    await stranger.sendCode(email)
    await stranger.verifyCode(email, await codeFor(cfg.mail, email, at))
    sql(`update public.profiles set card = '{"meter": true}'::jsonb where user_id = '${uid.cheat}'`)
    expect(await stranger.community.hogbucks.card(uid.cheat)).toBeNull()
    sql(`update public.profiles set card = '{"meter": true}'::jsonb where user_id = '${uid.cheat}'`)
    const card = await api.friend.community.hogbucks.card(uid.cheat)
    expect(card?.earned).toBeGreaterThan(0)
    expect(card).not.toHaveProperty('balance')
    expect(card?.startedMonth).toMatch(/^\d{4}-\d{2}$/)
    sql(`update public.profiles set share_rides = false where user_id = '${uid.cheat}'`)
    expect(await api.friend.community.hogbucks.card(uid.cheat)).toBeNull()
  })
})

// each test waits out the send pace a few times (`pace`, 2.1 s), past the default 5 s
describe.skipIf(!LIVE)('sending from the watch tray, against a local Supabase', { timeout: 30_000 }, () => {
  let cfg: CloudConfig & { mail: string }
  const run = `t${Date.now().toString(36)}`
  const who = ['rider', 'watcher', 'idle', 'stranger', 'newbie'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const pace = () => new Promise((r) => setTimeout(r, 2_100))
  const key = (k: string) => `${run}-${k}`
  const balance = async (w: Who) => (await api[w].community.hogbucks.me(false))!.balance

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
      // everyone's wallet, and the watcher something to spend
      await a.community.hogbucks.me(false)
    }
    for (const w of ['watcher', 'idle', 'newbie'] as const) {
      await api.rider.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.rider, true)
    }
    // the watcher has trained (1,500 on the meter) on an account older than a week, so they may tip; 2,000 more to
    // spend, enough to reach the rider's 1,500-a-day tip cap before their own balance
    // The newbie's account is new and their meter empty: pranks only
    sql(`update auth.users set created_at = now() - interval '400 days' where id in ('${uid.watcher}', '${uid.rider}')`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid.watcher}', 'earn', 1500, true, 'live:earned:${run}')`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.watcher}', 'adjust', 2000, 'live:give:${run}')`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.newbie}', 'adjust', 500, 'live:give-newbie:${run}')`)
    // the rider rides with their room open and Dares after a wave; the watcher joins
    await api.rider.watch.setRoom(true, true)
    await api.rider.community.hogbucks.watchMode('wave')
    await api.rider.community.setRiding(true)
    await api.watcher.watch.join(uid.rider)
  }, 120_000)

  it('refuses a stranger, and a friend who isn’t in the room', async () => {
    await expect(api.stranger.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('s1'))).rejects.toThrow(/not watching/)
    await expect(api.idle.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('i1'))).rejects.toThrow(/not watching/)
    // nor anyone sending to themselves
    await expect(api.rider.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('r1'))).rejects.toThrow(/not watching/)
  })

  it('refuses while the rider’s Dares are Off, and while a new room hasn’t heard them yet', async () => {
    await api.rider.community.hogbucks.watchMode('off')
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('off'))).rejects.toThrow(/turned gifts and pranks off/)
    // a new room forgets them until the rider's app says them again (an app from before the tray never does)
    await api.rider.community.hogbucks.watchMode('anytime')
    await api.rider.watch.setRoom(true, true)
    await api.watcher.watch.join(uid.rider)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('new-room'))).rejects.toThrow(/turned gifts and pranks off/)
    await api.rider.community.hogbucks.watchMode('wave')
  })

  it('refuses what isn’t on the tray, a price it wasn’t shown, and a tip out of bounds; and never sells the tray', async () => {
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'kit-googly', 300, key('shop'))).rejects.toThrow(/isn.t on the tray/)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-fog', 1, key('cheap'))).rejects.toThrow(/costs 40 now/)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 1001, key('big'))).rejects.toThrow(/A tip is 1 to 1,000/)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 0, key('zero'))).rejects.toThrow(/A tip is 1 to 1,000/)
    await expect(api.watcher.community.hogbucks.buy('prank-fog', key('buy'))).rejects.toThrow(/isn.t for sale/)
  })

  it('refuses more than the piggy bank has, and anything while a deleted workout is owed for', async () => {
    const before = await balance('watcher')
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.watcher}', 'adjust', ${3 - before}, 'live:drain:${run}')`)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('poor'))).rejects.toThrow(/2 to go/)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.watcher}', 'adjust', ${before - 3}, 'live:refill:${run}')`)
    sql(`update public.hogbucks_wallets set owed = 5 where user_id = '${uid.watcher}'`)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('owed'))).rejects.toThrow(/You owe 5/)
    sql(`update public.hogbucks_wallets set owed = 0 where user_id = '${uid.watcher}'`)
    expect(await balance('watcher')).toBe(before)
  })

  it('sends once per tap: the same key again sends nothing more and says what it sent; and holds the pace', async () => {
    const before = await balance('watcher')
    const first = await api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('twice'))
    expect(first).toMatchObject({ item: 'prank-cowbell', amount: 5, balance: before - 5, again: false })
    const again = await api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('twice'))
    expect(again).toMatchObject({ id: first.id, item: 'prank-cowbell', amount: 5, balance: before - 5, again: true })
    expect(sql(`select count(*) from public.hogbucks_ledger where user_id = '${uid.watcher}' and ref = 'send:${key('twice')}'`)).toBe('1')
    // another tap inside two seconds
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('fast'))).rejects.toThrow(/Slow down/)
    expect(await balance('watcher')).toBe(before - 5)
    await pace()
  })

  it('gives a tip to the rider, paying off what they owe first, never in their lifetime meter', async () => {
    const rider = (await api.rider.community.hogbucks.me(false))!
    sql(`update public.hogbucks_wallets set owed = 30 where user_id = '${uid.rider}'`)
    await api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 50, key('tip'))
    const after = (await api.rider.community.hogbucks.me(false))!
    expect(after.balance).toBe(rider.balance + 20)
    expect(after.owed).toBe(0)
    expect(after.earned).toBe(rider.earned)
    expect(sql(`select string_agg(kind || ' ' || amount, ', ' order by id) from public.hogbucks_ledger where user_id = '${uid.rider}' and ref like '%${key('tip')}'`)).toBe('tip 50, repay -30')
    await pace()
    // the bottle's 10 goes to the rider too; a prank's price goes to nobody
    const mid = await balance('rider')
    await api.watcher.community.hogbucks.send(uid.rider, 'gift-bottle', 10, key('bottle'))
    expect(await balance('rider')).toBe(mid + 10)
    await pace()
    await api.watcher.community.hogbucks.send(uid.rider, 'prank-confetti', 15, key('confetti'))
    expect(await balance('rider')).toBe(mid + 10)
    await pace()
  })

  it('draws a mustache on the rider for a day, which they can pay 300 to shave off, once', async () => {
    await api.watcher.community.hogbucks.send(uid.rider, 'prank-mustache', 150, key('mustache'))
    const owned = await api.rider.community.hogbucks.owned()
    const m = owned.find((o) => o.item === 'prank-mustache')!
    expect(m.until! - Date.now()).toBeGreaterThan(23 * 3_600_000)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.rider}', 'adjust', 300, 'live:shave:${run}')`)
    await api.rider.community.hogbucks.buy('mustache-shave', key('shave'))
    const shaved = (await api.rider.community.hogbucks.owned()).find((o) => o.item === 'prank-mustache')!
    expect(shaved.until!).toBeLessThanOrEqual(Date.now() + 5_000)
    await expect(api.rider.community.hogbucks.buy('mustache-shave', key('shave-2'))).rejects.toThrow(/no mustache to shave/)
    // one a day from each sender to each rider: never straight back on after a shave, for half the shave's price
    // (after the pace, which is checked first)
    await pace()
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-mustache', 150, key('mustache-2'))).rejects.toThrow(/drawn on rider once today already/)
    await pace()
  })

  it('takes 1,500 in tips a day for a rider at most, the bottle included, and says how much more', async () => {
    // 60 so far today (a 50 tip and the bottle)
    await api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 1000, key('big-1'))
    await pace()
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 1000, key('big-2'))).rejects.toThrow(/rider can take 440 more in tips today/)
    await api.watcher.community.hogbucks.send(uid.rider, 'gift-tip', 440, key('big-3'))
    await pace()
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'gift-bottle', 10, key('big-4'))).rejects.toThrow(/rider has had all the tips they can take today/)
    // pranks still go
    await api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('big-5'))
    await pace()
  })

  it('lets only a sender who trained 1,000 on a week-old account tip; anyone in the room can prank', async () => {
    // into the room as it is now (the Dares test gave it a new key)
    await api.newbie.watch.join(uid.rider)
    await expect(api.newbie.community.hogbucks.send(uid.rider, 'gift-bottle', 10, key('n1'))).rejects.toThrow(/earned 1,000 Hogbucks training/)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid.newbie}', 'earn', 1000, true, 'live:earned-newbie:${run}')`)
    await expect(api.newbie.community.hogbucks.send(uid.rider, 'gift-tip', 5, key('n2'))).rejects.toThrow(/account is a week old/)
    await api.newbie.community.hogbucks.send(uid.rider, 'prank-mustache', 150, key('n3'))
  })

  it('charges nobody for what wouldn’t play: one compliment every 30 s from anyone, three coach swaps a ride', async () => {
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.watcher}', 'adjust', 1000, 'live:swaps:${run}')`)
    // past the newbie's pace (their mustache just now)
    await pace()
    await api.watcher.community.hogbucks.send(uid.rider, 'gift-compliment', 20, key('c1'))
    const before = await balance('newbie')
    await expect(api.newbie.community.hogbucks.send(uid.rider, 'gift-compliment', 20, key('c2'))).rejects.toThrow(/still passing on the last one/)
    expect(await balance('newbie')).toBe(before)
    for (let i = 0; i < 3; i++) {
      await pace()
      await api.watcher.community.hogbucks.send(uid.rider, 'prank-swap', 80, key(`swap-${i}`))
    }
    await pace()
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-swap', 80, key('swap-4'))).rejects.toThrow(/all the coach swaps one ride can take/)
    await expect(api.newbie.community.hogbucks.send(uid.rider, 'prank-swap', 80, key('swap-5'))).rejects.toThrow(/all the coach swaps one ride can take/)
    // the room's key never goes in the ledger, only a hash of it
    expect(sql(`select count(*) from public.hogbucks_ledger where user_id = '${uid.watcher}' and detail ->> 'room' = (select watch_key from public.profiles where user_id = '${uid.rider}')`)).toBe('0')
  })

  it('takes a blocked sender’s mustache off free', async () => {
    const before = await balance('rider')
    expect(await api.rider.community.hogbucks.shaveBlocked()).toBe(false)
    await api.rider.community.block(uid.newbie)
    expect(await api.rider.community.hogbucks.shaveBlocked()).toBe(true)
    const m = (await api.rider.community.hogbucks.owned()).find((o) => o.item === 'prank-mustache')!
    expect(m.until!).toBeLessThanOrEqual(Date.now() + 5_000)
    expect(await balance('rider')).toBe(before)
  })

  it('tells the bets PR what the rider may stake: the piggy bank less the last 30 days’ tips', async () => {
    const tips = Number(sql(`select coalesce(sum(amount), 0) from public.hogbucks_ledger where user_id = '${uid.rider}' and kind = 'tip'`))
    expect(tips).toBe(1_500)
    expect(Number(sql(`select public.hogbucks_wagerable('${uid.rider}')`))).toBe(Math.max(0, (await balance('rider')) - tips))
  })

  it('refuses once the rider has stopped riding', async () => {
    await api.rider.community.setRiding(false)
    await expect(api.watcher.community.hogbucks.send(uid.rider, 'prank-cowbell', 5, key('stopped'))).rejects.toThrow(/not riding right now/)
  })
})

describe.skipIf(!LIVE)('dares, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `d${Date.now().toString(36)}`
  const who = ['rider', 'watcher', 'other', 'newbie'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const key = (k: string) => `${run}-${k}`
  const balance = async (w: Who) => (await api[w].community.hogbucks.me(false))!.balance
  const OFFER = ['dare-bolt', 'dare-headwind', 'dare-wall', 'dare-hitch', 'dare-mosquito', 'gift-tailwind', 'counter-storm']
  // a dare's clock moved back by the database's own clock, so its end has come, or its sender's cooldown has passed
  const age = (id: string, s: number) => sql(`update public.hogbucks_dares set sent_at = sent_at - interval '${s} seconds', started_at = started_at - interval '${s} seconds', ends_at = ends_at - interval '${s} seconds' where id = '${id}'`)
  const cool = () => sql(`update public.hogbucks_dares set sent_at = sent_at - interval '11 minutes', started_at = started_at - interval '11 minutes' where rider = '${uid.rider}' and status not in ('held', 'running', 'pool')`)
  let n = 0
  const put = async (w: Who, kind: string, k: string, data: Record<string, unknown>) => {
    await api[w].push([{ scope: 'data', kind, key: k, data, blobPath: null, deleted: false, hash: `h${++n}`, changedAt: Date.now() + n, deviceId: 'live' }])
  }

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
      await a.community.hogbucks.me(false)
    }
    for (const w of ['watcher', 'other', 'newbie'] as const) {
      await api.rider.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.rider, true)
    }
    // everyone but the newbie has a ride in CrankHog that paid 1,200, on an account older than a week
    sql(`update auth.users set created_at = now() - interval '400 days' where id in ('${uid.watcher}', '${uid.rider}', '${uid.other}')`)
    // (dated today, as a real workout's row is, so the hungry hog sleeps)
    for (const w of ['rider', 'watcher', 'other'] as const) sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, dated, ref) values ('${uid[w]}', 'earn', 1200, true, now(), 'workout:db:rides:live-${w}-${run}')`)
    // and started earning long ago, so the rider's ride below pays
    sql(`update public.hogbucks_wallets set started_at = now() - interval '60 days' where user_id = '${uid.rider}'`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.newbie}', 'adjust', 500, 'live:give-newbie:${run}')`)
    await api.rider.watch.setRoom(true, true)
    await api.rider.community.hogbucks.watchMode('wave')
    await api.rider.community.setRiding(true)
    for (const w of ['watcher', 'other', 'newbie'] as const) await api[w].watch.join(uid.rider)
  }, 120_000)

  it('refuses a stranger to the room, a rider whose app hasn’t said, After I wave before the wave, shields and what doesn’t fit', async () => {
    await expect(api.rider.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('self'))).rejects.toThrow(/not watching/)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('nogate'))).rejects.toThrow(/can.t take dares right now/)
    await api.rider.community.hogbucks.dareGate(false, false, 180, OFFER)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('nowave'))).rejects.toThrow(/Dares open once rider waves/)
    await api.rider.community.hogbucks.dareGate(true, true, 180, OFFER)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('shield'))).rejects.toThrow(/shields are up/)
    await api.rider.community.hogbucks.dareGate(true, false, 180, OFFER)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-paparazzi', false, 60, key('fit'))).rejects.toThrow(/doesn.t fit/)
  })

  it('makes everyone wait out their first 20 seconds in the room', async () => {
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('grace'))).rejects.toThrow(/first 20/)
    sql(`update public.watch_guests set joined_at = now() - interval '30 seconds' where rider = '${uid.rider}'`)
  })

  it('lets a sender dare after one ride in CrankHog, however new their account and little it paid', async () => {
    await expect(api.newbie.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('n1'))).rejects.toThrow(/first ride in CrankHog/)
    expect((await api.newbie.community.hogbucks.me(false))!.rode).toBe(false)
    // 1,000 on the meter from something else (a run) doesn't open them
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid.newbie}', 'earn', 1000, true, 'workout:db:activities:live-run-${run}')`)
    await expect(api.newbie.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('n2'))).rejects.toThrow(/first ride in CrankHog/)
    // one ride here does, on an account minutes old (the rider's side reads the same bar)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid.newbie}', 'earn', 12, true, 'workout:db:rides:live-newbie-${run}')`)
    expect((await api.newbie.community.hogbucks.me(false))!.rode).toBe(true)
    expect(sql(`select public.hogbucks_dare_bar('${uid.newbie}')`)).toBe('t')
    // and a ride taken back (deleted) no longer counts
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid.newbie}', 'clawback', -12, true, 'clawback:workout:db:rides:live-newbie-${run}')`)
    expect(sql(`select public.hogbucks_dare_bar('${uid.newbie}')`)).toBe('f')
    expect((await api.newbie.community.hogbucks.me(false))!.rode).toBe(false)
  })

  it('holds both stakes, plays once per tap, and pays a pass to the rider (never in the meter)', async () => {
    const [w0, r0] = [await balance('watcher'), await balance('rider')]
    const d = await api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('bolt'))
    expect(await balance('watcher')).toBe(w0 - 50)
    expect(await balance('rider')).toBe(r0 - 50)
    expect((await api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('bolt'))).again).toBe(true)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-wall', false, 120, key('cool'))).rejects.toThrow(/two minutes/)
    await expect(api.watcher.community.hogbucks.dareResult(d.id, 'pass')).rejects.toThrow(/isn.t one of your dares/)
    await api.rider.community.hogbucks.dareStart(d.id)
    await expect(api.rider.community.hogbucks.dareResult(d.id, 'pass')).rejects.toThrow(/Too soon/)
    age(d.id, 14)
    const r = await api.rider.community.hogbucks.dareResult(d.id, 'pass')
    expect(r).toMatchObject({ status: 'passed', won: 50 })
    expect(await balance('rider')).toBe(r0 + 50)
    expect((await api.rider.community.hogbucks.me(false))!.earned).toBe(1200)
  })

  it('fails a dare the rider ends, and gives every stake back for a safety stop or no word in time', async () => {
    cool()
    const [w0, r0] = [await balance('other'), await balance('rider')]
    const wall = await api.other.community.hogbucks.dare(uid.rider, 'dare-wall', false, 120, key('wall'))
    await api.rider.community.hogbucks.dareStart(wall.id)
    expect(await api.rider.community.hogbucks.dareResult(wall.id, 'fail')).toMatchObject({ status: 'failed', won: -120 })
    expect(await balance('other')).toBe(w0 + 120)
    expect(await balance('rider')).toBe(r0 - 120)
    cool()
    const hitch = await api.other.community.hogbucks.dare(uid.rider, 'dare-hitch', false, 150, key('hitch'))
    await api.rider.community.hogbucks.dareStart(hitch.id)
    expect(await api.rider.community.hogbucks.dareResult(hitch.id, 'void')).toMatchObject({ status: 'void' })
    cool()
    const wind = await api.other.community.hogbucks.dare(uid.rider, 'dare-headwind', false, 75, key('wind'))
    await api.rider.community.hogbucks.dareStart(wind.id)
    age(wind.id, 33 + 125)
    // read lazily: the next read settles it
    await api.rider.community.hogbucks.me(false)
    expect(await balance('other')).toBe(w0 + 120)
    expect(await balance('rider')).toBe(r0 - 120)
  })

  it('refuses a dare the rider can’t cover, and never stakes tips', async () => {
    cool()
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.rider}', 'adjust', -1000000, 'live:poor:${run}'), ('${uid.rider}', 'tip', 1000100, 'live:tips:${run}')`)
    await expect(api.watcher.community.hogbucks.dare(uid.rider, 'dare-hitch', false, 150, key('cover'))).rejects.toThrow(/rider can.t cover this one/)
    sql(`delete from public.hogbucks_ledger where ref in ('live:poor:${run}', 'live:tips:${run}')`)
  })

  it('caps what a rider takes from others in a day at 1,500, dares and bets together (stakes back past it), and never what riding pays', async () => {
    cool()
    // one shared cap with bets: where the bets migration has run, a bet's `win` today counts with the dares' winnings
    const bets = sql(`select count(*) from pg_constraint where conname = 'hogbucks_ledger_kind_check' and pg_get_constraintdef(oid) like '%''win''%'`) === '1'
    if (bets) sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.rider}', 'win', 1000, 'live:bet:${run}')`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.rider}', 'dare_won', 1450 - (select coalesce(sum(amount), 0) from public.hogbucks_ledger where user_id = '${uid.rider}' and kind in ('dare_won', 'win')), 'live:cap:${run}')`)
    const d = await api.watcher.community.hogbucks.dare(uid.rider, 'dare-hitch', false, 150, key('capped'))
    await api.rider.community.hogbucks.dareStart(d.id)
    age(d.id, 64)
    expect(await api.rider.community.hogbucks.dareResult(d.id, 'pass')).toMatchObject({ won: 50, capped: true })
    // riding still pays in full: no daily earning cap (Ray's call)
    const meter = (await api.rider.community.hogbucks.me(false))!.earned
    await put('rider', 'db:rides', `capped-${run}`, { startedAt: Date.now() - 3 * 3_600_000, movingS: 3600, simulated: false, maxHr: 170 })
    expect((await api.rider.community.hogbucks.earn('db:rides', `capped-${run}`, [0, 3600, 0, 0, 0], 'hr', 190)).paid).toBe(120)
    expect((await api.rider.community.hogbucks.me(false))!.earned).toBe(meter + 120)
  })

  it('pools a thunderstorm and splits its bolts by what each put in', async () => {
    cool()
    sql(`delete from public.hogbucks_ledger where ref in ('live:cap:${run}', 'live:bet:${run}')`)
    const [r0, w0, o0] = [await balance('rider'), await balance('watcher'), await balance('other')]
    await api.watcher.community.hogbucks.storm(uid.rider, 120, key('storm-1'))
    const s = await api.other.community.hogbucks.storm(uid.rider, 80, key('storm-2'))
    expect(s.full).toBe(true)
    await api.rider.community.hogbucks.dareStart(s.id)
    age(s.id, 64)
    expect(await api.rider.community.hogbucks.dareResult(s.id, 'pfp')).toMatchObject({ status: 'passed', won: 133 - 67 })
    expect(await balance('rider')).toBe(r0 + 133 - 67)
    expect(await balance('watcher')).toBe(w0 - 80 + 40)
    expect(await balance('other')).toBe(o0 - 53 + 27)
  })

  it('lets a lightning rod send a bolt straight back', async () => {
    cool()
    sql(`insert into public.hogbucks_owned (user_id, item, uses) values ('${uid.rider}', 'counter-rod', 1) on conflict (user_id, item) do update set uses = 1`)
    const r0 = await balance('rider')
    const d = await api.watcher.community.hogbucks.dare(uid.rider, 'dare-bolt', false, 50, key('rod'))
    expect(d.counter).toBe('rod')
    expect(await balance('rider')).toBe(r0 + 50)
  })
})
