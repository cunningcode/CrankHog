// AI in the web and iPhone apps: the `ai.*` channels, answered through the
// rider's CrankHog account (src/cloud/ai.ts, the `ai` Edge Function) where the
// Mac answers them in main with the key in its Keychain (src/main/ipc/
// ai-handlers.ts, src/main/ai/service.ts). The page never holds the key: it's
// sent once, from Settings → AI, and kept in the rider's account. Everything
// else is as on the Mac: the same prompts, tools and schemas (cloud/ai-request.ts),
// the circuit breaker, single-flight in-ride lines, one repair turn for a
// structured answer, and streams that fire `ai.stream.delta` and `ai.stream.end`.
// Two things are the page's own: the rider must be signed in, and nothing goes
// to a provider before the rider has allowed it (platform/ai-consent.ts, App
// Review guideline 5.1.2(i)): the question is put only for what the rider
// started (ASKS, or a caller's `ask`), and what the app does by itself waits
// for the answer without asking. Ollama, which runs on a Mac, isn't offered.
import type { AiAccountApi, AiAccountStatus, AiCall, CallProvider, KeptReply } from '@cloud/ai'
import { AiAccountError } from '@cloud/ai'
import { callFor } from '@cloud/ai-request'
import { CUT_OFF, EMPTY_REPLY, OUTSIDE_BREAKER, PROVIDER_NAME, aiDestination, repairRequest } from '@core/ai/purposes'
import { AI_SCHEMAS, type AiSchemaId } from '@core/ai/schemas'
import { fromStrictOutput } from '@core/ai/strict-schema'
import { AiError, type AiMessage, type AiPurpose, type AiResult } from '@core/ai/types'
import type { EventChannel, EventMap, InvokeChannel, InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { aiConsentFor } from './ai-consent'

type AiChannel = Extract<InvokeChannel, `ai.${string}`>
export type AiHandlers = { [C in AiChannel]: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> }
type Status = InvokeRes<'ai.status'>

const NO_KEYS = { anthropic: false, openai: false, grok: false }
/** A status read is good for this long; a call refused because the provider changed reads it again at once. */
const FRESH_MS = 60_000
const BREAKER_THRESHOLD = 3
const BREAKER_COOLDOWN_MS = 5 * 60_000
const LIVE_LINE_MIN_GAP_MS = 20_000
/** The page's own limit on a call, over the server's: a server that never answers still lets go. */
const PAGE_MARGIN_MS = 30_000
/** Coming back for a coach reply: how often to look, and how many looks in a row may find nothing, or no server, before it's given up. */
const LOOK_MS = 2_000
const LOOKS_EMPTY = 3
const LOOKS_FAILED = 15
/** Away less than this, the line a reply is coming down is taken to have lived. */
const AWAY_MS = 3_000

export const NO_CLOUD = 'AI in this app works through a CrankHog account, and this build has none. Use the Mac app.'
export const SIGNED_OUT = 'AI here works through your CrankHog account: sign in under Settings → Account.'
export const OLLAMA_HERE = 'Ollama runs only on your Mac. Pick another provider in Settings → AI to use AI here; your Mac will use it too.'
/** CrankHog's own AI chosen, but not paid up for this account (or not offered here): said the same on every platform. */
export const HOSTED_NOT_SET = 'AI isn’t set up for this account. Pick a provider in Settings → AI.'
export const notAllowed = (p: CallProvider) => `CrankHog sends nothing to ${aiDestination(p)} until you allow it. Allow it in Settings → AI.`

/**
 * What the rider starts themselves, so the one-time consent question may be put for it: the coach chat, a debrief,
 * a workout or session from the builder or a new plan, a plan and its document, a race's facts, sets said in the gym. Everything else the
 * app does by itself (the Fitness overview, crew race takes, shout-outs, a ride's lines and quip packs) only looks the
 * answer up and never asks; a caller that the rider did start says so (`ask`: a custom coach's lines, Settings' Test).
 */
export const ASKS: ReadonlySet<AiPurpose> = new Set(['chat', 'debrief', 'workout', 'session-workout', 'training-plan', 'plan-import', 'plan-outline', 'plan-weeks', 'race-info', 'gym-entry'])

const describe = (e: unknown) => (e instanceof AiError ? { error: e.message, code: e.code } : { error: e instanceof Error ? e.message : String(e), code: 'provider' })
const asAiError = (e: unknown) => (e instanceof AiError ? e : new AiError(e instanceof Error ? e.message : String(e), 'provider'))

export function webAiHandlers(opts: {
  /** CrankHog's AI server, through the account; null in a build with no cloud project. */
  api: () => AiAccountApi | null
  signedIn: () => boolean
  /** The signed-in account's user id: a status read for one account is never used for another. */
  account: () => string | null
  /** This install's cloud device id, named in the key's sync record. */
  deviceId: () => string
  fire: <E extends EventChannel>(event: E, payload: EventMap[E]) => void
  /** The rider's OK for a provider: looked up, and asked once when `ask` (the rider started this). */
  consent?: (p: CallProvider, ask: boolean) => Promise<boolean>
  now?: () => number
  /** Waits between looks for a kept reply (tests make it instant). */
  pause?: (ms: number) => Promise<void>
}): { handlers: AiHandlers; signedInChanged: () => void } {
  const now = opts.now ?? Date.now
  const consent = opts.consent ?? ((p: CallProvider, ask: boolean) => aiConsentFor(p, { ask }))
  let known: { account: string | null; at: number; status: AiAccountStatus } | null = null
  let failures = 0
  let openUntil = 0
  let liveInFlight = false
  let lastLiveAt = -Infinity
  const streams = new Map<string, AbortController>()

  const need = (): AiAccountApi => {
    const api = opts.api()
    if (!api) throw new AiError(NO_CLOUD, 'not-configured')
    if (!opts.signedIn()) throw new AiError(SIGNED_OUT, 'not-configured')
    return api
  }
  const remember = (status: AiAccountStatus) => {
    known = { account: opts.account(), at: now(), status }
    return status
  }
  const statusNow = async (fresh = false): Promise<AiAccountStatus> => {
    const api = need()
    if (!fresh && known && known.account === opts.account() && now() - known.at < FRESH_MS) return known.status
    return remember(await api.status())
  }
  const shown = (s: AiAccountStatus | null): Status => ({
    provider: s?.provider ?? null,
    configured: s?.configured ?? false,
    model: s?.model ?? null,
    keys: s?.keys ?? NO_KEYS,
    breakerOpen: now() < openUntil,
    ...(s?.daily ? { daily: s.daily } : {}),
    ...(s?.hosted ? { hosted: s.hosted } : {}),
  })

  /** The provider to call, once the rider has allowed it (asked only when `ask`): refused in words when anything's missing. */
  const providerFor = async (ask: boolean, fresh = false): Promise<CallProvider> => {
    const s = await statusNow(fresh)
    const p = s.provider
    if (!p) throw new AiError('AI is turned off. Pick a provider in Settings → AI.', 'not-configured')
    if (p === 'ollama') throw new AiError(OLLAMA_HERE, 'not-configured')
    // CrankHog's own AI: no key and no model to choose; the server says if there's no plan
    if (p === 'crankhog') {
      // not paid up (or not offered here): never a consent question for something that can't answer
      if (!s.hosted?.active) throw new AiError(HOSTED_NOT_SET, 'not-configured')
      if (!(await consent(p, ask))) throw new AiError(notAllowed(p), 'consent')
      return p
    }
    if (!s.keys[p]) throw new AiError(`Add your ${PROVIDER_NAME[p]} API key in Settings → AI`, 'not-configured')
    if (!s.model) throw new AiError(`Choose a ${PROVIDER_NAME[p]} model in Settings → AI`, 'not-configured')
    if (!(await consent(p, ask))) throw new AiError(notAllowed(p), 'consent')
    return p
  }

  /**
   * One call to the provider the rider allowed; if the account names another now (changed on the Mac), that one,
   * once they allow it. Each try has its own time limit, so waiting on the question never times the call out.
   */
  const send = async (build: (p: CallProvider) => AiCall, signal: AbortSignal, ask: boolean, onDelta?: (t: string) => void): Promise<AiResult> => {
    const api = need()
    const once = async (call: AiCall) => {
      const timed = withTimeout(signal, call.timeoutMs + PAGE_MARGIN_MS)
      try {
        return await api.call(call, { signal: timed.signal, ...(onDelta ? { onDelta } : {}) })
      } catch (e) {
        throw timed.timedOut() ? new AiError('The AI provider timed out', 'timeout') : e
      } finally {
        timed.done()
      }
    }
    try {
      return await once(build(await providerFor(ask)))
    } catch (e) {
      if (!(e instanceof AiAccountError && e.changed)) throw e
      return await once(build(await providerFor(ask, true)))
    }
  }

  const pause = opts.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))

  /** Looks for a reply the server finished without this page, until it's there or there's none to have. Null when stopped. */
  const collect = async (id: string, signal: AbortSignal): Promise<KeptReply | null> => {
    let empty = 0
    let failed = 0
    for (;;) {
      if (signal.aborted) return null
      try {
        const r = await need().reply(id)
        failed = 0
        if (r.state === 'done' || r.state === 'failed') return signal.aborted ? null : r
        // a question sent the second the phone locked may not have been taken down yet
        empty = r.state === 'none' ? empty + 1 : 0
        if (empty >= LOOKS_EMPTY) return r
      } catch {
        // the network, or the sign-in, isn't back yet
        if (++failed >= LOOKS_FAILED) return { state: 'none' }
      }
      await pause(LOOK_MS)
    }
  }
  const taken = (r: KeptReply): AiResult => {
    if (r.state === 'done') return r.result
    throw r.state === 'failed' ? r.error : new AiError('That reply is gone.', 'network')
  }
  const letGo = async (id: string) => {
    try {
      await need().drop(id)
    } catch {
      // it goes by itself in a day
    }
  }

  /**
   * A coach reply that outlives its line. A phone that locks, or a tab put away, breaks the stream: the server finishes
   * the reply anyway and this fetches it. Coming back also looks at once, since a line cut while the page slept may
   * never say so.
   */
  const kept = async (id: string, signal: AbortSignal, call: (signal: AbortSignal) => Promise<AiResult>): Promise<AiResult> => {
    const line = new AbortController()
    const cut = () => line.abort()
    signal.addEventListener('abort', cut, { once: true })
    if (signal.aborted) line.abort()
    // no connection to begin with: said at once, there's nothing to come back for
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    let onShown = () => {}
    let started = true
    const back = new Promise<AiResult>((resolve, reject) => {
      let hiddenAt: number | null = null
      let looking = false
      onShown = () => {
        if (document.visibilityState === 'hidden') {
          hiddenAt = now()
          return
        }
        const away = hiddenAt === null ? 0 : now() - hiddenAt
        hiddenAt = null
        if (away < AWAY_MS || looking) return
        looking = true
        void collect(id, line.signal).then((r) => {
          looking = false
          if (r?.state === 'done') resolve(r.result)
          else if (r?.state === 'failed') reject(r.error)
        })
      }
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onShown)
    const direct = call(line.signal).catch(async (e: unknown) => {
      // refused before anything was sent: nothing's kept
      if (e instanceof AiError && (e.code === 'not-configured' || e.code === 'consent' || e.code === 'budget')) started = false
      if (offline || line.signal.aborted || !lineBroke(e)) throw e
      const r = await collect(id, line.signal)
      if (!r || r.state === 'none') throw e
      return taken(r)
    })
    try {
      return await Promise.race([direct, back])
    } finally {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onShown)
      signal.removeEventListener('abort', cut)
      line.abort()
      // had, or stopped: the server lets go of it, and stops writing it
      if (started) void letGo(id)
    }
  }

  // as AiService.guard: a provider failing over and over pauses in-ride calls for a while
  const guard = async <T>(purpose: AiPurpose, fn: () => Promise<T>): Promise<T> => {
    const breaker = !OUTSIDE_BREAKER.has(purpose)
    if (breaker && now() < openUntil) throw new AiError('AI is paused after repeated errors; using offline lines for a few minutes', 'circuit-open')
    try {
      const out = await fn()
      if (breaker) failures = 0
      return out
    } catch (e) {
      const err = asAiError(e)
      // never the rider's own say-so or the day's allowance: neither is the provider failing (and on the Mac a budget never reaches here)
      if (breaker && err.code !== 'cancelled' && err.code !== 'not-configured' && err.code !== 'consent' && err.code !== 'refusal' && err.code !== 'budget') {
        failures++
        if (failures >= BREAKER_THRESHOLD) openUntil = now() + BREAKER_COOLDOWN_MS
      }
      throw err
    }
  }

  // as AiService.enterLive: in-ride lines one at a time, at most one every 20 s
  const enterLive = (purpose: AiPurpose): (() => void) => {
    if (purpose !== 'live-line') return () => undefined
    if (liveInFlight) throw new AiError('A live line is already being generated', 'budget')
    if (now() - lastLiveAt < LIVE_LINE_MIN_GAP_MS) throw new AiError('Too soon for another live line', 'budget')
    liveInFlight = true
    lastLiveAt = now()
    return () => {
      liveInFlight = false
    }
  }

  const structured = async (purpose: AiSchemaId & AiPurpose, input: string, ask: boolean) => {
    const schema = AI_SCHEMAS[purpose]
    const messages: AiMessage[] = [{ role: 'user', content: input }]
    return guard(purpose, async () => {
      const signal = new AbortController().signal
      const first = await send((p) => callFor(p, purpose, messages, { schema: purpose }), signal, ask)
      // a strict answer (OpenAI's, xAI's) writes a field it leaves out as null: read back as left out, as on the Mac
      const ok = schema.safeParse(fromStrictOutput(schema, jsonOf(first.text)))
      if (ok.success) return { value: ok.data, model: first.model }
      // one chance to put it right, as on the Mac
      const repair = repairRequest({ system: '', messages }, first.text || 'null', ok.error.issues)
      const second = await send((p) => callFor(p, purpose, repair.messages, { schema: purpose }), signal, ask)
      const ok2 = schema.safeParse(fromStrictOutput(schema, jsonOf(second.text)))
      if (ok2.success) return { value: ok2.data, model: second.model }
      throw new AiError('The AI returned output that did not match the expected format', 'invalid-output')
    })
  }

  /** Tells the page how a stream ended. Null: a reply come back for that there's none of. */
  const finish = (streamId: string, ctrl: AbortController, reply: Promise<AiResult | null>) => {
    void reply
      .then((r) => {
        if (!r) return opts.fire('ai.stream.end', { streamId, text: null, error: 'That reply is gone.', code: 'lost', model: null })
        // no words and no call is no reply: the caller says so rather than keeping an empty answer (never the breaker's business)
        if (!r.text.trim() && !r.toolCalls?.length) throw new AiError(r.cutOff ? CUT_OFF : EMPTY_REPLY, 'invalid-output')
        opts.fire('ai.stream.end', { streamId, text: r.text, error: null, code: null, model: r.model, ...(r.toolCalls ? { toolCalls: r.toolCalls } : {}), ...(r.cutOff ? { cutOff: true } : {}) })
      })
      .catch((e: unknown) => {
        const d = describe(e)
        opts.fire('ai.stream.end', { streamId, text: null, error: d.error, code: d.code, model: null })
      })
      .finally(() => {
        if (streams.get(streamId) === ctrl) streams.delete(streamId)
      })
  }

  const handlers: AiHandlers = {
    'ai.status': async ({ fresh }) => {
      try {
        return shown(await statusNow(fresh === true))
      } catch {
        // signed out, offline: what was known last for this account, else nothing
        return shown(known && known.account === opts.account() && opts.signedIn() ? known.status : null)
      }
    },
    'ai.configure': async (patch) => {
      const api = need()
      // Ollama runs on a Mac: neither it nor its host is set from here
      const provider = patch.provider === 'ollama' ? undefined : patch.provider
      const changes = {
        ...(provider !== undefined ? { provider } : {}),
        ...(patch.model !== undefined ? { model: patch.model } : {}),
        ...(patch.apiKey !== undefined ? { apiKey: patch.apiKey } : {}),
      }
      const s = Object.keys(changes).length ? remember(await api.configure(changes, opts.deviceId())) : await statusNow(true)
      failures = 0
      openUntil = 0
      return shown(s)
    },
    'ai.models': async ({ provider }) => {
      if (provider === 'ollama') return { models: [], error: OLLAMA_HERE }
      // CrankHog picks the model for each of its own calls
      if (provider === 'crankhog') return { models: [] }
      try {
        return await need().models(provider)
      } catch (e) {
        return { models: [], error: describe(e).error }
      }
    },
    'ai.complete': async ({ purpose, input, ask }) => {
      try {
        const release = enterLive(purpose)
        try {
          const r = await guard(purpose, () => send((p) => callFor(p, purpose, [{ role: 'user', content: input }]), new AbortController().signal, ask ?? ASKS.has(purpose)))
          return { ok: true, text: r.text.trim(), model: r.model }
        } finally {
          release()
        }
      } catch (e) {
        return { ok: false, ...describe(e) }
      }
    },
    'ai.structured': async ({ purpose, input, ask }) => {
      try {
        const r = await structured(purpose, input, ask ?? ASKS.has(purpose))
        return { ok: true, value: r.value, model: r.model }
      } catch (e) {
        return { ok: false, ...describe(e) }
      }
    },
    'ai.stream.start': ({ streamId, purpose, messages, context, ask }) => {
      streams.get(streamId)?.abort()
      const ctrl = new AbortController()
      streams.set(streamId, ctrl)
      const go = (signal: AbortSignal) =>
        send(
          (p) => ({ ...callFor(p, purpose, messages, { stream: true, ...(context ? { context } : {}) }), ...(purpose === 'chat' ? { keep: streamId } : {}) }),
          signal,
          ask ?? ASKS.has(purpose),
          (text) => !signal.aborted && opts.fire('ai.stream.delta', { streamId, text }),
        )
      finish(streamId, ctrl, guard(purpose, () => (purpose === 'chat' ? kept(streamId, ctrl.signal, go) : go(ctrl.signal))))
      return { ok: true }
    },
    'ai.stream.resume': ({ streamId }) => {
      // still on its way to this page
      if (streams.has(streamId)) return { ok: true }
      const ctrl = new AbortController()
      streams.set(streamId, ctrl)
      const had = collect(streamId, ctrl.signal).then((r) => {
        if (r?.state !== 'none') void letGo(streamId)
        if (!r) throw new AiError('Cancelled', 'cancelled')
        return r.state === 'none' ? null : taken(r)
      })
      finish(streamId, ctrl, had)
      return { ok: true }
    },
    'ai.stream.cancel': ({ streamId }) => {
      streams.get(streamId)?.abort()
      streams.delete(streamId)
      return { ok: true }
    },
  }

  return {
    handlers,
    // another account, or none: nothing known of the last one's AI carries over
    signedInChanged: () => {
      known = null
      failures = 0
      openUntil = 0
    },
  }
}

/** The line went, not the answer: the network dropped, or the page's own limit ran out while it slept. The server's own words come with a status. */
const lineBroke = (e: unknown) => (e instanceof AiAccountError ? e.status === 0 && e.code === 'network' : e instanceof AiError && e.code === 'timeout')

/** The answer as JSON, or undefined (which the schema then refuses, so the model gets its repair turn). */
function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The caller's signal, aborted also after `ms` (AbortSignal.any is newer than the iPhone's oldest WebKit). */
function withTimeout(signal: AbortSignal, ms: number) {
  const ctrl = new AbortController()
  let timedOut = false
  const stop = () => ctrl.abort()
  if (signal.aborted) ctrl.abort()
  else signal.addEventListener('abort', stop, { once: true })
  const t = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, ms)
  return {
    signal: ctrl.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(t)
      signal.removeEventListener('abort', stop)
    },
  }
}
