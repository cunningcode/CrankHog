// CrankHog's Strava server: the only place CrankHog's own Strava API app's
// secret is used. Riders connect to that one app (no API app or Strava
// subscription of their own), and Strava's API Policy (§5.16) says an app's
// secret can't be handed out to its users. Two kinds of rider use it:
//
// - The Mac app keeps its own tokens (src/main/integrations/strava.ts). It
//   POSTs { op: 'exchange' | 'refresh' | 'revoke' } here with no CrankHog
//   account (the project's publishable key alone), and the tokens pass
//   straight through: nothing kept, nothing logged.
// - The web and iPhone apps have no main process to keep a token safe in, so a
//   rider signed in to CrankHog there connects through their account, as
//   Garmin Connect works (supabase/functions/garmin-oauth): POST { op: 'start'
//   | 'finish' | 'disconnect' | 'uploadStatus' }, and POST /upload with the
//   ride's file as multipart/form-data, with the CrankHog session in
//   Authorization (checked before an upload's body is read) (any origin may ask, CORS being open for these,
//   since the session is the key). Start answers with Strava's consent page;
//   GET /callback is where Strava sends the browser back: the code is swapped
//   for tokens, parked in Vault under the sign-in (never sent to an app), and
//   the browser goes on to crankhog.app/strava/ with a one-time claim in the
//   URL's fragment. Finish links them, with that claim, only for the CrankHog
//   account that started it, so a consent link sent to someone else never
//   connects their Strava to the sender. Upload sends a ride's FIT file to
//   Strava with the rider's token (refreshed here when it's near its end);
//   uploadStatus asks Strava how it's getting on. Disconnect tells Strava and
//   forgets the tokens. supabase/migrations/*_strava_account.sql keeps them.
//
// CrankHog only ever uploads: it never reads anything else from Strava.
// Plain web APIs only (Request, Response, fetch, crypto), so the tests run it
// under Node; index.ts serves it on Supabase's Deno runtime.

export interface StravaApp {
  clientId: string
  clientSecret: string
  /** Where Strava sends the browser back after an account sign-in: this function's /callback. Its host must be the app's Authorization Callback Domain. */
  callbackUrl?: string
  /** The page the browser lands on afterwards (crankhog.app/strava/), with ?finish=1#claim=… or ?error=… */
  doneUrl?: string
}

export interface StravaUrls {
  token: string
  revoke: string
  authorize: string
  api: string
}

export const STRAVA_URLS: StravaUrls = {
  token: 'https://www.strava.com/oauth/token',
  revoke: 'https://www.strava.com/oauth/revoke',
  authorize: 'https://www.strava.com/oauth/authorize',
  api: 'https://www.strava.com/api/v3',
}

/** The database, through security-definer functions as service_role, and who a CrankHog session belongs to. */
export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

export interface Deps {
  app: StravaApp | null
  /** Null where the server has no database (account sign-ins and uploads then say so). */
  db?: Db | null
  urls?: StravaUrls
  fetch?: typeof fetch
  now?: () => number
  /** Waiting for another call's refresh (tests make it instant). */
  sleep?: (ms: number) => Promise<void>
}

type MacOp = { op: 'exchange'; code: string } | { op: 'refresh'; refreshToken: string } | { op: 'revoke'; token: string }

/** Strava's codes and tokens are short hex strings; anything else is refused before Strava sees it. */
const TOKEN = /^[A-Za-z0-9._-]{1,200}$/
const MAX_BODY = 2_000
/** A FIT file in base64. A six-hour ride's file is about a megabyte; Strava takes up to 25 MB, we take 8 MB. */
const MAX_FIT_BYTES = 8_000_000
/** An upload's whole body: the file and a few short fields, as multipart/form-data. */
const MAX_UPLOAD_BODY = MAX_FIT_BYTES + 64_000
/** Refresh an access token once under 30 minutes of its six hours are left (Strava hands back the same one while over an hour is left). */
const REFRESH_EARLY_S = 30 * 60
/** How long a call to Strava may take in the account path: well inside a refresh's turn (REFRESH_LOCK_S), so a slow one never outlives it. */
const STRAVA_CALL_MS = 12_000
/** An upload carries a file: a little longer. */
const STRAVA_UPLOAD_MS = 60_000
/** A refresh's turn: the token call, a look again after a refusal (REFUSED_LOOKS seconds), and the save. */
const REFRESH_LOCK_S = 60
/** Seconds a refused refresh looks again for a pair another call may still be saving, before it believes the refusal. */
const REFUSED_LOOKS = 15

const timed = (init: RequestInit, ms = STRAVA_CALL_MS): RequestInit => ({ ...init, signal: AbortSignal.timeout(ms) })
/** Each rider's share of the app's limits a day: uploads, and looks at how one is getting on (Strava counts those as reads). */
export const DAILY = { upload: 40, status: 200 }
/**
 * What the account path may ask of Strava all together, per 15 minutes and per day: a share of CrankHog's app's limits
 * (with 10 riders: 400 requests every 15 minutes and 4,000 a day, of which 200 and 2,000 reads; strava.com/settings/api
 * shows them), leaving the rest for the Mac apps, which upload and look with their own tokens.
 */
export const APP_SHARE = { upload: { per15m: 100, perDay: 1000 }, status: { per15m: 60, perDay: 600 } }

/** Seconds until Strava's next 15-minute window, for a retry-after. */
const toNextWindow = (nowMs: number) => 900 - (Math.floor(nowMs / 1000) % 900)

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  // the web and iPhone apps call from a page: the browser asks first
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path.endsWith('/callback')) return req.method === 'GET' ? callback(req, deps) : json(405, { message: 'GET only' })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  const { app } = deps
  if (!app) return json(503, { message: 'CrankHog’s Strava app isn’t set up on this server' })
  // a ride's file: the rider's session is checked before any of it is read
  if (path.endsWith('/upload')) return uploadRequest(req, deps)
  // everything else is a few short fields
  const raw = await readCapped(req, MAX_BODY)
  if (raw === null) return json(413, { message: 'Too big' })
  const text = new TextDecoder().decode(raw)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return json(400, { message: 'Bad request' })
  }
  if (!isPlain(body)) return json(400, { message: 'Bad request' })
  if (body.op === 'exchange' || body.op === 'refresh' || body.op === 'revoke') {
    const op = macOp(body)
    return op ? passThrough(op, app, deps) : json(400, { message: 'Bad request' })
  }
  return accountOp(req, body, deps)
}

// The Mac app: tokens pass through -------------------------------------------------------------------

async function passThrough(op: MacOp, app: StravaApp, { urls = STRAVA_URLS, fetch: f = fetch }: Deps): Promise<Response> {
  try {
    if (op.op === 'revoke') {
      const res = await f(urls.revoke, {
        method: 'POST',
        headers: { authorization: basic(app), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: op.token }).toString(),
      })
      return res.ok ? plain(200, {}) : passError(res, false)
    }
    const grant = op.op === 'exchange' ? { grant_type: 'authorization_code', code: op.code } : { grant_type: 'refresh_token', refresh_token: op.refreshToken }
    const res = await f(urls.token, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, ...grant }),
    })
    if (!res.ok) return passError(res, false)
    return plain(200, tokensOnly(await res.json()))
  } catch {
    return plain(502, { message: 'Strava didn’t answer' })
  }
}

function macOp(b: Record<string, unknown>): MacOp | null {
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

// The web and iPhone apps: through the rider's CrankHog account ------------------------------------------

const ACCOUNT_OPS = new Set(['start', 'finish', 'disconnect', 'uploadStatus'])

/** The CrankHog rider whose session the request carries, or the answer to give: the account path not set up here, or no session. */
async function riderOf(req: Request, { app, db }: Deps): Promise<string | Response> {
  if (!db || !app?.callbackUrl) return json(503, { message: 'Connecting Strava through a CrankHog account isn’t set up on this server' })
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  return user ?? json(401, { message: 'Sign in to CrankHog first' })
}

async function accountOp(req: Request, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  if (typeof body.op !== 'string' || !ACCOUNT_OPS.has(body.op)) return json(400, { message: 'Bad request' })
  const user = await riderOf(req, deps)
  if (typeof user !== 'string') return user
  try {
    if (body.op === 'start') {
      const url = await start(user, body.client, deps)
      return url ? json(200, { url }) : json(429, { message: 'Too many tries at connecting Strava just now: wait a while and try again' })
    }
    if (body.op === 'finish') return await finish(user, body.claim, deps)
    if (body.op === 'disconnect') return json(200, await disconnect(user, deps))
    if (body.op === 'uploadStatus') return await uploadStatus(user, body.id, deps)
  } catch {
    return json(502, { message: 'Strava or the database didn’t answer' })
  }
  return json(400, { message: 'Bad request' })
}

/** Strava's consent page, or null when this rider has started too many sign-ins lately. */
async function start(user: string, client: unknown, deps: Deps): Promise<string | null> {
  const { app, db, urls = STRAVA_URLS } = deps
  const state = randomToken(24)
  const from = client === 'web' || client === 'ios' ? client : null
  const begun = await db!.rpc<string>('strava_begin', { p_user: user, p_state: state, p_client: from })
  if (begun === 'too-many') return null
  const q = new URLSearchParams({
    client_id: app!.clientId,
    redirect_uri: app!.callbackUrl!,
    response_type: 'code',
    approval_prompt: 'auto',
    scope: 'activity:write',
    state,
  })
  return `${urls.authorize}?${q.toString()}`
}

/**
 * Links the Strava account a callback parked, for the CrankHog account that started the sign-in, with the claim the
 * finishing browser was handed. Any other account presenting it ends the sign-in.
 */
async function finish(user: string, claim: unknown, deps: Deps): Promise<Response> {
  const { db } = deps
  const code = typeof claim === 'string' ? claim.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  if (!new RegExp(`^[${CLAIM_ALPHABET}]{${CLAIM_LENGTH}}$`).test(code)) return json(400, { message: 'That code isn’t one CrankHog gave' })
  // a sign-in dropped here (another account's) is forgotten, never revoked: Strava keeps one connection per athlete per
  // app, so revoking could end one the athlete has already, on their Mac or here; and so is an athlete replaced by another
  const status = await db!.rpc<string>('strava_finish', { p_user: user, p_claim_hash: await sha256Hex(code) })
  if (status === 'ok') {
    const now = await readTokens(user, db!)
    return json(200, { connected: true, athleteName: now?.athlete_name ?? null })
  }
  if (status === 'mismatch') return json(403, { message: 'This Strava sign-in was started from another CrankHog account, so it wasn’t connected here. Connect from your own Settings → Connections' })
  return json(410, { message: 'That sign-in has run out: connect Strava again' })
}

/** Tells Strava, then forgets the tokens. `strava`: whether Strava took it (if not, the rider is told to remove CrankHog on Strava too). */
async function disconnect(user: string, deps: Deps): Promise<{ connected: false; strava: 'removed' | 'not-reached' | 'none' }> {
  const { db } = deps
  const row = await readTokens(user, db!)
  if (!row) return { connected: false, strava: 'none' }
  let strava: 'removed' | 'not-reached' = 'not-reached'
  try {
    if (row.refresh && (await revoke(row.refresh, deps))) strava = 'removed'
  } catch {
    // Strava unreachable: the tokens still go here, and the rider is told to finish on Strava
  }
  await db!.rpc('strava_unlink', { p_user: user })
  return { connected: false, strava }
}

/** Strava's revoke (its recommended disconnect): true once it's done, or the token was already no good. */
async function revoke(token: string, { app, urls = STRAVA_URLS, fetch: f = fetch }: Deps): Promise<boolean> {
  const res = await f(
    urls.revoke,
    timed({
      method: 'POST',
      headers: { authorization: basic(app!), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    }),
  )
  return res.ok || res.status === 400 || res.status === 401
}

/**
 * A ride's file name as Strava gets it: CrankHog's own (`2026-12-12 1830 - Sweet Spot 3×12.fit`) with anything but
 * plain letters, digits, spaces and `._()+-` made `_`, at most 120 characters, ending `.fit`. Strava names the activity
 * from `name`; the file name is only the file's.
 */
export function safeFileName(given: string): string {
  const base = given
    .normalize('NFKD')
    .replace(/\.fit$/i, '')
    .replace(/[^A-Za-z0-9 ._()+-]/g, '_')
    .replace(/^[ .]+/, '')
    .slice(0, 116)
    .trim()
  return `${base || 'ride'}.fit`
}
const EXTERNAL_ID = /^[A-Za-z0-9._:-]{1,140}$/
const UPLOAD_ID = /^\d{1,20}$/

/** Sends a ride's FIT file to the rider's Strava as a virtual ride; answers with Strava's upload status. */
/**
 * POST /upload: multipart/form-data with the ride's `file` and its `name`, `description` and `externalId`. The
 * rider's session is checked first; only then is the body read, at most MAX_UPLOAD_BODY of it.
 */
async function uploadRequest(req: Request, deps: Deps): Promise<Response> {
  const user = await riderOf(req, deps)
  if (typeof user !== 'string') return user
  const type = req.headers.get('content-type') ?? ''
  if (!/^multipart\/form-data;/i.test(type)) return json(400, { message: 'Bad request' })
  const raw = await readCapped(req, MAX_UPLOAD_BODY)
  if (raw === null) return json(413, { message: 'That ride’s file is too big for Strava from here' })
  let form: FormData
  try {
    form = await new Response(raw, { headers: { 'content-type': type } }).formData()
  } catch {
    return json(400, { message: 'Bad request' })
  }
  const file = form.get('file')
  const field = (k: string) => {
    const v = form.get(k)
    return typeof v === 'string' ? v : undefined
  }
  if (!file || typeof file === 'string') return json(400, { message: 'Bad request' })
  try {
    return await upload(user, { bytes: new Uint8Array(await file.arrayBuffer()), fileName: field('fileName') ?? file.name, name: field('name'), description: field('description'), externalId: field('externalId') }, deps)
  } catch {
    return json(502, { message: 'Strava or the database didn’t answer' })
  }
}

async function upload(user: string, u: { bytes: Uint8Array<ArrayBuffer>; fileName: string; name?: string; description?: string; externalId?: string }, deps: Deps): Promise<Response> {
  const { bytes, fileName, name, description, externalId } = u
  if (fileName.length > 400 || typeof externalId !== 'string' || !EXTERNAL_ID.test(externalId)) return json(400, { message: 'Bad request' })
  if (typeof name !== 'string' || name.length > 255 || (description !== undefined && description.length > 5000)) return json(400, { message: 'Bad request' })
  if (bytes.byteLength < 12 || bytes.byteLength > MAX_FIT_BYTES) return json(400, { message: 'That isn’t a FIT file CrankHog can send' })
  // a FIT file says so in its header: bytes 8–11 are ".FIT"
  if (String.fromCharCode(...bytes.subarray(8, 12)) !== '.FIT') return json(400, { message: 'That isn’t a FIT file CrankHog can send' })
  const { db, urls = STRAVA_URLS } = deps
  const f = deps.fetch ?? fetch
  if (!(await db!.rpc<boolean>('strava_count', { p_user: user, p_kind: 'upload', p_max: DAILY.upload })))
    return json(429, { message: `That’s ${DAILY.upload} rides sent to Strava today, the most for one rider: the rest go tomorrow` }, { 'retry-after': '3600' })
  const token = await accessToken(user, deps)
  if (typeof token !== 'string') return token
  // the share all riders have together is spent only by a rider with a Strava connection, right before Strava's asked
  if (!(await db!.rpc<boolean>('strava_count_app', { p_kind: 'upload', p_per_15m: APP_SHARE.upload.per15m, p_per_day: APP_SHARE.upload.perDay })))
    return json(429, { message: 'Lots of CrankHog riders are sending rides to Strava just now: yours goes in a few minutes' }, { 'retry-after': String(toNextWindow((deps.now ?? Date.now)())) })
  const form = new FormData()
  form.set('file', new Blob([bytes], { type: 'application/octet-stream' }), safeFileName(fileName))
  form.set('data_type', 'fit')
  form.set('name', name)
  if (description) form.set('description', description)
  // No trainer flag: Strava hides the map of anything marked as a trainer ride, and a
  // VirtualRide is indoor already (it's how journeys and route rides keep their map).
  form.set('sport_type', 'VirtualRide')
  form.set('external_id', externalId)
  const res = await f(`${urls.api}/uploads`, timed({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form }, STRAVA_UPLOAD_MS))
  if (!res.ok) return stravaRefused(res, user, deps)
  return json(200, uploadOnly(await res.json()))
}

/** How an upload is getting on, from Strava, with the rider's own token (so only their own uploads answer). */
async function uploadStatus(user: string, id: unknown, deps: Deps): Promise<Response> {
  const sid = typeof id === 'string' ? id : typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : ''
  if (!UPLOAD_ID.test(sid)) return json(400, { message: 'Bad request' })
  const { db, urls = STRAVA_URLS } = deps
  const f = deps.fetch ?? fetch
  if (!(await db!.rpc<boolean>('strava_count', { p_user: user, p_kind: 'status', p_max: DAILY.status })))
    return json(429, { message: 'CrankHog has asked Strava about your uploads a lot today: it’ll be on Strava, look there' }, { 'retry-after': '3600' })
  const token = await accessToken(user, deps)
  if (typeof token !== 'string') return token
  if (!(await db!.rpc<boolean>('strava_count_app', { p_kind: 'status', p_per_15m: APP_SHARE.status.per15m, p_per_day: APP_SHARE.status.perDay })))
    return json(429, { message: 'Strava is busy with CrankHog’s riders just now: CrankHog looks again in a few minutes' }, { 'retry-after': String(toNextWindow((deps.now ?? Date.now)())) })
  const res = await f(`${urls.api}/uploads/${sid}`, timed({ headers: { authorization: `Bearer ${token}` } }))
  if (!res.ok) return stravaRefused(res, user, deps)
  return json(200, uploadOnly(await res.json()))
}

/** Strava's upload status, only what the app reads: its id, Strava's words, and the activity once there is one. */
function uploadOnly(r: unknown): Record<string, unknown> {
  const u = (r ?? {}) as Record<string, unknown>
  const id = typeof u.id_str === 'string' ? u.id_str : typeof u.id === 'number' ? String(u.id) : null
  const activity = typeof u.activity_id === 'number' ? String(u.activity_id) : typeof u.activity_id === 'string' ? u.activity_id : null
  return { id, status: typeof u.status === 'string' ? u.status : null, error: typeof u.error === 'string' ? u.error : null, activityId: activity }
}

/** Strava said no to an upload call: a token it won't take means the rider took CrankHog off their Strava; busy and the rest go back as they are. */
async function stravaRefused(res: Response, user: string, deps: Deps): Promise<Response> {
  if (res.status === 401) {
    await deps.db!.rpc('strava_unlink', { p_user: user }).catch(() => undefined)
    return json(401, { message: 'Strava isn’t letting CrankHog upload for you any more: connect Strava again in Settings → Connections', gone: true })
  }
  return passError(res, true)
}

interface TokenRow {
  athlete_id: number | string | null
  athlete_name: string | null
  access: string | null
  refresh: string | null
  access_expires_at: string | null
}

const readTokens = async (user: string, db: Db) => (await db.rpc<TokenRow[]>('strava_tokens', { p_user: user }))?.[0] ?? null
const fresh = (row: TokenRow, nowS: number) => !!row.access && (row.access_expires_at ? Date.parse(row.access_expires_at) / 1000 : 0) - REFRESH_EARLY_S > nowS

/**
 * An access token good for a while yet, or the answer to give: not connected, Strava refused the rider's newest
 * refresh token (they took CrankHog off their Strava: the connection goes), or Strava couldn't be reached.
 *
 * Strava may hand a new refresh token back on a refresh, and the old one stops working at once, so refreshes take
 * turns (strava_lock_refresh), each call with an owner of its own so it only ever lets go of its own turn. Every call
 * to Strava has a time limit well inside the turn. A refresh is kept only if the refresh token it was made with is
 * still the one on file (strava_save_tokens), so an older pair never writes over a newer one. A refusal is only
 * believed once the newest token on file is the one refused: another call may have turned it over and still be
 * saving, so this one looks again for a while first.
 */
async function accessToken(user: string, deps: Deps): Promise<string | Response> {
  const { db } = deps
  const nowS = () => Math.floor((deps.now ?? Date.now)() / 1000)
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const notConnected = () => json(409, { message: 'Strava isn’t connected: connect it in Settings → Connections', gone: true })
  const gone = () => json(401, { message: 'Strava isn’t letting CrankHog upload for you any more: connect Strava again in Settings → Connections', gone: true })
  const row = await readTokens(user, db!)
  if (!row?.refresh) return notConnected()
  if (fresh(row, nowS())) return row.access!
  const owner = randomToken(12)
  if (!(await db!.rpc<boolean>('strava_lock_refresh', { p_user: user, p_seconds: REFRESH_LOCK_S, p_owner: owner }))) {
    // another call is refreshing: wait for its pair
    for (let i = 0; i < 2 * (REFUSED_LOOKS + 10); i++) {
      await sleep(500)
      const r = await readTokens(user, db!)
      if (!r?.refresh) return notConnected()
      if (fresh(r, nowS())) return r.access!
    }
    return json(503, { message: 'Strava is slow to answer just now: try again in a minute' })
  }
  try {
    // refreshed while this call waited for the lock: that pair is the one
    let r = await readTokens(user, db!)
    if (!r?.refresh) return notConnected()
    if (fresh(r, nowS())) return r.access!
    for (let tries = 0; tries < 2; tries++) {
      const t = await refreshWith(r.refresh!, deps)
      if (t instanceof Response) return t
      if (t !== 'refused') {
        // kept only over the token it was made with; if that's gone, the newer pair on file is the one to use
        const kept = await saveTokens(user, t, r.refresh!, db!)
        if (kept) return t.access_token
        const now = await readTokens(user, db!)
        return now?.access && fresh(now, nowS()) ? now.access : t.access_token
      }
      // refused: believe it only once it's the newest token on file that Strava turned down
      let newer: TokenRow | null = null
      for (let i = 0; i <= REFUSED_LOOKS && !newer; i++) {
        if (i > 0) await sleep(1000)
        const again = await readTokens(user, db!)
        if (!again?.refresh) return notConnected()
        if (fresh(again, nowS())) return again.access!
        if (again.refresh !== r.refresh) newer = again
      }
      if (!newer) break
      r = newer
    }
    await db!.rpc('strava_unlink', { p_user: user })
    return gone()
  } finally {
    await db!.rpc('strava_unlock_refresh', { p_user: user, p_owner: owner }).catch(() => undefined)
  }
}

interface FreshTokens {
  access_token: string
  refresh: string
  expires_at: number
}

/** Strava's new pair for a refresh token, 'refused' when Strava says that token is no good (400/401), or the answer to give when Strava is busy or gone. */
async function refreshWith(refreshToken: string, deps: Deps): Promise<FreshTokens | 'refused' | Response> {
  const { app, urls = STRAVA_URLS } = deps
  const f = deps.fetch ?? fetch
  let res: Response
  try {
    res = await f(
      urls.token,
      timed({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: app!.clientId, client_secret: app!.clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken }),
      }),
    )
  } catch {
    return json(503, { message: 'Strava is slow to answer just now: try again in a minute' })
  }
  if (res.status === 400 || res.status === 401) return 'refused'
  if (!res.ok) return passError(res, true)
  const t = (await res.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; expires_at?: unknown }
  if (typeof t.access_token !== 'string' || typeof t.expires_at !== 'number') return json(502, { message: 'Strava didn’t answer' })
  return { access_token: t.access_token, refresh: typeof t.refresh_token === 'string' ? t.refresh_token : refreshToken, expires_at: t.expires_at }
}

/** Keeps Strava's new pair over the refresh token it was made with (more than one try: Strava has turned the old one over). False when that token isn't the one on file any more. */
async function saveTokens(user: string, t: FreshTokens, previous: string, db: Db): Promise<boolean> {
  for (let i = 0; ; i++) {
    try {
      return (
        (await db.rpc<boolean>('strava_save_tokens', { p_user: user, p_access: t.access_token, p_refresh: t.refresh, p_access_expires: new Date(t.expires_at * 1000).toISOString(), p_previous: previous })) === true
      )
    } catch (e) {
      if (i >= 2) {
        // Strava has turned the old refresh token over and the new one couldn't be written: the rider will have to connect again
        console.error('[strava] a refreshed token pair could not be kept after 3 tries; the rider will need to connect again')
        throw e
      }
    }
  }
}

// Strava sends the browser back -------------------------------------------------------------------

async function callback(req: Request, deps: Deps): Promise<Response> {
  const { app, db, urls = STRAVA_URLS } = deps
  const f = deps.fetch ?? fetch
  if (!app?.callbackUrl || !db) return json(503, { message: 'Connecting Strava through a CrankHog account isn’t set up on this server' })
  const doneUrl = app.doneUrl ?? 'https://crankhog.app/strava/'
  const done = (q: string, fragment = '') => redirect(`${doneUrl}?${q}${fragment ? `#${fragment}` : ''}`)
  const p = new URL(req.url).searchParams
  const state = p.get('state') ?? ''
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(state)) return done('error=expired')
  let sign: { user_id: string; client: string | null } | undefined
  try {
    sign = (await db.rpc<{ user_id: string; client: string | null }[]>('strava_take', { p_state: state }))?.[0]
  } catch {
    return done('error=server')
  }
  if (!sign) return done('error=expired')
  const code = p.get('code') ?? ''
  if (p.get('error') || !TOKEN.test(code)) return done('error=declined')
  // the rider can untick "Upload your activities" on Strava's page: without it there's nothing to connect for
  if (!(p.get('scope') ?? '').split(/[ ,]+/).includes('activity:write')) return done('error=scope')
  try {
    const res = await f(
      urls.token,
      timed({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, code, grant_type: 'authorization_code' }),
      }),
    )
    if (!res.ok) {
      // Strava caps the riders an app may have until it reviews it: say so, rather than a bare failure
      const said = await res.text().catch(() => '')
      return done(/limit|exceed|capacity/i.test(said) ? 'error=full' : 'error=strava')
    }
    const t = (await res.json()) as { access_token?: unknown; refresh_token?: unknown; expires_at?: unknown; athlete?: { id?: unknown; firstname?: unknown; lastname?: unknown } }
    if (typeof t.access_token !== 'string' || typeof t.refresh_token !== 'string' || typeof t.expires_at !== 'number') return done('error=strava')
    const a = t.athlete ?? {}
    const athleteId = typeof a.id === 'number' && Number.isSafeInteger(a.id) && a.id > 0 ? a.id : null
    const athleteName = [a.firstname, a.lastname].filter((x): x is string => typeof x === 'string' && x.trim() !== '').join(' ').slice(0, 200) || null
    // parked, not linked: only the CrankHog account that started this may finish it, with the claim this browser gets
    const claim = claimCode()
    await db.rpc('strava_park', {
      p_state: state,
      p_athlete_id: athleteId,
      p_athlete_name: athleteName,
      p_claim_hash: await sha256Hex(claim),
      p_access: t.access_token,
      p_refresh: t.refresh_token,
      p_access_expires: new Date(t.expires_at * 1000).toISOString(),
    })
    return done('finish=1', `claim=${claim}${sign.client ? `&app=${sign.client}` : ''}`)
  } catch {
    return done('error=server')
  }
}

// Bits ----------------------------------------------------------------------------------------------

const basic = (app: StravaApp) => `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Strava's status goes back as it is (the Mac tells a refused refresh, 400/401, from a busy Strava, 429/5xx), with its message. */
async function passError(res: Response, cors: boolean): Promise<Response> {
  let body: Record<string, unknown>
  try {
    const b = (await res.json()) as Record<string, unknown>
    body = { message: b.message, errors: b.errors }
  } catch {
    body = { message: res.statusText }
  }
  const retryAfter = res.headers.get('retry-after')
  const headers: Record<string, string> = retryAfter ? { 'retry-after': retryAfter } : {}
  return cors ? json(res.status, body, headers) : plain(res.status, body, headers)
}

/** Open to any origin, for the account ops: the rider's session is the key, and no cookie is involved. */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-expose-headers': 'retry-after',
  'access-control-max-age': '86400',
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS, ...headers } })
}

/** The Mac's pass-through answers: no CORS, as before (only the Mac's main process calls those). */
function plain(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } })
}

/** The request's body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const length = Number(req.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > max) return null
  if (!req.body) return new Uint8Array(0)
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.byteLength
    if (n > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(n)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return all
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A random URL-safe token of `bytes` random bytes. */
export function randomToken(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** A sign-in's claim: ten letters and digits nobody misreads (no I, L, O, 0 or 1), easy to type off a page. */
const CLAIM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CLAIM_LENGTH = 10

export function claimCode(): string {
  let out = ''
  while (out.length < CLAIM_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // 248 is the largest multiple of 31 under 256: no letter likelier than another
      if (b < 248 && out.length < CLAIM_LENGTH) out += CLAIM_ALPHABET[b % CLAIM_ALPHABET.length]
    }
  }
  return out
}

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('')
}
