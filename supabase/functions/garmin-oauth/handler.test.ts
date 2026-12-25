import { describe, expect, it } from 'vitest'
import { bodyBattery, challengeOf, detailsRow, fromSamples, handle, healthRows, keepRideFile, mergeBy, mergeHealthDays, sameSecret, sha256Hex, summaryRow, type Db, type FileStore, type GarminUrls } from './handler'

const SECRET = 'w'.repeat(40)
const SWEEP = 's'.repeat(40)
const app = { clientId: 'client-1', clientSecret: 'the-secret', callbackUrl: 'https://fn.test/garmin-oauth/callback', doneUrl: 'https://crankhog.test/garmin/', webhookSecret: SECRET, sweepSecret: SWEEP }
/** Who's connected here, as garmin_links_of answers: Garmin user → CrankHog user and what they allowed. */
const ALL = ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT', 'COURSE_IMPORT', 'HEALTH_EXPORT']
const linksOf = (known: Record<string, { user: string; permissions?: string[]; connectedAt?: string }>) => (args: Record<string, unknown>) =>
  (args.p_garmin_users as string[]).filter((g) => known[g]).map((g) => ({ garmin_user_id: g, user_id: known[g]!.user, permissions: known[g]!.permissions ?? ALL, connected_at: known[g]!.connectedAt ?? '2026-12-01T00:00:00Z' }))
const hookUrl = (secret = SECRET) => `https://fn.test/garmin-oauth/webhook/${secret}`
const urls: GarminUrls = {
  authorize: 'https://garmin.test/oauth2Confirm',
  token: 'https://garmin.test/token',
  userId: 'https://garmin.test/user/id',
  permissions: 'https://garmin.test/user/permissions',
  registration: 'https://garmin.test/user/registration',
  workoutCreate: 'https://garmin.test/workoutportal/workout/v2',
  workout: 'https://garmin.test/training-api/workout/v2',
  schedule: 'https://garmin.test/training-api/schedule',
  course: 'https://garmin.test/courses/v1/course',
}
const NOW = Date.UTC(2026, 11, 12, 12)

interface Call {
  url: string
  init: RequestInit
}

function fakeGarmin(reply: (call: Call) => Response) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const call = { url, init }
    calls.push(call)
    return reply(call)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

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

const instant = async () => undefined

const post = (body: unknown, jwt: string | null = 'jwt-ray') =>
  new Request('https://fn.test/garmin-oauth', { method: 'POST', body: JSON.stringify(body), headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })

const tokens = { access_token: 'a1', refresh_token: 'r1', expires_in: 86_400, refresh_token_expires_in: 7_775_998, token_type: 'bearer', scope: 'PARTNER_READ' }

describe('start', () => {
  it('needs a signed-in rider', async () => {
    const { db } = fakeDb()
    expect((await handle(post({ op: 'start' }, null), { app, db })).status).toBe(401)
    expect((await handle(post({ op: 'start' }, 'jwt-nobody'), { app, db })).status).toBe(401)
  })

  it('keeps the PKCE verifier on the server and answers with Garmin’s consent page', async () => {
    const { db, calls } = fakeDb()
    const res = await handle(post({ op: 'start' }), { app, db, urls })
    expect(res.status).toBe(200)
    const { url } = (await res.json()) as { url: string }
    const begin = calls.find((c) => c.fn === 'garmin_begin')!
    expect(begin.args.p_user).toBe('user-ray')
    expect(begin.args.p_port).toBeNull()
    const verifier = begin.args.p_verifier as string
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/)
    const q = new URL(url).searchParams
    expect(url.startsWith(urls.authorize)).toBe(true)
    expect(Object.fromEntries(q)).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      code_challenge: await challengeOf(verifier),
      code_challenge_method: 'S256',
      redirect_uri: app.callbackUrl,
      state: begin.args.p_state,
    })
    // the verifier never goes to the app
    expect(url).not.toContain(verifier)
  })

  it('says so when the server has no Garmin app set up', async () => {
    expect((await handle(post({ op: 'start' }), { app: null, db: fakeDb().db })).status).toBe(503)
  })

  it('takes the Mac app’s loopback port, and turns away a rider who has started too many', async () => {
    const { db, calls } = fakeDb({ garmin_begin: 'ok' })
    await handle(post({ op: 'start', port: 51234 }), { app, db, urls })
    await handle(post({ op: 'start', port: 80 }), { app, db, urls })
    expect(calls.map((c) => c.args.p_port)).toEqual([51234, null])
    const busy = fakeDb({ garmin_begin: 'too-many' })
    expect((await handle(post({ op: 'start' }), { app, db: busy.db, urls })).status).toBe(429)
  })

  it('lets a page in the web or iPhone app ask (CORS), with the session as the key', async () => {
    const pre = await handle(new Request('https://fn.test/garmin-oauth', { method: 'OPTIONS' }), { app, db: fakeDb().db })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-headers')).toMatch(/authorization/)
    const res = await handle(post({ op: 'start' }), { app, db: fakeDb({ garmin_begin: 'ok' }).db, urls })
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('refuses a body that isn’t an object, or too big, before reading it whole', async () => {
    const { db } = fakeDb()
    expect((await handle(new Request('https://fn.test/garmin-oauth', { method: 'POST', body: 'null', headers: { authorization: 'Bearer jwt-ray' } }), { app, db })).status).toBe(400)
    const big = new Request('https://fn.test/garmin-oauth', { method: 'POST', body: 'x'.repeat(10), headers: { authorization: 'Bearer jwt-ray', 'content-length': '5000000' } })
    expect((await handle(big, { app, db })).status).toBe(413)
  })
})

describe('callback', () => {
  const cb = (q: string) => new Request(`https://fn.test/garmin-oauth/callback?${q}`)
  const goodGarmin = () =>
    fakeGarmin((c) => {
      if (c.url === urls.token) return Response.json(tokens)
      if (c.url === urls.userId) return Response.json({ userId: 'g-user-1' })
      if (c.url === urls.permissions) return Response.json({ permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'] })
      return new Response('', { status: 404 })
    })
  const state = 'S'.repeat(32)

  // the review: linked by the callback, a consent link sent to a crew-mate linked their Garmin to the sender's account
  it('swaps the code, parks the tokens under the sign-in, and hands this browser alone the claim to finish with', async () => {
    const { db, calls } = fakeDb({ garmin_take: [{ user_id: 'user-ray', verifier: 'v'.repeat(64), ret_port: null }] })
    const g = goodGarmin()
    const res = await handle(cb(`code=abc123&state=${state}`), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(res.status).toBe(302)
    const location = res.headers.get('location')!
    expect(location).toMatch(/^https:\/\/crankhog\.test\/garmin\/\?finish=1#claim=[A-HJKMNP-Z2-9]{10}$/)
    const claim = location.split('claim=')[1]!
    const tokenCall = g.calls.find((c) => c.url === urls.token)!
    expect((tokenCall.init.headers as Record<string, string>).authorization).toBe(`Basic ${btoa('client-1:the-secret')}`)
    expect(Object.fromEntries(new URLSearchParams(tokenCall.init.body as string))).toEqual({ grant_type: 'authorization_code', code: 'abc123', code_verifier: 'v'.repeat(64), redirect_uri: app.callbackUrl })
    expect(calls.find((c) => c.fn === 'garmin_park')!.args).toEqual({
      p_state: state,
      p_garmin_user: 'g-user-1',
      p_permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'],
      // only its hash is kept
      p_claim_hash: await sha256Hex(claim),
      p_access: 'a1',
      p_refresh: 'r1',
      p_access_expires: new Date(NOW + 86_400_000).toISOString(),
      p_refresh_expires: new Date(NOW + 7_775_998_000).toISOString(),
    })
    expect(calls.map((c) => c.fn)).not.toContain('garmin_link')
  })

  it('names the Mac app’s loopback port for the landing page', async () => {
    const { db } = fakeDb({ garmin_take: [{ user_id: 'user-ray', verifier: 'v'.repeat(64), ret_port: 51234 }] })
    const res = await handle(cb(`code=abc123&state=${state}`), { app, db, urls, fetch: goodGarmin().fetchImpl, now: () => NOW })
    expect(res.headers.get('location')).toMatch(/#claim=[A-Z0-9]{10}&port=51234$/)
  })

  it('sends the browser on with what went wrong: an old or unknown sign-in, a decline, Garmin refusing', async () => {
    const run = async (q: string, answers: Record<string, unknown>, g = goodGarmin()) =>
      (await handle(cb(q), { app, db: fakeDb(answers).db, urls, fetch: g.fetchImpl, now: () => NOW })).headers.get('location')
    const pending = { garmin_take: [{ user_id: 'user-ray', verifier: 'v'.repeat(64), ret_port: null }] }
    expect(await run(`code=abc&state=${state}`, { garmin_take: [] })).toBe('https://crankhog.test/garmin/?error=expired')
    expect(await run('code=abc&state=bad', pending)).toBe('https://crankhog.test/garmin/?error=expired')
    expect(await run(`error=access_denied&state=${state}`, pending)).toBe('https://crankhog.test/garmin/?error=declined')
    expect(await run(`code=abc&state=${state}`, pending, fakeGarmin(() => new Response('no', { status: 400 })))).toBe('https://crankhog.test/garmin/?error=garmin')
  })
})

describe('finish', () => {
  it('links only for the account that started the sign-in, with the claim typed any way', async () => {
    const { db, calls } = fakeDb({ garmin_finish: 'ok' })
    const res = await handle(post({ op: 'finish', claim: 'abcde-fghjk' }), { app, db, urls })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ connected: true, switched: false })
    expect(calls[0]).toEqual({ fn: 'garmin_finish', args: { p_user: 'user-ray', p_claim_hash: await sha256Hex('ABCDEFGHJK') } })
  })

  it('tells Garmin to stop sending for a sign-in finished from the wrong account, unless someone here has that Garmin account', async () => {
    const run = async (linked: boolean) => {
      const { db } = fakeDb({ garmin_finish: 'mismatch', garmin_drop_pending: [{ access: 'parked', linked }] })
      const g = fakeGarmin(() => new Response(null, { status: 204 }))
      expect((await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), { app, db, urls, fetch: g.fetchImpl })).status).toBe(403)
      return g.calls.map((c) => [c.init.method, c.url])
    }
    expect(await run(false)).toEqual([['DELETE', urls.registration]])
    expect(await run(true)).toEqual([])
    // nor while another sign-in of that Garmin account is under way: a DELETE would take its tokens too
    const { db } = fakeDb({ garmin_finish: 'mismatch', garmin_drop_pending: [{ access: 'parked', linked: false, busy: true }] })
    const g = fakeGarmin(() => new Response(null, { status: 204 }))
    await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), { app, db, urls, fetch: g.fetchImpl })
    expect(g.calls).toEqual([])
  })

  it('says why it didn’t: another account started it, the Garmin account is someone else’s, or it ran out', async () => {
    const run = async (status: string) => (await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), { app, db: fakeDb({ garmin_finish: status }).db })).status
    expect(await run('mismatch')).toBe(403)
    expect(await run('taken')).toBe(409)
    expect(await run('expired')).toBe(410)
    expect((await handle(post({ op: 'finish', claim: 'ABC' }), { app, db: fakeDb().db })).status).toBe(400)
    expect((await handle(post({ op: 'finish', claim: 'ABCDEFGHI1' }), { app, db: fakeDb().db })).status).toBe(400)
  })

  it('takes the old Garmin account’s files away on a switch', async () => {
    const removed: string[][] = []
    const files: FileStore = { put: async () => undefined, list: async (prefix) => [{ name: prefix.endsWith('/detail/') ? '9.json.gz' : '9.fit', createdAt: NOW }], remove: async (p) => void removed.push([...p]) }
    const { db } = fakeDb({ garmin_finish: 'switched' })
    expect(await (await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), { app, db, files })).json()).toEqual({ connected: true, switched: true })
    expect(removed).toEqual([['user-ray/garmin/9.fit'], ['user-ray/garmin/detail/9.json.gz']])
  })
})

describe('disconnect', () => {
  const row = (extra: Record<string, unknown> = {}) => ({ garmin_user_id: 'g-user-1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString(), refresh_expires_at: null, ...extra })

  it('tells Garmin, then forgets everything', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: [row()] })
    const g = fakeGarmin(() => new Response(null, { status: 204 }))
    const res = await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ connected: false, garmin: 'removed' })
    expect(g.calls).toHaveLength(1)
    expect(g.calls[0]!.url).toBe(urls.registration)
    expect(g.calls[0]!.init.method).toBe('DELETE')
    expect((g.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer a1')
    expect(calls.map((c) => c.fn)).toEqual(['garmin_tokens', 'garmin_unlink'])
  })

  it('refreshes a stale token first and keeps the new pair, holding the rider’s refresh lock', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: [row({ access_expires_at: new Date(NOW + 60_000).toISOString() })], garmin_lock_refresh: true })
    const g = fakeGarmin((c) => (c.url === urls.token ? Response.json({ ...tokens, access_token: 'a2', refresh_token: 'r2' }) : new Response(null, { status: 204 })))
    await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(Object.fromEntries(new URLSearchParams(g.calls[0]!.init.body as string))).toEqual({ grant_type: 'refresh_token', refresh_token: 'r1' })
    expect((g.calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer a2')
    expect(calls.find((c) => c.fn === 'garmin_save_tokens')!.args).toMatchObject({ p_user: 'user-ray', p_access: 'a2', p_refresh: 'r2' })
    expect(calls.map((c) => c.fn).filter((f) => /lock/.test(f))).toEqual(['garmin_lock_refresh', 'garmin_unlock_refresh'])
    // the lock is this call's own, and only that is let go
    const owner = calls.find((c) => c.fn === 'garmin_lock_refresh')!.args.p_owner
    expect(owner).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(calls.find((c) => c.fn === 'garmin_unlock_refresh')!.args).toEqual({ p_user: 'user-ray', p_owner: owner })
  })

  // the review: a refresh refused because another call (one whose lock ran out) spent the token first wiped the rider
  it('takes another call’s newer pair when Garmin refuses an old refresh token, rather than giving up on the rider', async () => {
    let reads = 0
    const stale = row({ access_expires_at: new Date(NOW + 60_000).toISOString() })
    const { db } = fakeDb({ garmin_tokens: () => (reads++ < 2 ? [stale] : [row({ access: 'a-new', refresh: 'r-new', access_expires_at: new Date(NOW + 60_000).toISOString() })]), garmin_lock_refresh: true })
    const g = fakeGarmin((c) => {
      if (c.url !== urls.token) return new Response(null, { status: 204 })
      const sent = new URLSearchParams(c.init.body as string).get('refresh_token')
      return sent === 'r1' ? new Response('', { status: 400 }) : Response.json({ ...tokens, access_token: 'a3', refresh_token: 'r3' })
    })
    const res = await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ connected: false, garmin: 'removed' })
    expect(g.calls.filter((c) => c.url === urls.token).map((c) => new URLSearchParams(c.init.body as string).get('refresh_token'))).toEqual(['r1', 'r-new'])
    expect((g.calls.at(-1)!.init.headers as Record<string, string>).authorization).toBe('Bearer a3')
  })


  it('waits for another call’s refresh rather than spend the same refresh token twice', async () => {
    let reads = 0
    const stale = row({ access_expires_at: new Date(NOW + 60_000).toISOString() })
    const { db, calls } = fakeDb({ garmin_tokens: () => (reads++ < 2 ? [stale] : [row({ access: 'a9' })]), garmin_lock_refresh: false })
    const g = fakeGarmin(() => new Response(null, { status: 204 }))
    await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW, sleep: instant })
    expect(g.calls.map((c) => c.url)).toEqual([urls.registration])
    expect((g.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer a9')
    expect(calls.map((c) => c.fn)).not.toContain('garmin_save_tokens')
  })

  it('still forgets everything when Garmin can’t be reached, and says so', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: [row()] })
    const g = fakeGarmin(() => {
      throw new Error('offline')
    })
    const res = await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ connected: false, garmin: 'not-reached' })
    expect(calls.map((c) => c.fn)).toContain('garmin_unlink')
  })

  it('has nothing to do for a rider who isn’t connected', async () => {
    const { db } = fakeDb({ garmin_tokens: [] })
    expect(await (await handle(post({ op: 'disconnect' }), { app, db, urls })).json()).toEqual({ connected: false, garmin: 'none' })
  })
})

describe('webhook', () => {
  const push = (body: unknown, client = 'client-1', url = hookUrl()) => new Request(url, { method: 'POST', body: JSON.stringify(body), headers: { 'garmin-client-id': client } })
  const summary = {
    userId: 'g-user-1',
    summaryId: '5001968355',
    activityId: 5001968355,
    activityType: 'RUNNING',
    activityName: 'Norfolk Running',
    startTimeInSeconds: 1_797_058_800,
    startTimeOffsetInSeconds: -18_000,
    durationInSeconds: 2500,
    distanceInMeters: 8000.5,
    averageHeartRateInBeatsPerMinute: 150,
    maxHeartRateInBeatsPerMinute: 171,
    totalElevationGainInMeters: 40,
    startingLatitudeInDegree: 36.85,
    startingLongitudeInDegree: -76.29,
    deviceName: 'Forerunner 965',
  }
  const known = { garmin_links_of: linksOf({ 'g-user-1': { user: 'user-ray' }, 'g-user-2': { user: 'user-two' } }) }

  // the review: the client id in Garmin's header is in every consent link, so it can't be what lets a push in
  it('takes a push only at the secret URL, and only for this client', async () => {
    const { db, calls } = fakeDb(known)
    expect((await handle(push({ activities: [summary] }, 'client-1', hookUrl('guess'.repeat(8))), { app, db })).status).toBe(404)
    expect((await handle(push({ activities: [summary] }, 'client-1', 'https://fn.test/garmin-oauth/webhook'), { app, db })).status).toBe(404)
    expect((await handle(push({ activities: [summary] }, 'someone-else'), { app, db })).status).toBe(401)
    expect((await handle(push({ activities: [summary] }), { app: { ...app, webhookSecret: null }, db })).status).toBe(503)
    expect((await handle(push(null), { app, db })).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('compares the secret in constant time, and never with a short one', () => {
    expect(sameSecret(SECRET, SECRET)).toBe(true)
    expect(sameSecret(`${SECRET}x`, SECRET)).toBe(false)
    expect(sameSecret('short', 'short')).toBe(false)
  })

  it('answers 200 first and keeps each activity’s numbers, never where it started', async () => {
    const { db, calls } = fakeDb(known)
    const deferred: Promise<unknown>[] = []
    const res = await handle(push({ activities: [summary] }), { app, db, defer: (p) => deferred.push(p) })
    expect(res.status).toBe(200)
    await Promise.all(deferred)
    expect(calls.map((c) => c.fn)).toEqual(['garmin_links_of', 'garmin_put_activities'])
    expect(calls[1]!.args).toEqual({
      p_garmin_user: 'g-user-1',
      p_rows: [{ offsetS: -18_000, activityId: '5001968355', type: 'RUNNING', name: 'Norfolk Running', start: 1_797_058_800, durationS: 2500, distanceM: 8000.5, avgHr: 150, maxHr: 171, climbM: 40, device: 'Forerunner 965', manual: false, parent: false }],
    })
    // the track's first point has it, in the rider's own storage; the row never does
    expect(JSON.stringify(calls)).not.toContain('36.85')
  })

  it('costs one look-up for Garmin users not connected here, however many a push names', async () => {
    const { db, calls } = fakeDb({ garmin_links_of: linksOf({}) })
    const many = Array.from({ length: 900 }, (_, i) => ({ ...summary, userId: `x-${i}`, activityId: i }))
    await handle(push({ activities: many, deregistrations: many.map((a) => ({ userId: a.userId })) }), { app, db })
    expect(calls.map((c) => c.fn)).toEqual(['garmin_links_of'])
    expect((calls[0]!.args.p_garmin_users as string[]).length).toBe(500)
  })

  // the review: a forged deregistration would have wiped a rider; now Garmin is asked, with the rider's own token
  it('believes a deregistration or permission change only when Garmin says so', async () => {
    const row = (u: string, access: string) => [{ garmin_user_id: u, access, refresh: 'r', access_expires_at: new Date(Date.now() + 3_600_000).toISOString(), refresh_expires_at: null }]
    const { db, calls } = fakeDb({ ...known, garmin_tokens: (a: Record<string, unknown>) => (a.p_user === 'user-ray' ? row('g-user-1', 'a-ray') : row('g-user-2', 'a-two')) })
    const g = fakeGarmin((c) => {
      const auth = (c.init.headers as Record<string, string>).authorization
      // Ray removed CrankHog (Garmin refuses the token); the second rider's "deregistration" is forged
      if (auth === 'Bearer a-ray') return new Response('', { status: 401 })
      return Response.json({ permissions: ['WORKOUT_IMPORT', 'bad perm'] })
    })
    await handle(push({ deregistrations: [{ userId: 'g-user-1' }, { userId: 'g-user-2' }], userPermissionsChange: [{ userId: 'g-user-2', permissions: ['ACTIVITY_EXPORT'] }] }), { app, db, fetch: g.fetchImpl })
    expect(calls.filter((c) => c.fn === 'garmin_deregister').map((c) => c.args)).toEqual([{ p_garmin_user: 'g-user-1' }])
    // Garmin's own list, never the push's
    expect(calls.filter((c) => c.fn === 'garmin_set_permissions').map((c) => c.args)).toEqual([{ p_garmin_user: 'g-user-2', p_permissions: ['WORKOUT_IMPORT'] }])
  })

  it('changes nothing when Garmin can’t be reached to ask', async () => {
    const { db, calls } = fakeDb({ ...known, garmin_tokens: [{ garmin_user_id: 'g-user-1', access: 'a', refresh: 'r', access_expires_at: new Date(Date.now() + 3_600_000).toISOString(), refresh_expires_at: null }] })
    await handle(push({ deregistrations: [{ userId: 'g-user-1' }] }), { app, db, fetch: fakeGarmin(() => new Response('', { status: 503 })).fetchImpl })
    expect(calls.map((c) => c.fn)).not.toContain('garmin_deregister')
    // and marks it, so the hourly sweep asks again (a real deregistration brings no second push)
    expect(calls.find((c) => c.fn === 'garmin_mark_check')!.args).toEqual({ p_garmin_user: 'g-user-1' })
  })

  it('leaves out one malformed health summary, never the rest of the push', () => {
    const rows = healthRows({ hrv: [{ userId: 'g1', calendarDate: '2026-12-12', get lastNightAvg() { throw new Error('bad') } }, { userId: 'g1', calendarDate: '2026-12-11', lastNightAvg: 40 }] })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-11', hrv: 40 }])
  })
})

describe('activity details', () => {
  it('reads moving time, power and heart rate from the samples, and keeps none of them', () => {
    // a minute at 200 W, then a 2-minute pause (the gap counts for nothing), then a minute at 300 W
    const samples = [
      ...Array.from({ length: 60 }, (_, i) => ({ startTimeInSeconds: 1000 + i, powerInWatts: 200, heartRate: 140, movingDurationInSeconds: i, latitudeInDegree: 36.8 })),
      ...Array.from({ length: 60 }, (_, i) => ({ startTimeInSeconds: 1180 + i, powerInWatts: 300, heartRate: 160, movingDurationInSeconds: 60 + i })),
    ]
    const r = fromSamples(samples)
    expect(r.movingS).toBe(119)
    expect(r.avgW).toBe(250)
    expect(r.npW).toBeGreaterThan(250)
    expect(r.hrSq).toBe(Math.round((140 * 140 * 60 + 160 * 160 * 60) / 120))
    const row = detailsRow({ userId: 'g', summaryId: '77-detail', activityId: 77, summary: { activityType: 'ROAD_BIKING', startTimeInSeconds: 1000, durationInSeconds: 240 }, samples })
    expect(row).toMatchObject({ activityId: '77', type: 'ROAD_BIKING', avgW: 250, movingS: 119 })
    expect(JSON.stringify(row)).not.toContain('36.8')
  })

  // the review: samples went through the 1,000-item list cap, so a two-hour ride read as 999 s at 100 W
  it('reads every second of a long ride', () => {
    const samples = Array.from({ length: 7200 }, (_, i) => ({ startTimeInSeconds: i, powerInWatts: i < 3600 ? 200 : 334, movingDurationInSeconds: i }))
    const row = detailsRow({ userId: 'g', summaryId: '1-detail', activityId: 1, summary: { activityType: 'CYCLING', startTimeInSeconds: 1, durationInSeconds: 7200 }, samples })!
    expect(row.movingS).toBe(7199)
    expect(row.avgW).toBe(267)
  })

  it('leaves power out of an activity without it', () => {
    expect(fromSamples([{ startTimeInSeconds: 1, heartRate: 120 }, { startTimeInSeconds: 2, heartRate: 121 }])).toMatchObject({ avgW: null, npW: null })
  })

  it('refuses a summary without an id, a start, a type or a length', () => {
    expect(summaryRow({ activityType: 'RUNNING', startTimeInSeconds: 1, durationInSeconds: 1 })).toBeNull()
    expect(summaryRow({ activityId: 1, activityType: 'RUNNING', durationInSeconds: 1 })).toBeNull()
  })
})

describe('workouts to Garmin', () => {
  const tokenRow = [{ garmin_user_id: 'g-user-1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString(), refresh_expires_at: null }]
  const workout = { workoutName: 'Sweet spot', sport: 'CYCLING', segments: [{ segmentOrder: 1, sport: 'CYCLING', steps: [] }], workoutId: 99, ownerId: 7 }

  it('makes the workout, puts it on its day, and replaces the copy sent before', async () => {
    const { db } = fakeDb({ garmin_tokens: tokenRow })
    const g = fakeGarmin((c) => {
      if (c.url === `${urls.workout}/41` && c.init.method === 'DELETE') return new Response(null, { status: 204 })
      if (c.url === urls.workoutCreate) return Response.json({ workoutId: 42 })
      if (c.url === urls.schedule) return Response.json({ scheduleId: 7001, workoutId: 42, date: '2026-12-20' })
      return new Response('', { status: 404 })
    })
    const res = await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20', replace: 41 }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ workoutId: 42, scheduleId: 7001 })
    // the new copy goes on its day first, and only then does the old one go: a refusal leaves the old one in place
    expect(g.calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', urls.workoutCreate],
      ['POST', urls.schedule],
      ['DELETE', `${urls.workout}/41`],
    ])
    // Garmin's own ids never go with a new workout
    expect(JSON.parse(g.calls[0]!.init.body as string)).toEqual({ workoutName: 'Sweet spot', sport: 'CYCLING', segments: workout.segments })
    expect(JSON.parse(g.calls[1]!.init.body as string)).toEqual({ workoutId: 42, date: '2026-12-20' })
    expect((g.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer a1')
  })

  // a library workout sent from the builder: into the rider's Garmin workouts, on no day
  it('with no day, makes the workout without scheduling it, keeps it for its key and replaces the copy before', async () => {
    const free = fakeDb({ garmin_tokens: tokenRow, garmin_claim_workout: true, garmin_workout_of: 555 })
    const g = fakeGarmin((c) => (c.url === urls.workoutCreate ? Response.json({ workoutId: 42 }) : new Response(null, { status: 204 })))
    const res = await handle(post({ op: 'sendWorkout', workout, key: 'library:user:abc', replace: 41 }), { app, db: free.db, urls, fetch: g.fetchImpl, now: () => NOW, sleep: instant })
    expect(await res.json()).toEqual({ workoutId: 42, scheduleId: null })
    expect(g.calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', urls.workoutCreate],
      ['DELETE', `${urls.workout}/41`],
      ['DELETE', `${urls.workout}/555`],
    ])
    expect(free.calls.find((c) => c.fn === 'garmin_set_workout')).toMatchObject({ args: { p_key: 'library:user:abc', p_workout: 42 } })
    // null is no day too
    const g2 = fakeGarmin((c) => (c.url === urls.workoutCreate ? Response.json({ workoutId: 43 }) : new Response(null, { status: 204 })))
    const again = await handle(post({ op: 'sendWorkout', workout, date: null }), { app, db: fakeDb({ garmin_tokens: tokenRow }).db, urls, fetch: g2.fetchImpl, now: () => NOW })
    expect(await again.json()).toEqual({ workoutId: 43, scheduleId: null })
    expect(g2.calls.map((c) => c.url)).toEqual([urls.workoutCreate])
  })

  it('keeps the copy before when Garmin refuses the new one', async () => {
    const { db } = fakeDb({ garmin_tokens: tokenRow })
    const g = fakeGarmin((c) => (c.url === urls.workoutCreate ? new Response('', { status: 500 }) : new Response(null, { status: 204 })))
    await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20', replace: 41 }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(g.calls.map((c) => c.url)).toEqual([urls.workoutCreate])
  })

  // the review: two devices sending the same session in the same second each made one
  it('sends a key once at a time: a second send waits for the first, then gives up rather than make a second copy', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: tokenRow, garmin_claim_workout: false })
    const g = fakeGarmin(() => Response.json({ workoutId: 42 }))
    const res = await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20', key: 'e1' }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW, sleep: instant })
    expect(res.status).toBe(409)
    expect(g.calls).toEqual([])
    expect(calls.filter((c) => c.fn === 'garmin_claim_workout')).toHaveLength(20)
    const free = fakeDb({ garmin_tokens: tokenRow, garmin_claim_workout: true, garmin_workout_of: 555 })
    const g2 = fakeGarmin((c) => (c.url === urls.workoutCreate ? Response.json({ workoutId: 42 }) : c.url === urls.schedule ? Response.json({ scheduleId: 1 }) : new Response(null, { status: 204 })))
    await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20', key: 'e1' }), { app, db: free.db, urls, fetch: g2.fetchImpl, now: () => NOW, sleep: instant })
    expect(free.calls.map((c) => c.fn).filter((f) => /workout/.test(f))).toEqual(['garmin_claim_workout', 'garmin_workout_of', 'garmin_set_workout', 'garmin_release_workout'])
    expect(g2.calls.at(-1)).toMatchObject({ url: `${urls.workout}/555` })
  })

  it('says so when the rider didn’t allow workouts, or isn’t connected', async () => {
    const g = fakeGarmin(() => new Response('', { status: 412 }))
    const refused = await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20' }), { app, db: fakeDb({ garmin_tokens: tokenRow }).db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(refused.status).toBe(412)
    expect(((await refused.json()) as { message: string }).message).toMatch(/allow Workouts/)
    const none = await handle(post({ op: 'sendWorkout', workout, date: '2026-12-20' }), { app, db: fakeDb({ garmin_tokens: [] }).db, urls, now: () => NOW })
    expect(none.status).toBe(409)
  })

  it('refuses a malformed workout or day before Garmin sees it', async () => {
    const g = fakeGarmin(() => Response.json({}))
    const db = fakeDb({ garmin_tokens: tokenRow }).db
    expect((await handle(post({ op: 'sendWorkout', workout: { name: 'x' }, date: '2026-12-20' }), { app, db, urls, fetch: g.fetchImpl })).status).toBe(400)
    expect((await handle(post({ op: 'sendWorkout', workout, date: 'tomorrow' }), { app, db, urls, fetch: g.fetchImpl })).status).toBe(400)
    expect(g.calls).toEqual([])
  })

  // the review: a retried removal deleted the multisport sent again under the same key since
  it('removes that workout alone when no key is named, leaving the key’s record (a newer copy) as it is', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: tokenRow, garmin_workout_of: 77 })
    const g = fakeGarmin(() => new Response(null, { status: 204 }))
    await handle(post({ op: 'removeWorkout', workoutId: 41 }), { app, db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(g.calls.map((c) => c.url)).toEqual([`${urls.workout}/41`])
    expect(calls.map((c) => c.fn).filter((f) => /workout/.test(f))).toEqual([])
    // with a key, it takes the key's turn, so a send under way isn't left behind
    const k = fakeDb({ garmin_tokens: tokenRow, garmin_workout_of: 77, garmin_claim_workout: true })
    await handle(post({ op: 'removeWorkout', workoutId: 41, key: 'e1' }), { app, db: k.db, urls, fetch: fakeGarmin(() => new Response(null, { status: 204 })).fetchImpl, now: () => NOW })
    expect(k.calls.map((c) => c.fn).filter((f) => /workout/.test(f))).toEqual(['garmin_claim_workout', 'garmin_workout_of', 'garmin_set_workout', 'garmin_release_workout'])
  })

  it('removes a workout sent before, and counts one already gone as removed', async () => {
    const g = fakeGarmin(() => new Response('', { status: 404 }))
    const res = await handle(post({ op: 'removeWorkout', workoutId: 42 }), { app, db: fakeDb({ garmin_tokens: tokenRow }).db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ removed: true })
    expect(g.calls[0]).toMatchObject({ url: `${urls.workout}/42`, init: { method: 'DELETE' } })
  })
})

describe('courses to Garmin', () => {
  const tokenRow = [{ garmin_user_id: 'g-user-1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString(), refresh_expires_at: null }]
  const course = { courseName: 'Dismal Swamp', distance: 5000, elevationGain: 50, elevationLoss: 0, activityType: 'ROAD_CYCLING', coordinateSystem: 'WGS84', geoPoints: [{ latitude: 1, longitude: 2, elevation: 3 }, { latitude: 1.1, longitude: 2, elevation: 3 }], courseId: 5 }

  it('makes the course in place of the one sent before', async () => {
    const g = fakeGarmin((c) => (c.init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({ courseId: 777 })))
    const res = await handle(post({ op: 'sendCourse', course, replace: 776 }), { app, db: fakeDb({ garmin_tokens: tokenRow }).db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(await res.json()).toEqual({ courseId: 777 })
    expect(g.calls.map((c) => [c.init.method, c.url])).toEqual([
      ['DELETE', `${urls.course}/776`],
      ['POST', urls.course],
    ])
    expect(JSON.parse(g.calls[1]!.init.body as string)).not.toHaveProperty('courseId')
  })

  it('says so when the rider didn’t allow courses', async () => {
    const g = fakeGarmin(() => new Response('', { status: 412 }))
    const res = await handle(post({ op: 'sendCourse', course }), { app, db: fakeDb({ garmin_tokens: tokenRow }).db, urls, fetch: g.fetchImpl, now: () => NOW })
    expect(((await res.json()) as { message: string }).message).toMatch(/allow Courses/)
  })
})

describe('health', () => {
  it('keeps a few numbers a day from sleep, HRV, the day and user metrics, by Garmin user', () => {
    const rows = healthRows({
      dailies: [{ userId: 'g1', calendarDate: '2026-12-12', restingHeartRateInBeatsPerMinute: 48, averageStressLevel: -1, bodyBatteryChargedValue: 60, bodyBatteryDrainedValue: 55, steps: 9000 }],
      sleeps: [{ userId: 'g1', calendarDate: '2026-12-12', durationInSeconds: 27000, deepSleepDurationInSeconds: 5400, lightSleepDurationInSeconds: 14400, remSleepInSeconds: 5400, awakeDurationInSeconds: 1800, overallSleepScore: { value: 82, qualifierKey: 'GOOD' }, sleepLevelsMap: { deep: [] } }],
      hrv: [{ userId: 'g1', calendarDate: '2026-12-12', lastNightAvg: 44, lastNight5MinHigh: 72, hrvValues: { '300': 32 } }],
      userMetrics: [{ userId: 'g2', calendarDate: '2026-12-11', vo2Max: 52.5, vo2MaxCycling: 55 }],
    })
    expect(rows.get('g1')).toEqual([
      { day: '2026-12-12', restingHr: 48, bbCharged: 60, bbDrained: 55, steps: 9000 },
      { day: '2026-12-12', sleepS: 25200, deepS: 5400, lightS: 14400, remS: 5400, awakeS: 1800, sleepScore: 82 },
      { day: '2026-12-12', hrv: 44, hrvHigh: 72 },
    ])
    expect(rows.get('g2')).toEqual([{ day: '2026-12-11', vo2Max: 52.5, vo2MaxCycling: 55 }])
  })

  it('passes each connected Garmin user’s days on, after the 200', async () => {
    const { db, calls } = fakeDb({ garmin_links_of: linksOf({ g1: { user: 'user-ray' } }) })
    const push = new Request(hookUrl(), { method: 'POST', body: JSON.stringify({ hrv: [{ userId: 'g1', calendarDate: '2026-12-12', lastNightAvg: 44 }, { userId: 'stranger', calendarDate: '2026-12-12', lastNightAvg: 50 }] }), headers: { 'garmin-client-id': 'client-1' } })
    expect((await handle(push, { app, db })).status).toBe(200)
    expect(calls.filter((c) => c.fn === 'garmin_put_health')).toEqual([{ fn: 'garmin_put_health', args: { p_garmin_user: 'g1', p_rows: [{ day: '2026-12-12', hrv: 44 }] } }])
  })

  it('passes on a weigh-in typed the evening the rider connected, west of UTC, and not one from before', async () => {
    const { db, calls } = fakeDb({ garmin_links_of: linksOf({ g1: { user: 'user-ray', connectedAt: '2026-12-13T05:25:45Z' } }) })
    const at = (iso: string) => Date.parse(iso) / 1000
    const body = {
      bodyComps: [
        { userId: 'g1', measurementTimeInSeconds: at('2026-12-12T15:32:18Z'), measurementTimeOffsetInSeconds: -28800, weightInGrams: 87452 },
        { userId: 'g1', measurementTimeInSeconds: at('2026-12-13T05:36:48Z'), measurementTimeOffsetInSeconds: -28800, weightInGrams: 87497 },
      ],
    }
    await handle(new Request(hookUrl(), { method: 'POST', body: JSON.stringify(body), headers: { 'garmin-client-id': 'client-1' } }), { app, db })
    expect(calls.find((c) => c.fn === 'garmin_put_health')!.args.p_rows).toEqual([{ day: '2026-12-12', weightKg: 87.5 }])
  })

  it('sends one row a day, so the database never sees a day twice in one go', async () => {
    const { db, calls } = fakeDb({ garmin_links_of: linksOf({ g1: { user: 'user-ray' } }) })
    const body = { hrv: [{ userId: 'g1', calendarDate: '2026-12-12', lastNightAvg: 44 }], sleeps: [{ userId: 'g1', calendarDate: '2026-12-12', durationInSeconds: 27000 }] }
    await handle(new Request(hookUrl(), { method: 'POST', body: JSON.stringify(body), headers: { 'garmin-client-id': 'client-1' } }), { app, db })
    expect(calls.find((c) => c.fn === 'garmin_put_health')!.args.p_rows).toEqual([{ day: '2026-12-12', sleepS: 27000, hrv: 44 }])
  })
})

describe('ride files', () => {
  const NOW2 = Date.UTC(2026, 11, 12, 12)
  const tokenRow = [{ garmin_user_id: 'g1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW2 + 3_600_000).toISOString(), refresh_expires_at: null }]
  const connected = (permissions = ALL) => ({ garmin_links_of: linksOf({ g1: { user: '11111111-1111-1111-1111-111111111111', permissions } }), garmin_tokens: tokenRow })
  const UID = '11111111-1111-1111-1111-111111111111'
  /**
   * A rider's storage: the FIT files directly under garmin/ (`existing`), the detail files under garmin/detail/
   * (`details`), and what's under community/ (`community`: CrankHog rides' charts and Garmin activities' friend copies).
   */
  function store(existing: { name: string; createdAt: number }[] = [], details: { name: string; createdAt: number }[] = [], community: { name: string; createdAt: number }[] = []) {
    const put: string[] = []
    const bytes = new Map<string, Uint8Array>()
    const removed: string[][] = []
    const files: FileStore = {
      put: async (path, b) => {
        put.push(path)
        bytes.set(path, b)
      },
      list: async (prefix) => (prefix.endsWith('/garmin/detail/') ? details : prefix.endsWith('/community/') ? community : existing),
      remove: async (paths) => void removed.push([...paths]),
    }
    return { files, put, removed, bytes }
  }
  const push = (extra: Record<string, unknown> = {}) => ({ userId: 'g1', summaryId: '9-file', activityId: 9, fileType: 'FIT', activityType: 'ROAD_BIKING', startTimeInSeconds: NOW2 / 1000 - 7200, callbackURL: 'https://apis.garmin.com/wellness-api/rest/activityFile?id=9&token=t', manual: false, ...extra })

  // Ray: "shouldnt everything be kept as long as we are connected? we dont just want things dissapearing?"
  it('fetches an outdoor ride’s file into the rider’s storage, lists it, and keeps every one while connected, however old', async () => {
    const s = store([{ name: 'old.fit', createdAt: NOW2 - 400 * 86_400_000 }, { name: 'new.fit', createdAt: NOW2 - 86_400_000 }])
    const g = fakeGarmin(() => new Response(new Uint8Array([1, 2, 3])))
    const { db, calls } = fakeDb(connected())
    await keepRideFile(push(), { app, db, files: s.files, fetch: g.fetchImpl, now: () => NOW2 })
    expect(s.put).toEqual([`${UID}/garmin/9.fit`])
    expect(s.removed).toEqual([])
    expect((g.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer a1')
    expect(g.calls[0]!.init.redirect).toBe('manual')
    expect(calls.find((c) => c.fn === 'garmin_file_kept')!.args).toEqual({ p_user: UID, p_path: `${UID}/garmin/9.fit` })
  })

  // the review: unlisting it lost a copy stored before, which the sweep could then never find
  it('lists a file before storing it, and leaves it listed when Storage refuses it', async () => {
    const order: string[] = []
    const files: FileStore = {
      put: async () => {
        order.push('put')
        throw new Error('storage down')
      },
      list: async () => [],
      remove: async () => undefined,
    }
    const { db, calls } = fakeDb({ ...connected(), garmin_file_kept: () => void order.push('kept') })
    await keepRideFile(push(), { app, db, files, fetch: fakeGarmin(() => new Response(new Uint8Array([1]))).fetchImpl, now: () => NOW2 })
    expect(order).toEqual(['kept', 'put'])
    expect(calls.map((c) => c.fn)).not.toContain('garmin_files_gone')
  })

  it('fetches every kind of activity’s file, runs and indoor rides too', async () => {
    const s = store()
    const db = fakeDb(connected()).db
    for (const [i, activityType] of ['RUNNING', 'INDOOR_CYCLING', 'LAP_SWIMMING', 'STRENGTH_TRAINING'].entries()) {
      await keepRideFile(push({ activityType, activityId: 20 + i, summaryId: `${20 + i}-file` }), { app, db, files: s.files, fetch: fakeGarmin(() => new Response(new Uint8Array([1]))).fetchImpl, now: () => NOW2 })
    }
    expect(s.put).toEqual([20, 21, 22, 23].map((id) => `${UID}/garmin/${id}.fit`))
  })

  it('leaves manual entries, a file that isn’t a FIT, links off Garmin’s API host, one from before the rider connected, and a rider without the activities permission', async () => {
    const g = fakeGarmin(() => new Response(new Uint8Array([1])))
    const s = store()
    const db = fakeDb(connected()).db
    // connected on 1 December: a November activity renamed in Garmin Connect today comes again, file and all
    for (const extra of [{ manual: true }, { fileType: 'GPX' }, { callbackURL: 'http://169.254.169.254/latest' }, { startTimeInSeconds: Date.UTC(2026, 10, 20) / 1000 }, { startTimeInSeconds: undefined }]) {
      await keepRideFile(push(extra), { app, db, files: s.files, fetch: g.fetchImpl, now: () => NOW2 })
    }
    await keepRideFile(push(), { app, db: fakeDb(connected(['WORKOUT_IMPORT'])).db, files: s.files, fetch: g.fetchImpl, now: () => NOW2 })
    expect(g.calls).toEqual([])
    expect(s.put).toEqual([])
  })

  it('follows a redirect by hand, never sends the token to another host, and refuses http or a file too big', async () => {
    const s = store()
    const g = fakeGarmin((c) => {
      if (c.url.startsWith('https://apis.garmin.com/')) return new Response(null, { status: 302, headers: { location: 'https://files.example.test/9.fit' } })
      return new Response(new Uint8Array([4, 5, 6]))
    })
    await keepRideFile(push(), { app, db: fakeDb(connected()).db, files: s.files, fetch: g.fetchImpl, now: () => NOW2 })
    expect(g.calls.map((c) => [c.url, (c.init.headers as Record<string, string>).authorization ?? null])).toEqual([
      ['https://apis.garmin.com/wellness-api/rest/activityFile?id=9&token=t', 'Bearer a1'],
      ['https://files.example.test/9.fit', null],
    ])
    expect(s.put).toHaveLength(1)
    const toHttp = fakeGarmin(() => new Response(null, { status: 302, headers: { location: 'http://files.example.test/9.fit' } }))
    const big = fakeGarmin(() => new Response(new Uint8Array([1]), { headers: { 'content-length': '40000000' } }))
    const s2 = store()
    for (const f of [toHttp, big]) await keepRideFile(push(), { app, db: fakeDb(connected()).db, files: s2.files, fetch: f.fetchImpl, now: () => NOW2 })
    expect(s2.put).toEqual([])
  })

  it('takes a file away again if the rider disconnected while it came', async () => {
    const s = store()
    let looks = 0
    const { db } = fakeDb({ ...connected(), garmin_links_of: (a: Record<string, unknown>) => (looks++ === 0 ? linksOf({ g1: { user: UID } })(a) : []) })
    await keepRideFile(push(), { app, db, files: s.files, fetch: fakeGarmin(() => new Response(new Uint8Array([1]))).fetchImpl, now: () => NOW2 })
    expect(s.put).toEqual([`${UID}/garmin/9.fit`])
    expect(s.removed).toEqual([[`${UID}/garmin/9.fit`]])
  })

  it('fetches one rider’s files one after another, with one token', async () => {
    const s = store()
    const { db, calls } = fakeDb(connected())
    const g = fakeGarmin(() => new Response(new Uint8Array([1])))
    const req = new Request(hookUrl(), { method: 'POST', body: JSON.stringify({ activityFiles: [push(), push({ summaryId: '10-file', activityId: 10, callbackURL: 'https://apis.garmin.com/f?id=10' })] }), headers: { 'garmin-client-id': 'client-1' } })
    await handle(req, { app, db, files: s.files, fetch: g.fetchImpl, now: () => NOW2 })
    expect(s.put).toEqual([`${UID}/garmin/9.fit`, `${UID}/garmin/10.fit`])
    expect(calls.filter((c) => c.fn === 'garmin_tokens')).toHaveLength(1)
  })

  it('deletes a rider’s files, and what was read from them, when Garmin confirms they removed CrankHog', async () => {
    const s = store([{ name: '9.fit', createdAt: NOW2 }], [{ name: '9.json.gz', createdAt: NOW2 - 400 * 86_400_000 }, { name: '9.fit.json.gz', createdAt: NOW2 }])
    const { db, calls } = fakeDb(connected())
    const req = new Request(hookUrl(), { method: 'POST', body: JSON.stringify({ deregistrations: [{ userId: 'g1' }] }), headers: { 'garmin-client-id': 'client-1' } })
    await handle(req, { app, db, files: s.files, fetch: fakeGarmin(() => new Response('', { status: 401 })).fetchImpl, now: () => NOW2 })
    expect(calls.map((c) => c.fn)).toEqual(['garmin_links_of', 'garmin_tokens', 'garmin_deregister', 'garmin_files_gone', 'garmin_files_gone'])
    expect(s.removed).toEqual([[`${UID}/garmin/9.fit`], [`${UID}/garmin/detail/9.json.gz`, `${UID}/garmin/detail/9.fit.json.gz`]])
  })

  it('deletes the copies of Garmin activities friends saw too, never the CrankHog rides’ charts beside them', async () => {
    const s = store([], [], [
      { name: 'garmin-1797058800000.json.gz', createdAt: NOW2 },
      { name: 'r1abc.json.gz', createdAt: NOW2 },
      { name: 'garmin-notanumber.json.gz', createdAt: NOW2 },
    ])
    const req = new Request(hookUrl(), { method: 'POST', body: JSON.stringify({ deregistrations: [{ userId: 'g1' }] }), headers: { 'garmin-client-id': 'client-1' } })
    await handle(req, { app, db: fakeDb(connected()).db, files: s.files, fetch: fakeGarmin(() => new Response('', { status: 401 })).fetchImpl, now: () => NOW2 })
    expect(s.removed).toEqual([[`${UID}/community/garmin-1797058800000.json.gz`]])
  })

  it('and when Garmin confirms the activities permission was taken back', async () => {
    const s = store([], [], [{ name: 'garmin-1797058800000.json.gz', createdAt: NOW2 }])
    const g = fakeGarmin((c) => (c.url === urls.permissions ? Response.json({ permissions: ['HEALTH_EXPORT'] }) : new Response(null, { status: 204 })))
    const req = new Request(hookUrl(), { method: 'POST', body: JSON.stringify({ userPermissionsChange: [{ userId: 'g1', permissions: ['HEALTH_EXPORT'] }] }), headers: { 'garmin-client-id': 'client-1' } })
    await handle(req, { app, db: fakeDb(connected()).db, files: s.files, urls, fetch: g.fetchImpl, now: () => NOW2 })
    expect(s.removed).toContainEqual([`${UID}/community/garmin-1797058800000.json.gz`])
  })
})

describe('the hourly sweep', () => {
  const sweepReq = (secret = SWEEP) => new Request(`https://fn.test/garmin-oauth/sweep/${secret}`, { method: 'POST', body: '{}' })
  it('deletes the files due (a rider no longer connected, or left from an earlier connection) and old sign-ins, at the secret URL only', async () => {
    const removed: string[][] = []
    const files: FileStore = { put: async () => undefined, list: async () => [], remove: async (p) => void removed.push([...p]) }
    const due = [{ path: '11111111-1111-1111-1111-111111111111/garmin/9.fit' }, { path: '../escape.fit' }]
    const { db, calls } = fakeDb({ garmin_files_due: due })
    expect((await handle(sweepReq('nope'.repeat(10)), { app, db, files })).status).toBe(404)
    // the webhook's secret, which Garmin holds, never runs the sweep
    expect((await handle(sweepReq(SECRET), { app, db, files })).status).toBe(404)
    expect(calls).toEqual([])
    const res = await handle(sweepReq(), { app, db, files })
    expect(await res.json()).toEqual({ removed: 1, checked: 0 })
    expect(removed).toEqual([['11111111-1111-1111-1111-111111111111/garmin/9.fit']])
    expect(calls.map((c) => c.fn)).toEqual(['garmin_files_due', 'garmin_files_gone', 'garmin_friend_copies_due', 'garmin_prune', 'garmin_checks_due'])
  })

  it('deletes the friends’ copies no row names any more, or of a rider no longer connected, and only those', async () => {
    const removed: string[][] = []
    const files: FileStore = { put: async () => undefined, list: async () => [], remove: async (p) => void removed.push([...p]) }
    const U = '11111111-1111-1111-1111-111111111111'
    const copies = [{ path: `${U}/community/garmin-1797058800000.json.gz` }, { path: `${U}/community/r1abc.json.gz` }, { path: `${U}/garmin/detail/9.json.gz` }, { path: '../community/garmin-1.json.gz' }]
    const { db } = fakeDb({ garmin_files_due: [], garmin_friend_copies_due: copies })
    expect(await (await handle(sweepReq(), { app, db, files })).json()).toEqual({ removed: 1, checked: 0 })
    expect(removed).toEqual([[`${U}/community/garmin-1797058800000.json.gz`]])
    // a database from before them: the rest of the sweep still runs
    const old = fakeDb({
      garmin_files_due: [],
      garmin_friend_copies_due: () => {
        throw new Error('function garmin_friend_copies_due does not exist')
      },
    })
    expect((await handle(sweepReq(), { app, db: old.db, files })).status).toBe(200)
    expect(old.calls.map((c) => c.fn)).toContain('garmin_checks_due')
    // Storage refusing the copies never holds up the sign-ins and the permission checks: the next hour tries again
    const failing: FileStore = {
      put: async () => undefined,
      list: async () => [],
      remove: async () => {
        throw new Error('Storage is down')
      },
    }
    // nor Storage refusing the rider's own files due: they stay listed for the next hour
    const s2 = fakeDb({ garmin_files_due: [{ path: `${U}/garmin/9.fit` }], garmin_friend_copies_due: copies })
    expect(await (await handle(sweepReq(), { app, db: s2.db, files: failing })).json()).toEqual({ removed: 0, checked: 0 })
    expect(s2.calls.map((c) => c.fn)).toEqual(['garmin_files_due', 'garmin_friend_copies_due', 'garmin_prune', 'garmin_checks_due'])
  })

  it('tells Garmin to stop sending for sign-ins left unfinished, and asks again about riders it couldn’t reach', async () => {
    const row = [{ garmin_user_id: 'g1', access: 'a-ray', refresh: 'r', access_expires_at: new Date(Date.now() + 3_600_000).toISOString(), refresh_expires_at: null }]
    const { db, calls } = fakeDb({ garmin_files_due: [], garmin_prune: [{ state: 'S1', access: 'parked-1' }, { state: 'S2', access: null }], garmin_checks_due: [{ garmin_user_id: 'g1', user_id: 'user-ray', permissions: ALL }], garmin_tokens: row })
    const g = fakeGarmin((c) => (c.url === urls.permissions ? Response.json({ permissions: ['ACTIVITY_EXPORT'] }) : new Response(null, { status: 204 })))
    const res = await handle(sweepReq(), { app, db, urls, fetch: g.fetchImpl })
    expect(await res.json()).toEqual({ removed: 0, checked: 1 })
    expect(g.calls.map((c) => [c.init.method ?? 'GET', c.url, (c.init.headers as Record<string, string>).authorization])).toEqual([
      ['DELETE', urls.registration, 'Bearer parked-1'],
      ['GET', urls.permissions, 'Bearer a-ray'],
    ])
    expect(calls.find((c) => c.fn === 'garmin_set_permissions')!.args).toEqual({ p_garmin_user: 'g1', p_permissions: ['ACTIVITY_EXPORT'] })
    // the parked sign-ins (and their tokens) go only after Garmin was told
    expect(calls.find((c) => c.fn === 'garmin_drop_states')!.args).toEqual({ p_states: ['S1', 'S2'] })
    expect(calls.map((c) => c.fn).indexOf('garmin_drop_states')).toBeGreaterThan(calls.map((c) => c.fn).indexOf('garmin_prune'))
  })

  // the review: pg_net hangs up after 5 s, and a sweep cut short after the prune lost the parked tokens
  it('answers at once and does the work after', async () => {
    const { db, calls } = fakeDb({ garmin_files_due: [], garmin_prune: [], garmin_checks_due: [] })
    const deferred: Promise<unknown>[] = []
    const res = await handle(sweepReq(), { app, db, defer: (p) => deferred.push(p) })
    expect(res.status).toBe(202)
    await Promise.all(deferred)
    expect(calls.map((c) => c.fn)).toEqual(['garmin_files_due', 'garmin_prune', 'garmin_checks_due'])
  })
})

describe('more health', () => {
  it('keeps weigh-ins, blood pressure, pulse ox, breathing, skin temperature, nutrition and hydration by day', () => {
    const rows = healthRows({
      bodyComps: [{ userId: 'g1', measurementTimeInSeconds: 1797112800, measurementTimeOffsetInSeconds: -18000, weightInGrams: 75450, bodyFatInPercent: 17.1, bodyMassIndex: 23.2, muscleMassInGrams: 25478, boneMassInGrams: 2437, bodyWaterInPercent: 59.4 }],
      bloodPressures: [{ userId: 'g1', measurementTimeInSeconds: 1797112800, measurementTimeOffsetInSeconds: -18000, systolic: 118, diastolic: 76, pulse: 52 }],
      pulseox: [{ userId: 'g1', calendarDate: '2026-12-12', timeOffsetSpo2Values: { '0': 96, '60': 94, '120': 95 } }],
      allDayRespiration: [{ userId: 'g1', startTimeInSeconds: 1797112800, startTimeOffsetInSeconds: -18000, timeOffsetEpochToBreaths: { '0': 14, '60': 16 } }],
      skinTemp: [{ userId: 'g1', calendarDate: '2026-12-12', avgDeviationCelsius: -0.3 }],
      nutrition: [{ userId: 'g1', calendarDate: '2026-12-12', dailyNutritionIntake: { kiloCalories: 2400, carbsInGrams: 300, fatInGrams: 80, proteinInGrams: 120 }, loggedFoods: [{ mealConsumedTimeInLocal: '08:00:00' }] }],
      hydration: [{ userId: 'g1', calendarDate: '2026-12-12', fluidIntakeInML: 2500 }],
    })
    expect(rows.get('g1')).toEqual([
      { day: '2026-12-12', weightKg: 75.45, bodyFatPct: 17.1, bmi: 23.2, muscleKg: 25.48, boneKg: 2.44, waterPct: 59.4 },
      { day: '2026-12-12', bpSys: 118, bpDia: 76, bpPulse: 52 },
      { day: '2026-12-12', spo2Avg: 95, spo2Min: 94 },
      { day: '2026-12-12', breathsAvg: 15 },
      { day: '2026-12-12', skinTempDev: -0.3 },
      { day: '2026-12-12', kcalIn: 2400, carbsG: 300, fatG: 80, proteinG: 120 },
      { day: '2026-12-12', fluidMl: 2500 },
    ])
  })

  // Ray types his weight into Garmin Connect by hand: whatever made it, Garmin's push is kept alike (no source or device test)
  it('keeps a weight typed into Garmin Connect, which comes with the weight alone, as a scale’s is kept', () => {
    const rows = healthRows({ bodyComps: [{ userId: 'g1', measurementTimeInSeconds: 1797112800, measurementTimeOffsetInSeconds: -18000, weightInGrams: 76100 }] })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-12', weightKg: 76.1 }])
  })

  // live: a rider at UTC−8 connected at 21:25 on the 12th (05:25 UTC on the 13th), and their weigh-ins typed that
  // evening, dated the 12th, were thrown away as from before they connected
  it('keeps what came after the rider connected, by the reading’s own time or their own date, and nothing before', () => {
    const connected = Date.parse('2026-12-13T05:25:45Z')
    const since = new Map([['g1', connected]])
    const at = (iso: string) => Date.parse(iso) / 1000
    const rows = healthRows(
      {
        bodyComps: [
          // 21:36 on the 12th, their time: after they connected
          { userId: 'g1', measurementTimeInSeconds: at('2026-12-13T05:36:48Z'), measurementTimeOffsetInSeconds: -28800, weightInGrams: 87497 },
          // that afternoon, before they connected
          { userId: 'g1', measurementTimeInSeconds: at('2026-12-12T15:32:18Z'), measurementTimeOffsetInSeconds: -28800, weightInGrams: 87452 },
        ],
        // the 12th's summary is the day they connected on, their time; the 11th's is before
        dailies: [
          { userId: 'g1', calendarDate: '2026-12-12', startTimeInSeconds: at('2026-12-12T08:00:00Z'), startTimeOffsetInSeconds: -28800, restingHeartRateInBeatsPerMinute: 52 },
          { userId: 'g1', calendarDate: '2026-12-11', startTimeInSeconds: at('2026-12-11T08:00:00Z'), startTimeOffsetInSeconds: -28800, restingHeartRateInBeatsPerMinute: 50 },
        ],
        // no time or offset at all: left to garmin_put_health's day's grace
        userMetrics: [{ userId: 'g1', calendarDate: '2026-12-11', vo2Max: 51 }],
      },
      since,
    )
    expect(rows.get('g1')).toEqual([
      { day: '2026-12-12', restingHr: 52 },
      { day: '2026-12-12', weightKg: 87.5 },
      { day: '2026-12-11', vo2Max: 51 },
    ])
    // a Garmin user with no connection time given is read as before
    expect(healthRows({ bodyComps: [{ userId: 'g2', measurementTimeInSeconds: at('2026-12-12T15:32:18Z'), measurementTimeOffsetInSeconds: -28800, weightInGrams: 70000 }] }, since).get('g2')).toEqual([{ day: '2026-12-12', weightKg: 70 }])
  })

  it('averages all of a day’s pulse ox chunks in a push, not just the last one', () => {
    const rows = healthRows({
      pulseox: [
        { userId: 'g1', calendarDate: '2026-12-12', timeOffsetSpo2Values: { '0': 98, '60': 98 } },
        { userId: 'g1', calendarDate: '2026-12-12', timeOffsetSpo2Values: { '0': 92 } },
      ],
    })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-12', spo2Avg: 96, spo2Min: 92 }])
  })
  it('keeps the rest of the day’s summary: intensity minutes, floors, distance, the day’s heart rate, stress and goals', () => {
    const rows = healthRows({
      dailies: [
        {
          userId: 'g1',
          calendarDate: '2026-12-13',
          bmrKilocalories: 1850,
          activeTimeInSeconds: 5400,
          moderateIntensityDurationInSeconds: 1200,
          vigorousIntensityDurationInSeconds: 900,
          floorsClimbed: 8,
          distanceInMeters: 6120.5,
          minHeartRateInBeatsPerMinute: 46,
          averageHeartRateInBeatsPerMinute: 64,
          maxHeartRateInBeatsPerMinute: 151,
          maxStressLevel: 88,
          restStressDurationInSeconds: 30000,
          lowStressDurationInSeconds: 6700,
          mediumStressDurationInSeconds: 4350,
          highStressDurationInSeconds: 900,
          activityStressDurationInSeconds: 3450,
          stressQualifier: 'stressful_awake',
          stepsGoal: 10000,
          intensityDurationGoalInSeconds: 9000,
          floorsClimbedGoal: 10,
          timeOffsetHeartRateSamples: { '0': 60, '15': 61 },
        },
      ],
    })
    expect(rows.get('g1')).toEqual([
      {
        day: '2026-12-13',
        bmrKcal: 1850,
        activeS: 5400,
        moderateS: 1200,
        vigorousS: 900,
        floors: 8,
        distanceM: 6120.5,
        minHr: 46,
        maxHr: 151,
        stressMax: 88,
        stressRestS: 30000,
        stressLowS: 6700,
        stressMedS: 4350,
        stressHighS: 900,
        stressActivityS: 3450,
        stressWord: 'stressful_awake',
        stepsGoal: 10000,
        intensityGoalS: 9000,
        floorsGoal: 10,
      },
    ])
  })

  // missing is not zero: a day the watch wasn't worn comes as 0 heart rate; and nothing a day can't hold
  it('leaves out a heart rate of 0, a time longer than a day, a negative stress and a label that isn’t a word', () => {
    const rows = healthRows({ dailies: [{ userId: 'g1', calendarDate: '2026-12-13', minHeartRateInBeatsPerMinute: 0, maxHeartRateInBeatsPerMinute: 0, highStressDurationInSeconds: 108000, moderateIntensityDurationInSeconds: 0, maxStressLevel: -1, stressQualifier: '<b>calm</b>' }] })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-13', moderateS: 0 }])
  })

  // a rider at UTC−8: their day starts at 08:00 UTC
  const at = (iso: string) => Date.parse(iso) / 1000
  const midnight = at('2026-12-13T08:00:00Z')

  it('keeps Body Battery’s level on waking, the day’s highest and lowest, and what sleep charged, never the series', () => {
    const rows = healthRows({
      stressDetails: [
        {
          userId: 'g1',
          calendarDate: '2026-12-13',
          startTimeInSeconds: midnight,
          startTimeOffsetInSeconds: -28800,
          durationInSeconds: 43200,
          timeOffsetStressLevelValues: { '0': 18, '180': 22 },
          // woke at 06:30 (offset 23400): 86 then, 88 at 7, down to 55 by 11
          timeOffsetBodyBatteryValues: { '0': 30, '10800': 60, '23400': 86, '25200': 88, '39960': 55 },
          bodyBatteryActivityEvents: [
            { eventType: 'SLEEP', eventStartTimeInSeconds: at('2026-12-13T06:30:00Z'), eventStartTimeOffsetInSeconds: -28800, duration: 28800, bodyBatteryImpact: 56 },
            { eventType: 'NAP', eventStartTimeInSeconds: at('2026-12-13T20:00:00Z'), duration: 1800, bodyBatteryImpact: 4 },
          ],
        },
      ],
    })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-13', bbWake: 86, bbHigh: 88, bbLow: 30, bbSleep: 56 }])
  })

  it('takes the morning’s highest as the waking level when the day has no sleep in it, but only from midnight', () => {
    const whole = { userId: 'g1', calendarDate: '2026-12-13', startTimeInSeconds: midnight, startTimeOffsetInSeconds: -28800, timeOffsetBodyBatteryValues: { '0': 30, '25200': 88, '50400': 95 } }
    expect(bodyBattery(whole)).toEqual({ bbWake: 88, bbHigh: 95, bbLow: 30, bbSleep: null })
    // a slice from 9 in the morning: no waking level, so it can't stand over the one kept
    const later = { ...whole, startTimeInSeconds: midnight + 9 * 3600, timeOffsetBodyBatteryValues: { '0': 70, '3600': 66 } }
    expect(bodyBattery(later)).toEqual({ bbWake: null, bbHigh: 70, bbLow: 66, bbSleep: null })
    // the night's end outside the summary: no level read near it, so the morning rule decides
    const outside = { ...whole, bodyBatteryActivityEvents: [{ eventType: 'SLEEP', eventStartTimeInSeconds: midnight - 86_400, duration: 28800, bodyBatteryImpact: 40 }] }
    expect(bodyBattery(outside).bbWake).toBe(88)
    // no levels, or only ones out of range: nothing
    expect(bodyBattery({ ...whole, timeOffsetBodyBatteryValues: { '0': 0, '180': 140, x: 50 } })).toEqual({})
  })

  it('keeps when the night began and ended, naps, and its pulse ox and breathing; fitness age; breathing variations', () => {
    const rows = healthRows({
      sleeps: [{ userId: 'g1', calendarDate: '2026-12-13', startTimeInSeconds: at('2026-12-13T06:40:00Z'), startTimeOffsetInSeconds: -28800, durationInSeconds: 28500, totalNapDurationInSeconds: 1200, timeOffsetSleepSpo2: { '0': 95, '60': 96 }, timeOffsetSleepRespiration: { '0': 13.5, '60': 14 } }],
      userMetrics: [{ userId: 'g1', calendarDate: '2026-12-13', vo2Max: 52, fitnessAge: 34, enhanced: true }],
      breathingVariations: [{ userId: 'g1', calendarDate: '2026-12-13', variation: ' MINIMAL', readings: [{ variation: 'FEW', startTimeInSeconds: 1, endTimeInSeconds: 2 }] }],
      epochs: [{ userId: 'g1', calendarDate: '2026-12-13', steps: 120 }],
    })
    expect(rows.get('g1')).toEqual([
      { day: '2026-12-13', breathingVar: 'minimal' },
      { day: '2026-12-13', sleepS: 28500, napS: 1200, bedtime: '22:40', wakeTime: '06:35', sleepSpo2Avg: 95.5, sleepBreathsAvg: 13.8 },
      { day: '2026-12-13', vo2Max: 52, fitnessAge: 34 },
    ])
  })

  // review of #240: mergeBy let the later slice's 60/40 overwrite the earlier one's 90/80 before the database saw them
  it('keeps the day’s Body Battery highest and lowest across two slices of one push', async () => {
    const { db, calls } = fakeDb({ garmin_links_of: linksOf({ g1: { user: 'user-ray' } }) })
    const slice = (from: number, levels: Record<string, number>) => ({ userId: 'g1', calendarDate: '2026-12-13', startTimeInSeconds: midnight + from, startTimeOffsetInSeconds: -28800, timeOffsetBodyBatteryValues: levels })
    const body = { stressDetails: [slice(0, { '0': 80, '25200': 90 }), slice(9 * 3600, { '0': 60, '3600': 40 })] }
    await handle(new Request(hookUrl(), { method: 'POST', body: JSON.stringify(body), headers: { 'garmin-client-id': 'client-1' } }), { app, db })
    expect(calls.find((c) => c.fn === 'garmin_put_health')!.args.p_rows).toEqual([{ day: '2026-12-13', bbWake: 90, bbHigh: 90, bbLow: 40 }])
    // and the other way round, the later slice widening
    expect(mergeHealthDays([{ day: 'd', bbHigh: 60, bbLow: 50, steps: 1 }, { day: 'd', bbHigh: 95, steps: 2 }, { day: 'e', bbLow: 5 }])).toEqual([
      { day: 'd', bbHigh: 95, bbLow: 50, steps: 2 },
      { day: 'e', bbLow: 5 },
    ])
  })

  it('leaves out wheelchair pushes, and numbers past what a day can hold', () => {
    const rows = healthRows({ dailies: [{ userId: 'g1', calendarDate: '2026-12-13', pushes: 4000, pushDistanceInMeters: 3000, pushesGoal: 5000, floorsClimbed: 99999, distanceInMeters: 9e6, stepsGoal: 5e6, bmrKilocalories: 1e6, steps: 20 }] })
    expect(rows.get('g1')).toEqual([{ day: '2026-12-13', steps: 20 }])
  })

  it('keeps a Health Snapshot’s averages, the day’s latest over an earlier one', () => {
    const snap = (t: number, hr: number) => ({
      userId: 'g1',
      calendarDate: '2026-12-13',
      startTimeInSeconds: t,
      durationInSeconds: 120,
      summaries: [
        { summaryType: 'heart_rate', minValue: 78, maxValue: 87, avgValue: hr, epochSummaries: { '0': 84 } },
        { summaryType: 'respiration', avgValue: 14.489999771118164 },
        { summaryType: 'stress', avgValue: 32 },
        { summaryType: 'spo2', avgValue: 97 },
        { summaryType: 'rmssd_hrv', avgValue: 41 },
        { summaryType: 'sdrr_hrv', avgValue: 55 },
      ],
    })
    const rows = healthRows({ healthSnapshot: [snap(midnight + 15 * 3600, 70), snap(midnight + 9 * 3600, 62)] })
    expect(mergeBy(rows.get('g1')!, 'day')).toEqual([{ day: '2026-12-13', snapHr: 70, snapHrv: 41, snapStress: 32, snapSpo2: 97, snapBreaths: 14.5 }])
    // taken before the rider connected: left out, by its own time
    expect(healthRows({ healthSnapshot: [snap(midnight + 9 * 3600, 62)] }, new Map([['g1', (midnight + 10 * 3600) * 1000]])).get('g1')).toBeUndefined()
    // an average that can't be a reading is left out, the rest kept
    expect(healthRows({ healthSnapshot: [{ ...snap(midnight, 400), summaries: [{ summaryType: 'heart_rate', avgValue: 400 }, { summaryType: 'spo2', avgValue: 120 }, { summaryType: 'stress', avgValue: 30 }] }] }).get('g1')).toEqual([{ day: '2026-12-13', snapStress: 30 }])
  })
})

describe('check', () => {
  const tokenRow = [{ garmin_user_id: 'g-user-1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString(), refresh_expires_at: null }]
  const run = (db: Db, permissions: () => Response) =>
    handle(post({ op: 'check' }), { app, db, urls, fetch: fakeGarmin((c) => (c.url === urls.permissions ? permissions() : new Response('', { status: 404 }))).fetchImpl, now: () => NOW })

  it('keeps what Garmin allows now, whatever it said when they connected', async () => {
    const { db, calls } = fakeDb({ garmin_tokens: tokenRow })
    const res = await run(db, () => Response.json({ permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'] }))
    expect(await res.json()).toEqual({ permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'] })
    expect(calls.find((c) => c.fn === 'garmin_set_permissions')?.args).toEqual({ p_garmin_user: 'g-user-1', p_permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'] })
    // a rider who really allows nothing is kept as that
    expect(await (await run(fakeDb({ garmin_tokens: tokenRow }).db, () => Response.json([]))).json()).toEqual({ permissions: [] })
  })

  it('changes and deletes nothing when Garmin refuses the token, is down, or answers with no list', async () => {
    for (const [answer, status] of [
      [() => new Response('', { status: 401 }), 401],
      [() => new Response('', { status: 500 }), 502],
      [() => Response.json({ error: 'busy' }), 502],
      [() => new Response('<html>', { status: 200 }), 502],
    ] as const) {
      const { db, calls } = fakeDb({ garmin_tokens: tokenRow })
      expect((await run(db, answer)).status).toBe(status)
      expect(calls.map((c) => c.fn)).toEqual(['garmin_tokens'])
    }
    expect((await run(fakeDb({ garmin_tokens: [] }).db, () => Response.json([]))).status).toBe(409)
  })
})
