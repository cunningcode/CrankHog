// CrankHog's WHOOP server: the only place CrankHog's WHOOP client secret is
// used and WHOOP tokens are kept (the code swap and refreshes need the secret,
// so they can't happen in an app). Three doors:
//
// - POST { op: 'start' | 'finish' | 'sync' | 'disconnect' } from a signed-in
//   rider's app (its CrankHog session in Authorization; any origin may ask,
//   CORS being open, since the session is the key). Start answers with WHOOP's
//   consent page (ten sign-ins an hour at most). Finish links the account a
//   callback parked, with the one-time claim the rider's browser was given,
//   only for the CrankHog account that started it, as Garmin Connect's and
//   Strava's do, and reads the last month. Sync reads the last few days again,
//   at most once in SYNC_EVERY_S: WHOOP's webhooks can go missing, and a day's
//   strain has none at all. Disconnect revokes at WHOOP and deletes the tokens
//   and every number.
// - GET /callback, where WHOOP sends the rider's browser back: the code is
//   swapped for tokens (parked in Vault under the sign-in, never sent to an
//   app), the member's id is read, and the browser goes on to
//   crankhog.app/whoop/ with the claim in the URL's fragment (and the Mac app's
//   loopback port, for the page to hand it over).
// - POST /webhook, the URL set in WHOOP's developer dashboard. WHOOP signs each
//   one with the client secret (HMAC-SHA256 over the timestamp and the raw
//   body); anything unsigned or over five minutes old is refused. It says only
//   that a member's sleep or recovery changed, so the last few days are read
//   again. Answered at once, the work after (`defer`).
//
// What's kept is a few numbers a day (`healthDays`): the recovery score, HRV,
// resting heart rate, SpO2, the night's sleep and its stages, breathing, and
// the day's strain; and the member's max heart rate, for their heart-rate zones.
// Never a workout, a height or weight, a name or an email address.
//
// Plain web APIs only (Request, Response, fetch, crypto), so the tests run it
// under Node; index.ts serves it on Supabase's Deno runtime. The database is
// reached through `Db`: security-definer functions in
// supabase/migrations/*_whoop.sql, as service_role.

export interface WhoopApp {
  clientId: string
  clientSecret: string
  /** Where WHOOP sends the browser back: exactly a redirect URL set in WHOOP's developer dashboard. */
  callbackUrl: string
  /** The page the browser lands on afterwards (crankhog.app/whoop/), with ?finish=1#claim=… or ?error=… */
  doneUrl: string
}

export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

export interface WhoopUrls {
  authorize: string
  token: string
  /** The API's root: /v2/recovery, /v2/activity/sleep, /v2/cycle, /v2/user/… hang off it. */
  api: string
}

export const WHOOP_URLS: WhoopUrls = {
  authorize: 'https://api.prod.whoop.com/oauth/oauth2/auth',
  token: 'https://api.prod.whoop.com/oauth/oauth2/token',
  api: 'https://api.prod.whoop.com/developer',
}

/**
 * Recovery, sleep and cycles (the day's strain), the body measurements for the max heart rate alone, the profile for the
 * member's id alone, and offline for a refresh token. Riders connected before the body measurements were asked for
 * (December 2026) have the rest until they connect again. Each must be ticked for the app in WHOOP's dashboard.
 */
export const SCOPES = 'offline read:recovery read:sleep read:cycles read:body_measurement read:profile'

export interface Deps {
  app: WhoopApp | null
  db: Db
  urls?: WhoopUrls
  fetch?: typeof fetch
  /** Work that goes on after the answer (EdgeRuntime.waitUntil). */
  defer?: (work: Promise<unknown>) => void
  now?: () => number
  /** Waiting for another call's refresh (tests make it instant). */
  sleep?: (ms: number) => Promise<void>
}

const MAX_BODY = 4_000
const DAY_MS = 86_400_000
/** Refresh a token this close to its end (WHOOP's last an hour). */
const REFRESH_EARLY_MS = 5 * 60_000
/** Days read on connecting, and each time after. */
const FIRST_DAYS = 30
const AGAIN_DAYS = 4
/** An app's own reads: one in this long. */
export const SYNC_EVERY_S = 15 * 60
/** A page is 25 at most (WHOOP's limit); a month of naps and nights fits in this many. */
const PAGE = 25
const MAX_PAGES = 6
const CALL_MS = 10_000
/** A webhook older than this is refused, so a copied one can't be sent again later. */
const WEBHOOK_MAX_AGE_MS = 5 * 60_000

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  // the web and iPhone apps call from a page: the browser asks first
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path.endsWith('/callback')) return req.method === 'GET' ? callback(req, deps) : json(405, { message: 'GET only' })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  if (path.endsWith('/webhook')) return webhook(req, deps)
  return op(req, deps)
}

// The rider's app ------------------------------------------------------------------------------

async function op(req: Request, deps: Deps): Promise<Response> {
  const { app, db } = deps
  if (!app) return json(503, { message: 'WHOOP isn’t set up on this server' })
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first' })
  const text = await readCapped(req, MAX_BODY)
  if (text === null) return json(413, { message: 'Too big' })
  const body = parse(text)
  if (!body) return json(400, { message: 'Bad request' })
  try {
    if (body.op === 'start') {
      const url = await start(user, body.port, deps)
      return url ? json(200, { url }) : json(429, { message: 'Too many tries at connecting WHOOP just now: wait a while and try again' })
    }
    if (body.op === 'finish') return await finish(user, body.claim, deps)
    if (body.op === 'sync') return await sync(user, deps)
    if (body.op === 'disconnect') return json(200, await disconnect(user, deps))
  } catch {
    return json(502, { message: 'WHOOP or the database didn’t answer' })
  }
  return json(400, { message: 'Bad request' })
}

/** WHOOP's consent page, or null when this rider has started too many sign-ins lately. `port`: the Mac app's loopback port. */
async function start(user: string, port: unknown, { app, db, urls = WHOOP_URLS }: Deps): Promise<string | null> {
  const state = stateCode()
  const p = typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null
  if ((await db.rpc<string>('whoop_begin', { p_user: user, p_state: state, p_port: p })) === 'too-many') return null
  const q = new URLSearchParams({ response_type: 'code', client_id: app!.clientId, redirect_uri: app!.callbackUrl, scope: SCOPES, state })
  return `${urls.authorize}?${q.toString()}`
}

/** Links the WHOOP a callback parked, for the CrankHog account that started the sign-in, and reads the last month. */
async function finish(user: string, claim: unknown, deps: Deps): Promise<Response> {
  const code = typeof claim === 'string' ? claim.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  if (!new RegExp(`^[${CLAIM_ALPHABET}]{${CLAIM_LENGTH}}$`).test(code)) return json(400, { message: 'That code isn’t one CrankHog gave' })
  const status = await deps.db.rpc<string>('whoop_finish', { p_user: user, p_claim_hash: await sha256Hex(code) })
  if (status === 'ok') {
    // connected whatever this read comes to: the next look at Home reads again
    await readDays(user, FIRST_DAYS, deps).catch(() => undefined)
    return json(200, { connected: true })
  }
  if (status === 'taken') return json(409, { message: 'That WHOOP is connected to another CrankHog account. Disconnect it there first' })
  if (status === 'mismatch') return json(403, { message: 'This WHOOP sign-in was started from another CrankHog account, so it wasn’t connected here. Connect from your own Settings → Connections' })
  return json(410, { message: 'That sign-in has run out: connect WHOOP again' })
}

async function sync(user: string, deps: Deps): Promise<Response> {
  if (!(await deps.db.rpc<boolean>('whoop_claim_sync', { p_user: user, p_seconds: SYNC_EVERY_S }))) return json(200, { read: false })
  const done = await readDays(user, AGAIN_DAYS, deps)
  if (done === 'refused') return json(401, { message: 'WHOOP needs you to connect again, in Settings → Connections' })
  if (done === 'none') return json(502, { message: 'WHOOP didn’t answer' })
  return json(200, { read: true })
}

/** Tells WHOOP, then forgets everything. `whoop`: whether WHOOP took it (if not, the rider is told to remove CrankHog in the WHOOP app). */
async function disconnect(user: string, deps: Deps): Promise<{ connected: false; whoop: 'removed' | 'not-reached' | 'none' }> {
  const { db, urls = WHOOP_URLS } = deps
  const row = await readTokens(user, db)
  if (!row) return { connected: false, whoop: 'none' }
  let whoop: 'removed' | 'not-reached' = 'not-reached'
  try {
    const access = await usableToken(user, row, deps)
    if (typeof access === 'string') {
      const res = await (deps.fetch ?? fetch)(`${urls.api}/v2/user/access`, { method: 'DELETE', headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(CALL_MS) })
      if (res.ok) whoop = 'removed'
    } else if (access === false) {
      // WHOOP refuses the tokens already: the rider removed CrankHog there
      whoop = 'removed'
    }
  } catch {
    // WHOOP unreachable: everything here still goes, and the rider is told to finish in the WHOOP app
  }
  await db.rpc('whoop_unlink', { p_user: user })
  return { connected: false, whoop }
}

// Tokens -----------------------------------------------------------------------------------------

interface TokenRow {
  whoop_user_id: number | string
  access: string | null
  refresh: string | null
  access_expires_at: string | null
}

const fresh = (row: TokenRow, now: number) => !!row.access && (row.access_expires_at ? Date.parse(row.access_expires_at) : 0) - REFRESH_EARLY_MS > now
const readTokens = async (user: string, db: Db) => (await db.rpc<TokenRow[]>('whoop_tokens', { p_user: user }))?.[0] ?? null

/**
 * An access token good for a while yet, refreshed (and the new pair kept) when it's near its end. False when WHOOP
 * won't refresh it (they must connect again), null when it couldn't be had just now. Refreshes take turns
 * (whoop_lock_refresh): a refresh uses its token up, so of two at once the second fails.
 */
async function usableToken(user: string, row: TokenRow, deps: Deps): Promise<string | null | false> {
  const { db } = deps
  const now = (deps.now ?? Date.now)()
  if (fresh(row, now)) return row.access
  const owner = randomToken(12)
  if (!(await db.rpc<boolean>('whoop_lock_refresh', { p_user: user, p_seconds: 30, p_owner: owner }))) {
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    for (let i = 0; i < 20; i++) {
      await sleep(500)
      const r = await readTokens(user, db)
      if (!r) return false
      if (fresh(r, (deps.now ?? Date.now)())) return r.access
    }
    return null
  }
  try {
    // refreshed while this call waited for the lock: that pair is the one
    const r = await readTokens(user, db)
    if (!r) return false
    if (fresh(r, now)) return r.access
    if (!r.refresh) return false
    const t = await tokenRequest(deps, { grant_type: 'refresh_token', refresh_token: r.refresh, scope: 'offline' })
    if (t === 'refused') {
      // refused, but maybe because a call whose lock ran out spent that token first: its new pair counts
      const again = await readTokens(user, db)
      if (again && again.refresh !== r.refresh && fresh(again, (deps.now ?? Date.now)())) return again.access
      await db.rpc('whoop_refused', { p_user: user, p_previous: r.refresh })
      return false
    }
    if (!t) return null
    // WHOOP has used the old refresh token up: the new pair must be kept, so try more than once
    for (let i = 0; ; i++) {
      try {
        await db.rpc('whoop_save_tokens', { p_user: user, ...tokenArgs(t, now), p_previous: r.refresh })
        break
      } catch (e) {
        if (i >= 2) throw e
      }
    }
    return t.access_token
  } finally {
    await db.rpc('whoop_unlock_refresh', { p_user: user, p_owner: owner }).catch(() => undefined)
  }
}

interface Tokens {
  access_token: string
  refresh_token: string
  expires_in: number
}

/** POSTs to WHOOP's token endpoint. 'refused': WHOOP said no to the grant itself (400 or 401); null: anything else. */
async function tokenRequest({ app, urls = WHOOP_URLS, fetch: f = fetch }: Deps, form: Record<string, string>): Promise<Tokens | 'refused' | null> {
  const res = await f(urls.token, {
    method: 'POST',
    // well inside the refresh lock's 30 s, so a slow answer never outlives the lock
    signal: AbortSignal.timeout(CALL_MS),
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ ...form, client_id: app!.clientId, client_secret: app!.clientSecret }).toString(),
  })
  if (res.status === 400 || res.status === 401) return 'refused'
  if (!res.ok) return null
  const t = (await res.json()) as Partial<Tokens>
  if (typeof t.access_token !== 'string' || typeof t.refresh_token !== 'string' || typeof t.expires_in !== 'number') return null
  return t as Tokens
}

const tokenArgs = (t: Tokens, now: number) => ({
  p_access: t.access_token,
  p_refresh: t.refresh_token,
  p_access_expires: new Date(now + t.expires_in * 1000).toISOString(),
})

// WHOOP sends the browser back -------------------------------------------------------------------

async function callback(req: Request, deps: Deps): Promise<Response> {
  const { app, db, urls = WHOOP_URLS } = deps
  if (!app) return json(503, { message: 'WHOOP isn’t set up on this server' })
  const done = (q: string, fragment = '') => redirect(`${app.doneUrl}?${q}${fragment ? `#${fragment}` : ''}`)
  const p = new URL(req.url).searchParams
  const state = p.get('state') ?? ''
  if (!/^[A-Za-z0-9]{8}$/.test(state)) return done('error=expired')
  let sign: { user_id: string; ret_port: number | null } | undefined
  try {
    sign = (await db.rpc<{ user_id: string; ret_port: number | null }[]>('whoop_take', { p_state: state }))?.[0]
  } catch {
    return done('error=server')
  }
  if (!sign) return done('error=expired')
  const code = p.get('code') ?? ''
  if (p.get('error') || !/^[A-Za-z0-9._~+/=-]{1,1000}$/.test(code)) return done('error=declined')
  try {
    const now = (deps.now ?? Date.now)()
    const t = await tokenRequest(deps, { grant_type: 'authorization_code', code, redirect_uri: app.callbackUrl })
    if (!t || t === 'refused') return done('error=whoop')
    const who = await (deps.fetch ?? fetch)(`${urls.api}/v2/user/profile/basic`, { headers: { authorization: `Bearer ${t.access_token}`, accept: 'application/json' }, signal: AbortSignal.timeout(CALL_MS) })
    // the id alone: the name and email address WHOOP gives with it are never kept
    const member = who.ok ? ((await who.json()) as { user_id?: unknown }).user_id : null
    if (!isId(member)) return done('error=whoop')
    const claim = claimCode()
    await db.rpc('whoop_park', { p_state: state, p_whoop_user: member, p_claim_hash: await sha256Hex(claim), ...tokenArgs(t, now) })
    return done('finish=1', `claim=${claim}${sign.ret_port ? `&port=${sign.ret_port}` : ''}`)
  } catch {
    return done('error=server')
  }
}

// WHOOP's webhooks -------------------------------------------------------------------------------

async function webhook(req: Request, deps: Deps): Promise<Response> {
  const { app, db } = deps
  if (!app) return json(503, { message: 'WHOOP isn’t set up on this server' })
  const text = await readCapped(req, MAX_BODY)
  if (text === null) return json(413, { message: 'Too big' })
  const at = req.headers.get('x-whoop-signature-timestamp') ?? ''
  const signed = req.headers.get('x-whoop-signature') ?? ''
  if (!/^\d{10,16}$/.test(at) || !sameText(signed, await signatureOf(at, text, app.clientSecret))) return json(401, { message: 'Not signed by WHOOP' })
  if (Math.abs((deps.now ?? Date.now)() - Number(at)) > WEBHOOK_MAX_AGE_MS) return json(401, { message: 'Too old' })
  const body = parse(text)
  if (!body || !isId(body.user_id)) return json(400, { message: 'Bad request' })
  // workouts change nothing kept here
  if (typeof body.type !== 'string' || !/^(recovery|sleep)\./.test(body.type)) return json(200, {})
  const work = db
    .rpc<string | null>('whoop_user_of', { p_whoop_user: body.user_id })
    .then((user) => (user ? readDays(user, AGAIN_DAYS, deps) : null))
    .catch(() => console.error('[whoop] a webhook’s read failed'))
  // WHOOP wants its answer within a second; on Deno the work goes on after it
  if (deps.defer) deps.defer(work)
  else await work
  return json(200, {})
}

/** WHOOP's signature: base64 of HMAC-SHA256, keyed with the client secret, over the timestamp and the raw body. */
export async function signatureOf(timestamp: string, body: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(timestamp + body)))))
}

// The days -----------------------------------------------------------------------------------------

/**
 * The rider's last `days` days from WHOOP, kept in place of what was here. 'refused': they must connect again;
 * 'none': WHOOP didn't answer, and nothing here changed (a part of an answer is never kept).
 */
async function readDays(user: string, days: number, deps: Deps): Promise<'ok' | 'refused' | 'none'> {
  const { db } = deps
  const row = await readTokens(user, db)
  if (!row) return 'none'
  const access = await usableToken(user, row, deps)
  if (access === false) return 'refused'
  if (access === null) return 'none'
  const now = (deps.now ?? Date.now)()
  // a night is read by when it began, so a day more than is kept: the first day's own night began the evening before
  const start = new Date(now - (days + 1) * DAY_MS).toISOString()
  const measured = maxHeartRate(access, deps)
  const [recovery, sleep, cycle] = await Promise.all(['/v2/recovery', '/v2/activity/sleep', '/v2/cycle'].map((p) => collection(p, start, access, deps)))
  const max = await measured
  // on its own: a max that can't be read or kept never holds the days back
  if (max !== undefined) await db.rpc('whoop_put_max_hr', { p_user: user, p_whoop_user: Number(row.whoop_user_id), p_max: max }).catch(() => console.error('[whoop] a max heart rate wasn’t kept'))
  if (!recovery || !sleep || !cycle) return 'none'
  // a day's leeway for zones ahead of and behind UTC: only days read whole are put in place of those here
  const from = new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10)
  await db.rpc('whoop_put_health', { p_user: user, p_whoop_user: Number(row.whoop_user_id), p_from: from, p_rows: healthDays(recovery, sleep, cycle).filter((d) => (d.day as string) >= from) })
  return 'ok'
}

/**
 * The member's max heart rate as WHOOP has it, from their body measurements (the height and weight with it are never
 * kept): null when they don't share it or WHOOP has none that makes sense, undefined when WHOOP didn't answer.
 */
async function maxHeartRate(access: string, deps: Deps): Promise<number | null | undefined> {
  const { urls = WHOOP_URLS } = deps
  const res = await (deps.fetch ?? fetch)(`${urls.api}/v2/user/measurement/body`, { headers: { authorization: `Bearer ${access}`, accept: 'application/json' }, signal: AbortSignal.timeout(CALL_MS) }).catch(() => null)
  if (res?.status === 403) return null
  if (!res?.ok) return undefined
  const body = (await res.json().catch(() => null)) as unknown
  return isPlain(body) ? num(body.max_heart_rate, 120, 230, 0) : undefined
}

/** Every record of a collection since `start`, or null when WHOOP didn't answer in full. A scope the rider left out reads as empty. */
async function collection(path: string, start: string, access: string, deps: Deps): Promise<Rec[] | null> {
  const { urls = WHOOP_URLS } = deps
  const out: Rec[] = []
  let next: string | null = null
  for (let i = 0; i < MAX_PAGES; i++) {
    const q = new URLSearchParams({ start, limit: String(PAGE), ...(next ? { nextToken: next } : {}) })
    const res = await (deps.fetch ?? fetch)(`${urls.api}${path}?${q.toString()}`, { headers: { authorization: `Bearer ${access}`, accept: 'application/json' }, signal: AbortSignal.timeout(CALL_MS) }).catch(() => null)
    if (res?.status === 403) return []
    if (!res?.ok) return null
    const page = (await res.json().catch(() => null)) as { records?: unknown; next_token?: unknown } | null
    if (!page || !Array.isArray(page.records)) return null
    out.push(...page.records.filter(isPlain))
    next = typeof page.next_token === 'string' && page.next_token ? page.next_token : null
    if (!next) return out
  }
  return null
}

type Rec = Record<string, unknown>

/**
 * One row a day from WHOOP's recoveries, sleeps and cycles, on the day the night's sleep ended by the rider's clock
 * then. A cycle is WHOOP's day, from one night's sleep to the next, so its strain goes with the morning it began on.
 * Only what WHOOP has scored: a night still pending has no numbers yet, and missing is never zero. HRV is RMSSD in
 * milliseconds. Skin temperature is left out: WHOOP gives degrees, not how far off the rider's usual.
 */
export function healthDays(recoveries: readonly Rec[], sleeps: readonly Rec[], cycles: readonly Rec[]): Rec[] {
  const scored = (r: Rec | undefined): Rec | null => (r && r.score_state === 'SCORED' && isPlain(r.score) ? r.score : null)
  const recoveryOf = new Map(recoveries.map((r) => [r.sleep_id, r]))
  const cycleOf = new Map(cycles.map((c) => [c.id, c]))
  const days = new Map<string, { asleep: number; row: Rec }>()
  for (const s of sleeps) {
    if (s.nap === true) continue
    const day = localDay(s.end, s.timezone_offset)
    if (!day) continue
    const night = scored(s)
    const rec = scored(recoveryOf.get(s.id))
    const cycle = scored(cycleOf.get(s.cycle_id))
    const stage = night && isPlain(night.stage_summary) ? night.stage_summary : {}
    const secs = (k: string) => {
      const v = stage[k]
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v / 1000) : null
    }
    const light = secs('total_light_sleep_time_milli')
    const deep = secs('total_slow_wave_sleep_time_milli')
    const rem = secs('total_rem_sleep_time_milli')
    const asleep = light !== null && deep !== null && rem !== null ? light + deep + rem : null
    const row: Rec = { day }
    const put = (k: string, v: number | null) => {
      if (v !== null) row[k] = v
    }
    put('recovery', num(rec?.recovery_score, 0, 100, 0))
    put('hrv', num(rec?.hrv_rmssd_milli, 1, 500, 1))
    put('restingHr', num(rec?.resting_heart_rate, 20, 150, 0))
    put('sleepSpo2Avg', num(rec?.spo2_percentage, 50, 100, 1))
    put('sleepS', asleep)
    put('lightS', light)
    put('deepS', deep)
    put('remS', rem)
    put('awakeS', secs('total_awake_time_milli'))
    put('sleepScore', num(night?.sleep_performance_percentage, 0, 100, 0))
    put('sleepBreathsAvg', num(night?.respiratory_rate, 4, 60, 1))
    put('strain', num(cycle?.strain, 0, 21, 1))
    if (Object.keys(row).length === 1) continue
    // two sleeps that aren't naps ending on one day (a night split in two): the one with a recovery, else the longer
    const had = days.get(day)
    const better = !had || (row.recovery !== undefined && had.row.recovery === undefined) || (row.recovery !== undefined) === (had.row.recovery !== undefined) && (asleep ?? 0) > had.asleep
    if (better) days.set(day, { asleep: asleep ?? 0, row })
  }
  return [...days.values()].map((d) => d.row).sort((a, b) => ((a.day as string) < (b.day as string) ? -1 : 1))
}

const num = (v: unknown, lo: number, hi: number, places: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 10 ** places) / 10 ** places : null

/** 'YYYY-MM-DD' on the clock `offset` ("-05:00", or "Z") says, or null. */
function localDay(at: unknown, offset: unknown): string | null {
  const ms = typeof at === 'string' ? Date.parse(at) : NaN
  if (!Number.isFinite(ms)) return null
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(typeof offset === 'string' ? offset : '')
  if (!m && offset !== 'Z') return null
  const mins = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0
  return new Date(ms + mins * 60_000).toISOString().slice(0, 10)
}

// Bits ----------------------------------------------------------------------------------------------

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
const isPlain = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)

function parse(text: string): Rec | null {
  try {
    const v = JSON.parse(text) as unknown
    return isPlain(v) ? v : null
  } catch {
    return null
  }
}

function randomToken(bytes: number): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Open to any origin: the rider's session is the key, and no cookie is involved. */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
}

/** The request's body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  const length = Number(req.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > max) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    n += value.byteLength
    if (n > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** Constant-time comparison of two strings. */
function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/** Random characters from `alphabet` (none likelier than another). */
function pick(alphabet: string, length: number): string {
  const top = 256 - (256 % alphabet.length)
  let out = ''
  while (out.length < length) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < top && out.length < length) out += alphabet[b % alphabet.length]
  return out
}

/** A sign-in's state: exactly eight characters, WHOOP's rule for one an app makes itself. */
const stateCode = () => pick('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 8)

/** A sign-in's claim: ten letters and digits nobody misreads (no I, L, O, 0 or 1), easy to type off a page. */
const CLAIM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CLAIM_LENGTH = 10
const claimCode = () => pick(CLAIM_ALPHABET, CLAIM_LENGTH)

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } })
}
