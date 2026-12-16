import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { AiAccountApi, AiCall } from '@cloud/ai'
import { COACH_TOOLS } from '@core/ai/coach-tools'
import { AiError } from '@core/ai/types'
import { HostedProvider, SIGN_IN_FOR_HOSTED } from './hosted'

const opts = { model: 'crankhog', signal: new AbortController().signal, timeoutMs: 60_000 }

function account(reply: (c: AiCall) => { text: string; model: string }) {
  const calls: { call: AiCall; o: { signal?: AbortSignal; onDelta?: (t: string) => void } }[] = []
  const api = { call: vi.fn(async (call: AiCall, o = {}) => (calls.push({ call, o }), reply(call))) } as unknown as AiAccountApi
  return { api, calls }
}

describe('AI set up for you, from the Mac', () => {
  it('goes through the account as the web’s calls do: its purpose, context, messages and the coach’s tools', async () => {
    const { api, calls } = account(() => ({ text: 'Rest.', model: 'claude-sonnet-5-5' }))
    const p = new HostedProvider(() => api)
    const deltas: string[] = []
    await p.stream({ purpose: 'chat', system: 'SYS', context: 'CTX', messages: [{ role: 'user', content: 'Tired?' }], maxTokens: 32_000, effort: 'medium', tools: COACH_TOOLS }, opts, (t) => deltas.push(t))
    const c = calls[0]!.call
    expect(c).toMatchObject({ provider: 'crankhog', purpose: 'chat', stream: true, system: 'SYS', context: 'CTX', messages: [{ role: 'user', content: 'Tired?' }], maxTokens: 32_000, effort: 'medium', timeoutMs: 60_000 })
    expect(c.tools?.map((t) => t.name)).toEqual(COACH_TOOLS.map((t) => t.name))
    expect(typeof calls[0]!.o.onDelta).toBe('function')
  })

  it('asks for Claude’s schema and reads the JSON back for the service to check', async () => {
    const { api, calls } = account(() => ({ text: '{"a":1}', model: 'claude-sonnet-5-5' }))
    const r = await new HostedProvider(() => api).structured({ purpose: 'workout', system: 'S', messages: [{ role: 'user', content: 'x' }] }, z.object({ a: z.number() }), 'generated_workout', opts)
    expect(r).toEqual({ value: { a: 1 }, raw: '{"a":1}', model: 'claude-sonnet-5-5' })
    expect(calls[0]!.call.format).toMatchObject({ name: 'generated_workout', anthropic: { type: 'json_schema' } })
  })

  it('needs the rider signed in, and a purpose to cost the call by', async () => {
    await expect(new HostedProvider(() => null).complete({ purpose: 'ride-title', system: 'S', messages: [] }, opts)).rejects.toThrow(SIGN_IN_FOR_HOSTED)
    const { api } = account(() => ({ text: '', model: '' }))
    await expect(new HostedProvider(() => api).complete({ system: 'S', messages: [] }, opts)).rejects.toBeInstanceOf(AiError)
    expect(await new HostedProvider(() => api).listModels()).toEqual([])
  })

  it('says a call that ran out of time timed out, and one the rider stopped was cancelled', async () => {
    const hang = { call: vi.fn((_c: AiCall, o: { signal?: AbortSignal }) => new Promise((_, reject) => o.signal!.addEventListener('abort', () => reject(new AiError('Cancelled', 'cancelled'))))) } as unknown as AiAccountApi
    const p = new HostedProvider(() => hang)
    const timeout = AbortSignal.timeout(5)
    await expect(p.complete({ purpose: 'ride-title', system: 'S', messages: [] }, { ...opts, signal: timeout })).rejects.toMatchObject({ code: 'timeout' })
    const stop = new AbortController()
    const going = p.complete({ purpose: 'ride-title', system: 'S', messages: [] }, { ...opts, signal: stop.signal })
    stop.abort()
    await expect(going).rejects.toMatchObject({ code: 'cancelled' })
  })
})
