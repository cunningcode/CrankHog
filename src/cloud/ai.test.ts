import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { AiAccountApi, AiAccountError, readEvents, type AiCall } from './ai'

/** supabase-js's functions client, answering each invoke from `reply`. */
function api(reply: (body: Record<string, unknown>, opts: { signal?: AbortSignal }) => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>) {
  const invoke = vi.fn(async (_name: string, opts: { body: Record<string, unknown>; signal?: AbortSignal }) => reply(opts.body, opts))
  const client = { functions: { invoke } } as unknown as SupabaseClient
  return { ai: new AiAccountApi(client), invoke }
}

const stream = (text: string | string[]) => {
  const parts = Array.isArray(text) ? text : [text]
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of parts) c.enqueue(new TextEncoder().encode(p))
        c.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

/** What supabase-js hands back for a non-2xx answer from the function. */
const refused = (status: number, body: unknown) => ({ data: null, error: new FunctionsHttpError(Response.json(body, { status })) })

const call: AiCall = { provider: 'anthropic', purpose: 'chat', stream: true, system: 'sys', messages: [{ role: 'user', content: 'hi' }], maxTokens: 32_000, effort: 'medium', timeoutMs: 300_000 }

describe('AiAccountApi', () => {
  it('reads the status, and never more than whether a key is there', async () => {
    const { ai, invoke } = api(() => ({ data: { provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false }, used: 4, cap: 300 }, error: null }))
    expect(await ai.status()).toEqual({ provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false, grok: false }, daily: { used: 4, cap: 300 }, hosted: null })
    expect(invoke).toHaveBeenCalledWith('ai', { body: { op: 'status' }, timeout: 15_000 })
  })

  it('reads AI set up by CrankHog: the plan and the month’s use, never anything it doesn’t know', async () => {
    const hosted = { active: true, status: 'active', plan: 'plus', cycle: 'year', extra: 0.5, periodEnd: '2027-01-16T00:00:00Z', endsAt: null, used: 0.62, small: false, paused: false, customer: 'ctm_x' }
    const { ai } = api(() => ({ data: { provider: 'crankhog', configured: true, model: null, keys: {}, hosted }, error: null }))
    const s = await ai.status()
    expect(s.provider).toBe('crankhog')
    expect(s.hosted).toEqual({ active: true, status: 'active', plan: 'plus', cycle: 'year', extra: 0.5, periodEnd: '2027-01-16T00:00:00Z', endsAt: null, used: 0.62, small: false, paused: false })
  })

  it('sends a key once, with this install’s id', async () => {
    const { ai, invoke } = api(() => ({ data: { provider: 'openai', configured: true, model: 'gpt-5.5', keys: { openai: true } }, error: null }))
    const s = await ai.configure({ provider: 'openai', apiKey: 'sk-key-12345' }, 'device-1')
    expect(s).toMatchObject({ provider: 'openai', configured: true, daily: null })
    expect(invoke).toHaveBeenCalledWith('ai', { body: { op: 'configure', provider: 'openai', apiKey: 'sk-key-12345', deviceId: 'device-1' }, timeout: 15_000 })
  })

  it('reads a call’s reply as it comes, and the coach’s calls at the end', async () => {
    const { ai, invoke } = api(() => ({
      data: stream(['event: delta\ndata: {"t":"Ni', 'ce "}\n\n: ping\n\nevent: delta\r\ndata: {"t":"ride."}\r\n\r\n', 'event: end\ndata: {"text":"Nice ride.","model":"claude-opus-5-5","toolCalls":[{"name":"propose_changes","input":{"a":1}}],"cutOff":true}\n\n']),
      error: null,
    }))
    const deltas: string[] = []
    const r = await ai.call(call, { onDelta: (t) => deltas.push(t) })
    expect(deltas).toEqual(['Nice ', 'ride.'])
    expect(r).toEqual({ text: 'Nice ride.', model: 'claude-opus-5-5', toolCalls: [{ name: 'propose_changes', input: { a: 1 } }], cutOff: true })
    expect(invoke.mock.calls[0]![1].body).toEqual({ op: 'call', ...call })
  })

  it('throws the provider’s refusal with its code', async () => {
    const { ai } = api(() => ({ data: stream('event: error\ndata: {"message":"Anthropic rejected the API key","code":"auth"}\n\n'), error: null }))
    await expect(ai.call(call)).rejects.toMatchObject({ name: 'AiAccountError', code: 'auth', message: 'Anthropic rejected the API key' })
  })

  it('says a reply that broke off broke off', async () => {
    const { ai } = api(() => ({ data: stream('event: delta\ndata: {"t":"Half"}\n\n'), error: null }))
    await expect(ai.call(call)).rejects.toMatchObject({ code: 'network', message: expect.stringContaining('broke off') })
  })

  it('reads the server’s refusals: another provider now, signed out, the day’s allowance, no answer', async () => {
    const changed = await api(() => refused(409, { message: 'Your AI provider changed. Ask again.', code: 'provider-changed' }))
      .ai.call(call)
      .catch((e: unknown) => e)
    expect(changed).toBeInstanceOf(AiAccountError)
    expect(changed).toMatchObject({ changed: true, code: 'not-configured', status: 409 })
    await expect(api(() => refused(401, { message: 'Sign in to CrankHog first', code: 'signed-out' })).ai.call(call)).rejects.toMatchObject({ code: 'not-configured', message: expect.stringContaining('Sign in again') })
    await expect(api(() => refused(429, { message: 'That’s today’s 300 AI requests', code: 'budget' })).ai.call(call)).rejects.toMatchObject({ code: 'budget', message: 'That’s today’s 300 AI requests.' })
    await expect(api(() => ({ data: null, error: new Error('fetch failed') })).ai.call(call)).rejects.toMatchObject({ code: 'network', status: 0 })
  })

  it('stops reading when the call is cancelled', async () => {
    const ctrl = new AbortController()
    const { ai } = api(() => ({
      data: new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('event: delta\ndata: {"t":"Once"}\n\n'))
            // never closes: the provider's still thinking
          },
        }),
      ),
      error: null,
    }))
    const deltas: string[] = []
    const p = ai.call(call, { signal: ctrl.signal, onDelta: (t) => (deltas.push(t), ctrl.abort()) })
    await expect(p).rejects.toMatchObject({ code: 'cancelled' })
    expect(deltas).toEqual(['Once'])
  })
})

describe('readEvents', () => {
  it('lets go of a stream at once when cancelled before it starts', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    await expect(readEvents(body, () => undefined, ctrl.signal)).rejects.toThrow('aborted')
    expect(cancel).toHaveBeenCalled()
  })

  it('reads events split anywhere, with comments and either line ending', async () => {
    const got: [string, string][] = []
    await readEvents(stream([': hi\n\nevent: a\nda', 'ta: 1\n\ndata: x\r\ndata: y\r\n\r\nevent: b\ndata: last']).body!, (e, d) => got.push([e, d]))
    expect(got).toEqual([
      ['a', '1'],
      ['message', 'x\ny'],
      ['b', 'last'],
    ])
  })
})
