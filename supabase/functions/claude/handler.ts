// CrankHog for Claude on the web and phone: a remote MCP server a rider adds to
// Claude once, by its address (…/functions/v1/claude/mcp), and signs in to with
// their CrankHog account. Then any Claude of theirs, at claude.ai, on their
// phone or in Claude Code, can read their training and, if they allow it,
// change it. The Mac app's own add-on (src/main/mcp) is separate and unchanged.
//
// - POST /mcp is the server: MCP over streamable HTTP, one JSON answer a
//   request and no session kept. The tools are the app's own, run against the
//   rider's synced records (runner.ts, src/renderer/src/mcp/hosted.ts).
// - Signing in is OAuth 2.1 as Claude does it: the metadata under /.well-known/,
//   /register, /authorize and /token. /authorize only sends the browser on to
//   CrankHog's web app, where the rider, signed in there, sees what's asked and
//   says yes: POST { op: 'approve' } with their CrankHog session, which answers
//   with where to send the browser back to.
//
// Only Claude can be signed in: the one place a code is ever sent is Claude's
// own callback, or this computer's for Claude Code (`clientOf`). So a client is
// never looked up, and registering keeps nothing. What Claude gets are random
// tokens that open /mcp and nothing else, never a CrankHog session
// (supabase/migrations/*_claude.sql says why); only their hashes are kept.
//
// Plain web APIs only (Request, Response, crypto), so the tests run it under
// Node; index.ts serves it on Supabase's Deno runtime.

export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

export interface ToolAnswer {
  text: string
  isError: boolean
}

/** CrankHog's tools (runner.ts). */
export interface Tools {
  version: string
  instructions: string
  list(changes: boolean): unknown[]
  isZone(zone: unknown): zone is string
  call(rider: { user: string; changes: boolean; zone: string }, name: string, args: unknown): Promise<ToolAnswer>
}

export interface Deps {
  db: Db
  tools: Tools
  /** This function's address: "https://<project>.supabase.co/functions/v1/claude". */
  base: string
  /** Who signs riders in, when not `base`: an address whose /.well-known/oauth-authorization-server is a copy of this one's. */
  issuer?: string
  /** CrankHog's web app, where the rider says yes. */
  app: string
  now?: () => number
}

/** What a client is told its id is. There's only the one: see above. */
export const CLIENT_ID = 'claude'
const ACCESS_S = 3600
const DAILY_CALLS = 1000
/** A whole training plan is the most anyone sends. */
const MAX_BODY = 1_000_000
/** Claude takes about 150,000 characters from a tool. */
const MAX_ANSWER = 140_000
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26']

type Rec = Record<string, unknown>

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '').replace(/^.*?\/claude(?=\/|$)/, '')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path === '/mcp') return mcp(req, deps)
  if (req.method === 'GET') {
    if (path.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: `${deps.base}/mcp`, resource_name: 'CrankHog', authorization_servers: [issuer(deps)], bearer_methods_supported: ['header'] })
    if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration') return json(200, metadata(deps))
    if (path === '/jwks') return json(200, { keys: [] })
    if (path === '/authorize') return authorize(req, deps)
    return json(404, { message: 'Not found' })
  }
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  if (path === '/register') return register(req)
  if (path === '/token') return token(req, deps)
  if (path === '') return approve(req, deps)
  return json(404, { message: 'Not found' })
}

// Signing in -------------------------------------------------------------------------------------

const issuer = (deps: Deps) => deps.issuer ?? deps.base

/** RFC 8414's metadata, with what OpenID Connect's discovery wants of the same document: a client looks for either. */
export const metadata = (deps: Deps): Rec => ({
  issuer: issuer(deps),
  authorization_endpoint: `${deps.base}/authorize`,
  token_endpoint: `${deps.base}/token`,
  registration_endpoint: `${deps.base}/register`,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_methods_supported: ['none'],
  code_challenge_methods_supported: ['S256'],
  authorization_response_iss_parameter_supported: true,
  // no one is identified to Claude: there are no id tokens, and so no keys
  jwks_uri: `${deps.base}/jwks`,
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
})

/** Which Claude an address to send a code back to is, or null for anyone else's. */
export function clientOf(redirect: unknown): 'claude' | 'claude-code' | null {
  if (typeof redirect !== 'string') return null
  if (redirect === 'https://claude.ai/api/mcp/auth_callback' || redirect === 'https://claude.com/api/mcp/auth_callback') return 'claude'
  // Claude Code listens on this computer, on whatever port is free
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/callback$/.test(redirect) ? 'claude-code' : null
}

async function register(req: Request): Promise<Response> {
  const body = parse(await readCapped(req, 20_000))
  const uris = body?.redirect_uris
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((u) => clientOf(u))) return json(400, { error: 'invalid_redirect_uri', error_description: 'CrankHog only signs in Claude' })
  return json(201, { client_id: CLIENT_ID, client_name: 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] })
}

/** What Claude asked for, carried through the web app in its address and checked again when the rider says yes. */
interface Asked {
  redirect: string
  state: string
  challenge: string
}

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/

function readAsked(v: unknown): Asked | null {
  if (!isPlain(v)) return null
  const { redirect, state, challenge } = v
  if (!clientOf(redirect) || typeof state !== 'string' || state.length > 1500 || typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return null
  return { redirect: redirect as string, state, challenge }
}

function authorize(req: Request, deps: Deps): Response {
  const q = new URL(req.url).searchParams
  const asked = readAsked({ redirect: q.get('redirect_uri'), state: q.get('state') ?? '', challenge: q.get('code_challenge') })
  const resource = q.get('resource')
  // nowhere safe to send the browser back to: say so here
  if (!clientOf(q.get('redirect_uri')) || q.get('client_id') !== CLIENT_ID) return text(400, 'CrankHog only signs in Claude. Remove CrankHog in Claude’s settings and add it again.')
  if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !asked || (resource !== null && resource.replace(/\/+$/, '') !== `${deps.base}/mcp`)) return text(400, 'That sign-in isn’t one CrankHog understands. Remove CrankHog in Claude’s settings and add it again.')
  return redirect(`${deps.app.replace(/\/+$/, '')}/#/settings?tab=connections&claude=${toBase64Url(new TextEncoder().encode(JSON.stringify(asked)))}`)
}

/** The rider's yes, from the web app under their own session: answers with where to send the browser. */
async function approve(req: Request, deps: Deps): Promise<Response> {
  const jwt = bearer(req)
  const user = jwt ? await deps.db.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first' })
  const body = parse(await readCapped(req, 10_000))
  if (body?.op !== 'approve') return json(400, { message: 'Bad request' })
  const asked = readAsked(typeof body.asked === 'string' ? parse(fromBase64Url(body.asked)) : null)
  if (!asked) return json(400, { message: 'That sign-in isn’t one CrankHog understands: start again from Claude' })
  const code = secret()
  try {
    await deps.db.rpc('claude_approve', { p_user: user, p_code_hash: await sha256Hex(code), p_client: clientOf(asked.redirect), p_redirect: asked.redirect, p_challenge: asked.challenge, p_changes: body.changes === true, p_zone: deps.tools.isZone(body.zone) ? body.zone : 'UTC' })
  } catch {
    return json(502, { message: 'The database didn’t answer' })
  }
  const url = new URL(asked.redirect)
  url.searchParams.set('code', code)
  if (asked.state) url.searchParams.set('state', asked.state)
  url.searchParams.set('iss', issuer(deps))
  return json(200, { url: url.toString() })
}

async function token(req: Request, deps: Deps): Promise<Response> {
  const raw = await readCapped(req, 10_000)
  const f = new URLSearchParams(raw ?? '')
  const refused = (error: string) => json(400, { error }, NO_STORE)
  const id = f.get('client_id')
  if (id !== null && id !== CLIENT_ID) return refused('invalid_client')
  const access = secret()
  const refresh = secret()
  const expires = new Date((deps.now ?? Date.now)() + ACCESS_S * 1000).toISOString()
  try {
    if (f.get('grant_type') === 'authorization_code') {
      const code = f.get('code') ?? ''
      const yes = (await deps.db.rpc<{ user_id: string; client: string; redirect_uri: string; challenge: string }[]>('claude_redeem', { p_code_hash: await sha256Hex(code) }))?.[0]
      const verifier = f.get('code_verifier') ?? ''
      if (!yes || yes.redirect_uri !== f.get('redirect_uri') || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || toBase64Url(await sha256(verifier)) !== yes.challenge) return refused('invalid_grant')
      await deps.db.rpc('claude_link', { p_user: yes.user_id, p_client: yes.client, p_access_hash: await sha256Hex(access), p_access_expires: expires, p_refresh_hash: await sha256Hex(refresh) })
    } else if (f.get('grant_type') === 'refresh_token') {
      const had = f.get('refresh_token') ?? ''
      if (!(await deps.db.rpc<boolean>('claude_refresh', { p_refresh_hash: await sha256Hex(had), p_access_hash: await sha256Hex(access), p_access_expires: expires, p_new_refresh_hash: await sha256Hex(refresh) }))) return refused('invalid_grant')
    } else return refused('unsupported_grant_type')
  } catch {
    // not a refusal: Claude keeps what it has and tries again
    return json(503, { error: 'temporarily_unavailable' }, NO_STORE)
  }
  return json(200, { access_token: access, token_type: 'Bearer', expires_in: ACCESS_S, refresh_token: refresh }, NO_STORE)
}

// MCP --------------------------------------------------------------------------------------------

async function mcp(req: Request, deps: Deps): Promise<Response> {
  // nothing is ever sent unasked, so there's no stream to open and no session to end
  if (req.method !== 'POST') return json(405, { message: 'POST only' }, { allow: 'POST, OPTIONS' })
  const held = bearer(req)
  let rider: { user_id: string; changes: boolean; zone: string; over: boolean } | undefined
  try {
    rider = held ? (await deps.db.rpc<(typeof rider)[]>('claude_use', { p_access_hash: await sha256Hex(held), p_daily: DAILY_CALLS }))?.[0] : undefined
  } catch {
    return json(503, { message: 'The database didn’t answer' })
  }
  if (!rider) return json(401, { error: held ? 'invalid_token' : 'unauthorized' }, { 'www-authenticate': `Bearer ${held ? 'error="invalid_token", ' : ''}resource_metadata="${deps.base}/.well-known/oauth-protected-resource"` })
  const body = parse(await readCapped(req, MAX_BODY))
  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') return json(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Not a request CrankHog understands' } })
  const { id, method } = body
  // a notification ("initialized", "cancelled"): heard, and there's nothing to say
  if (id === undefined || id === null) return new Response(null, { status: 202, headers: CORS })
  const reply = (result: unknown) => json(200, { jsonrpc: '2.0', id, result })
  const error = (code: number, message: string) => json(200, { jsonrpc: '2.0', id, error: { code, message } })
  const params = isPlain(body.params) ? body.params : {}
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: PROTOCOLS.includes(params.protocolVersion as string) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'crankhog', title: 'CrankHog', version: deps.tools.version },
        instructions: deps.tools.instructions,
      })
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: deps.tools.list(rider.changes) })
    case 'tools/call': {
      if (typeof params.name !== 'string') return error(-32602, 'Which tool?')
      const said = (a: ToolAnswer) => reply({ content: [{ type: 'text', text: a.text }], isError: a.isError })
      if (rider.over) return said({ text: 'That’s all the calls CrankHog takes from Claude in a day. It starts again at midnight UTC.', isError: true })
      try {
        const a = await deps.tools.call({ user: rider.user_id, changes: rider.changes, zone: rider.zone }, params.name, params.arguments ?? {})
        return said(a.text.length > MAX_ANSWER ? { text: 'That’s more than Claude can take at once. Ask for fewer days, or leave the steps out.', isError: true } : a)
      } catch (e) {
        // the kind of failure alone: never what was asked, or about whom
        console.error('[claude] a tool failed', params.name, e instanceof Error ? e.name : '')
        return said({ text: 'CrankHog couldn’t do that just now. Try again in a minute.', isError: true })
      }
    }
    default:
      return error(-32601, `CrankHog has no ${method}`)
  }
}

// Bits ----------------------------------------------------------------------------------------------

const isPlain = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)

function parse(text: string | null): Rec | null {
  try {
    const v = JSON.parse(text ?? '') as unknown
    return isPlain(v) ? v : null
  } catch {
    return null
  }
}

const bearer = (req: Request) => /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? null

const NO_STORE = { 'cache-control': 'no-store' }

/** Open to any origin: a token or the rider's session is the key, and no cookie is involved. */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, accept, mcp-protocol-version, mcp-session-id',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-expose-headers': 'www-authenticate',
  'access-control-max-age': '86400',
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS, ...headers } })
const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS } })
const redirect = (location: string) => new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } })

/** The request's body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  const length = Number(req.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > max) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const decoder = new TextDecoder()
  let out = ''
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out + decoder.decode()
    n += value.byteLength
    if (n > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    out += decoder.decode(value, { stream: true })
  }
}

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function fromBase64Url(s: string): string | null {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))
  } catch {
    return null
  }
}

/** 256 random bits: a code or a token. */
const secret = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
export const sha256Hex = async (s: string) => [...(await sha256(s))].map((x) => x.toString(16).padStart(2, '0')).join('')
