// Opt-in checks of watching a friend ride (supabase/migrations/*_watch_along.sql, src/cloud/watch.ts) against a
// Supabase stack running on this machine, with Realtime, never the hosted project:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/watch.live.test.ts
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RiderSignal, WatcherSignal, WatchHeard } from '@core/community/watch'
import { CloudApi, type CloudConfig } from './api'
import { WatchSessions } from './watch'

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

const until = async (check: () => boolean, what: string, ms = 8_000): Promise<void> => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

const tick = { m: 1200, v: 9.5, s: 300, e: 310, state: 'riding' as const, p: 250, c: 92, h: 150, g: 2.5, step: null, prog: null, rest: null, pos: null }

describe.skipIf(!LIVE)('watching a friend ride, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `w${Date.now().toString(36)}`
  const who = ['jack', 'ray', 'dana', 'stranger'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const heard: Record<Who, WatchHeard[]> = { jack: [], ray: [], dana: [], stranger: [] }
  const sessions: Record<Who, WatchSessions> = {} as never
  const storages: Record<Who, ReturnType<typeof memoryStorage>> = {} as never
  const signals = (w: Who, kind: string) => heard[w].filter((h): h is { role: 'rider' | 'watcher'; signal: RiderSignal | WatcherSignal } => 'signal' in h && h.signal.kind === kind)
  const statuses = (w: Who) => heard[w].filter((h) => 'status' in h).map((h) => ('status' in h ? h.status : ''))
  let topic = ''

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      storages[w] = memoryStorage()
      const a = new CloudApi(cfg, storages[w])
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w[0]!.toUpperCase() + w.slice(1), photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
      sessions[w] = new WatchSessions(
        () => a.watch,
        (h) => heard[w].push(h),
      )
    }
    // Ray and Dana are Jack's friends; the stranger isn't
    for (const w of ['ray', 'dana'] as const) {
      await api.jack.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.jack, true)
    }
  }, 120_000)

  afterAll(async () => {
    for (const w of who) await sessions[w]?.closeAll()
  })

  it('opens a room only for the rider, keyed afresh each ride', async () => {
    expect((await sessions.jack.run({ op: 'room', open: true, fresh: true })).topic).toMatch(new RegExp(`^watch:${uid.jack}:[0-9a-f]{32}$`))
    topic = (await sessions.jack.run({ op: 'room', open: true, fresh: false })).topic!
    await until(() => statuses('jack').includes('joined'), "Jack's room")
    const again = await api.jack.watch.setRoom(true, true)
    expect(again).not.toBe(topic)
    topic = (await sessions.jack.run({ op: 'room', open: true, fresh: false })).topic!
    expect(topic).toBe(again)
  })

  it('lets a friend in, and says "here" to the rider, stamped by the database', async () => {
    expect((await sessions.ray.run({ op: 'join', rider: uid.jack })).topic).toBe(topic)
    await until(() => statuses('ray').includes('joined'), "Ray's seat")
    await sessions.ray.run({ op: 'here', on: true })
    await until(() => signals('jack', 'here').length > 0, 'here')
    // the first "here" since joining says so, for the rider's hello
    expect(signals('jack', 'here')[0]!.signal).toEqual({ kind: 'here', from: uid.ray, on: true, first: true, ride: null, entrance: null, sky: [] })
  })

  it('sends the ride to the friend watching, and nobody can send into the room but the rider', async () => {
    await sessions.jack.run({ op: 'signal', signal: { kind: 'tick', tick } })
    await until(() => signals('ray', 'tick').length > 0, 'tick')
    expect(signals('ray', 'tick')[0]!.signal).toEqual({ kind: 'tick', tick })
    // a watcher can read the room but not write into it: a "tick" from Ray never reaches Jack
    const seat = (sessions.ray as unknown as { seat: { link: { live: boolean; send: (s: RiderSignal) => void } } }).seat.link
    seat.send({ kind: 'tick', tick: { ...tick, m: 99 } })
    await new Promise((r) => setTimeout(r, 1_500))
    expect(signals('jack', 'tick')).toEqual([])
  })

  it('lets nobody put words in a watcher’s mouth, not even the rider', { timeout: 20_000 }, async () => {
    type Raw = { client: { channel: (n: string, o: unknown) => { subscribe: (cb: (s: string) => void) => void; send: (m: unknown) => Promise<string> } } }
    const raw = (a: CloudApi, name: string) => {
      const ch = (a as unknown as Raw).client.channel(name, { config: { private: true } })
      const status: string[] = []
      ch.subscribe((s) => status.push(s))
      return { ch, status }
    }
    const before = signals('ray', 'cheer').length
    // Jack's own account on a connection of its own (his app's already has the room open)
    const jack = new CloudApi(cfg, storages.jack)
    // a "cheer" sent into the room itself is nobody's: Ray's app doesn't listen for one there
    const room = raw(jack, topic)
    await until(() => room.status.includes('SUBSCRIBED'), 'Jack on his own room')
    await room.ch.send({ type: 'broadcast', event: 'cheer', payload: { id: uid.jack, from: uid.dana, body: 'fake' } })
    // and the stands take nothing from any app
    const stands = raw(jack, `${topic}:stands`)
    await until(() => stands.status.includes('SUBSCRIBED'), 'Jack on his stands')
    await stands.ch.send({ type: 'broadcast', event: 'cheer', payload: { id: uid.jack, from: uid.dana, body: 'fake' } })
    await new Promise((r) => setTimeout(r, 1_500))
    expect(signals('ray', 'cheer').length).toBe(before)
  })

  it('passes a cheer and an emote on with who sent them, kept for a report', async () => {
    const { id } = await sessions.ray.run({ op: 'cheer', body: 'Dig in', emote: null })
    await until(() => signals('jack', 'cheer').length > 0, 'cheer')
    expect(signals('jack', 'cheer')[0]!.signal).toEqual({ kind: 'cheer', id, from: uid.ray, body: 'Dig in', emote: null })
    await new Promise((r) => setTimeout(r, 1_100))
    await sessions.ray.run({ op: 'cheer', body: null, emote: 'fire' })
    await until(() => signals('jack', 'cheer').length > 1, 'emote')
    expect(signals('jack', 'cheer')[1]!.signal).toMatchObject({ from: uid.ray, body: null, emote: 'fire' })
    // two inside a second are refused
    await expect(sessions.ray.run({ op: 'cheer', body: 'Again', emote: null })).rejects.toThrow(/Slow down/)
    // Jack reports the cheer; the report carries its words
    await api.jack.community.report('watch_cheer', id!, 'harassment', null)
    expect(sql(`select rider || '|' || content from public.reports where kind = 'watch_cheer' and target_id = '${id}'`)).toBe(`${uid.ray}|Live cheer: Dig in`)
    expect(sql(`select public.moderate(id, 'remove') from public.reports where target_id = '${id}'`)).toBe('Taken down.')
    expect(sql(`select count(*) from public.watch_cheers where id = '${id}'`)).toBe('0')
  })

  it('keeps out anyone who is not a friend, even with the room’s name', async () => {
    expect(await sessions.stranger.run({ op: 'join', rider: uid.jack })).toEqual({ topic: null, refused: 'off' })
    // listening to the room's name straight away is refused by Realtime
    const link = await api.stranger.watch.listen(
      topic,
      () => undefined,
      (s) => heard.stranger.push({ role: 'watcher', status: s }),
    )
    await new Promise((r) => setTimeout(r, 2_500))
    expect(statuses('stranger')).not.toContain('joined')
    await link.close()
    await expect(api.stranger.watch.cheer(uid.jack, 'hi', null)).rejects.toThrow(/not watching/)
  })

  it('closes the door to anyone new, and lets whoever is in back in', async () => {
    await sessions.jack.run({ op: 'room', open: false, fresh: false })
    expect(await sessions.dana.run({ op: 'join', rider: uid.jack })).toEqual({ topic: null, refused: 'closed' })
    expect((await api.ray.watch.join(uid.jack)).topic).toBe(topic)
    expect(sql(`select watch_open from public.profiles where user_id = '${uid.jack}'`)).toBe('f')
    await sessions.jack.run({ op: 'room', open: true, fresh: false })
    expect((await sessions.dana.run({ op: 'join', rider: uid.jack })).topic).toBe(topic)
  })

  it('lets a watcher report someone else watching whom they aren’t friends with', async () => {
    // Ray and Dana are both Jack's friends, not each other's
    await api.ray.community.report('rider', uid.dana, 'spam', null)
    expect(sql(`select content from public.reports where kind = 'rider' and target_id = '${uid.dana}'`)).toMatch(/^Name: Dana/)
    // someone who never watched with them can't
    await expect(api.stranger.community.report('rider', uid.dana, 'spam', null)).rejects.toThrow(/isn.t there to report/)
  })

  it('leaves a blocked watcher in a room nobody uses', { timeout: 15_000 }, async () => {
    await api.jack.community.block(uid.dana)
    const moved = (await sessions.jack.run({ op: 'room', open: true, fresh: true })).topic!
    expect(moved).not.toBe(topic)
    await expect(api.dana.watch.cheer(uid.jack, 'hello?', null)).rejects.toThrow(/not watching/)
    expect((await api.dana.watch.join(uid.jack)).refused).toBe('off')
    // Ray heard the room move and joins the new one
    await until(() => signals('ray', 'moved').length > 0, 'moved')
    const joins = statuses('ray').filter((s) => s === 'joined').length
    expect((await sessions.ray.run({ op: 'join', rider: uid.jack })).topic).toBe(moved)
    await until(() => statuses('ray').filter((s) => s === 'joined').length > joins, 'Ray in the new room')
  })

  it('ends the ride: the door closes and friends no longer see a ride to watch', { timeout: 15_000 }, async () => {
    await sessions.jack.run({ op: 'leaveRoom' })
    await until(() => signals('ray', 'end').length > 0, 'end')
    const now = await api.ray.community.friendsNow()
    expect(now.find((n) => n.userId === uid.jack)?.watchOpen).toBe(false)
    expect(sql(`select watch_open from public.profiles where user_id = '${uid.jack}'`)).toBe('f')
  })

  it('leaves a room alone at another device’s launch while the account is riding', async () => {
    await api.jack.watch.setRoom(true, false)
    sql(`update public.profiles set riding_at = now() where user_id = '${uid.jack}'`)
    await api.jack.watch.reset(false)
    expect(sql(`select watch_open from public.profiles where user_id = '${uid.jack}'`)).toBe('t')
    await api.jack.watch.reset(true)
    expect(sql(`select watch_key is not null from public.profiles where user_id = '${uid.jack}'`)).toBe('t')
    // the stamp lapsed in a long pause, but someone was watching a moment ago: the ride's still going
    sql(`update public.profiles set riding_at = now() - interval '1 hour' where user_id = '${uid.jack}'`)
    sql(`update public.watch_guests set seen_at = now() where rider = '${uid.jack}'`)
    await api.jack.watch.reset(false)
    expect(sql(`select watch_open from public.profiles where user_id = '${uid.jack}'`)).toBe('t')
    // nobody riding and nobody watching: it shuts
    sql(`update public.watch_guests set seen_at = now() - interval '10 minutes' where rider = '${uid.jack}'`)
    await api.jack.watch.reset(false)
    expect(sql(`select watch_open from public.profiles where user_id = '${uid.jack}'`)).toBe('f')
  })

  it('takes the room away when the rider turns watching off', async () => {
    await api.jack.watch.setRoom(null, false)
    expect(sql(`select coalesce(watch_key, 'none') from public.profiles where user_id = '${uid.jack}'`)).toBe('none')
    expect((await api.ray.watch.join(uid.jack)).refused).toBe('off')
  })
})
