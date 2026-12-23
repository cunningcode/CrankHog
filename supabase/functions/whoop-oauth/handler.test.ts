import { describe, expect, it } from 'vitest'
import { handle, healthDays, SCOPES, sha256Hex, signatureOf, type Db, type WhoopUrls } from './handler'

const app = { clientId: 'client-1', clientSecret: 'the-secret', callbackUrl: 'https://fn.test/whoop-oauth/callback', doneUrl: 'https://crankhog.test/whoop/' }
const urls: WhoopUrls = { authorize: 'https://whoop.test/auth', token: 'https://whoop.test/token', api: 'https://whoop.test/developer' }
const NOW = Date.UTC(2026, 11, 20, 12)
const now = () => NOW
const sleep = async () => undefined

interface Call {
  url: string
  init: RequestInit
}

function fakeWhoop(reply: (call: Call) => Response) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const call = { url, init }
    calls.push(call)
    return reply(call)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

function fakeDb(answers: Record<string, unknown> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers[fn]
      return (typeof a === 'function' ? (a as (x: Record<string, unknown>) => unknown)(args) : (a ?? null)) as T
    },
    async user(jwt: string) {
      return jwt === 'jwt-will' ? 'user-will' : null
    },
  }
  return { db, calls }
}

const post = (body: unknown, jwt: string | null = 'jwt-will') =>
  new Request('https://fn.test/whoop-oauth', { method: 'POST', body: JSON.stringify(body), headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })

const tokens = { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 }
const good = { whoop_user_id: 456, access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString() }
const stale = { ...good, access_expires_at: new Date(NOW - 1).toISOString() }

// WHOOP's own example shapes (developer.whoop.com/api)
const night = (over: Record<string, unknown> = {}) => ({
  id: 'sleep-1',
  cycle_id: 93845,
  start: '2026-12-20T03:30:00.000Z',
  end: '2026-12-20T11:10:00.000Z',
  timezone_offset: '-05:00',
  nap: false,
  score_state: 'SCORED',
  score: {
    stage_summary: { total_in_bed_time_milli: 27_600_000, total_awake_time_milli: 1_800_000, total_light_sleep_time_milli: 14_400_000, total_slow_wave_sleep_time_milli: 5_400_000, total_rem_sleep_time_milli: 6_000_000 },
    respiratory_rate: 16.11328125,
    sleep_performance_percentage: 88,
  },
  ...over,
})
const recovery = { cycle_id: 93845, sleep_id: 'sleep-1', score_state: 'SCORED', score: { user_calibrating: false, recovery_score: 44, resting_heart_rate: 52, hrv_rmssd_milli: 61.813562, spo2_percentage: 95.6875, skin_temp_celsius: 33.7 } }
const cycle = { id: 93845, start: '2026-12-20T03:30:00.000Z', end: null, timezone_offset: '-05:00', score_state: 'SCORED', score: { strain: 5.2951527, kilojoule: 8288 } }

const whoopWith = (r: unknown[], s: unknown[], c: unknown[]) =>
  fakeWhoop(({ url, init }) => {
    if (url === urls.token) return Response.json(tokens)
    if (url.includes('/v2/recovery')) return Response.json({ records: r })
    if (url.includes('/v2/activity/sleep')) return Response.json({ records: s })
    if (url.includes('/v2/cycle')) return Response.json({ records: c })
    if (url.endsWith('/v2/user/profile/basic')) return Response.json({ user_id: 456, email: 'rider@example.com', first_name: 'A', last_name: 'B' })
    if (url.endsWith('/v2/user/access') && init.method === 'DELETE') return new Response(null, { status: 204 })
    return new Response('', { status: 404 })
  })

describe('start', () => {
  it('needs a signed-in rider, and a server that’s set up', async () => {
    const { db } = fakeDb()
    expect((await handle(post({ op: 'start' }, null), { app, db })).status).toBe(401)
    expect((await handle(post({ op: 'start' }, 'jwt-nobody'), { app, db })).status).toBe(401)
    expect((await handle(post({ op: 'start' }), { app: null, db })).status).toBe(503)
  })

  it('answers with WHOOP’s consent page, asking for a refresh token and an eight-character state', async () => {
    const { db, calls } = fakeDb({ whoop_begin: 'ok' })
    const { url } = (await (await handle(post({ op: 'start', port: 51234 }), { app, db, urls })).json()) as { url: string }
    const q = Object.fromEntries(new URL(url).searchParams)
    expect(q).toEqual({ response_type: 'code', client_id: 'client-1', redirect_uri: app.callbackUrl, scope: SCOPES, state: calls[0]!.args.p_state })
    expect(q.state).toMatch(/^[A-Za-z0-9]{8}$/)
    expect(q.scope).toContain('offline')
    expect(calls[0]!.args).toMatchObject({ p_user: 'user-will', p_port: 51234 })
    expect(url).not.toContain('the-secret')
  })

  it('turns away a rider who has started too many', async () => {
    expect((await handle(post({ op: 'start' }), { app, db: fakeDb({ whoop_begin: 'too-many' }).db, urls })).status).toBe(429)
  })
})

describe('callback', () => {
  const cb = (q: string) => new Request(`https://fn.test/whoop-oauth/callback?${q}`)

  it('parks the tokens and hands the browser a claim, never a token, a name or an email address', async () => {
    const { db, calls } = fakeDb({ whoop_take: [{ user_id: 'user-will', ret_port: 51234 }] })
    const { fetchImpl, calls: asked } = whoopWith([], [], [])
    const res = await handle(cb('state=abcdEFGH&code=c0de'), { app, db, urls, fetch: fetchImpl, now })
    expect(res.status).toBe(302)
    const to = res.headers.get('location')!
    const [, claim] = /^https:\/\/crankhog\.test\/whoop\/\?finish=1#claim=([A-Z2-9]{10})&port=51234$/.exec(to)!
    const park = calls.find((c) => c.fn === 'whoop_park')!
    expect(park.args).toEqual({ p_state: 'abcdEFGH', p_whoop_user: 456, p_claim_hash: await sha256Hex(claim!), p_access: 'a2', p_refresh: 'r2', p_access_expires: new Date(NOW + 3_600_000).toISOString() })
    expect(JSON.stringify(calls)).not.toContain('rider@example.com')
    expect(Object.fromEntries(new URLSearchParams(asked[0]!.init.body as string))).toEqual({ grant_type: 'authorization_code', code: 'c0de', redirect_uri: app.callbackUrl, client_id: 'client-1', client_secret: 'the-secret' })
  })

  it('says what went wrong: a sign-in used up, one the rider declined, a code WHOOP refused', async () => {
    const where = async (q: string, take: unknown, reply?: (c: Call) => Response) =>
      (await handle(cb(q), { app, db: fakeDb({ whoop_take: take }).db, urls, fetch: fakeWhoop(reply ?? (() => new Response('', { status: 500 }))).fetchImpl })).headers.get('location')
    expect(await where('state=abcdEFGH&code=x', [])).toContain('error=expired')
    expect(await where('state=short&code=x', [{ user_id: 'u', ret_port: null }])).toContain('error=expired')
    expect(await where('state=abcdEFGH&error=access_denied', [{ user_id: 'u', ret_port: null }])).toContain('error=declined')
    expect(await where('state=abcdEFGH&code=x', [{ user_id: 'u', ret_port: null }], () => new Response('', { status: 400 }))).toContain('error=whoop')
  })
})

describe('finish', () => {
  it('links with the claim’s hash and reads the last month', async () => {
    const { db, calls } = fakeDb({ whoop_finish: 'ok', whoop_tokens: [good] })
    const { fetchImpl, calls: asked } = whoopWith([recovery], [night()], [cycle])
    const res = await handle(post({ op: 'finish', claim: 'abcde-fghjk' }), { app, db, urls, fetch: fetchImpl, now })
    expect(await res.json()).toEqual({ connected: true })
    expect(calls[0]!.args).toEqual({ p_user: 'user-will', p_claim_hash: await sha256Hex('ABCDEFGHJK') })
    expect(new URL(asked.find((c) => c.url.includes('/v2/recovery'))!.url).searchParams.get('start')).toBe(new Date(NOW - 31 * 86_400_000).toISOString())
    const put = calls.find((c) => c.fn === 'whoop_put_health')!
    expect(put.args).toMatchObject({ p_user: 'user-will', p_whoop_user: 456, p_from: '2026-11-21' })
    expect((put.args.p_rows as { day: string }[]).map((r) => r.day)).toEqual(['2026-12-20'])
  })

  it('is connected even when WHOOP doesn’t answer that first read', async () => {
    const { db, calls } = fakeDb({ whoop_finish: 'ok', whoop_tokens: [good] })
    const res = await handle(post({ op: 'finish', claim: 'ABCDEFGHJK' }), { app, db, urls, fetch: fakeWhoop(() => new Response('', { status: 503 })).fetchImpl, now })
    expect(res.status).toBe(200)
    expect(calls.some((c) => c.fn === 'whoop_put_health')).toBe(false)
  })

  it('refuses a claim that isn’t one, ran out, is another account’s, or a WHOOP that’s taken', async () => {
    const status = async (claim: string, said: string) => (await handle(post({ op: 'finish', claim }), { app, db: fakeDb({ whoop_finish: said }).db })).status
    expect(await status('nope', 'ok')).toBe(400)
    expect(await status('ABCDEFGHJK', 'expired')).toBe(410)
    expect(await status('ABCDEFGHJK', 'mismatch')).toBe(403)
    expect(await status('ABCDEFGHJK', 'taken')).toBe(409)
  })
})

describe('sync', () => {
  it('reads nothing when one was done just now', async () => {
    const { fetchImpl, calls } = whoopWith([], [], [])
    const res = await handle(post({ op: 'sync' }), { app, db: fakeDb({ whoop_claim_sync: false }).db, urls, fetch: fetchImpl, now })
    expect(await res.json()).toEqual({ read: false })
    expect(calls).toEqual([])
  })

  it('refreshes a token near its end first, and keeps the new pair over the one it was made with', async () => {
    let row = stale
    const { db, calls } = fakeDb({ whoop_claim_sync: true, whoop_lock_refresh: true, whoop_tokens: () => [row], whoop_save_tokens: () => ((row = good), true) })
    const { fetchImpl, calls: asked } = whoopWith([recovery], [night()], [cycle])
    expect(await (await handle(post({ op: 'sync' }), { app, db, urls, fetch: fetchImpl, now, sleep })).json()).toEqual({ read: true })
    expect(Object.fromEntries(new URLSearchParams(asked[0]!.init.body as string))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'r1', scope: 'offline' })
    expect(calls.find((c) => c.fn === 'whoop_save_tokens')!.args).toMatchObject({ p_access: 'a2', p_refresh: 'r2', p_previous: 'r1' })
    expect((asked[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer a2')
    expect(calls.at(-1)!.fn).toBe('whoop_put_health')
    expect(calls.some((c) => c.fn === 'whoop_unlock_refresh')).toBe(true)
  })

  it('waits for another call’s refresh rather than spending the token twice', async () => {
    let looks = 0
    const { db } = fakeDb({ whoop_claim_sync: true, whoop_lock_refresh: false, whoop_tokens: () => [++looks < 4 ? stale : good] })
    const { fetchImpl, calls: asked } = whoopWith([], [], [])
    expect((await handle(post({ op: 'sync' }), { app, db, urls, fetch: fetchImpl, now, sleep })).status).toBe(200)
    expect(asked.some((c) => c.url === urls.token)).toBe(false)
  })

  it('asks the rider to connect again once WHOOP refuses the newest token', async () => {
    const { db, calls } = fakeDb({ whoop_claim_sync: true, whoop_lock_refresh: true, whoop_tokens: [stale] })
    const res = await handle(post({ op: 'sync' }), { app, db, urls, fetch: fakeWhoop(() => new Response('', { status: 400 })).fetchImpl, now, sleep })
    expect(res.status).toBe(401)
    expect(calls.find((c) => c.fn === 'whoop_refused')!.args).toEqual({ p_user: 'user-will', p_previous: 'r1' })
  })

  it('follows WHOOP’s pages, and keeps nothing of an answer that stops halfway', async () => {
    const paged = (fail: boolean) =>
      fakeWhoop(({ url }) => {
        const u = new URL(url)
        if (!u.pathname.endsWith('/sleep')) return Response.json({ records: [] })
        if (!u.searchParams.get('nextToken')) return Response.json({ records: [night()], next_token: 'more' })
        return fail ? new Response('', { status: 429 }) : Response.json({ records: [night({ id: 'sleep-0', end: '2026-12-19T11:00:00.000Z' })] })
      })
    const whole = fakeDb({ whoop_claim_sync: true, whoop_tokens: [good] })
    await handle(post({ op: 'sync' }), { app, db: whole.db, urls, fetch: paged(false).fetchImpl, now })
    expect((whole.calls.find((c) => c.fn === 'whoop_put_health')!.args.p_rows as unknown[]).length).toBe(2)
    const half = fakeDb({ whoop_claim_sync: true, whoop_tokens: [good] })
    expect((await handle(post({ op: 'sync' }), { app, db: half.db, urls, fetch: paged(true).fetchImpl, now })).status).toBe(502)
    expect(half.calls.some((c) => c.fn === 'whoop_put_health')).toBe(false)
  })
})

describe('the max heart rate', () => {
  const syncWith = async (body: () => Response, refused = false) => {
    const { db, calls } = fakeDb({
      whoop_claim_sync: true,
      whoop_tokens: [good],
      whoop_put_max_hr: () => {
        if (refused) throw new Error('no such function')
        return null
      },
    })
    const { fetchImpl } = fakeWhoop(({ url }) => (url === `${urls.api}/v2/user/measurement/body` ? body() : Response.json({ records: [] })))
    const res = await handle(post({ op: 'sync' }), { app, db, urls, fetch: fetchImpl, now })
    return { status: res.status, calls, kept: calls.find((c) => c.fn === 'whoop_put_max_hr')?.args }
  }

  it('is asked for on WHOOP’s page, and kept without the height and weight beside it', async () => {
    expect(SCOPES.split(' ')).toContain('read:body_measurement')
    const { kept, calls } = await syncWith(() => Response.json({ height_meter: 1.8288, weight_kilogram: 90.7185, max_heart_rate: 193 }))
    expect(kept).toEqual({ p_user: 'user-will', p_whoop_user: 456, p_max: 193 })
    expect(JSON.stringify(calls)).not.toMatch(/90\.7185|1\.8288/)
  })

  it('is none when the rider doesn’t share it, or it can’t be one', async () => {
    expect((await syncWith(() => new Response('', { status: 403 }))).kept).toMatchObject({ p_max: null })
    expect((await syncWith(() => Response.json({ max_heart_rate: 0 }))).kept).toMatchObject({ p_max: null })
  })

  it('stays as it was when WHOOP doesn’t answer, and never holds the days back', async () => {
    const down = await syncWith(() => new Response('', { status: 503 }))
    expect(down.kept).toBeUndefined()
    expect(down.calls.some((c) => c.fn === 'whoop_put_health')).toBe(true)
    // a database from before it
    const old = await syncWith(() => Response.json({ max_heart_rate: 193 }), true)
    expect(old.status).toBe(200)
    expect(old.calls.at(-1)!.fn).toBe('whoop_put_health')
  })
})

describe('disconnect', () => {
  it('revokes at WHOOP, then forgets everything, reached or not', async () => {
    const { db, calls } = fakeDb({ whoop_tokens: [good] })
    const { fetchImpl, calls: asked } = whoopWith([], [], [])
    expect(await (await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: fetchImpl, now })).json()).toEqual({ connected: false, whoop: 'removed' })
    expect(asked[0]!.init.method).toBe('DELETE')
    expect(calls.at(-1)).toEqual({ fn: 'whoop_unlink', args: { p_user: 'user-will' } })
    const down = fakeDb({ whoop_tokens: [good] })
    expect(await (await handle(post({ op: 'disconnect' }), { app, db: down.db, urls, fetch: fakeWhoop(() => new Response('', { status: 500 })).fetchImpl, now })).json()).toEqual({ connected: false, whoop: 'not-reached' })
    expect(down.calls.at(-1)!.fn).toBe('whoop_unlink')
  })
})

describe('webhook', () => {
  const hook = async (body: unknown, over: { at?: string; sign?: string } = {}) => {
    const text = JSON.stringify(body)
    const at = over.at ?? String(NOW)
    return new Request('https://fn.test/whoop-oauth/webhook', { method: 'POST', body: text, headers: { 'x-whoop-signature-timestamp': at, 'x-whoop-signature': over.sign ?? (await signatureOf(at, text, app.clientSecret)) } })
  }
  const changed = { user_id: 456, id: 'sleep-1', type: 'recovery.updated', trace_id: 't' }

  it('signs as WHOOP does: base64 HMAC-SHA256 of the timestamp, then the body', async () => {
    // worked out with openssl: printf '1761480000000{"a":1}' | openssl dgst -sha256 -hmac the-secret -binary | base64
    expect(await signatureOf('1761480000000', '{"a":1}', 'the-secret')).toBe('YtNQ/nsbCpP+8Cm67FxU9xIpSwGKThfjmVhuA2ACbx8=')
  })

  it('reads the member’s last few days, after the answer', async () => {
    const { db, calls } = fakeDb({ whoop_user_of: 'user-will', whoop_tokens: [good] })
    let work: Promise<unknown> | null = null
    const res = await handle(await hook(changed), { app, db, urls, fetch: whoopWith([recovery], [night()], [cycle]).fetchImpl, now, defer: (p) => (work = p) })
    expect(res.status).toBe(200)
    await work
    expect(calls.at(-1)!.args).toMatchObject({ p_user: 'user-will', p_from: '2026-12-17' })
  })

  it('refuses one not signed by WHOOP, or sent again later', async () => {
    const { db, calls } = fakeDb({ whoop_user_of: 'user-will' })
    expect((await handle(await hook(changed, { sign: 'bm9wZQ==' }), { app, db, urls, now })).status).toBe(401)
    expect((await handle(await hook(changed, { at: String(NOW - 6 * 60_000) }), { app, db, urls, now })).status).toBe(401)
    expect(calls).toEqual([])
  })

  it('reads nothing for a workout, or a member nobody here is', async () => {
    const { fetchImpl, calls: asked } = whoopWith([], [], [])
    expect((await handle(await hook({ ...changed, type: 'workout.updated' }), { app, db: fakeDb({ whoop_user_of: 'user-will' }).db, urls, fetch: fetchImpl, now })).status).toBe(200)
    expect((await handle(await hook(changed), { app, db: fakeDb({ whoop_user_of: null }).db, urls, fetch: fetchImpl, now })).status).toBe(200)
    expect(asked).toEqual([])
  })
})

describe('healthDays', () => {
  it('puts the night, its recovery and the day’s strain on the morning it ended, by the rider’s clock', () => {
    expect(healthDays([recovery], [night()], [cycle])).toEqual([
      { day: '2026-12-20', recovery: 44, hrv: 61.8, restingHr: 52, sleepSpo2Avg: 95.7, sleepS: 25_800, lightS: 14_400, deepS: 5_400, remS: 6_000, awakeS: 1_800, sleepScore: 88, sleepBreathsAvg: 16.1, strain: 5.3 },
    ])
    // the same moment is the next day in Auckland
    expect(healthDays([], [night({ timezone_offset: '+13:00' })], [])[0]!.day).toBe('2026-12-21')
  })

  it('leaves out naps, what isn’t scored yet, and numbers that can’t be', () => {
    expect(healthDays([], [night({ nap: true })], [])).toEqual([])
    expect(healthDays([{ ...recovery, score_state: 'PENDING_SCORE' }], [night({ score_state: 'PENDING_SCORE' })], [])).toEqual([])
    const odd = healthDays([{ ...recovery, score: { ...recovery.score, hrv_rmssd_milli: 0, resting_heart_rate: null } }], [night()], [])[0]!
    expect(odd).not.toHaveProperty('hrv')
    expect(odd).not.toHaveProperty('restingHr')
    expect(odd.recovery).toBe(44)
  })

  it('keeps the sleep with the recovery when a night came in two', () => {
    const early = night({ id: 'sleep-0', end: '2026-12-20T07:00:00.000Z' })
    for (const order of [[early, night()], [night(), early]]) {
      const days = healthDays([recovery], order, [])
      expect(days).toHaveLength(1)
      expect(days[0]!.recovery).toBe(44)
    }
  })
})
