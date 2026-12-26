// Opt-in checks against a real Supabase stack running on this machine, never
// the hosted project. Start it, then run:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/live.test.ts
//
// Codes are read from the stack's mail catcher (Mailpit). The new-rider email
// goes to a catcher this test runs on the host; the database reaches it at
// host.docker.internal.
import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CloudApi, PASSWORD_REFUSED, type CloudConfig } from './api'
import type { RecordPush } from '@core/cloud/records'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

function sql(query: string): string {
  return execFileSync('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', query], { encoding: 'utf8' }).trim()
}

/**
 * Whether the stack has *_community_profiles_fixes.sql. The checks run against the five migrations hosted had
 * before it (the app must work there) and against all six; the review fixes' own checks need the sixth.
 */
const FIXES = LIVE && sql(`select to_regclass('public.community_limits') is not null`) === 't'

const memoryStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function codeFor(mail: string, email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = (await res.json()) as { messages?: { ID: string; Created: string }[] }
    const fresh = (list.messages ?? []).filter((m) => Date.parse(m.Created) >= after - 1000)
    if (fresh[0]) {
      const msg = (await (await fetch(`${mail}/api/v1/message/${fresh[0].ID}`)).json()) as { Text?: string; HTML?: string }
      const code = /\b(\d{6})\b/.exec(`${msg.Text ?? ''} ${msg.HTML ?? ''}`)?.[1]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no code arrived for ${email}`)
}

async function signUp(cfg: CloudConfig & { mail: string }, email: string, storage = memoryStorage()): Promise<CloudApi> {
  const api = new CloudApi(cfg, storage)
  const at = Date.now()
  await api.sendCode(email)
  await api.verifyCode(email, await codeFor(cfg.mail, email, at))
  return api
}

const rec = (kind: string, key: string, data: unknown, changedAt = Date.now(), extra: Partial<RecordPush> = {}): RecordPush => ({
  scope: 'data',
  kind,
  key,
  data,
  blobPath: null,
  deleted: false,
  hash: 'h',
  changedAt,
  deviceId: 'live-test',
  ...extra,
})

describe.skipIf(!LIVE)('cloud, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  let catcher: Server
  const caught: { auth: string; body: { subject?: string; to?: string[]; text?: string } }[] = []
  const run = Date.now().toString(36)
  const emailA = `rider-a-${run}@crankhog.test`
  const emailB = `rider-b-${run}@crankhog.test`
  let a: CloudApi
  let b: CloudApi

  beforeAll(async () => {
    cfg = localStack()
    catcher = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        caught.push({ auth: String(req.headers.authorization), body: JSON.parse(body || '{}') })
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}')
      })
    })
    await new Promise<void>((r) => catcher.listen(0, '0.0.0.0', r))
    const port = (catcher.address() as AddressInfo).port
    sql(
      `delete from vault.secrets where name like 'notify.%';` +
        `select vault.create_secret('re_test_key', 'notify.resend_key');` +
        `select vault.create_secret('owner@crankhog.test', 'notify.to');` +
        `select vault.create_secret('http://host.docker.internal:${port}/emails', 'notify.url');`,
    )
    a = await signUp(cfg, emailA)
    b = await signUp(cfg, emailB)
  }, 60_000)

  afterAll(async () => {
    sql(`delete from vault.secrets where name like 'notify.%';`)
    await new Promise<void>((r) => catcher?.close(() => r()))
  })

  it('emails the owner once per new rider, and not when a rider signs in again', async () => {
    for (let i = 0; i < 40 && caught.length < 2; i++) await new Promise((r) => setTimeout(r, 250))
    const subjects = caught.map((c) => c.body.subject)
    expect(subjects).toContain(`New CrankHog rider: ${emailA}`)
    expect(subjects).toContain(`New CrankHog rider: ${emailB}`)
    expect(caught[0]!.auth).toBe('Bearer re_test_key')
    expect(caught[0]!.body.to).toEqual(['owner@crankhog.test'])
    expect(caught.at(-1)!.body.text).toMatch(/\d+ riders? in total/)

    const before = caught.length
    await signUp(cfg, emailA) // signing in again
    await new Promise((r) => setTimeout(r, 2000))
    expect(caught.length).toBe(before)
  }, 30_000)

  it('signs in with a password only where the server gave the account one (App Review’s), refusing everyone else alike', async () => {
    const reviewer = `reviewer-${run}@crankhog.test`
    await signUp(cfg, reviewer)
    // the app has no way to set a password: it's given on the server, as for the review account
    sql(`update auth.users set encrypted_password = extensions.crypt('review-pass-1', extensions.gen_salt('bf')) where email = '${reviewer}'`)
    const api = new CloudApi(cfg, memoryStorage())
    expect(await api.signInWithPassword(reviewer, 'review-pass-1')).toMatchObject({ email: reviewer })
    expect(await api.account()).toMatchObject({ email: reviewer })
    // a wrong password, an account signed up by code with none, an address with no account: the same words for each
    for (const [email, password] of [
      [reviewer, 'review-pass-2'],
      [emailA, 'anything'],
      [`nobody-${run}@crankhog.test`, 'anything'],
    ] as const) {
      await expect(new CloudApi(cfg, memoryStorage()).signInWithPassword(email, password)).rejects.toMatchObject({ message: PASSWORD_REFUSED, kind: 'code' })
    }
  }, 30_000)

  it('pushes and pulls records in rev order, and an older change never overwrites a newer one', async () => {
    const t = Date.now()
    const revs = await a.push([rec('db:rides', 'r1', { n: 1 }, t), rec('db:rides', 'r2', { n: 2 }, t)])
    expect(revs.get('db:rides|r1')).toBeGreaterThan(0)
    const pulled = await a.pull('data', 0)
    expect(pulled.map((r) => r.key)).toEqual(['r1', 'r2'])
    expect(pulled[0]!.changedAt).toBe(t)

    const cursor = Math.max(...pulled.map((r) => r.rev))
    const stale = await a.push([rec('db:rides', 'r1', { n: 'old' }, t - 60_000)])
    expect(stale.has('db:rides|r1')).toBe(false)
    expect(await a.pull('data', cursor)).toEqual([])

    await a.push([rec('db:rides', 'r1', { n: 'new' }, t + 1)])
    const next = await a.pull('data', cursor)
    expect(next.map((r) => r.data)).toEqual([{ n: 'new' }])
  })

  it('goes by the server’s clock: a stamp from tomorrow holds nothing back, and a change made on the current copy always goes in', async () => {
    const DAY = 24 * 3600_000
    // a CloudApi stamps by its own clock, right here: a day out, it only has a wrong stamp left to send
    await a.push([rec('db:kv', 'clock', 1, Date.now() + DAY)])
    const first = (await a.fetch('db:kv', ['clock']))[0]!
    expect(first.changedAt).toBeLessThan(Date.now() + 5000)
    const revs = await a.push([rec('db:kv', 'clock', 2, Date.now())])
    const rev = revs.get('db:kv|clock')!
    expect(rev).toBeGreaterThan(first.rev)
    // older than what's here: refused on another rev, taken on this one
    expect((await a.push([rec('db:kv', 'clock', 3, Date.now() - DAY, { baseRev: first.rev })])).size).toBe(0)
    expect((await a.push([rec('db:kv', 'clock', 4, Date.now() - DAY, { baseRev: rev })])).size).toBe(1)
    expect((await a.fetch('db:kv', ['clock']))[0]!.data).toBe(4)
  })

  it("keeps riders apart: B sees none of A's records, blobs or secrets", async () => {
    await a.putBlob('streams/r1.bin.gz', new Uint8Array([1, 2, 3]))
    await a.putSecret('strava.tokens', '{"refreshToken":"a-secret"}', Date.now(), 'live-test')
    expect(await b.pull('data', 0)).toEqual([])
    expect(await b.pull('secrets', 0)).toEqual([])
    expect((await b.getSecrets(['strava.tokens'])).size).toBe(0)
    await expect(b.getBlob('streams/r1.bin.gz')).rejects.toThrow()
    expect(await a.getBlob('streams/r1.bin.gz')).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('keeps secrets in Vault: the records table has no value, only the rider reads it back', async () => {
    const t = Date.now()
    await a.putSecret('ai.key.anthropic', 'sk-test-123', t, 'live-test')
    const rows = await a.pull('secrets', 0)
    const row = rows.find((r) => r.key === 'ai.key.anthropic')!
    expect(row).toMatchObject({ kind: 'secret', data: null, hash: null, deleted: false })
    expect((await a.getSecrets(['ai.key.anthropic'])).get('ai.key.anthropic')).toBe('sk-test-123')
    expect(sql(`select count(*) from public.records where key = 'ai.key.anthropic' and data::text like '%sk-test%'`)).toBe('0')
    expect(sql(`select count(*) from vault.secrets where name like '%/ai.key.anthropic' and secret like '%sk-test%'`)).toBe('0')

    expect(await a.putSecret('ai.key.anthropic', 'sk-older', t - 1000, 'live-test')).toBeNull()
    expect((await a.getSecrets(['ai.key.anthropic'])).get('ai.key.anthropic')).toBe('sk-test-123')

    await a.deleteSecret('ai.key.anthropic', t + 1, 'live-test')
    expect((await a.getSecrets(['ai.key.anthropic'])).size).toBe(0)
    expect((await a.fetch('secret', ['ai.key.anthropic']))[0]!.deleted).toBe(true)
  })

  it('lets no signed-out caller near records, secrets or Vault', async () => {
    const anon = new CloudApi(cfg, memoryStorage())
    await expect(anon.pull('data', 0)).rejects.toThrow(/Signed out|permission|denied/i)
    const res = await fetch(`${cfg.url}/rest/v1/rpc/get_my_secrets`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'content-type': 'application/json' },
      body: JSON.stringify({ p_names: ['strava.tokens'] }),
    })
    expect(res.status).toBeGreaterThanOrEqual(400)
    const rows = await fetch(`${cfg.url}/rest/v1/records?select=key`, { headers: { apikey: cfg.key } })
    expect(rows.status === 200 ? await rows.json() : []).toEqual([])
  })

  it('deletes a rider’s whole cloud copy and account on request', async () => {
    await b.push([rec('db:plans', 'p1', { x: 1 }, Date.now(), { blobPath: 'db_plans/p1.json.gz', data: null })])
    await b.putBlob('db_plans/p1.json.gz', new Uint8Array([9]))
    await b.putSecret('intervals.config', 'x', Date.now(), 'live-test')
    await b.deleteMe()
    expect(sql(`select count(*) from auth.users where email = '${emailB}'`)).toBe('0')
    expect(sql(`select count(*) from vault.secrets where name like '%/intervals.config' and name not like (select id::text from auth.users where email = '${emailA}') || '%'`)).toBe('0')
    expect(sql(`select count(*) from storage.objects where bucket_id = 'crankhog' and name like '%/db_plans/p1.json.gz'`)).toBe('0')
  })
})

describe.skipIf(!LIVE)('community, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `c${Date.now().toString(36)}`
  const emails = { a: `ray-${run}@crankhog.test`, b: `bo-${run}@crankhog.test`, c: `cy-${run}@crankhog.test` }
  let a: CloudApi
  let b: CloudApi
  let c: CloudApi
  const bStorage = memoryStorage()
  const cStorage = memoryStorage()
  const tokenOf = (s: ReturnType<typeof memoryStorage>) => (JSON.parse(s.getItem('crankhog-cloud')!) as { access_token: string }).access_token
  /** What B gets asking the profiles table directly, past my_friends(): only B's own row (*_community_profiles_fixes.sql). */
  const profilesAsB = async () => {
    const token = (JSON.parse(bStorage.getItem('crankhog-cloud')!) as { access_token: string }).access_token
    const res = await fetch(`${cfg.url}/rest/v1/profiles?select=display_name,ftp_w,weight_kg`, { headers: { apikey: cfg.key, authorization: `Bearer ${token}` } })
    return ((await res.json()) as { display_name: string }[]).map((p) => p.display_name).sort()
  }
  const ride = (rideId: string) => ({ rideId, startedAt: Date.now() - 3_600_000, name: 'Sweet spot', kind: 'workout', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: 140, ftpW: 250, weightKg: 80, powerTrace: [180, 220, 200], detail: null, streamsPath: null })

  beforeAll(async () => {
    cfg = localStack()
    a = await signUp(cfg, emails.a)
    b = await signUp(cfg, emails.b, bStorage)
    c = await signUp(cfg, emails.c, cStorage)
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: true, status: null, card: null })
    await b.community.saveProfile({ displayName: 'Bo', photo: null, ftpW: 300, weightKg: 75, shareRides: true, status: null, card: null })
    await c.community.saveProfile({ displayName: 'Cy', photo: null, ftpW: null, weightKg: null, shareRides: true, status: null, card: null })
  }, 60_000)

  it('shows a ride only to friends, and kudos and comments only on rides you can see', async () => {
    await a.community.publish([ride('r1')])
    expect((await a.community.feed()).activities.map((x) => x.rideId)).toEqual(['r1'])
    expect((await b.community.feed()).activities).toEqual([])

    expect(await a.community.addFriend(emails.b)).toBe('requested')
    expect(await a.community.addFriend(emails.b)).toBe('pending')
    const incoming = await b.community.friends()
    expect(incoming).toEqual([expect.objectContaining({ name: 'Ray', direction: 'incoming', ftpW: null })]) // no numbers before accepting
    expect((await b.community.feed()).activities).toEqual([]) // still pending
    expect(await profilesAsB()).toEqual(['Bo']) // and Ray's FTP and weight stay hidden until B accepts

    const codeA = (await a.community.profile())!.friendCode
    expect(codeA).toMatch(/^[A-Z0-9]{8}$/)
    expect(await b.community.addFriend(`${codeA.slice(0, 4)}-${codeA.slice(4)}`)).toBe('accepted') // they'd asked already
    expect(await b.community.addFriend(emails.a)).toBe('already')
    expect((await a.community.friends())[0]).toEqual(expect.objectContaining({ name: 'Bo', direction: 'friend', ftpW: 300 }))
    // with the fixes, friends too come only through my_friends() and rider_profile(), which hide what a report holds back
    expect(await profilesAsB()).toEqual(FIXES ? ['Bo'] : ['Bo', 'Ray'])

    const feed = await b.community.feed()
    expect(feed.activities.map((x) => [x.rideId, x.avgPower])).toEqual([['r1', 200]])
    const id = feed.activities[0]!.id
    await b.community.kudos(id, true)
    await b.community.kudos(id, true) // twice is still once
    const said = await b.community.comment(id, 'Strong finish')
    const seen = await a.community.feed()
    expect(seen.kudos).toEqual([{ activityId: id, userId: expect.any(String) }])
    expect(seen.comments.map((x) => x.body)).toEqual(['Strong finish'])

    // a stranger can't see it, give kudos or comment
    expect((await c.community.feed()).activities).toEqual([])
    await expect(c.community.kudos(id, true)).rejects.toThrow()
    await expect(c.community.comment(id, 'hi')).rejects.toThrow()

    // the ride's owner may delete a friend's comment on it
    await a.community.deleteComment(said.id)
    expect((await a.community.feed()).comments).toEqual([])
  })

  it('lets a friend open the whole ride and its charts, and nobody else, and a ride points only at its own charts', async () => {
    const charts = new Uint8Array([31, 139, 8, 0, 1, 2, 3])
    await a.putBlob('community/r5.json.gz', charts)
    await a.community.publish([{ ...ride('r5'), detail: { name: 'Sweet spot', laps: [{ index: 0 }], notes: 'legs ok' } as never, streamsPath: 'community/r5.json.gz' }])
    const id = (await b.community.feed()).activities.find((x) => x.rideId === 'r5')!.id
    expect((await b.community.feed()).activities.find((x) => x.rideId === 'r5')).toEqual(expect.objectContaining({ hasDetail: true, hasStreams: true }))
    expect((await b.community.ride(id))?.detail).toEqual(expect.objectContaining({ notes: 'legs ok' }))
    expect(await b.community.rideStreams(id)).toEqual(charts)

    // a stranger: no ride, no charts, not even by the exact path
    expect(await c.community.ride(id)).toBeNull()
    expect(await c.community.rideStreams(id)).toBeNull()
    const uidA = (await a.community.profile())!.userId
    const res = await fetch(`${cfg.url}/storage/v1/object/crankhog/${uidA}/community/r5.json.gz`, { headers: { apikey: cfg.key, authorization: `Bearer ${tokenOf(cStorage)}` } })
    expect(res.ok).toBe(false)
    // and nothing else in A's folder opens up to B
    await a.putBlob('streams/private.bin.gz', charts)
    const own = await fetch(`${cfg.url}/storage/v1/object/crankhog/${uidA}/streams/private.bin.gz`, { headers: { apikey: cfg.key, authorization: `Bearer ${tokenOf(bStorage)}` } })
    expect(own.ok).toBe(false)

    // a ride can't point at another file, so it can't open one up to friends
    await expect(a.community.publish([{ ...ride('r6'), streamsPath: 'community/r5.json.gz' }])).rejects.toThrow()
    await a.community.unpublish(['r5'])
  })

  it('stops showing rides when sharing is off, and everything when the friendship ends', async () => {
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: false, status: null, card: null })
    expect((await b.community.feed()).activities).toEqual([])
    expect((await a.community.feed()).activities).toHaveLength(1) // still your own
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: true, status: null, card: null })
    expect((await b.community.feed()).activities).toHaveLength(1)

    await a.community.join('2026-12:distance', true)
    expect(await b.community.entries(['2026-12:distance'])).toHaveLength(1)
    expect(await c.community.entries(['2026-12:distance'])).toEqual([])

    const bo = (await a.community.friends())[0]!
    await a.community.removeFriend(bo.userId)
    expect((await b.community.feed()).activities).toEqual([])
    expect(await b.community.friends()).toEqual([])
    expect(await b.community.entries(['2026-12:distance'])).toEqual([])
  })

  it('says who it could not find, and won’t friend yourself', async () => {
    expect(await a.community.addFriend('nobody-here@crankhog.test')).toBe('not_found')
    expect(await a.community.addFriend('ZZZZZZZZ')).toBe('not_found')
    expect(await a.community.addFriend(emails.a)).toBe('self')
  })

  it('takes a deleted ride off the feed', async () => {
    await a.community.publish([ride('r2')])
    await a.community.unpublish(['r1', 'r2'])
    expect((await a.community.feed()).activities).toEqual([])
  })
})

describe.skipIf(!LIVE)('community safety, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  let catcher: Server
  const caught: { body: { subject?: string; to?: string[]; text?: string } }[] = []
  const run = `s${Date.now().toString(36)}`
  const emails = { a: `ann-${run}@crankhog.test`, b: `bea-${run}@crankhog.test`, c: `cal-${run}@crankhog.test`, d: `dot-${run}@crankhog.test` }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage(), d: memoryStorage() }
  const api: Record<'a' | 'b' | 'c' | 'd', CloudApi> = {} as never
  const uid: Record<'a' | 'b' | 'c' | 'd', string> = {} as never
  const token = (who: keyof typeof stores) => (JSON.parse(stores[who].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (who: keyof typeof stores, path: string, init: RequestInit = {}) =>
    fetch(`${cfg.url}/rest/v1/${path}`, { ...init, headers: { apikey: cfg.key, authorization: `Bearer ${token(who)}`, 'content-type': 'application/json', ...init.headers } })
  const ride = (rideId: string, name = 'Tempo') => ({ rideId, startedAt: Date.now() - 3_600_000, name, kind: 'workout', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: 140, ftpW: 250, weightKg: 80, powerTrace: [180, 220, 200], detail: null, streamsPath: null })
  const feedOf = async (who: keyof typeof stores) => api[who].community.feed()
  const rideIdsOf = async (who: keyof typeof stores) => (await feedOf(who)).activities.map((x) => x.rideId).sort()
  const activityId = async (rideId: string) => (await api.b.community.feed()).activities.find((x) => x.rideId === rideId)!.id
  const mailFor = async (n: number) => {
    for (let i = 0; i < 40 && caught.length < n; i++) await new Promise((r) => setTimeout(r, 250))
    return caught
  }
  const reportId = (where: string) => sql(`select id from public.reports where ${where} order by created_at desc limit 1`)

  beforeAll(async () => {
    cfg = localStack()
    catcher = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        caught.push({ body: JSON.parse(body || '{}') })
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}')
      })
    })
    await new Promise<void>((r) => catcher.listen(0, '0.0.0.0', r))
    const port = (catcher.address() as AddressInfo).port
    // no notify.to: sign-ups send nothing, and reports go to the published address
    sql(
      `delete from vault.secrets where name like 'notify.%';` +
        `select vault.create_secret('re_test_key', 'notify.resend_key');` +
        `select vault.create_secret('http://host.docker.internal:${port}/emails', 'notify.url');`,
    )
    for (const who of ['a', 'b', 'c', 'd'] as const) {
      api[who] = await signUp(cfg, emails[who], stores[who])
      await api[who].community.saveProfile({ displayName: { a: 'Ann', b: 'Bea', c: 'Cal', d: 'Dot' }[who], photo: null, ftpW: 250, weightKg: 70, shareRides: true, status: null, card: null })
      uid[who] = (await api[who].community.profile())!.userId
    }
    // Ann, Bea and Cal are all friends; Dot is a stranger
    for (const [x, y] of [['a', 'b'], ['a', 'c'], ['b', 'c']] as const) {
      expect(await api[x].community.addFriend(emails[y])).toBe('requested')
      expect(await api[y].community.addFriend(emails[x])).toBe('accepted')
    }
    await api.a.community.publish([ride('a1')])
    await api.b.community.publish([ride('b1'), ride('b2', 'Hill repeats')])
    await api.c.community.publish([ride('c1')])
  }, 90_000)

  afterAll(async () => {
    sql(`delete from vault.secrets where name like 'notify.%';`)
    await new Promise<void>((r) => catcher?.close(() => r()))
  })

  it('files a report as the rider who made it, holds the comment back from everyone but its author, and emails the moderator', async () => {
    const b1 = await activityId('b1')
    const said = await api.a.community.comment(b1, 'Nice and slow')
    expect((await feedOf('c')).comments.map((x) => x.body)).toContain('Nice and slow')

    await api.b.community.report('comment', said.id, 'harassment', 'Not the first time')
    expect((await feedOf('b')).comments.map((x) => x.id)).not.toContain(said.id)
    expect((await feedOf('c')).comments.map((x) => x.id)).not.toContain(said.id)
    expect((await feedOf('a')).comments.map((x) => x.id)).toContain(said.id) // its author still sees it

    // stored as Bea's, with whose it is and a copy filled in by the database
    expect(sql(`select reporter = '${uid.b}' and rider = '${uid.a}' and content = 'Nice and slow' and status = 'open' from public.reports where target_id = '${said.id}'`)).toBe('t')
    // Bea reads her own report; Ann reads none
    expect(((await (await rest('b', 'reports?select=kind')).json()) as unknown[]).length).toBe(1)
    expect(await (await rest('a', 'reports?select=kind')).json()).toEqual([])

    const mail = (await mailFor(1)).at(-1)!.body
    expect(mail.to).toEqual(['crankhogapp@gmail.com'])
    expect(mail.subject).toBe('CrankHog report: a comment by Ann')
    expect(mail.text).toContain(emails.b)
    expect(mail.text).toContain(emails.a)
    expect(mail.text).toContain('Bullying or harassment')
    expect(mail.text).toContain('Not the first time')
    expect(mail.text).toContain('Nice and slow')
    const id = reportId(`target_id = '${said.id}'`)
    expect(mail.text).toContain(`select public.moderate('${id}', 'remove');`)

    // the same report again does nothing more, and sends nothing
    const before = caught.length
    await api.b.community.report('comment', said.id, 'spam', null)
    expect(sql(`select count(*) from public.reports where target_id = '${said.id}'`)).toBe('1')
    await new Promise((r) => setTimeout(r, 1500))
    expect(caught.length).toBe(before)

    // dismissed, it shows again; taken down, it's gone
    expect(sql(`select public.moderate('${id}', 'dismiss')`)).toMatch(/Dismissed/)
    expect((await feedOf('c')).comments.map((x) => x.id)).toContain(said.id)
    expect(sql(`select public.moderate('${id}', 'remove')`)).toBe('Taken down.')
    expect(sql(`select count(*) from public.comments where id = '${said.id}'`)).toBe('0')
  })

  it('won’t take a report of something the rider can’t see, of their own, or in someone else’s name', async () => {
    const b1 = await activityId('b1')
    await expect(api.d.community.report('ride', b1, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    await expect(api.b.community.report('ride', b1, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    await expect(api.d.community.report('rider', uid.b, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    // a report sent straight to the API naming Ann as the reporter is still Cal's
    const res = await rest('c', 'reports', { method: 'POST', body: JSON.stringify({ reporter: uid.a, kind: 'ride', target_id: b1, reason: 'other' }) })
    expect(res.status).toBeLessThan(300)
    expect(sql(`select reporter = '${uid.c}' from public.reports where target_id = '${b1}'`)).toBe('t')
    // and no rider can change a report or act as the moderator
    const patch = await rest('c', `reports?target_id=eq.${b1}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) })
    expect(patch.status).toBeGreaterThanOrEqual(400)
    const moderate = await rest('b', 'rpc/moderate', { method: 'POST', body: JSON.stringify({ p_report: reportId(`target_id = '${b1}'`), p_action: 'dismiss' }) })
    expect(moderate.status).toBeGreaterThanOrEqual(400)
    expect(sql(`select status from public.reports where target_id = '${b1}'`)).toBe('open')
  })

  it('holds a reported ride back from its rider’s friends, and keeps a taken-down ride hidden when it’s sent again', async () => {
    // Cal reported b1 in the test before
    expect(await rideIdsOf('c')).not.toContain('b1')
    expect(await rideIdsOf('a')).not.toContain('b1')
    expect(await rideIdsOf('b')).toContain('b1') // still Bea's own
    expect(await api.a.community.ride(await activityId('b1'))).toBeNull()
    sql(`select public.moderate('${reportId(`target_id = '${await activityId('b1')}'`)}', 'remove')`)
    await api.b.community.publish([ride('b1', 'Tempo, renamed')])
    expect(await rideIdsOf('a')).not.toContain('b1')
    expect(await rideIdsOf('a')).toContain('b2')
  })

  it('shows a reported rider as "Rider" with no photo until the moderator decides', async () => {
    await api.c.community.saveProfile({ displayName: 'Cal', photo: 'data:image/jpeg;base64,AAAA', ftpW: 250, weightKg: 70, shareRides: true, status: null, card: null })
    await api.a.community.report('rider', uid.c, 'offensive', null)
    const cal = (await api.b.community.friends()).find((f) => f.userId === uid.c)!
    expect(cal).toEqual(expect.objectContaining({ name: 'Rider', photo: null }))
    expect(caught.at(-1)!.body.subject).toBe('CrankHog report: a name, photo or status by Cal')
    sql(`select public.moderate('${reportId(`target_id = '${uid.c}'`)}', 'dismiss')`)
    expect((await api.b.community.friends()).find((f) => f.userId === uid.c)!.name).toBe('Cal')
  })

  it('blocks: the friendship ends, neither sees the other anywhere, and the blocked rider can’t find or add them', async () => {
    const c1 = (await feedOf('a')).activities.find((x) => x.rideId === 'c1')!.id
    const a1 = (await feedOf('b')).activities.find((x) => x.rideId === 'a1')!.id
    await api.b.community.comment(c1, 'From Bea on Cal’s ride')
    await api.b.community.kudos(c1, true)
    await api.a.community.comment(c1, 'From Ann on Cal’s ride')
    await api.b.community.comment(a1, 'From Bea on Ann’s ride')

    await api.a.community.block(uid.b)

    expect((await api.a.community.friends()).map((f) => f.userId)).not.toContain(uid.b)
    expect((await api.b.community.friends()).map((f) => f.userId)).not.toContain(uid.a)
    expect(await rideIdsOf('a')).not.toContain('b2')
    expect(await rideIdsOf('b')).not.toContain('a1')
    // on Cal's ride, which both can see, each loses the other's comments and kudos
    const annSees = await feedOf('a')
    expect(annSees.comments.map((x) => x.body)).not.toContain('From Bea on Cal’s ride')
    expect(annSees.kudos.map((k) => k.userId)).not.toContain(uid.b)
    expect((await feedOf('b')).comments.map((x) => x.body)).not.toContain('From Ann on Cal’s ride')
    expect((await feedOf('c')).comments.map((x) => x.body)).toEqual(expect.arrayContaining(['From Bea on Cal’s ride', 'From Ann on Cal’s ride']))
    // Bea's comment on Ann's own ride is gone altogether
    expect(sql(`select count(*) from public.comments where body = 'From Bea on Ann’s ride'`)).toBe('0')
    // and no way back in
    expect(await api.b.community.addFriend(emails.a)).toBe('not_found')
    expect(await api.a.community.addFriend(emails.b)).toBe('blocked')
    await expect(api.b.community.comment(a1, 'Let me in')).rejects.toThrow()
    // Ann sees whom she blocked; Bea can't see that she was
    expect((await api.a.community.blocks()).map((r) => [r.userId, r.name])).toEqual([[uid.b, 'Bea']])
    expect(await api.b.community.blocks()).toEqual([])
    expect(await (await rest('b', 'blocks?select=blocker')).json()).toEqual([])
    // Ann can still report Bea after blocking her
    await api.a.community.report('rider', uid.b, 'harassment', null)

    await api.a.community.unblock(uid.b)
    expect(await api.a.community.blocks()).toEqual([])
    expect(await rideIdsOf('a')).not.toContain('b2') // unblocking doesn't make them friends again
    expect(await api.a.community.addFriend(emails.b)).toBe('requested')
    expect(await api.b.community.addFriend(emails.a)).toBe('accepted')
    sql(`select public.moderate('${reportId(`target_id = '${uid.b}'`)}', 'dismiss')`)
  })

  it('takes a banned rider out of Community, and leaves their own data alone', async () => {
    await api.c.community.report('rider', uid.d, 'spam', null).catch(() => undefined) // a stranger: refused
    expect(await api.d.community.addFriend(emails.c)).toBe('requested')
    await api.c.community.report('rider', uid.d, 'spam', null) // a request counts
    const id = reportId(`target_id = '${uid.d}'`)
    expect(sql(`select public.moderate('${id}', 'ban')`)).toMatch(/out of Community/)
    expect((await api.c.community.friends()).map((f) => f.userId)).not.toContain(uid.d)
    expect(await api.d.community.addFriend(emails.c)).toBe('banned')
    expect(await api.c.community.addFriend(emails.d)).toBe('not_found')
    await api.d.community.publish([ride('d1')])
    expect(await rideIdsOf('d')).toEqual(['d1'])
    sql(`select public.ban_rider('${uid.d}', null, false)`)
    expect(await api.c.community.addFriend(emails.d)).toBe('requested')
  })

  it('records the terms a rider agreed to, and keeps signed-out callers out', async () => {
    await api.a.community.agreeToTerms('2026-12-02')
    expect(sql(`select version from public.community_terms where user_id = '${uid.a}'`)).toBe('2026-12-02')
    const anon = (path: string, body: unknown) => fetch(`${cfg.url}/rest/v1/${path}`, { method: 'POST', headers: { apikey: cfg.key, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await anon('rpc/block_rider', { p_other: uid.a })).status).toBeGreaterThanOrEqual(400)
    expect((await anon('reports', { kind: 'rider', target_id: uid.a, reason: 'spam' })).status).toBeGreaterThanOrEqual(400)
    const read = await fetch(`${cfg.url}/rest/v1/reports?select=id`, { headers: { apikey: cfg.key } })
    expect(read.status === 200 ? await read.json() : []).toEqual([])
  })
})

describe.skipIf(!LIVE)('community profiles, duels, crews and challenges, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `p${Date.now().toString(36)}`
  const who = ['a', 'b', 'c', 'd'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ada-${run}@crankhog.test`, b: `ben-${run}@crankhog.test`, c: `cat-${run}@crankhog.test`, d: `dan-${run}@crankhog.test` }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage(), d: memoryStorage() }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (w: Who, path: string, init: RequestInit = {}) =>
    fetch(`${cfg.url}/rest/v1/${path}`, { ...init, headers: { apikey: cfg.key, authorization: `Bearer ${token(w)}`, 'content-type': 'application/json', ...init.headers } })
  const ride = (rideId: string, distanceM = 30_000) => ({ rideId, startedAt: Date.now() - 3_600_000, name: 'Endurance', kind: 'free', movingS: 3600, distanceM, climbM: 300, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: null, ftpW: 250, weightKg: 75, powerTrace: null, detail: null, streamsPath: null })
  const card = { v: 1, updatedAt: 1, since: 1, totals: { rides: 3, distanceM: 90_000, climbM: 900, movingS: 10_800, kj: 2_100, longestM: 30_000, longestS: 3600 }, sports: { ride: 3, run: 0, swim: 0, other: 0 }, year: null, curve: null, form: null, levels: null, coach: null, passport: [], awards: [{ id: 'first-ride', tier: 1, at: 1 }], pinned: ['first-ride'], race: { name: 'Mallorca 312', date: '2027-04-24', priority: 'A' }, wrapped: null, hills: [{ courseId: 'ventoux', climbId: 's218', seconds: 3900, at: 1 }] }
  const week = () => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    const end = new Date(d)
    end.setDate(end.getDate() + 7)
    return { startsAt: d.getTime(), endsAt: end.getTime() }
  }

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      api[w] = await signUp(cfg, emails[w], stores[w])
      await api[w].community.saveProfile({ displayName: { a: 'Ada', b: 'Ben', c: 'Cat', d: 'Dan' }[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await api[w].community.profile())!.userId
    }
    // Ada is friends with Ben and Cat; Ben and Cat aren't friends; Dan joins later with Ada's code
    for (const [x, y] of [['a', 'b'], ['a', 'c']] as const) {
      expect(await api[x].community.addFriend(emails[y])).toBe('requested')
      expect(await api[y].community.addFriend(emails[x])).toBe('accepted')
    }
    await api.a.community.publish([ride('a1', 40_000)])
    await api.b.community.publish([ride('b1', 25_000), ride('b2', 15_000)])
    await api.c.community.publish([ride('c1', 20_000)])
  }, 90_000)

  it('shows a friend the profile card and status line, and nobody else', async () => {
    await api.a.community.saveProfile({ displayName: 'Ada', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: 'Building for Mallorca', card: card as never })
    const seen = await api.b.community.riderProfile(uid.a)
    expect(seen).toEqual(expect.objectContaining({ name: 'Ada', status: 'Building for Mallorca', friendsSince: expect.any(Number) }))
    expect(seen!.card!.totals.rides).toBe(3)
    expect(seen!.card!.race!.name).toBe('Mallorca 312')
    expect(await api.b.community.riderProfile(uid.c)).toBeNull()
    expect(await api.d.community.riderProfile(uid.a)).toBeNull()
    const now = await api.b.community.friendsNow()
    expect(now).toEqual([expect.objectContaining({ userId: uid.a, status: 'Building for Mallorca', hills: [expect.objectContaining({ climbId: 's218', seconds: 3900 })] })])
    // a rider can't say who brought them in, or when they joined
    const sneak = await rest('b', `profiles?user_id=eq.${uid.b}`, { method: 'PATCH', body: JSON.stringify({ referred_by: uid.a }) })
    expect(sneak.status).toBeGreaterThanOrEqual(400)
  })

  it('marks a rider as riding now for their friends', async () => {
    await api.a.community.setRiding(true)
    expect((await api.b.community.friendsNow())[0]!.ridingAt).toEqual(expect.any(Number))
    await api.a.community.setRiding(false)
    expect((await api.b.community.friendsNow())[0]!.ridingAt).toBeNull()
  })

  it('shows a friend your avatar, and nobody else, and keeps it when a save leaves it out', async () => {
    const avatar = { v: 1, outfit: { helmet: 'helmet.propeller', jersey: 'jersey.flames', eyewear: 'eyewear.classic' }, sex: 'female', skin: 'umber', hair: 'auburn' }
    await api.a.community.saveProfile({ displayName: 'Ada', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: 'Building for Mallorca', card: undefined, avatar: avatar as never })
    expect(await api.b.community.riderAvatar(uid.a)).toEqual(avatar)
    expect(await api.a.community.riderAvatar(uid.a)).toEqual(expect.objectContaining({ sex: 'female' }))
    expect(await api.b.community.riderAvatar(uid.c)).toBeNull()
    expect(await api.d.community.riderAvatar(uid.a)).toBeNull()
    await api.a.community.saveProfile({ displayName: 'Ada', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: 'Building for Mallorca', card: undefined })
    expect((await api.b.community.riderAvatar(uid.a))!.skin).toBe('umber')
    // too big, or not an object at all, and the database says no
    for (const bad of [{ v: 1, junk: 'x'.repeat(3000) }, ['helmet.aero']]) {
      const res = await rest('a', `profiles?user_id=eq.${uid.a}`, { method: 'PATCH', body: JSON.stringify({ avatar: bad }) })
      expect(res.status).toBeGreaterThanOrEqual(400)
    }
  })

  it('passes a wave to a friend with the sender’s name and avatar, and a wave back, and nobody else', async () => {
    const since = Date.now() - 60_000
    await api.b.community.wave(uid.a, false)
    expect(await api.a.community.waves(since)).toEqual([expect.objectContaining({ from: uid.b, name: 'Ben', back: false, avatar: null, at: expect.any(Number) })])
    await api.a.community.wave(uid.b, true)
    expect((await api.b.community.waves(since)).map((w) => ({ from: w.from, back: w.back, skin: w.avatar?.skin }))).toEqual([{ from: uid.a, back: true, skin: 'umber' }])
    // never to someone who isn't a friend, and only the rider waved at reads them
    await expect(api.b.community.wave(uid.c, false)).rejects.toThrow()
    expect(await api.c.community.waves(since)).toEqual([])
    // once every 20 seconds to the same friend, dated by the database's clock whatever the sender says
    await expect(api.b.community.wave(uid.a, false)).rejects.toThrow(/You just waved/)
    const dated = await rest('c', 'waves', { method: 'POST', body: JSON.stringify({ from_user: uid.c, to_user: uid.a, created_at: '2020-01-01T00:00:00Z' }) })
    expect(dated.status).toBeLessThan(300)
    expect(sql(`select created_at > now() - interval '1 hour' from public.waves where from_user = '${uid.c}'`)).toBe('t')
    // nothing after the newest one seen
    const newest = Math.max(...(await api.a.community.waves(since)).map((w) => w.at))
    expect(await api.a.community.waves(newest)).toEqual([])
  })

  it('counts kudos either way and the riders a friend code brought in', async () => {
    const id = (await api.b.community.feed()).activities.find((x) => x.rideId === 'a1')!.id
    await api.b.community.kudos(id, true)
    expect(await api.a.community.kudosCounts(uid.b)).toEqual({ given: 0, received: 1, recruits: 0 })
    expect((await api.b.community.kudosCounts(uid.a)).given).toBe(1)
    expect(await api.d.community.kudosCounts(uid.a)).toEqual({ given: 0, received: 0, recruits: 0 })
    const code = (await api.a.community.profile())!.friendCode
    expect(await api.d.community.addFriend(code)).toBe('requested')
    expect((await api.a.community.kudosCounts()).recruits).toBe(1)
    await api.a.community.answerFriend(uid.d, false)
  })

  it('takes reactions on rides a rider can see, and only those', async () => {
    const id = (await api.b.community.feed()).activities.find((x) => x.rideId === 'a1')!.id
    await api.b.community.react(id, 'fire', true)
    await api.b.community.react(id, 'fire', true)
    await api.b.community.react(id, 'hog', true)
    expect((await api.c.community.feed()).reactions.filter((r) => r.activityId === id).map((r) => r.kind).sort()).toEqual(['fire', 'hog'])
    await expect(api.d.community.react(id, 'fire', true)).rejects.toThrow()
    await api.b.community.react(id, 'hog', false)
    expect((await api.a.community.feed()).reactions.map((r) => r.kind)).toEqual(['fire'])
  })

  it('runs a weekly duel between friends, sums it from their rides, and shows it to a friend of either', async () => {
    const { startsAt, endsAt } = week()
    const d = await api.a.community.startDuel(uid.b, 'distance', startsAt, endsAt)
    // the fixes say which rule; before them the app says it can't start, never the raw duplicate-key text
    await expect(api.a.community.startDuel(uid.b, 'time', startsAt, endsAt)).rejects.toThrow(FIXES ? /waiting for an answer already/ : /can’t start/)
    // not friends: turned down with a reason, never "Signed out of the cloud"
    await expect(api.d.community.startDuel(uid.a, 'distance', startsAt, endsAt)).rejects.toThrow(/can’t start/)
    expect((await api.b.community.duels()).find((x) => x.id === d.id)?.status).toBe('pending')
    // Cat is Ada's friend, not Ben's: she sees the duel once it's on, not before
    expect((await api.c.community.duels()).map((x) => x.id)).not.toContain(d.id)
    await api.b.community.answerDuel(d.id, true)
    expect((await api.c.community.duels()).map((x) => x.id)).toContain(d.id)
    expect(await api.c.community.duelScores([d.id])).toEqual([{ id: d.id, challengerTotal: 40_000, opponentTotal: 40_000 }])
    expect(await api.d.community.duelScores([d.id])).toEqual([])
    // a rider who stops sharing rides counts nothing
    await api.b.community.saveProfile({ displayName: 'Ben', photo: null, ftpW: 250, weightKg: 75, shareRides: false, status: null, card: null })
    expect((await api.a.community.duelScores([d.id]))[0]!.opponentTotal).toBe(0)
    await api.b.community.saveProfile({ displayName: 'Ben', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
  })

  it('sends a cheer only to a friend, shows it only to the two of them, and the moderator can take it down', async () => {
    await api.b.community.sendCheer(uid.a, '2027-04-24', 'Mallorca 312', 'Send it')
    await expect(api.d.community.sendCheer(uid.a, '2027-04-24', null, 'hi')).rejects.toThrow()
    const cheer = (await api.a.community.cheers()).find((x) => x.from === uid.b)!
    expect(cheer).toEqual(expect.objectContaining({ to: uid.a, raceOn: '2027-04-24', raceName: 'Mallorca 312', body: 'Send it' }))
    expect(await api.c.community.cheers()).toEqual([])
    await api.a.community.report('cheer', cheer.id, 'other', null)
    expect((await api.a.community.cheers()).map((x) => x.id)).not.toContain(cheer.id)
    expect((await api.b.community.cheers()).map((x) => x.id)).toContain(cheer.id)
    const report = sql(`select id from public.reports where kind = 'cheer' and target_id = '${cheer.id}'`)
    expect(sql(`select public.moderate('${report}', 'remove')`)).toBe('Taken down.')
    expect(sql(`select count(*) from public.cheers where id = '${cheer.id}'`)).toBe('0')
  })

  it('sends a workout to a friend, who takes it', async () => {
    await api.b.community.sendGift(uid.a, { v: 1, format: 'zwo', zwo: '<workout_file/>', minutes: 60 }, 'Over-unders', 'Hurts in a good way')
    await expect(api.d.community.sendGift(uid.a, { v: 1 }, 'x', null)).rejects.toThrow()
    const g = (await api.a.community.gifts()).find((x) => x.from === uid.b)!
    expect(g).toEqual(expect.objectContaining({ name: 'Over-unders', note: 'Hurts in a good way', status: 'pending' }))
    expect(await api.c.community.gifts()).toEqual([])
    // only the friend it went to answers it
    await api.c.community.answerGift(g.id, true)
    expect((await api.a.community.gifts()).find((x) => x.id === g.id)!.status).toBe('pending')
    await api.a.community.answerGift(g.id, true)
    expect((await api.b.community.gifts()).find((x) => x.id === g.id)!.status).toBe('accepted')
  })

  it('makes a crew of friends whose members see each other’s totals but not their rides', async () => {
    const crew = await api.a.community.createCrew('Tuesday lot')
    expect(await api.a.community.inviteToCrew(crew, uid.b)).toBe('invited')
    expect(await api.a.community.inviteToCrew(crew, uid.c)).toBe('invited')
    expect(await api.a.community.inviteToCrew(crew, uid.c)).toBe('already')
    expect(await api.a.community.inviteToCrew(crew, uid.d)).toBe('not_friends')
    await expect(api.d.community.inviteToCrew(crew, uid.a)).rejects.toThrow()
    expect((await api.b.community.crews()).find((x) => x.id === crew)).toEqual(expect.objectContaining({ name: 'Tuesday lot', myStatus: 'invited', invitedBy: 'Ada' }))
    await api.b.community.answerCrew(crew, true)
    await api.c.community.answerCrew(crew, true)
    const { startsAt, endsAt } = week()
    const board = await api.c.community.crewBoard(crew, startsAt, endsAt)
    // Ben isn't Cat's friend: with the fixes he's counted over the UTC week this one stands for, before them over hers
    const localWeek = Number(sql(`select coalesce(sum(distance_m), 0) from public.activities where user_id = '${uid.b}' and started_at >= to_timestamp(${startsAt / 1000}) and started_at < to_timestamp(${endsAt / 1000})`))
    const utcWeek = Number(sql(`select coalesce(sum(distance_m), 0) from public.activities where user_id = '${uid.b}' and started_at >= date_trunc('week', (to_timestamp(${startsAt / 1000}) + interval '14 hours') at time zone 'UTC') at time zone 'UTC' and started_at < (date_trunc('week', (to_timestamp(${startsAt / 1000}) + interval '14 hours') at time zone 'UTC') + interval '7 days') at time zone 'UTC'`))
    expect(board.map((m) => [m.name, m.distanceM]).sort()).toEqual([
      ['Ada', 40_000],
      ['Ben', FIXES ? utcWeek : localWeek],
      ['Cat', 20_000],
    ])
    // Cat still can't see Ben's rides
    expect((await api.c.community.feed()).activities.map((x) => x.rideId)).not.toContain('b1')
    expect(await api.d.community.crewBoard(crew, 0, Date.now())).toEqual([])
    // only the owner renames it or sets its journey
    await api.c.community.renameCrew(crew, 'Cat’s crew')
    expect((await api.a.community.crews()).find((x) => x.id === crew)!.name).toBe('Tuesday lot')
    await api.a.community.setCrewJourney(crew, 'ventoux')
    expect((await api.b.community.crews()).find((x) => x.id === crew)!.journeyCourse).toBe('ventoux')
    // a reported name shows as "Crew" until the moderator decides; taking it down renames it for good
    await api.c.community.report('crew', crew, 'offensive', null)
    expect((await api.c.community.crews()).find((x) => x.id === crew)!.name).toBe('Crew')
    expect((await api.a.community.crews()).find((x) => x.id === crew)!.name).toBe('Tuesday lot')
    const report = sql(`select id from public.reports where kind = 'crew' and target_id = '${crew}'`)
    sql(`select public.moderate('${report}', 'remove')`)
    expect((await api.a.community.crews()).find((x) => x.id === crew)!.name).toBe('Crew')
    expect((await api.b.community.crews()).find((x) => x.id === crew)!.name).toBe('Crew')
    // the owner leaving hands it to the longest-standing member
    await api.a.community.leaveCrew(crew)
    expect((await api.b.community.crews()).find((x) => x.id === crew)!.owner).toBe(uid.b)
  })

  it('sets a custom challenge for friends, skipping anyone who isn’t one, and adds up who joined', async () => {
    const id = await api.a.community.createChallenge({ title: 'December 100', metric: 'distance', goal: 100_000, startsAt: Date.now() - 86_400_000, endsAt: Date.now() + 86_400_000, invite: [uid.b, uid.d] })
    expect((await api.b.community.challenges()).find((x) => x.id === id)).toEqual(expect.objectContaining({ title: 'December 100', myStatus: 'invited', ownerName: 'Ada' }))
    expect(await api.d.community.challenges()).toEqual([])
    await api.b.community.answerChallenge(id, true)
    const board = await api.a.community.challengeBoard(id)
    expect(board.map((r) => [r.name, r.value]).sort()).toEqual([
      ['Ada', 40_000],
      ['Ben', 40_000],
    ])
    expect(await api.c.community.challengeBoard(id)).toEqual([])
    await api.a.community.deleteChallenge(id)
    expect(await api.b.community.challenges()).toEqual([])
  })

  it('clears duels, cheers and gifts between two riders when one blocks the other', async () => {
    await api.b.community.sendCheer(uid.a, '2027-04-24', null, 'Again')
    await api.b.community.block(uid.a)
    expect((await api.a.community.cheers()).filter((x) => x.from === uid.b)).toEqual([])
    expect((await api.a.community.duels()).filter((x) => x.opponent === uid.b)).toEqual([])
    expect((await api.a.community.gifts()).filter((x) => x.from === uid.b)).toEqual([])
    expect(await api.a.community.riderProfile(uid.b)).toBeNull()
    await api.b.community.unblock(uid.a)
  })

  it('clears a reported rider’s status and race with their name', async () => {
    await api.c.community.report('rider', uid.a, 'spam', null)
    const report = sql(`select id from public.reports where kind = 'rider' and target_id = '${uid.a}' order by created_at desc limit 1`)
    sql(`select public.moderate('${report}', 'remove')`)
    const p = await api.c.community.riderProfile(uid.a)
    expect(p).toEqual(expect.objectContaining({ name: 'Rider', status: null }))
    expect(p!.card!.race).toBeNull()
  })
})

describe.skipIf(!LIVE || !FIXES)('community review fixes, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `f${Date.now().toString(36)}`
  const who = ['a', 'b', 'c', 'd'] as const
  type Who = (typeof who)[number]
  const emails = { a: `eve-${run}@crankhog.test`, b: `fay-${run}@crankhog.test`, c: `gus-${run}@crankhog.test`, d: `hal-${run}@crankhog.test` }
  const names = { a: 'Eve', b: 'Fay', c: 'Gus', d: 'Hal' }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage(), d: memoryStorage() }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (w: Who, path: string, init: RequestInit = {}) =>
    fetch(`${cfg.url}/rest/v1/${path}`, { ...init, headers: { apikey: cfg.key, authorization: `Bearer ${token(w)}`, 'content-type': 'application/json', ...init.headers } })
  const profile = (w: Who, extra: Partial<Parameters<CloudApi['community']['saveProfile']>[0]> = {}) =>
    api[w].community.saveProfile({ displayName: names[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null, ...extra })
  const ride = (rideId: string, startedAt: number, distanceM: number) => ({ rideId, startedAt, name: 'Endurance', kind: 'free', movingS: 3600, distanceM, climbM: 0, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: null, ftpW: 250, weightKg: 75, powerTrace: null, detail: null, streamsPath: null })
  const card = (extra: Record<string, unknown> = {}) => ({ v: 1, updatedAt: 1, since: 1, totals: { rides: 1, distanceM: 1, climbM: 0, movingS: 1, kj: 1, longestM: 1, longestS: 1 }, sports: { ride: 0, run: 0, swim: 0, other: 0 }, year: null, curve: null, form: null, levels: null, coach: null, passport: [], awards: [], pinned: [], race: null, wrapped: null, hills: [], ...extra }) as never
  const H = 3_600_000
  const DAY = 24 * H
  /** Monday 00:00 UTC of this week, as the database counts it. */
  const utcMonday = () => Number(sql(`select extract(epoch from date_trunc('week', now() at time zone 'UTC') at time zone 'UTC') * 1000`))
  const reportCount = (target: string) => Number(sql(`select count(*) from public.reports where target_id = '${target}'`))
  const reportOf = (target: string) => sql(`select id from public.reports where target_id = '${target}' order by created_at desc limit 1`)

  beforeAll(async () => {
    cfg = localStack()
    // reports here email nobody
    sql(`delete from vault.secrets where name like 'notify.%';`)
    for (const w of who) {
      api[w] = await signUp(cfg, emails[w], stores[w])
      await profile(w)
      uid[w] = (await api[w].community.profile())!.userId
    }
    // Eve is friends with Fay and Gus, Fay with Hal; Fay and Gus aren't friends, nor are Eve and Hal
    for (const [x, y] of [['a', 'b'], ['a', 'c'], ['b', 'd']] as const) {
      expect(await api[x].community.addFriend(emails[y])).toBe('requested')
      expect(await api[y].community.addFriend(emails[x])).toBe('accepted')
    }
  }, 90_000)

  it('adds a crew board up only over this week, this month or the journey, and a non-friend over the whole UTC week', async () => {
    const monday = utcMonday()
    // Fay rides late on Sunday (UTC) and early on Monday
    await api.b.community.publish([ride('sun', monday - 2 * H, 7_000), ride('mon', monday + 30 * 60_000, 3_000)])
    const crew = await api.a.community.createCrew('Night shift')
    await api.a.community.inviteToCrew(crew, uid.b)
    await api.a.community.inviteToCrew(crew, uid.c)
    await api.b.community.answerCrew(crew, true)
    await api.c.community.answerCrew(crew, true)
    const fay = (rows: { name: string; distanceM: number }[]) => rows.find((m) => m.name === 'Fay')!.distanceM
    const exact = (from: number, to: number) => Number(sql(`select coalesce(sum(distance_m), 0) from public.activities where user_id = '${uid.b}' and started_at >= to_timestamp(${from / 1000}) and started_at < to_timestamp(${to / 1000})`))

    // this week as UTC+14 and as UTC−12 see it: Gus isn't Fay's friend, so he gets the UTC week either way
    const east = { from: monday - 14 * H, to: monday - 14 * H + 7 * DAY }
    const west = { from: monday + 12 * H, to: monday + 12 * H + 7 * DAY }
    const utc = exact(monday, monday + 7 * DAY)
    expect(fay(await api.c.community.crewBoard(crew, east.from, east.to))).toBe(utc)
    expect(fay(await api.c.community.crewBoard(crew, west.from, west.to))).toBe(utc)
    // Eve is her friend: she gets the window she asked for, Sunday's ride and all
    expect(fay(await api.a.community.crewBoard(crew, east.from, east.to))).toBe(exact(east.from, east.to))
    expect(exact(east.from, east.to)).toBeGreaterThanOrEqual(7_000)

    // a narrower window, any other length, or a week long past, is refused
    await expect(api.c.community.crewBoard(crew, monday - 3 * H, monday - H)).rejects.toThrow(/this week, this month/)
    await expect(api.c.community.crewBoard(crew, Date.now() - DAY, Date.now() + DAY)).rejects.toThrow(/this week, this month/)
    await expect(api.c.community.crewBoard(crew, monday - 21 * DAY, monday - 14 * DAY)).rejects.toThrow(/this week, this month/)
    // 13:00 UTC on a Monday is nobody's midnight (05:00 UTC is New York's, and allowed)
    await expect(api.c.community.crewBoard(crew, monday + 13 * H, monday + 13 * H + 7 * DAY)).rejects.toThrow(/this week, this month/)
    expect(fay(await api.c.community.crewBoard(crew, monday + 5 * H, monday + 5 * H + 7 * DAY))).toBe(utc)
    // this month, from the 1st where the test runs
    const d = new Date()
    const month = { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() }
    expect(await api.c.community.crewBoard(crew, month.from, month.to)).toHaveLength(3)

    // a journey starts by the database's clock, whatever the app says, and its board runs from then
    await api.a.community.setCrewJourney(crew, 'ventoux')
    const back = await rest('a', `crews?id=eq.${crew}`, { method: 'PATCH', body: JSON.stringify({ journey_started_at: '2020-01-01T00:00:00Z' }) })
    expect(back.status).toBeLessThan(300)
    const started = (await api.b.community.crews()).find((x) => x.id === crew)!.journeyStartedAt!
    expect(Math.abs(started - Date.now())).toBeLessThan(5 * 60_000)
    expect(fay(await api.c.community.crewBoard(crew, started, Date.now() + DAY))).toBe(0)
    await expect(api.c.community.crewBoard(crew, started - DAY, Date.now() + DAY)).rejects.toThrow(/this week, this month/)
    // and the owner can't change anything else about the crew from the app
    const owner = await rest('a', `crews?id=eq.${crew}`, { method: 'PATCH', body: JSON.stringify({ created_at: '2020-01-01T00:00:00Z' }) })
    expect(owner.status).toBeGreaterThanOrEqual(400)
    await api.a.community.deleteCrew(crew)
  })

  it('hides a duel from a friend of one duellist who is kept apart from the other', async () => {
    const monday = utcMonday()
    const d = await api.b.community.startDuel(uid.d, 'distance', monday, monday + 7 * DAY)
    await api.d.community.answerDuel(d.id, true)
    // Eve is Fay's friend, not Hal's: she sees the duel and its score
    expect((await api.a.community.duels()).map((x) => x.id)).toContain(d.id)
    expect(await api.a.community.duelScores([d.id])).toHaveLength(1)
    // once Hal blocks her, neither
    await api.d.community.block(uid.a)
    expect((await api.a.community.duels()).map((x) => x.id)).not.toContain(d.id)
    expect(await api.a.community.duelScores([d.id])).toEqual([])
    // Fay still sees her own
    expect((await api.b.community.duels()).map((x) => x.id)).toContain(d.id)
    await api.d.community.unblock(uid.a)
    await api.b.community.cancelDuel(d.id)
  })

  it('starts a duel only for a whole week, this one or next, one at a time and ten a day, and says why not', async () => {
    const monday = utcMonday()
    await expect(api.a.community.startDuel(uid.c, 'time', monday + 35 * DAY, monday + 42 * DAY)).rejects.toThrow('A duel is for this week or next.')
    await expect(api.a.community.startDuel(uid.c, 'time', monday, monday + DAY)).rejects.toThrow('A duel runs a whole week, Monday to Monday.')
    const first = await api.a.community.startDuel(uid.c, 'time', monday, monday + 7 * DAY)
    await expect(api.a.community.startDuel(uid.c, 'time', monday + 7 * DAY, monday + 14 * DAY)).rejects.toThrow(/waiting for an answer already/)
    await expect(api.c.community.startDuel(uid.a, 'time', monday + 7 * DAY, monday + 14 * DAY)).rejects.toThrow(/waiting for an answer already/)
    // answered, the next week's can be asked, but not another that overlaps this one
    await api.c.community.answerDuel(first.id, true)
    await expect(api.a.community.startDuel(uid.c, 'time', monday + 9 * 3_600_000, monday + 7 * DAY + 9 * 3_600_000)).rejects.toThrow(/on with them that week/)
    // the week after, from a Monday nine hours earlier (a friend's time zone): it overlaps the last by nine hours, and that's allowed
    const next = await api.a.community.startDuel(uid.c, 'time', monday + 7 * DAY - 9 * 3_600_000, monday + 14 * DAY - 9 * 3_600_000)
    for (const x of [first, next]) await api.a.community.cancelDuel(x.id)
    // its date is the database's
    expect(Number(sql(`select count(*) from public.duels where challenger = '${uid.a}' and created_at < now() - interval '1 hour'`))).toBe(0)
    // ten asked today (two above), whatever became of them
    for (let i = 0; i < 8; i++) await api.a.community.cancelDuel((await api.a.community.startDuel(uid.c, 'time', monday, monday + 7 * DAY)).id)
    await expect(api.a.community.startDuel(uid.c, 'time', monday, monday + 7 * DAY)).rejects.toThrow("You've started ten duels today. Try again tomorrow.")
  })

  it('dates cheers and sent workouts by the database’s clock, and says when there have been too many', async () => {
    const back = await rest('b', 'cheers', { method: 'POST', body: JSON.stringify({ from_user: uid.b, to_user: uid.a, race_on: '2027-04-24', body: 'Back-dated', created_at: '2020-01-01T00:00:00Z' }) })
    expect(back.status).toBeLessThan(300)
    expect(sql(`select created_at > now() - interval '1 hour' from public.cheers where from_user = '${uid.b}' and body = 'Back-dated'`)).toBe('t')
    for (let i = 0; i < 29; i++) await api.b.community.sendCheer(uid.a, '2027-04-24', null, `Go ${i}`)
    await expect(api.b.community.sendCheer(uid.a, '2027-04-24', null, 'One more')).rejects.toThrow(/a lot of cheers for one day/)
  })

  it('lets a rider read only their own profiles row, and friends still see each other’s rides', async () => {
    const direct = await rest('a', `profiles?select=user_id,display_name,status,card`)
    expect(((await direct.json()) as { user_id: string }[]).map((r) => r.user_id)).toEqual([uid.a])
    await api.b.community.publish([ride('seen', Date.now() - H, 1_000)])
    expect((await api.a.community.feed()).activities.map((x) => x.rideId)).toContain('seen')
    await profile('b', { shareRides: false })
    expect((await api.a.community.feed()).activities.map((x) => x.rideId)).not.toContain('seen')
    await profile('b')
  })

  it('counts nothing for a rider asked into a crew and not joined yet', async () => {
    const monday = utcMonday()
    const crew = await api.a.community.createCrew('Not yet')
    await api.a.community.inviteToCrew(crew, uid.b)
    await api.a.community.inviteToCrew(crew, uid.c)
    await api.c.community.answerCrew(crew, true)
    // Fay has rides this week; asked in and not joined, she counts nothing, to Gus (not her friend) or anyone
    for (const w of ['a', 'c'] as const) {
      const fay = (await api[w].community.crewBoard(crew, monday, monday + 7 * DAY)).find((m) => m.userId === uid.b)!
      expect(fay).toEqual(expect.objectContaining({ status: 'invited', rides: 0, distanceM: 0, movingS: 0, kj: 0, tss: 0, climbM: 0 }))
    }
    await api.a.community.deleteCrew(crew)
  })

  it('refuses a custom challenge that has already ended', async () => {
    const now = Date.now()
    await expect(api.d.community.createChallenge({ title: 'Last month', metric: 'rides', goal: 1, startsAt: now - 40 * DAY, endsAt: now - 30 * DAY, invite: [] })).rejects.toThrow('A challenge has to end today or later.')
  })

  it('holds a custom coach’s name back with the rider, shows it to the moderator, and takes it down', async () => {
    await profile('a', { card: card({ coach: { id: 'custom:x', name: 'Coach Zed' }, race: { name: 'Gran Fondo', date: '2027-05-01', priority: 'A' }, wrapped: { year: 2026, longest: { name: 'Long one', distanceM: 1, movingS: 1, at: 1 } } }) })
    expect((await api.c.community.riderProfile(uid.a))!.card!.coach!.name).toBe('Coach Zed')
    await api.b.community.report('rider', uid.a, 'offensive', null)
    const held = (await api.c.community.riderProfile(uid.a))!
    expect(held.name).toBe('Rider')
    expect(held.card).toEqual(expect.objectContaining({ coach: null, race: null, wrapped: null }))
    expect(held.card!.totals.rides).toBe(1)
    expect(sql(`select content from public.reports where id = '${reportOf(uid.a)}'`)).toContain('Coach: Coach Zed')
    sql(`select public.moderate('${reportOf(uid.a)}', 'remove')`)
    expect(sql(`select coalesce(card ->> 'coach', 'none') || '|' || coalesce(card ->> 'wrapped', 'none') from public.profiles where user_id = '${uid.a}'`)).toBe('none|none')
    // a card left out of a save stays as it was
    await profile('c', { card: card({ totals: { rides: 9, distanceM: 1, climbM: 0, movingS: 1, kj: 1, longestM: 1, longestS: 1 } }) })
    await api.c.community.saveProfile({ displayName: 'Gus', photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: 'Back', card: undefined })
    expect((await api.a.community.riderProfile(uid.c))!).toEqual(expect.objectContaining({ status: 'Back', card: expect.objectContaining({ totals: expect.objectContaining({ rides: 9 }) }) }))
  })

  it('keeps a crew’s taken-down name down, and lets a rider report something again once it changes', async () => {
    const crew = await api.a.community.createCrew('Grim lot')
    await api.a.community.inviteToCrew(crew, uid.b)
    await api.b.community.answerCrew(crew, true)
    await api.b.community.report('crew', crew, 'offensive', null)
    sql(`select public.moderate('${reportOf(crew)}', 'remove')`)
    await expect(api.a.community.renameCrew(crew, 'Grim lot again')).rejects.toThrow(/taken down/)
    expect((await api.b.community.crews()).find((x) => x.id === crew)!.name).toBe('Crew')
    // it's still the crew for its members, and taken down for good: a new report adds nothing
    const read = await rest('b', `crews?id=eq.${crew}&select=name`)
    expect(await read.json()).toEqual([{ name: 'Crew' }])
    await api.b.community.report('crew', crew, 'offensive', null)
    expect(reportCount(crew)).toBe(1)
    // the owner can still set its journey
    await api.a.community.setCrewJourney(crew, 'ventoux')
    await api.a.community.deleteCrew(crew)

    // a status the moderator found fine can't be reported again as it is, but can once it changes
    await profile('c', { status: 'Riding to the coast' })
    await api.a.community.report('rider', uid.c, 'other', null)
    sql(`select public.moderate('${reportOf(uid.c)}', 'dismiss')`)
    await api.a.community.report('rider', uid.c, 'other', null)
    expect(reportCount(uid.c)).toBe(1)
    await profile('c', { status: 'Something worse' })
    await api.a.community.report('rider', uid.c, 'harassment', null)
    expect(reportCount(uid.c)).toBe(2)
    expect(sql(`select status from public.reports where target_id = '${uid.c}' order by created_at desc limit 1`)).toBe('open')
    sql(`select public.moderate('${reportOf(uid.c)}', 'dismiss')`)

    // a new photo can be reported once an old one was found fine
    await profile('c', { status: 'Something worse', photo: 'data:image/jpeg;base64,AAAA' })
    await api.a.community.report('rider', uid.c, 'sexual', null)
    sql(`select public.moderate('${reportOf(uid.c)}', 'dismiss')`)
    await profile('c', { status: 'Something worse', photo: 'data:image/jpeg;base64,BBBB' })
    await api.a.community.report('rider', uid.c, 'sexual', null)
    expect(reportCount(uid.c)).toBe(4)
    expect(sql(`select content from public.reports where id = '${reportOf(uid.c)}'`)).toMatch(/Photo: yes \([0-9a-f]{8}\)/)

    // taking it down after it was dismissed takes it down: every report of it is removed, and it's held back
    sql(`select public.moderate('${reportOf(uid.c)}', 'remove')`)
    expect(sql(`select string_agg(distinct status, ',') from public.reports where target_id = '${uid.c}'`)).toBe('removed')
    expect((await api.a.community.riderProfile(uid.c))!.name).toBe('Rider')
  })

  it('shows the moderator a gifted workout’s file', async () => {
    await api.b.community.sendGift(uid.a, { v: 1, format: 'zwo', zwo: '<workout_file><description>Cue words here</description></workout_file>', minutes: 30 }, 'Tempo', null)
    const g = (await api.a.community.gifts()).find((x) => x.from === uid.b)!
    await api.a.community.report('gift', g.id, 'offensive', null)
    expect(sql(`select content from public.reports where target_id = '${g.id}'`)).toContain('Cue words here')
  })

  it('counts every crew and challenge started in a day, and caps invitations', async () => {
    const now = Date.now()
    for (let i = 0; i < 10; i++) {
      const id = await api.c.community.createChallenge({ title: `Week ${i}`, metric: 'rides', goal: 1, startsAt: now, endsAt: now + 7 * DAY, invite: [] })
      await api.c.community.deleteChallenge(id)
    }
    await expect(api.c.community.createChallenge({ title: 'One more', metric: 'rides', goal: 1, startsAt: now, endsAt: now + DAY, invite: [] })).rejects.toThrow(/ten challenges today/)
    for (let i = 0; i < 10; i++) await api.c.community.deleteCrew(await api.c.community.createCrew(`Crew ${i}`))
    await expect(api.c.community.createCrew('One more')).rejects.toThrow(/ten crews today/)

    const crew = await api.d.community.createCrew('Asking a lot')
    for (let i = 0; i < 60; i++) {
      expect(await api.d.community.inviteToCrew(crew, uid.b)).toBe('invited')
      await api.b.community.answerCrew(crew, false)
    }
    await expect(api.d.community.inviteToCrew(crew, uid.b)).rejects.toThrow(/invitations/)
    await api.d.community.deleteCrew(crew)
  }, 60_000)
})

const WAVE_FIXES = LIVE && sql(`select to_regclass('public.waves_at') is not null`) === 't'

describe.skipIf(!LIVE || !WAVE_FIXES)('waves and limits after review, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `w${Date.now().toString(36)}`
  const who = ['a', 'b', 'c'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ivy-${run}@crankhog.test`, b: `jon-${run}@crankhog.test`, c: `kim-${run}@crankhog.test` }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage() }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (w: Who | null, path: string, init: RequestInit = {}) =>
    fetch(`${cfg.url}/rest/v1/${path}`, { ...init, headers: { apikey: cfg.key, ...(w ? { authorization: `Bearer ${token(w)}` } : {}), 'content-type': 'application/json', prefer: 'return=representation', ...init.headers } })

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      api[w] = await signUp(cfg, emails[w], stores[w])
      await api[w].community.saveProfile({ displayName: { a: 'Ivy', b: 'Jon', c: 'Kim' }[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await api[w].community.profile())!.userId
    }
    // Ivy is friends with Jon and Kim
    for (const y of ['b', 'c'] as const) {
      expect(await api.a.community.addFriend(emails[y])).toBe('requested')
      expect(await api[y].community.addFriend(emails.a)).toBe('accepted')
    }
  }, 90_000)

  it('lets nobody delete a wave, so the 20-second gap holds, and lets no one signed out near the table', async () => {
    await api.a.community.wave(uid.b, false)
    const gone = await rest('a', `waves?from_user=eq.${uid.a}`, { method: 'DELETE' })
    expect(gone.status).toBeGreaterThanOrEqual(400)
    expect(sql(`select count(*) from public.waves where from_user = '${uid.a}'`)).toBe('1')
    await expect(api.a.community.wave(uid.b, false)).rejects.toThrow(/You just waved/)
    expect((await rest(null, 'waves?select=id')).status).toBeGreaterThanOrEqual(400)
    expect((await rest(null, 'waves', { method: 'POST', body: JSON.stringify({ from_user: uid.a, to_user: uid.b }) })).status).toBeGreaterThanOrEqual(400)
  })

  it('clears everyone’s waves from before yesterday as any wave is sent', async () => {
    // (inserting dates it now, whatever it says: the trigger. So it's dated back after)
    sql(`insert into public.waves (from_user, to_user) values ('${uid.c}', '${uid.a}'); update public.waves set created_at = now() - interval '3 days' where from_user = '${uid.c}'`)
    expect(sql(`select count(*) from public.waves where from_user = '${uid.c}'`)).toBe('1')
    await api.b.community.wave(uid.a, false)
    expect(sql(`select count(*) from public.waves where from_user = '${uid.c}'`)).toBe('0')
  })

  it('never passes a wave between riders kept apart, or from a banned rider', async () => {
    await api.c.community.block(uid.a)
    await expect(api.a.community.wave(uid.c, false)).rejects.toThrow()
    await expect(api.c.community.wave(uid.a, false)).rejects.toThrow()
    await api.c.community.unblock(uid.a)
    sql(`insert into public.community_bans (user_id, reason) values ('${uid.b}', 'test') on conflict do nothing`)
    try {
      sql(`delete from public.waves where from_user = '${uid.b}'`)
      await expect(api.b.community.wave(uid.a, false)).rejects.toThrow()
    } finally {
      sql(`delete from public.community_bans where user_id = '${uid.b}'`)
    }
  })

  it('gives no allowance back for a deleted cheer', async () => {
    for (let i = 0; i < 30; i++) {
      await api.a.community.sendCheer(uid.b, '2027-04-24', null, `Go ${i}`)
      const mine = (await api.a.community.cheers()).filter((x) => x.from === uid.a)
      for (const c of mine) await api.a.community.deleteCheer(c.id)
    }
    await expect(api.a.community.sendCheer(uid.b, '2027-04-24', null, 'One more')).rejects.toThrow(/a lot of cheers for one day/)
  }, 60_000)
})
