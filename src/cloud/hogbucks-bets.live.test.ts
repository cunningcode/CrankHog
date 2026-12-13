// Opt-in checks of Hogbucks bets, the crew pot and side earnings (supabase/migrations/*_hogbucks_bets.sql,
// src/cloud/hogbucks.ts) against a Supabase stack running on this machine, never the hosted project. The database
// settles everything from what it can see, so nobody can award themselves a win: these make a head to head between two
// friends, hold both stakes, refuse tips and owing, settle it from the paid workouts once the week and its grace are
// over, pay the winner outside the lifetime meter with the house hog's cut to the Big Hog, run a crew's pot and its
// upgrade, a bounty, a called shot (for pride: a miss feeds the pot), and leave a bounty to settle when its crew goes.
// Every rider is given 1,000 on the meter first: only a rider who could tip may bet. Time is moved by hand with SQL (the
// windows are a week long), as the earning checks do. The hype train tells the room through Realtime, so it's left to
// the PGlite run (the PR says which); a hosted check is the reviewer's.
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-bets.live.test.ts
import { execFileSync } from 'node:child_process'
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

describe.skipIf(!LIVE)('Hogbucks bets against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `b${Date.now().toString(36)}`
  const who = ['ann', 'bob', 'cat'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  let n = 0
  const key = () => `live-key-${run}-${++n}`
  const balance = async (w: Who) => (await api[w].community.hogbucks.me(false))!.balance
  /** A paid ride `ago` days back, `secs` long in one zone, the rider's own record (bounded as any record is). */
  const ride = async (w: Who, k: string, ago: number, secs: number, zone: number) => {
    await api[w].push([
      { scope: 'data', kind: 'db:rides', key: k, data: { startedAt: Date.now() - ago * DAY, movingS: secs, simulated: false, maxHr: 200, avgHr: 150, maxPower: 900, athlete: { ftpW: 250 } }, blobPath: null, deleted: false, hash: `h${++n}`, changedAt: Date.now() + n, deviceId: 'live' },
    ])
    const z = [0, 0, 0, 0, 0, 0, 0]
    z[zone - 1] = secs
    return api[w].community.hogbucks.earn('db:rides', k, z, 'hr', 165)
  }

  beforeAll(async () => {
    cfg = localStack()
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
      sql(`update auth.users set created_at = now() - interval '400 days' where id = '${uid[w]}'`)
      // a ride a day and a half ago (the hungry hog sleeps), and 2,000 to play with
      await ride(w, `seed-${w}`, 1.5, 600, 1)
      sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid[w]}', 'adjust', 2000, 'adjust:live-${run}')`)
      // riders who could tip, and so bet: 1,000 on the meter from long ago
      sql(`insert into public.hogbucks_ledger (user_id, kind, amount, earned, ref, dated) values ('${uid[w]}', 'earn', 1000, true, 'workout:db:rides:old-${run}', now() - interval '40 days')`)
    }
    await api.ann.community.addFriend(`bob-${run}@crankhog.test`)
    await api.bob.community.answerFriend(uid.ann, true)
  }, 120_000)

  it('holds both stakes in a head to head and pays the winner both, outside the meter, with the house hog’s cut', async () => {
    const a0 = await balance('ann')
    const b0 = await balance('bob')
    const k = key()
    const bet = await api.ann.community.hogbucks.challenge(uid.bob, 'zone', 200, k)
    expect(await api.ann.community.hogbucks.challenge(uid.bob, 'zone', 200, k)).toBe(bet)
    expect(await balance('ann')).toBe(a0 - 200)
    await api.bob.community.hogbucks.answerChallenge(bet, true)
    expect(await balance('bob')).toBe(b0 - 200)
    expect(await api.cat.community.hogbucks.settle(bet)).toBe('on')
    // the week passes: Bob rides harder
    sql(`update public.hogbucks_bets set starts_at = now() - interval '6 days', ends_at = now() - interval '2 days 1 minute' where id = '${bet}'`)
    await ride('ann', `ann-r-${run}`, 4, 3600, 2)
    await ride('bob', `bob-r-${run}`, 4, 3600, 4)
    await api.bob.community.hogbucks.setHouse(true)
    const big0 = (await api.bob.community.hogbucks.bigHog()).total
    const bPaid = await balance('bob')
    expect(await api.cat.community.hogbucks.settle(bet)).toBe('settled')
    expect(await balance('bob')).toBe(bPaid + 400 - 10)
    expect((await api.bob.community.hogbucks.bigHog()).total).toBe(big0 + 10)
    expect(sql(`select earned from public.hogbucks_ledger where user_id = '${uid.bob}' and kind = 'win'`)).toBe('f')
  })

  it('never stakes tips, nor while owed', async () => {
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.cat}', 'tip', 5000, 'tip:live-${run}')`)
    await api.cat.community.addFriend(`ann-${run}@crankhog.test`)
    await api.ann.community.answerFriend(uid.cat, true)
    // leave Cat 500 she may stake, with the 5,000 tip on top: a 1,000 stake her piggy bank covers only with the tip
    const own0 = (await api.cat.community.hogbucks.myBets()).wagerable
    if (own0 !== 500) sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.cat}', 'adjust', ${500 - own0}, 'live:trim:${run}')`)
    expect((await api.cat.community.hogbucks.myBets()).wagerable).toBe(500)
    expect(await balance('cat')).toBeGreaterThanOrEqual(5_500)
    await expect(api.cat.community.hogbucks.challenge(uid.ann, 'days', 1000, key())).rejects.toThrow(/can't go on a bet\. You've got 500 you can stake/)
    sql(`update public.hogbucks_wallets set owed = 7 where user_id = '${uid.cat}'`)
    await expect(api.cat.community.hogbucks.challenge(uid.ann, 'days', 10, key())).rejects.toThrow(/owe 7/)
    sql(`update public.hogbucks_wallets set owed = 0 where user_id = '${uid.cat}'`)
  })

  it('runs a crew’s pot, its upgrade, a bounty and a called shot, and gives held stakes back when the crew goes', async () => {
    const crew = await api.ann.community.createCrew(`Live ${run}`)
    for (const w of ['bob', 'cat'] as const) sql(`insert into public.crew_members (crew_id, user_id, status, joined_at) values ('${crew}', '${uid[w]}', 'member', now())`)
    const pot = await api.bob.community.hogbucks.crewDues(crew, 300, key())
    expect(pot.pot).toBe(300)
    await expect(api.bob.community.hogbucks.crewBuy(crew, 'crew-banner', key())).rejects.toThrow(/Only the captain/)
    await expect(api.ann.community.hogbucks.crewBuy(crew, 'crew-banner', key())).rejects.toThrow(/needs 7,200 more/)
    // a bounty: next week, Bob and Cat in
    const bounty = await api.ann.community.hogbucks.postBounty(crew, 'zone', 100, key())
    await api.bob.community.hogbucks.enterBounty(bounty)
    expect((await api.ann.community.hogbucks.crew(crew)).bounties[0]?.riders).toHaveLength(2)
    // a shot called in the crew that misses goes into its pot
    const shot = await api.cat.community.hogbucks.callShot('zone', 100, 50, crew, key())
    sql(`update public.hogbucks_bets set starts_at = now() - interval '2 hours' where id = '${shot}'`)
    await ride('cat', `cat-r-${run}`, 1 / 24, 3600, 2)
    expect(await api.cat.community.hogbucks.settle(shot)).toBe('settled')
    expect((await api.ann.community.hogbucks.crew(crew)).pot).toBe(350)
    // the crew goes: the bounty stays, to settle as it would
    const a0 = await balance('ann')
    await api.ann.community.deleteCrew(crew)
    expect(await balance('ann')).toBe(a0)
    expect(sql(`select status from public.hogbucks_bets where id = '${bounty}'`)).toBe('open')
  })
})
