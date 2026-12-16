import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { AiError, type AiProviderId, type AiRequest, type AiResult } from '@core/ai/types'
import type { AiProvider, CallOpts } from './provider'
import { AiService, CUT_OFF, EMPTY_REPLY, type AiConfig, type AiConfigStore } from './service'

function memoryStore(init: Partial<AiConfig> = {}): AiConfigStore & { keys: Record<string, string | null> } {
  let cfg: AiConfig = { provider: 'anthropic', models: {}, ...init }
  const keys: Record<string, string | null> = { anthropic: 'sk-ant-test', openai: null }
  return {
    keys,
    getConfig: () => cfg,
    setConfig: (c) => {
      cfg = c
    },
    getKey: (p) => keys[p] ?? null,
    setKey: (p, k) => {
      keys[p] = k
    },
  }
}

class FakeProvider implements AiProvider {
  readonly id: AiProviderId = 'anthropic'
  calls: { req: AiRequest; opts: CallOpts }[] = []
  structuredOutputs: unknown[] = []
  failWith: Error | null = null
  hang = false
  /** What stream() ends with, in place of "Nice ride.". */
  streamEnd: AiResult | null = null
  async listModels() {
    return ['claude-opus-5-5']
  }
  private async maybeHang(opts: CallOpts) {
    if (!this.hang) return
    await new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new AiError('Cancelled', 'timeout'))))
  }
  async complete(req: AiRequest, opts: CallOpts) {
    this.calls.push({ req, opts })
    await this.maybeHang(opts)
    if (this.failWith) throw this.failWith
    return { text: 'Pedal, you coward.', model: opts.model }
  }
  async stream(req: AiRequest, opts: CallOpts, onDelta: (t: string) => void) {
    this.calls.push({ req, opts })
    for (const t of ['Nice ', 'ride.']) {
      if (opts.signal.aborted) throw new AiError('Cancelled', 'cancelled')
      onDelta(t)
      await new Promise((r) => setTimeout(r, 5))
    }
    return this.streamEnd ?? { text: 'Nice ride.', model: opts.model }
  }
  async structured(req: AiRequest, _schema: z.ZodType, _name: string, opts: CallOpts) {
    this.calls.push({ req, opts })
    if (this.failWith) throw this.failWith
    const v = this.structuredOutputs.shift()
    return { value: v, raw: JSON.stringify(v), model: opts.model }
  }
}

const input = { system: 'sys', messages: [{ role: 'user' as const, content: 'hi' }] }
const validWorkout = {
  name: 'Sweet spot 3x12',
  description: 'Hold steady.',
  tags: ['sweet-spot'],
  segments: [
    { kind: 'ramp', role: 'warmup', durationS: 600, from: 0.5, to: 0.7 },
    { kind: 'intervals', repeat: 3, onS: 720, onPower: 0.9, offS: 300, offPower: 0.55 },
    { kind: 'ramp', role: 'cooldown', durationS: 300, from: 0.6, to: 0.4 },
  ],
  cues: [],
}

describe('AiService', () => {
  it('defaults to Claude Opus 5.5 with low effort for live lines', async () => {
    const fake = new FakeProvider()
    const svc = new AiService(memoryStore(), () => fake)
    const res = await svc.complete('live-line', input)
    expect(res.text).toBe('Pedal, you coward.')
    expect(fake.calls[0]!.opts.model).toBe('claude-opus-5-5')
    expect(fake.calls[0]!.req.effort).toBe('low')
  })

  it('reports not-configured without a key or provider', async () => {
    const store = memoryStore({ provider: 'openai' })
    const svc = new AiService(store, () => new FakeProvider())
    await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'not-configured' })
    store.setConfig({ provider: null, models: {} })
    await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'not-configured' })
  })

  it('validates structured output and repairs once', async () => {
    const fake = new FakeProvider()
    fake.structuredOutputs = [{ name: 'x', segments: [] }, validWorkout]
    const svc = new AiService(memoryStore(), () => fake)
    const res = await svc.structured('workout', 'workout', input)
    expect(res.value.segments).toHaveLength(3)
    expect(fake.calls).toHaveLength(2)
    expect(fake.calls[1]!.req.messages.at(-1)!.content).toMatch(/did not match the required schema/)
  })

  it('gives up with a typed error after the repair also fails', async () => {
    const fake = new FakeProvider()
    fake.structuredOutputs = [{ nope: 1 }, { still: 'bad' }]
    const svc = new AiService(memoryStore(), () => fake)
    await expect(svc.structured('workout', 'workout', input)).rejects.toMatchObject({ code: 'invalid-output' })
  })

  it('times out a hanging provider (never blocks the ride)', async () => {
    const fake = new FakeProvider()
    fake.hang = true
    const svc = new AiService(memoryStore(), () => fake)
    const ctrl = new AbortController()
    const t0 = Date.now()
    setTimeout(() => ctrl.abort(), 50)
    await expect(svc.complete('debrief', input, ctrl.signal)).rejects.toBeInstanceOf(AiError)
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('streams deltas and cancels promptly', async () => {
    const fake = new FakeProvider()
    const svc = new AiService(memoryStore(), () => fake)
    const deltas: string[] = []
    const res = await svc.stream('debrief', input, (d) => deltas.push(d))
    expect(deltas.join('')).toBe('Nice ride.')
    expect(res.text).toBe('Nice ride.')
    const ctrl = new AbortController()
    const p = svc.stream('debrief', input, () => ctrl.abort(), ctrl.signal)
    const t0 = Date.now()
    await expect(p).rejects.toMatchObject({ code: 'cancelled' })
    expect(Date.now() - t0).toBeLessThan(100)
  })

  it('makes a stream that said nothing an error, never counted against the provider', async () => {
    const fake = new FakeProvider()
    const svc = new AiService(memoryStore(), () => fake)
    // thinking spent the whole budget: no words, no call
    fake.streamEnd = { text: '', model: 'm', cutOff: true }
    await expect(svc.stream('chat', input, () => {})).rejects.toMatchObject({ code: 'invalid-output', message: CUT_OFF })
    fake.streamEnd = { text: ' \n', model: 'm' }
    await expect(svc.stream('chat', input, () => {})).rejects.toMatchObject({ code: 'invalid-output', message: EMPTY_REPLY })
    // a call alone is a reply (a card), and a reply cut short keeps what it said
    fake.streamEnd = { text: '', model: 'm', toolCalls: [{ name: 'propose_changes', input: {} }] }
    await expect(svc.stream('chat', input, () => {})).resolves.toMatchObject({ toolCalls: [{ name: 'propose_changes' }] })
    fake.streamEnd = { text: 'Ride easy, then', model: 'm', cutOff: true }
    await expect(svc.stream('chat', input, () => {})).resolves.toMatchObject({ text: 'Ride easy, then', cutOff: true })
    // however many come back empty, the breaker stays shut: a mid-ride line still goes
    fake.streamEnd = { text: '', model: 'm' }
    for (let i = 0; i < 6; i++) await expect(svc.stream('chat', input, () => {})).rejects.toMatchObject({ code: 'invalid-output' })
    await expect(svc.complete('live-line', input)).resolves.toMatchObject({ text: 'Pedal, you coward.' })
  })

  it('opens the circuit breaker after repeated failures', async () => {
    const fake = new FakeProvider()
    fake.failWith = new AiError('boom', 'provider')
    let now = 0
    const svc = new AiService(memoryStore(), () => fake, () => now)
    for (let i = 0; i < 3; i++) {
      now += 30_000
      await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'provider' })
    }
    await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'circuit-open' })
    now += 6 * 60_000
    fake.failWith = null
    await expect(svc.complete('debrief', input)).resolves.toMatchObject({ text: 'Pedal, you coward.' })
  })

  it('keeps a plan import out of the breaker: its failures don’t pause in-ride lines, and an open breaker doesn’t stop it', async () => {
    const fake = new FakeProvider()
    fake.failWith = new AiError('boom', 'provider')
    let now = 0
    const svc = new AiService(memoryStore(), () => fake, () => now)
    for (let i = 0; i < 5; i++) await expect(svc.structured('plan-import', 'plan-import', input)).rejects.toMatchObject({ code: 'provider' })
    expect(svc.status().breakerOpen).toBe(false)
    fake.failWith = null
    now += 30_000
    await expect(svc.complete('live-line', input)).resolves.toMatchObject({ text: 'Pedal, you coward.' })
    // three in-ride failures open it; a plan import still goes to the provider
    fake.failWith = new AiError('boom', 'provider')
    for (let i = 0; i < 3; i++) await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'provider' })
    expect(svc.status().breakerOpen).toBe(true)
    fake.failWith = null
    fake.structuredOutputs = [{ planName: null, raceName: null, raceDate: null, startDate: null, countdown: null, items: [], skipped: [] }]
    await expect(svc.structured('plan-import', 'plan-import', input)).resolves.toMatchObject({ value: { items: [] } })
    await expect(svc.complete('debrief', input)).rejects.toMatchObject({ code: 'circuit-open' })
  })

  it('asks for more room for the reply only for the purposes with long answers', async () => {
    const fake = new FakeProvider()
    fake.structuredOutputs = [{ planName: null, raceName: null, raceDate: null, startDate: null, countdown: null, items: [], skipped: [] }]
    const svc = new AiService(memoryStore(), () => fake)
    await svc.structured('plan-import', 'plan-import', input)
    await svc.complete('debrief', input)
    expect(fake.calls.map((c) => c.req.replyTokens)).toEqual([12_288, undefined])
  })

  it('rate-limits live lines to one every 20 s', async () => {
    let now = 100_000
    const svc = new AiService(memoryStore(), () => new FakeProvider(), () => now)
    await svc.complete('live-line', input)
    await expect(svc.complete('live-line', input)).rejects.toMatchObject({ code: 'budget' })
    now += 21_000
    await expect(svc.complete('live-line', input)).resolves.toBeTruthy()
  })

  it('stores keys per provider and switches provider', () => {
    const store = memoryStore()
    const svc = new AiService(store, () => new FakeProvider())
    svc.configure({ provider: 'openai', apiKey: 'sk-proj-x', model: 'gpt-5' })
    expect(store.keys.openai).toBe('sk-proj-x')
    expect(svc.status()).toMatchObject({ provider: 'openai', configured: true, model: 'gpt-5' })
    svc.configure({ provider: 'ollama', model: 'llama3.3' })
    expect(svc.status()).toMatchObject({ provider: 'ollama', configured: true, model: 'llama3.3' })
  })

  it('configures Grok with its own key, and says which key is missing', async () => {
    const store = memoryStore({ provider: 'grok', models: { grok: 'grok-4.7' } })
    const svc = new AiService(store, () => new FakeProvider())
    expect(svc.status()).toMatchObject({ provider: 'grok', configured: false, keys: { grok: false } })
    await expect(svc.complete('ride-title', { system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'not-configured', message: expect.stringContaining('xAI') })
    svc.configure({ apiKey: 'xai-test-key' })
    expect(store.keys.grok).toBe('xai-test-key')
    expect(svc.status()).toMatchObject({ provider: 'grok', configured: true, model: 'grok-4.7', keys: { grok: true } })
  })
})

describe('AiService: AI set up for you by CrankHog', () => {
  it('needs no key and no model, and tells the provider what each call is for', async () => {
    const fake = new FakeProvider()
    const store = memoryStore({ provider: 'crankhog' })
    const svc = new AiService(store, () => fake)
    expect(svc.status()).toMatchObject({ provider: 'crankhog', configured: true, model: null })
    await svc.complete('ride-title', { system: 'S', messages: [{ role: 'user', content: 'x' }] })
    expect(fake.calls[0]!.req.purpose).toBe('ride-title')
    expect(fake.calls[0]!.opts.model).toBe('crankhog')
  })

  it('keeps no key for it', () => {
    const store = memoryStore({ provider: null })
    const svc = new AiService(store, () => new FakeProvider())
    svc.configure({ provider: 'crankhog', apiKey: 'sk-should-not-be-kept' })
    expect(store.keys.crankhog).toBeUndefined()
  })

  it('never trips the breaker on the month’s allowance', async () => {
    const fake = new FakeProvider()
    fake.failWith = new AiError('That’s this month’s AI.', 'budget')
    const svc = new AiService(memoryStore({ provider: 'crankhog' }), () => fake)
    for (let i = 0; i < 4; i++) await svc.complete('ride-title', { system: 'S', messages: [{ role: 'user', content: 'x' }] }).catch(() => undefined)
    expect(svc.status().breakerOpen).toBe(false)
  })
})
