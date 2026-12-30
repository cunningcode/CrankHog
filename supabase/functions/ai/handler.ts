// CrankHog's AI server: how the web and iPhone apps reach the rider's own AI
// provider (Anthropic, OpenAI or xAI's Grok) with the rider's own API key. The
// Mac app calls the provider from its main process (src/main/ai/); a page has
// nowhere safe to keep a key, so here the key stays in the rider's account,
// encrypted in Supabase Vault, and only this function uses it. It is never sent
// back to any app, and never logged; nor are prompts or replies.
//
// The key and the rider's choice of provider and model are the very secrets the
// Mac's cloud sync keeps (src/main/cloud/secrets-sync.ts): `ai.key.<provider>`
// and `ai.config`, Vault entries `<user_id>/<name>` read and written through
// get_my_secrets, put_my_secret and delete_my_secret *with the rider's own
// session*, so this function reaches no one else's and needs no new way into
// Vault. A key saved on the Mac works on the phone, and one typed on the phone
// reaches the Mac at its next sync.
//
// Every call carries the rider's CrankHog session in Authorization (CORS open,
// the session being the key). POST JSON { op }:
//   status     which providers have a key (never a value), the provider and model chosen, today's calls
//   configure  { provider?, model?, apiKey?, deviceId }: as the Mac's ai.configure; the key is sent once and kept
//   models     { provider }: the models the key can use, as the Mac lists them
//   call       the request the page built (system prompt, messages, tools, output schema; see readCall), for the
//              provider the rider allowed (`provider`: a different one in the account is refused, so data only goes
//              where the rider said it may). Answered as server-sent events: `delta` (streamed text), then `end`
//              with the reply, or `error`; comments keep the line open while a long answer is worked out.
// Each rider gets DAILY_CALLS calls a UTC day (ai_count_call, supabase/migrations/*_ai_cloud.sql), and each call
// runs at most maxCallMs: the Edge Function's own wall clock, less a margin.
//
// The provider requests are the Mac's (src/main/ai/providers/anthropic.ts and openai.ts, which use the official
// SDKs), written out as plain HTTP: the same parameters, the call asked again at the model's own output limit when
// it refuses a bigger one, one retry of a busy or failed connection, and the same answers read back. Plain web
// APIs only (Request, Response, fetch, streams), so the tests run it under Node; index.ts serves it on Deno.

import { monthsOf, planMicro } from '../_shared/ai-plans.ts'

export { planMicro }

export type KeyedProvider = 'anthropic' | 'openai' | 'grok'
/** `crankhog`: AI set up for the rider, on CrankHog's own Claude key, for riders who pay what it costs (see Hosted below). */
type ProviderId = KeyedProvider | 'ollama' | 'crankhog'
export const KEYED: readonly KeyedProvider[] = ['anthropic', 'openai', 'grok']

/**
 * The purposes an app may ask for, and the most output each may ask (core/ai/types.ts PURPOSE_DEFAULTS' maxTokens;
 * a test checks they agree). Only the coach chat carries tools.
 */
export const PURPOSE_MAX_TOKENS = {
  'quip-pack': 8000,
  'live-line': 1500,
  debrief: 16_000,
  workout: 16_000,
  'session-workout': 16_000,
  chat: 32_000,
  'ride-title': 1500,
  'fitness-summary': 4000,
  'training-plan': 16_000,
  'plan-import': 32_000,
  'plan-outline': 16_000,
  'plan-weeks': 32_000,
  'shout-out': 1500,
  'race-info': 8000,
  'race-odds': 4000,
  'gym-entry': 8000,
} as const
type Purpose = keyof typeof PURPOSE_MAX_TOKENS
export const PURPOSES = Object.keys(PURPOSE_MAX_TOKENS) as Purpose[]

/** The Mac's default model per provider (src/main/ai/provider.ts DEFAULT_MODEL; a test checks they agree). */
export const DEFAULT_MODEL: Record<ProviderId, string> = { anthropic: 'claude-opus-5-5', openai: '', grok: '', ollama: '', crankhog: '' }

/** Who each provider is, in its messages (as the Mac words them). */
const NAME: Record<KeyedProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI', grok: 'xAI' }
/** …and in Settings. */
const SETTINGS_NAME: Record<ProviderId, string> = { anthropic: 'Anthropic', openai: 'OpenAI', grok: 'xAI (Grok)', ollama: 'Ollama', crankhog: 'CrankHog' }

/** Which models can chat (src/main/ai/providers/openai.ts OPENAI and GROK; a test checks they agree). */
export const CHAT_MODEL: Record<'openai' | 'grok', (id: string) => boolean> = {
  openai: (id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding)/.test(id),
  grok: (id) => /^grok/.test(id) && !/(image|imagine|vision|video|embed|tts|voice)/.test(id),
}

export interface ProviderUrls {
  anthropic: string
  openai: string
  grok: string
}

export const PROVIDER_URLS: ProviderUrls = { anthropic: 'https://api.anthropic.com/v1', openai: 'https://api.openai.com/v1', grok: 'https://api.x.ai/v1' }

/** The database: service-role calls, who a session belongs to, and calls made as the rider. */
export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
  /** An RPC run under the rider's own session, so `auth.uid()` is theirs (Vault through the Mac's own functions). `apikey`: the project's publishable key the app sent, should the server not know it. */
  asRider<T = unknown>(jwt: string, fn: string, args: Record<string, unknown>, apikey?: string | null): Promise<T>
}

export interface Deps {
  /** Null where the server has no database: then nothing works and it says so. */
  db: Db | null
  urls?: ProviderUrls
  fetch?: typeof fetch
  now?: () => number
  /** Waiting before a retry (tests make it instant). */
  sleep?: (ms: number) => Promise<void>
  /** The longest a call may run: the function's wall clock (150 s on Supabase's free plan, 400 s paid) less a margin. */
  maxCallMs?: number
  /** Calls a rider may make a UTC day. */
  dailyCalls?: number
  /** How often a comment keeps the line open while nothing else is said. */
  pingMs?: number
  /** AI set up for riders, on CrankHog's own key; absent where the server hasn't one (then it isn't offered). */
  hosted?: Hosted
  /** Keeps the worker alive until a call's own work is done, even once the app has gone (EdgeRuntime.waitUntil). */
  waitUntil?: (work: Promise<unknown>) => void
  /** How often a kept reply whose app has gone looks whether the rider stopped it. */
  stopCheckMs?: number
}

/** CrankHog's own Claude key. What a rider's month of AI comes to is their plan's (planMicro). */
export interface Hosted {
  key: string
}

export const DAILY_CALLS = 300
export const MAX_CALL_MS = 140_000
const PING_MS = 15_000
const STOP_CHECK_MS = 2_000
/** A kept reply still under way this long past the longest call: the worker died, and it never comes. */
const LOST_AFTER_MS = 30_000
/** The whole request. The coach chat's longest is the app's limit of 60 messages of 60,000 characters. */
export const MAX_BODY = 4_000_000
const MAX_MESSAGES = 64
const MAX_MESSAGE = 60_000
/** Pictures in the coach chat, as the app makes them (src/core/ai/images.ts): JPEG, base64, at most 2,000 px a side. */
interface Picture {
  type: 'image/jpeg'
  data: string
}
export const MAX_IMAGES = 4
export const MAX_IMAGE_CHARS = 600_000
export const MAX_IMAGES_CHARS = 2_400_000
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
/** The most tokens a picture that size is billed as (width × height / 750), for the most a call may cost. */
export const PICTURE_TOKENS = 5_400
export const MAX_SYSTEM = 50_000
/** The coach chat's context: its voice and training data (the app's limit). */
export const MAX_CONTEXT = 60_000
/** The most output any purpose asks for. */
export const MAX_OUTPUT_TOKENS = Math.max(...Object.values(PURPOSE_MAX_TOKENS))
const MAX_TOOLS = 16
/** A tool's or an output format's JSON schema, as JSON. */
const MAX_SCHEMA = 100_000
/** The most of a provider's refusal kept to say what went wrong. */
const MAX_ERROR_BODY = 8_000
const LIST_MS = 15_000

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/
/** An API key: printable, no spaces, as the providers make them. */
const API_KEY = /^[\x21-\x7e]{8,300}$/
/** The name the app gives a reply it may come back for (its stream's id). */
const REPLY = /^[A-Za-z0-9_-]{6,64}$/
const DEVICE = /^[A-Za-z0-9._-]{1,64}$/
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/
const FORMAT_NAME = /^[A-Za-z0-9_-]{1,64}$/

const CONFIG = 'ai.config'
const keyName = (p: KeyedProvider) => `ai.key.${p}`

export async function handle(req: Request, deps: Deps): Promise<Response> {
  // a call's time runs from here: the function's wall clock counts from the request's arrival
  const arrived = (deps.now ?? Date.now)()
  // the web and iPhone apps call from a page: the browser asks first
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  const { db } = deps
  if (!db) return json(503, { message: 'AI through a CrankHog account isn’t set up on this server' })
  // the session first: nothing of the body is read for someone not signed in
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  if (!jwt || !user) return json(401, { message: 'Sign in to CrankHog first', code: 'signed-out' })
  const rider: Rider = { jwt, user, apikey: req.headers.get('apikey') }
  try {
    const raw = await readCapped(req, MAX_BODY)
    if (raw === null) return json(413, { message: 'That’s more than the AI can be sent in one go', code: 'budget' })
    let body: unknown
    try {
      body = JSON.parse(new TextDecoder().decode(raw))
    } catch {
      return json(400, { message: 'Bad request' })
    }
    if (!isPlain(body)) return json(400, { message: 'Bad request' })
    if (body.op === 'status') return json(200, await status(rider, deps))
    if (body.op === 'configure') return await configure(rider, body, deps)
    if (body.op === 'models') return await models(rider, body, deps)
    if (body.op === 'call') {
      const work = call(rider, body, req.signal, arrived, deps)
      // a reply the app may come back for is started even if the phone locks this second
      if (keepOf(body)) deps.waitUntil?.(work.catch(() => undefined))
      return await work
    }
    if (body.op === 'reply' || body.op === 'drop') return await kept(rider, body, deps)
    return json(400, { message: 'Bad request' })
  } catch (e) {
    if (e instanceof SessionRefused) return json(401, { message: 'Sign in to CrankHog again', code: 'signed-out' })
    return json(503, { message: 'CrankHog’s server couldn’t reach your account just now. Try again in a minute.' })
  }
}

// The rider's settings, from Vault ------------------------------------------------------------------------

interface Rider {
  jwt: string
  user: string
  apikey: string | null
}

/** The rider's session refused by the database (expired, or signed out elsewhere). */
export class SessionRefused extends Error {}

interface AiConfig {
  provider: ProviderId | null
  models: Partial<Record<ProviderId, string>>
  /** Anything else the Mac keeps there (the Ollama host), kept as it is. */
  [k: string]: unknown
}

const PROVIDERS: readonly ProviderId[] = ['anthropic', 'openai', 'grok', 'ollama', 'crankhog']
const isProvider = (v: unknown): v is ProviderId => typeof v === 'string' && (PROVIDERS as readonly string[]).includes(v)
const isKeyed = (v: unknown): v is KeyedProvider => typeof v === 'string' && (KEYED as readonly string[]).includes(v)

/** The Mac's `ai.config`, read as the Mac reads it: anything unreadable is AI turned off. */
export function readConfig(raw: string | undefined): AiConfig {
  let c: unknown
  try {
    c = raw ? JSON.parse(raw) : null
  } catch {
    c = null
  }
  if (!isPlain(c)) return { provider: null, models: {} }
  const models: Partial<Record<ProviderId, string>> = {}
  if (isPlain(c.models)) for (const p of PROVIDERS) if (typeof c.models[p] === 'string') models[p] = c.models[p] as string
  return { ...c, provider: isProvider(c.provider) ? c.provider : null, models }
}

interface Settings {
  config: AiConfig
  keys: Partial<Record<KeyedProvider, string>>
}

async function settingsOf(rider: Rider, db: Db): Promise<Settings> {
  let rows: unknown
  try {
    rows = await db.asRider(rider.jwt, 'get_my_secrets', { p_names: [CONFIG, ...KEYED.map(keyName)] }, rider.apikey)
  } catch (e) {
    throw (e as { status?: unknown }).status === 401 ? new SessionRefused() : e
  }
  const byName = new Map<string, string>()
  if (Array.isArray(rows)) for (const r of rows) if (isPlain(r) && typeof r.name === 'string' && typeof r.value === 'string') byName.set(r.name, r.value)
  const keys: Partial<Record<KeyedProvider, string>> = {}
  for (const p of KEYED) {
    const k = byName.get(keyName(p))
    if (k) keys[p] = k
  }
  return { config: readConfig(byName.get(CONFIG)), keys }
}

const modelFor = (c: AiConfig, p: ProviderId) => c.models[p] || DEFAULT_MODEL[p]

export interface AiStatus {
  provider: ProviderId | null
  /** A provider this server can call, with a key (or, for `crankhog`, a plan). Ollama, which runs on the Mac, never is here. */
  configured: boolean
  model: string | null
  keys: Record<KeyedProvider, boolean>
  /** Calls made today (UTC) and the day's allowance, when the server could count them. */
  used?: number
  cap?: number
  /** AI set up for the rider, where this server offers it: their plan and how much of the month's AI is used. */
  hosted?: HostedStatus
}

export interface HostedStatus {
  /** Paid up: CrankHog runs AI for them. */
  active: boolean
  /** Paddle's word for the subscription, or null with none. */
  status: string | null
  /** The plan (standard, plus or max) and whether it's paid by the month or the year, when known. */
  plan: string | null
  cycle: string | null
  /** When this month of the plan ends (ISO; a yearly plan's AI runs a month at a time), or null. */
  periodEnd: string | null
  /** When a cancellation or pause set in Paddle ends the plan (ISO), or null. */
  endsAt: string | null
  /** The month's own AI used, as a share of it (1 = all of it). */
  used: number
  /** Extra months bought and not used yet, in months as bought (0.5 = half one); used once the month's is. */
  extra: number
  /** Nearly out (or past due): on the small model until the month ends or an extra month comes in. */
  small: boolean
  /** Out: nothing until the month ends or an extra month comes in. */
  paused: boolean
}

function statusOf(s: Settings, hosted: HostedStatus | null): AiStatus {
  const p = s.config.provider
  return {
    provider: p,
    configured: p === 'crankhog' ? !!hosted?.active && !hosted.paused : isKeyed(p) && !!s.keys[p],
    // CrankHog picks the model for each call itself
    model: p && p !== 'crankhog' ? modelFor(s.config, p) || null : null,
    keys: { anthropic: !!s.keys.anthropic, openai: !!s.keys.openai, grok: !!s.keys.grok },
    ...(hosted ? { hosted } : {}),
  }
}

async function status(rider: Rider, deps: Deps): Promise<AiStatus> {
  const db = deps.db!
  const settings = await settingsOf(rider, db)
  const hosted = deps.hosted ? await hostedState(rider.user, db).then(hostedStatus, () => null) : null
  const s = statusOf(settings, hosted)
  const used = await db.rpc<unknown>('ai_calls_today', { p_user: rider.user }).catch(() => null)
  return typeof used === 'number' ? { ...s, used, cap: deps.dailyCalls ?? DAILY_CALLS } : s
}

async function configure(rider: Rider, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  const db = deps.db!
  const { provider, model, apiKey } = body
  if (provider === 'ollama') return json(400, { message: 'Ollama runs on your Mac: choose it in the Mac app' })
  if (provider === 'crankhog' && !deps.hosted) return json(400, { message: 'CrankHog doesn’t run AI on this server' })
  if (provider !== undefined && provider !== null && provider !== 'crankhog' && !isKeyed(provider)) return json(400, { message: 'Bad request' })
  if (model !== undefined && (typeof model !== 'string' || !MODEL.test(model))) return json(400, { message: 'Bad request' })
  const key = typeof apiKey === 'string' ? apiKey.trim() : apiKey
  if (key !== undefined && key !== null && (typeof key !== 'string' || !API_KEY.test(key))) return json(400, { message: 'That doesn’t look like an API key' })
  const device = typeof body.deviceId === 'string' && DEVICE.test(body.deviceId) ? body.deviceId : 'ai-server'
  const now = new Date((deps.now ?? Date.now)()).toISOString()
  const asRider = async (fn: string, args: Record<string, unknown>) => {
    try {
      return await db.asRider(rider.jwt, fn, args, rider.apikey)
    } catch (e) {
      throw (e as { status?: unknown }).status === 401 ? new SessionRefused() : e
    }
  }

  // as the Mac's AiService.configure: the provider, then the model for the provider meant, then its key; everything
  // checked before anything's written, so a refused change changes nothing
  const s = await settingsOf(rider, db)
  const target = provider === undefined ? s.config.provider : provider
  if (key !== undefined && !isKeyed(target)) return json(400, { message: 'Choose a provider first' })
  const next: AiConfig = { ...s.config, models: { ...s.config.models } }
  if (provider !== undefined) next.provider = provider as ProviderId | null
  // a model only for a provider this server calls: never Ollama's, which the Mac keeps
  if (model !== undefined && isKeyed(target)) next.models[target] = model
  if (provider !== undefined || (model !== undefined && isKeyed(target))) await asRider('put_my_secret', { p_name: CONFIG, p_value: JSON.stringify(next), p_changed_at: now, p_device_id: device })
  if (key !== undefined && isKeyed(target)) {
    if (key) await asRider('put_my_secret', { p_name: keyName(target), p_value: key, p_changed_at: now, p_device_id: device })
    else await asRider('delete_my_secret', { p_name: keyName(target), p_changed_at: now, p_device_id: device })
  }
  return json(200, await status(rider, deps))
}

// Models ---------------------------------------------------------------------------------------------------

async function models(rider: Rider, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  const p = body.provider
  if (p === 'ollama') return json(200, { models: [], error: 'Ollama runs on your Mac' })
  // CrankHog picks the model for each call
  if (p === 'crankhog') return json(200, { models: [] })
  if (!isKeyed(p)) return json(400, { message: 'Bad request' })
  const key = (await settingsOf(rider, deps.db!)).keys[p]
  if (!key) return json(200, { models: [], error: `Add your ${NAME[p]} API key first` })
  try {
    return json(200, { models: await listModels(p, key, deps) })
  } catch (e) {
    return json(200, { models: [], error: e instanceof CallError ? e.message : `Could not reach ${NAME[p]}` })
  }
}

async function listModels(p: KeyedProvider, key: string, deps: Deps): Promise<string[]> {
  const f = deps.fetch ?? fetch
  const base = (deps.urls ?? PROVIDER_URLS)[p]
  const signal = AbortSignal.timeout(LIST_MS)
  const get = async (url: string, headers: Record<string, string>) => {
    let res: Response
    try {
      res = await f(url, { headers, signal })
    } catch {
      throw new CallError(signal.aborted ? (p === 'anthropic' ? 'The AI provider timed out' : `${NAME[p]} timed out`) : `Could not reach ${NAME[p]}`, signal.aborted ? 'timeout' : 'network')
    }
    if (!res.ok) throw httpError(p, res.status, await readText(res, MAX_ERROR_BODY))
    return (await res.json().catch(() => null)) as Record<string, unknown> | null
  }
  if (p === 'anthropic') {
    // every page, as the SDK's models.list does (a page holds 1,000: three is far more than Anthropic has, and keeps
    // this uncounted op to a few requests)
    const out: string[] = []
    let after: string | null = null
    for (let page = 0; page < 3; page++) {
      const r = await get(`${base}/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ''}`, anthropicHeaders(key))
      for (const m of Array.isArray(r?.data) ? r.data : []) if (isPlain(m) && typeof m.id === 'string') out.push(m.id)
      if (r?.has_more !== true || typeof r.last_id !== 'string') break
      after = r.last_id
    }
    return out
  }
  const r = await get(`${base}/models`, { authorization: `Bearer ${key}` })
  const ids = (Array.isArray(r?.data) ? r.data : []).flatMap((m: unknown) => (isPlain(m) && typeof m.id === 'string' ? [m.id] : []))
  // chat-capable text models only
  return ids.filter((id: string) => CHAT_MODEL[p](id)).sort()
}

// A call -----------------------------------------------------------------------------------------------------

type Effort = 'low' | 'medium' | 'high'

export interface CallRequest {
  /** The provider the rider allowed their data to go to (`crankhog`: Claude, through CrankHog's own key). */
  provider: KeyedProvider | 'crankhog'
  purpose: Purpose
  /** Send the reply's text as it comes. */
  stream: boolean
  system: string
  /** What the model should know that changes only with the rider's data (the coach chat's), sent after `system` and cached with it. */
  context: string | null
  messages: { role: 'user' | 'assistant'; content: string; images?: Picture[] }[]
  maxTokens: number
  effort: Effort
  timeoutMs: number
  tools: { name: string; description: string; schema: Record<string, unknown> }[]
  /** A structured answer's schema as each provider takes it (the page makes both with the SDKs' own helpers). */
  format: { name: string; anthropic?: Record<string, unknown>; openai?: Record<string, unknown> } | null
}

/** The page's request, checked and held to the limits, or what's wrong with it. */
export function readCall(b: Record<string, unknown>): CallRequest | string {
  if (!isKeyed(b.provider) && b.provider !== 'crankhog') return 'provider'
  if (typeof b.purpose !== 'string' || !(PURPOSES as readonly string[]).includes(b.purpose)) return 'purpose'
  if (typeof b.system !== 'string' || b.system.length > MAX_SYSTEM) return 'system'
  if (b.context !== undefined && b.context !== null && (typeof b.context !== 'string' || b.context.length > MAX_CONTEXT)) return 'context'
  if (!Array.isArray(b.messages) || b.messages.length < 1 || b.messages.length > MAX_MESSAGES) return 'messages'
  const messages: CallRequest['messages'] = []
  for (const m of b.messages) {
    if (!isPlain(m) || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string' || m.content.length > MAX_MESSAGE) return 'messages'
    if (m.images === undefined) {
      messages.push({ role: m.role, content: m.content })
      continue
    }
    // only the rider's own, in the coach chat
    if (b.purpose !== 'chat' || m.role !== 'user' || !Array.isArray(m.images) || m.images.length > MAX_IMAGES) return 'images'
    const images: Picture[] = []
    for (const p of m.images) {
      if (!isPlain(p) || p.type !== 'image/jpeg' || typeof p.data !== 'string' || p.data.length > MAX_IMAGE_CHARS || !BASE64.test(p.data)) return 'images'
      images.push({ type: p.type, data: p.data })
    }
    messages.push({ role: m.role, content: m.content, ...(images.length ? { images } : {}) })
  }
  if (messages.reduce((n, m) => n + (m.images ?? []).reduce((t, p) => t + p.data.length, 0), 0) > MAX_IMAGES_CHARS) return 'images'
  const purpose = b.purpose as Purpose
  // never more than the purpose itself asks for
  const most = PURPOSE_MAX_TOKENS[purpose]
  const maxTokens = typeof b.maxTokens === 'number' && Number.isFinite(b.maxTokens) ? Math.round(Math.min(Math.max(b.maxTokens, 1), most)) : most
  const effort: Effort = b.effort === 'low' || b.effort === 'high' ? b.effort : 'medium'
  const timeoutMs = typeof b.timeoutMs === 'number' && Number.isFinite(b.timeoutMs) && b.timeoutMs > 0 ? b.timeoutMs : 60_000
  const tools: CallRequest['tools'] = []
  if (b.tools !== undefined) {
    // only the coach chat proposes changes
    if (!Array.isArray(b.tools) || b.tools.length > MAX_TOOLS || (b.tools.length > 0 && purpose !== 'chat')) return 'tools'
    for (const t of b.tools) {
      if (!isPlain(t) || typeof t.name !== 'string' || !TOOL_NAME.test(t.name) || typeof t.description !== 'string' || t.description.length > 8_000 || !schemaOk(t.schema)) return 'tools'
      tools.push({ name: t.name, description: t.description, schema: t.schema as Record<string, unknown> })
    }
  }
  let format: CallRequest['format'] = null
  if (b.format !== undefined && b.format !== null) {
    const f = b.format
    if (!isPlain(f) || typeof f.name !== 'string' || !FORMAT_NAME.test(f.name)) return 'format'
    if (f.anthropic !== undefined && !schemaOk(f.anthropic)) return 'format'
    if (f.openai !== undefined && !schemaOk(f.openai)) return 'format'
    format = { name: f.name, ...(f.anthropic ? { anthropic: f.anthropic as Record<string, unknown> } : {}), ...(f.openai ? { openai: f.openai as Record<string, unknown> } : {}) }
  }
  const context = typeof b.context === 'string' && b.context ? b.context : null
  return { provider: b.provider as CallRequest['provider'], purpose, stream: b.stream === true, system: b.system, context, messages, maxTokens, effort, timeoutMs, tools, format }
}

/** The name to keep a coach chat reply under, when the app asked for that. */
const keepOf = (b: Record<string, unknown>): string | null => (b.purpose === 'chat' && typeof b.keep === 'string' && REPLY.test(b.keep) ? b.keep : null)

/**
 * A kept reply: `reply` says where it's got to, with the event the stream would have ended on once it's done; `drop`
 * lets go of it (the app has it, or the rider pressed Stop). Only ever the signed-in rider's own.
 */
async function kept(rider: Rider, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  if (typeof body.id !== 'string' || !REPLY.test(body.id)) return json(400, { message: 'Bad request' })
  const args = { p_user: rider.user, p_id: body.id }
  if (body.op === 'drop') {
    await deps.db!.rpc('ai_reply_drop', args)
    return json(200, { ok: true })
  }
  const row = await deps.db!.rpc<{ state?: unknown; reply?: unknown; age?: unknown } | null>('ai_reply_get', args)
  if (row?.state === 'done' && isPlain(row.reply)) return json(200, { state: 'done', event: row.reply.event, data: row.reply.data })
  const lost = typeof row?.age === 'number' && row.age * 1000 > (deps.maxCallMs ?? MAX_CALL_MS) + LOST_AFTER_MS
  return json(200, { state: row?.state === 'running' && !lost ? 'running' : 'none' })
}

const schemaOk = (v: unknown) => isPlain(v) && JSON.stringify(v).length <= MAX_SCHEMA

async function call(rider: Rider, body: Record<string, unknown>, clientGone: AbortSignal, arrived: number, deps: Deps): Promise<Response> {
  const db = deps.db!
  const req = readCall(body)
  if (typeof req === 'string') return json(400, { message: 'Bad request' })
  const s = await settingsOf(rider, db)
  const p = s.config.provider
  if (!p) return json(409, { message: 'AI is turned off. Pick a provider in Settings → AI.', code: 'not-configured' })
  if (p === 'ollama') return json(409, { message: 'Ollama runs only on your Mac. Pick another provider in Settings → AI to use AI here.', code: 'not-configured' })
  // the rider allowed their data to go to one provider: if the account now names another (changed on the Mac), nothing goes
  if (p !== req.provider) return json(409, { message: 'Your AI provider changed. Ask again.', code: 'provider-changed', provider: p })
  // everything that can refuse the call is checked before anything is held on a rider's month for it
  let own: { key: string; model: string } | null = null
  if (p !== 'crankhog') {
    const key = s.keys[p]
    if (!key) return json(409, { message: `Add your ${SETTINGS_NAME[p]} API key in Settings → AI`, code: 'not-configured' })
    const model = modelFor(s.config, p)
    if (!model) return json(409, { message: `Choose a ${SETTINGS_NAME[p]} model in Settings → AI`, code: 'not-configured' })
    own = { key, model }
  }
  // CrankHog's own AI is Claude
  const to: KeyedProvider = p === 'crankhog' ? 'anthropic' : p
  if (req.format && !req.format[to === 'anthropic' ? 'anthropic' : 'openai']) return json(400, { message: 'Bad request' })
  let plan: HostedRow | null = null
  if (p === 'crankhog') {
    const checked = await hostedCheck(rider, req, deps)
    if (checked instanceof Response) return checked
    plan = checked
  }
  // the page gave up while this was checked: nothing counted, nothing sent
  // (a reply to be kept goes on: the phone may only have locked)
  const keep = keepOf(body)
  if (clientGone.aborted && !keep) return json(400, { message: 'Cancelled', code: 'cancelled' })
  const cap = deps.dailyCalls ?? DAILY_CALLS
  let counted: unknown
  try {
    counted = await db.rpc('ai_count_call', { p_user: rider.user, p_max: cap })
  } catch {
    // never uncounted: a server that can't count says so
    return json(503, { message: 'CrankHog’s server couldn’t check today’s AI allowance. Try again in a minute.' })
  }
  if (typeof counted !== 'number') return json(429, { message: `That’s today’s ${cap} AI requests through your CrankHog account. More from midnight UTC.`, code: 'budget' })
  // kept from here if it can be: a server without the table yet answers as before, down the line only
  let keeping = false
  if (keep) {
    const started = await db.rpc<boolean>('ai_reply_start', { p_user: rider.user, p_id: keep }).catch(() => null)
    if (started === false || (started !== true && clientGone.aborted)) return json(400, { message: 'Cancelled', code: 'cancelled' })
    keeping = started === true
  }
  // last, the hold: from here every way out settles it (in the stream's finally, below)
  let target: Target
  if (plan) {
    const t = await hostedHold(rider, req, plan, deps)
    if (t instanceof Response) {
      // refused after all: an app that comes back for it isn't left waiting
      if (keeping) await db.rpc('ai_reply_drop', { p_user: rider.user, p_id: keep }).catch(() => undefined)
      return t
    }
    target = t
  } else {
    target = { provider: to, key: own!.key, model: own!.model, hosted: null }
  }

  const maxMs = deps.maxCallMs ?? MAX_CALL_MS
  const now = deps.now ?? Date.now
  // a kept reply outlives the line it's coming down: only the rider's Stop, left as a dropped row, ends it early
  const wanted = keeping
    ? async () => (await db.rpc<{ state?: unknown } | null>('ai_reply_get', { p_user: rider.user, p_id: keep }).catch(() => ({ state: 'running' })))?.state === 'running'
    : null
  return events(deps.pingMs ?? PING_MS, clientGone, deps.waitUntil, wanted ? { wanted, everyMs: deps.stopCheckMs ?? STOP_CHECK_MS } : null, async (say, gone) => {
    const last: { event: string; data: unknown }[] = []
    const send = (event: string, data: unknown) => {
      if (event !== 'delta') last.push({ event, data })
      say(event, data)
    }
    const ctl = new AbortController()
    const stop = () => ctl.abort()
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // what the provider said it used, as it says it: a call on CrankHog's key is paid for even if it fails part way
    const seen: Seen = { usage: {}, model: target.model, chars: 0, sent: false, started: false, done: false, inputKnown: false }
    const asked = now()
    try {
      gone.addEventListener('abort', stop)
      // gone before the listener was there: the provider is never asked (and a hold settles at nothing)
      if (gone.aborted) return
      // what's left of the call's time, counted from the request's arrival, so the worker's own limit never cuts in first
      const left = Math.max(0, Math.min(req.timeoutMs, maxMs) - (now() - arrived))
      timer = setTimeout(() => {
        timedOut = true
        ctl.abort()
      }, left)
      const out = await callProvider({ req, provider: to, key: target.key, model: target.model, signal: ctl.signal, onDelta: req.stream ? (t) => send('delta', { t }) : null, deps, seen, noFallback: !!target.hosted })
      send('end', out)
    } catch (e) {
      if (gone.aborted) return
      if (timedOut) {
        const capped = req.timeoutMs > maxMs
        send('error', { message: capped ? `The AI took longer than CrankHog’s server allows (${Math.round(maxMs / 1000)} s). Ask something narrower.` : to === 'anthropic' ? 'The AI provider timed out' : `${NAME[to]} timed out`, code: 'timeout' })
      } else {
        const err = e instanceof CallError ? e : new CallError(to === 'anthropic' ? 'Could not reach Anthropic' : `Could not reach ${NAME[to]}`, 'network')
        // on CrankHog's own key, what went wrong is CrankHog's to fix: never Anthropic's own words (its key, its billing)
        // reach the rider, only a refusal or an answer that didn't fit, which are about what was asked
        const said = target.hosted && err.code !== 'refusal' && err.code !== 'invalid-output' ? new CallError(HOSTED_DOWN, err.code === 'rate-limited' ? 'rate-limited' : 'provider') : err
        send('error', { message: said.message, code: said.code })
      }
    } finally {
      if (timer) clearTimeout(timer)
      const end = last.at(-1)
      if (keeping && end) {
        const store = () => db.rpc('ai_reply_done', { p_user: rider.user, p_id: keep, p_reply: end })
        await store().catch(store).catch(() => undefined)
      }
      gone.removeEventListener('abort', stop)
      if (target.hosted) {
        const cost = settledCost(seen, { hold: target.hosted.hold.micro, bytes: inputBytes(req), maxTokens: req.maxTokens, stopped: gone.aborted && !timedOut, aborted: ctl.signal.aborted, seconds: (now() - asked) / 1000 })
        await db.rpc('ai_hosted_settle', { p_hold: target.hosted.hold.id, p_micro: cost, p_small: target.hosted.small }).catch(() => undefined)
      }
    }
  })
}

/** What an app gets back, as the Mac's providers return it (core/ai/types.ts AiResult). */
export interface CallResult {
  text: string
  model: string
  usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }
  toolCalls?: { name: string; input: unknown }[]
  cutOff?: boolean
}

/** A failed call, with the Mac's code for it (core/ai/types.ts AiError). */
export class CallError extends Error {
  constructor(
    message: string,
    readonly code: 'timeout' | 'refusal' | 'invalid-output' | 'rate-limited' | 'auth' | 'network' | 'provider',
  ) {
    super(message)
  }
}

interface CallCtx {
  req: CallRequest
  provider: KeyedProvider
  key: string
  model: string
  signal: AbortSignal
  onDelta: ((text: string) => void) | null
  deps: Deps
  /** Filled in as the reply comes, so what a call used is known even when it fails part way. */
  seen?: Seen
  /** No refusal fallback even where the model has one: a call on CrankHog's key, held at one attempt's cost. */
  noFallback?: boolean
}

/** What a call to Claude used, as far as it got: its usage, the model that answered, and the characters it wrote. */
export interface Seen {
  usage: NonNullable<CallResult['usage']>
  model: string
  chars: number
  /** Sent to Claude at all: before this, nothing can have been billed. */
  sent: boolean
  /** Claude took it (answered 200 and began): from here it's billed. */
  started: boolean
  /** Claude said what the prompt came to (message_start), exactly. */
  inputKnown: boolean
  /** Claude said what it used in all (message_delta's usage), so the cost is known, not guessed. */
  done: boolean
  /** Each attempt Claude made, when a refusal sent it to a fallback model: each billed at its own model's prices. */
  iterations?: { model: string | null; usage: NonNullable<CallResult['usage']> }[]
}

/** Where a call goes: the rider's provider with their key, or Claude with CrankHog's (`hosted`, with its hold). */
interface Target {
  provider: KeyedProvider
  key: string
  model: string
  hosted: { small: boolean; hold: { id: string; micro: number } } | null
}

function callProvider(c: CallCtx): Promise<CallResult> {
  // asked for more output than the model allows (refused before anything streams): asked again at its own limit,
  // as the Mac's withinOutputLimit does
  const once = (maxTokens: number) => (c.provider === 'anthropic' ? anthropic(c, maxTokens) : openai(c, maxTokens))
  return once(c.req.maxTokens).catch((e: unknown) => {
    const limit = e instanceof Refused && e.status === 400 ? outputLimitIn(e.text, c.req.maxTokens) : null
    if (limit === null) throw e instanceof Refused ? httpError(c.provider, e.status, e.text) : e
    return once(limit).catch((e2: unknown) => {
      throw e2 instanceof Refused ? httpError(c.provider, e2.status, e2.text) : e2
    })
  })
}

/** A provider's refusal before it streamed anything: its status and what it said. */
class Refused extends Error {
  constructor(
    readonly status: number,
    readonly text: string,
  ) {
    super(`${status}`)
  }
}

/** A model's output limit when its refusal doesn't name it: gpt-4o's and gpt-4o-mini's. */
const OUTPUT_LIMIT_FALLBACK = 16_384

/** The output limit a refusal names, or null (src/main/ai/provider.ts outputLimitIn; a test checks they agree). */
export function outputLimitIn(message: string, asked: number): number | null {
  if (!/max_(?:output_)?tokens|(?:output|completion) tokens/i.test(message)) return null
  const m = /at most (\d+)|<=\s*(\d+)|(\d+),? which is the maximum/i.exec(message)
  const limit = m ? Number(m[1] ?? m[2] ?? m[3]) : OUTPUT_LIMIT_FALLBACK
  return limit > 0 && limit < asked ? limit : null
}

/** POSTs to the provider, once more after a busy answer or a dropped connection (the SDKs' maxRetries: 1). Non-2xx is a Refused. */
async function post(c: CallCtx, url: string, headers: Record<string, string>, body: unknown): Promise<Response> {
  const f = c.deps.fetch ?? fetch
  const sleep = c.deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const init: RequestInit = { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await f(url, init)
    } catch (e) {
      if (c.signal.aborted) throw e
      if (attempt === 0) {
        await sleep(800)
        continue
      }
      throw new CallError(c.provider === 'anthropic' ? 'Could not reach Anthropic' : `Could not reach ${NAME[c.provider]}`, 'network')
    }
    if (res.ok) return res
    const text = await readText(res, MAX_ERROR_BODY)
    const busy = res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500
    if (busy && attempt === 0 && !c.signal.aborted) {
      const after = Number(res.headers.get('retry-after'))
      await sleep(Number.isFinite(after) && after > 0 && after <= 10 ? after * 1000 : 800)
      continue
    }
    throw new Refused(res.status, text)
  }
}

function httpError(p: KeyedProvider, status: number, text: string): CallError {
  const said = messageIn(text)
  if (status === 401 || status === 403) return new CallError(`${NAME[p]} rejected the API key`, 'auth')
  if (status === 429) return new CallError(`${NAME[p]} rate limit reached; try again shortly`, 'rate-limited')
  return new CallError(`${NAME[p]} error ${status}: ${said}`, 'provider')
}

/** The provider's own words from an error body ({ error: { message } }, or { message }), else the body. */
function messageIn(text: string): string {
  try {
    const b = JSON.parse(text) as { error?: { message?: unknown }; message?: unknown }
    const m = b.error?.message ?? b.message
    if (typeof m === 'string' && m) return m.slice(0, 500)
  } catch {
    // not JSON
  }
  // an HTML error page from a proxy, or nothing: never passed up as it is
  return 'no details'
}

// Hosted: AI set up for the rider, on CrankHog's own Claude key --------------------------------------------------
//
// For riders who'd never make an AI account and paste a key: they pay CrankHog what the AI costs (through Paddle: the
// billing function), and calls go to Claude with CrankHog's key. A plan's month of AI is its price less Paddle's fee
// (planMicro): CrankHog keeps nothing of it, only what a rider leaves unused. CrankHog picks the model: Sonnet for what
// the rider asks for, Haiku for the short lines the app writes by itself, and Haiku for everything in the month's last
// sixth (HOSTED_SMALL_SHARE), then nothing until the month ends. The month is the subscription's billing period, or a
// yearly plan's month of it (ai_hosted_month). Extra months bought go in a bank that keeps from month to month and is
// used once the month's own AI is. Each call holds the most it may cost before it goes and is settled at what Claude
// reports (supabase/migrations/*_ai_hosted.sql, *_ai_hosted_plans.sql), a failed or abandoned one too.

export const HOSTED_MAIN = 'claude-sonnet-5-5'
export const HOSTED_SMALL = 'claude-haiku-5-5'

/** The model each purpose gets while the month has plenty left. */
export const HOSTED_MODEL: Record<Purpose, string> = {
  chat: HOSTED_MAIN,
  debrief: HOSTED_MAIN,
  workout: HOSTED_MAIN,
  'session-workout': HOSTED_MAIN,
  'training-plan': HOSTED_MAIN,
  'plan-import': HOSTED_MAIN,
  'plan-outline': HOSTED_MAIN,
  'plan-weeks': HOSTED_MAIN,
  'race-info': HOSTED_MAIN,
  'gym-entry': HOSTED_MAIN,
  'quip-pack': HOSTED_SMALL,
  'live-line': HOSTED_SMALL,
  'ride-title': HOSTED_SMALL,
  'shout-out': HOSTED_SMALL,
  'fitness-summary': HOSTED_SMALL,
  'race-odds': HOSTED_SMALL,
}

/** The share of a month's AI kept for the small model: past the rest, everything goes to Haiku. */
export const HOSTED_SMALL_SHARE = 1 / 6

/**
 * Claude's prices in dollars per million tokens, which is millionths of a dollar per token: input, output, cache read,
 * cache write (5-minute entries). A model this doesn't know (a refusal's fallback) is costed as the dearest.
 */
export const PRICES: Record<string, { in: number; out: number; read: number; write: number }> = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, write: 0.125 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1, write: 2.5 },
  'claude-sonnet-5': { in: 2, out: 10, read: 0.2, write: 2.5 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2, write: 5 },
  'claude-opus-5': { in: 5, out: 25, read: 0.5, write: 6.25 },
  'claude-fable-5-2': { in: 8, out: 40, read: 0.2, write: 10 },
}
const DEAREST = PRICES['claude-fable-5-2']!
/** Haiku's prompts past 100,000 tokens cost five times as much. */
const HAIKU_LONG = 100_000

/** A model's prices: by its id (a dated id by its family's), else the dearest. */
function priceOf(model: string): { id: string | null; price: (typeof PRICES)[string] } {
  const id =
    Object.keys(PRICES)
      .filter((k) => model === k || model.startsWith(`${k}-`))
      .sort((a, b) => b.length - a.length)[0] ?? null
  return { id, price: id ? PRICES[id]! : DEAREST }
}

/** One attempt's cost, in millionths of a dollar. */
function usageCost(model: string, u: NonNullable<CallResult['usage']>, out: number): number {
  const { id, price } = priceOf(model)
  const prompt = (u.inputTokens ?? 0) + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0)
  const times = id === HOSTED_SMALL && prompt > HAIKU_LONG ? 5 : 1
  return times * ((u.inputTokens ?? 0) * price.in + (u.cacheReadTokens ?? 0) * price.read + (u.cacheWriteTokens ?? 0) * price.write + out * price.out)
}

/**
 * What a call cost, in millionths of a dollar: every attempt when a refusal sent it on to a fallback model (each at
 * its own model's prices), else the call's usage. Output never reported is put at a token per 3 characters written.
 */
export function costMicro(seen: Seen): number {
  if (seen.iterations?.length) return Math.ceil(seen.iterations.reduce((n, it) => n + usageCost(it.model ?? seen.model, it.usage, it.usage.outputTokens ?? 0), 0))
  return Math.ceil(usageCost(seen.model, seen.usage, seen.usage.outputTokens ?? Math.ceil(seen.chars / 3)))
}

/**
 * The most a call may cost, held before it goes: its whole prompt as if written to the cache (the dearest way to send
 * it), a token for every byte of it (never fewer bytes than tokens, whatever the text), Haiku's rate for a long prompt,
 * and every output token it may use, thinking included. Calls on CrankHog's key never ask for a refusal's fallback
 * (which would bill a second attempt), so one attempt is the most.
 */
export function estimateMicro(model: string, bytes: number, maxTokens: number): number {
  return Math.ceil(usageCost(model, { cacheWriteTokens: bytes }, maxTokens))
}

/** Output a stopped call may have written in the time it ran: generous, so a Stop never costs CrankHog. */
export const TOKENS_PER_SECOND = 150

/**
 * What a call on CrankHog's key is settled at:
 *   finished             what Claude reported (every attempt of a fallback too)
 *   never sent           nothing
 *   stopped by the rider its prompt (as Claude said, else its most: a token a byte, cache-written) and output for
 *                        the time it ran
 *   refused before it began   nothing; cut off waiting for it to begin: the hold
 *   otherwise cut off    the most it could have cost: the hold, or the prompt as Claude said with all its output if more
 */
export function settledCost(seen: Seen, c: { hold: number; bytes: number; maxTokens: number; stopped: boolean; aborted: boolean; seconds: number }): number {
  if (seen.done) return costMicro(seen)
  if (!seen.sent) return 0
  const prompt = { inputTokens: seen.usage.inputTokens, cacheReadTokens: seen.usage.cacheReadTokens, cacheWriteTokens: seen.usage.cacheWriteTokens }
  if (c.stopped) {
    const out = Math.min(c.maxTokens, Math.ceil(Math.max(0, c.seconds) * TOKENS_PER_SECOND))
    return seen.inputKnown ? Math.ceil(usageCost(seen.model, prompt, out)) : estimateMicro(seen.model, c.bytes, out)
  }
  if (!seen.started) return c.aborted ? c.hold : 0
  if (!seen.inputKnown) return c.hold
  return Math.max(c.hold, Math.ceil(usageCost(seen.model, prompt, c.maxTokens)))
}

/** Calls on CrankHog's key a rider may have under way at once. */
export const HOSTED_IN_FLIGHT = 2
/** The most a call on CrankHog's key may send, in bytes: far past any purpose's (the chat's context is 60,000 characters), far below MAX_BODY. */
export const MAX_HOSTED_INPUT = 300_000
/** What a past-due rider may spend in a billing period while Paddle tries the card again (the small model only). */
export const HOSTED_GRACE_MICRO = 250_000

export const NO_PLAN = 'CrankHog isn’t running AI for this account. See Settings → AI.'
const HOSTED_DOWN = 'CrankHog’s AI couldn’t answer just now. Try again in a little while.'
const HOSTED_OFF = 'CrankHog doesn’t run AI on this server. Pick a provider in Settings → AI.'
const HOSTED_BUSY = 'CrankHog’s AI is already answering two things for you. Ask again once one’s done.'
const HOSTED_TOO_BIG = 'That’s more than CrankHog’s AI takes in one go. Ask something shorter.'
const PAYMENT_DUE = 'The last payment didn’t go through. AI is back once it does.'
/** The month's AI used up, and when the next month starts, when that's known. */
export const monthUsed = (periodEnd: string | null): string => {
  const at = periodEnd ? new Date(periodEnd) : null
  const day = at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : null
  return day ? `That’s this month’s AI. It’s back on ${day}.` : 'That’s this month’s AI. It’s back when your next month starts.'
}

interface HostedRow {
  active: boolean
  /** Past due: on the small model only while Paddle tries the card again. */
  smallOnly: boolean
  status: string | null
  plan: string | null
  cycle: string | null
  /** The month's AI: what this billing period's payment brought in, else (until Paddle says) the plan's price less the fee. */
  planMicro: number
  endsAt: string | null
  /** This month of the plan (spend and holds are counted against it). */
  periodStart: string | null
  periodEnd: string | null
  /** Spent this month, holds included. */
  micro: number
  /** Extra months' AI not used yet, and one month of it as last bought (null with none bought). */
  bank: number
  bankUnit: number | null
}

/** The rider's plan and the paid month's spend (ai_hosted_state). Throws when the database can't say. */
async function hostedState(user: string, db: Db): Promise<HostedRow> {
  const rows = await db.rpc<unknown>('ai_hosted_state', { p_user: user })
  const r = Array.isArray(rows) && isPlain(rows[0]) ? rows[0] : isPlain(rows) ? rows : null
  if (!r) throw new Error('ai_hosted_state')
  const text = (v: unknown) => (typeof v === 'string' ? v : null)
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
  const cents = num(r.price_cents)
  const cycle = text(r.cycle)
  const listed = planMicro(cents, cycle)
  const paid = num(r.paid_usd)
  const unit = num(r.bank_unit)
  return {
    active: r.active === true,
    smallOnly: r.small_only === true,
    status: text(r.status),
    plan: text(r.plan),
    cycle,
    // a discount, a country's own price or tax on the fee can bring in less than the price: the month is what came in
    planMicro: paid !== null ? Math.min(listed, Math.max(0, Math.floor(paid / monthsOf(cycle)))) : listed,
    endsAt: text(r.ends_at),
    periodStart: text(r.period_start),
    periodEnd: text(r.period_end),
    micro: Number(r.micro_usd ?? 0) || 0,
    bank: Math.max(0, Number(r.bank_usd ?? 0) || 0),
    bankUnit: unit !== null && unit > 0 ? unit : null,
  }
}

/** What's left to spend this month: the month's own AI, then the bank. */
const leftOf = (h: HostedRow) => Math.max(0, h.planMicro - h.micro) + h.bank
/** On the small model: past due, or into the month's last part (counting the bank, so an extra month brings Sonnet back). */
const smallNow = (h: HostedRow) => h.smallOnly || leftOf(h) < h.planMicro * HOSTED_SMALL_SHARE
const share = (n: number) => Math.round(n * 1000) / 1000

function hostedStatus(h: HostedRow): HostedStatus {
  return {
    active: h.active,
    status: h.status,
    plan: h.plan,
    cycle: h.cycle,
    periodEnd: h.periodEnd,
    endsAt: h.endsAt,
    used: h.planMicro > 0 ? share(Math.min(1, h.micro / h.planMicro)) : 1,
    // in months as bought (an extra month is the plan's monthly price, whatever the rider pays by)
    extra: share(h.bank / (h.bankUnit ?? (h.planMicro || 1))),
    small: smallNow(h),
    paused: leftOf(h) <= 0,
  }
}

const utf8 = new TextEncoder()
/** What a call sends, in UTF-8 bytes (at most a token each): its prompt, context, messages, tools and answer's schema, and a picture as the most tokens it can be. */
export function inputBytes(req: CallRequest): number {
  const n = (t: string) => utf8.encode(t).byteLength
  return n(req.system) + (req.context ? n(req.context) : 0) + req.messages.reduce((t, m) => t + n(m.content) + (m.images?.length ?? 0) * PICTURE_TOKENS, 0) + (req.tools.length ? n(JSON.stringify(req.tools)) : 0) + (req.format ? n(JSON.stringify(req.format)) : 0)
}

/** Whether a `crankhog` call may go at all (a plan, a call small enough), or why not: nothing held yet. */
async function hostedCheck(rider: Rider, req: CallRequest, deps: Deps): Promise<HostedRow | Response> {
  if (!deps.hosted) return json(409, { message: HOSTED_OFF, code: 'not-configured' })
  if (inputBytes(req) > MAX_HOSTED_INPUT) return json(413, { message: HOSTED_TOO_BIG, code: 'budget' })
  let h: HostedRow
  try {
    h = await hostedState(rider.user, deps.db!)
  } catch {
    return json(503, { message: 'CrankHog’s server couldn’t check your AI just now. Try again in a minute.' })
  }
  if (!h.active || !h.periodStart) return json(409, { message: NO_PLAN, code: 'not-configured' })
  return h
}

/**
 * Where a `crankhog` call goes, with the most it may cost held (ai_hosted_reserve: on the month, then the bank), or
 * why it can't: calls at once can't spend more than there is, nor more than HOSTED_IN_FLIGHT run at a time. The model
 * is picked by purpose and what's left; a call too dear for what's left on its own model goes to the small one
 * instead. Past due, the small model only, up to HOSTED_GRACE_MICRO of the month (the bank, already paid for, too).
 */
async function hostedHold(rider: Rider, req: CallRequest, h: HostedRow, deps: Deps): Promise<Target | Response> {
  const hosted = deps.hosted!
  const db = deps.db!
  const bytes = inputBytes(req)
  const small = smallNow(h)
  const ceiling = h.smallOnly ? Math.min(h.planMicro, HOSTED_GRACE_MICRO) : h.planMicro
  const models = small ? [HOSTED_SMALL] : [...new Set([HOSTED_MODEL[req.purpose], HOSTED_SMALL])]
  for (const model of models) {
    const micro = estimateMicro(model, bytes, req.maxTokens)
    let r: Record<string, unknown> | null
    try {
      const rows = await db.rpc<unknown>('ai_hosted_reserve', { p_user: rider.user, p_period_start: h.periodStart, p_micro: micro, p_month_ceiling: ceiling, p_max_holds: HOSTED_IN_FLIGHT })
      r = Array.isArray(rows) && isPlain(rows[0]) ? rows[0] : null
    } catch {
      return json(503, { message: 'CrankHog’s server couldn’t check your AI just now. Try again in a minute.' })
    }
    if (r?.reason === 'busy') return json(429, { message: HOSTED_BUSY, code: 'budget' })
    if (r?.reason === 'ok' && typeof r.hold === 'string') return { provider: 'anthropic', key: hosted.key, model, hosted: { small: model === HOSTED_SMALL && small, hold: { id: r.hold, micro } } }
  }
  return json(429, { message: h.smallOnly ? PAYMENT_DUE : monthUsed(h.periodEnd), code: 'budget' })
}

// Anthropic: the Messages API, as src/main/ai/providers/anthropic.ts sends it through the SDK ---------------------

const ANTHROPIC_VERSION = '2023-06-01'
/** Server-side refusal fallback, as the Mac asks; structured output's own beta header as the SDK's parse() adds it. */
const ANTHROPIC_BETAS = ['server-side-fallback-2026-07-01']
const STRUCTURED_BETA = 'structured-outputs-2025-12-15'

const anthropicHeaders = (key: string): Record<string, string> => ({ 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION })

/** Server-side refusal fallback, on every Claude but Haiku, which has none (src/main/ai/providers/anthropic.ts hasServerFallback). */
export const hasServerFallback = (model: string): boolean => !/haiku/i.test(model)

export function anthropicBody(req: CallRequest, model: string, maxTokens: number, fallback = hasServerFallback(model)): Record<string, unknown> {
  const cached = { type: 'ephemeral' }
  const last = req.messages.length - 1
  return {
    model,
    max_tokens: maxTokens,
    // the stable system prompt is cached, so repeated calls (quip packs, chat turns) read it from the prompt cache; the
    // context after it (the coach chat's training data) too, and the chat's history up to its last message, so the
    // next turn reads all of that from the cache (as the Mac's systemBlocks and messagesOf)
    system: [{ type: 'text', text: req.system, cache_control: cached }, ...(req.context ? [{ type: 'text', text: req.context, cache_control: cached }] : [])],
    messages: req.messages.map((m, i) => {
      const mark = !!req.context && i === last
      if (!m.images?.length && !mark) return { role: m.role, content: m.content }
      const pictures = (m.images ?? []).map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } }))
      return { role: m.role, content: [...pictures, { type: 'text', text: m.content, ...(mark ? { cache_control: cached } : {}) }] }
    }),
    output_config: { effort: req.effort, ...(req.format?.anthropic ? { format: req.format.anthropic } : {}) },
    ...(fallback ? { fallbacks: 'default' } : {}),
    ...(req.tools.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })), tool_choice: { type: 'auto' } } : {}),
    stream: true,
  }
}

interface Block {
  type: string
  text: string
  name?: string
  json: string
  input?: unknown
}

async function anthropic(c: CallCtx, maxTokens: number): Promise<CallResult> {
  const fallback = !c.noFallback && hasServerFallback(c.model)
  const betas = [...(fallback ? ANTHROPIC_BETAS : []), ...(c.req.format ? [STRUCTURED_BETA] : [])]
  if (c.seen) c.seen.sent = true
  const res = await post(c, `${(c.deps.urls ?? PROVIDER_URLS).anthropic}/messages?beta=true`, { ...anthropicHeaders(c.key), ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}) }, anthropicBody(c.req, c.model, maxTokens, fallback))
  // Claude took it: it's billed from here, whatever happens next
  if (c.seen) c.seen.started = true
  // set in the event callback, which TypeScript can't see: typed wide so its checks below aren't narrowed away
  let model = c.model
  let stop = null as string | null
  const usage: NonNullable<CallResult['usage']> = {}
  if (c.seen) c.seen.usage = usage
  const blocks: Block[] = []
  await readEvents(res, (_event, raw) => {
    const d = parse(raw)
    if (!d) return
    if (d.type === 'message_start' && isPlain(d.message)) {
      if (typeof d.message.model === 'string') model = d.message.model
      if (c.seen) c.seen.model = model
      const u = isPlain(d.message.usage) ? d.message.usage : {}
      if (typeof u.input_tokens === 'number') usage.inputTokens = u.input_tokens
      if (typeof u.cache_read_input_tokens === 'number') usage.cacheReadTokens = u.cache_read_input_tokens
      if (typeof u.cache_creation_input_tokens === 'number') usage.cacheWriteTokens = u.cache_creation_input_tokens
      if (c.seen) c.seen.inputKnown = true
    } else if (d.type === 'content_block_start' && typeof d.index === 'number' && isPlain(d.content_block)) {
      const b = d.content_block
      blocks[d.index] = { type: String(b.type), text: typeof b.text === 'string' ? b.text : '', json: '', ...(typeof b.name === 'string' ? { name: b.name } : {}), ...(b.input !== undefined ? { input: b.input } : {}) }
    } else if (d.type === 'content_block_delta' && typeof d.index === 'number' && isPlain(d.delta)) {
      const b = blocks[d.index]
      if (!b) return
      if (d.delta.type === 'text_delta' && typeof d.delta.text === 'string') {
        b.text += d.delta.text
        if (c.seen) c.seen.chars += d.delta.text.length
        c.onDelta?.(d.delta.text)
      } else if (d.delta.type === 'input_json_delta' && typeof d.delta.partial_json === 'string') {
        b.json += d.delta.partial_json
        if (c.seen) c.seen.chars += d.delta.partial_json.length
      }
    } else if (d.type === 'message_delta') {
      if (isPlain(d.delta) && typeof d.delta.stop_reason === 'string') stop = d.delta.stop_reason
      if (isPlain(d.usage) && typeof d.usage.output_tokens === 'number') {
        usage.outputTokens = d.usage.output_tokens
        if (c.seen) {
          c.seen.done = true
          // a refusal sent on to a fallback model: every attempt, each billed at its own model's prices
          if (Array.isArray(d.usage.iterations)) c.seen.iterations = d.usage.iterations.filter(isPlain).map(iterationOf)
        }
      }
    } else if (d.type === 'error') {
      const e = isPlain(d.error) ? d.error : {}
      const msg = typeof e.message === 'string' ? e.message : 'the stream broke off'
      throw new CallError(`Anthropic error: ${msg}`, e.type === 'rate_limit_error' ? 'rate-limited' : 'provider')
    }
  })
  if (stop === 'refusal') throw new CallError('The model declined this request', 'refusal')
  if (c.req.format && stop === 'max_tokens') throw new CallError('The response was cut off (max tokens)', 'invalid-output')
  const content = blocks.filter((b): b is Block => !!b)
  const text = content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
  // thinking counts against max_tokens, so a long think can end here with no words at all
  const cutOff = stop === 'max_tokens'
  // a call still being written at the limit has whatever input had arrived: a list of changes cut short would still
  // check out and become a card missing items, so it's dropped; calls finished before it stand
  const kept = cutOff && content.at(-1)?.type === 'tool_use' ? content.slice(0, -1) : content
  const toolCalls = kept.filter((b) => b.type === 'tool_use' && b.name).map((b) => ({ name: b.name!, input: b.json ? argumentsOf(b.json) : (b.input ?? {}) }))
  return { text, model, usage, ...(toolCalls.length ? { toolCalls } : {}), ...(cutOff ? { cutOff } : {}) }
}

/** One attempt in a reply's `usage.iterations`. */
function iterationOf(it: Record<string, unknown>): NonNullable<Seen['iterations']>[number] {
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined)
  return {
    model: typeof it.model === 'string' ? it.model : null,
    usage: { inputTokens: num(it.input_tokens), outputTokens: num(it.output_tokens), cacheReadTokens: num(it.cache_read_input_tokens), cacheWriteTokens: num(it.cache_creation_input_tokens) },
  }
}

// OpenAI and xAI: the Responses API, as src/main/ai/providers/openai.ts sends it through the SDK -------------------

export function openaiBody(req: CallRequest, model: string, maxTokens: number): Record<string, unknown> {
  return {
    model,
    // one block of instructions, the context after the prompt (core/ai/purposes.ts systemWithContext)
    instructions: req.context ? `${req.system}\n\n${req.context}` : req.system,
    input: req.messages.map((m) =>
      m.images?.length
        ? { role: m.role, content: [...m.images.map((p) => ({ type: 'input_image', image_url: `data:${p.type};base64,${p.data}`, detail: 'high' })), { type: 'input_text', text: m.content }] }
        : { role: m.role, content: m.content },
    ),
    max_output_tokens: maxTokens,
    // not strict: strict mode wants every field required, and the app checks every call anyway
    ...(req.tools.length ? { tools: req.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false })) } : {}),
    ...(req.format?.openai ? { text: { format: req.format.openai } } : {}),
    stream: true,
  }
}

async function openai(c: CallCtx, maxTokens: number): Promise<CallResult> {
  const p = c.provider as 'openai' | 'grok'
  const res = await post(c, `${(c.deps.urls ?? PROVIDER_URLS)[p]}/responses`, { authorization: `Bearer ${c.key}` }, openaiBody(c.req, c.model, maxTokens))
  let text = ''
  let refusal = ''
  let model = c.model
  let cutOff = false as boolean
  const usage: NonNullable<CallResult['usage']> = {}
  const calls: { name: string; input: unknown; status?: string }[] = []
  const usageOf = (r: Record<string, unknown>) => {
    const u = isPlain(r.usage) ? r.usage : {}
    if (typeof u.input_tokens === 'number') usage.inputTokens = u.input_tokens
    if (typeof u.output_tokens === 'number') usage.outputTokens = u.output_tokens
  }
  await readEvents(res, (_event, raw) => {
    const d = parse(raw)
    if (!d) return
    if (d.type === 'response.output_text.delta' && typeof d.delta === 'string') {
      text += d.delta
      c.onDelta?.(d.delta)
    } else if (d.type === 'response.refusal.delta' && typeof d.delta === 'string') {
      refusal += d.delta
    } else if (d.type === 'response.output_item.done' && isPlain(d.item) && d.item.type === 'function_call' && typeof d.item.name === 'string') {
      calls.push({ name: d.item.name, input: argumentsOf(typeof d.item.arguments === 'string' ? d.item.arguments : ''), ...(typeof d.item.status === 'string' ? { status: d.item.status } : {}) })
    } else if ((d.type === 'response.completed' || d.type === 'response.incomplete') && isPlain(d.response)) {
      if (typeof d.response.model === 'string') model = d.response.model
      usageOf(d.response)
      if (d.type === 'response.incomplete') cutOff = isPlain(d.response.incomplete_details) && d.response.incomplete_details.reason === 'max_output_tokens'
    } else if (d.type === 'response.failed') {
      const e = isPlain(d.response) && isPlain(d.response.error) ? d.response.error : {}
      throw new CallError(`${NAME[p]} error: ${typeof e.message === 'string' ? e.message : 'the response failed'}`, 'provider')
    } else if (d.type === 'error') {
      throw new CallError(typeof d.message === 'string' ? d.message : `${NAME[p]} error`, 'provider')
    }
  })
  if (!text && refusal) throw new CallError('The model declined this request', 'refusal')
  // a call cut off by the output limit still arrives, marked incomplete, its arguments whatever had come: never a card.
  // Stopped at the limit, only a call marked completed counts; otherwise one with no status counts too, which an
  // OpenAI-compatible service (Grok) may leave out
  const toolCalls = calls.filter((x) => (cutOff ? x.status === 'completed' : x.status !== 'incomplete')).map(({ name, input }) => ({ name, input }))
  return { text, model, usage, ...(toolCalls.length ? { toolCalls } : {}), ...(cutOff ? { cutOff } : {}) }
}

/** A call's arguments come as JSON text; left as the text when they aren't JSON, for the app to report. */
function argumentsOf(args: string): unknown {
  try {
    return JSON.parse(args)
  } catch {
    return args
  }
}

// Server-sent events, both ways ------------------------------------------------------------------------------------

/** Reads a provider's event stream, handing each event's name and data on (a throw from `on` stops it). */
export async function readEvents(res: Response, on: (event: string, data: string) => void): Promise<void> {
  if (!res.body) return
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let event = ''
  let data: string[] = []
  const line = (l: string) => {
    if (l === '') {
      if (data.length) on(event || 'message', data.join('\n'))
      event = ''
      data = []
    } else if (l.startsWith('event:')) event = l.slice(6).trim()
    else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''))
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.search(/\r?\n/)) >= 0) {
        const l = buf.slice(0, nl)
        buf = buf.slice(buf[nl] === '\r' ? nl + 2 : nl + 1)
        line(l)
      }
    }
    buf += dec.decode()
    if (buf) line(buf)
    line('')
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const parse = (raw: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(raw) as unknown
    return isPlain(v) ? v : null
  } catch {
    return null
  }
}

/**
 * Answers as server-sent events: whatever `run` sends, with a comment every `pingMs` so a long wait never looks idle.
 * `gone` is aborted when the app goes, or with `keep` only once the reply isn't wanted, looked up every so often after it went.
 */
function events(pingMs: number, clientGone: AbortSignal, waitUntil: ((work: Promise<unknown>) => void) | undefined, keep: { wanted: () => Promise<boolean>; everyMs: number } | null, run: (send: (event: string, data: unknown) => void, gone: AbortSignal) => Promise<void>): Response {
  const enc = new TextEncoder()
  const gone = new AbortController()
  let over = false
  let left = false
  const leave = () => {
    if (left) return
    left = true
    if (!keep) return gone.abort()
    const look = async () => {
      if (over) return
      if (!(await keep.wanted())) return gone.abort()
      setTimeout(() => void look(), keep.everyMs)
    }
    void look()
  }
  if (clientGone.aborted) leave()
  else clientGone.addEventListener('abort', leave, { once: true })
  let ctrl!: ReadableStreamDefaultController<Uint8Array>
  let open = true
  const write = (s: string) => {
    if (!open) return
    try {
      ctrl.enqueue(enc.encode(s))
    } catch {
      open = false
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c
    },
    cancel() {
      open = false
      leave()
    },
  })
  write(': ok\n\n')
  const ping = setInterval(() => write(': ping\n\n'), pingMs)
  const work = run((event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`), gone.signal)
    .catch(() => undefined)
    .finally(() => {
    over = true
    clearInterval(ping)
    if (open) {
      open = false
      try {
        ctrl.close()
      } catch {
        // already gone
      }
    }
  })
  // the call's own work (the provider, and settling what it cost) outlives an app that went away
  waitUntil?.(work)
  return new Response(stream, { status: 200, headers: { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
}

// Helpers ---------------------------------------------------------------------------------------------------------

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-expose-headers': 'retry-after',
  'access-control-max-age': '86400',
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } })
}

/** At most `max` bytes of a response's text (a provider's refusal: only what's needed to say what went wrong). */
async function readText(res: Response, max: number): Promise<string> {
  const raw = await readCapped(res, max, true)
  return raw ? new TextDecoder().decode(raw) : ''
}

/** The body, or null past `max` bytes (by its length, and as it comes: never read whole first). `cut`: keep the first `max` instead. */
async function readCapped(r: Request | Response, max: number, cut = false): Promise<Uint8Array | null> {
  const length = Number(r.headers.get('content-length') ?? NaN)
  if (!cut && Number.isFinite(length) && length > max) return null
  if (!r.body) return new Uint8Array(0)
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (n + value.byteLength > max) {
        if (!cut) return null
        chunks.push(value.subarray(0, max - n))
        n = max
        break
      }
      chunks.push(value)
      n += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const all = new Uint8Array(n)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return all
}
