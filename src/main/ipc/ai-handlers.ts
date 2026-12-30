import type { WebContents } from 'electron'
import type { HostedAi } from '@cloud/ai'
import type { BillingApi, BillingLink } from '@cloud/billing'
import { COACH_TOOLS } from '@core/ai/coach-tools'
import { PURPOSE_SYSTEM as SYSTEM } from '@core/ai/purposes'
import { AiError, type AiProviderId } from '@core/ai/types'
import type { SecretStore } from '../secrets/secret-store'
import type { CloudService } from '../cloud/service'
import { AnthropicProvider } from '../ai/providers/anthropic'
import { HostedProvider, SIGN_IN_FOR_HOSTED } from '../ai/providers/hosted'
import { OllamaProvider } from '../ai/providers/ollama'
import { GROK, OpenAiProvider } from '../ai/providers/openai'
import { AiService, type AiConfig, type AiConfigStore } from '../ai/service'
import type { EventMap } from '@shared/ipc/contract'
import { emit, handle } from './register'

function configStore(secrets: SecretStore): AiConfigStore {
  return {
    getConfig: () => secrets.getJson<AiConfig>('ai.config') ?? { provider: null, models: {} },
    setConfig: (c) => secrets.setJson('ai.config', c),
    getKey: (p) => secrets.get(`ai.key.${p}`),
    setKey: (p, k) => (k ? secrets.set(`ai.key.${p}`, k) : secrets.delete(`ai.key.${p}`)),
  }
}

/** Finished coach replies main holds for a window that comes back for one. */
const KEPT_REPLIES = 5
const describe = (e: unknown) => (e instanceof AiError ? { error: e.message, code: e.code } : { error: e instanceof Error ? e.message : String(e), code: 'provider' })

/** How long the account's word on the rider's plan is good for, here, before it's asked again. */
const HOSTED_FRESH_MS = 60_000

export function registerAiHandlers(deps: { secrets: SecretStore; cloud: CloudService; now?: () => number }): AiService {
  const now = deps.now ?? Date.now
  // the account's AI client, while the rider is signed in: AI set up for you goes through it
  const account = () => (deps.cloud.get().signedIn ? (deps.cloud.api?.ai ?? null) : null)
  const service = new AiService(configStore(deps.secrets), (id: AiProviderId, cfg) =>
    id === 'anthropic'
      ? new AnthropicProvider(cfg)
      : id === 'openai'
        ? new OpenAiProvider(cfg)
        : id === 'grok'
          ? new OpenAiProvider(cfg, GROK)
          : id === 'crankhog'
            ? new HostedProvider(account)
            : new OllamaProvider(cfg),
  )
  const streams = new Map<string, AbortController>()

  // the rider's plan for AI set up for you, as the account last said, for each signed-in account
  let hosted: { email: string | null; at: number; value: HostedAi | null } | null = null
  const hostedNow = async (provider: AiProviderId | null, fresh = false): Promise<HostedAi | null> => {
    const api = account()
    if (!api) return null
    // a rider on their own provider never waits on the account for this, unless Settings asks afresh
    if (!fresh && provider !== null && provider !== 'crankhog') return null
    const email = deps.cloud.get().email
    if (!fresh && hosted && hosted.email === email && now() - hosted.at < HOSTED_FRESH_MS) return hosted.value
    const before = hosted?.email === email ? hosted.value : null
    try {
      const value = (await api.status()).hosted
      hosted = { email, at: now(), value }
      return value
    } catch {
      // offline, or the server can't say: what was known for this account, kept a minute so each read doesn't wait again
      hosted = { email, at: now(), value: before }
      return before
    }
  }
  const status = async (fresh = false) => {
    const s = service.status()
    const h = await hostedNow(s.provider, fresh)
    // CrankHog's own AI is ready while the rider is signed in, paid up and inside the month's ceiling
    const configured = s.provider === 'crankhog' ? !!h?.active && !h.paused : s.configured
    return { ...s, configured, ...(h ? { hosted: h } : {}) }
  }

  handle('ai.status', ({ fresh }) => status(fresh === true))
  handle('ai.configure', (patch) => {
    service.configure(patch)
    return status(true)
  })
  handle('ai.models', async ({ provider }) => {
    try {
      return { models: await service.listModels(provider) }
    } catch (e) {
      return { models: [], error: describe(e).error }
    }
  })
  handle('ai.complete', async ({ purpose, input }) => {
    try {
      const r = await service.complete(purpose, { system: SYSTEM[purpose], messages: [{ role: 'user', content: input }] })
      return { ok: true, text: r.text.trim(), model: r.model }
    } catch (e) {
      return { ok: false, ...describe(e) }
    }
  })
  handle('ai.structured', async ({ purpose, input }) => {
    try {
      const r = await service.structured(purpose, purpose, { system: SYSTEM[purpose], messages: [{ role: 'user', content: input }] })
      return { ok: true, value: r.value, model: r.model }
    } catch (e) {
      return { ok: false, ...describe(e) }
    }
  })
  // a reply goes to the window that last asked for it, and the last few finished ones are kept, in memory only, for a
  // window that reloaded or was closed while one was on its way (the coach chat, renderer/src/ai/chat-session.ts)
  const readers = new Map<string, WebContents>()
  const finished = new Map<string, EventMap['ai.stream.end']>()
  const end = (e: EventMap['ai.stream.end'], kept: boolean) => {
    if (kept) {
      finished.set(e.streamId, e)
      if (finished.size > KEPT_REPLIES) finished.delete(finished.keys().next().value!)
    }
    const to = readers.get(e.streamId)
    readers.delete(e.streamId)
    if (to) emit(to, 'ai.stream.end', e)
  }
  handle('ai.stream.start', ({ streamId, purpose, messages, context }, event) => {
    readers.set(streamId, event.sender)
    streams.get(streamId)?.abort()
    const ctrl = new AbortController()
    streams.set(streamId, ctrl)
    void service
      // the coach chat may propose changes and plans; the renderer checks every call before showing it
      .stream(purpose, { system: SYSTEM[purpose], ...(context ? { context } : {}), messages, ...(purpose === 'chat' ? { tools: COACH_TOOLS } : {}) }, (text) => emit(readers.get(streamId)!, 'ai.stream.delta', { streamId, text }), ctrl.signal)
      .then((r) => end({ streamId, text: r.text, error: null, code: null, model: r.model, ...(r.toolCalls ? { toolCalls: r.toolCalls } : {}), ...(r.cutOff ? { cutOff: true } : {}) }, purpose === 'chat'))
      .catch((e: unknown) => {
        const d = describe(e)
        end({ streamId, text: null, error: d.error, code: d.code, model: null }, purpose === 'chat')
      })
      .finally(() => streams.delete(streamId))
    return { ok: true }
  })
  handle('ai.stream.cancel', ({ streamId }) => {
    streams.get(streamId)?.abort()
    streams.delete(streamId)
    return { ok: true }
  })
  handle('ai.stream.resume', ({ streamId }, event) => {
    if (streams.has(streamId)) readers.set(streamId, event.sender)
    else emit(event.sender, 'ai.stream.end', finished.get(streamId) ?? { streamId, text: null, error: 'That reply is gone.', code: 'lost', model: null })
    return { ok: true }
  })
  // paying for AI set up for you: the plans' prices, and a Paddle page for the renderer to open (files.openUrl)
  const billingApi = () => (deps.cloud.get().signedIn ? (deps.cloud.api?.billing ?? null) : null)
  const billing = async (go: (api: BillingApi) => Promise<BillingLink>) => {
    const api = billingApi()
    if (!api) return { url: null, error: SIGN_IN_FOR_HOSTED }
    // what the plan is changes once the rider's been there: read it afresh next time
    hosted = null
    return go(api)
  }
  handle('billing.prices', async () => {
    const api = billingApi()
    return api ? api.prices() : { plans: [], error: SIGN_IN_FOR_HOSTED }
  })
  handle('billing.checkout', ({ plan, cycle }) => billing((api) => api.checkout(plan, cycle)))
  handle('billing.extra', () => billing((api) => api.extra()))
  handle('billing.portal', () => billing((api) => api.portal()))
  return service
}
