// AI through the rider's CrankHog account: how the web and iPhone apps reach
// the rider's own AI provider, having no main process to keep an API key safe
// in (the Mac keeps its own: src/main/ai/). The key lives in the rider's
// account, encrypted in Vault under the name the Mac's cloud sync gives it, and
// only CrankHog's `ai` Edge Function uses it (supabase/functions/ai): the app
// asks it which providers have a key, sends a key typed here once, lists
// models, and makes each call, whose reply comes back as server-sent events.
// No key ever comes back to the app.
import type { SupabaseClient } from '@supabase/supabase-js'
import { AiError, type AiMessage, type AiProviderId, type AiPurpose, type AiResult, type AiToolCall } from '@core/ai/types'

export type KeyedProvider = Exclude<AiProviderId, 'ollama' | 'crankhog'>
/** Where a call may go from here: the rider's provider with their key, or Claude on CrankHog's (`crankhog`). */
export type CallProvider = KeyedProvider | 'crankhog'

/** AI set up for the rider, on CrankHog's own key: their plan and how much of the month's AI is used (supabase/functions/ai HostedStatus). */
export interface HostedAi {
  active: boolean
  /** Paddle's word for the subscription (active, past_due, canceled…), or null with none. */
  status: string | null
  /** The plan (standard, plus, max) and whether it's paid by the month or the year, when known. */
  plan: string | null
  cycle: string | null
  /** When this month of the plan ends (a yearly plan's AI runs a month at a time). */
  periodEnd: string | null
  /** When a cancellation or pause set in Paddle ends the plan, or null. */
  endsAt: string | null
  /** The month's own AI used, as a share of it (1: all of it). */
  used: number
  /** Extra months bought and not used yet, in months as bought: used once the month's own is. */
  extra: number
  /** Nearly out, or past due: on the small model. */
  small: boolean
  /** Out: nothing until the month ends or an extra month comes in. */
  paused: boolean
}

export interface AiAccountStatus {
  provider: AiProviderId | null
  /** A provider the server can call, with its key saved. Ollama (the Mac's) never is. */
  configured: boolean
  model: string | null
  keys: Record<KeyedProvider, boolean>
  /** Calls made today (UTC) and the day's allowance, when the server could count them. */
  daily: { used: number; cap: number } | null
  /** AI set up for the rider, where the server offers it; null where it doesn't. */
  hosted: HostedAi | null
}

/** One call, as the function takes it: everything the Mac's main process would send, built by the page (ai-request.ts). */
export interface AiCall {
  /** The provider the rider allowed their data to go to: the server refuses the call if the account now names another. */
  provider: CallProvider
  purpose: AiPurpose
  /** Send the reply's text as it comes. */
  stream: boolean
  system: string
  /** What the model should know that changes only with the rider's data (the coach chat's), sent after `system` and cached with it. */
  context?: string
  messages: AiMessage[]
  maxTokens: number
  effort: 'low' | 'medium' | 'high'
  timeoutMs: number
  tools?: { name: string; description: string; schema: Record<string, unknown> }[]
  format?: { name: string; anthropic?: Record<string, unknown>; openai?: Record<string, unknown> }
  /** Finish the reply even if this app goes away, and keep it under this name until it's fetched (`reply`): the coach chat's. */
  keep?: string
}

/** Where a kept reply has got to. `none`: never started, stopped, had already, or a server that doesn't keep them. */
export type KeptReply = { state: 'running' | 'none' } | { state: 'done'; result: AiResult } | { state: 'failed'; error: AiAccountError }

/** A refusal from the server or the provider, as the Mac's AiError, with what the app needs to decide. */
export class AiAccountError extends AiError {
  constructor(
    message: string,
    code: AiError['code'],
    /** The server's status; 0 when it couldn't be reached, 200 when the provider refused once the call was under way. */
    readonly status: number,
    /** The account names another provider now (changed on the Mac): ask the rider about that one first. */
    readonly changed = false,
  ) {
    super(message, code)
    this.name = 'AiAccountError'
  }
}

const FUNCTION = 'ai'
/** Status, settings and the model list are quick: one that hangs lets go rather than holding Settings or a sync hook. */
const QUICK_MS = 15_000
// `consent` is left out on purpose: it's the page's own refusal (platform/web-ai.ts), never something the server says
const CODES: readonly AiError['code'][] = ['not-configured', 'timeout', 'cancelled', 'refusal', 'invalid-output', 'rate-limited', 'auth', 'network', 'circuit-open', 'budget', 'provider']
const codeOf = (c: unknown, fallback: AiError['code']): AiError['code'] => (typeof c === 'string' && (CODES as readonly string[]).includes(c) ? (c as AiError['code']) : fallback)

export class AiAccountApi {
  constructor(private readonly client: SupabaseClient) {}

  async status(): Promise<AiAccountStatus> {
    return statusOf(await this.ask({ op: 'status' }))
  }

  /** As the Mac's ai.configure: the provider, the model for it, and its key (null takes it away). `deviceId` names this install in the key's sync record. */
  async configure(patch: { provider?: CallProvider | null; model?: string; apiKey?: string | null }, deviceId: string): Promise<AiAccountStatus> {
    return statusOf(await this.ask({ op: 'configure', ...patch, deviceId }))
  }

  async models(provider: KeyedProvider): Promise<{ models: string[]; error?: string }> {
    const r = await this.ask({ op: 'models', provider })
    const models = Array.isArray(r.models) ? r.models.filter((m): m is string => typeof m === 'string') : []
    return typeof r.error === 'string' ? { models, error: r.error } : { models }
  }

  /** Makes a call; streamed text goes to `onDelta` as it comes. Throws an AiAccountError (or `cancelled` once `signal` aborts). */
  async call(req: AiCall, opts: { signal?: AbortSignal; onDelta?: (text: string) => void } = {}): Promise<AiResult> {
    const { signal, onDelta } = opts
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'call', ...req }, ...(signal ? { signal } : {}) })
    if (error) throw signal?.aborted ? cancelled() : await refusal(error)
    if (!(data instanceof Response) || !data.body) throw new AiAccountError('CrankHog’s server answered in a way this version doesn’t understand.', 'provider', 502)
    // set in the event callback, which TypeScript can't see: typed wide so the checks below aren't narrowed away
    let end = null as AiResult | null
    let failed = null as AiAccountError | null
    try {
      await readEvents(
        data.body,
        (event, raw) => {
          let d: Record<string, unknown>
          try {
            d = JSON.parse(raw) as Record<string, unknown>
          } catch {
            return
          }
          if (event === 'delta' && typeof d.t === 'string') onDelta?.(d.t)
          else if (event === 'end') end = resultOf(d)
          else if (event === 'error') failed = providerError(d)
        },
        signal,
      )
    } catch {
      if (signal?.aborted) throw cancelled()
      throw new AiAccountError('The answer from CrankHog’s server broke off. Ask again.', 'network', 0)
    }
    if (failed) throw failed
    if (end) return end
    throw signal?.aborted ? cancelled() : new AiAccountError('The answer from CrankHog’s server broke off. Ask again.', 'network', 0)
  }

  /** A reply asked for with `keep`, after the line it was coming down broke. Throws only when the server can't be reached. */
  async reply(id: string): Promise<KeptReply> {
    let r: Record<string, unknown>
    try {
      r = await this.ask({ op: 'reply', id })
    } catch (e) {
      // a server from before replies were kept calls it a bad request
      if (e instanceof AiAccountError && e.status === 400) return { state: 'none' }
      throw e
    }
    const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>
    if (r.state === 'done' && r.event === 'end') return { state: 'done', result: resultOf(d) }
    if (r.state === 'done') return { state: 'failed', error: providerError(d) }
    return { state: r.state === 'running' ? 'running' : 'none' }
  }

  /** The app has the reply, or the rider stopped it: the server lets go of it. */
  async drop(id: string): Promise<void> {
    await this.ask({ op: 'drop', id })
  }

  private async ask(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body, timeout: QUICK_MS })
    if (error) throw await refusal(error)
    return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  }
}

/** What went wrong once a call was under way, in the server's words. */
const providerError = (d: Record<string, unknown>) => new AiAccountError(typeof d.message === 'string' ? d.message : 'The AI provider refused that.', codeOf(d.code, 'provider'), 200)
const cancelled = () => new AiAccountError('Cancelled', 'cancelled', 0)

function statusOf(r: Record<string, unknown>): AiAccountStatus {
  const provider = r.provider === 'anthropic' || r.provider === 'openai' || r.provider === 'grok' || r.provider === 'ollama' || r.provider === 'crankhog' ? r.provider : null
  const k = (r.keys ?? {}) as Record<string, unknown>
  const daily = typeof r.used === 'number' && typeof r.cap === 'number' ? { used: r.used, cap: r.cap } : null
  return {
    provider,
    configured: r.configured === true,
    model: typeof r.model === 'string' && r.model ? r.model : null,
    keys: { anthropic: k.anthropic === true, openai: k.openai === true, grok: k.grok === true },
    daily,
    hosted: hostedOf(r.hosted),
  }
}

function hostedOf(v: unknown): HostedAi | null {
  if (!v || typeof v !== 'object') return null
  const h = v as Record<string, unknown>
  return {
    active: h.active === true,
    status: typeof h.status === 'string' ? h.status : null,
    plan: typeof h.plan === 'string' ? h.plan : null,
    cycle: typeof h.cycle === 'string' ? h.cycle : null,
    periodEnd: typeof h.periodEnd === 'string' ? h.periodEnd : null,
    endsAt: typeof h.endsAt === 'string' ? h.endsAt : null,
    used: typeof h.used === 'number' && Number.isFinite(h.used) ? Math.max(0, h.used) : 0,
    extra: typeof h.extra === 'number' && Number.isFinite(h.extra) ? Math.max(0, h.extra) : 0,
    small: h.small === true,
    paused: h.paused === true,
  }
}

function resultOf(d: Record<string, unknown>): AiResult {
  const u = (d.usage ?? null) as Record<string, unknown> | null
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined)
  const toolCalls = Array.isArray(d.toolCalls) ? d.toolCalls.flatMap((c): AiToolCall[] => (c && typeof c === 'object' && typeof (c as { name?: unknown }).name === 'string' ? [{ name: (c as { name: string }).name, input: (c as { input?: unknown }).input }] : [])) : []
  return {
    text: typeof d.text === 'string' ? d.text : '',
    model: typeof d.model === 'string' ? d.model : '',
    ...(u ? { usage: { inputTokens: num(u.inputTokens), outputTokens: num(u.outputTokens), cacheReadTokens: num(u.cacheReadTokens), cacheWriteTokens: num(u.cacheWriteTokens) } } : {}),
    ...(toolCalls.length ? { toolCalls } : {}),
    ...(d.cutOff === true ? { cutOff: true } : {}),
  }
}

/** The server's own words and status, when it answered at all (supabase-js puts its Response in `context`). */
async function refusal(error: unknown): Promise<AiAccountError> {
  const res = (error as { context?: unknown }).context
  if (!(res instanceof Response)) return new AiAccountError('CrankHog’s server couldn’t be reached. Check the connection and try again.', 'network', 0)
  const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
  const said = typeof body?.message === 'string' ? `${body.message.replace(/\.$/, '')}.` : null
  if (body?.code === 'provider-changed') return new AiAccountError(said ?? 'Your AI provider changed.', 'not-configured', res.status, true)
  if (res.status === 401 || body?.code === 'signed-out') return new AiAccountError('Signed out of CrankHog. Sign in again in Settings → Account to use AI here.', 'not-configured', res.status)
  const fallback: AiError['code'] = res.status === 429 ? 'budget' : res.status === 409 ? 'not-configured' : res.status >= 500 ? 'network' : 'provider'
  return new AiAccountError(said ?? 'CrankHog’s server couldn’t do that just now. Try again in a minute.', codeOf(body?.code, fallback), res.status)
}

/** Reads a server-sent event stream, handing each event's name and data on; stops when `signal` aborts. */
export async function readEvents(body: ReadableStream<Uint8Array>, on: (event: string, data: string) => void, signal?: AbortSignal): Promise<void> {
  const reader = body.getReader()
  const stop = () => void reader.cancel().catch(() => undefined)
  // cancelled before a byte was read: let go of the stream at once
  if (signal?.aborted) {
    stop()
    throw new Error('aborted')
  }
  signal?.addEventListener('abort', stop)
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
    // a line starting ':' is a comment: the server keeping the line open
  }
  try {
    for (;;) {
      if (signal?.aborted) throw new Error('aborted')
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
    if (signal?.aborted) throw new Error('aborted')
    buf += dec.decode()
    if (buf) line(buf)
    line('')
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
