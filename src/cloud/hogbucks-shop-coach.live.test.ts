// Opt-in checks of the shop's coach and profile shelves (supabase/migrations/*_hogbucks_shop_coach.sql) against a
// Supabase stack running on this machine, never the hosted project: flair friends see only while it's owned (a gold
// name only until it runs out), a sticker pack's stickers only from its owner, the bribe and the roast spending one or
// buying one, once per tap, with the shop's refusals, and roasts only for friends.
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta,realtime
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/hogbucks-shop-coach.live.test.ts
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

describe.skipIf(!LIVE)('the shop’s coach and profile shelves against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `s${Date.now().toString(36)}`
  const who = ['rider', 'friend', 'mate'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  let crew = ''
  const key = (s: string) => `${run}-${s}`.slice(0, 64)

  beforeAll(async () => {
    cfg = localStack()
    sql(`update public.hogbucks_config set epoch = now() - interval '1 day'`)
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
    }
    // the rider has 10,000 to spend; the friend 50
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref) values ('${uid.rider}', 'adjust', 10000, 'adjust:${run}'), ('${uid.friend}', 'adjust', 50, 'adjust:${run}')`)
    await api.rider.community.addFriend(`friend-${run}@crankhog.test`)
    await api.friend.community.answerFriend(uid.rider, true)
    // a crew-mate who isn't a friend, by the crew's code
    crew = await api.rider.community.createCrew(`Hogs ${run}`.slice(0, 40))
    await api.mate.community.joinCrewByCode((await api.rider.community.crewCode(crew))!)
  }, 120_000)

  it('shows friends and crew-mates only flair the rider owns, and a gold name only while it runs', async () => {
    const h = api.rider.community.hogbucks
    await expect(h.wear('title', 'title-duke')).rejects.toThrow(/isn't yours yet/)
    for (const [item, k] of [['title-duke', 't'], ['frame-fire', 'f'], ['wave-dab', 'w'], ['gold-name', 'g']] as const) await h.buy(item, key(k))
    await h.wear('title', 'title-duke')
    await h.wear('frame', 'frame-fire')
    const mine = await h.wear('wave', 'wave-dab')
    expect([mine.title, mine.frame, mine.wave, mine.goldUntil !== null]).toEqual(['Duke of Zone 2', 'fire', 'dab', true])
    const seen = (await api.friend.community.friendsNow()).find((f) => f.userId === uid.rider)!
    expect(seen.flair).toEqual(mine)
    const mates = await api.mate.community.race.avatars(crew)
    expect(mates.find((m) => m.userId === uid.rider)!.flair).toEqual(mine)
    sql(`update public.hogbucks_owned set until = now() - interval '1 second' where user_id = '${uid.rider}' and item = 'gold-name'`)
    const after = (await api.friend.community.friendsNow()).find((f) => f.userId === uid.rider)!
    expect(after.flair?.goldUntil).toBeNull()
    expect(after.flair?.title).toBe('Duke of Zone 2')
  })

  it('posts a sticker pack’s stickers only from its owner, and the crew sees them', async () => {
    await expect(api.mate.community.race.post(crew, { id: crypto.randomUUID(), body: null, sticker: 'hog-coin', picture: false, mentions: [] })).rejects.toThrow(/comes in a pack/)
    await api.rider.community.hogbucks.buy('stickers-1', key('s'))
    await api.rider.community.race.post(crew, { id: crypto.randomUUID(), body: null, sticker: 'hog-coin', picture: false, mentions: [] })
    const posts = await api.mate.community.race.posts(crew, null, 10)
    expect(posts.some((p) => p.sticker === 'hog-coin')).toBe(true)
  })

  it('takes a bribe once per tap and tells the crew, in the coach’s voice', async () => {
    const h = api.rider.community.hogbucks
    const before = (await h.me())!.balance
    const r = await h.bribe('intervals', 'drill-sergeant', key('b1'))
    expect([r.paid, r.crews]).toEqual([500, 1])
    expect((await h.bribe('intervals', 'drill-sergeant', key('b1'))).paid).toBe(0)
    expect((await h.me())!.balance).toBe(before - 500)
    const lines = (await api.mate.community.race.posts(crew, null, 20)).filter((p) => p.kind === 'bribe')
    expect(lines).toHaveLength(1)
    expect(lines[0]!.data).toMatchObject({ what: 'intervals', coach: 'drill-sergeant' })
    await expect(h.bribe('a nap', null, key('b2'))).rejects.toThrow(/can skip/)
    // once a day: a second would be charged with no line for the crew
    await expect(h.bribe('run', null, key('b3'))).rejects.toThrow(/already took a bribe today/)
    expect((await h.me())!.balance).toBe(before - 500)
  })

  it('roasts friends only, refuses a friend who can’t pay, and plays each once', async () => {
    const h = api.rider.community.hogbucks
    await expect(h.roast(uid.mate, null, 0, key('r0'))).rejects.toThrow(/only roasts your friends/)
    await h.roast(uid.friend, 'roast-comic', 3, key('r1'))
    await h.roast(uid.friend, 'roast-comic', 3, key('r1'))
    const waiting = await api.friend.community.hogbucks.roastsWaiting()
    expect(waiting).toHaveLength(1)
    expect(waiting[0]).toMatchObject({ from: uid.rider, name: 'rider', coach: 'roast-comic', line: 3 })
    await api.mate.community.hogbucks.roastPlayed(waiting[0]!.id)
    expect(await api.friend.community.hogbucks.roastsWaiting()).toHaveLength(1)
    await api.friend.community.hogbucks.roastPlayed(waiting[0]!.id)
    expect(await api.friend.community.hogbucks.roastsWaiting()).toHaveLength(0)
    await expect(api.friend.community.hogbucks.roast(uid.rider, null, 0, key('r2'))).rejects.toThrow(/150 to go/)
  })

  it('takes none for a friend with Dares Off, refuses a rider held back, and gives back one that never played', async () => {
    const h = api.rider.community.hogbucks
    await api.friend.community.hogbucks.roastMode('off')
    const before = (await h.me())!.balance
    await expect(h.roast(uid.friend, null, 1, key('r3'))).rejects.toThrow(/turned dares off/)
    expect((await h.me())!.balance).toBe(before)
    await api.friend.community.hogbucks.roastMode('wave')
    await h.roast(uid.friend, null, 1, key('r4'))
    // a week gone unplayed: back to the sender, kind refund
    sql(`update public.hogbucks_roasts set created_at = now() - interval '8 days' where from_user = '${uid.rider}' and line = 1`)
    expect(await h.roastsBack()).toBe(1)
    expect((await h.me())!.balance).toBe(before)
    expect(await api.friend.community.hogbucks.roastsWaiting()).toHaveLength(0)
    // held back by a report: no roasts, and none of theirs seen
    // (the reports trigger wants a signed-in reporter: the made-up report goes in under it)
    sql(`alter table public.reports disable trigger user; insert into public.reports (reporter, kind, target_id, reason, status) values ('${uid.friend}', 'rider', '${uid.rider}', 'other', 'open'); alter table public.reports enable trigger user`)
    await expect(h.roast(uid.friend, null, 2, key('r5'))).rejects.toThrow(/report about you/)
    sql(`delete from public.reports where target_id = '${uid.rider}'`)
  })

  it('spends a hype man once per ride', async () => {
    const h = api.rider.community.hogbucks
    await h.buy('coach-hype', key('h'))
    expect(await h.use('coach-hype', key('ride1'))).toBe(true)
    expect(await h.use('coach-hype', key('ride1'))).toBe(true)
    expect(await h.use('coach-hype', key('ride2'))).toBe(false)
  })
})
