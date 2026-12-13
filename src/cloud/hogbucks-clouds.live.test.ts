// Opt-in checks of Hogbucks' Your cloud (supabase/migrations/*_hogbucks_clouds.sql, src/cloud/watch.ts WatchApi.here)
// against a Supabase stack running on this machine, never the hosted project: a watcher's "here" says what they
// watch from and arrive by only when they own it, so nobody can show off a ride they haven't bought; a newcomer's
// first "here" carries what everyone already in the room rides; an app from before Your cloud still says it's here.
// What the database passes on is read back from Realtime's own messages table, so the stack needs Realtime:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-clouds.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { readSignal, type WatcherSignal } from '@core/community/watch'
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

describe.skipIf(!LIVE)('Your cloud, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `c${Date.now().toString(36)}`
  const who = ['rider', 'watcher', 'later'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const key = (k: string) => `${run}-${k}`
  /** The last "here" the database passed on from `w` in the rider's stands, as an app reads it. */
  const lastHere = (w: Who): Extract<WatcherSignal, { kind: 'here' }> => {
    const raw = sql(`select payload from realtime.messages where event = 'here' and topic like 'watch:${uid.rider}:%:stands' and payload ->> 'from' = '${uid[w]}' order by inserted_at desc limit 1`)
    const s = readSignal('here', JSON.parse(raw))
    if (s?.kind !== 'here') throw new Error(`no "here" from ${w}`)
    return s
  }
  /**
   * Lets the next "here" through (the database passes one on at most every ten seconds): heard from 20 s ago, and in
   * the room since before that, so it isn't their first "here" either.
   */
  const stale = (w: Who) =>
    sql(`update public.watch_guests set joined_at = least(joined_at, now() - interval '30 seconds'), seen_at = now() - interval '20 seconds' where watcher = '${uid[w]}'`)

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
    for (const w of ['watcher', 'later'] as const) {
      await api.rider.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.rider, true)
    }
    // something to spend
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.watcher}', 'adjust', 2000, 'live:give:${run}')`)
    await api.rider.watch.setRoom(true, true)
    await api.rider.community.setRiding(true)
    await api.watcher.watch.join(uid.rider)
  }, 120_000)

  it('passes on nothing the watcher doesn’t own: a plain cloud, floating in', async () => {
    await api.watcher.watch.here(uid.rider, true, { ride: 'cloud-throne', entrance: 'entrance-rainbow' })
    const h = lastHere('watcher')
    expect([h.ride, h.entrance, h.first]).toEqual([null, null, true])
  })

  it('passes on the ride and entrance they bought, and remembers the ride for newcomers', async () => {
    await api.watcher.community.hogbucks.buy('cloud-storm', key('storm'))
    await api.watcher.community.hogbucks.buy('entrance-rocket', key('rocket'))
    stale('watcher')
    await api.watcher.watch.here(uid.rider, true, { ride: 'cloud-storm', entrance: 'entrance-rocket' })
    const h = lastHere('watcher')
    expect([h.ride, h.entrance, h.first]).toEqual(['cloud-storm', 'entrance-rocket', false])
    expect(sql(`select ride from public.watch_guests where watcher = '${uid.watcher}'`)).toBe('cloud-storm')
  })

  it('leaves out anything that isn’t a ride, never refusing the "here" itself', async () => {
    stale('watcher')
    await api.watcher.watch.here(uid.rider, true, { ride: 'kit-googly', entrance: 'cloud-storm' })
    const h = lastHere('watcher')
    expect([h.on, h.ride, h.entrance]).toEqual([true, null, null])
  })

  it('still hears an app from before Your cloud', async () => {
    stale('watcher')
    await api.watcher.watch.here(uid.rider, true)
    expect(lastHere('watcher').ride).toBeNull()
    // and the ride back on
    stale('watcher')
    await api.watcher.watch.here(uid.rider, true, { ride: 'cloud-storm' })
    expect(lastHere('watcher').ride).toBe('cloud-storm')
  })

  it('tells a newcomer, on their first "here", what everyone already in the room rides', async () => {
    await api.later.watch.join(uid.rider)
    await api.later.watch.here(uid.rider, true)
    const h = lastHere('later')
    expect(h.first).toBe(true)
    expect(h.sky).toEqual([{ from: uid.watcher, ride: 'cloud-storm' }])
  })

  it('says nothing for someone who isn’t in the room', async () => {
    const before = sql(`select count(*) from realtime.messages where event = 'here' and payload ->> 'from' = '${uid.rider}'`)
    await api.rider.watch.here(uid.rider, true, { ride: 'cloud-storm' })
    expect(sql(`select count(*) from realtime.messages where event = 'here' and payload ->> 'from' = '${uid.rider}'`)).toBe(before)
  })
})
