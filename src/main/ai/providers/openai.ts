// OpenAI via the official SDK's Responses API. xAI's Grok speaks the same
// API at its own base URL, so it is the same provider with a different flavour.
import OpenAI from 'openai'
import type { z } from 'zod'
import { toolJsonSchema } from '@core/ai/coach-tools'
import { systemWithContext } from '@core/ai/purposes'
import { fromStrictOutput, strictTextFormat } from '@core/ai/strict-schema'
import { AiError, type AiRequest, type AiResult, type AiToolCall } from '@core/ai/types'
import { withinOutputLimit, type AiProvider, type CallOpts, type ProviderConfig } from '../provider'

const refusal = (e: unknown) => (e instanceof OpenAI.BadRequestError ? e.message : null)

/** An OpenAI-compatible service: who it is, where it lives, and which of its models can chat. */
export interface OpenAiFlavor {
  id: 'openai' | 'grok'
  name: string
  baseURL?: string
  chatModel(id: string): boolean
}

export const OPENAI: OpenAiFlavor = {
  id: 'openai',
  name: 'OpenAI',
  chatModel: (id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding)/.test(id),
}

export const GROK: OpenAiFlavor = {
  id: 'grok',
  name: 'xAI',
  baseURL: 'https://api.x.ai/v1',
  chatModel: (id) => /^grok/.test(id) && !/(image|imagine|vision|video|embed|tts|voice)/.test(id),
}

export class OpenAiProvider implements AiProvider {
  readonly id: 'openai' | 'grok'
  private readonly client: OpenAI
  private readonly flavor: OpenAiFlavor

  constructor(cfg: ProviderConfig, flavor: OpenAiFlavor = OPENAI) {
    if (!cfg.apiKey) throw new AiError(`Add your ${flavor.name} API key in Settings → AI`, 'not-configured')
    this.id = flavor.id
    this.flavor = flavor
    this.client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || flavor.baseURL, maxRetries: 1 })
  }

  async listModels(signal: AbortSignal): Promise<string[]> {
    const out: string[] = []
    for await (const m of this.client.models.list({ signal })) out.push(m.id)
    // Chat-capable text models only.
    return out.filter((id) => this.flavor.chatModel(id)).sort()
  }

  private body(req: AiRequest, model: string) {
    return {
      model,
      instructions: systemWithContext(req),
      input: inputOf(req),
      max_output_tokens: req.maxTokens ?? 16000,
      // not strict: strict mode wants every field required, and the renderer re-checks every call anyway
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function' as const, name: t.name, description: t.description, parameters: toolJsonSchema(t), strict: false })) } : {}),
    }
  }

  async complete(req: AiRequest, opts: CallOpts): Promise<AiResult> {
    try {
      const r = await withinOutputLimit(req, (q) => this.client.responses.create({ ...this.body(q, opts.model), stream: false }, { signal: opts.signal, timeout: opts.timeoutMs }), refusal)
      return { text: r.output_text, model: r.model, usage: { inputTokens: r.usage?.input_tokens, outputTokens: r.usage?.output_tokens } }
    } catch (e) {
      throw mapError(e, this.flavor.name)
    }
  }

  async stream(req: AiRequest, opts: CallOpts, onDelta: (text: string) => void): Promise<AiResult> {
    try {
      // the chat asks for more output than older models allow: refused before anything streams, so asked again at their limit
      const s = await withinOutputLimit(req, (q) => this.client.responses.create({ ...this.body(q, opts.model), stream: true }, { signal: opts.signal, timeout: opts.timeoutMs }), refusal)
      let text = ''
      let model = opts.model
      let cutOff = false
      const calls: (AiToolCall & { status?: string })[] = []
      for await (const ev of s) {
        if (ev.type === 'response.output_text.delta') {
          text += ev.delta
          onDelta(ev.delta)
        } else if (ev.type === 'response.output_item.done' && ev.item.type === 'function_call') {
          calls.push({ name: ev.item.name, input: argumentsOf(ev.item.arguments), status: ev.item.status })
        } else if (ev.type === 'response.completed') {
          model = ev.response.model
        } else if (ev.type === 'response.incomplete') {
          model = ev.response.model
          cutOff = ev.response.incomplete_details?.reason === 'max_output_tokens'
        } else if (ev.type === 'error') {
          throw new AiError(ev.message, 'provider')
        }
      }
      // a call cut off by the output limit still arrives, marked incomplete, its arguments whatever had come: never a card.
      // Stopped at the limit, only a call marked completed counts; otherwise one with no status counts too, which an
      // OpenAI-compatible service (Grok) may leave out
      const toolCalls = calls.filter((c) => (cutOff ? c.status === 'completed' : c.status !== 'incomplete')).map(({ name, input }) => ({ name, input }))
      return { text, model, ...(toolCalls.length > 0 ? { toolCalls } : {}), ...(cutOff ? { cutOff } : {}) }
    } catch (e) {
      throw mapError(e, this.flavor.name)
    }
  }

  async structured(req: AiRequest, schema: z.ZodType, schemaName: string, opts: CallOpts) {
    try {
      // strict mode wants every field, so an optional one goes as nullable and its null comes back as left out
      // (core/ai/strict-schema.ts); the SDK's zodTextFormat refuses an optional field instead, failing the workout
      const format = strictTextFormat(schema, schemaName)
      const r = await withinOutputLimit(
        req,
        (q) => this.client.responses.create({ ...this.body(q, opts.model), text: { format }, stream: false }, { signal: opts.signal, timeout: opts.timeoutMs }),
        refusal,
      )
      // text that isn't JSON stays text, which the service's zod check refuses and asks to be put right
      return { value: fromStrictOutput(schema, argumentsOf(r.output_text)), raw: r.output_text, model: r.model }
    } catch (e) {
      throw mapError(e, this.flavor.name)
    }
  }
}

/** The messages; one with pictures has them before its words. */
export function inputOf(req: Pick<AiRequest, 'messages'>) {
  return req.messages.map((m) =>
    m.images?.length
      ? {
          role: m.role,
          content: [...m.images.map((p) => ({ type: 'input_image' as const, image_url: `data:${p.type};base64,${p.data}`, detail: 'high' as const })), { type: 'input_text' as const, text: m.content }],
        }
      : { role: m.role, content: m.content },
  )
}

/** A function call's arguments, which come as a JSON string; left as the string when they aren't JSON, for the renderer to report. */
export function argumentsOf(args: string): unknown {
  try {
    return JSON.parse(args)
  } catch {
    return args
  }
}

function mapError(e: unknown, name: string): Error {
  if (e instanceof AiError) return e
  if (e instanceof OpenAI.APIUserAbortError) return new AiError('Cancelled', 'cancelled')
  if (e instanceof OpenAI.APIConnectionTimeoutError) return new AiError(`${name} timed out`, 'timeout')
  if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) return new AiError(`${name} rejected the API key`, 'auth')
  if (e instanceof OpenAI.RateLimitError) return new AiError(`${name} rate limit reached; try again shortly`, 'rate-limited')
  if (e instanceof OpenAI.APIConnectionError) return new AiError(`Could not reach ${name}`, 'network')
  if (e instanceof OpenAI.APIError) return new AiError(`${name} error ${e.status ?? ''}: ${e.message}`, 'provider')
  return new AiError(e instanceof Error ? e.message : String(e), 'provider')
}
