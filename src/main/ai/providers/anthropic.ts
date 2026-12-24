// Claude via the official Anthropic TypeScript SDK (main process only).
//  * Claude Opus 5.5 thinks adaptively and can't disable thinking; depth is set
//    with output_config.effort (low for in-ride lines, medium for analysis).
//  * Server-side refusal fallback ("default" routing) is enabled by default.
//  * The stable system prompt carries cache_control so repeated calls
//    (quip packs, chat turns) read it from the prompt cache.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import { toolJsonSchema } from '@core/ai/coach-tools'
import { AiError, type AiRequest, type AiResult, type AiToolCall } from '@core/ai/types'
import { withinOutputLimit, type AiProvider, type CallOpts, type ProviderConfig } from '../provider'

const refusal = (e: unknown) => (e instanceof Anthropic.BadRequestError ? e.message : null)

const BETAS = ['server-side-fallback-2026-07-01']

export class AnthropicProvider implements AiProvider {
  readonly id = 'anthropic' as const
  private readonly client: Anthropic

  constructor(cfg: ProviderConfig) {
    if (!cfg.apiKey) throw new AiError('Add your Anthropic API key in Settings → AI', 'not-configured')
    this.client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 1 })
  }

  async listModels(signal: AbortSignal): Promise<string[]> {
    const out: string[] = []
    for await (const m of this.client.models.list({}, { signal })) out.push(m.id)
    return out
  }

  private params(req: AiRequest, model: string) {
    const fallback = hasServerFallback(model)
    return {
      model,
      max_tokens: req.maxTokens ?? 16000,
      system: systemBlocks(req),
      messages: messagesOf(req),
      output_config: { effort: req.effort ?? 'medium' },
      // Claude Haiku has no server-side fallback: asking for one is refused
      ...(fallback ? { betas: BETAS, fallbacks: 'default' as const } : {}),
      ...(req.tools?.length
        ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: toolJsonSchema(t) as Anthropic.Beta.BetaTool.InputSchema })), tool_choice: { type: 'auto' as const } }
        : {}),
    }
  }

  async complete(req: AiRequest, opts: CallOpts): Promise<AiResult> {
    try {
      const res = await withinOutputLimit(req, (q) => this.client.beta.messages.create({ ...this.params(q, opts.model), stream: false }, { signal: opts.signal, timeout: opts.timeoutMs }), refusal)
      if (res.stop_reason === 'refusal') throw new AiError('The model declined this request', 'refusal')
      return { text: textOf(res.content), model: res.model, usage: usageOf(res.usage) }
    } catch (e) {
      throw mapError(e)
    }
  }

  async stream(req: AiRequest, opts: CallOpts, onDelta: (text: string) => void): Promise<AiResult> {
    try {
      const stream = this.client.beta.messages.stream(this.params(req, opts.model), { signal: opts.signal, timeout: opts.timeoutMs })
      stream.on('text', (delta) => onDelta(delta))
      const final = await stream.finalMessage()
      if (final.stop_reason === 'refusal') throw new AiError('The model declined this request', 'refusal')
      // thinking counts against max_tokens, so a long think can end here with no words at all
      const cutOff = final.stop_reason === 'max_tokens'
      const toolCalls = toolCallsOf(cutOff ? withoutCutCall(final.content) : final.content)
      return { text: textOf(final.content), model: final.model, usage: usageOf(final.usage), ...(toolCalls.length > 0 ? { toolCalls } : {}), ...(cutOff ? { cutOff } : {}) }
    } catch (e) {
      throw mapError(e)
    }
  }

  async structured(req: AiRequest, schema: z.ZodType, _name: string, opts: CallOpts) {
    try {
      const res = await withinOutputLimit(
        req,
        (q) => {
          const p = this.params(q, opts.model)
          return this.client.beta.messages.parse({ ...p, output_config: { ...p.output_config, format: betaZodOutputFormat(schema) } }, { signal: opts.signal, timeout: opts.timeoutMs })
        },
        refusal,
      )
      if (res.stop_reason === 'refusal') throw new AiError('The model declined this request', 'refusal')
      if (res.stop_reason === 'max_tokens') throw new AiError('The response was cut off (max tokens)', 'invalid-output')
      return { value: res.parsed_output, raw: textOf(res.content), model: res.model }
    } catch (e) {
      throw mapError(e)
    }
  }
}

const CACHED = { type: 'ephemeral' as const }

/** Server-side refusal fallback, on every Claude but Haiku, which has none (asking for it is refused). */
export const hasServerFallback = (model: string): boolean => !/haiku/i.test(model)

/**
 * The system prompt, cached; then the context (the coach chat's training data), cached too, so a chat's next turn
 * reads both from the prompt cache (supabase/functions/ai/handler.ts anthropicBody sends the same).
 */
export function systemBlocks(req: AiRequest) {
  return [{ type: 'text' as const, text: req.system, cache_control: CACHED }, ...(req.context ? [{ type: 'text' as const, text: req.context, cache_control: CACHED }] : [])]
}

/**
 * The messages, the last marked for the cache when there's a context (a chat, whose history only grows): the next turn
 * reads everything up to it from the cache. A one-off call's message isn't marked: writing it costs more than plain input.
 */
export function messagesOf(req: AiRequest) {
  const last = req.messages.length - 1
  return req.messages.map((m, i) => {
    const mark = req.context && i === last ? { cache_control: CACHED } : {}
    if (!m.images?.length && !mark.cache_control) return { role: m.role, content: m.content }
    // pictures before the words about them, as Claude reads them best
    const pictures = (m.images ?? []).map((p) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.data } }))
    return { role: m.role, content: [...pictures, { type: 'text' as const, text: m.content, ...mark }] }
  })
}

function textOf(content: readonly { type: string }[]): string {
  return content
    .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
    .map((b) => b.text)
    .join('')
}

/**
 * A reply that stopped at max_tokens, less the call it was still writing: the
 * SDK hands that tool_use back with whatever input had arrived (its partial
 * JSON reading is forgiving), so a list of changes cut short would still check
 * out and become a card missing items. Calls finished before it stand.
 */
export function withoutCutCall<T extends { type: string }>(content: readonly T[]): readonly T[] {
  return content.at(-1)?.type === 'tool_use' ? content.slice(0, -1) : content
}

/** The tools the model called (it stops after them: CrankHog shows the call to the rider rather than answering it). */
export function toolCallsOf(content: readonly { type: string }[]): AiToolCall[] {
  return content.filter((b): b is { type: 'tool_use'; name: string; input: unknown } => b.type === 'tool_use').map((b) => ({ name: b.name, input: b.input }))
}

function usageOf(u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | undefined) {
  return u
    ? { inputTokens: u.input_tokens ?? undefined, outputTokens: u.output_tokens ?? undefined, cacheReadTokens: u.cache_read_input_tokens ?? undefined, cacheWriteTokens: u.cache_creation_input_tokens ?? undefined }
    : undefined
}

function mapError(e: unknown): Error {
  if (e instanceof AiError) return e
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('Cancelled', 'cancelled')
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiError('The AI provider timed out', 'timeout')
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError('Anthropic rejected the API key', 'auth')
  if (e instanceof Anthropic.RateLimitError) return new AiError('Anthropic rate limit reached; try again shortly', 'rate-limited')
  if (e instanceof Anthropic.APIConnectionError) return new AiError('Could not reach Anthropic', 'network')
  if (e instanceof Anthropic.APIError) return new AiError(`Anthropic error ${e.status ?? ''}: ${e.message}`, 'provider')
  return new AiError(e instanceof Error ? e.message : String(e), 'provider')
}
