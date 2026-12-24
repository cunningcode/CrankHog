// CrankHog's Garmin Connect server: the only place CrankHog's Garmin client
// secret is used and Garmin tokens are kept (Garmin's rules: the code swap and
// refreshes happen on a server, never in an app). Four doors:
//
// - POST { op: 'start' | 'finish' | 'disconnect' | 'sendWorkout' | 'removeWorkout' | 'sendCourse' |
//   'removeCourse' } from a signed-in rider's app (its CrankHog session in
//   Authorization; any origin may ask, CORS being open, since the session is the
//   key). Start makes a PKCE verifier, keeps it here, and answers with Garmin's
//   consent page to open (ten sign-ins an hour at most). Finish links the
//   account a callback parked, with the one-time claim the rider's browser was
//   given, only for the CrankHog account that started it: a consent link sent to
//   someone else never links their Garmin to the sender. Disconnect tells Garmin (DELETE registration, refreshing the token
//   first when it's stale) and deletes the tokens, the activities and the
//   rider's synced copies. sendWorkout puts a workout the app built
//   (core/workout/garmin-workout.ts) in the rider's Garmin Connect and on its
//   day there (Training API: create, then schedule), or with no day only in
//   their Garmin workouts (a library workout sent from the builder), in place
//   of the copy sent before when given its id; removeWorkout takes one sent
//   before away;
//   sendCourse and removeCourse do the same for a route (Courses API,
//   core/routes/garmin-course.ts), which Garmin syncs to the rider's devices.
//   Each workout sent names what it's for (`key`), and one Garmin workout is
//   kept per key (garmin_workouts), so two devices never leave two.
// - GET /callback, where Garmin sends the rider's browser back: the code is
//   swapped for tokens (parked in Vault under the sign-in, never sent to an
//   app), the rider's Garmin id and permissions are read, and the browser goes on
//   to crankhog.app/garmin/ with a one-time claim in the URL's fragment (and the
//   Mac app's loopback port, for the page to hand it over).
// - POST /webhook/<GARMIN_WEBHOOK_SECRET>, the URL set in Garmin's API Tools,
//   compared in constant time (the client id in Garmin's header isn't a secret:
//   every consent link shows it), where Garmin pushes activities, their details,
//   deregistrations and permission changes, and (Health API) each day's sleep,
//   overnight HRV, resting heart rate, stress, Body Battery and VO2 max, of
//   which a few numbers a day are kept (`healthRows`), and the one-time links to
//   activity files (`activityFiles`): every activity's FIT file recorded on a
//   device is fetched into the rider's own storage as garmin/<id>.fit and kept
//   as long as the connection (race pace reads a ride's; Ray, December 2026: "shouldnt everything be kept as long as
//   we are connected?"), and read once for what only it holds
//   (`keepActivityFiles`, handler-detail.ts `fitDetail`); everything goes when
//   they disconnect. Answered 200 at once, as Garmin requires; the work carries
//   on after (`defer`). Each activity's summary numbers go on its row
//   (core/sport/garmin-activity.ts `GarminSummary`), with the seconds at each
//   heart rate from its samples; the samples themselves, GPS track and all, go
//   to the rider's own storage as garmin/detail/<id>.json.gz, and the FIT
//   file's laps, lengths and running dynamics as garmin/detail/<id>.fit.json.gz,
//   kept as long as the connection (handler-detail.ts). A deregistration or permission change is never taken
//   on its word: Garmin is asked for the rider's permissions with their own
//   token, and only its answer (or its refusal of the token) counts.
// - POST /sweep/<GARMIN_SWEEP_SECRET>, called hourly by pg_cron (answered at once, the work after): FIT files past
//   every file of a rider's no longer connected goes (or left from an earlier connection), and old sign-ins; and the copies of Garmin
//   activities a rider shared with friends (core/community/garmin-share.ts, community/garmin-<start ms>.json.gz,
//   written by the rider's own device) that no row names any more or whose rider isn't connected.
//
// Plain web APIs only (Request, Response, fetch, crypto), so the tests run it
// under Node; index.ts serves it on Supabase's Deno runtime, and hands it the
// FIT reader (fit-file-parser, from npm there). The database is
// reached through `Db`: security-definer functions in
// supabase/migrations/*_garmin.sql, as service_role.

import { DETAIL_VERSION, detailPath, fitDetail, fitDetailPath, gzipJson, samplesDetail, sessionRow, summaryExtras, type ParsedFit, type StreamsFile } from './handler-detail.ts'

export interface GarminApp {
  clientId: string
  clientSecret: string
  /** Where Garmin sends the browser back: exactly the OAuth redirect URL set in Garmin's developer portal. */
  callbackUrl: string
  /** The page the browser lands on afterwards (crankhog.app/garmin/), with ?finish=1#claim=… or ?error=… */
  doneUrl: string
  /** The last part of the webhook's URL, at least 32 characters; without it Garmin's pushes aren't taken. */
  webhookSecret?: string | null
  /** The last part of the hourly sweep's URL (a secret of its own, so the one Garmin holds can't run it); without it, no sweep. */
  sweepSecret?: string | null
}

export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

export interface GarminUrls {
  authorize: string
  token: string
  userId: string
  permissions: string
  registration: string
  /** Training API: a new workout (POST), one workout by id (`/{id}`: DELETE), and a workout on a day (POST). */
  workoutCreate: string
  workout: string
  schedule: string
  /** Courses API: a new course (POST), one course by id (`/{id}`: DELETE). */
  course: string
}

export const GARMIN_URLS: GarminUrls = {
  authorize: 'https://connect.garmin.com/oauth2Confirm',
  token: 'https://diauth.garmin.com/di-oauth2-service/oauth/token',
  userId: 'https://apis.garmin.com/partner-gateway/rest/user/id',
  permissions: 'https://apis.garmin.com/partner-gateway/rest/user/permissions',
  registration: 'https://apis.garmin.com/partner-gateway/rest/user/registration',
  workoutCreate: 'https://apis.garmin.com/workoutportal/workout/v2',
  workout: 'https://apis.garmin.com/training-api/workout/v2',
  schedule: 'https://apis.garmin.com/training-api/schedule',
  course: 'https://apis.garmin.com/training-api/courses/v1/course',
}

/** The rider's own storage folder (the `crankhog` bucket, `<user id>/…`), as the service role reaches it. */
export interface FileStore {
  put(path: string, bytes: Uint8Array): Promise<void>
  /** Files directly under `prefix`, with when each was made (ms). */
  list(prefix: string): Promise<{ name: string; createdAt: number }[]>
  remove(paths: readonly string[]): Promise<void>
}

export interface Deps {
  app: GarminApp | null
  db: Db
  /** Where activity files go; without it they're left (tests, a server set up without Storage). */
  files?: FileStore
  urls?: GarminUrls
  fetch?: typeof fetch
  /** Work that goes on after the answer (EdgeRuntime.waitUntil). */
  defer?: (work: Promise<unknown>) => void
  now?: () => number
  /** Waiting for another call's refresh (tests make it instant). */
  sleep?: (ms: number) => Promise<void>
  /** Reads a FIT file (fit-file-parser in 'list' mode); without it activity files are kept but not read. */
  decodeFit?: (bytes: Uint8Array) => Promise<ParsedFit>
}

const MAX_OP_BODY = 2_000
/** A workout of 100 steps is well under this, and a course of 10,000 points (about 70 bytes each) under it too. */
const MAX_WORKOUT_BODY = 1_000_000
/** An activity's details hold a sample a second, so a long ride's push is big; past this it's refused. */
const MAX_PUSH_BODY = 40_000_000
/** Refresh a token this close to its end (Garmin's advice: 600 s or more). */
const REFRESH_EARLY_MS = 15 * 60_000
/** Garmin users one push is read for, and pushes worked on at once. */
const MAX_USERS_PER_PUSH = 500
const PUSH_CONCURRENCY = 4

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  // the web and iPhone apps call from a page: the browser asks first
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path.endsWith('/callback')) return req.method === 'GET' ? callback(req, deps) : json(405, { message: 'GET only' })
  const hook = /\/(webhook|sweep)(?:\/([^/]*))?$/.exec(path)
  if (hook) {
    if (req.method !== 'POST') return json(405, { message: 'POST only' })
    return hook[1] === 'webhook' ? webhook(req, hook[2] ?? '', deps) : sweep(hook[2] ?? '', deps)
  }
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  return op(req, deps)
}

// The rider's app ------------------------------------------------------------------------------

async function op(req: Request, deps: Deps): Promise<Response> {
  const { app, db } = deps
  if (!app) return json(503, { message: 'Garmin Connect isn’t set up on this server' })
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first' })
  const text = await readCapped(req, MAX_WORKOUT_BODY)
  if (text === null) return json(413, { message: 'Too big' })
  let body: { op?: unknown; workout?: unknown; date?: unknown; replace?: unknown; workoutId?: unknown; course?: unknown; courseId?: unknown; key?: unknown; port?: unknown; claim?: unknown }
  try {
    body = JSON.parse(text) as typeof body
  } catch {
    return json(400, { message: 'Bad request' })
  }
  if (!isPlain(body)) return json(400, { message: 'Bad request' })
  if (text.length > MAX_OP_BODY && body.op !== 'sendWorkout' && body.op !== 'sendCourse') return json(413, { message: 'Too big' })
  try {
    if (body.op === 'start') {
      const url = await start(user, body.port, deps)
      return url ? json(200, { url }) : json(429, { message: 'Too many tries at connecting Garmin just now: wait a while and try again' })
    }
    if (body.op === 'finish') return await finish(user, body.claim, deps)
    if (body.op === 'check') return await checkNow(user, deps)
    if (body.op === 'disconnect') return json(200, await disconnect(user, deps))
    if (body.op === 'sendWorkout') return await sendWorkout(user, body, deps)
    if (body.op === 'removeWorkout') return await removeWorkout(user, body, deps)
    if (body.op === 'sendCourse') return await sendCourse(user, body, deps)
    if (body.op === 'removeCourse') return await removeCourse(user, body, deps)
  } catch {
    return json(502, { message: 'Garmin or the database didn’t answer' })
  }
  return json(400, { message: 'Bad request' })
}

// Workouts to the rider's Garmin (Training API) -------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

/** The rider's token for a Training API call, or a response saying why there isn't one. */
async function trainingToken(user: string, deps: Deps): Promise<string | Response> {
  const rows = await deps.db.rpc<TokenRow[]>('garmin_tokens', { p_user: user })
  const row = rows?.[0]
  if (!row) return json(409, { message: 'Garmin Connect isn’t connected' })
  const access = await usableToken(user, row, deps)
  if (access === false) return json(401, { message: 'Garmin needs you to connect again: disconnect and connect Garmin Connect in Settings → Connections' })
  return access ?? json(502, { message: 'Garmin didn’t answer' })
}

/** Garmin's refusal in the rider's words (412: they didn't allow workouts, or courses; 429: too many today). */
async function garminRefused(res: Response, what: 'workout' | 'course' = 'workout'): Promise<Response> {
  if (res.status === 412) return json(412, { message: `Garmin isn’t letting CrankHog send ${what}s: allow ${what === 'course' ? 'Courses' : 'Workouts'} for CrankHog in Garmin Connect, under Connected apps` })
  if (res.status === 429) return json(429, { message: `Garmin has had enough ${what}s from you for now. Try again later` })
  if (res.status === 401 || res.status === 403) return json(401, { message: 'Garmin needs you to connect again: disconnect and connect Garmin Connect in Settings → Connections' })
  let detail = ''
  try {
    const b = (await res.json()) as { message?: unknown; errorMessage?: unknown }
    const m = typeof b.errorMessage === 'string' ? b.errorMessage : typeof b.message === 'string' ? b.message : ''
    detail = m ? `: ${m.slice(0, 200)}` : ''
  } catch {
    // no words from Garmin
  }
  return json(502, { message: `Garmin didn’t take the ${what}${detail}` })
}

const keyOf = (v: unknown): string | null => (typeof v === 'string' && v.length >= 1 && v.length <= 400 ? v : null)

async function sendWorkout(user: string, body: { workout?: unknown; date?: unknown; replace?: unknown; key?: unknown }, deps: Deps): Promise<Response> {
  const w = body.workout
  // no day (left out or null): the workout goes only into the rider's Garmin workouts, for them to send to a device there
  const date = body.date === undefined || body.date === null ? null : body.date
  if (!w || typeof w !== 'object' || Array.isArray(w) || (date !== null && (typeof date !== 'string' || !DAY.test(date)))) return json(400, { message: 'Bad request' })
  const workout = w as Record<string, unknown>
  if (typeof workout.workoutName !== 'string' || !Array.isArray(workout.segments)) return json(400, { message: 'Bad request' })
  const { db } = deps
  const token = await trainingToken(user, deps)
  if (typeof token !== 'string') return token
  const auth = { authorization: `Bearer ${token}`, accept: 'application/json' }
  // one send of a key at a time: two devices sending the same session in the same second wait their turn, and the
  // second replaces the first's copy rather than leaving two
  const key = keyOf(body.key)
  const sender = randomToken(12)
  if (key && !(await claimKey(user, key, sender, deps))) return json(409, { message: 'It’s being sent to Garmin already: try again in a moment' })
  try {
    return await sendClaimed(user, key, workout, date as string | null, body.replace, auth, deps)
  } finally {
    if (key) await db.rpc('garmin_release_workout', { p_user: user, p_key: key, p_sender: sender }).catch(() => undefined)
  }
}

/** One Garmin call of a send or removal: well inside the key's claim, which lasts CLAIM_SECONDS (four calls at most). */
const GARMIN_CALL_MS = 15_000
const CLAIM_SECONDS = 90
const timed = (init: RequestInit): RequestInit => ({ ...init, signal: AbortSignal.timeout(GARMIN_CALL_MS) })

/** Takes the key's send (or removal) for this call, waiting up to ten seconds for another's to finish. */
async function claimKey(user: string, key: string, sender: string, deps: Deps): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  for (let i = 0; i < 20; i++) {
    if (await deps.db.rpc<boolean>('garmin_claim_workout', { p_user: user, p_key: key, p_sender: sender, p_seconds: CLAIM_SECONDS })) return true
    await sleep(500)
  }
  return false
}

async function sendClaimed(user: string, key: string | null, workout: Record<string, unknown>, date: string | null, replace: unknown, auth: Record<string, string>, deps: Deps): Promise<Response> {
  const { urls = GARMIN_URLS, db } = deps
  const f = deps.fetch ?? fetch
  // the copies sent before (the one the app names, and the one this server has for the key, which another device may
  // have sent) go once the new one is on its day (or made, with no day): a refusal leaves the old one where it was
  const mapped = key ? await db.rpc<number | string | null>('garmin_workout_of', { p_user: user, p_key: key }) : null
  const before = new Set([replace, mapped === null ? null : Number(mapped)].filter(isId))
  // Garmin fills in its own ids and estimates
  const clean = Object.fromEntries(Object.entries(workout).filter(([k]) => k !== 'workoutId' && k !== 'ownerId'))
  const made = await f(urls.workoutCreate, timed({ method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(clean) }))
  if (!made.ok) return garminRefused(made)
  const workoutId = ((await made.json()) as { workoutId?: unknown }).workoutId
  if (!isId(workoutId)) return json(502, { message: 'Garmin didn’t say which workout it made' })
  if (date === null) {
    if (key) await db.rpc('garmin_set_workout', { p_user: user, p_key: key, p_workout: workoutId })
    await dropBefore(before, workoutId, auth, deps)
    return json(200, { workoutId, scheduleId: null })
  }
  const placed = await f(urls.schedule, timed({ method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ workoutId, date }) }))
  if (!placed.ok) {
    // a workout off the calendar is no use to the rider, and the next try would leave another: it goes (the copy before
    // stays, mapped as it was)
    await f(`${urls.workout}/${workoutId}`, timed({ method: 'DELETE', headers: auth })).catch(() => undefined)
    return garminRefused(placed)
  }
  if (key) await db.rpc('garmin_set_workout', { p_user: user, p_key: key, p_workout: workoutId })
  await dropBefore(before, workoutId, auth, deps)
  const scheduleId = await placed
    .json()
    .then((b: unknown) => (b && typeof b === 'object' ? (b as { scheduleId?: unknown }).scheduleId : typeof b === 'number' ? b : null))
    .catch(() => null)
  return json(200, { workoutId, scheduleId: isId(scheduleId) ? scheduleId : null })
}

/** The copies sent before a new one: gone already is gone; one Garmin keeps refusing to delete stays there, the new copy in its place. */
async function dropBefore(before: Set<number>, workoutId: number, auth: Record<string, string>, deps: Deps): Promise<void> {
  const { urls = GARMIN_URLS } = deps
  const f = deps.fetch ?? fetch
  for (const id of before) {
    if (id === workoutId) continue
    await f(`${urls.workout}/${id}`, timed({ method: 'DELETE', headers: auth })).catch(() => undefined)
  }
}

async function removeWorkout(user: string, body: { workoutId?: unknown; key?: unknown }, deps: Deps): Promise<Response> {
  const { urls = GARMIN_URLS, db } = deps
  const f = deps.fetch ?? fetch
  if (!isId(body.workoutId)) return json(400, { message: 'Bad request' })
  const token = await trainingToken(user, deps)
  if (typeof token !== 'string') return token
  // with a key: everything kept for it goes (another device may have sent it since), taking the key's turn so a send
  // under way isn't left behind. Without one (a retry of a removal that failed): that workout alone, and the key's
  // record, which may be a newer copy sent since, is left as it is
  const key = keyOf(body.key)
  const sender = randomToken(12)
  if (key && !(await claimKey(user, key, sender, deps))) return json(409, { message: 'It’s being sent to Garmin just now: try again in a moment' })
  try {
    const mapped = key ? await db.rpc<number | string | null>('garmin_workout_of', { p_user: user, p_key: key }) : null
    for (const id of new Set([body.workoutId, mapped === null ? null : Number(mapped)].filter(isId))) {
      const res = await f(`${urls.workout}/${id}`, timed({ method: 'DELETE', headers: { authorization: `Bearer ${token}` } }))
      // gone already (deleted in Garmin Connect) is gone
      if (!res.ok && res.status !== 404) return garminRefused(res)
    }
    if (key) await db.rpc('garmin_set_workout', { p_user: user, p_key: key, p_workout: null })
    return json(200, { removed: true })
  } finally {
    if (key) await db.rpc('garmin_release_workout', { p_user: user, p_key: key, p_sender: sender }).catch(() => undefined)
  }
}

async function sendCourse(user: string, body: { course?: unknown; replace?: unknown }, deps: Deps): Promise<Response> {
  const { urls = GARMIN_URLS } = deps
  const f = deps.fetch ?? fetch
  const c = body.course
  if (!c || typeof c !== 'object' || Array.isArray(c)) return json(400, { message: 'Bad request' })
  const course = c as Record<string, unknown>
  if (typeof course.courseName !== 'string' || !Array.isArray(course.geoPoints) || course.geoPoints.length < 2 || course.geoPoints.length > 10_000) return json(400, { message: 'Bad request' })
  const token = await trainingToken(user, deps)
  if (typeof token !== 'string') return token
  const auth = { authorization: `Bearer ${token}`, accept: 'application/json' }
  // the copy sent before goes first, so a course sent again is one course there
  if (isId(body.replace)) {
    const old = await f(`${urls.course}/${body.replace}`, { method: 'DELETE', headers: auth })
    if (!old.ok && old.status !== 404) return garminRefused(old, 'course')
  }
  const clean = Object.fromEntries(Object.entries(course).filter(([k]) => k !== 'courseId'))
  const made = await f(urls.course, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(clean) })
  if (!made.ok) return garminRefused(made, 'course')
  const courseId = ((await made.json()) as { courseId?: unknown }).courseId
  if (!isId(courseId)) return json(502, { message: 'Garmin didn’t say which course it made' })
  return json(200, { courseId })
}

async function removeCourse(user: string, body: { courseId?: unknown }, deps: Deps): Promise<Response> {
  const { urls = GARMIN_URLS } = deps
  const f = deps.fetch ?? fetch
  if (!isId(body.courseId)) return json(400, { message: 'Bad request' })
  const token = await trainingToken(user, deps)
  if (typeof token !== 'string') return token
  const res = await f(`${urls.course}/${body.courseId}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
  if (!res.ok && res.status !== 404) return garminRefused(res, 'course')
  return json(200, { removed: true })
}

/** Garmin's consent page, or null when this rider has started too many sign-ins lately. `port`: the Mac app's loopback port. */
async function start(user: string, port: unknown, { app, db, urls = GARMIN_URLS }: Deps): Promise<string | null> {
  const verifier = randomToken(48)
  const state = randomToken(24)
  const p = typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null
  const begun = await db.rpc<string>('garmin_begin', { p_user: user, p_state: state, p_verifier: verifier, p_port: p })
  if (begun === 'too-many') return null
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: app!.clientId,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: 'S256',
    redirect_uri: app!.callbackUrl,
    state,
  })
  return `${urls.authorize}?${q.toString()}`
}

/**
 * Links the Garmin account a callback parked, for the CrankHog account that started the sign-in, with the claim the
 * finishing browser was handed (the landing page gives it to the Mac app's loopback, the web app's URL, or the rider
 * types it). Any other account presenting it ends the sign-in, so a consent link sent to someone else gets the sender
 * nothing.
 */
async function finish(user: string, claim: unknown, deps: Deps): Promise<Response> {
  const code = typeof claim === 'string' ? claim.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  if (!new RegExp(`^[${CLAIM_ALPHABET}]{${CLAIM_LENGTH}}$`).test(code)) return json(400, { message: 'That code isn’t one CrankHog gave' })
  const status = await deps.db.rpc<string>('garmin_finish', { p_user: user, p_claim_hash: await sha256Hex(code) })
  if (status === 'ok' || status === 'switched') {
    // another Garmin account in place of the one before: its files go with its activities and health
    if (status === 'switched') await dropRideFiles(user, deps).catch(() => undefined)
    return json(200, { connected: true, switched: status === 'switched' })
  }
  if (status === 'taken') return json(409, { message: 'That Garmin account is connected to another CrankHog account. Disconnect it there first' })
  if (status === 'mismatch') {
    // the sign-in is dropped; unless a CrankHog account here has that Garmin account (never on 'taken'), Garmin stops
    // sending for it
    const dropped = await deps.db.rpc<{ access: string | null; linked: boolean; busy: boolean }[]>('garmin_drop_pending', { p_claim_hash: await sha256Hex(code) })
    const d = dropped?.[0]
    // never for a Garmin account someone here has, or one with another sign-in under way (a DELETE takes every token)
    if (d?.access && !d.linked && !d.busy) await deregisterParked(d.access, deps).catch(() => undefined)
    return json(403, { message: 'This Garmin sign-in was started from another CrankHog account, so it wasn’t connected here. Connect from your own Settings → Connections' })
  }
  return json(410, { message: 'That sign-in has run out: connect Garmin Connect again' })
}

/** Tells Garmin CrankHog no longer wants a Garmin account it never linked (a sign-in dropped), with that sign-in's token. */
async function deregisterParked(access: string, deps: Deps): Promise<void> {
  const { urls = GARMIN_URLS } = deps
  await (deps.fetch ?? fetch)(urls.registration, { method: 'DELETE', headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10_000) })
}

interface TokenRow {
  garmin_user_id: string
  access: string | null
  refresh: string | null
  access_expires_at: string | null
  refresh_expires_at: string | null
}

/** Tells Garmin, then forgets everything. `garmin`: whether Garmin took it (if not, the rider is told to remove CrankHog in Garmin Connect too). */
async function disconnect(user: string, deps: Deps): Promise<{ connected: false; garmin: 'removed' | 'not-reached' | 'none' }> {
  const { db, urls = GARMIN_URLS } = deps
  const f = deps.fetch ?? fetch
  const rows = await db.rpc<TokenRow[]>('garmin_tokens', { p_user: user })
  const row = rows?.[0]
  if (!row) return { connected: false, garmin: 'none' }
  let garmin: 'removed' | 'not-reached' = 'not-reached'
  try {
    const access = await usableToken(user, row, deps)
    if (typeof access === 'string') {
      const res = await f(urls.registration, { method: 'DELETE', headers: { authorization: `Bearer ${access}` } })
      // gone already (removed in Garmin Connect) counts as removed
      if (res.ok || res.status === 404) garmin = 'removed'
    }
  } catch {
    // Garmin unreachable: everything here still goes, and the rider is told to finish in Garmin Connect
  }
  await db.rpc('garmin_unlink', { p_user: user })
  await dropRideFiles(user, deps).catch(() => undefined)
  return { connected: false, garmin }
}

const fresh = (row: TokenRow, now: number) => !!row.access && (row.access_expires_at ? Date.parse(row.access_expires_at) : 0) - REFRESH_EARLY_MS > now
const readTokens = async (user: string, db: Db) => (await db.rpc<TokenRow[]>('garmin_tokens', { p_user: user }))?.[0] ?? null

/**
 * An access token good for a while yet, refreshed (and the new pair kept) when it's near its end. False when Garmin
 * won't refresh it (the rider removed CrankHog, or the refresh token ran out: they must connect again), null when it
 * couldn't be had just now (Garmin unreachable). Refreshes take turns (garmin_lock_refresh): Garmin's refresh tokens
 * rotate, so two calls refreshing with the same one would leave one of them, or the rider, locked out. A call that
 * finds another refreshing waits for its new pair.
 */
async function usableToken(user: string, row: TokenRow, deps: Deps): Promise<string | null | false> {
  const { db } = deps
  const now = (deps.now ?? Date.now)()
  if (fresh(row, now)) return row.access
  if (!row.refresh) return false
  const owner = randomToken(12)
  if (!(await db.rpc<boolean>('garmin_lock_refresh', { p_user: user, p_seconds: 30, p_owner: owner }))) {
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
    let t = await tokenRequest(deps, { grant_type: 'refresh_token', refresh_token: r.refresh })
    if (t === 'refused') {
      // refused, but maybe because another call (one whose lock ran out) spent that refresh token first: its new pair
      // counts, and is tried once; only a refusal of the newest one means the rider must connect again
      const again = await readTokens(user, db)
      if (!again) return false
      if (fresh(again, (deps.now ?? Date.now)())) return again.access
      if (!again.refresh || again.refresh === r.refresh) return false
      t = await tokenRequest(deps, { grant_type: 'refresh_token', refresh_token: again.refresh })
      if (t === 'refused') return false
    }
    if (!t) return null
    // Garmin has turned the old refresh token over: the new pair must be kept, so try more than once
    for (let i = 0; ; i++) {
      try {
        await db.rpc('garmin_save_tokens', { p_user: user, ...tokenArgs(t, now) })
        break
      } catch (e) {
        if (i >= 2) throw e
      }
    }
    return t.access_token
  } finally {
    // only this call's lock: one that ran out and was taken by another caller is theirs
    await db.rpc('garmin_unlock_refresh', { p_user: user, p_owner: owner }).catch(() => undefined)
  }
}

interface Tokens {
  access_token: string
  refresh_token: string
  expires_in: number
  refresh_token_expires_in?: number
}

/**
 * POSTs to Garmin's token endpoint with the client id and secret as Basic auth (Garmin's OAuth 2.0 spec). 'refused':
 * Garmin said no to the grant itself (400 or 401: a code or refresh token no longer good); null: anything else.
 */
async function tokenRequest({ app, urls = GARMIN_URLS, fetch: f = fetch }: Deps, form: Record<string, string>): Promise<Tokens | 'refused' | null> {
  const res = await f(urls.token, {
    method: 'POST',
    // well inside the refresh lock's 30 s, so a slow answer never outlives the lock
    signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Basic ${btoa(`${app!.clientId}:${app!.clientSecret}`)}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(form).toString(),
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
  p_refresh_expires: typeof t.refresh_token_expires_in === 'number' ? new Date(now + t.refresh_token_expires_in * 1000).toISOString() : null,
})

// Garmin sends the browser back ------------------------------------------------------------------

async function callback(req: Request, deps: Deps): Promise<Response> {
  const { app, db, urls = GARMIN_URLS } = deps
  const f = deps.fetch ?? fetch
  const done = (q: string, fragment = '') => (app ? redirect(`${app.doneUrl}?${q}${fragment ? `#${fragment}` : ''}`) : json(503, { message: 'Garmin Connect isn’t set up on this server' }))
  if (!app) return done('')
  const p = new URL(req.url).searchParams
  const state = p.get('state') ?? ''
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(state)) return done('error=expired')
  let pending: { user_id: string; verifier: string; ret_port: number | null }[]
  try {
    pending = await db.rpc<{ user_id: string; verifier: string; ret_port: number | null }[]>('garmin_take', { p_state: state })
  } catch {
    return done('error=server')
  }
  const sign = pending?.[0]
  if (!sign) return done('error=expired')
  const code = p.get('code') ?? ''
  if (p.get('error') || !/^[A-Za-z0-9._~+/=-]{1,500}$/.test(code)) return done('error=declined')
  try {
    const now = (deps.now ?? Date.now)()
    const t = await tokenRequest(deps, { grant_type: 'authorization_code', code, code_verifier: sign.verifier, redirect_uri: app.callbackUrl })
    if (!t || t === 'refused') return done('error=garmin')
    const auth = { authorization: `Bearer ${t.access_token}`, accept: 'application/json' }
    const idRes = await f(urls.userId, { headers: auth })
    const garminUser = idRes.ok ? ((await idRes.json()) as { userId?: unknown }).userId : null
    if (typeof garminUser !== 'string' || !/^[A-Za-z0-9-]{1,100}$/.test(garminUser)) return done('error=garmin')
    const permRes = await f(urls.permissions, { headers: auth })
    const permissions = permRes.ok ? permissionsOf(await permRes.json()) : []
    // parked, not linked: only the CrankHog account that started this may finish it, with the claim this browser gets
    const claim = claimCode()
    await db.rpc('garmin_park', { p_state: state, p_garmin_user: garminUser, p_permissions: permissions, p_claim_hash: await sha256Hex(claim), ...tokenArgs(t, now) })
    const port = typeof sign.ret_port === 'number' && sign.ret_port >= 1024 && sign.ret_port <= 65535 ? sign.ret_port : null
    return done('finish=1', `claim=${claim}${port ? `&port=${port}` : ''}`)
  } catch {
    return done('error=server')
  }
}

/** Garmin's permissions answer: `{ "permissions": [...] }`, or a bare list. */
function permissionsOf(body: unknown): string[] {
  const list = Array.isArray(body) ? body : body && typeof body === 'object' ? (body as { permissions?: unknown }).permissions : null
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && /^[A-Z_]{1,60}$/.test(x)).slice(0, 20) : []
}

// Garmin's pushes ---------------------------------------------------------------------------------

async function webhook(req: Request, given: string, deps: Deps): Promise<Response> {
  const { app, db } = deps
  if (!app) return json(503, { message: 'Garmin Connect isn’t set up on this server' })
  if (!app.webhookSecret) return json(503, { message: 'Garmin’s pushes aren’t set up on this server (GARMIN_WEBHOOK_SECRET)' })
  // the URL's secret is the key: only Garmin, whose API Tools hold it, knows it
  if (!sameSecret(given, app.webhookSecret)) return json(404, { message: 'Not found' })
  // and every push names the client it's for
  if (req.headers.get('garmin-client-id') !== app.clientId) return json(401, { message: 'Not for this client' })
  const text = await readCapped(req, MAX_PUSH_BODY)
  if (text === null) return json(413, { message: 'Too big' })
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return json(400, { message: 'Bad request' })
  }
  if (!isPlain(body)) return json(400, { message: 'Bad request' })
  const work = processPush(body, db, deps)
  // Garmin wants its 200 before any processing; on Deno the work goes on after the answer
  if (deps.defer) deps.defer(work)
  else await work
  return json(200, {})
}

/** A Garmin user connected here, as one look-up a push finds them (garmin_links_of). */
interface Link {
  userId: string
  permissions: string[]
  /** When they connected (ms), the line nothing Garmin sends from before may cross (a push's look-up has it). */
  connectedAt?: number | null
}

/** Every Garmin user named, in one look-up: who they are here, and what they allowed. */
async function linksOf(garminUsers: readonly string[], db: Db): Promise<Map<string, Link>> {
  const out = new Map<string, Link>()
  if (garminUsers.length === 0) return out
  const rows = await db.rpc<{ garmin_user_id: string; user_id: string; permissions: string[] | null; connected_at?: string | null }[]>('garmin_links_of', { p_garmin_users: [...garminUsers] })
  for (const r of rows ?? []) {
    if (!r || typeof r.garmin_user_id !== 'string') continue
    const at = r.connected_at ? Date.parse(r.connected_at) : NaN
    out.set(r.garmin_user_id, { userId: r.user_id, permissions: r.permissions ?? [], connectedAt: Number.isFinite(at) ? at : null })
  }
  return out
}

/**
 * Everything one push asks for. Garmin users not connected here cost nothing past one look-up; the work goes a few at a
 * time. Failures are logged (no rider data) and dropped: Garmin has its 200.
 */
export async function processPush(body: Record<string, unknown>, db: Db, deps: Partial<Deps> = {}): Promise<void> {
  if (!isPlain(body)) return
  const full = { ...deps, db } as Deps
  const userOf = (x: Record<string, unknown>) => (typeof x.userId === 'string' && x.userId.length <= 100 ? x.userId : null)
  const named = new Set<string>()
  const lists = ['activities', 'manuallyUpdatedActivities', 'activityDetails', 'deregistrations', 'userPermissionsChange', 'activityFiles', ...HEALTH_LISTS]
  for (const key of lists) for (const x of list(body[key])) {
    const u = userOf(x)
    if (u && named.size < MAX_USERS_PER_PUSH) named.add(u)
  }
  const links = await linksOf([...named], db)
  if (links.size === 0) return
  const tasks: (() => Promise<unknown>)[] = []

  const byUser = new Map<string, Record<string, unknown>[]>()
  const add = (userId: string | null, row: Record<string, unknown> | null) => {
    if (!row || !userId || !links.has(userId)) return
    byUser.set(userId, [...(byUser.get(userId) ?? []), row])
  }
  for (const key of ['activities', 'manuallyUpdatedActivities'] as const) for (const a of list(body[key])) add(userOf(a), summaryRow(a))
  // an activity's samples go to the rider's own storage as a streams file, its row saying so once it's there
  const streams = new Map<string, { activityId: string; file: StreamsFile }[]>()
  for (const d of list(body.activityDetails)) {
    const u = userOf(d)
    const got = detailsOf(d)
    if (!got) continue
    add(u, got.row)
    // nothing from before the rider connected: its row is refused (garmin_put_activities), and its samples are never stored
    if (got.streams && u && links.has(u) && afterConnecting(got.row.start, links.get(u)!)) streams.set(u, [...(streams.get(u) ?? []), { activityId: got.row.activityId as string, file: got.streams }])
  }
  for (const [userId, rows] of byUser)
    tasks.push(async () => {
      // the summaries go in whatever happens to the files (Garmin won't send them again)
      const kept = await keepStreams(userId, links.get(userId)!, streams.get(userId) ?? [], full).catch(() => new Set<string>())
      const merged = mergeBy(rows, 'activityId').map((r) => (kept.has(r.activityId as string) ? { ...r, detail: DETAIL_VERSION } : r))
      return db.rpc('garmin_put_activities', { p_garmin_user: userId, p_rows: merged })
    })

  // a deregistration or permission change says only "ask Garmin": what it answers with the rider's own token counts
  const ask = new Set<string>()
  for (const x of [...list(body.deregistrations), ...list(body.userPermissionsChange)]) {
    const u = userOf(x)
    if (u && links.has(u)) ask.add(u)
  }
  for (const u of ask) tasks.push(() => askGarmin(u, links.get(u)!, full))

  if (deps.files) {
    const files = new Map<string, Record<string, unknown>[]>()
    for (const f of list(body.activityFiles)) {
      const u = userOf(f)
      if (u && links.has(u)) files.set(u, [...(files.get(u) ?? []), f])
    }
    // FIT files are read one at a time, and only so many bytes a push, so a week synced at once stays inside the
    // function's CPU time (the rest are kept unread)
    const reads: ReadBudget = { bytes: READ_BYTES_PER_PUSH, turn: Promise.resolve() }
    for (const [u, fs] of files) tasks.push(() => keepActivityFiles(u, links.get(u)!, fs, full, reads))
  }

  // nothing from before the rider connected, placed as exactly as Garmin's times allow (healthRows `since`)
  const since = new Map([...links].flatMap(([g, l]) => (l.connectedAt == null ? [] : [[g, l.connectedAt] as const])))
  for (const [userId, rows] of healthRows(body, since)) if (links.has(userId)) tasks.push(() => db.rpc('garmin_put_health', { p_garmin_user: userId, p_rows: mergeHealthDays(rows) }))

  const results = await inTurn(tasks, PUSH_CONCURRENCY)
  const failed = results.filter((r) => r.status === 'rejected').length
  if (failed > 0) console.error(`[garmin] ${failed} of ${results.length} push updates failed`)
}

/**
 * Asks Garmin what the rider allows now, with their own token: a refusal of the token (or of its refresh) means they
 * removed CrankHog, and everything goes; an answer is kept, dropping what it no longer covers; anything else (Garmin
 * down) changes nothing.
 */
async function askGarmin(garminUser: string, link: Link, deps: Deps): Promise<void> {
  const { db, urls = GARMIN_URLS } = deps
  const row = await readTokens(link.userId, db)
  if (!row) return
  const access = await usableToken(link.userId, row, deps)
  const gone = async () => {
    await db.rpc('garmin_deregister', { p_garmin_user: garminUser })
    await dropRideFiles(link.userId, deps)
  }
  // no answer from Garmin: a real deregistration brings no second push, so the hourly sweep asks again until one comes
  const later = async (): Promise<void> => void (await db.rpc('garmin_mark_check', { p_garmin_user: garminUser }))
  if (access === false) return gone()
  if (access === null) return later()
  const res = await (deps.fetch ?? fetch)(urls.permissions, { headers: { authorization: `Bearer ${access}`, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (!res) return later()
  if (res.status === 401 || res.status === 403) return gone()
  if (!res.ok) return later()
  const permissions = permissionsOf(await res.json())
  // garmin_set_permissions also clears a check the sweep was due to make
  await db.rpc('garmin_set_permissions', { p_garmin_user: garminUser, p_permissions: permissions })
  if (!permissions.includes('ACTIVITY_EXPORT')) await dropRideFiles(link.userId, deps)
}

const RECONNECT = 'Garmin needs you to connect again: disconnect and connect Garmin Connect in Settings → Connections'

/**
 * The rider asks what Garmin allows now. A change made in Garmin Connect should reach the webhook by itself, but one
 * that never did (or a sign-in whose permissions couldn't be read) left the account connected with nothing going either
 * way. Unlike askGarmin, a refused token deletes nothing: they're told to connect again.
 */
async function checkNow(user: string, deps: Deps): Promise<Response> {
  const { db, urls = GARMIN_URLS } = deps
  const row = await readTokens(user, db)
  if (!row) return json(409, { message: 'Garmin Connect isn’t connected' })
  const access = await usableToken(user, row, deps)
  if (access === false) return json(401, { message: RECONNECT })
  if (access === null) return json(502, { message: 'Garmin didn’t answer' })
  const auth = { authorization: `Bearer ${access}`, accept: 'application/json' }
  const res = await (deps.fetch ?? fetch)(urls.permissions, { headers: auth, signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (res?.status === 401 || res?.status === 403) return json(401, { message: RECONNECT })
  const body: unknown = res?.ok ? await res.json().catch(() => null) : null
  // only a real list counts: anything else read as "nothing allowed" would delete what's kept
  if (!Array.isArray(body) && !(isPlain(body) && Array.isArray(body.permissions))) return json(502, { message: 'Garmin didn’t answer' })
  const permissions = permissionsOf(body)
  await db.rpc('garmin_set_permissions', { p_garmin_user: row.garmin_user_id, p_permissions: permissions })
  if (!permissions.includes('ACTIVITY_EXPORT')) await dropRideFiles(user, deps)
  return json(200, { permissions })
}

/** Runs the tasks `n` at a time, as Promise.allSettled would all at once. */
async function inTurn(tasks: readonly (() => Promise<unknown>)[], n: number): Promise<PromiseSettledResult<unknown>[]> {
  const out: PromiseSettledResult<unknown>[] = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      try {
        out[i] = { status: 'fulfilled', value: await tasks[i]!() }
      } catch (reason) {
        out[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker))
  return out
}

/**
 * One row per `key`, later rows' fields over earlier ones': the database can't take the same activity (or day) twice
 * in one upsert, and Garmin sends a day's sleep, HRV and dailies in one push.
 */
export function mergeBy(rows: readonly Record<string, unknown>[], key: string): Record<string, unknown>[] {
  const by = new Map<unknown, Record<string, unknown>>()
  for (const r of rows) by.set(r[key], { ...(by.get(r[key]) ?? {}), ...r })
  return [...by.values()]
}

/**
 * One health row a day, as `mergeBy` makes them, except that the day's Body Battery highest and lowest only ever
 * widen: two slices of one day in a push (90/80, then 40/60) make 90/40, as garmin_merge_health then does over what's
 * kept.
 */
export function mergeHealthDays(rows: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  const by = new Map<unknown, Record<string, unknown>>()
  for (const r of rows) {
    const was = by.get(r.day)
    const next = { ...(was ?? {}), ...r }
    for (const [k, pick] of [['bbHigh', Math.max], ['bbLow', Math.min]] as const) {
      const xs = [was?.[k], r[k]].filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      if (xs.length > 0) next[k] = pick(...xs)
    }
    by.set(r.day, next)
  }
  return [...by.values()]
}

const list = (v: unknown, max = 1000): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, max).filter((x): x is Record<string, unknown> => isPlain(x)) : [])
/** An activity's samples: one a second, so a whole day's (86,400) and then some; past this the rest are left out. */
const MAX_SAMPLES = 100_000

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Garmin Connect's activity id: `activityId`, else the summary id without a details or file suffix. */
function activityIdOf(a: Record<string, unknown>): string | null {
  const raw = a.activityId ?? (typeof a.summaryId === 'string' ? a.summaryId.replace(/-(detail|file)$/, '') : null)
  const id = typeof raw === 'number' ? String(Math.trunc(raw)) : typeof raw === 'string' ? raw : null
  return id && /^[0-9A-Za-z_-]{1,40}$/.test(id) ? id : null
}

/** Only the fields that are there: a later push adds to a row and never blanks one (the database merges them). A false stays: an activity can stop being a manual entry or a multisport parent. */
const present = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined))

/**
 * The numbers CrankHog keeps of an activity summary (GarminSummary), with the rest of what the summary says
 * (`summaryExtras`: calories, speed, cadence, steps, lengths, the climbing lost, where it started).
 */
export function summaryRow(a: Record<string, unknown>): Record<string, unknown> | null {
  const activityId = activityIdOf(a)
  const start = num(a.startTimeInSeconds)
  const type = str(a.activityType, 60)
  const durationS = num(a.durationInSeconds)
  if (!activityId || start === null || !type || durationS === null) return null
  return present({
    ...summaryExtras(a),
    activityId,
    type,
    name: str(a.activityName),
    start,
    durationS,
    distanceM: num(a.distanceInMeters),
    avgHr: num(a.averageHeartRateInBeatsPerMinute),
    maxHr: num(a.maxHeartRateInBeatsPerMinute),
    climbM: num(a.totalElevationGainInMeters),
    device: str(a.deviceName, 100),
    manual: a.manual === true,
    parent: a.isParent === true,
    // a multisport leg's parent: its file holds the whole race (race pace reads the bike from it)
    parentId: typeof a.parentSummaryId === 'string' || typeof a.parentSummaryId === 'number' ? activityIdOf({ summaryId: String(a.parentSummaryId) }) : null,
  })
}

/** An activity's details as its row: its summary, plus what its samples say (moving time, power, heart rate and the seconds at each). */
export function detailsRow(d: Record<string, unknown>): Record<string, unknown> | null {
  return detailsOf(d)?.row ?? null
}

/** An activity's details: its row (`detailsRow`), and its samples as the streams file kept in the rider's storage. */
export function detailsOf(d: Record<string, unknown>): { row: Record<string, unknown>; streams: StreamsFile | null } | null {
  const summary = d.summary && typeof d.summary === 'object' ? (d.summary as Record<string, unknown>) : {}
  const row = summaryRow({ ...summary, activityId: d.activityId ?? summary.activityId, summaryId: d.summaryId })
  if (!row) return null
  const samples = list(d.samples, MAX_SAMPLES)
  const more = samplesDetail(samples, list(d.laps, 5000), typeof row.start === 'number' ? row.start : null)
  return { row: { ...row, ...present(fromSamples(samples)), ...present({ hrHist: more.hrHist, lapCount: more.lapCount }) }, streams: more.streams }
}

// Activity files --------------------------------------------------------------------------------------

/** A file bigger than this isn't kept (race pace reads up to 30 MB). */
const MAX_FILE_BYTES = 30_000_000
/**
 * A file bigger than this is kept but not read: reading one takes roughly 35 ms a MB under Node, more on the edge, and
 * real Garmin files carry more kinds of message (a long day's ride or an ultra stays unread).
 */
const MAX_READ_BYTES = 5_000_000
/** And at most this many bytes of FIT files are read in one push, one at a time; the rest are kept unread. */
const READ_BYTES_PER_PUSH = 12_000_000

/** What's left of a push's FIT reading, and the read under way (reads take turns). */
interface ReadBudget {
  bytes: number
  turn: Promise<unknown>
}

/**
 * Whether an activity started after the rider connected (start in epoch seconds): nothing from before is kept. Fails
 * closed: with no time for the connection (garmin_links.connected_at is never null, but a look-up could leave it out),
 * nothing is stored.
 */
function afterConnecting(start: unknown, link: Link): boolean {
  if (link.connectedAt == null) return false
  return typeof start === 'number' && Number.isFinite(start) && start * 1000 >= link.connectedAt
}
/** How far a multisport leg's start may be from its session's in the parent's file. */
const LEG_SLACK_S = 300

const filesOf = (uid: string) => `${uid}/garmin/`
const detailFilesOf = (uid: string) => `${uid}/garmin/detail/`
/** Where the rider's device puts what friends see (the community folder, which holds their CrankHog rides' charts too). */
const communityOf = (uid: string) => `${uid}/community/`
/** A Garmin activity's copy for friends there (core/community/garmin-share.ts garminSharePath). */
const FRIEND_COPY = /^garmin-[0-9]{1,16}\.json\.gz$/
const FRIEND_COPY_PATH = /^[0-9a-f-]{36}\/community\/garmin-[0-9]{1,16}\.json\.gz$/

/** Whether the rider is still connected here with the activities permission (a file stored while they disconnected goes again). */
async function stillLinked(garminUser: string, link: Link, deps: Deps): Promise<boolean> {
  const now = (await linksOf([garminUser], deps.db)).get(garminUser)
  return !!now && now.userId === link.userId && now.permissions.includes('ACTIVITY_EXPORT')
}

/**
 * Writes a push's streams files for one rider into their storage (garmin/detail/<id>.json.gz, listed first so the
 * sweep finds any a disconnect left behind). Returns the activities whose file is in place, whose rows then say so.
 */
async function keepStreams(garminUser: string, link: Link, wanted: readonly { activityId: string; file: StreamsFile }[], deps: Deps): Promise<Set<string>> {
  const { db, files } = deps
  const kept = new Set<string>()
  if (!files || wanted.length === 0 || !link.permissions.includes('ACTIVITY_EXPORT')) return kept
  for (const w of wanted) {
    const path = `${link.userId}/${detailPath(w.activityId)}`
    try {
      await db.rpc('garmin_detail_kept', { p_user: link.userId, p_path: path })
    } catch {
      // not listed (the database is older than this function): not stored
      continue
    }
    try {
      await files.put(path, await gzipJson(w.file))
      kept.add(w.activityId)
    } catch {
      // left listed: a copy stored before may still be there, and the sweep must still find it
    }
  }
  if (kept.size > 0 && !(await stillLinked(garminUser, link, deps))) {
    const paths = [...kept].map((id) => `${link.userId}/${detailPath(id)}`)
    await files.remove(paths)
    await db.rpc('garmin_files_gone', { p_paths: paths })
    return new Set()
  }
  return kept
}

/**
 * Fetches a push's activity files for one rider into their storage, one after another with one token (Garmin's
 * refresh tokens rotate: files fetched side by side would each refresh), reads each once for what only it holds
 * (`readActivityFile`), and keeps them as long as the connection, as the samples are. Every kind of activity, but only with the activities
 * permission, only one recorded on a device, only a FIT, and only from Garmin's own API host (a push names the link).
 */
async function keepActivityFiles(garminUser: string, link: Link, fs: readonly Record<string, unknown>[], deps: Deps, reads: ReadBudget = { bytes: READ_BYTES_PER_PUSH, turn: Promise.resolve() }): Promise<void> {
  const { db, files } = deps
  if (!files || !link.permissions.includes('ACTIVITY_EXPORT')) return
  let token: string | null | false | undefined
  for (const f of fs) {
    const id = activityIdOf(f)
    const url = typeof f.callbackURL === 'string' ? f.callbackURL : ''
    if (!id || f.manual === true || f.fileType !== 'FIT' || !/^https:\/\/apis\.garmin\.com\//.test(url)) continue
    // nothing from before the rider connected (an old activity renamed in Garmin Connect comes again): not even its file
    if (!afterConnecting(num(f.startTimeInSeconds), link)) continue
    if (token === undefined) {
      const row = await readTokens(link.userId, db)
      token = row ? await usableToken(link.userId, row, deps) : false
    }
    if (typeof token !== 'string') return
    const bytes = await download(url, token, deps)
    if (!bytes) continue
    const path = `${filesOf(link.userId)}${id}.fit`
    // listed first: a file stored but never listed is one the sweep would never find
    await db.rpc('garmin_file_kept', { p_user: link.userId, p_path: path })
    try {
      await files.put(path, bytes)
    } catch {
      // left listed: a copy stored before may still be there, and the sweep must still find it
      continue
    }
    // disconnected (or activities taken back) while it came: it goes again at once
    if (!(await stillLinked(garminUser, link, deps))) {
      await files.remove([path])
      await db.rpc('garmin_files_gone', { p_paths: [path] })
      return
    }
    // a file that won't read (or that this push has no time left to read) is still kept
    if (bytes.length > MAX_READ_BYTES || bytes.length > reads.bytes) continue
    reads.bytes -= bytes.length
    const mine = reads.turn.then(() => readActivityFile(garminUser, link, id, f, bytes, deps)).catch(() => undefined)
    reads.turn = mine
    await mine
  }
}

/**
 * Reads an activity's FIT file once (handler-detail.ts `fitDetail`): its laps, lengths, zones and running dynamics
 * go to the rider's storage as garmin/detail/<id>.fit.json.gz, kept as long as the connection, and its session's
 * numbers onto its row; a multisport's file holds its legs, whose rows (those already here) get their own session's.
 */
async function readActivityFile(garminUser: string, link: Link, id: string, f: Record<string, unknown>, bytes: Uint8Array, deps: Deps): Promise<void> {
  const { db, files, decodeFit } = deps
  if (!files || !decodeFit) return
  const began = (deps.now ?? Date.now)()
  const got = fitDetail(await decodeFit(bytes))
  // how long reads take, so the budget can be tuned (no rider data)
  console.log(`[garmin] read a ${Math.round(bytes.length / 1024)} KB FIT file in ${(deps.now ?? Date.now)() - began} ms`)
  if (!got) return
  const path = `${link.userId}/${fitDetailPath(id)}`
  await db.rpc('garmin_detail_kept', { p_user: link.userId, p_path: path })
  try {
    await files.put(path, await gzipJson(got.file))
  } catch {
    // left listed: a copy stored before may still be there, and the sweep must still find it
    return
  }
  if (!(await stillLinked(garminUser, link, deps))) {
    await files.remove([path])
    await db.rpc('garmin_files_gone', { p_paths: [path] })
    return
  }
  const start = num(f.startTimeInSeconds) ?? got.sessions[0]!.start
  const rows: Record<string, unknown>[] = []
  if (got.sessions.length === 1) rows.push({ activityId: id, start, ...sessionRow(got.sessions[0]!) })
  else {
    rows.push({ activityId: id, start, fit: DETAIL_VERSION })
    const legs = await db.rpc<{ activity_id: string; start: number }[]>('garmin_legs_of', { p_garmin_user: garminUser, p_parent: id }).catch(() => [])
    for (const leg of legs ?? []) {
      if (typeof leg?.activity_id !== 'string' || typeof leg.start !== 'number') continue
      const s = got.sessions.reduce<(typeof got.sessions)[number] | null>((best, x) => (Math.abs(x.start - leg.start) <= LEG_SLACK_S && (!best || Math.abs(x.start - leg.start) < Math.abs(best.start - leg.start)) ? x : best), null)
      // the leg's numbers from its own session; its laps and lengths are in the parent's file
      if (s) rows.push({ activityId: leg.activity_id, start: leg.start, ...sessionRow(s), fit: null, fitParent: DETAIL_VERSION })
    }
  }
  await db.rpc('garmin_put_activities', { p_garmin_user: garminUser, p_rows: rows.map(present) })
}

/** Kept for its old callers (tests): one file, as a push of one would fetch it. */
export async function keepRideFile(f: Record<string, unknown>, deps: Deps): Promise<void> {
  if (typeof f.userId !== 'string') return
  const link = (await linksOf([f.userId], deps.db)).get(f.userId)
  if (link) await keepActivityFiles(f.userId, link, [f], deps)
}

/**
 * An activity file from Garmin: https only, following at most three redirects by hand, the rider's token sent only to the
 * host it was for, nothing over 30 MB (by its length and as it comes), and a minute at most.
 */
async function download(url: string, token: string, deps: Deps): Promise<Uint8Array | null> {
  const f = deps.fetch ?? fetch
  let target = url
  let auth = true
  for (let hop = 0; hop < 4; hop++) {
    const at = new URL(target)
    if (at.protocol !== 'https:') return null
    const res = await f(target, { redirect: 'manual', headers: auth ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(60_000) })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) return null
      const next = new URL(location, target)
      // the rider's token is for Garmin's host alone
      if (next.host !== at.host) auth = false
      target = next.toString()
      continue
    }
    if (!res.ok) return null
    const length = Number(res.headers.get('content-length') ?? NaN)
    if (Number.isFinite(length) && length > MAX_FILE_BYTES) return null
    const bytes = await readStreamCapped(res.body, MAX_FILE_BYTES)
    return bytes && bytes.length > 0 ? bytes : null
  }
  return null
}

/**
 * Every Garmin file of the rider's goes, FIT files and what was read from them, and the copies their friends saw (they
 * disconnected, switched accounts, or took back activities; garmin_drop_activities takes the rows those copies hang on).
 */
async function dropRideFiles(uid: string, deps: Deps): Promise<void> {
  if (!deps.files) return
  for (const prefix of [filesOf(uid), detailFilesOf(uid)]) {
    const all = (await deps.files.list(prefix)).map((x) => `${prefix}${x.name}`)
    for (let i = 0; i < all.length; i += 1000) {
      const some = all.slice(i, i + 1000)
      await deps.files.remove(some)
      await deps.db.rpc('garmin_files_gone', { p_paths: some })
    }
  }
  // never the CrankHog rides' charts beside them
  const copies = (await deps.files.list(communityOf(uid))).filter((x) => FRIEND_COPY.test(x.name)).map((x) => `${communityOf(uid)}${x.name}`)
  for (let i = 0; i < copies.length; i += 1000) await deps.files.remove(copies.slice(i, i + 1000))
}

/** The hourly sweep (pg_cron): files due to go (anything of a rider's no longer connected, or left from an earlier connection), and old sign-ins. */
async function sweep(given: string, deps: Deps): Promise<Response> {
  const { app } = deps
  if (!app?.sweepSecret || !sameSecret(given, app.sweepSecret)) return json(404, { message: 'Not found' })
  // pg_net hangs up after a few seconds: the sweep answers at once and does its work after (EdgeRuntime.waitUntil)
  const work = runSweep(deps)
  if (deps.defer) {
    deps.defer(work.catch(() => undefined))
    return json(202, { started: true })
  }
  const done = await work.catch(() => null)
  return done ? json(200, done) : json(502, { message: 'The database or Storage didn’t answer' })
}

async function runSweep(deps: Deps): Promise<{ removed: number; checked: number }> {
  const { db, files } = deps
  {
    const due = await db.rpc<{ path: string }[]>('garmin_files_due', { p_limit: 500 })
    const paths = (due ?? []).map((d) => d.path).filter((x) => /^[0-9a-f-]{36}\/garmin\/([0-9A-Za-z_-]{1,40}\.fit|detail\/[0-9A-Za-z_-]{1,40}(\.fit)?\.json\.gz)$/.test(x))
    // Storage failing on these never holds up the rest: they stay listed, and the next hour tries again
    let filesRemoved = 0
    if (paths.length > 0 && files) {
      const removed = await files.remove(paths).then(
        () => true,
        () => false,
      )
      if (removed) {
        await db.rpc('garmin_files_gone', { p_paths: paths })
        filesRemoved = paths.length
      }
    }
    // friends' copies left with no row, or of a rider no longer connected (a database without them yet: none)
    const copies = files ? ((await db.rpc<{ path: string }[]>('garmin_friend_copies_due', { p_limit: 500 }).catch(() => [])) ?? []).map((d) => d.path).filter((x) => FRIEND_COPY_PATH.test(x)) : []
    // Storage failing here never holds up the sign-ins and the permission checks below: the next hour tries again
    let copiesRemoved = 0
    if (copies.length > 0 && files) {
      await files.remove(copies).then(
        () => void (copiesRemoved = copies.length),
        () => undefined,
      )
    }
    // sign-ins left unfinished (an hour or more): CrankHog stops being registered for a Garmin account nobody here
    // linked, and only once that's been tried do the parked tokens go (the sweep runs hourly, so they're still good)
    const dropped = await db.rpc<{ state: string; access: string | null }[]>('garmin_prune', {})
    for (const d of dropped ?? []) if (d.access) await deregisterParked(d.access, deps).catch(() => undefined)
    if ((dropped ?? []).length > 0) await db.rpc('garmin_drop_states', { p_states: dropped.map((d) => d.state) })
    // deregistrations and permission changes Garmin couldn't be asked about at the time
    const due2 = await db.rpc<{ garmin_user_id: string; user_id: string; permissions: string[] | null }[]>('garmin_checks_due', { p_limit: 50 })
    for (const c of due2 ?? []) await askGarmin(c.garmin_user_id, { userId: c.user_id, permissions: c.permissions ?? [] }, deps).catch(() => undefined)
    return { removed: filesRemoved + copiesRemoved, checked: (due2 ?? []).length }
  }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
/**
 * The Health API's summaries CrankHog reads from a push. Epochs (the day in 15-minute slices, which dailies already
 * add up) are left out: nothing is kept from them.
 */
const HEALTH_LISTS = ['dailies', 'sleeps', 'hrv', 'userMetrics', 'bodyComps', 'bloodPressures', 'pulseox', 'allDayRespiration', 'skinTemp', 'nutrition', 'hydration', 'stressDetails', 'healthSnapshot', 'breathingVariations']

/**
 * The few numbers a day CrankHog keeps of Garmin's health summaries (core/health/readiness.ts `HealthDay`), by
 * Garmin user: never the minute-by-minute data, when each sleep stage came, or where anything was.
 *
 * `since` (Garmin user → when they connected, ms): nothing from before. A reading with a time of its own (a weigh-in, a
 * blood pressure) counts from that moment; a day's summary with the device's time offset counts from the rider's own
 * date when they connected, so a rider west of UTC who connects in the evening keeps the rest of that day; one with
 * neither is left to garmin_put_health, which keeps a day's grace for the time zone it can't know.
 */
export function healthRows(body: Record<string, unknown>, since: ReadonlyMap<string, number> = new Map()): Map<string, Record<string, unknown>[]> {
  const out = new Map<string, Record<string, unknown>[]>()
  const before = (s: Record<string, unknown>, day: string): boolean => {
    const from = typeof s.userId === 'string' ? since.get(s.userId) : undefined
    if (from === undefined) return false
    const at = num(s.measurementTimeInSeconds)
    if (at !== null) return at * 1000 < from
    const offset = num(s.startTimeOffsetInSeconds) ?? num(s.measurementTimeOffsetInSeconds)
    return offset !== null && day < new Date(from + offset * 1000).toISOString().slice(0, 10)
  }
  const add = (s: Record<string, unknown>, fields: Record<string, unknown>) => {
    const day = typeof s.calendarDate === 'string' && DAY_RE.test(s.calendarDate) ? s.calendarDate : null
    const kept = present(fields)
    if (typeof s.userId !== 'string' || !day || Object.keys(kept).length === 0 || before(s, day)) return
    out.set(s.userId, [...(out.get(s.userId) ?? []), { day, ...kept }])
  }
  // one summary Garmin sent malformed (a bad time, a huge list) is left out, never the rest of the push with it
  const each = (key: string, read: (x: Record<string, unknown>) => void) => {
    for (const x of list(body[key])) {
      try {
        read(x)
      } catch {
        // left out
      }
    }
  }
  each('dailies', (d) => {
    add(d, {
      restingHr: num(d.restingHeartRateInBeatsPerMinute),
      stressAvg: positive(d.averageStressLevel),
      bbCharged: num(d.bodyBatteryChargedValue),
      bbDrained: num(d.bodyBatteryDrainedValue),
      steps: num(d.steps),
      activeKcal: num(d.activeKilocalories),
      bmrKcal: within(d.bmrKilocalories, 0, 10_000),
      activeS: daySeconds(d.activeTimeInSeconds),
      moderateS: daySeconds(d.moderateIntensityDurationInSeconds),
      vigorousS: daySeconds(d.vigorousIntensityDurationInSeconds),
      floors: within(d.floorsClimbed, 0, 2_000),
      distanceM: within(d.distanceInMeters, 0, 500_000),
      // the day's lowest and highest; Garmin's average heart rate is over the last 7 days, so it isn't kept
      minHr: heartRate(d.minHeartRateInBeatsPerMinute),
      maxHr: heartRate(d.maxHeartRateInBeatsPerMinute),
      stressMax: positive(d.maxStressLevel),
      stressRestS: daySeconds(d.restStressDurationInSeconds),
      stressLowS: daySeconds(d.lowStressDurationInSeconds),
      stressMedS: daySeconds(d.mediumStressDurationInSeconds),
      stressHighS: daySeconds(d.highStressDurationInSeconds),
      stressActivityS: daySeconds(d.activityStressDurationInSeconds),
      stressWord: word(d.stressQualifier),
      stepsGoal: within(d.stepsGoal, 0, 200_000),
      intensityGoalS: within(d.intensityDurationGoalInSeconds, 0, 7 * 86_400),
      floorsGoal: within(d.floorsClimbedGoal, 0, 2_000),
    })
  })
  // Body Battery's level comes only in the stress details: the level on waking and the day's highest and lowest,
  // never the series (garmin_put_health keeps the highest and lowest of every push for the day)
  each('stressDetails', (s) => add(s, bodyBattery(s)))
  // a two-minute Health Snapshot: its averages, the day's latest snapshot standing over an earlier one
  const snapshots = list(body.healthSnapshot).slice().sort((a, b) => (num(a.startTimeInSeconds) ?? 0) - (num(b.startTimeInSeconds) ?? 0))
  for (const h of snapshots) {
    try {
      const avg = new Map(list(h.summaries, 20).map((x) => [x.summaryType, num(x.avgValue)] as const))
      // to a tenth, and only where it can be a reading at all
      const r1 = (type: string, lo: number, hi: number) => {
        const v = within(avg.get(type), lo, hi)
        return v === null ? null : Math.round(v * 10) / 10
      }
      // its own start is the moment it was taken, so it counts from when the rider connected exactly
      add({ ...h, measurementTimeInSeconds: num(h.startTimeInSeconds) }, { snapHr: r1('heart_rate', 20, 250), snapHrv: r1('rmssd_hrv', 1, 500), snapStress: r1('stress', 1, 100), snapSpo2: r1('spo2', 50, 100), snapBreaths: r1('respiration', 1, 80) })
    } catch {
      // left out
    }
  }
  each('breathingVariations', (b) => add(b, { breathingVar: word(b.variation) }))
  // a weigh-in or a blood pressure reading has a time, not a day: its day is the device's local date
  const dayOf = (s: Record<string, unknown>, time: string, offset: string) => {
    const t = num(s[time])
    return t === null ? null : new Date((t + (num(s[offset]) ?? 0)) * 1000).toISOString().slice(0, 10)
  }
  const withDay = (s: Record<string, unknown>, day: string | null) => ({ ...s, calendarDate: day })
  each('bodyComps', (b) => {
    const g = (k: string) => {
      const v = num(b[k])
      return v === null ? null : Math.round(v / 10) / 100
    }
    add(withDay(b, dayOf(b, 'measurementTimeInSeconds', 'measurementTimeOffsetInSeconds')), {
      weightKg: g('weightInGrams'),
      bodyFatPct: num(b.bodyFatInPercent),
      bmi: num(b.bodyMassIndex),
      muscleKg: g('muscleMassInGrams'),
      boneKg: g('boneMassInGrams'),
      waterPct: num(b.bodyWaterInPercent),
    })
  })
  each('bloodPressures', (p) => {
    add(withDay(p, dayOf(p, 'measurementTimeInSeconds', 'measurementTimeOffsetInSeconds')), { bpSys: num(p.systolic), bpDia: num(p.diastolic), bpPulse: num(p.pulse) })
  })
  // pulse ox and breathing come in chunks through the day: a push's chunks of one day make one average (and lowest),
  // never the last chunk's alone (a later push's chunks still stand over an earlier push's day)
  const chunks = new Map<string, { s: Record<string, unknown>; field: 'spo2' | 'breaths'; sum: number; n: number; min: number }>()
  const pool = (s: Record<string, unknown>, field: 'spo2' | 'breaths', values: number[]) => {
    if (values.length === 0 || typeof s.userId !== 'string' || typeof s.calendarDate !== 'string') return
    const key = `${field}|${s.userId}|${s.calendarDate}`
    const c = chunks.get(key) ?? { s, field, sum: 0, n: 0, min: Infinity }
    for (const v of values) {
      c.sum += v
      c.n++
      if (v < c.min) c.min = v
    }
    chunks.set(key, c)
  }
  each('pulseox', (p) => pool(p, 'spo2', mapValues(p.timeOffsetSpo2Values)))
  each('allDayRespiration', (r) => pool(withDay(r, typeof r.calendarDate === 'string' ? r.calendarDate : dayOf(r, 'startTimeInSeconds', 'startTimeOffsetInSeconds')), 'breaths', mapValues(r.timeOffsetEpochToBreaths)))
  for (const c of chunks.values()) {
    const avg = Math.round((c.sum / c.n) * 10) / 10
    add(c.s, c.field === 'spo2' ? { spo2Avg: avg, spo2Min: c.min } : { breathsAvg: avg })
  }
  each('skinTemp', (t) => add(t, { skinTempDev: typeof t.avgDeviationCelsius === 'number' && Number.isFinite(t.avgDeviationCelsius) ? t.avgDeviationCelsius : null }))
  each('nutrition', (n) => {
    const i = n.dailyNutritionIntake && typeof n.dailyNutritionIntake === 'object' ? (n.dailyNutritionIntake as Record<string, unknown>) : {}
    add(n, { kcalIn: num(i.kiloCalories), carbsG: num(i.carbsInGrams), fatG: num(i.fatInGrams), proteinG: num(i.proteinInGrams) })
  })
  each('hydration', (h) => add(h, { fluidMl: num(h.fluidIntakeInML) }))
  each('sleeps', (s) => {
    const stages = [num(s.deepSleepDurationInSeconds), num(s.lightSleepDurationInSeconds), num(s.remSleepInSeconds)]
    const asleep = stages.some((x) => x !== null) ? stages.reduce<number>((a, b) => a + (b ?? 0), 0) : num(s.durationInSeconds)
    const score = s.overallSleepScore && typeof s.overallSleepScore === 'object' ? num((s.overallSleepScore as Record<string, unknown>).value) : null
    // when the night began and ended on the rider's own clock ('HH:MM'), and its pulse ox and breathing averaged
    const start = num(s.startTimeInSeconds)
    const offset = num(s.startTimeOffsetInSeconds) ?? 0
    const length = num(s.durationInSeconds)
    const avg = (v: unknown) => {
      const xs = mapValues(v)
      return xs.length > 0 ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null
    }
    add(s, {
      sleepS: asleep,
      deepS: num(s.deepSleepDurationInSeconds),
      lightS: num(s.lightSleepDurationInSeconds),
      remS: num(s.remSleepInSeconds),
      awakeS: num(s.awakeDurationInSeconds),
      sleepScore: score,
      napS: daySeconds(s.totalNapDurationInSeconds),
      bedtime: start === null ? null : clock(start + offset),
      wakeTime: start === null || length === null || length <= 0 || length > 86_400 ? null : clock(start + offset + length),
      sleepSpo2Avg: avg(s.timeOffsetSleepSpo2),
      sleepBreathsAvg: avg(s.timeOffsetSleepRespiration),
    })
  })
  each('hrv', (h) => add(h, { hrv: num(h.lastNightAvg), hrvHigh: num(h.lastNight5MinHigh) }))
  each('userMetrics', (m) => add(m, { vo2Max: num(m.vo2Max), vo2MaxCycling: num(m.vo2MaxCycling), fitnessAge: within(m.fitnessAge, 5, 120) }))
  return out
}

/** Within a day: seconds of something Garmin times (0 is a real answer), never more than the day has. */
const daySeconds = (v: unknown): number | null => within(v, 0, 86_400)
/** A heart rate Garmin measured: 0 is a day the watch wasn't worn. */
const heartRate = (v: unknown): number | null => within(v, 20, 250)
function within(v: unknown, lo: number, hi: number): number | null {
  const n = num(v)
  return n !== null && n >= lo && n <= hi ? n : null
}
/** One of Garmin's labels ("balanced", "MINIMAL"), lower case; anything that isn't a plain word is left out. */
function word(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return /^[a-z_]{1,30}$/.test(s) ? s : null
}
/** A local time in seconds since 1970 as 'HH:MM' on that clock. */
const clock = (local: number): string => new Date(local * 1000).toISOString().slice(11, 16)

/** Garmin's Body Battery level runs 5 to 100. */
const isLevel = (v: number) => v > 0 && v <= 100
/** Body Battery reads looked at in one summary. */
const MAX_READS = 2000
/** Within this of waking, a level read counts as the level on waking (Garmin reads it every 3 minutes). */
const WAKE_SLACK_S = 15 * 60

/**
 * Body Battery from one stress details summary: the level on waking (`bbWake`), the highest and lowest it read
 * (`bbHigh`, `bbLow`), and how much the night's sleep charged it (`bbSleep`). The level on waking is the first read at
 * or after the end of the night's sleep (the longest SLEEP among its Body Battery events), else the last read just
 * before it; with no sleep in it, the morning's highest, but only from a summary that starts at the rider's midnight,
 * so a later slice of the day never passes for the morning.
 */
export function bodyBattery(s: Record<string, unknown>): Record<string, number | null> {
  const start = num(s.startTimeInSeconds)
  const offset = num(s.startTimeOffsetInSeconds) ?? 0
  const m = s.timeOffsetBodyBatteryValues
  // a day read every 3 minutes is 480; past MAX_READS the rest are never looked at
  const reads: [number, number][] = []
  if (m && typeof m === 'object' && !Array.isArray(m)) {
    let seen = 0
    for (const key in m) {
      if (++seen > MAX_READS) break
      const k = Number(key)
      const v = (m as Record<string, unknown>)[key]
      if (Number.isInteger(k) && k >= 0 && k <= 86_400 && typeof v === 'number' && Number.isFinite(v) && isLevel(v)) reads.push([k, v])
    }
  }
  reads.sort((a, b) => a[0] - b[0])
  if (start === null || reads.length === 0) return {}
  const levels = reads.map((r) => r[1])
  const events = [s.bodyBatteryActivityEvents, s.bodyBatteryActivityEventList].flatMap((e) => list(e, 50))
  const night = events
    .filter((e) => e.eventType === 'SLEEP' && num(e.eventStartTimeInSeconds) !== null && (num(e.duration) ?? 0) > 0)
    .sort((a, b) => num(b.duration)! - num(a.duration)!)[0]
  let wake: number | null = null
  if (night) {
    const at = num(night.eventStartTimeInSeconds)! + num(night.duration)! - start
    wake = reads.find(([k]) => k >= at && k <= at + WAKE_SLACK_S)?.[1] ?? reads.filter(([k]) => k <= at && k >= at - WAKE_SLACK_S).at(-1)?.[1] ?? null
  }
  const localStart = (((start + offset) % 86_400) + 86_400) % 86_400
  if (wake === null && localStart <= 300) {
    const morning = reads.filter(([k]) => localStart + k < 12 * 3600).map((r) => r[1])
    if (morning.length > 0) wake = Math.max(...morning)
  }
  const impact = night ? num(night.bodyBatteryImpact) : null
  return { bbWake: wake, bbHigh: Math.max(...levels), bbLow: Math.min(...levels), bbSleep: impact !== null && Math.abs(impact) <= 100 ? impact : null }
}

/** The numbers in one of Garmin's offset → value maps (SpO2 readings, breaths per minute): only real readings. */
function mapValues(m: unknown): number[] {
  if (!m || typeof m !== 'object') return []
  return Object.values(m as Record<string, unknown>).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
}

/** Garmin marks a stress average it couldn't work out as negative. */
const positive = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 ? n : null
}

/** A sample's value holds until the next one; past a longer gap than this (a pause) it holds for its own second only. */
const MAX_GAP_S = 5

/** Moving time, average and normalized power, and the mean of heart rate squared, from an activity's samples. */
export function fromSamples(samples: readonly Record<string, unknown>[]): { movingS: number | null; avgW: number | null; npW: number | null; hrSq: number | null } {
  const s = samples
    .map((x) => ({ t: num(x.startTimeInSeconds), w: num(x.powerInWatts), hr: num(x.heartRate), moving: num(x.movingDurationInSeconds) }))
    .filter((x): x is { t: number; w: number | null; hr: number | null; moving: number | null } => x.t !== null)
    .sort((a, b) => a.t - b.t)
  let movingS: number | null = null
  for (const x of s) if (x.moving !== null) movingS = Math.max(movingS ?? 0, x.moving)
  // each sample's value for each whole second until the next sample (the last one counts for a second)
  const watts: number[] = []
  let hrSum = 0
  let hrSeconds = 0
  for (let i = 0; i < s.length; i++) {
    const next = i + 1 < s.length ? s[i + 1]!.t - s[i]!.t : 1
    if (next <= 0) continue
    const gap = next > MAX_GAP_S ? 1 : Math.round(next)
    const { w, hr } = s[i]!
    if (w !== null && w >= 0 && w < 3000) for (let k = 0; k < gap; k++) watts.push(w)
    if (hr !== null && hr > 0 && hr < 250) {
      hrSum += hr * hr * gap
      hrSeconds += gap
    }
  }
  const avgW = watts.length > 0 ? Math.round(watts.reduce((a, b) => a + b, 0) / watts.length) : null
  return { movingS: movingS !== null ? Math.round(movingS) : null, avgW, npW: normalizedPower(watts), hrSq: hrSeconds > 0 ? Math.round(hrSum / hrSeconds) : null }
}

/** Normalized power from one reading a second: the 30-second rolling average, to the fourth power, averaged, and the fourth root. Null under 30 s. */
function normalizedPower(watts: readonly number[]): number | null {
  if (watts.length < 30) return null
  let rolling = 0
  let sum4 = 0
  let n = 0
  for (let i = 0; i < watts.length; i++) {
    rolling += watts[i]!
    if (i >= 30) rolling -= watts[i - 30]!
    if (i >= 29) {
      sum4 += (rolling / 30) ** 4
      n++
    }
  }
  return Math.round((sum4 / n) ** 0.25)
}

// Bits ----------------------------------------------------------------------------------------------

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A random URL-safe token of `bytes` random bytes (48 make a 64-character PKCE verifier). */
export function randomToken(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** PKCE S256: base64url(sha256(verifier)). */
export async function challengeOf(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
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

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The request's body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  const length = Number(req.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > max) return null
  const bytes = await readStreamCapped(req.body, max)
  return bytes ? new TextDecoder().decode(bytes) : null
}

async function readStreamCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0)
  const reader = body.getReader()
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

/** Whether a URL's secret part is the server's, compared in constant time; a server secret under 32 characters never matches. */
export function sameSecret(given: string, want: string): boolean {
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(want)
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0 && want.length >= 32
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

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } })
}
