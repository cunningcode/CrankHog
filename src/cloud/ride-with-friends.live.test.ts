// Opt-in checks of Ride with friends (supabase/migrations/*_ride_with_friends.sql)
// against a Supabase stack running on this machine, never the hosted project:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/ride-with-friends.live.test.ts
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

describe.skipIf(!LIVE)('Ride with friends, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `g${Date.now().toString(36)}`
  const who = ['a', 'b', 'c'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ana-${run}@crankhog.test`, b: `bo-${run}@crankhog.test`, c: `cy-${run}@crankhog.test` }
  const api: Record<Who, CloudApi> = {} as never
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage() }
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const out = (w: Who, watts: number | null = 200, paused = false) => api[w].community.rideWithFriends(true, watts, paused)
  const row = (w: Who) => sql(`select coalesce(watts::text, 'null') || ',' || paused from public.ride_ghosts where user_id = '${uid[w]}'`)

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, stores[w])
      const at = Date.now()
      await a.sendCode(emails[w])
      await a.verifyCode(emails[w], await codeFor(cfg.mail, emails[w], at))
      api[w] = a
      await a.community.saveProfile({ displayName: { a: 'Ana Ames', b: 'Bo Burr', c: 'Cy Cole' }[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
    // Ana and Bo are friends; Cy is a stranger to both, riding too
    await api.a.community.addFriend(emails.b)
    await api.b.community.addFriend(emails.a)
  }, 90_000)

  it('shows friends out riding to each other, with their watts, and nobody else', async () => {
    expect(await out('a', 250)).toEqual([])
    await out('c', 300)
    const heard = await out('b', 180)
    expect(heard.map((g) => [g.userId, g.name, g.watts, g.paused])).toEqual([[uid.a, 'Ana Ames', 250, false]])
    sql(`update public.ride_ghosts set at = now() - interval '2 seconds'`)
    const back = await out('a', 260)
    expect(back.map((g) => [g.userId, g.watts])).toEqual([[uid.b, 180]])
    expect((await out('c', 300)).map((g) => g.userId)).toEqual([])
  })

  it('carries no watts when they aren’t shared, and says paused', async () => {
    sql(`update public.ride_ghosts set at = now() - interval '2 seconds'`)
    await out('a', null, true)
    expect(row('a')).toBe('null,true')
    const ana = (await out('b')).find((g) => g.userId === uid.a)
    expect(ana).toMatchObject({ watts: null, paused: true })
  })

  it('tells a friend not riding yet who is out, by name only', async () => {
    sql(`update public.ride_ghosts set at = now()`)
    const seen = await api.b.community.friendsRidingWithFriends()
    expect(seen).toEqual([{ userId: uid.a, name: 'Ana Ames' }])
    expect(await api.c.community.friendsRidingWithFriends()).toEqual([])
    expect(sql(`select has_function_privilege('anon', 'public.friends_riding_with_friends()', 'execute')`)).toBe('f')
  })

  it('tells someone watching a friend who rides beside them, only friends of both', async () => {
    // Ana watches Bo: Cy, out too and Bo's friend, is a stranger to her until they're friends as well
    await api.b.community.addFriend(emails.c)
    await api.c.community.addFriend(emails.b)
    await out('b')
    await out('c')
    sql(`update public.ride_ghosts set at = now()`)
    expect(await api.a.community.ridingBeside(uid.b)).toEqual([])
    expect(await api.a.community.ridingBeside(uid.c)).toEqual([])
    // Bo watches Ana: Cy is Bo's friend, but not Ana's, so isn't beside her
    expect(await api.b.community.ridingBeside(uid.a)).toEqual([])
    await api.a.community.addFriend(emails.c)
    await api.c.community.addFriend(emails.a)
    expect(await api.a.community.ridingBeside(uid.b)).toEqual([{ userId: uid.c, name: 'Cy Cole' }])
    // nobody once the rider being watched isn't out with friends
    sql(`update public.ride_ghosts set at = now() - interval '16 seconds' where user_id = '${uid.b}'`)
    expect(await api.a.community.ridingBeside(uid.b)).toEqual([])
    expect(sql(`select has_function_privilege('anon', 'public.riding_beside(uuid)', 'execute')`)).toBe('f')
    await api.a.community.removeFriend(uid.c)
    await api.b.community.removeFriend(uid.c)
  })

  it('hears nobody, and is seen by nobody, unless out riding', async () => {
    expect(await api.a.community.rideWithFriends(false, null, false)).toEqual([])
    expect(row('a')).toBe('')
    expect((await out('b')).map((g) => g.userId)).not.toContain(uid.a)
  })

  it('stops counting a ride 15 seconds after its last beat', async () => {
    await out('a')
    sql(`update public.ride_ghosts set at = now() - interval '16 seconds' where user_id = '${uid.a}'`)
    expect((await out('b')).map((g) => g.userId)).not.toContain(uid.a)
  })

  it('writes a beat a second at most', async () => {
    sql(`update public.ride_ghosts set at = now() - interval '2 seconds' where user_id = '${uid.a}'`)
    await out('a', 111)
    await out('a', 222)
    expect(row('a')).toBe('111,false')
  })

  it('hides a friend once blocked', async () => {
    sql(`update public.ride_ghosts set at = now()`)
    expect((await out('b')).map((g) => g.userId)).toContain(uid.a)
    await api.a.community.block(uid.b)
    sql(`update public.ride_ghosts set at = now() - interval '2 seconds'`)
    expect((await out('b')).map((g) => g.userId)).not.toContain(uid.a)
    expect((await out('a')).map((g) => g.userId)).not.toContain(uid.b)
  })

  it('lets nobody read or write the table but through ride_with_friends', async () => {
    const res = await fetch(`${cfg.url}/rest/v1/ride_ghosts?select=*`, { headers: { apikey: cfg.key, authorization: `Bearer ${token('b')}` } })
    const body = res.ok ? ((await res.json()) as unknown[]) : []
    expect(body).toEqual([])
    const put = await fetch(`${cfg.url}/rest/v1/ride_ghosts`, {
      method: 'POST',
      headers: { apikey: cfg.key, authorization: `Bearer ${token('c')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ user_id: uid.c, watts: 2000 }),
    })
    expect(put.ok).toBe(false)
    expect(sql(`select has_function_privilege('anon', 'public.ride_with_friends(boolean, integer, boolean)', 'execute')`)).toBe('f')
  })
})
