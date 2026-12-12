// CrankHog's Strava token server: the only place CrankHog's own Strava API
// app's secret is used. Riders connect to that one app (no API app or Strava
// subscription of their own), and Strava's API Policy (§5.16) says an app's
// secret can't be handed out to its users, so the Mac app sends the sign-in
// code here and gets the tokens back. Refreshes and revokes come here too.
//
// It keeps nothing and logs nothing: tokens pass straight through to the
// rider's Mac. Plain web APIs only (Request, Response, fetch), so the tests
// run it under Node; index.ts serves it on Supabase's Deno runtime.

export interface StravaApp {
  clientId: string
  clientSecret: string
}

export interface StravaUrls {
  token: string
  revoke: string
}

export const STRAVA_URLS: StravaUrls = {
  token: 'https://www.strava.com/oauth/token',
  revoke: 'https://www.strava.com/oauth/revoke',
}

type Op = { op: 'exchange'; code: string } | { op: 'refresh'; refreshToken: string } | { op: 'revoke'; token: string }

/** Strava's codes and tokens are short hex strings; anything else is refused before Strava sees it. */
const TOKEN = /^[A-Za-z0-9._-]{1,200}$/
const MAX_BODY = 2_000

export async function handle(req: Request, app: StravaApp | null, urls: StravaUrls = STRAVA_URLS, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  if (!app) return json(503, { message: 'CrankHog’s Strava app isn’t set up on this server' })
  const text = await req.text()
  if (text.length > MAX_BODY) return json(413, { message: 'Too big' })
  const op = parse(text)
  if (!op) return json(400, { message: 'Bad request' })
  try {
    if (op.op === 'revoke') {
      const res = await fetchImpl(urls.revoke, {
        method: 'POST',
        headers: { authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: op.token }).toString(),
      })
      return res.ok ? json(200, {}) : passError(res)
    }
    const grant =
      op.op === 'exchange'
        ? { grant_type: 'authorization_code', code: op.code }
        : { grant_type: 'refresh_token', refresh_token: op.refreshToken }
    const res = await fetchImpl(urls.token, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, ...grant }),
    })
    if (!res.ok) return passError(res)
    return json(200, tokensOnly(await res.json()))
  } catch {
    return json(502, { message: 'Strava didn’t answer' })
  }
}

function parse(text: string): Op | null {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const ok = (v: unknown): v is string => typeof v === 'string' && TOKEN.test(v)
  if (b.op === 'exchange' && ok(b.code)) return { op: 'exchange', code: b.code }
  if (b.op === 'refresh' && ok(b.refreshToken)) return { op: 'refresh', refreshToken: b.refreshToken }
  if (b.op === 'revoke' && ok(b.token)) return { op: 'revoke', token: b.token }
  return null
}

/** What the Mac app keeps from Strava's token answer, and nothing more of the athlete. */
function tokensOnly(r: unknown): Record<string, unknown> {
  const t = (r ?? {}) as Record<string, unknown>
  const a = (t.athlete ?? null) as Record<string, unknown> | null
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: t.expires_at,
    ...(a ? { athlete: { id: a.id, firstname: a.firstname, lastname: a.lastname } } : {}),
  }
}

/** Strava's status goes back as it is (the app tells a refused refresh, 400/401, from a busy Strava, 429/5xx), with its message. */
async function passError(res: Response): Promise<Response> {
  let body: Record<string, unknown>
  try {
    const b = (await res.json()) as Record<string, unknown>
    body = { message: b.message, errors: b.errors }
  } catch {
    body = { message: res.statusText }
  }
  const retryAfter = res.headers.get('retry-after')
  return json(res.status, body, retryAfter ? { 'retry-after': retryAfter } : {})
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}
