// CrankHog's intervals.icu server, for the web and iPhone apps: the Mac app
// asks intervals.icu itself with the rider's own API key
// (src/main/integrations/intervals.ts), and a page has nowhere safe to keep
// one. intervals.icu's API terms want an app many people use to sign each of
// them in rather than take their keys, so this does. Two doors:
//
// - POST { op } from a signed-in rider's app (its CrankHog session in
//   Authorization; any origin may ask, CORS being open, since the session is
//   the key). 'start' answers with intervals.icu's consent page (ten sign-ins
//   an hour at most); 'finish' links the account a callback parked, with the
//   one-time claim the rider's browser was given, only for the CrankHog account
//   that started it, as WHOOP's does; 'disconnect' tells intervals.icu and
//   forgets the token. 'activities' and 'planned' read a range of days,
//   'putWorkout' and 'deleteWorkout' keep a planned session CrankHog sent there.
// - GET /callback, where intervals.icu sends the rider's browser back: the code
//   is swapped for a token (parked in Vault under the sign-in, never sent to an
//   app) and the browser goes on to crankhog.app/intervals/ with the claim in
//   the URL's fragment.
//
// Nothing read is kept here: it passes through, trimmed to the fields the app
// uses (src/core/sport/intervals-wire.ts reads them), with where intervals.icu
// got each activity left on it. Only a session CrankHog made may be written or
// removed. An intervals.icu token doesn't run out and there's no refresh; one
// it refuses marks the link, and the rider connects again.
//
// Plain web APIs only (Request, Response, fetch, crypto), so the tests run it
// under Node; index.ts serves it on Supabase's Deno runtime. The database is
// reached through `Db`: security-definer functions in
// supabase/migrations/*_intervals_account.sql, as service_role.

export interface IntervalsApp {
  clientId: string
  clientSecret: string
  /** Where intervals.icu sends the browser back: exactly a redirect URL set on the app there. */
  callbackUrl: string
  /** The page the browser lands on afterwards (crankhog.app/intervals/), with ?finish=1#claim=… or ?error=… */
  doneUrl: string
}

export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

export interface IntervalsUrls {
  authorize: string
  token: string
  api: string
}

export const INTERVALS_URLS: IntervalsUrls = {
  authorize: 'https://intervals.icu/oauth/authorize',
  token: 'https://intervals.icu/api/oauth/token',
  api: 'https://intervals.icu/api/v1',
}

/** Completed activities to read, and the calendar to read and put planned sessions on. Never wellness, chats or settings. */
export const SCOPES = 'ACTIVITY:READ,CALENDAR:WRITE'

export interface Deps {
  app: IntervalsApp | null
  db: Db
  urls?: IntervalsUrls
  fetch?: typeof fetch
}

/** A planned session with all its steps. */
const MAX_BODY = 32_000
/** 92 days of activities as intervals.icu sends them, every field and all. */
const MAX_ANSWER = 24_000_000
const CALL_MS = 25_000
const MAX_RANGE_DAYS = 92

type Rec = Record<string, unknown>

/** What the app reads of each (src/core/sport/intervals-wire.ts); the rest never leaves here. */
export const ACTIVITY_FIELDS = ['id', 'start_date_local', 'start_date', 'type', 'name', 'moving_time', 'distance', 'average_heartrate', 'max_heartrate', 'icu_training_load', 'source', 'external_id', 'total_elevation_gain', 'elapsed_time', 'icu_average_watts', 'icu_weighted_avg_watts', 'icu_rolling_ftp', 'trainer', 'icu_hr_zone_times', 'icu_hr_zones', 'lthr', 'athlete_max_hr'] as const
export const EVENT_FIELDS = ['id', 'category', 'start_date_local', 'name', 'type', 'description', 'workout_file_base64', 'external_id', 'moving_time', 'icu_training_load'] as const

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  // the web and iPhone apps call from a page: the browser asks first
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path.endsWith('/callback')) return req.method === 'GET' ? callback(req, deps) : json(405, { message: 'GET only' })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  return op(req, deps)
}

// The rider's app ------------------------------------------------------------------------------

async function op(req: Request, deps: Deps): Promise<Response> {
  const { app, db } = deps
  if (!app) return json(503, { message: 'intervals.icu isn’t set up on this server' })
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first' })
  const text = await readCapped(req, MAX_BODY)
  if (text === null) return json(413, { message: 'Too big' })
  const body = parse(text)
  if (!body) return json(400, { message: 'Bad request' })
  try {
    switch (body.op) {
      case 'start': {
        const url = await start(user, deps)
        return url ? json(200, { url }) : json(429, { message: 'Too many tries at connecting intervals.icu just now: wait a while and try again' })
      }
      case 'finish':
        return await finish(user, body.claim, deps)
      case 'disconnect':
        return json(200, await disconnect(user, deps))
      case 'activities':
      case 'planned':
        return await range(user, body.op, body.oldest, body.newest, deps)
      case 'putWorkout':
        return await putWorkout(user, body.eventId, body.workout, deps)
      case 'deleteWorkout':
        return await deleteWorkout(user, body.eventId, deps)
    }
  } catch {
    return json(502, { message: 'intervals.icu or the database didn’t answer' })
  }
  return json(400, { message: 'Bad request' })
}

async function start(user: string, { app, db, urls = INTERVALS_URLS }: Deps): Promise<string | null> {
  const state = stateCode()
  if ((await db.rpc<string>('intervals_begin', { p_user: user, p_state: state })) === 'too-many') return null
  const q = new URLSearchParams({ client_id: app!.clientId, redirect_uri: app!.callbackUrl, scope: SCOPES, state })
  return `${urls.authorize}?${q.toString()}`
}

/** Links the intervals.icu account a callback parked, for the CrankHog account that started the sign-in. */
async function finish(user: string, claim: unknown, deps: Deps): Promise<Response> {
  const code = typeof claim === 'string' ? claim.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  if (!new RegExp(`^[${CLAIM_ALPHABET}]{${CLAIM_LENGTH}}$`).test(code)) return json(400, { message: 'That code isn’t one CrankHog gave' })
  const status = await deps.db.rpc<string>('intervals_finish', { p_user: user, p_claim_hash: await sha256Hex(code) })
  if (status === 'ok') return json(200, { connected: true })
  if (status === 'taken') return json(409, { message: 'That intervals.icu account is connected to another CrankHog account. Disconnect it there first' })
  if (status === 'mismatch') return json(403, { message: 'This intervals.icu sign-in was started from another CrankHog account, so it wasn’t connected here. Connect from your own Settings → Connections' })
  return json(410, { message: 'That sign-in has run out: connect intervals.icu again' })
}

/** Tells intervals.icu, then forgets the token whatever it said. */
async function disconnect(user: string, deps: Deps): Promise<{ connected: false; intervals: 'removed' | 'not-reached' | 'none' }> {
  const token = await deps.db.rpc<string | null>('intervals_token', { p_user: user })
  if (!token) {
    await deps.db.rpc('intervals_unlink', { p_user: user })
    return { connected: false, intervals: 'none' }
  }
  const res = await ask(deps, token, '/disconnect-app', { method: 'DELETE' }).catch(() => null)
  await deps.db.rpc('intervals_unlink', { p_user: user })
  // refused already: the rider took CrankHog off there
  return { connected: false, intervals: res && (res.ok || res.status === 401 || res.status === 403) ? 'removed' : 'not-reached' }
}

// intervals.icu, as the rider --------------------------------------------------------------------

const ask = ({ fetch: f = fetch, urls = INTERVALS_URLS }: Deps, token: string, path: string, init: RequestInit = {}) =>
  f(`${urls.api}${path}`, { ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(CALL_MS) })

/** Runs a call with the rider's token; a Response when there's none, or intervals.icu won't have it. */
async function asRider(user: string, deps: Deps, call: (token: string) => Promise<Response>): Promise<{ res: Response } | { answer: Response }> {
  const token = await deps.db.rpc<string | null>('intervals_token', { p_user: user })
  if (!token) return { answer: json(409, { message: 'Connect intervals.icu in Settings → Connections first' }) }
  const res = await call(token)
  if (res.status === 401) {
    await deps.db.rpc('intervals_refused', { p_user: user, p_token: token })
    return { answer: json(409, { message: 'intervals.icu needs you to connect again, in Settings → Connections' }) }
  }
  if (res.status === 403) return { answer: json(403, { message: 'intervals.icu wouldn’t allow that: connect it again and leave every box ticked' }) }
  if (res.status === 429) return { answer: json(429, { message: 'intervals.icu is busy with too many requests just now: try again in a few minutes' }) }
  return { res }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

async function range(user: string, what: 'activities' | 'planned', oldest: unknown, newest: unknown, deps: Deps): Promise<Response> {
  if (typeof oldest !== 'string' || typeof newest !== 'string' || !DAY.test(oldest) || !DAY.test(newest)) return json(400, { message: 'Bad request' })
  const days = (Date.parse(newest) - Date.parse(oldest)) / 86_400_000
  if (!(days >= 0 && days <= MAX_RANGE_DAYS)) return json(400, { message: `Ask for ${MAX_RANGE_DAYS} days at most` })
  const q = new URLSearchParams({ oldest, newest, ...(what === 'planned' ? { category: 'WORKOUT', ext: 'zwo' } : {}) })
  const got = await asRider(user, deps, (token) => ask(deps, token, `/athlete/0/${what === 'planned' ? 'events' : 'activities'}?${q.toString()}`))
  if ('answer' in got) return got.answer
  if (!got.res.ok) return json(502, { message: 'intervals.icu didn’t answer' })
  const text = await readCapped(got.res, MAX_ANSWER)
  if (text === null) return json(502, { message: 'intervals.icu sent more than CrankHog can read at once' })
  const rows = JSON.parse(text) as unknown
  if (!Array.isArray(rows)) return json(502, { message: 'intervals.icu sent something CrankHog can’t read' })
  const fields = what === 'planned' ? EVENT_FIELDS : ACTIVITY_FIELDS
  return json(200, { rows: rows.filter(isPlain).map((r) => Object.fromEntries(fields.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]]))) })
}

const EVENT_ID = /^[A-Za-z0-9_-]{1,40}$/
/** CrankHog's mark on every session it sends: only those may be written. */
const OURS = /^freegaz-plan-[A-Za-z0-9_-]{1,80}$/

async function putWorkout(user: string, eventId: unknown, workout: unknown, deps: Deps): Promise<Response> {
  if (!isPlain(workout) || typeof workout.external_id !== 'string' || !OURS.test(workout.external_id)) return json(400, { message: 'Bad request' })
  if (eventId !== undefined && !(typeof eventId === 'string' && EVENT_ID.test(eventId))) return json(400, { message: 'Bad request' })
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : null)
  const n = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null)
  const start = s(workout.start_date_local, 19)
  const name = s(workout.name, 200)
  const type = s(workout.type, 20)
  const description = s(workout.description, 20_000)
  if (!start || !/^\d{4}-\d{2}-\d{2}T00:00:00$/.test(start) || !name || !type || description === null) return json(400, { message: 'Bad request' })
  const seconds = n(workout.moving_time, 86_400)
  const load = n(workout.icu_training_load, 2000)
  const body = JSON.stringify({ category: 'WORKOUT', start_date_local: start, type, name, description, external_id: workout.external_id, ...(seconds ? { moving_time: seconds } : {}), ...(load !== null ? { icu_training_load: load } : {}) })
  const got = await asRider(user, deps, async (token) => {
    if (typeof eventId === 'string') {
      const { there, mine } = await eventThere(deps, token, eventId)
      if (there.ok && mine) return ask(deps, token, `/athlete/0/events/${eventId}`, { method: 'PUT', body })
      // deleted there since, or the number is another session's now, the rider's or their coach's: made again, never over it
      if (!there.ok && there.status !== 404) return there
    }
    return ask(deps, token, '/athlete/0/events', { method: 'POST', body })
  })
  if ('answer' in got) return got.answer
  if (!got.res.ok) return json(502, { message: 'intervals.icu didn’t take that session' })
  const id = (JSON.parse((await readCapped(got.res, 1_000_000)) ?? 'null') as { id?: unknown } | null)?.id
  if (typeof id !== 'number' && typeof id !== 'string') return json(502, { message: 'intervals.icu didn’t say where it put that session' })
  return json(200, { eventId: String(id) })
}

/** The session with that number on intervals.icu, and whether CrankHog put it there. */
async function eventThere(deps: Deps, token: string, eventId: string): Promise<{ there: Response; mine: boolean }> {
  const there = await ask(deps, token, `/athlete/0/events/${eventId}`)
  if (!there.ok) return { there, mine: false }
  const ext = (JSON.parse((await readCapped(there, 1_000_000)) ?? 'null') as { external_id?: unknown } | null)?.external_id
  return { there, mine: typeof ext === 'string' && OURS.test(ext) }
}

async function deleteWorkout(user: string, eventId: unknown, deps: Deps): Promise<Response> {
  if (typeof eventId !== 'string' || !EVENT_ID.test(eventId)) return json(400, { message: 'Bad request' })
  let mine = true
  const got = await asRider(user, deps, async (token) => {
    // only a session CrankHog put there: never one the rider or their coach made
    const event = await eventThere(deps, token, eventId)
    const { there } = event
    if (!there.ok) return there
    mine = event.mine
    return mine ? ask(deps, token, `/athlete/0/events/${eventId}`, { method: 'DELETE' }) : there
  })
  if ('answer' in got) return got.answer
  if (!mine) return json(403, { message: 'That session isn’t one CrankHog put on intervals.icu' })
  // gone already counts as done
  return got.res.ok || got.res.status === 404 ? json(200, { ok: true }) : json(502, { message: 'intervals.icu didn’t answer' })
}

// intervals.icu sends the browser back --------------------------------------------------------------

async function callback(req: Request, deps: Deps): Promise<Response> {
  const { app, db, urls = INTERVALS_URLS } = deps
  if (!app) return json(503, { message: 'intervals.icu isn’t set up on this server' })
  const done = (q: string, fragment = '') => redirect(`${app.doneUrl}?${q}${fragment ? `#${fragment}` : ''}`)
  const p = new URL(req.url).searchParams
  const state = p.get('state') ?? ''
  if (!/^[A-Za-z0-9]{32}$/.test(state)) return done('error=expired')
  try {
    if (!(await db.rpc<boolean>('intervals_take', { p_state: state }))) return done('error=expired')
  } catch {
    return done('error=server')
  }
  const code = p.get('code') ?? ''
  if (p.get('error') || !/^[A-Za-z0-9._~+/=-]{1,1000}$/.test(code)) return done('error=declined')
  try {
    const res = await (deps.fetch ?? fetch)(urls.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, code }).toString(),
      signal: AbortSignal.timeout(CALL_MS),
    })
    const t = res.ok ? ((await res.json()) as { access_token?: unknown; athlete?: { id?: unknown } }) : null
    const athlete = t?.athlete?.id
    // the id alone: the name intervals.icu gives with it is never kept
    if (typeof t?.access_token !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(String(athlete ?? ''))) return done('error=intervals')
    const claim = claimCode()
    await db.rpc('intervals_park', { p_state: state, p_athlete: String(athlete), p_claim_hash: await sha256Hex(claim), p_token: t.access_token })
    return done('finish=1', `claim=${claim}`)
  } catch {
    return done('error=server')
  }
}

// Bits ----------------------------------------------------------------------------------------------

const isPlain = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)

function parse(text: string): Rec | null {
  try {
    const v = JSON.parse(text) as unknown
    return isPlain(v) ? v : null
  } catch {
    return null
  }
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

/** A body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(req: Request | Response, max: number): Promise<string | null> {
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

/** Random characters from `alphabet` (none likelier than another). */
function pick(alphabet: string, length: number): string {
  const top = 256 - (256 % alphabet.length)
  let out = ''
  while (out.length < length) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < top && out.length < length) out += alphabet[b % alphabet.length]
  return out
}

const stateCode = () => pick('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 32)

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
