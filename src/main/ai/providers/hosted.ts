// AI set up for you, on the Mac: a call goes to CrankHog's server (the `ai` function's `crankhog` provider) through
// the rider's CrankHog account, exactly as the web and iPhone apps' calls do (src/cloud/ai.ts), and Claude answers
// on CrankHog's own key. CrankHog picks the model for each call, so the request names its purpose. It needs the rider
// signed in; nothing about the key is ever here.
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import type { AiAccountApi, AiCall } from '@cloud/ai'
import { toolJsonSchema } from '@core/ai/coach-tools'
import { AiError, PURPOSE_DEFAULTS, type AiRequest, type AiResult } from '@core/ai/types'
import type { AiProvider, CallOpts } from '../provider'

export const SIGN_IN_FOR_HOSTED = 'AI set up for you works through your CrankHog account: sign in under Settings → Account.'

export class HostedProvider implements AiProvider {
  readonly id = 'crankhog' as const

  /** `api`: the account's AI client while the rider is signed in, else null. */
  constructor(private readonly api: () => AiAccountApi | null) {}

  listModels(): Promise<string[]> {
    // CrankHog picks
    return Promise.resolve([])
  }

  async complete(req: AiRequest, opts: CallOpts): Promise<AiResult> {
    return timed(opts, () => this.need().call(callOf(req, opts, false), { signal: opts.signal }))
  }

  async stream(req: AiRequest, opts: CallOpts, onDelta: (text: string) => void): Promise<AiResult> {
    return timed(opts, () => this.need().call(callOf(req, opts, true), { signal: opts.signal, onDelta }))
  }

  async structured(req: AiRequest, schema: z.ZodType, name: string, opts: CallOpts) {
    // Claude's schema, made as the page makes it (src/cloud/ai-request.ts): as JSON, without the helper's own parse
    const format = { name, anthropic: JSON.parse(JSON.stringify(betaZodOutputFormat(schema))) as Record<string, unknown> }
    const r = await timed(opts, () => this.need().call({ ...callOf(req, opts, false), format }, { signal: opts.signal }))
    let value: unknown
    try {
      value = JSON.parse(r.text)
    } catch {
      // the service's own check refuses it, and the model gets its repair turn
      value = undefined
    }
    return { value, raw: r.text, model: r.model }
  }

  private need(): AiAccountApi {
    const api = this.api()
    if (!api) throw new AiError(SIGN_IN_FOR_HOSTED, 'not-configured')
    return api
  }
}

/**
 * The call, with its time running out said as a timeout: the service's signal aborts for the rider's cancel and for
 * the purpose's time limit alike (AbortSignal.timeout's reason is a TimeoutError), and the account's client calls both
 * cancelled. A timeout counts towards the breaker; a cancel doesn't.
 */
async function timed<T>(opts: CallOpts, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (e) {
    const reason = opts.signal.aborted ? (opts.signal.reason as { name?: unknown } | undefined) : undefined
    if (reason?.name === 'TimeoutError') throw new AiError('The AI provider timed out', 'timeout')
    throw e
  }
}

function callOf(req: AiRequest, opts: CallOpts, stream: boolean): AiCall {
  // every request from AiService names its purpose; one that doesn't can't be costed and never goes
  if (!req.purpose) throw new AiError('This AI request is missing its purpose', 'provider')
  const d = PURPOSE_DEFAULTS[req.purpose]
  return {
    provider: 'crankhog',
    purpose: req.purpose,
    stream,
    system: req.system,
    ...(req.context ? { context: req.context } : {}),
    messages: req.messages,
    maxTokens: req.maxTokens ?? d.maxTokens,
    effort: req.effort ?? d.effort,
    timeoutMs: opts.timeoutMs,
    ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, schema: toolJsonSchema(t) })) } : {}),
  }
}
