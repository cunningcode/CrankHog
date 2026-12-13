import { describe, expect, it } from 'vitest'
import { APP_SHARE, DAILY, handle, safeFileName, sha256Hex, type Db, type Deps, type StravaUrls } from './handler'

const app = { clientId: '283634', clientSecret: 'the-secret', callbackUrl: 'https://fn.test/functions/v1/strava-oauth/callback', doneUrl: 'https://crankhog.app/strava/' }
const urls: StravaUrls = { token: 'https://strava.test/oauth/token', revoke: 'https://strava.test/oauth/revoke', authorize: 'https://strava.test/oauth/authorize', api: 'https://strava.test/api/v3' }
const NOW = Date.parse('2026-12-12T12:00:00Z')

interface Call {
  url: string
  init: RequestInit
}

function fakeStrava(reply: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const call = { url, init }
    calls.push(call)
    return reply(call)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

/** The database as the function sees it: each rpc answered from `answers` (a value, or a function of the args), every call kept. */
function fakeDb(answers: Record<string, unknown> = {}, users: Record<string, string> = { 'jwt-ray': 'user-ray' }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers[fn]
      return (typeof a === 'function' ? (a as (x: Record<string, unknown>) => unknown)(args) : (a ?? null)) as T
    },
    async user(jwt: string) {
      return users[jwt] ?? null
    },
  }
  return { db, calls }
}

const mac = (body: unknown) => new Request('https://fn.test/strava-oauth', { method: 'POST', body: JSON.stringify(body) })
const post = (body: unknown, jwt = 'jwt-ray') => new Request('https://fn.test/strava-oauth', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' } })
const cb = (q: string) => new Request(`https://fn.test/functions/v1/strava-oauth/callback?${q}`)

const tokenAnswer = () =>
  Response.json({
    token_type: 'Bearer',
    access_token: 'a1',
    refresh_token: 'r1',
    expires_at: 1_800_000_000,
    athlete: { id: 42, firstname: 'Ray', lastname: 'F', city: 'La Quinta', profile: 'https://pic' },
  })

const deps = (over: Partial<Deps> = {}): Deps => ({ app, db: null, urls, now: () => NOW, sleep: async () => undefined, ...over })

/** A FIT file's first bytes: a 14-byte header saying ".FIT", and a few more. */
function fitBytes(n = 40): Uint8Array {
  const b = new Uint8Array(n)
  b[0] = 14
  b.set([0x2e, 0x46, 0x49, 0x54], 8)
  return b
}

describe('strava-oauth: the Mac app, tokens passing through', () => {
  it('swaps a code for tokens with the app secret, and hands back only what the Mac keeps', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(mac({ op: 'exchange', code: 'c0de' }), deps({ fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ access_token: 'a1', refresh_token: 'r1', expires_at: 1_800_000_000, athlete: { id: 42, firstname: 'Ray', lastname: 'F' } })
    expect(s.calls[0]!.url).toBe(urls.token)
    expect(JSON.parse(String(s.calls[0]!.init.body))).toEqual({ client_id: '283634', client_secret: 'the-secret', grant_type: 'authorization_code', code: 'c0de' })
    // only the Mac's main process calls these: no CORS
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('refreshes a token', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(mac({ op: 'refresh', refreshToken: 'r0' }), deps({ fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(JSON.parse(String(s.calls[0]!.init.body))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'r0', client_secret: 'the-secret' })
  })

  it('revokes with Basic auth, as Strava asks', async () => {
    const s = fakeStrava(() => new Response(null, { status: 200 }))
    const res = await handle(mac({ op: 'revoke', token: 'r1' }), deps({ fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(s.calls[0]!.url).toBe(urls.revoke)
    expect((s.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Basic ${btoa('283634:the-secret')}`)
    expect(String(s.calls[0]!.init.body)).toBe('token=r1')
  })

  it("passes Strava's refusal through with its status, so the app knows a refused refresh from a busy Strava", async () => {
    const refused = fakeStrava(() => Response.json({ message: 'Bad Request', errors: [{ resource: 'RefreshToken', code: 'invalid' }] }, { status: 400 }))
    const res = await handle(mac({ op: 'refresh', refreshToken: 'old' }), deps({ fetch: refused.fetchImpl }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: 'Bad Request', errors: [{ resource: 'RefreshToken', code: 'invalid' }] })

    const busy = fakeStrava(() => Response.json({ message: 'Rate Limit Exceeded' }, { status: 429, headers: { 'retry-after': '60' } }))
    const r2 = await handle(mac({ op: 'exchange', code: 'c' }), deps({ fetch: busy.fetchImpl }))
    expect(r2.status).toBe(429)
    expect(r2.headers.get('retry-after')).toBe('60')
  })

  it('refuses anything else before Strava sees it', async () => {
    const s = fakeStrava(tokenAnswer)
    const d = deps({ fetch: s.fetchImpl })
    expect((await handle(new Request('https://fn.test/strava-oauth'), d)).status).toBe(405)
    expect((await handle(mac({ op: 'exchange' }), d)).status).toBe(400)
    expect((await handle(mac({ op: 'exchange', code: 'a b' }), d)).status).toBe(400)
    expect((await handle(mac({ op: 'deauthorize', token: 'x' }), d)).status).toBe(400)
    expect((await handle(mac({ op: 'exchange', code: 'x'.repeat(5000) }), d)).status).toBe(413)
    // over 2,000 bytes is refused unread, as before account sign-ins
    expect((await handle(new Request('https://fn.test', { method: 'POST', body: 'x'.repeat(5000) }), d)).status).toBe(413)
    expect(s.calls).toHaveLength(0)
  })

  it('says so when the secret was never set', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(mac({ op: 'exchange', code: 'c' }), deps({ app: null, fetch: s.fetchImpl }))
    expect(res.status).toBe(503)
    expect(s.calls).toHaveLength(0)
  })

  it('answers 502 when Strava is unreachable', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect((await handle(mac({ op: 'exchange', code: 'c' }), deps({ fetch: fetchImpl }))).status).toBe(502)
  })

  it('needs no database for the Mac', async () => {
    const s = fakeStrava(tokenAnswer)
    expect((await handle(mac({ op: 'exchange', code: 'c' }), deps({ db: null, fetch: s.fetchImpl }))).status).toBe(200)
  })
})

describe('strava-oauth: signing in through a CrankHog account', () => {
  it('needs a CrankHog session, and a server set up for it', async () => {
    const { db, calls } = fakeDb({ strava_begin: 'ok' })
    expect((await handle(post({ op: 'start' }, 'jwt-nobody'), deps({ db }))).status).toBe(401)
    expect((await handle(new Request('https://fn.test/strava-oauth', { method: 'POST', body: JSON.stringify({ op: 'start' }) }), deps({ db }))).status).toBe(401)
    expect((await handle(post({ op: 'start' }), deps({ db: null }))).status).toBe(503)
    expect((await handle(post({ op: 'start' }), deps({ db, app: { clientId: '283634', clientSecret: 's' } }))).status).toBe(503)
    expect(calls.filter((c) => c.fn === 'strava_begin')).toHaveLength(0)
  })

  it("answers with Strava's consent page for the rider's own sign-in, and lets a page ask", async () => {
    const { db, calls } = fakeDb({ strava_begin: 'ok' })
    const res = await handle(post({ op: 'start', client: 'ios' }), deps({ db }))
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const url = new URL(((await res.json()) as { url: string }).url)
    expect(url.origin + url.pathname).toBe(urls.authorize)
    const begin = calls.find((c) => c.fn === 'strava_begin')!.args
    expect(begin).toMatchObject({ p_user: 'user-ray', p_client: 'ios' })
    expect(url.searchParams.get('state')).toBe(begin.p_state)
    expect(url.searchParams.get('client_id')).toBe('283634')
    expect(url.searchParams.get('redirect_uri')).toBe(app.callbackUrl)
    expect(url.searchParams.get('scope')).toBe('activity:write')
    expect(url.searchParams.get('response_type')).toBe('code')

    const pre = await handle(new Request('https://fn.test/strava-oauth', { method: 'OPTIONS' }), deps({ db }))
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('stops a rider who keeps starting sign-ins', async () => {
    const { db } = fakeDb({ strava_begin: 'too-many' })
    expect((await handle(post({ op: 'start' }), deps({ db }))).status).toBe(429)
  })

  it('parks the tokens under the sign-in and sends the browser on with a one-time claim, never the tokens', async () => {
    const s = fakeStrava(tokenAnswer)
    const { db, calls } = fakeDb({ strava_take: [{ user_id: 'user-ray', client: 'web' }] })
    const res = await handle(cb(`state=${'s'.repeat(32)}&code=abc123&scope=read,activity:write`), deps({ db, fetch: s.fetchImpl }))
    expect(res.status).toBe(302)
    const to = res.headers.get('location')!
    expect(to).toMatch(/^https:\/\/crankhog\.app\/strava\/\?finish=1#claim=[A-HJ-NP-Z2-9]{10}&app=web$/)
    expect(to).not.toContain('a1')
    expect(JSON.parse(String(s.calls[0]!.init.body))).toEqual({ client_id: '283634', client_secret: 'the-secret', code: 'abc123', grant_type: 'authorization_code' })
    const park = calls.find((c) => c.fn === 'strava_park')!.args
    const claim = /claim=([A-Z0-9]+)/.exec(to)![1]!
    expect(park).toEqual({
      p_state: 's'.repeat(32),
      p_athlete_id: 42,
      p_athlete_name: 'Ray F',
      p_claim_hash: await sha256Hex(claim),
      p_access: 'a1',
      p_refresh: 'r1',
      p_access_expires: new Date(1_800_000_000_000).toISOString(),
    })
  })

  it('says what went wrong on the landing page', async () => {
    const ok = fakeStrava(tokenAnswer)
    const at = async (q: string, take: unknown = [{ user_id: 'user-ray', client: null }], f = ok.fetchImpl) =>
      (await handle(cb(q), deps({ db: fakeDb({ strava_take: take }).db, fetch: f }))).headers.get('location')
    const state = `state=${'s'.repeat(32)}`
    expect(await at('state=short&code=c&scope=activity:write')).toBe('https://crankhog.app/strava/?error=expired')
    expect(await at(`${state}&code=c&scope=activity:write`, [])).toBe('https://crankhog.app/strava/?error=expired')
    expect(await at(`${state}&error=access_denied`)).toBe('https://crankhog.app/strava/?error=declined')
    // unticked "Upload your activities"
    expect(await at(`${state}&code=c&scope=read`)).toBe('https://crankhog.app/strava/?error=scope')
    const full = fakeStrava(() => Response.json({ message: 'Authorization Error', errors: [{ resource: 'Application', code: 'limit of connected athletes exceeded' }] }, { status: 403 }))
    expect(await at(`${state}&code=c&scope=read,activity:write`, undefined, full.fetchImpl)).toBe('https://crankhog.app/strava/?error=full')
    const busy = fakeStrava(() => new Response('nope', { status: 500 }))
    expect(await at(`${state}&code=c&scope=read,activity:write`, undefined, busy.fetchImpl)).toBe('https://crankhog.app/strava/?error=strava')
    // no app name from a sign-in that didn't say
    expect(await at(`${state}&code=c&scope=read,activity:write`)).toMatch(/#claim=[A-Z0-9]{10}$/)
  })

  it('finishes only with a claim CrankHog gave, for the account that started it', async () => {
    const { db, calls } = fakeDb({ strava_finish: 'ok', strava_tokens: [{ athlete_id: 42, athlete_name: 'Ray F', access: 'a', refresh: 'r', access_expires_at: null }] })
    const res = await handle(post({ op: 'finish', claim: 'abcde-fghjk' }), deps({ db }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ connected: true, athleteName: 'Ray F' })
    expect(calls.find((c) => c.fn === 'strava_finish')!.args).toEqual({ p_user: 'user-ray', p_claim_hash: await sha256Hex('ABCDEFGHJK') })

    const run = async (status: string) => (await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), deps({ db: fakeDb({ strava_finish: status }).db }))).status
    expect(await run('mismatch')).toBe(403)
    expect(await run('expired')).toBe(410)
    expect((await handle(post({ op: 'finish', claim: 'ABC' }), deps({ db }))).status).toBe(400)
    expect((await handle(post({ op: 'finish', claim: 'ABCDEFGHI1' }), deps({ db }))).status).toBe(400)
  })

  it("never revokes a sign-in it drops, nor an athlete replaced by another: Strava keeps one connection per athlete, and it may be live elsewhere", async () => {
    const s = fakeStrava(() => new Response(null, { status: 200 }))
    // another account's claim
    expect((await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), deps({ db: fakeDb({ strava_finish: 'mismatch' }).db, fetch: s.fetchImpl }))).status).toBe(403)
    // another athlete in place of the one before
    let finished = false
    const { db } = fakeDb({
      strava_finish: () => ((finished = true), 'ok'),
      strava_tokens: () => [finished ? { athlete_id: 7, athlete_name: 'New', access: 'a2', refresh: 'r2', access_expires_at: null } : { athlete_id: 42, athlete_name: 'Old', access: 'a1', refresh: 'old-r', access_expires_at: null }],
    })
    expect((await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), deps({ db, fetch: s.fetchImpl }))).status).toBe(200)
    // a sign-in's start never reaches Strava either
    expect((await handle(post({ op: 'start', client: 'web' }), deps({ db: fakeDb({ strava_begin: 'ok' }).db, fetch: s.fetchImpl }))).status).toBe(200)
    expect(s.calls).toHaveLength(0)
  })
})

describe('strava-oauth: uploads through the account', () => {
  const freshRow = (over: Record<string, unknown> = {}) => ({ athlete_id: 42, athlete_name: 'Ray F', access: 'acc', refresh: 'ref', access_expires_at: new Date(NOW + 5 * 3600_000).toISOString(), ...over })
  /** POST /upload as the app sends it: the file as itself, the rest as fields of a multipart form. */
  const uploadReq = (over: { fit?: Uint8Array; fileName?: string; name?: string; description?: string; externalId?: string } = {}, jwt = 'jwt-ray') => {
    const u = { fit: fitBytes(), fileName: '2026-12-12 Ride.fit', name: 'Morning ride', description: 'Ridden in CrankHog', externalId: 'freegaz-ride-1', ...over }
    const form = new FormData()
    form.set('file', new Blob([u.fit.slice()]), 'ride.fit')
    form.set('fileName', u.fileName)
    form.set('name', u.name)
    form.set('description', u.description)
    form.set('externalId', u.externalId)
    return new Request('https://fn.test/functions/v1/strava-oauth/upload', { method: 'POST', body: form, headers: { authorization: `Bearer ${jwt}` } })
  }

  it("sends the FIT file to Strava as a virtual ride with the rider's token", async () => {
    const s = fakeStrava(() => Response.json({ id: 9001, id_str: '9001', status: 'Your activity is still being processed.', error: null, activity_id: null }, { status: 201 }))
    const { db, calls } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    const res = await handle(uploadReq(), deps({ db, fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: '9001', status: 'Your activity is still being processed.', error: null, activityId: null })
    expect(calls.find((c) => c.fn === 'strava_count')!.args).toEqual({ p_user: 'user-ray', p_kind: 'upload', p_max: DAILY.upload })
    const call = s.calls[0]!
    expect(call.url).toBe(`${urls.api}/uploads`)
    expect((call.init.headers as Record<string, string>).authorization).toBe('Bearer acc')
    const form = call.init.body as FormData
    expect(form.get('data_type')).toBe('fit')
    expect(form.get('sport_type')).toBe('VirtualRide')
    expect(form.get('external_id')).toBe('freegaz-ride-1')
    expect(form.get('name')).toBe('Morning ride')
    expect(form.get('trainer')).toBeNull()
    const file = form.get('file') as File
    expect(file.name).toBe('2026-12-12 Ride.fit')
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(fitBytes())
  })

  it('checks the session before reading an upload, and never takes a big body otherwise', async () => {
    const { db, calls } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    const stranger = uploadReq({}, 'jwt-nobody')
    const r1 = await handle(stranger, deps({ db }))
    expect(r1.status).toBe(401)
    expect(stranger.bodyUsed).toBe(false)
    expect(calls.map((c) => c.fn)).toEqual([])
    // the ops other than an upload are a few short fields
    expect((await handle(post({ op: 'start', client: 'web', pad: 'x'.repeat(3000) }), deps({ db }))).status).toBe(413)
    // an upload that says it's bigger than any ride's file is refused before it's read
    const huge = new Request('https://fn.test/functions/v1/strava-oauth/upload', { method: 'POST', body: 'x', headers: { authorization: 'Bearer jwt-ray', 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(20_000_000) } })
    expect((await handle(huge, deps({ db }))).status).toBe(413)
    // JSON is no way to upload any more
    expect((await handle(post({ op: 'upload', fit: 'AAAA' }), deps({ db }))).status).toBe(400)
  })

  it('takes the names CrankHog really gives its files, made safe for the upload', async () => {
    const s = fakeStrava(() => Response.json({ id: 1, status: 'ok', error: null, activity_id: 7 }, { status: 201 }))
    const { db } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    for (const fileName of ['2026-12-12 1830 - Sweet Spot 3×12.fit', '2026-12-12 0700 - Alpe d’Huez.fit', '2026-12-12 0700 - Journey: Big Sur.fit', `2026-12-12 0700 - ${'Long name '.repeat(15)}.fit`]) {
      expect((await handle(uploadReq({ fileName }), deps({ db, fetch: s.fetchImpl }))).status).toBe(200)
    }
    const names = s.calls.map((c) => ((c.init.body as FormData).get('file') as File).name)
    expect(names[0]).toBe('2026-12-12 1830 - Sweet Spot 3_12.fit')
    expect(names[1]).toBe('2026-12-12 0700 - Alpe d_Huez.fit')
    expect(names[2]).toBe('2026-12-12 0700 - Journey_ Big Sur.fit')
    expect(names[3]!.length).toBeLessThanOrEqual(120)
    expect(names.every((n) => /^[A-Za-z0-9 ._()+-]+\.fit$/.test(n))).toBe(true)
    expect(safeFileName('../../etc/passwd')).toBe('_.._etc_passwd.fit')
    expect(safeFileName('.fit')).toBe('ride.fit')
  })

  it('refuses what isn’t a FIT file, and a rider past the day’s uploads, before Strava sees it', async () => {
    const s = fakeStrava(() => Response.json({}))
    const { db } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    const d = deps({ db, fetch: s.fetchImpl })
    expect((await handle(uploadReq({ fit: new TextEncoder().encode('<html>not a fit file</html>') }), d)).status).toBe(400)
    expect((await handle(uploadReq({ fileName: 'x'.repeat(401) }), d)).status).toBe(400)
    expect((await handle(uploadReq({ externalId: 'a b' }), d)).status).toBe(400)
    expect((await handle(uploadReq({ description: 'x'.repeat(5001) }), d)).status).toBe(400)
    const capped = fakeDb({ strava_count: false, strava_tokens: [freshRow()] })
    const res = await handle(uploadReq(), deps({ db: capped.db, fetch: s.fetchImpl }))
    expect(res.status).toBe(429)
    expect(s.calls).toHaveLength(0)
  })

  it('refreshes a token near its end, one call at a time, and keeps the new pair', async () => {
    const s = fakeStrava((c) =>
      c.url === urls.token ? Response.json({ access_token: 'acc2', refresh_token: 'ref2', expires_at: NOW / 1000 + 6 * 3600 }) : Response.json({ id: 1, status: 'Your activity is ready.', error: null, activity_id: 555 }, { status: 201 }),
    )
    const { db, calls } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow({ access_expires_at: new Date(NOW + 60_000).toISOString() })], strava_lock_refresh: true, strava_save_tokens: true })
    const res = await handle(uploadReq(), deps({ db, fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ activityId: '555' })
    expect(JSON.parse(String(s.calls[0]!.init.body))).toEqual({ client_id: '283634', client_secret: 'the-secret', grant_type: 'refresh_token', refresh_token: 'ref' })
    // kept only over the refresh token it was made with
    expect(calls.find((c) => c.fn === 'strava_save_tokens')!.args).toEqual({ p_user: 'user-ray', p_access: 'acc2', p_refresh: 'ref2', p_access_expires: new Date(NOW + 6 * 3600_000).toISOString(), p_previous: 'ref' })
    // the turn is let go only by the call that took it
    const lock = calls.find((c) => c.fn === 'strava_lock_refresh')!.args
    expect(lock.p_owner).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(calls.find((c) => c.fn === 'strava_unlock_refresh')!.args).toEqual({ p_user: 'user-ray', p_owner: lock.p_owner })
    expect((s.calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer acc2')
    // every call to Strava has a time limit, inside the turn
    expect(s.calls.every((c) => c.init.signal instanceof AbortSignal)).toBe(true)
    expect(lock.p_seconds).toBeGreaterThanOrEqual(45)
  })

  it('believes a refused refresh only once the newest token on file is the one refused', async () => {
    // another call turned the token over and saves its pair while this one looks again: that pair is used, nothing is unlinked
    let reads = 0
    const refusedThenUpload = fakeStrava((c) => (c.url === urls.token ? Response.json({ message: 'Bad Request' }, { status: 400 }) : Response.json({ id: 1, status: 'ok', error: null, activity_id: 9 }, { status: 201 })))
    const racing = fakeDb({
      strava_count: true, strava_count_app: true,
      strava_lock_refresh: true,
      strava_tokens: () => [++reads < 5 ? freshRow({ access_expires_at: null }) : freshRow({ access: 'theirs', refresh: 'ref-new' })],
    })
    const r1 = await handle(uploadReq(), deps({ db: racing.db, fetch: refusedThenUpload.fetchImpl }))
    expect(r1.status).toBe(200)
    expect(racing.calls.map((c) => c.fn)).not.toContain('strava_unlink')
    expect((refusedThenUpload.calls.at(-1)!.init.headers as Record<string, string>).authorization).toBe('Bearer theirs')

    // a newer refresh token on file (but no fresh access token): refresh again with it
    let reads2 = 0
    const second = fakeStrava((c) => {
      if (c.url !== urls.token) return Response.json({ id: 1, status: 'ok', error: null, activity_id: 9 }, { status: 201 })
      const used = JSON.parse(String(c.init.body)).refresh_token
      return used === 'ref' ? Response.json({ message: 'Bad Request' }, { status: 400 }) : Response.json({ access_token: 'acc3', refresh_token: 'ref3', expires_at: NOW / 1000 + 6 * 3600 })
    })
    const rotated = fakeDb({
      strava_count: true, strava_count_app: true,
      strava_lock_refresh: true,
      strava_save_tokens: true,
      strava_tokens: () => [++reads2 < 4 ? freshRow({ access_expires_at: null }) : freshRow({ access_expires_at: null, refresh: 'ref-new' })],
    })
    expect((await handle(uploadReq(), deps({ db: rotated.db, fetch: second.fetchImpl }))).status).toBe(200)
    expect(rotated.calls.find((c) => c.fn === 'strava_save_tokens')!.args).toMatchObject({ p_refresh: 'ref3', p_previous: 'ref-new' })
    expect(rotated.calls.map((c) => c.fn)).not.toContain('strava_unlink')
  })

  it("uses the newer pair on file when its own refresh lost the race to save", async () => {
    let reads = 0
    const s = fakeStrava((c) => (c.url === urls.token ? Response.json({ access_token: 'mine', refresh_token: 'ref-mine', expires_at: NOW / 1000 + 6 * 3600 }) : Response.json({ id: 1, status: 'ok', error: null, activity_id: 9 }, { status: 201 })))
    const { db } = fakeDb({
      strava_count: true, strava_count_app: true,
      strava_lock_refresh: true,
      strava_save_tokens: false,
      strava_tokens: () => [++reads < 3 ? freshRow({ access_expires_at: null }) : freshRow({ access: 'on-file', refresh: 'ref-other' })],
    })
    expect((await handle(uploadReq(), deps({ db, fetch: s.fetchImpl }))).status).toBe(200)
    expect((s.calls.at(-1)!.init.headers as Record<string, string>).authorization).toBe('Bearer on-file')
  })

  it("waits for another call's refresh instead of spending the same refresh token", async () => {
    let reads = 0
    const s = fakeStrava(() => Response.json({ id: 1, status: 'ok', error: null, activity_id: 3 }, { status: 201 }))
    const { db, calls } = fakeDb({
      strava_count: true, strava_count_app: true,
      strava_lock_refresh: false,
      strava_tokens: () => [++reads < 3 ? freshRow({ access_expires_at: new Date(NOW).toISOString() }) : freshRow({ access: 'theirs' })],
    })
    const res = await handle(uploadReq(), deps({ db, fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(s.calls.filter((c) => c.url === urls.token)).toHaveLength(0)
    expect((s.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer theirs')
    expect(calls.map((c) => c.fn)).not.toContain('strava_save_tokens')
  })

  it('forgets a connection Strava no longer takes, and says to connect again', async () => {
    const refused = fakeStrava(() => Response.json({ message: 'Bad Request' }, { status: 400 }))
    const stale = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow({ access_expires_at: null })], strava_lock_refresh: true })
    const r1 = await handle(uploadReq(), deps({ db: stale.db, fetch: refused.fetchImpl }))
    expect(r1.status).toBe(401)
    expect(await r1.json()).toMatchObject({ gone: true })
    expect(stale.calls.map((c) => c.fn)).toContain('strava_unlink')

    const revoked = fakeStrava(() => Response.json({ message: 'Authorization Error' }, { status: 401 }))
    const live = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    expect((await handle(uploadReq(), deps({ db: live.db, fetch: revoked.fetchImpl }))).status).toBe(401)
    expect(live.calls.map((c) => c.fn)).toContain('strava_unlink')

    const none = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [] })
    const r3 = await handle(uploadReq(), deps({ db: none.db, fetch: revoked.fetchImpl }))
    expect(r3.status).toBe(409)
    expect(revoked.calls).toHaveLength(1)
  })

  it("keeps the web and iPhone apps' riders together to a share of the app's limits, and says when to try again", async () => {
    const s = fakeStrava(() => Response.json({}))
    // a rider with no Strava connection never spends what everyone shares
    const unconnected = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [] })
    expect((await handle(uploadReq(), deps({ db: unconnected.db, fetch: s.fetchImpl }))).status).toBe(409)
    expect((await handle(post({ op: 'uploadStatus', id: '9001' }), deps({ db: unconnected.db, fetch: s.fetchImpl }))).status).toBe(409)
    expect(unconnected.calls.map((c) => c.fn)).not.toContain('strava_count_app')
    const full = fakeDb({ strava_count: true, strava_count_app: false, strava_tokens: [freshRow()] })
    const r1 = await handle(uploadReq(), deps({ db: full.db, fetch: s.fetchImpl }))
    expect(r1.status).toBe(429)
    // the next of Strava's 15-minute windows: NOW is on one, so a whole window
    expect(r1.headers.get('retry-after')).toBe('900')
    expect(full.calls.find((c) => c.fn === 'strava_count_app')!.args).toEqual({ p_kind: 'upload', p_per_15m: APP_SHARE.upload.per15m, p_per_day: APP_SHARE.upload.perDay })
    const r2 = await handle(post({ op: 'uploadStatus', id: '9001' }), deps({ db: full.db, fetch: s.fetchImpl }))
    expect(r2.status).toBe(429)
    expect(full.calls.filter((c) => c.fn === 'strava_count_app').at(-1)!.args).toMatchObject({ p_kind: 'status' })
    expect(s.calls).toHaveLength(0)
    // a share, not all: room left for the Mac apps' own uploads and looks
    expect(APP_SHARE.status.per15m).toBeLessThan(200)
    expect(APP_SHARE.upload.per15m + APP_SHARE.status.per15m).toBeLessThan(400)
  })

  it("passes a busy Strava back with its retry-after, so the app's queue waits", async () => {
    const busy = fakeStrava(() => Response.json({ message: 'Rate Limit Exceeded' }, { status: 429, headers: { 'retry-after': '900' } }))
    const { db, calls } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    const res = await handle(uploadReq(), deps({ db, fetch: busy.fetchImpl }))
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('900')
    expect(calls.map((c) => c.fn)).not.toContain('strava_unlink')
  })

  it("asks Strava how an upload is getting on, with the rider's own token", async () => {
    const s = fakeStrava(() => Response.json({ id: 9001, id_str: '9001', status: 'There was an error processing your activity.', error: 'duplicate of activity 123456789', activity_id: null }))
    const { db, calls } = fakeDb({ strava_count: true, strava_count_app: true, strava_tokens: [freshRow()] })
    const res = await handle(post({ op: 'uploadStatus', id: '9001' }), deps({ db, fetch: s.fetchImpl }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: '9001', status: 'There was an error processing your activity.', error: 'duplicate of activity 123456789', activityId: null })
    expect(s.calls[0]!.url).toBe(`${urls.api}/uploads/9001`)
    expect(calls.find((c) => c.fn === 'strava_count')!.args).toMatchObject({ p_kind: 'status', p_max: DAILY.status })
    expect((await handle(post({ op: 'uploadStatus', id: '../athlete' }), deps({ db, fetch: s.fetchImpl }))).status).toBe(400)
  })
})

describe('strava-oauth: disconnecting through the account', () => {
  it('tells Strava, then forgets the tokens', async () => {
    const s = fakeStrava(() => new Response(null, { status: 200 }))
    const { db, calls } = fakeDb({ strava_tokens: [{ athlete_id: 42, athlete_name: 'Ray', access: 'a', refresh: 'r', access_expires_at: null }] })
    const res = await handle(post({ op: 'disconnect' }), deps({ db, fetch: s.fetchImpl }))
    expect(await res.json()).toEqual({ connected: false, strava: 'removed' })
    expect(s.calls[0]!.url).toBe(urls.revoke)
    expect(String(s.calls[0]!.init.body)).toBe('token=r')
    expect(calls.find((c) => c.fn === 'strava_unlink')!.args).toEqual({ p_user: 'user-ray' })
  })

  it("forgets the tokens even when Strava can't be reached, and says so", async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const { db, calls } = fakeDb({ strava_tokens: [{ athlete_id: 42, athlete_name: 'Ray', access: 'a', refresh: 'r', access_expires_at: null }] })
    expect(await (await handle(post({ op: 'disconnect' }), deps({ db, fetch: down }))).json()).toEqual({ connected: false, strava: 'not-reached' })
    expect(calls.map((c) => c.fn)).toContain('strava_unlink')
    expect(await (await handle(post({ op: 'disconnect' }), deps({ db: fakeDb({ strava_tokens: [] }).db }))).json()).toEqual({ connected: false, strava: 'none' })
  })
})
