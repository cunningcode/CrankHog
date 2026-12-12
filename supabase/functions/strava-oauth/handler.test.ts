import { describe, expect, it } from 'vitest'
import { handle, type StravaUrls } from './handler'

const app = { clientId: '283634', clientSecret: 'the-secret' }
const urls: StravaUrls = { token: 'https://strava.test/oauth/token', revoke: 'https://strava.test/oauth/revoke' }

interface Call {
  url: string
  init: RequestInit
}

function fakeStrava(reply: (call: Call) => Response) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const call = { url, init }
    calls.push(call)
    return reply(call)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

const post = (body: unknown) => new Request('https://fn.test/strava-oauth', { method: 'POST', body: JSON.stringify(body) })

const tokenAnswer = () =>
  Response.json({
    token_type: 'Bearer',
    access_token: 'a1',
    refresh_token: 'r1',
    expires_at: 1_800_000_000,
    athlete: { id: 42, firstname: 'Ray', lastname: 'F', city: 'La Quinta', profile: 'https://pic' },
  })

describe('strava-oauth', () => {
  it('swaps a code for tokens with the app secret, and hands back only what the Mac keeps', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(post({ op: 'exchange', code: 'c0de' }), app, urls, s.fetchImpl)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ access_token: 'a1', refresh_token: 'r1', expires_at: 1_800_000_000, athlete: { id: 42, firstname: 'Ray', lastname: 'F' } })
    expect(s.calls[0]!.url).toBe(urls.token)
    expect(JSON.parse(String(s.calls[0]!.init.body))).toEqual({ client_id: '283634', client_secret: 'the-secret', grant_type: 'authorization_code', code: 'c0de' })
  })

  it('refreshes a token', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(post({ op: 'refresh', refreshToken: 'r0' }), app, urls, s.fetchImpl)
    expect(res.status).toBe(200)
    expect(JSON.parse(String(s.calls[0]!.init.body))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'r0', client_secret: 'the-secret' })
  })

  it('revokes with Basic auth, as Strava asks', async () => {
    const s = fakeStrava(() => new Response(null, { status: 200 }))
    const res = await handle(post({ op: 'revoke', token: 'r1' }), app, urls, s.fetchImpl)
    expect(res.status).toBe(200)
    expect(s.calls[0]!.url).toBe(urls.revoke)
    expect((s.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Basic ${btoa('283634:the-secret')}`)
    expect(String(s.calls[0]!.init.body)).toBe('token=r1')
  })

  it("passes Strava's refusal through with its status, so the app knows a refused refresh from a busy Strava", async () => {
    const refused = fakeStrava(() => Response.json({ message: 'Bad Request', errors: [{ resource: 'RefreshToken', code: 'invalid' }] }, { status: 400 }))
    const res = await handle(post({ op: 'refresh', refreshToken: 'old' }), app, urls, refused.fetchImpl)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: 'Bad Request', errors: [{ resource: 'RefreshToken', code: 'invalid' }] })

    const busy = fakeStrava(() => Response.json({ message: 'Rate Limit Exceeded' }, { status: 429, headers: { 'retry-after': '60' } }))
    const r2 = await handle(post({ op: 'exchange', code: 'c' }), app, urls, busy.fetchImpl)
    expect(r2.status).toBe(429)
    expect(r2.headers.get('retry-after')).toBe('60')
  })

  it('refuses anything else before Strava sees it', async () => {
    const s = fakeStrava(tokenAnswer)
    const get = new Request('https://fn.test/strava-oauth')
    expect((await handle(get, app, urls, s.fetchImpl)).status).toBe(405)
    expect((await handle(post({ op: 'exchange' }), app, urls, s.fetchImpl)).status).toBe(400)
    expect((await handle(post({ op: 'exchange', code: 'a b' }), app, urls, s.fetchImpl)).status).toBe(400)
    expect((await handle(post({ op: 'deauthorize', token: 'x' }), app, urls, s.fetchImpl)).status).toBe(400)
    expect((await handle(new Request('https://fn.test', { method: 'POST', body: 'x'.repeat(5000) }), app, urls, s.fetchImpl)).status).toBe(413)
    expect(s.calls).toHaveLength(0)
  })

  it('says so when the secret was never set', async () => {
    const s = fakeStrava(tokenAnswer)
    const res = await handle(post({ op: 'exchange', code: 'c' }), null, urls, s.fetchImpl)
    expect(res.status).toBe(503)
    expect(s.calls).toHaveLength(0)
  })

  it('answers 502 when Strava is unreachable', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect((await handle(post({ op: 'exchange', code: 'c' }), app, urls, fetchImpl)).status).toBe(502)
  })
})
