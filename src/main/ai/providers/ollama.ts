// Local models via Ollama (free, offline). One client per request so an
// abort only cancels that request (Ollama's abort() kills a client's streams).
import { Ollama } from 'ollama'
import { z } from 'zod'
import { systemWithContext } from '@core/ai/purposes'
import { extractToolCalls, textToolsPrompt, ToolBlockFilter } from '@core/ai/text-tools'
import { AiError, type AiRequest, type AiResult } from '@core/ai/types'
import type { AiProvider, CallOpts, ProviderConfig } from '../provider'

export const OLLAMA_DEFAULT_HOST = 'http://127.0.0.1:11434'

/** What a picture takes of a local model's window: models differ, and most use fewer. */
const PICTURE_TOKENS = 3000

/** The prompt in tokens, at about three characters a token (JSON's; prose has more), so the estimate errs high. */
function promptTokens(req: Pick<AiRequest, 'system' | 'messages'>): number {
  const pictures = req.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0)
  return Math.ceil((systemWithContext(req).length + req.messages.reduce((n, m) => n + m.content.length, 0)) / 3) + pictures * PICTURE_TOKENS
}

/**
 * The context window to ask Ollama for. Its default is a few thousand tokens
 * and it silently cuts the front off anything longer: the system prompt, and
 * the coach chat's training data with it. Room for the prompt and a reply
 * (4,096 tokens, or the purpose's replyTokens for a long JSON answer), in
 * powers of two so the model isn't reloaded for every size.
 */
export function contextWindow(req: Pick<AiRequest, 'system' | 'messages' | 'maxTokens' | 'replyTokens'>): number {
  const need = promptTokens(req) + (req.replyTokens ?? Math.min(req.maxTokens ?? 4096, 4096))
  let ctx = 8192
  while (ctx < need && ctx < 65_536) ctx *= 2
  return ctx
}

/**
 * The window, and the most the reply may run to: what the call asks for
 * (`fallback` when it doesn't say), but never more than the window has left
 * after the prompt. A reply that won't fit then stops, rather than Ollama
 * dropping the start of the prompt to make room for it.
 */
export function sizes(req: Pick<AiRequest, 'system' | 'messages' | 'maxTokens' | 'replyTokens'>, fallback: number): { num_ctx: number; num_predict: number } {
  const num_ctx = contextWindow(req)
  return { num_ctx, num_predict: Math.max(1024, Math.min(req.maxTokens ?? fallback, num_ctx - promptTokens(req))) }
}

export class OllamaProvider implements AiProvider {
  readonly id = 'ollama' as const
  private readonly host: string

  constructor(cfg: ProviderConfig) {
    this.host = cfg.baseUrl || OLLAMA_DEFAULT_HOST
  }

  private client(): Ollama {
    return new Ollama({ host: this.host })
  }

  async listModels(signal: AbortSignal): Promise<string[]> {
    const c = this.client()
    const res = await withAbort(c, signal, () => c.list())
    return res.models.map((m) => m.name).sort()
  }

  private messages(req: AiRequest) {
    return [{ role: 'system', content: systemWithContext(req) }, ...req.messages.map((m) => ({ role: m.role, content: m.content, ...(m.images?.length ? { images: m.images.map((p) => p.data) } : {}) }))]
  }

  /**
   * Tools go in the system prompt, to be called in a fenced block: Ollama's
   * own tool calling works with some models and fails with the rest, and
   * which is which can't be told ahead.
   */
  private withTools(req: AiRequest): AiRequest {
    return req.tools?.length ? { ...req, system: `${req.system}\n\n${textToolsPrompt(req.tools)}` } : req
  }

  async complete(req: AiRequest, opts: CallOpts): Promise<AiResult> {
    const c = this.client()
    const r = await withAbort(c, opts.signal, () =>
      c.chat({ model: opts.model, messages: this.messages(req), stream: false, options: sizes(req, 2048) }),
    )
    return { text: r.message.content, model: r.model, usage: { inputTokens: r.prompt_eval_count, outputTokens: r.eval_count } }
  }

  async stream(asked: AiRequest, opts: CallOpts, onDelta: (text: string) => void): Promise<AiResult> {
    const req = this.withTools(asked)
    const c = this.client()
    const it = await withAbort(c, opts.signal, () =>
      c.chat({ model: opts.model, messages: this.messages(req), stream: true, options: sizes(req, 4096) }),
    )
    const onAbort = () => it.abort()
    opts.signal.addEventListener('abort', onAbort, { once: true })
    const filter = req.tools?.length ? new ToolBlockFilter() : null
    const send = (t: string) => t && onDelta(t)
    let text = ''
    let cutOff = false
    try {
      for await (const part of it) {
        if (part.message?.content) {
          text += part.message.content
          send(filter ? filter.push(part.message.content) : part.message.content)
        }
        if (part.done) cutOff = part.done_reason === 'length'
      }
      if (filter) send(filter.flush())
    } catch (e) {
      if (opts.signal.aborted) throw new AiError('Cancelled', 'cancelled')
      throw mapError(e)
    } finally {
      opts.signal.removeEventListener('abort', onAbort)
    }
    const cut = cutOff ? { cutOff } : {}
    if (!req.tools?.length) return { text, model: opts.model, ...cut }
    const { text: said, calls } = extractToolCalls(text, req.tools)
    return { text: said, model: opts.model, ...(calls.length > 0 ? { toolCalls: calls } : {}), ...cut }
  }

  async structured(req: AiRequest, schema: z.ZodType, _name: string, opts: CallOpts) {
    const c = this.client()
    const r = await withAbort(c, opts.signal, () =>
      c.chat({ model: opts.model, messages: this.messages(req), stream: false, format: z.toJSONSchema(schema), options: { temperature: 0.4, ...sizes(req, 8192) } }),
    )
    let value: unknown
    try {
      value = JSON.parse(r.message.content)
    } catch {
      value = null
    }
    return { value, raw: r.message.content, model: r.model }
  }
}

async function withAbort<T>(c: Ollama, signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  if (signal.aborted) throw new AiError('Cancelled', 'cancelled')
  const onAbort = () => c.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await fn()
  } catch (e) {
    if (signal.aborted) throw new AiError('Cancelled or timed out', signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError' ? 'timeout' : 'cancelled')
    throw mapError(e)
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function mapError(e: unknown): Error {
  if (e instanceof AiError) return e
  const msg = e instanceof Error ? e.message : String(e)
  if (/ECONNREFUSED|fetch failed/i.test(msg)) return new AiError('Ollama is not running (start it, or check the host in Settings → AI)', 'network')
  if (/not found/i.test(msg)) return new AiError(`Ollama model not found: ${msg}`, 'provider')
  return new AiError(msg, 'provider')
}
