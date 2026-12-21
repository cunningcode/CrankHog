// The texts function: a text when a friend starts riding (December 2026,
// migration *_friend_ride_texts.sql). It alone sends texts, through Twilio
// from CrankHog's toll-free number, and nothing else ever holds Twilio's keys.
//
// - POST {op:'status'}: whether texts are set up on this server (the app shows
//   Settings → Community → Texts when friends ride only then). No sign-in.
// - POST {op:'code', phone} with the rider's session: texts a 6-digit code to
//   that number (E.164; the app writes it so, core/community/ride-texts.ts),
//   kept only as its hash, 10 minutes, under the database's limits.
// - POST {op:'verify', code, zone} with the rider's session: the right code
//   proves the number and turns texts on.
// - POST /ride/<TEXTS_SECRET> {rider}: from the database's trigger when a
//   rider's "Riding now" goes on. The secret path is the key, compared in
//   constant time. Answered 202 at once, the texts after. ride_texts_due says
//   whom to text and ride_push_due which devices to notify (push.ts: Web Push
//   and APNs, free), recording each as it hands it out. A friend texted isn't
//   also notified.
// - POST /morning/<TEXTS_SECRET> {rider}: from the database's trigger when a
//   rider's WHOOP recovery comes in and they have the morning check-in on
//   (*_whoop_morning.sql). whoop_morning_due hands it out once a day: a
//   notification to their own devices, and a text if they asked for one, which
//   never says anything about their health.
// Texts need Twilio; push needs VAPID keys (web) or an APNs key (iPhone). Each
// works without the others, and status says which are set up.
// Phone numbers and codes are never logged. A number Twilio says replied STOP
// (error 21610) is switched off in the database too.
import { cleanText } from './filter.ts'
import { sendApns, sendWebPush, type Apns, type PushNote, type Vapid } from './push.ts'

export interface Db {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The user id a session belongs to, or null when it isn't one. */
  user(jwt: string): Promise<string | null>
}

export interface Twilio {
  accountSid: string
  authToken: string
  /** A Messaging Service (MG…) or a number (+1…) to send from. */
  from: string
}

export interface Deps {
  db: Db | null
  twilio: Twilio | null
  vapid?: Vapid | null
  apns?: Apns | null
  /** TEXTS_SECRET: the ride path's key. */
  secret: string
  fetch?: typeof fetch
  /** Six digits. */
  code?: () => string
  /** Keeps the worker alive for work after the answer (Supabase's EdgeRuntime.waitUntil). */
  waitUntil?: (work: Promise<unknown>) => void
  twilioUrl?: string
}

const TWILIO_URL = 'https://api.twilio.com/2010-04-01'
const MAX_BODY = 2048
// US and Canadian numbers only (the toll-free number texts nowhere else; no SMS pumping abroad)
const E164 = /^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Twilio: the number replied STOP. */
const UNSUBSCRIBED = 21610
/** Twilio: not a number it can text (invalid, a landline, a country not allowed). */
const CANT_TEXT = new Set([21211, 21214, 21408, 21612, 21614])

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  const ride = /\/ride\/([^/]+)$/.exec(path)
  const morning = /\/morning\/([^/]+)$/.exec(path)
  const body = await readBody(req)
  if (ride) return fromDatabase(ride[1]!, body, deps, textFriends)
  if (morning) return fromDatabase(morning[1]!, body, deps, checkIn)
  if (body === null) return json(400, { message: 'Bad request' })
  const ready = deps.db !== null && deps.twilio !== null
  if (body.op === 'status') {
    const db = deps.db !== null
    return json(200, { available: ready, push: { web: db && deps.vapid ? deps.vapid.publicKey : null, apns: db && !!deps.apns } })
  }
  if (!ready) return json(503, { message: 'Texts aren’t set up on this server.' })
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const user = jwt ? await deps.db!.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first.' })
  if (body.op === 'code') return sendCode(user, body.phone, deps)
  if (body.op === 'verify') return verify(user, body.code, body.zone, deps)
  return json(400, { message: 'Bad request' })
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const length = Number(req.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > MAX_BODY) return null
  const text = await req.text().catch(() => null)
  if (text === null || text.length > MAX_BODY) return null
  try {
    const v = JSON.parse(text) as unknown
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// Proving a number --------------------------------------------------------------------------------------

async function sendCode(user: string, phone: unknown, deps: Deps): Promise<Response> {
  if (typeof phone !== 'string' || !E164.test(phone)) return json(400, { message: 'That doesn’t look like a US or Canadian mobile number.' })
  const db = deps.db!
  const code = (deps.code ?? randomCode)()
  const refused = await db.rpc<string | null>('ride_texts_code_begin', { p_user: user, p_phone: phone, p_hash: await codeHash(user, code) })
  if (refused) return json(429, { message: refused })
  const sent = await sendText(phone, `Your CrankHog code is ${code}. It’s good for 10 minutes.`, deps)
  if (sent === 'ok') return json(200, { sent: true })
  await db.rpc('ride_texts_code_failed', { p_user: user }).catch(() => undefined)
  if (sent === 'cant-text') return json(400, { message: 'That number can’t get texts. Check it and try again.' })
  if (sent === 'stopped') return json(400, { message: 'That number replied STOP to CrankHog. Text START to CrankHog’s number, then try again.' })
  return json(502, { message: 'The text didn’t go. Try again in a minute.' })
}

async function verify(user: string, code: unknown, zone: unknown, deps: Deps): Promise<Response> {
  if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code.trim())) return json(400, { message: 'The code is six digits.' })
  const said = await deps.db!.rpc<string>('ride_texts_code_check', {
    p_user: user,
    p_hash: await codeHash(user, code.trim()),
    p_zone: typeof zone === 'string' && zone.length <= 64 ? zone : null,
  })
  return said === 'ok' ? json(200, { verified: true }) : json(400, { message: said || 'That didn’t work. Ask for a new code.' })
}

export async function codeHash(user: string, code: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${user}:${code}`)))
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function randomCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000
  return String(n).padStart(6, '0')
}

// A friend started riding --------------------------------------------------------------------------------

/** A call from one of the database's triggers about `rider`, on a secret path: answered at once, the work after. */
async function fromDatabase(key: string, body: Record<string, unknown> | null, deps: Deps, send: (rider: string, deps: Deps) => Promise<void>): Promise<Response> {
  if (!deps.secret || !sameText(key, deps.secret)) return json(404, { message: 'Not found' })
  const rider = body?.rider
  if (typeof rider !== 'string' || !UUID.test(rider)) return json(400, { message: 'Bad request' })
  if (!deps.db || !(deps.twilio || deps.vapid || deps.apns)) return json(503, { message: 'Texts aren’t set up on this server.' })
  const work = send(rider, deps).catch((e) => console.error('ride texts:', e instanceof Error ? e.message : 'failed'))
  if (deps.waitUntil) deps.waitUntil(work)
  else await work
  return json(202, { ok: true })
}

interface Due {
  to_user: string
  phone: string
  rider_name: string
}

async function textFriends(rider: string, deps: Deps): Promise<void> {
  const db = deps.db!
  if (deps.twilio) {
    const due = (await db.rpc<Due[] | null>('ride_texts_due', { p_rider: rider })) ?? []
    if (due.length > 0) {
      const words = rideWords(due[0]!.rider_name)
      await fewAtATime(due, async (d) => {
        const sent = await sendText(d.phone, words, deps)
        if (sent === 'stopped') await db.rpc('ride_texts_stopped', { p_phone: d.phone }).catch(() => undefined)
      })
    }
  }
  if (deps.vapid || deps.apns) await notifyFriends(rider, deps)
}

interface Device {
  endpoint: string
  kind: 'web' | 'apns'
  p256dh: string | null
  auth: string | null
  sandbox: boolean
}

interface PushDue extends Device {
  rider_name: string
}

async function notifyFriends(rider: string, deps: Deps): Promise<void> {
  const due = (await deps.db!.rpc<PushDue[] | null>('ride_push_due', { p_rider: rider })) ?? []
  if (due.length > 0) await notify(due, rideNote(rider, due[0]!.rider_name), deps)
}

/** The note to each device; one that's gone is forgotten. */
async function notify(devices: Device[], note: PushNote, deps: Deps): Promise<void> {
  const db = deps.db!
  const f = deps.fetch ?? fetch
  await fewAtATime(devices, async (d) => {
    let sent: string = 'failed'
    if (d.kind === 'web' && deps.vapid && d.p256dh && d.auth) sent = await sendWebPush({ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth }, note, deps.vapid, f)
    if (d.kind === 'apns' && deps.apns) {
      sent = await sendApns(d.endpoint, d.sandbox, note, deps.apns, f)
      // a development build's token: try the sandbox once, and remember it
      if (sent === 'wrong-environment' && !d.sandbox) {
        sent = await sendApns(d.endpoint, true, note, deps.apns, f)
        if (sent === 'ok') await db.rpc('push_sandbox', { p_endpoint: d.endpoint }).catch(() => undefined)
      }
    }
    if (sent === 'gone' || sent === 'wrong-environment') await db.rpc('push_gone', { p_endpoint: d.endpoint }).catch(() => undefined)
  })
}

async function fewAtATime<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += 5) await Promise.all(items.slice(i, i + 5).map(work))
}

/** The friend's first name as friends see it, through the word filter, or "A friend". */
export function whoOf(displayName: string): string {
  const first = (displayName.trim().split(/\s+/)[0] ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 20)
  return !first || first === 'Rider' || cleanText(first) !== first ? 'A friend' : first
}

/** The notification: tapping it opens the friend's profile, where Watch is while they ride. */
export function rideNote(rider: string, displayName: string): PushNote {
  return { title: `${whoOf(displayName)} just started riding`, body: 'Open CrankHog to ride along or watch.', path: `/community/rider/${rider}`, tag: `riding-${rider}` }
}

/** The text: the rider's first name as friends see it, or "A friend". */
export function rideWords(displayName: string): string {
  return `CrankHog: ${whoOf(displayName)} just started riding. Open CrankHog to ride along or watch. Reply STOP to stop these texts.`
}

/** Constant-time comparison of two strings. */
export function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

// The morning check-in ------------------------------------------------------------------------------------

async function checkIn(rider: string, deps: Deps): Promise<void> {
  const db = deps.db!
  const due = (await db.rpc<{ recovery: number; notify: boolean; phone: string | null }[] | null>('whoop_morning_due', { p_user: rider }))?.[0]
  if (!due) return
  if (due.phone && deps.twilio) {
    const sent = await sendText(due.phone, MORNING_TEXT, deps)
    if (sent === 'stopped') await db.rpc('ride_texts_stopped', { p_phone: due.phone }).catch(() => undefined)
  }
  if (due.notify && (deps.vapid || deps.apns)) await notify((await db.rpc<Device[] | null>('morning_devices', { p_user: rider })) ?? [], morningNote(due.recovery), deps)
}

/** Nothing about the rider's health: a text goes through Twilio and the carriers, and sits on a lock screen. */
export const MORNING_TEXT = 'CrankHog: your recovery is in. Open CrankHog to keep today’s plan or make it easier. Reply STOP to stop these texts.'

/** The notification, by WHOOP's own bands (red under 34, green from 67): tapping it opens Home, where the readiness card is. */
export function morningNote(recovery: number): PushNote {
  const body = recovery < 34 ? 'In the red. Open CrankHog to make today easier, or keep the plan.' : recovery < 67 ? 'In the yellow. Open CrankHog to look over today’s plan.' : 'In the green: today’s plan stands.'
  return { title: `Recovery ${Math.round(recovery)} %`, body, path: '/', tag: 'morning' }
}

// Twilio -------------------------------------------------------------------------------------------------

type Sent = 'ok' | 'stopped' | 'cant-text' | 'failed'

async function sendText(to: string, text: string, deps: Deps): Promise<Sent> {
  const t = deps.twilio!
  const f = deps.fetch ?? fetch
  const form = new URLSearchParams({ To: to, Body: text })
  form.set(t.from.startsWith('MG') ? 'MessagingServiceSid' : 'From', t.from)
  try {
    const res = await f(`${deps.twilioUrl ?? TWILIO_URL}/Accounts/${encodeURIComponent(t.accountSid)}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${t.accountSid}:${t.authToken}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return 'ok'
    const err = (await res.json().catch(() => null)) as { code?: unknown } | null
    const code = typeof err?.code === 'number' ? err.code : 0
    if (code === UNSUBSCRIBED) return 'stopped'
    if (CANT_TEXT.has(code)) return 'cant-text'
    console.error('twilio refused a text:', res.status, code)
    return 'failed'
  } catch {
    return 'failed'
  }
}
