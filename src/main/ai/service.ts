// AiService: the only way anything in CrankHog talks to an LLM.
//  * picks the configured provider/model; keys come from the SecretStore
//  * every call has a timeout (AbortSignal.any with the caller's signal)
//  * structured outputs are re-validated with zod, with one repair turn
//  * a circuit breaker stops hammering a failing provider mid-ride (calls the
//    rider starts and watches outside a ride, like importing a plan, stay out of it)
//  * in-ride "live-line" calls are single-flight and rate-limited
import type { z } from 'zod'
import { CUT_OFF, EMPTY_REPLY, OUTSIDE_BREAKER, PROVIDER_NAME, repairRequest } from '@core/ai/purposes'
import { AI_SCHEMAS, type AiSchemaId } from '@core/ai/schemas'
import { AiError, PURPOSE_DEFAULTS, type AiMessage, type AiProviderId, type AiPurpose, type AiRequest, type AiResult, type AiTool } from '@core/ai/types'
import type { AiProvider, ProviderConfig } from './provider'
import { DEFAULT_MODEL } from './provider'

export interface AiConfig {
  provider: AiProviderId | null
  /** Model per provider (defaults: Claude Opus 5.5; the others are chosen from the live list). */
  models: Partial<Record<AiProviderId, string>>
  ollamaHost?: string
}

export interface AiConfigStore {
  getConfig(): AiConfig
  setConfig(c: AiConfig): void
  getKey(p: AiProviderId): string | null
  setKey(p: AiProviderId, key: string | null): void
}

export type ProviderFactory = (id: AiProviderId, cfg: ProviderConfig) => AiProvider

// the reply texts live in core, shared with the web and iPhone apps' AI (platform/web-ai.ts)
export { CUT_OFF, EMPTY_REPLY }

const BREAKER_THRESHOLD = 3
const BREAKER_COOLDOWN_MS = 5 * 60_000
const LIVE_LINE_MIN_GAP_MS = 20_000

export class AiService {
  private failures = 0
  private openUntil = 0
  private liveInFlight = false
  private lastLiveAt = -Infinity

  constructor(
    private readonly store: AiConfigStore,
    private readonly factory: ProviderFactory,
    private readonly now: () => number = Date.now,
  ) {}

  status() {
    const c = this.store.getConfig()
    const provider = c.provider
    const keys = { anthropic: !!this.store.getKey('anthropic'), openai: !!this.store.getKey('openai'), grok: !!this.store.getKey('grok') }
    // Ollama needs no key; CrankHog's own AI needs a plan, which the account says (ipc/ai-handlers.ts)
    const configured = provider === 'ollama' || provider === 'crankhog' ? true : provider ? keys[provider] : false
    return {
      provider,
      configured,
      // CrankHog's server picks the model for each call
      model: provider && provider !== 'crankhog' ? this.modelFor(provider) : null,
      keys,
      ollamaHost: c.ollamaHost,
      breakerOpen: this.now() < this.openUntil,
    }
  }

  configure(patch: { provider?: AiProviderId | null; model?: string; apiKey?: string | null; ollamaHost?: string }): void {
    const c = this.store.getConfig()
    const next: AiConfig = { ...c, models: { ...c.models } }
    if (patch.provider !== undefined) next.provider = patch.provider
    const target = patch.provider ?? c.provider
    if (patch.model !== undefined && target) next.models[target] = patch.model
    if (patch.ollamaHost !== undefined) next.ollamaHost = patch.ollamaHost
    this.store.setConfig(next)
    if (patch.apiKey !== undefined && target && target !== 'ollama' && target !== 'crankhog') this.store.setKey(target, patch.apiKey)
    this.failures = 0
    this.openUntil = 0
  }

  async listModels(id: AiProviderId, signal?: AbortSignal): Promise<string[]> {
    const p = this.provider(id)
    return p.listModels(withTimeout(signal, 15_000))
  }

  async complete(purpose: AiPurpose, input: { system: string; messages: AiMessage[] }, signal?: AbortSignal): Promise<AiResult> {
    const release = this.enterLive(purpose)
    try {
      return await this.guard(purpose, () => {
        const { provider, model, req, opts } = this.prepare(purpose, input, signal)
        return provider.complete(req, { model, ...opts })
      })
    } finally {
      release()
    }
  }

  async stream(purpose: AiPurpose, input: { system: string; context?: string; messages: AiMessage[]; tools?: readonly AiTool[] }, onDelta: (t: string) => void, signal?: AbortSignal): Promise<AiResult> {
    const res = await this.guard(purpose, () => {
      const { provider, model, req, opts } = this.prepare(purpose, input, signal)
      return provider.stream(req, { model, ...opts }, onDelta)
    })
    // no words and no call is no reply (a model that spent its whole budget thinking, say): the caller says so rather than
    // keeping an empty answer; it's the model's doing, not a failing provider, so it never counts towards the breaker
    if (!res.text.trim() && !res.toolCalls?.length) throw new AiError(res.cutOff ? CUT_OFF : EMPTY_REPLY, 'invalid-output')
    return res
  }

  /**
   * Structured output: provider-native JSON, then zod validation. On failure
   * the model gets one chance to repair its output; after that a typed error.
   */
  async structured<Id extends AiSchemaId>(
    purpose: AiPurpose,
    schemaId: Id,
    input: { system: string; messages: AiMessage[] },
    signal?: AbortSignal,
  ): Promise<{ value: z.infer<(typeof AI_SCHEMAS)[Id]>; model: string }> {
    const schema = AI_SCHEMAS[schemaId] as z.ZodType
    return this.guard(purpose, async () => {
      const { provider, model, req, opts } = this.prepare(purpose, input, signal)
      const first = await provider.structured(req, schema, schemaId.replace(/-/g, '_'), { model, ...opts })
      const ok = schema.safeParse(first.value)
      if (ok.success) return { value: ok.data as z.infer<(typeof AI_SCHEMAS)[Id]>, model: first.model }

      const repair = repairRequest(req, first.raw || JSON.stringify(first.value), ok.error.issues)
      const second = await provider.structured(repair, schema, schemaId.replace(/-/g, '_'), { model, ...this.prepare(purpose, input, signal).opts })
      const ok2 = schema.safeParse(second.value)
      if (ok2.success) return { value: ok2.data as z.infer<(typeof AI_SCHEMAS)[Id]>, model: second.model }
      throw new AiError('The AI returned output that did not match the expected format', 'invalid-output')
    })
  }

  // ---- internals ----------------------------------------------------------

  private modelFor(id: AiProviderId): string {
    return this.store.getConfig().models[id] || DEFAULT_MODEL[id]
  }

  private provider(id: AiProviderId): AiProvider {
    const c = this.store.getConfig()
    // Ollama runs here and CrankHog's AI is the account's: neither has a key
    const keyed = id !== 'ollama' && id !== 'crankhog'
    const key = keyed ? (this.store.getKey(id) ?? undefined) : undefined
    if (keyed && !key) throw new AiError(`No ${PROVIDER_NAME[id]} API key configured`, 'not-configured')
    return this.factory(id, { apiKey: key, baseUrl: id === 'ollama' ? c.ollamaHost : undefined })
  }

  private prepare(purpose: AiPurpose, input: { system: string; context?: string; messages: AiMessage[]; tools?: readonly AiTool[] }, signal?: AbortSignal) {
    const c = this.store.getConfig()
    if (!c.provider) throw new AiError('AI is turned off. Pick a provider in Settings → AI.', 'not-configured')
    // CrankHog's server picks the model for each of its own calls, by purpose
    const model = c.provider === 'crankhog' ? 'crankhog' : this.modelFor(c.provider)
    if (!model) throw new AiError(`Choose a ${PROVIDER_NAME[c.provider]} model in Settings → AI`, 'not-configured')
    const d = PURPOSE_DEFAULTS[purpose]
    const req: AiRequest = {
      purpose,
      system: input.system,
      ...(input.context ? { context: input.context } : {}),
      messages: input.messages,
      maxTokens: d.maxTokens,
      effort: d.effort,
      ...(d.replyTokens ? { replyTokens: d.replyTokens } : {}),
      ...(input.tools?.length ? { tools: input.tools } : {}),
    }
    return { provider: this.provider(c.provider), model, req, opts: { signal: withTimeout(signal, d.timeoutMs), timeoutMs: d.timeoutMs } }
  }

  private async guard<T>(purpose: AiPurpose, fn: () => Promise<T>): Promise<T> {
    const breaker = !OUTSIDE_BREAKER.has(purpose)
    if (breaker && this.now() < this.openUntil) throw new AiError('AI is paused after repeated errors; using offline lines for a few minutes', 'circuit-open')
    try {
      const out = await fn()
      if (breaker) this.failures = 0
      return out
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError(e instanceof Error ? e.message : String(e), 'provider')
      // never the month's or the day's allowance on CrankHog's own AI: that isn't the provider failing
      if (breaker && err.code !== 'cancelled' && err.code !== 'not-configured' && err.code !== 'refusal' && err.code !== 'budget') {
        this.failures++
        if (this.failures >= BREAKER_THRESHOLD) this.openUntil = this.now() + BREAKER_COOLDOWN_MS
      }
      throw err
    }
  }

  /** In-ride lines: one at a time, at most one every 20 s. */
  private enterLive(purpose: AiPurpose): () => void {
    if (purpose !== 'live-line') return () => undefined
    if (this.liveInFlight) throw new AiError('A live line is already being generated', 'budget')
    if (this.now() - this.lastLiveAt < LIVE_LINE_MIN_GAP_MS) throw new AiError('Too soon for another live line', 'budget')
    this.liveInFlight = true
    this.lastLiveAt = this.now()
    return () => {
      this.liveInFlight = false
    }
  }
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const t = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, t]) : t
}
