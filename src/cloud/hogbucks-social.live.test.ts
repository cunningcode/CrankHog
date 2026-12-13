// Opt-in checks of Hogbucks with friends (supabase/migrations/*_hogbucks_social.sql, src/cloud/hogbucks-social.ts)
// against a Supabase stack running on this machine, never the hosted project: the boards and the year in review show
// the rider and only the friends who show their meter (never a balance, never a stranger, never anyone blocked), a
// secret item never shows in the year, a profile's boars stay away until they're counted, and 10,000 burned brings the
// Arsonist title, which is never for sale.
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-social.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { ARSONIST_BURN, ARSONIST_TITLE, hogBoard } from '@core/hogbucks/social'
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

describe.skipIf(!LIVE)('Hogbucks with friends, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `s${Date.now().toString(36)}`
  const who = ['me', 'friend', 'hidden', 'stranger'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const key = (k: string) => `${run}-${k}`
  const year = new Date().getUTCFullYear()
  /** A ride an hour long, two days ago, paid at Zone 2 (120). */
  const ride = async (w: Who, k: string) => {
    const started = Date.now() - 2 * 86_400_000
    sql(`insert into public.records (user_id, scope, kind, key, data, changed_at, device_id) values ('${uid[w]}', 'data', 'db:rides', '${k}', '{"startedAt": ${started}, "movingS": 3600, "simulated": false, "maxHr": 180}', now(), 'live')`)
    return api[w].community.hogbucks.earn('db:rides', k, [0, 3600, 0, 0, 0, 0, 0], 'hr', 170)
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
    // everyone starts from before the rides (no backpay otherwise)
    sql(`update public.hogbucks_wallets set started_at = now() - interval '30 days' where user_id in ('${uid.me}', '${uid.friend}', '${uid.hidden}', '${uid.stranger}')`)
    for (const w of ['friend', 'hidden'] as const) {
      await api.me.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.me, true)
    }
    // the friend and the stranger show their meter on their card; the hidden friend's card doesn't
    sql(`update public.profiles set card = '{"meter": true}' where user_id in ('${uid.me}', '${uid.friend}', '${uid.stranger}')`)
    sql(`update public.profiles set card = '{"meter": false}' where user_id = '${uid.hidden}'`)
    for (const w of who) expect((await ride(w, key(`ride-${w}`))).paid).toBe(120)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.me}', 'adjust', 30000, 'live:give:${run}')`)
  }, 120_000)

  it('ranks the rider and the friends who show their meter, never a stranger, a hidden meter or a balance', async () => {
    const b = await api.me.community.hogbucksSocial.boards('all')
    expect(b.riders.map((r) => r.userId).sort()).toEqual([uid.me, uid.friend].sort())
    expect(hogBoard(b, 'meter').map((r) => r.value)).toEqual([120, 120])
    expect(JSON.stringify(b)).not.toContain('30120')
    // the stranger sees only themselves
    expect((await api.stranger.community.hogbucksSocial.boards('year')).riders.map((r) => r.userId)).toEqual([uid.stranger])
  })

  it('burns into the board and, at 10,000, the Arsonist title, never for sale', async () => {
    await api.me.community.hogbucks.burn(ARSONIST_BURN - 1, key('burn-1'))
    expect(sql(`select count(*) from public.hogbucks_owned where user_id = '${uid.me}' and item = '${ARSONIST_TITLE}'`)).toBe('0')
    await api.me.community.hogbucks.burn(1, key('burn-2'))
    expect(sql(`select count(*) from public.hogbucks_owned where user_id = '${uid.me}' and item = '${ARSONIST_TITLE}'`)).toBe('1')
    await expect(api.me.community.hogbucks.buy(ARSONIST_TITLE, key('buy-title'))).rejects.toThrow(/isn.t for sale/)
    const b = await api.friend.community.hogbucksSocial.boards('all')
    expect(b.riders.find((r) => r.userId === uid.me)!.burned).toBe(ARSONIST_BURN)
  })

  it('gives a year of Hogbucks: the rider’s own and a friend’s who shows it, never a secret item', async () => {
    await api.me.community.hogbucks.buy('kit-duckhat', key('duck'))
    await api.me.community.hogbucks.buy('body-clav', key('secret'))
    const y = (await api.me.community.hogbucksSocial.year(uid.me, year))!
    expect([y.earned, y.zoneS[1], y.burned]).toEqual([120, 3600, ARSONIST_BURN])
    expect(y.buys.map((x) => x.item)).toEqual(['kit-duckhat'])
    expect((await api.friend.community.hogbucksSocial.year(uid.me, year))!.earned).toBe(120)
    expect(await api.me.community.hogbucksSocial.year(uid.hidden, year)).toBeNull()
    expect(await api.me.community.hogbucksSocial.year(uid.stranger, year)).toBeNull()
  })

  it('puts boars beside a friend’s meter only once they’re counted, and keeps a blocked friend away', async () => {
    const counted = sql(`select to_regprocedure('public.hogbucks_boar_counts(uuid)') is not null`) === 't'
    const card = await api.me.community.hogbucksSocial.card(uid.friend)
    expect(card).toEqual({ boars: counted ? 0 : null })
    expect(await api.me.community.hogbucksSocial.card(uid.hidden)).toBeNull()
    await api.friend.community.block(uid.me)
    expect(await api.me.community.hogbucksSocial.card(uid.friend)).toBeNull()
    expect((await api.me.community.hogbucksSocial.boards('all')).riders.map((r) => r.userId)).toEqual([uid.me])
  })
})
