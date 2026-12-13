// Opt-in checks of the Hogbucks shop's pets and silly shelves where friends see them
// (supabase/migrations/*_hogbucks_shop_silly.sql, src/cloud/hogbucks.ts) against a Supabase stack running on this
// machine, never the hosted project: a star's or a hill's name and a statue only while the item is owned, a billboard
// only on a friend's road and paid once per tap, what friends see only while it's owned and nobody's kept apart, a
// report holding a name or a board back from everyone but its owner, and the friend taking a board down for good.
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-silly.live.test.ts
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

describe.skipIf(!LIVE)('the shop’s silly shelf against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `s${Date.now().toString(36)}`
  const who = ['buyer', 'friend', 'stranger'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  let n = 0
  const key = (s: string) => `key-${run}-${s}-${++n}`

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: `${w} ${run}`, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
    await api.buyer.community.addFriend(`friend-${run}@crankhog.test`)
    await api.friend.community.answerFriend(uid.buyer, true)
    // a well-off buyer: Hogbucks put straight in (the earning rules have their own checks)
    sql(`insert into public.hogbucks_wallets (user_id, started_at) values ('${uid.buyer}', now()) on conflict do nothing`)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values ('${uid.buyer}', 'adjust', 200000, 'adjust:${run}', '{}'::jsonb)`)
  }, 120_000)

  const hb = (w: Who) => api[w].community.hogbucks

  it('names a star and a hill and stands a statue only once each is owned', async () => {
    await expect(hb('buyer').nameSet('star', 'Annie', null, null)).rejects.toThrow(/Buy it in the shop first/)
    await hb('buyer').buy('star', key('star'))
    await expect(hb('buyer').nameSet('star', 'x'.repeat(21), null, null)).rejects.toThrow(/1 to 20/)
    await hb('buyer').nameSet('star', 'Annie', null, null)
    await hb('buyer').buy('hill', key('hill'))
    await expect(hb('buyer').nameSet('hill', 'Mont Ann', null, null)).rejects.toThrow(/Pick a climb/)
    await hb('buyer').nameSet('hill', 'Mont Ann', 'ventoux', 's215')
    await expect(hb('buyer').statueSet('ventoux', 200)).rejects.toThrow(/Buy it in the shop first/)
    await hb('buyer').buy('statue', key('statue'))
    await hb('buyer').statueSet('ventoux', 200)
    await hb('buyer').buy('toilet', key('toilet'))
  })

  it('shows them to friends and never to anyone else', async () => {
    const road = await hb('friend').sillyRoad()
    expect(road.stars.map((s) => s.name)).toEqual(['Annie'])
    expect(road.hills.map((h) => [h.course, h.climb, h.name])).toEqual([['ventoux', 's215', 'Mont Ann']])
    expect(road.statues.map((s) => [s.course, s.atM])).toEqual([['ventoux', 200]])
    expect(await hb('friend').showcase(uid.buyer)).toMatchObject({ toilet: true, star: { name: 'Annie' } })
    const theirs = await hb('stranger').sillyRoad()
    expect(theirs.stars.length + theirs.hills.length + theirs.statues.length).toBe(0)
    expect(await hb('stranger').showcase(uid.buyer)).toBeNull()
  })

  it('puts a billboard only on a friend’s road, once per tap, a week at a time', async () => {
    await expect(hb('buyer').boardBuy(uid.stranger, 'hello', key('b'))).rejects.toThrow(/friend's road/)
    // never through the shop's plain buy, where it would be paid for and show nowhere
    await expect(hb('buyer').buy('billboard', key('plain'))).rejects.toThrow(/its own panel/)
    const tap = key('board')
    const first = await hb('buyer').boardBuy(uid.friend, 'Pedal faster', tap)
    const again = await hb('buyer').boardBuy(uid.friend, 'Pedal faster', tap)
    expect(again.balance).toBe(first.balance)
    const road = await hb('friend').sillyRoad()
    expect(road.boards.map((b) => [b.words, b.user])).toEqual([['Pedal faster', uid.buyer]])
    expect((await hb('buyer').boardsMine())[0]).toMatchObject({ friend: uid.friend, up: true })
  })

  it('holds a reported name and board back from the friend, never from the owner', async () => {
    const road = await hb('friend').sillyRoad()
    await api.friend.community.report('hog_name', road.stars[0]!.id, 'offensive', null)
    await api.friend.community.report('hog_board', road.boards[0]!.id, 'harassment', null)
    const after = await hb('friend').sillyRoad()
    expect(after.stars).toHaveLength(0)
    expect(after.boards).toHaveLength(0)
    expect((await hb('buyer').sillyRoad()).stars).toHaveLength(1)
    expect((await hb('buyer').boardsMine())[0]!.up).toBe(false)
    await expect(hb('buyer').boardBuy(uid.friend, 'sorry', key('board'))).rejects.toThrow(/stays down/)
    // a stranger can't report what they can't see
    await expect(api.stranger.community.report('hog_name', road.hills[0]!.id, 'offensive', null)).rejects.toThrow()
  })

  it('keeps everything apart once either blocks the other', async () => {
    await api.friend.community.block(uid.buyer)
    const road = await hb('friend').sillyRoad()
    expect(road.hills.length + road.statues.length).toBe(0)
    expect(await hb('friend').showcase(uid.buyer)).toBeNull()
    await api.friend.community.unblock(uid.buyer)
  })
})
