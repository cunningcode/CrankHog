import { describe, expect, it } from 'vitest'
import { handle, SCOPES, sha256Hex, type Db, type IntervalsUrls } from './handler'

const app = { clientId: '77', clientSecret: 'the-secret', callbackUrl: 'https://fn.test/intervals-oauth/callback', doneUrl: 'https://crankhog.test/intervals/' }
const urls: IntervalsUrls = { authorize: 'https://icu.test/oauth/authorize', token: 'https://icu.test/api/oauth/token', api: 'https://icu.test/api/v1' }
const STATE = 'a'.repeat(32)

function fakeIcu(reply: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return reply(url, init)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

function fakeDb(answers: Record<string, unknown> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      return (answers[fn] ?? null) as T
    },
    user: async (jwt) => (jwt === 'jwt-will' ? 'user-will' : null),
  }
  return { db, calls }
}

const post = (body: unknown, jwt: string | null = 'jwt-will') => new Request('https://fn.test/intervals-oauth', { method: 'POST', body: JSON.stringify(body), headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })
const none = fakeIcu(() => new Response('', { status: 500 }))

describe('signing in', () => {
  it('needs a signed-in rider, and a server that’s set up', async () => {
    const { db } = fakeDb()
    expect((await handle(post({ op: 'start' }, null), { app, db })).status).toBe(401)
    expect((await handle(post({ op: 'start' }), { app: null, db })).status).toBe(503)
    expect((await handle(post({ op: 'start' }), { app, db: fakeDb({ intervals_begin: 'too-many' }).db })).status).toBe(429)
  })

  it('answers with intervals.icu’s page, asking only to read activities and keep the calendar', async () => {
    const { db, calls } = fakeDb({ intervals_begin: 'ok' })
    const { url } = (await (await handle(post({ op: 'start' }), { app, db, urls })).json()) as { url: string }
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ client_id: '77', redirect_uri: app.callbackUrl, scope: SCOPES, state: calls[0]!.args.p_state })
    expect(SCOPES).toBe('ACTIVITY:READ,CALENDAR:WRITE')
    expect(url).not.toContain('the-secret')
  })

  it('parks the token and hands the browser a claim, never the token or a name', async () => {
    const { db, calls } = fakeDb({ intervals_take: true })
    const { fetchImpl, calls: asked } = fakeIcu(() => Response.json({ token_type: 'Bearer', access_token: 'tok-1', scope: SCOPES, athlete: { id: 'i42', name: 'Will C' } }))
    const res = await handle(new Request(`https://fn.test/intervals-oauth/callback?state=${STATE}&code=c0de`), { app, db, urls, fetch: fetchImpl })
    const [, claim] = /^https:\/\/crankhog\.test\/intervals\/\?finish=1#claim=([A-Z2-9]{10})$/.exec(res.headers.get('location')!)!
    expect(calls.at(-1)).toEqual({ fn: 'intervals_park', args: { p_state: STATE, p_athlete: 'i42', p_claim_hash: await sha256Hex(claim!), p_token: 'tok-1' } })
    expect(JSON.stringify(calls)).not.toContain('Will C')
    expect(Object.fromEntries(new URLSearchParams(asked[0]!.init.body as string))).toEqual({ client_id: '77', client_secret: 'the-secret', code: 'c0de' })
  })

  it('says what went wrong at the callback', async () => {
    const where = async (q: string, take: boolean) => (await handle(new Request(`https://fn.test/intervals-oauth/callback?${q}`), { app, db: fakeDb({ intervals_take: take }).db, urls, fetch: none.fetchImpl })).headers.get('location')
    expect(await where(`state=${STATE}&code=x`, false)).toContain('error=expired')
    expect(await where('state=short&code=x', true)).toContain('error=expired')
    expect(await where(`state=${STATE}&error=access_denied`, true)).toContain('error=declined')
    expect(await where(`state=${STATE}&code=x`, true)).toContain('error=intervals')
  })

  it('finishes with the claim’s hash, and says why it won’t', async () => {
    const go = async (answer: string) => handle(post({ op: 'finish', claim: 'abcde-fghjk' }), { app, db: fakeDb({ intervals_finish: answer }).db })
    expect(await (await go('ok')).json()).toEqual({ connected: true })
    expect([(await go('taken')).status, (await go('mismatch')).status, (await go('expired')).status]).toEqual([409, 403, 410])
  })

  it('disconnects at both ends, and here whatever intervals.icu says', async () => {
    const { db, calls } = fakeDb({ intervals_token: 'tok-1' })
    const { fetchImpl, calls: asked } = fakeIcu(() => new Response(null, { status: 204 }))
    expect(await (await handle(post({ op: 'disconnect' }), { app, db, urls, fetch: fetchImpl })).json()).toEqual({ connected: false, intervals: 'removed' })
    expect(asked[0]).toMatchObject({ url: 'https://icu.test/api/v1/disconnect-app', init: { method: 'DELETE' } })
    expect(calls.at(-1)!.fn).toBe('intervals_unlink')
    const b = fakeDb({ intervals_token: 'tok-1' })
    expect(await (await handle(post({ op: 'disconnect' }), { app, db: b.db, urls, fetch: none.fetchImpl })).json()).toMatchObject({ intervals: 'not-reached' })
    expect(b.calls.at(-1)!.fn).toBe('intervals_unlink')
  })
})

describe('reading', () => {
  it('passes on a range of activities trimmed to what CrankHog reads, with where each came from', async () => {
    const { db } = fakeDb({ intervals_token: 'tok-1' })
    const { fetchImpl, calls } = fakeIcu(() => Response.json([{ id: 'i1', name: 'Run', source: 'UPLOAD', moving_time: 60, start_date_local: '2026-12-01T07:00:00', icu_athlete_id: 'secret', feel: 3 }, { id: 's1', source: 'STRAVA', start_date_local: '2026-12-01T07:00:00' }]))
    const res = await handle(post({ op: 'activities', oldest: '2026-11-01', newest: '2026-12-01' }), { app, db, urls, fetch: fetchImpl })
    expect(await res.json()).toEqual({ rows: [{ id: 'i1', start_date_local: '2026-12-01T07:00:00', name: 'Run', moving_time: 60, source: 'UPLOAD' }, { id: 's1', start_date_local: '2026-12-01T07:00:00', source: 'STRAVA' }] })
    expect(calls[0]!.url).toBe('https://icu.test/api/v1/athlete/0/activities?oldest=2026-11-01&newest=2026-12-01')
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer tok-1')
  })

  it('refuses a range that’s too long, backwards or not dates, without asking', async () => {
    const { db } = fakeDb({ intervals_token: 'tok-1' })
    const { fetchImpl, calls } = fakeIcu(() => Response.json([]))
    for (const [oldest, newest] of [['2026-01-01', '2026-12-01'], ['2026-12-02', '2026-12-01'], ['x', '2026-12-01']]) expect((await handle(post({ op: 'activities', oldest, newest }), { app, db, urls, fetch: fetchImpl })).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('marks the link when intervals.icu refuses the token, and says to connect again', async () => {
    const { db, calls } = fakeDb({ intervals_token: 'tok-1' })
    const res = await handle(post({ op: 'planned', oldest: '2026-12-01', newest: '2026-12-02' }), { app, db, urls, fetch: fakeIcu(() => new Response('', { status: 401 })).fetchImpl })
    expect(res.status).toBe(409)
    expect(calls.at(-1)).toEqual({ fn: 'intervals_refused', args: { p_user: 'user-will', p_token: 'tok-1' } })
  })
})

describe('planned sessions', () => {
  const workout = { category: 'WORKOUT', start_date_local: '2026-12-22T00:00:00', type: 'Run', name: 'Easy', description: '- 40m Z2', external_id: 'freegaz-plan-e1', moving_time: 2400 }

  it('writes over a session only when CrankHog put it there; otherwise it goes in as a new one', async () => {
    const { db } = fakeDb({ intervals_token: 'tok-1' })
    const go = async (there: Response) => {
      const { fetchImpl, calls } = fakeIcu((_u, init) => (init.method === 'POST' ? Response.json({ id: 9 }) : init.method === 'PUT' ? Response.json({ id: 5 }) : there))
      const res = await handle(post({ op: 'putWorkout', eventId: '5', workout }), { app, db, urls, fetch: fetchImpl })
      const sent = calls.find((c) => c.init.method === 'POST' || c.init.method === 'PUT')
      if (sent) expect(JSON.parse(sent.init.body as string)).toEqual(workout)
      return [res.status, sent?.init.method, ((await res.json()) as { eventId?: string }).eventId]
    }
    expect(await go(Response.json({ id: 5, external_id: 'freegaz-plan-e1' }))).toEqual([200, 'PUT', '5'])
    // deleted there since
    expect(await go(new Response('', { status: 404 }))).toEqual([200, 'POST', '9'])
    // the rider's own, or their coach's
    expect(await go(Response.json({ id: 5, external_id: null }))).toEqual([200, 'POST', '9'])
    // no telling whose it is: nothing is written
    expect((await go(new Response('', { status: 500 }))).slice(0, 2)).toEqual([502, undefined])
  })

  it('writes only sessions with CrankHog’s mark', async () => {
    const { db } = fakeDb({ intervals_token: 'tok-1' })
    const { fetchImpl, calls } = fakeIcu(() => Response.json({ id: 9 }))
    expect((await handle(post({ op: 'putWorkout', workout: { ...workout, external_id: 'theirs' } }), { app, db, urls, fetch: fetchImpl })).status).toBe(400)
    expect((await handle(post({ op: 'putWorkout', eventId: '../x', workout }), { app, db, urls, fetch: fetchImpl })).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('removes only one CrankHog put there; one already gone counts as done', async () => {
    const { db } = fakeDb({ intervals_token: 'tok-1' })
    const go = async (there: Response) => {
      const icu = fakeIcu((_u, init) => (init.method === 'DELETE' ? new Response(null, { status: 200 }) : there))
      const res = await handle(post({ op: 'deleteWorkout', eventId: '5' }), { app, db, urls, fetch: icu.fetchImpl })
      return [res.status, icu.calls.some((c) => c.init.method === 'DELETE')]
    }
    expect(await go(Response.json({ id: 5, external_id: 'freegaz-plan-e1' }))).toEqual([200, true])
    expect(await go(Response.json({ id: 5, external_id: null }))).toEqual([403, false])
    expect(await go(new Response('', { status: 404 }))).toEqual([200, false])
  })
})
