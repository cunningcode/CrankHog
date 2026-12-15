// Opt-in checks of boar chases (supabase/migrations/*_hogbucks_boars.sql, src/cloud/hogbucks.ts) against a Supabase
// stack running on this machine, never the hosted project. A chase is a dare row, so it's bounded by the dares' own
// rules (the room, the rider's say-so, the sender's and the rider's bar, the cooldown, the budget, even stakes from
// what may be wagered, once per tap); here the chases' own parts: a boar named as it lands and remembered, the dares'
// result paying the rider or the sender, the bacon decoy giving stakes back, the stampede's pool split by what each
// watcher put in (and given back however it ends), the trophy counts from settled chases only, and the crew wire.
// Sends tell the room through Realtime, so the stack needs it running:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-boars.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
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

describe.skipIf(!LIVE)('boar chases, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `b${Date.now().toString(36)}`
  const who = ['rider', 'watcher', 'other', 'newbie'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const key = (k: string) => `${run}-${k}`
  const balance = async (w: Who) => (await api[w].community.hogbucks.me(false))!.balance
  const OFFER = ['boar-piglet', 'boar-wild', 'boar-razor', 'boar-father', 'boar-stampede']
  const age = (id: string, s: number) => sql(`update public.hogbucks_dares set sent_at = sent_at - interval '${s} seconds', started_at = started_at - interval '${s} seconds', ends_at = ends_at - interval '${s} seconds' where id = '${id}'`)
  const cool = () => sql(`update public.hogbucks_dares set sent_at = sent_at - interval '11 minutes', started_at = started_at - interval '11 minutes' where rider = '${uid.rider}' and status not in ('held', 'running', 'pool')`)
  const hb = (w: Who) => api[w].community.hogbucks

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
    // everyone but the newbie has a ride in CrankHog that paid 2,000, on an account older than a week
    sql(`update auth.users set created_at = now() - interval '400 days' where id in ('${uid.watcher}', '${uid.rider}', '${uid.other}')`)
    for (const w of ['rider', 'watcher', 'other'] as const) sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref) values ('${uid[w]}', 'earn', 2000, true, 'workout:db:rides:live-${w}-${run}')`)
    await api.rider.watch.setRoom(true, true)
    await hb('rider').watchMode('anytime')
    await api.rider.community.setRiding(true)
    for (const w of ['watcher', 'other', 'newbie'] as const) await api[w].watch.join(uid.rider)
    sql(`update public.watch_guests set joined_at = now() - interval '30 seconds' where rider = '${uid.rider}'`)
    await hb('rider').dareGate(true, false, 180, OFFER)
  }, 120_000)

  it('holds the dares’ rules: a sender’s bar, a chase that doesn’t fit, the budget', async () => {
    await expect(hb('newbie').boar(uid.rider, 'boar-wild', false, 100, key('n1'))).rejects.toThrow(/first ride in CrankHog/)
    await hb('rider').dareGate(true, false, 180, ['boar-piglet'])
    await expect(hb('watcher').boar(uid.rider, 'boar-wild', false, 100, key('fit'))).rejects.toThrow(/doesn.t fit/)
    await hb('rider').dareGate(true, false, 60, OFFER)
    await expect(hb('watcher').boar(uid.rider, 'boar-father', false, 500, key('budget'))).rejects.toThrow(/dare budget is used up/)
    await hb('rider').dareGate(true, false, 180, OFFER)
  })

  it('names the boar as it lands, holds both stakes once per tap, and pays an escape to the rider (never in the meter)', async () => {
    const [w0, r0] = [await balance('watcher'), await balance('rider')]
    const s = await hb('watcher').boar(uid.rider, 'boar-wild', false, 100, key('wild'))
    expect(s.boar?.size).toBe('wild')
    expect(['Gary', 'Linda', 'Doug', 'Brenda']).toContain(s.boar?.name)
    expect(await balance('watcher')).toBe(w0 - 100)
    expect(await balance('rider')).toBe(r0 - 100)
    expect((await hb('watcher').boar(uid.rider, 'boar-wild', false, 100, key('wild'))).again).toBe(true)
    await expect(hb('watcher').boar(uid.rider, 'boar-piglet', false, 40, key('cool'))).rejects.toThrow(/two minutes/)
    await hb('rider').dareStart(s.id)
    await expect(hb('rider').boarResult(s.id, 'pass')).rejects.toThrow(/Too soon/)
    age(s.id, 64)
    expect(await hb('rider').boarResult(s.id, 'pass')).toMatchObject({ status: 'passed', won: 100 })
    expect(await balance('rider')).toBe(r0 + 100)
    expect((await hb('rider').me(false))!.earned).toBe(2000)
  })

  it('pays a catch to the sender, and gives both stakes back when it’s called off', async () => {
    cool()
    const [w0, r0] = [await balance('other'), await balance('rider')]
    const s = await hb('other').boar(uid.rider, 'boar-piglet', false, 40, key('caught'))
    await hb('rider').dareStart(s.id)
    expect(await hb('rider').boarResult(s.id, 'fail')).toMatchObject({ status: 'failed', won: -40 })
    expect(await balance('other')).toBe(w0 + 40)
    expect(await balance('rider')).toBe(r0 - 40)
    cool()
    const v = await hb('other').boar(uid.rider, 'boar-razor', false, 200, key('void'))
    await hb('rider').dareStart(v.id)
    expect(await hb('rider').boarResult(v.id, 'void')).toMatchObject({ status: 'void', won: 0 })
    expect(await balance('other')).toBe(w0 + 40)
  })

  it('uses up the rider’s bacon decoy on the next boar, stakes back', async () => {
    cool()
    sql(`insert into public.hogbucks_owned (user_id, item, uses) values ('${uid.rider}', 'counter-decoy', 1) on conflict (user_id, item) do update set uses = 1`)
    const [w0, r0] = [await balance('watcher'), await balance('rider')]
    const s = await hb('watcher').boar(uid.rider, 'boar-wild', false, 100, key('decoy'))
    expect(s.counter).toBe('decoy')
    expect(await balance('watcher')).toBe(w0)
    expect(await balance('rider')).toBe(r0)
    expect(sql(`select uses from public.hogbucks_owned where user_id = '${uid.rider}' and item = 'counter-decoy'`)).toBe('0')
  })

  it('pools a stampede, holds the rider’s 300 when it fills, and splits a catch by what each put in', async () => {
    cool()
    const [w0, o0, r0] = [await balance('watcher'), await balance('other'), await balance('rider')]
    expect(await hb('watcher').stampede(uid.rider, 200, key('h1'))).toMatchObject({ pooled: 200, full: false })
    const full = await hb('other').stampede(uid.rider, 100, key('h2'))
    expect(full).toMatchObject({ pooled: 300, full: true })
    expect(await balance('rider')).toBe(r0 - 300)
    expect(Number(sql(`select jsonb_array_length(detail -> 'herd') from public.hogbucks_dares where id = '${full.id}'`))).toBeGreaterThanOrEqual(3)
    await hb('rider').dareStart(full.id)
    expect(await hb('rider').boarResult(full.id, 'fail')).toMatchObject({ status: 'failed', won: -300 })
    expect(await balance('watcher')).toBe(w0 + 200)
    expect(await balance('other')).toBe(o0 + 100)
    expect(await balance('rider')).toBe(r0 - 300)
  })

  it('counts boars escaped and caught from settled chases, for the rider and friends who may see the meter', async () => {
    const mine = await hb('rider').boarCounts(uid.rider)
    expect(mine).toMatchObject({ escaped: 1, caught: 2, whisperer: false })
    // a friend who doesn't show their card: nothing
    expect(await hb('watcher').boarCounts(uid.rider)).toBeNull()
  })

  it('tells the crews the ride’s chases, once', async () => {
    sql(`update public.hogbucks_dares set room = (select room from public.hogbucks_dares where rider = '${uid.rider}' and room is not null order by sent_at limit 1) where rider = '${uid.rider}'`)
    expect(typeof (await hb('rider').boarWire())).toBe('boolean')
    const mine = await hb('rider').boarsMine(Date.now() - 3_600_000)
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((c) => c.item.startsWith('boar-'))).toBe(true)
  })
})
