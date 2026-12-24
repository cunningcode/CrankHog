import { describe, expect, it, vi } from 'vitest'
import { clientOf, handle, metadata, sha256Hex, type Db, type Deps, type Tools } from './handler'

const BASE = 'https://p.supabase.test/functions/v1/claude'
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'v'.repeat(50)
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const challengeOf = async (v: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))))

const tools = (): Tools => ({
  version: '9.9.9',
  instructions: 'Read first.',
  list: (changes) => (changes ? [{ name: 'get_training' }, { name: 'make_changes' }] : [{ name: 'get_training' }]),
  isZone: (z): z is string => z === 'America/New_York',
  call: vi.fn(async () => ({ text: 'done', isError: false })),
})

function setup(answers: Record<string, unknown> = {}, over: Partial<Deps> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers[fn]
      if (a instanceof Error) throw a
      return (a ?? null) as T
    },
    user: async (jwt) => (jwt === 'jwt-will' ? 'user-will' : null),
  }
  const deps: Deps = { db, tools: tools(), base: BASE, app: 'https://app.test/CrankHog/', now: () => Date.UTC(2026, 11, 22), ...over }
  return { calls, deps, go: (path: string, init: RequestInit = {}) => handle(new Request(`https://edge.internal/claude${path}`, init), deps) }
}

const authorize = async (over: Record<string, string> = {}) =>
  `/authorize?${new URLSearchParams({ response_type: 'code', client_id: 'claude', redirect_uri: CALLBACK, state: 'st4te', code_challenge: await challengeOf(VERIFIER), code_challenge_method: 'S256', resource: `${BASE}/mcp`, ...over }).toString()}`

describe('finding the sign-in', () => {
  it('answers a call without a token with where to look, at an address this function serves', async () => {
    const { go } = setup()
    const res = await go('/mcp', { method: 'POST', body: '{}' })
    expect(res.status).toBe(401)
    const at = /resource_metadata="([^"]+)"/.exec(res.headers.get('www-authenticate')!)![1]!
    expect(at.startsWith(`${BASE}/`)).toBe(true)
    const resource = (await (await go(at.slice(BASE.length))).json()) as { resource: string; authorization_servers: string[] }
    expect(resource).toMatchObject({ resource: `${BASE}/mcp`, authorization_servers: [BASE] })
    for (const doc of ['oauth-authorization-server', 'openid-configuration']) expect(await (await go(`/.well-known/${doc}`)).json()).toMatchObject({ issuer: BASE, token_endpoint: `${BASE}/token`, code_challenge_methods_supported: ['S256'] })
  })

  it('can name another address as the issuer', async () => {
    const { go, deps } = setup({}, { issuer: 'https://crankhog.test' })
    expect(await (await go('/.well-known/oauth-protected-resource')).json()).toMatchObject({ authorization_servers: ['https://crankhog.test'] })
    expect(metadata(deps)).toMatchObject({ issuer: 'https://crankhog.test', authorization_endpoint: `${BASE}/authorize` })
  })
})

describe('only Claude', () => {
  it('knows Claude’s own callback and Claude Code’s on this computer, and nobody else’s', () => {
    expect([CALLBACK, 'https://claude.com/api/mcp/auth_callback'].map(clientOf)).toEqual(['claude', 'claude'])
    expect(['http://localhost:3118/callback', 'http://127.0.0.1/callback'].map(clientOf)).toEqual(['claude-code', 'claude-code'])
    for (const bad of ['https://claude.ai.evil.test/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback?x=1', 'http://localhost:3118/callback/../x', 'http://localhost.evil.test/callback', 'https://evil.test/callback', 'http://localhost@evil.test/callback', null]) expect(clientOf(bad)).toBeNull()
  })

  it('registers Claude and refuses anyone else', async () => {
    const { go, calls } = setup()
    const reg = (redirect_uris: unknown) => go('/register', { method: 'POST', body: JSON.stringify({ redirect_uris }) })
    expect(await (await reg([CALLBACK])).json()).toMatchObject({ client_id: 'claude', token_endpoint_auth_method: 'none' })
    expect((await reg([CALLBACK, 'https://evil.test/cb'])).status).toBe(400)
    expect((await reg([])).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('never sends the browser anywhere for a sign-in that isn’t Claude’s, or isn’t protected', async () => {
    const { go } = setup()
    const wrong: Record<string, string>[] = [{ redirect_uri: 'https://evil.test/cb' }, { client_id: 'other' }, { code_challenge_method: 'plain' }, { code_challenge: 'short' }, { response_type: 'token' }, { resource: 'https://other.test/mcp' }]
    for (const over of wrong) {
      const res = await go(await authorize(over))
      expect([res.status, res.headers.get('location')]).toEqual([400, null])
    }
  })
})

/** Goes through /authorize as a browser does, and gives what the web app carries. */
async function asked(go: ReturnType<typeof setup>['go'], over: Record<string, string> = {}) {
  const to = (await go(await authorize(over))).headers.get('location')!
  return /^https:\/\/app\.test\/CrankHog\/#\/settings\?tab=connections&claude=([A-Za-z0-9_-]+)$/.exec(to)![1]!
}
const approve = (go: ReturnType<typeof setup>['go'], body: Record<string, unknown>, jwt: string | null = 'jwt-will') => go('', { method: 'POST', body: JSON.stringify({ op: 'approve', ...body }), headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })

describe('the rider’s yes', () => {
  it('needs their session, and sends the browser back to Claude with a code only its hash is kept of', async () => {
    const { go, calls } = setup()
    const a = await asked(go)
    expect((await approve(go, { asked: a, changes: true }, null)).status).toBe(401)
    expect(calls).toEqual([])
    const { url } = (await (await approve(go, { asked: a, changes: true, zone: 'America/New_York' })).json()) as { url: string }
    const back = new URL(url)
    expect(`${back.origin}${back.pathname}`).toBe(CALLBACK)
    expect(back.searchParams.get('state')).toBe('st4te')
    expect(back.searchParams.get('iss')).toBe(BASE)
    expect(calls).toEqual([{ fn: 'claude_approve', args: { p_user: 'user-will', p_code_hash: await sha256Hex(back.searchParams.get('code')!), p_client: 'claude', p_redirect: CALLBACK, p_challenge: await challengeOf(VERIFIER), p_changes: true, p_zone: 'America/New_York' } }])
  })

  it('checks again what the address carried: one changed to somewhere else is refused', async () => {
    const { go, calls } = setup()
    const evil = b64url(new TextEncoder().encode(JSON.stringify({ redirect: 'https://evil.test/cb', state: '', challenge: await challengeOf(VERIFIER) })))
    expect((await approve(go, { asked: evil })).status).toBe(400)
    expect((await approve(go, { asked: '%%%' })).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('takes reading only for an answer that didn’t say, and a zone it doesn’t know for UTC', async () => {
    const { go, calls } = setup()
    await approve(go, { asked: await asked(go), zone: 'Mars/Olympus' })
    expect(calls[0]!.args).toMatchObject({ p_changes: false, p_zone: 'UTC' })
  })
})

describe('tokens', () => {
  const yes = async () => [{ user_id: 'user-will', client: 'claude', redirect_uri: CALLBACK, challenge: await challengeOf(VERIFIER) }]
  const post = (go: ReturnType<typeof setup>['go'], f: Record<string, string>) => go('/token', { method: 'POST', body: new URLSearchParams(f).toString() })
  const good = { grant_type: 'authorization_code', code: 'c0de', redirect_uri: CALLBACK, client_id: 'claude', code_verifier: VERIFIER }

  it('swaps a code for tokens, keeping only their hashes', async () => {
    const { go, calls } = setup({ claude_redeem: await yes() })
    const res = await post(go, good)
    const t = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number }
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(calls[0]).toEqual({ fn: 'claude_redeem', args: { p_code_hash: await sha256Hex('c0de') } })
    expect(calls[1]).toEqual({ fn: 'claude_link', args: { p_user: 'user-will', p_client: 'claude', p_access_hash: await sha256Hex(t.access_token), p_access_expires: '2026-12-22T01:00:00.000Z', p_refresh_hash: await sha256Hex(t.refresh_token) } })
    expect(JSON.stringify(calls)).not.toContain(t.access_token)
  })

  it('refuses a code without the verifier it was asked with, sent from elsewhere, or used up', async () => {
    for (const over of [{ code_verifier: 'w'.repeat(50) }, { code_verifier: '' }, { redirect_uri: 'http://localhost:1/callback' }]) {
      const { go, calls } = setup({ claude_redeem: await yes() })
      expect(await (await post(go, { ...good, ...over })).json()).toEqual({ error: 'invalid_grant' })
      expect(calls.map((c) => c.fn)).toEqual(['claude_redeem'])
    }
    expect((await post(setup({ claude_redeem: [] }).go, good)).status).toBe(400)
  })

  it('refreshes, says invalid_grant for a token that’s no good, and not when the database is down', async () => {
    const f = { grant_type: 'refresh_token', refresh_token: 'r1' }
    expect(await (await post(setup({ claude_refresh: true }).go, f)).json()).toMatchObject({ token_type: 'Bearer', expires_in: 3600 })
    expect(await (await post(setup({ claude_refresh: false }).go, f)).json()).toEqual({ error: 'invalid_grant' })
    expect((await post(setup({ claude_refresh: new Error('down') }).go, f)).status).toBe(503)
  })
})

describe('the MCP server', () => {
  const rider = (o: Record<string, unknown> = {}) => ({ claude_use: [{ user_id: 'user-will', changes: true, zone: 'America/New_York', over: false, ...o }] })
  const say = async (s: ReturnType<typeof setup>, method: string, params?: unknown, id: number | null = 1) => {
    const res = await s.go('/mcp', { method: 'POST', headers: { authorization: 'Bearer t0k' }, body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, ...(params ? { params } : {}) }) })
    return { status: res.status, body: res.status === 202 ? null : ((await res.json()) as { result?: Record<string, unknown>; error?: { code: number } }) }
  }

  it('starts up, naming a protocol version both know', async () => {
    const s = setup(rider())
    expect((await say(s, 'initialize', { protocolVersion: '2025-06-18' })).body!.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'crankhog', version: '9.9.9' }, instructions: 'Read first.' })
    expect((await say(s, 'initialize', { protocolVersion: '2099-01-01' })).body!.result).toMatchObject({ protocolVersion: '2025-11-25' })
    expect((await say(s, 'notifications/initialized', undefined, null)).status).toBe(202)
    expect((await say(s, 'resources/list')).body!.error!.code).toBe(-32601)
    expect((await s.go('/mcp', { method: 'GET' })).status).toBe(405)
  })

  it('offers and runs tools as the rider allows, for the rider the token is', async () => {
    const s = setup(rider({ changes: false }))
    expect((await say(s, 'tools/list')).body!.result).toEqual({ tools: [{ name: 'get_training' }] })
    expect((await say(s, 'tools/call', { name: 'get_calendar', arguments: { from: 'x' } })).body!.result).toEqual({ content: [{ type: 'text', text: 'done' }], isError: false })
    expect(s.deps.tools.call).toHaveBeenCalledWith({ user: 'user-will', changes: false, zone: 'America/New_York' }, 'get_calendar', { from: 'x' })
    expect(s.calls[0]!.args).toMatchObject({ p_access_hash: await sha256Hex('t0k') })
  })

  it('says in words what went wrong: the day’s calls used up, too long an answer, a failure', async () => {
    const over = setup(rider({ over: true }))
    expect((await say(over, 'tools/call', { name: 'get_training' })).body!.result).toMatchObject({ isError: true })
    expect(over.deps.tools.call).not.toHaveBeenCalled()
    const long = setup(rider())
    vi.mocked(long.deps.tools.call).mockResolvedValue({ text: 'x'.repeat(200_000), isError: false })
    expect(JSON.stringify((await say(long, 'tools/call', { name: 'get_calendar' })).body)).toMatch(/Ask for fewer days/)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const broken = setup(rider())
    vi.mocked(broken.deps.tools.call).mockRejectedValue(new Error('secret detail'))
    expect(JSON.stringify((await say(broken, 'tools/call', { name: 'get_calendar' })).body)).not.toMatch(/secret detail/)
    expect(JSON.stringify(quiet.mock.calls)).not.toMatch(/secret detail/)
    quiet.mockRestore()
  })

  it('refuses a token that’s run out or been cut off, so Claude signs in again', async () => {
    const res = await setup({ claude_use: [] }).go('/mcp', { method: 'POST', headers: { authorization: 'Bearer old' }, body: '{}' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })
})
