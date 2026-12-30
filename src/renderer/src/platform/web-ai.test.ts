import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiAccountError, type AiAccountApi, type AiAccountStatus, type AiCall, type KeptReply } from '@cloud/ai'
import { CUT_OFF, EMPTY_REPLY, PURPOSE_SYSTEM } from '@core/ai/purposes'
import type { AiResult } from '@core/ai/types'
import type { EventChannel, EventMap } from '@shared/ipc/contract'
import { ASKS, HOSTED_NOT_SET, NO_CLOUD, OLLAMA_HERE, SIGNED_OUT, notAllowed, webAiHandlers } from './web-ai'
import { aiConsentFor, setAiConsentAccount, setAiConsentGate } from './ai-consent'

const ready = (over: Partial<AiAccountStatus> = {}): AiAccountStatus => ({
  provider: 'anthropic',
  configured: true,
  model: 'claude-opus-5-5',
  keys: { anthropic: true, openai: false, grok: false },
  daily: { used: 2, cap: 300 },
  hosted: null,
  ...over,
})

/** CrankHog's AI server as the page sees it: `reply` answers each call, every call kept. */
function server(opts: { status?: () => AiAccountStatus; kept?: (id: string) => Promise<KeptReply>; reply?: (c: AiCall, n: number, o: { signal?: AbortSignal; onDelta?: (t: string) => void }) => AiResult | Promise<AiResult> } = {}) {
  const calls: AiCall[] = []
  const api = {
    status: vi.fn(async () => (opts.status ?? ready)()),
    configure: vi.fn(async () => ready()),
    models: vi.fn(async () => ({ models: ['claude-opus-5-5'] })),
    call: vi.fn(async (c: AiCall, o: { signal?: AbortSignal; onDelta?: (t: string) => void } = {}) => {
      calls.push(c)
      return (opts.reply ?? (() => ({ text: ' Hill grind ', model: 'claude-opus-5-5' })))(c, calls.length - 1, o)
    }),
  }
  const more = { reply: vi.fn(opts.kept ?? (async (): Promise<KeptReply> => ({ state: 'none' }))), drop: vi.fn(async () => undefined) }
  Object.assign(api, more)
  return { ...more, api: api as unknown as AiAccountApi & typeof api, calls }
}

function shim(api: AiAccountApi | null, opts: { signedIn?: boolean; consent?: (p: string, ask: boolean) => Promise<boolean>; now?: () => number } = {}) {
  const fired: { event: EventChannel; payload: unknown }[] = []
  const fire = <E extends EventChannel>(event: E, payload: EventMap[E]) => void fired.push({ event, payload })
  let signedIn = opts.signedIn ?? true
  const consent = vi.fn(opts.consent ?? (async () => true))
  const ai = webAiHandlers({ api: () => api, signedIn: () => signedIn, account: () => (signedIn ? 'user-ray' : null), deviceId: () => 'device-1', fire, consent, pause: async () => undefined, ...(opts.now ? { now: opts.now } : {}) })
  return {
    h: ai.handlers,
    fired,
    consent,
    signOut: () => {
      signedIn = false
      ai.signedInChanged()
    },
  }
}

const endOf = async (fired: { event: EventChannel; payload: unknown }[]) => {
  await vi.waitFor(() => expect(fired.some((f) => f.event === 'ai.stream.end')).toBe(true))
  return fired.find((f) => f.event === 'ai.stream.end')!.payload
}

describe('AI in the web and iPhone apps: before anything goes', () => {
  it('needs a CrankHog account, and says so', async () => {
    const { h } = shim(server().api, { signedIn: false })
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toEqual({ ok: false, error: SIGNED_OUT, code: 'not-configured' })
    expect(await h['ai.status']({})).toEqual({ provider: null, configured: false, model: null, keys: { anthropic: false, openai: false, grok: false }, breakerOpen: false })
    expect(await shim(null).h['ai.structured']({ purpose: 'ride-title', input: 'x' })).toEqual({ ok: false, error: NO_CLOUD, code: 'not-configured' })
  })

  it('sends nothing until the rider allows the provider their account names, and says consent is what’s missing', async () => {
    const { api, calls } = server()
    const { h, consent } = shim(api, { consent: async () => false })
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toEqual({ ok: false, error: notAllowed('anthropic'), code: 'consent' })
    expect(consent).toHaveBeenCalledWith('anthropic', false)
    expect(calls).toEqual([])
  })

  it('asks only for what the rider started: what the app does by itself just looks the answer up', async () => {
    const { api } = server({ reply: () => ({ text: '{"title":"Hill grind","description":"Up."}', model: 'm' }) })
    const { h, consent, fired } = shim(api)
    // by itself: a crew race take, a shout-out, a ride's quip pack, the Fitness overview
    await h['ai.structured']({ purpose: 'race-odds', input: 'x' })
    await h['ai.complete']({ purpose: 'shout-out', input: 'x' })
    await h['ai.structured']({ purpose: 'quip-pack', input: 'x' })
    h['ai.stream.start']({ streamId: 'stream-fit', purpose: 'fitness-summary', messages: [{ role: 'user', content: 'x' }] })
    await endOf(fired)
    expect(consent.mock.calls.every((c) => c[1] === false)).toBe(true)
    consent.mockClear()
    // the rider's own: the chat, a debrief, a plan's document, and a caller that says so (a coach's lines, Settings' Test)
    await h['ai.structured']({ purpose: 'plan-import', input: 'x' })
    await h['ai.structured']({ purpose: 'quip-pack', input: 'x', ask: true })
    await h['ai.complete']({ purpose: 'ride-title', input: 'x', ask: true })
    // (a structured answer that needs its repair turn checks again: still the rider's own call)
    expect(consent.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(consent.mock.calls.every((c) => c[1] === true)).toBe(true)
    expect([...ASKS].sort()).toEqual(['chat', 'debrief', 'gym-entry', 'plan-import', 'plan-outline', 'plan-weeks', 'race-info', 'session-workout', 'training-plan', 'workout'])
  })

  it('makes the call once allowed, as the Mac would: the purpose’s prompt, the reply trimmed', async () => {
    const { api, calls } = server()
    const { h } = shim(api)
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'A hilly ride' })).toEqual({ ok: true, text: 'Hill grind', model: 'claude-opus-5-5' })
    expect(calls[0]).toMatchObject({ provider: 'anthropic', purpose: 'ride-title', stream: false, system: PURPOSE_SYSTEM['ride-title'], messages: [{ role: 'user', content: 'A hilly ride' }] })
  })

  it('asks about the new provider when the account names another one (changed on the Mac), and sends there only then', async () => {
    let status = ready()
    const { api, calls } = server({
      status: () => status,
      reply: (c, n) => {
        if (n === 0) {
          status = ready({ provider: 'openai', keys: { anthropic: true, openai: true, grok: false }, model: 'gpt-5.5' })
          throw new AiAccountError('Your AI provider changed.', 'not-configured', 409, true)
        }
        return { text: `from ${c.provider}`, model: 'gpt-5.5' }
      },
    })
    const { h, consent } = shim(api)
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toEqual({ ok: true, text: 'from openai', model: 'gpt-5.5' })
    expect(consent.mock.calls.map((c) => c[0])).toEqual(['anthropic', 'openai'])
    expect(calls.map((c) => c.provider)).toEqual(['anthropic', 'openai'])
  })

  it('says what’s missing: AI off, Ollama (the Mac’s), no key', async () => {
    const off = shim(server({ status: () => ready({ provider: null, configured: false, model: null }) }).api)
    expect(await off.h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ ok: false, error: 'AI is turned off. Pick a provider in Settings → AI.' })
    const ollama = shim(server({ status: () => ready({ provider: 'ollama', configured: false, keys: { anthropic: false, openai: false, grok: false } }) }).api)
    expect(await ollama.h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ ok: false, error: OLLAMA_HERE })
    expect(await ollama.h['ai.models']({ provider: 'ollama' })).toEqual({ models: [], error: OLLAMA_HERE })
    const noKey = shim(server({ status: () => ready({ configured: false, keys: { anthropic: false, openai: false, grok: false } }) }).api)
    expect(await noKey.h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ ok: false, error: 'Add your Anthropic API key in Settings → AI' })
  })
})

describe('AI in the web and iPhone apps: settings', () => {
  it('sends a typed key and model to the account, never Ollama or its host', async () => {
    const { api } = server()
    const { h } = shim(api)
    expect(await h['ai.configure']({ provider: 'openai', apiKey: 'sk-key-123456', model: 'gpt-5.5' })).toMatchObject({ provider: 'anthropic', daily: { used: 2, cap: 300 } })
    expect(api.configure).toHaveBeenCalledWith({ provider: 'openai', apiKey: 'sk-key-123456', model: 'gpt-5.5' }, 'device-1')
    await h['ai.configure']({ provider: 'ollama', ollamaHost: 'http://127.0.0.1:11434' })
    expect(api.configure).toHaveBeenCalledTimes(1)
  })

  it('forgets what it knew of one account’s AI when another signs in', async () => {
    const { api } = server()
    const s = shim(api)
    await s.h['ai.status']({})
    await s.h['ai.status']({})
    expect(api.status).toHaveBeenCalledTimes(1)
    s.signOut()
    expect(await s.h['ai.status']({})).toMatchObject({ provider: null })
  })
})

describe('AI in the web and iPhone apps: structured answers', () => {
  it('gives the model one chance to put a wrong answer right, as the Mac does', async () => {
    const { api, calls } = server({ reply: (_c, n) => ({ text: n === 0 ? '{"nope":1}' : '{"title":"Hill grind","description":"Up and over."}', model: 'claude-opus-5-5' }) })
    const { h } = shim(api)
    expect(await h['ai.structured']({ purpose: 'ride-title', input: 'A hilly ride' })).toEqual({ ok: true, value: { title: 'Hill grind', description: 'Up and over.' }, model: 'claude-opus-5-5' })
    expect(calls).toHaveLength(2)
    expect(calls[0]!.format).toMatchObject({ name: 'ride_title' })
    expect(calls[1]!.messages).toEqual([
      { role: 'user', content: 'A hilly ride' },
      { role: 'assistant', content: '{"nope":1}' },
      { role: 'user', content: expect.stringContaining('That JSON did not match the required schema') },
    ])
  })

  it('reads a strict answer’s nulls as fields left out, so OpenAI’s and Grok’s workouts check out', async () => {
    const workout = {
      name: 'Tempo builder',
      description: 'Steady then over-unders.',
      tags: ['tempo'],
      segments: [
        { kind: 'steady', durationS: 600, power: 0.6, cadence: null, label: null },
        { kind: 'intervals', repeat: 3, onS: 120, onPower: 1.05, offS: 60, offPower: 0.5, onCadence: 95, label: null },
      ],
      cues: [],
    }
    const status = () => ready({ provider: 'openai', keys: { anthropic: false, openai: true, grok: false }, model: 'gpt-5.5' })
    const { api, calls } = server({ status, reply: () => ({ text: JSON.stringify(workout), model: 'gpt-5.5' }) })
    const r = await shim(api).h['ai.structured']({ purpose: 'workout', input: 'Tempo, please' })
    expect(r).toMatchObject({ ok: true, model: 'gpt-5.5' })
    const segments = (r as { value: { segments: Record<string, unknown>[] } }).value.segments
    expect(segments[0]).toEqual({ kind: 'steady', durationS: 600, power: 0.6 })
    expect(segments[1]).toMatchObject({ onCadence: 95 })
    expect(segments[1]).not.toHaveProperty('label')
    expect(calls).toHaveLength(1)
  })

  it('gives up after the second wrong answer', async () => {
    const { h } = shim(server({ reply: () => ({ text: 'not json', model: 'm' }) }).api)
    expect(await h['ai.structured']({ purpose: 'ride-title', input: 'x' })).toEqual({ ok: false, error: 'The AI returned output that did not match the expected format', code: 'invalid-output' })
  })
})

describe('AI in the web and iPhone apps: streams', () => {
  it('fires the text as it comes and the coach’s calls at the end, as main does', async () => {
    const { api, calls } = server({
      reply: (_c, _n, o) => {
        o.onDelta?.('Nice ')
        o.onDelta?.('week.')
        return { text: 'Nice week.', model: 'claude-opus-5-5', toolCalls: [{ name: 'propose_changes', input: { a: 1 } }] }
      },
    })
    const { h, fired } = shim(api)
    expect(h['ai.stream.start']({ streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'How was my week?' }] })).toEqual({ ok: true })
    expect(await endOf(fired)).toEqual({ streamId: 'stream-1', text: 'Nice week.', error: null, code: null, model: 'claude-opus-5-5', toolCalls: [{ name: 'propose_changes', input: { a: 1 } }] })
    expect(fired.filter((f) => f.event === 'ai.stream.delta').map((f) => f.payload)).toEqual([
      { streamId: 'stream-1', text: 'Nice ' },
      { streamId: 'stream-1', text: 'week.' },
    ])
    expect(calls[0]).toMatchObject({ stream: true, purpose: 'chat' })
    expect(calls[0]!.tools?.length).toBeGreaterThan(0)
  })

  it('says an empty reply is empty, and one cut off before a word was cut off', async () => {
    const empty = shim(server({ reply: () => ({ text: ' ', model: 'm' }) }).api)
    empty.h['ai.stream.start']({ streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'x' }] })
    expect(await endOf(empty.fired)).toMatchObject({ text: null, error: EMPTY_REPLY, code: 'invalid-output' })
    const cut = shim(server({ reply: () => ({ text: '', model: 'm', cutOff: true }) }).api)
    cut.h['ai.stream.start']({ streamId: 'stream-2', purpose: 'chat', messages: [{ role: 'user', content: 'x' }] })
    expect(await endOf(cut.fired)).toMatchObject({ error: CUT_OFF })
  })

  it('cancels a stream the rider stops', async () => {
    let seen: AbortSignal | undefined
    const { api } = server({
      reply: (_c, _n, o) =>
        new Promise((_, reject) => {
          seen = o.signal
          o.signal!.addEventListener('abort', () => reject(new AiAccountError('Cancelled', 'cancelled', 0)))
        }),
    })
    const { h, fired } = shim(api)
    h['ai.stream.start']({ streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'x' }] })
    await vi.waitFor(() => expect(seen).toBeDefined())
    h['ai.stream.cancel']({ streamId: 'stream-1' })
    expect(await endOf(fired)).toMatchObject({ code: 'cancelled' })
  })
})

describe('AI in the web and iPhone apps: a failing provider', () => {
  it('pauses in-ride calls after three failures, but never the plan reads the rider watches', async () => {
    let t = 1_000_000
    const { api, calls } = server({
      reply: () => {
        throw new AiAccountError('Anthropic error 500: boom', 'provider', 200)
      },
    })
    const { h } = shim(api, { now: () => t })
    for (let i = 0; i < 3; i++) expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ ok: false, code: 'provider' })
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ ok: false, code: 'circuit-open' })
    expect((await h['ai.status']({})).breakerOpen).toBe(true)
    expect(calls).toHaveLength(3)
    expect(await h['ai.structured']({ purpose: 'plan-import', input: 'x' })).toMatchObject({ code: 'provider' })
    expect(calls).toHaveLength(4)
    t += 5 * 60_000
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ code: 'provider' })
  })

  it('never counts the day’s allowance running out as the provider failing', async () => {
    const { h } = shim(
      server({
        reply: () => {
          throw new AiAccountError('That’s today’s 300 AI requests.', 'budget', 429)
        },
      }).api,
    )
    for (let i = 0; i < 5; i++) expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x' })).toMatchObject({ code: 'budget' })
    expect((await h['ai.status']({})).breakerOpen).toBe(false)
  })

  it('never counts a refusal of consent as a failure', async () => {
    const { h } = shim(server().api, { consent: async () => false })
    for (let i = 0; i < 5; i++) await h['ai.complete']({ purpose: 'ride-title', input: 'x' })
    expect((await h['ai.status']({})).breakerOpen).toBe(false)
  })
})

describe('AI in the web and iPhone apps: in-ride lines and time limits', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps in-ride lines to one at a time, at most one every 20 s, as the Mac does', async () => {
    let t = 1_000_000
    let release: (r: AiResult) => void = () => undefined
    const { api } = server({ reply: () => new Promise<AiResult>((r) => (release = r)) })
    const { h } = shim(api, { now: () => t })
    const first = h['ai.complete']({ purpose: 'live-line', input: 'x' })
    await vi.waitFor(() => expect(api.call).toHaveBeenCalledTimes(1))
    expect(await h['ai.complete']({ purpose: 'live-line', input: 'x' })).toEqual({ ok: false, error: 'A live line is already being generated', code: 'budget' })
    release({ text: 'Go!', model: 'm' })
    expect(await first).toMatchObject({ ok: true, text: 'Go!' })
    t += 10_000
    expect(await h['ai.complete']({ purpose: 'live-line', input: 'x' })).toEqual({ ok: false, error: 'Too soon for another live line', code: 'budget' })
    t += 10_000
    release = () => undefined
    const third = h['ai.complete']({ purpose: 'live-line', input: 'x' })
    await vi.waitFor(() => expect(api.call).toHaveBeenCalledTimes(2))
    release({ text: 'Again', model: 'm' })
    expect(await third).toMatchObject({ ok: true })
  })

  it('lets go of a server that never answers, past the purpose’s own time and a margin', async () => {
    vi.useFakeTimers()
    const { api } = server({ reply: (_c, _n, o) => new Promise((_, reject) => o.signal!.addEventListener('abort', () => reject(new AiAccountError('Cancelled', 'cancelled', 0)))) })
    const { h } = shim(api)
    const r = h['ai.complete']({ purpose: 'ride-title', input: 'x' })
    // ride-title waits 20 s, and the page 30 s more
    await vi.advanceTimersByTimeAsync(49_000)
    expect(api.call).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await r).toEqual({ ok: false, error: 'The AI provider timed out', code: 'timeout' })
  })

  it('gives the call to a changed provider its own time, so waiting on the question never times it out', async () => {
    vi.useFakeTimers()
    let status = ready()
    const { api } = server({
      status: () => status,
      reply: (c, n) =>
        new Promise<AiResult>((resolve, reject) =>
          setTimeout(() => {
            if (n === 0) {
              status = ready({ provider: 'openai', keys: { anthropic: true, openai: true, grok: false }, model: 'gpt-5.5' })
              reject(new AiAccountError('Your AI provider changed.', 'not-configured', 409, true))
            } else resolve({ text: `from ${c.provider}`, model: 'gpt-5.5' })
          }, 40_000),
        ),
    })
    const { h } = shim(api)
    const r = h['ai.complete']({ purpose: 'ride-title', input: 'x' })
    await vi.advanceTimersByTimeAsync(81_000)
    expect(await r).toEqual({ ok: true, text: 'from openai', model: 'gpt-5.5' })
  })
})

describe('the consent gate', () => {
  afterEach(() => setAiConsentAccount(() => null))

  it('is a no until the app puts the question up and someone’s signed in, then asks once for two calls at once', async () => {
    let answer: (yes: boolean) => void = () => undefined
    const ask = vi.fn((_p: string, _account: string) => new Promise<boolean>((r) => (answer = r)))
    const allowed = vi.fn(async (_p: string, _account: string) => false)
    expect(await aiConsentFor('anthropic', { ask: true })).toBe(false)
    const off = setAiConsentGate({ allowed, ask })
    expect(await aiConsentFor('anthropic', { ask: true })).toBe(false)
    setAiConsentAccount(() => 'user-ray')
    const a = aiConsentFor('anthropic', { ask: true })
    const b = aiConsentFor('anthropic', { ask: true })
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    expect(ask).toHaveBeenCalledWith('anthropic', 'user-ray')
    answer(true)
    expect(await Promise.all([a, b])).toEqual([true, true])
    expect(allowed).toHaveBeenCalledWith('anthropic', 'user-ray')
    off()
    expect(await aiConsentFor('anthropic', { ask: true })).toBe(false)
  })

  it('never asks for what the app does by itself', async () => {
    const ask = vi.fn(async () => true)
    const off = setAiConsentGate({ allowed: async () => false, ask })
    setAiConsentAccount(() => 'user-ray')
    expect(await aiConsentFor('anthropic', { ask: false })).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    off()
  })
})

describe('AI in the web and iPhone apps: set up for you by CrankHog', () => {
  const hosted = { active: true, status: 'active', plan: 'standard', cycle: 'month', extra: 0, periodEnd: '2027-01-16T00:00:00Z', endsAt: null, used: 0.2, small: false, paused: false }
  const onHosted = () => ready({ provider: 'crankhog', model: null, keys: { anthropic: false, openai: false, grok: false }, hosted })

  it('calls with no key and no model of the rider’s, once they allow their data to go to Anthropic through CrankHog', async () => {
    const s = server({ status: onHosted })
    const { h, consent } = shim(s.api)
    const r = await h['ai.complete']({ purpose: 'ride-title', input: 'x', ask: true })
    expect(r).toMatchObject({ ok: true })
    expect(consent).toHaveBeenCalledWith('crankhog', true)
    expect(s.calls[0]).toMatchObject({ provider: 'crankhog', purpose: 'ride-title' })
  })

  it('sends nothing without that say-so, naming Anthropic', async () => {
    const s = server({ status: onHosted })
    const { h } = shim(s.api, { consent: async () => false })
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x', ask: true })).toEqual({ ok: false, error: notAllowed('crankhog'), code: 'consent' })
    expect(notAllowed('crankhog')).toMatch(/Anthropic/)
    expect(s.calls).toEqual([])
  })

  it('asks Claude’s schema for a structured answer, and lists no models: CrankHog picks', async () => {
    const s = server({ status: onHosted, reply: () => ({ text: JSON.stringify({ name: 'Hills', description: 'Climb', intervals: [{ kind: 'steady', durationSec: 600, power: 0.6 }] }), model: 'claude-sonnet-5-5' }) })
    const { h } = shim(s.api)
    await h['ai.structured']({ purpose: 'workout', input: 'hills', ask: true })
    expect(s.calls[0]!.format?.anthropic).toBeDefined()
    expect(await h['ai.models']({ provider: 'crankhog' })).toEqual({ models: [] })
  })

  it('says how much of the month’s AI is used, and reads it afresh when asked', async () => {
    const s = server({ status: onHosted })
    const { h } = shim(s.api)
    expect((await h['ai.status']({})).hosted).toEqual(hosted)
    await h['ai.status']({})
    expect(s.api.status).toHaveBeenCalledTimes(1)
    await h['ai.status']({ fresh: true })
    expect(s.api.status).toHaveBeenCalledTimes(2)
  })

  it('sends the coach chat’s context apart from its messages', async () => {
    const s = server({ status: onHosted, reply: () => ({ text: 'Rest.', model: 'claude-sonnet-5-5' }) })
    const { h, fired } = shim(s.api)
    h['ai.stream.start']({ streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'Tired?' }], context: 'CTX' })
    await endOf(fired)
    expect(s.calls[0]).toMatchObject({ provider: 'crankhog', context: 'CTX', messages: [{ role: 'user', content: 'Tired?' }] })
  })

  it('puts no consent question for CrankHog’s AI to a rider without a plan, and says what to do', async () => {
    const s2 = server({ status: () => ready({ provider: 'crankhog', model: null, keys: { anthropic: false, openai: false, grok: false }, hosted: { ...hosted, active: false, status: 'canceled' } }) })
    const { h, consent } = shim(s2.api)
    expect(await h['ai.complete']({ purpose: 'ride-title', input: 'x', ask: true })).toEqual({ ok: false, error: HOSTED_NOT_SET, code: 'not-configured' })
    expect(consent).not.toHaveBeenCalled()
    expect(s2.calls).toEqual([])
    expect(HOSTED_NOT_SET).not.toMatch(/\$|buy|subscribe|Paddle/i)
  })
})

describe('a coach reply the page lost sight of', () => {
  const broke = () => new AiAccountError('The answer from CrankHog’s server broke off. Ask again.', 'network', 0)
  const done = (text: string): KeptReply => ({ state: 'done', result: { text, model: 'm' } })
  const start = (h: ReturnType<typeof shim>['h'], purpose: 'chat' | 'debrief' = 'chat') => h['ai.stream.start']({ streamId: 'stream-1', purpose, messages: [{ role: 'user', content: 'x' }] })
  const show = (hidden: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  it('is fetched once the server has finished it, through a network that takes a while to come back', async () => {
    let n = 0
    const s = server({
      reply: () => Promise.reject(broke()),
      kept: async () => {
        n++
        if (n < 4) throw broke()
        return n < 7 ? { state: 'running' } : done('The whole of it')
      },
    })
    const { h, fired } = shim(s.api)
    start(h)
    expect(await endOf(fired)).toMatchObject({ text: 'The whole of it', error: null })
    expect(s.calls[0]).toMatchObject({ keep: 'stream-1' })
    expect(s.drop).toHaveBeenCalledWith('stream-1')
  })

  it('says it broke off when the server has none, and never looks for anything but the chat’s', async () => {
    const s = server({ reply: () => Promise.reject(broke()) })
    const one = shim(s.api)
    start(one.h)
    expect(await endOf(one.fired)).toMatchObject({ text: null, code: 'network' })
    s.reply.mockClear()
    const two = shim(s.api)
    start(two.h, 'debrief')
    expect(await endOf(two.fired)).toMatchObject({ code: 'network' })
    expect(s.reply).not.toHaveBeenCalled()
    expect(s.calls.at(-1)).not.toHaveProperty('keep')
  })

  it('looks at once on coming back, though the dead line never said so', async () => {
    let t = 0
    const s = server({ reply: () => new Promise<AiResult>(() => undefined), kept: async () => done('Here') })
    const { h, fired } = shim(s.api, { now: () => t })
    start(h)
    await vi.waitFor(() => expect(s.calls).toHaveLength(1))
    show(true)
    t = 60_000
    show(false)
    expect(await endOf(fired)).toMatchObject({ text: 'Here' })
  })

  it('tells the server when the rider stops it', async () => {
    const s = server({ reply: (_c, _n, o) => new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new AiAccountError('Cancelled', 'cancelled', 0)))) })
    const { h, fired } = shim(s.api)
    start(h)
    await vi.waitFor(() => expect(s.calls).toHaveLength(1))
    h['ai.stream.cancel']({ streamId: 'stream-1' })
    expect(await endOf(fired)).toMatchObject({ code: 'cancelled' })
    expect(s.drop).toHaveBeenCalledWith('stream-1')
    expect(s.reply).not.toHaveBeenCalled()
  })

  it('is come back for after a reload, or said to be lost', async () => {
    const s = server({ kept: async (id) => (id === 'stream-1' ? done('Still here') : { state: 'none' }) })
    const one = shim(s.api)
    one.h['ai.stream.resume']({ streamId: 'stream-1' })
    expect(await endOf(one.fired)).toMatchObject({ text: 'Still here' })
    expect(s.drop).toHaveBeenCalledWith('stream-1')
    const two = shim(s.api)
    two.h['ai.stream.resume']({ streamId: 'stream-2' })
    expect(await endOf(two.fired)).toMatchObject({ text: null, code: 'lost' })
  })
})
