import * as APP from '../../../src/core/ai/images'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PURPOSE_SYSTEM } from '../../../src/core/ai/purposes'
import { PURPOSE_DEFAULTS } from '../../../src/core/ai/types'
import { DEFAULT_MODEL as MAC_DEFAULT_MODEL, outputLimitIn as macOutputLimitIn } from '../../../src/main/ai/provider'
import { GROK, OPENAI } from '../../../src/main/ai/providers/openai'
import { CHAT_MODEL, DEFAULT_MODEL, HOSTED_GRACE_MICRO, HOSTED_IN_FLIGHT, HOSTED_MAIN, HOSTED_MODEL, HOSTED_SMALL, HOSTED_SMALL_SHARE, MAX_HOSTED_INPUT, MAX_IMAGE_CHARS, MAX_IMAGES, MAX_IMAGES_CHARS, MAX_OUTPUT_TOKENS, MAX_SYSTEM, NO_PLAN, PICTURE_TOKENS, PURPOSES, PURPOSE_MAX_TOKENS, TOKENS_PER_SECOND, anthropicBody, costMicro, estimateMicro, handle, inputBytes, monthUsed, openaiBody, outputLimitIn, planMicro, readCall, settledCost, type CallRequest, type Db, type Deps, type Hosted, type ProviderUrls } from './handler'

const urls: ProviderUrls = { anthropic: 'https://anthropic.test/v1', openai: 'https://openai.test/v1', grok: 'https://xai.test/v1' }
const KEY = 'sk-ant-the-riders-key-1234'
const OPENAI_KEY = 'sk-proj-the-riders-openai-key'

interface Call {
  url: string
  init: RequestInit
}

/** The provider, answering each call from `reply` (every call kept). */
function fakeProvider(reply: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const call = { url, init }
    calls.push(call)
    return reply(call, calls.length - 1)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

/** The rider's Vault as get_my_secrets reads it, and what put_my_secret and delete_my_secret did to it. */
function fakeDb(opts: { secrets?: Record<string, string>; users?: Record<string, string>; count?: (args: Record<string, unknown>) => unknown; today?: number } = {}) {
  const vault = new Map(Object.entries(opts.secrets ?? {}))
  const rider: { fn: string; args: Record<string, unknown>; jwt: string }[] = []
  const service: { fn: string; args: Record<string, unknown> }[] = []
  const users = opts.users ?? { 'jwt-ray': 'user-ray' }
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      service.push({ fn, args })
      if (fn === 'ai_count_call') return (opts.count ? opts.count(args) : 1) as T
      if (fn === 'ai_calls_today') return (opts.today ?? 3) as T
      return null as T
    },
    async user(jwt: string) {
      return users[jwt] ?? null
    },
    async asRider<T>(jwt: string, fn: string, args: Record<string, unknown>) {
      rider.push({ fn, args, jwt })
      if (fn === 'get_my_secrets') return (args.p_names as string[]).flatMap((n) => (vault.has(n) ? [{ name: n, value: vault.get(n)! }] : [])) as T
      if (fn === 'put_my_secret') vault.set(args.p_name as string, args.p_value as string)
      if (fn === 'delete_my_secret') vault.delete(args.p_name as string)
      return 1 as T
    },
  }
  return { db, vault, rider, service }
}

const config = (c: object) => JSON.stringify(c)
const anthropicRider = () => fakeDb({ secrets: { 'ai.config': config({ provider: 'anthropic', models: {}, ollamaHost: 'http://127.0.0.1:11434' }), 'ai.key.anthropic': KEY } })

const post = (body: unknown, jwt = 'jwt-ray', signal?: AbortSignal) =>
  new Request('https://fn.test/functions/v1/ai', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json', apikey: 'sb_publishable_x' }, ...(signal ? { signal } : {}) })
const deps = (db: Db | null, over: Partial<Deps> = {}): Deps => ({ db, urls, sleep: async () => undefined, ...over })

/** An event stream's events, as the app reads them. */
async function events(res: Response): Promise<{ event: string; data: Record<string, unknown> }[]> {
  const text = await res.text()
  return text
    .split('\n\n')
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      return event && data ? { event, data: JSON.parse(data) as Record<string, unknown> } : null
    })
    .filter((e): e is { event: string; data: Record<string, unknown> } => e !== null)
}

/** A provider's event stream. */
const sse = (evs: { event?: string; data: unknown }[]) =>
  new Response(evs.map((e) => `${e.event ? `event: ${e.event}\n` : ''}data: ${JSON.stringify(e.data)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })

/** Claude streaming `text`, then calling `tools`, then stopping for `stop`. */
function claude(text: string[], opts: { tools?: { name: string; json: string[] }[]; stop?: string; model?: string } = {}) {
  const evs: { event: string; data: unknown }[] = [
    { event: 'message_start', data: { type: 'message_start', message: { model: opts.model ?? 'claude-opus-5-5', usage: { input_tokens: 1200, cache_read_input_tokens: 1000 } } } },
    { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } } },
    { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } } },
    { event: 'content_block_start', data: { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } } },
    ...text.map((t) => ({ event: 'content_block_delta', data: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: t } } })),
  ]
  for (const [i, t] of (opts.tools ?? []).entries()) {
    evs.push({ event: 'content_block_start', data: { type: 'content_block_start', index: 2 + i, content_block: { type: 'tool_use', id: `t${i}`, name: t.name, input: {} } } })
    for (const j of t.json) evs.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index: 2 + i, delta: { type: 'input_json_delta', partial_json: j } } })
  }
  evs.push({ event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: opts.stop ?? 'end_turn' }, usage: { output_tokens: 42 } } })
  evs.push({ event: 'message_stop', data: { type: 'message_stop' } })
  return sse(evs)
}

const chatCall = (over: Record<string, unknown> = {}) => ({
  op: 'call',
  provider: 'anthropic',
  purpose: 'chat',
  stream: true,
  system: PURPOSE_SYSTEM.chat,
  messages: [{ role: 'user', content: 'How was my week?' }],
  maxTokens: 32_000,
  effort: 'medium',
  timeoutMs: 300_000,
  tools: [{ name: 'propose_changes', description: 'Change sessions', schema: { type: 'object', properties: { changes: { type: 'array' } } } }],
  ...over,
})

afterEach(() => vi.restoreAllMocks())

describe('ai: who may ask', () => {
  it('answers the browser’s CORS question first', async () => {
    const res = await handle(new Request('https://fn.test/functions/v1/ai', { method: 'OPTIONS' }), deps(null))
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('says so when the server has no database', async () => {
    expect((await handle(post({ op: 'status' }), deps(null))).status).toBe(503)
  })

  it('refuses a call without a CrankHog session, and reads nothing of the body', async () => {
    const { db, rider } = anthropicRider()
    const body = vi.fn()
    const req = new Request('https://fn.test/functions/v1/ai', { method: 'POST', body: '{"op":"status"}' })
    Object.defineProperty(req, 'body', { get: body })
    const res = await handle(req, deps(db))
    expect(res.status).toBe(401)
    expect(body).not.toHaveBeenCalled()
    expect((await handle(post({ op: 'status' }, 'jwt-stranger'), deps(db))).status).toBe(401)
    expect(rider).toEqual([])
  })

  it('refuses a body past its size unread', async () => {
    const { db } = anthropicRider()
    const req = new Request('https://fn.test/functions/v1/ai', { method: 'POST', body: 'x', headers: { authorization: 'Bearer jwt-ray', 'content-length': '5000000' } })
    expect((await handle(req, deps(db))).status).toBe(413)
  })

  it('takes a session the database refuses as signed out', async () => {
    const { db } = anthropicRider()
    db.asRider = async () => {
      throw Object.assign(new Error('get_my_secrets: 401'), { status: 401 })
    }
    const res = await handle(post({ op: 'status' }), deps(db))
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ code: 'signed-out' })
  })
})

describe('ai: status and settings, in the Mac’s own secrets', () => {
  it('reads the rider’s secrets with their own session, and says which keys there are, never what they are', async () => {
    const { db, rider } = fakeDb({ secrets: { 'ai.config': config({ provider: 'openai', models: { openai: 'gpt-5.5' } }), 'ai.key.openai': OPENAI_KEY, 'ai.key.anthropic': KEY } })
    const res = await handle(post({ op: 'status' }), deps(db))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(OPENAI_KEY)
    expect(JSON.parse(text)).toEqual({ provider: 'openai', configured: true, model: 'gpt-5.5', keys: { anthropic: true, openai: true, grok: false }, used: 3, cap: 300 })
    expect(rider[0]).toEqual({ fn: 'get_my_secrets', jwt: 'jwt-ray', args: { p_names: ['ai.config', 'ai.key.anthropic', 'ai.key.openai', 'ai.key.grok'] } })
  })

  it('reads AI off from no settings, and the Mac’s default model for Claude', async () => {
    expect(await (await handle(post({ op: 'status' }), deps(fakeDb().db))).json()).toMatchObject({ provider: null, configured: false, model: null })
    const { db } = fakeDb({ secrets: { 'ai.config': config({ provider: 'anthropic', models: {} }) } })
    expect(await (await handle(post({ op: 'status' }), deps(db))).json()).toMatchObject({ provider: 'anthropic', configured: false, model: 'claude-opus-5-5' })
  })

  it('never counts Ollama, which runs on the Mac, as set up here', async () => {
    const { db } = fakeDb({ secrets: { 'ai.config': config({ provider: 'ollama', models: { ollama: 'llama3' } }) } })
    expect(await (await handle(post({ op: 'status' }), deps(db))).json()).toMatchObject({ provider: 'ollama', configured: false, model: 'llama3' })
  })

  it('keeps a key typed here as the Mac keeps it, under its sync record, keeping the rest of the settings', async () => {
    const { db, vault, rider } = anthropicRider()
    const res = await handle(post({ op: 'configure', provider: 'openai', model: 'gpt-5.5', apiKey: `  ${OPENAI_KEY} `, deviceId: 'phone-1' }), deps(db, { now: () => Date.parse('2026-12-14T08:00:00Z') }))
    expect(res.status).toBe(200)
    expect(await res.text()).not.toContain(OPENAI_KEY)
    expect(JSON.parse(vault.get('ai.config')!)).toEqual({ provider: 'openai', models: { openai: 'gpt-5.5' }, ollamaHost: 'http://127.0.0.1:11434' })
    expect(vault.get('ai.key.openai')).toBe(OPENAI_KEY)
    const puts = rider.filter((r) => r.fn === 'put_my_secret')
    expect(puts.map((p) => p.args.p_name)).toEqual(['ai.config', 'ai.key.openai'])
    expect(puts[1]!.args).toMatchObject({ p_changed_at: '2026-12-14T08:00:00.000Z', p_device_id: 'phone-1' })
  })

  it('sets the model for the provider chosen, and takes a key away', async () => {
    const { db, vault, rider } = anthropicRider()
    await handle(post({ op: 'configure', model: 'claude-sonnet-5-5', deviceId: 'phone-1' }), deps(db))
    expect(JSON.parse(vault.get('ai.config')!).models).toEqual({ anthropic: 'claude-sonnet-5-5' })
    await handle(post({ op: 'configure', apiKey: null, deviceId: 'phone-1' }), deps(db))
    expect(vault.has('ai.key.anthropic')).toBe(false)
    expect(rider.at(-2)).toMatchObject({ fn: 'delete_my_secret', args: { p_name: 'ai.key.anthropic' } })
  })

  it('turns AI off without touching a key', async () => {
    const { db, vault } = anthropicRider()
    await handle(post({ op: 'configure', provider: null, deviceId: 'phone-1' }), deps(db))
    expect(JSON.parse(vault.get('ai.config')!).provider).toBeNull()
    expect(vault.get('ai.key.anthropic')).toBe(KEY)
  })

  it('changes nothing when it refuses: AI off with a key turns nothing off', async () => {
    const { db, vault, rider } = anthropicRider()
    const before = vault.get('ai.config')
    expect((await handle(post({ op: 'configure', provider: null, apiKey: OPENAI_KEY, deviceId: 'p' }), deps(db))).status).toBe(400)
    expect(vault.get('ai.config')).toBe(before)
    expect(rider.filter((r) => r.fn !== 'get_my_secrets')).toEqual([])
  })

  it('keeps no model for Ollama, which the Mac sets, when the account’s provider is Ollama', async () => {
    const { db, vault, rider } = fakeDb({ secrets: { 'ai.config': config({ provider: 'ollama', models: { ollama: 'llama3' } }) } })
    expect((await handle(post({ op: 'configure', model: 'gpt-5.5', deviceId: 'p' }), deps(db))).status).toBe(200)
    expect(JSON.parse(vault.get('ai.config')!).models).toEqual({ ollama: 'llama3' })
    expect(rider.filter((r) => r.fn === 'put_my_secret')).toEqual([])
  })

  it('refuses Ollama, a key that isn’t one, and a key with no provider', async () => {
    const { db, vault } = fakeDb()
    expect((await handle(post({ op: 'configure', provider: 'ollama' }), deps(db))).status).toBe(400)
    expect((await handle(post({ op: 'configure', provider: 'anthropic', apiKey: 'has spaces in it' }), deps(anthropicRider().db))).status).toBe(400)
    expect((await handle(post({ op: 'configure', apiKey: KEY }), deps(db))).status).toBe(400)
    expect(vault.size).toBe(0)
  })
})

describe('ai: models', () => {
  it('lists every page of Claude’s models with the rider’s key', async () => {
    const p = fakeProvider((c) =>
      c.url.includes('after_id') ? Response.json({ data: [{ id: 'claude-haiku-5-5' }], has_more: false }) : Response.json({ data: [{ id: 'claude-opus-5-5' }, { id: 'claude-sonnet-5-5' }], has_more: true, last_id: 'claude-sonnet-5-5' }),
    )
    const res = await handle(post({ op: 'models', provider: 'anthropic' }), deps(anthropicRider().db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({ models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] })
    expect((p.calls[0]!.init.headers as Record<string, string>)['x-api-key']).toBe(KEY)
    expect(p.calls[1]!.url).toBe('https://anthropic.test/v1/models?limit=1000&after_id=claude-sonnet-5-5')
  })

  it('asks for at most three pages of models, an op the day’s count leaves out', async () => {
    const p = fakeProvider((_c, n) => Response.json({ data: [{ id: `claude-${n}` }], has_more: true, last_id: `claude-${n}` }))
    expect(await (await handle(post({ op: 'models', provider: 'anthropic' }), deps(anthropicRider().db, { fetch: p.fetchImpl }))).json()).toEqual({ models: ['claude-0', 'claude-1', 'claude-2'] })
    expect(p.calls).toHaveLength(3)
  })

  it('lists the chat models of an OpenAI key, as the Mac does', async () => {
    const { db } = fakeDb({ secrets: { 'ai.key.openai': OPENAI_KEY } })
    const p = fakeProvider(() => Response.json({ data: [{ id: 'gpt-5.5' }, { id: 'whisper-1' }, { id: 'gpt-4o-audio' }, { id: 'o4-mini' }] }))
    expect(await (await handle(post({ op: 'models', provider: 'openai' }), deps(db, { fetch: p.fetchImpl }))).json()).toEqual({ models: ['gpt-5.5', 'o4-mini'] })
    expect((p.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${OPENAI_KEY}`)
  })

  it('says what’s wrong in place of a list', async () => {
    expect(await (await handle(post({ op: 'models', provider: 'grok' }), deps(fakeDb().db))).json()).toEqual({ models: [], error: 'Add your xAI API key first' })
    const p = fakeProvider(() => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }))
    expect(await (await handle(post({ op: 'models', provider: 'anthropic' }), deps(anthropicRider().db, { fetch: p.fetchImpl }))).json()).toEqual({ models: [], error: 'Anthropic rejected the API key' })
    expect(await (await handle(post({ op: 'models', provider: 'ollama' }), deps(fakeDb().db))).json()).toMatchObject({ models: [] })
  })
})

describe('ai: a call to Claude', () => {
  it('sends the Mac’s request with the rider’s key, and streams the reply and the coach’s calls back', async () => {
    const { db, service } = anthropicRider()
    const p = fakeProvider(() => claude(['Nice ', 'week.'], { tools: [{ name: 'propose_changes', json: ['{"chan', 'ges":[1]}'] }], stop: 'tool_use' }))
    const res = await handle(post(chatCall()), deps(db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    const evs = await events(res)
    expect(evs.filter((e) => e.event === 'delta').map((e) => e.data.t)).toEqual(['Nice ', 'week.'])
    expect(evs.at(-1)).toEqual({
      event: 'end',
      data: { text: 'Nice week.', model: 'claude-opus-5-5', usage: { inputTokens: 1200, cacheReadTokens: 1000, outputTokens: 42 }, toolCalls: [{ name: 'propose_changes', input: { changes: [1] } }] },
    })
    // as src/main/ai/providers/anthropic.ts sends it through the SDK
    const call = p.calls[0]!
    expect(call.url).toBe('https://anthropic.test/v1/messages?beta=true')
    expect(call.init.headers).toMatchObject({ 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' })
    expect(JSON.parse(String(call.init.body))).toEqual({
      model: 'claude-opus-5-5',
      max_tokens: 32_000,
      system: [{ type: 'text', text: PURPOSE_SYSTEM.chat, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: 'How was my week?' }],
      output_config: { effort: 'medium' },
      fallbacks: 'default',
      tools: [{ name: 'propose_changes', description: 'Change sessions', input_schema: { type: 'object', properties: { changes: { type: 'array' } } } }],
      tool_choice: { type: 'auto' },
      stream: true,
    })
    // counted against the rider's day before it went
    expect(service[0]).toEqual({ fn: 'ai_count_call', args: { p_user: 'user-ray', p_max: 300 } })
  })

  it('sends no text events for a call that isn’t streamed', async () => {
    const p = fakeProvider(() => claude(['A title']))
    const evs = await events(await handle(post(chatCall({ purpose: 'ride-title', stream: false, tools: undefined })), deps(anthropicRider().db, { fetch: p.fetchImpl })))
    expect(evs.map((e) => e.event)).toEqual(['end'])
    expect(JSON.parse(String(p.calls[0]!.init.body)).tools).toBeUndefined()
  })

  it('drops the call still being written when the reply hit its limit, keeping the ones before', async () => {
    const p = fakeProvider(() =>
      claude([], {
        tools: [
          { name: 'propose_changes', json: ['{"a":1}'] },
          { name: 'propose_changes', json: ['{"b":'] },
        ],
        stop: 'max_tokens',
      }),
    )
    const evs = await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl })))
    expect(evs.at(-1)!.data).toMatchObject({ text: '', cutOff: true, toolCalls: [{ name: 'propose_changes', input: { a: 1 } }] })
  })

  it('asks for a structured answer in the schema the page made, with structured output’s header', async () => {
    const schema = { type: 'json_schema', schema: { type: 'object', properties: { title: { type: 'string' } }, additionalProperties: false } }
    const p = fakeProvider(() => claude(['{"title":"Hill grind"}']))
    const evs = await events(await handle(post(chatCall({ purpose: 'ride-title', stream: false, tools: undefined, format: { name: 'ride_title', anthropic: schema, openai: { type: 'json_schema' } } })), deps(anthropicRider().db, { fetch: p.fetchImpl })))
    expect(evs.at(-1)!.data).toMatchObject({ text: '{"title":"Hill grind"}' })
    expect(p.calls[0]!.init.headers).toMatchObject({ 'anthropic-beta': 'server-side-fallback-2026-07-01,structured-outputs-2025-12-15' })
    expect(JSON.parse(String(p.calls[0]!.init.body)).output_config).toEqual({ effort: 'medium', format: schema })
  })

  it('says a structured answer cut short is cut short, and a refusal is a refusal', async () => {
    const cut = fakeProvider(() => claude(['{"title":"Hi'], { stop: 'max_tokens' }))
    const fmt = { name: 'ride_title', anthropic: { type: 'json_schema', schema: { type: 'object' } } }
    expect((await events(await handle(post(chatCall({ stream: false, tools: undefined, format: fmt })), deps(anthropicRider().db, { fetch: cut.fetchImpl })))).at(-1)).toEqual({
      event: 'error',
      data: { message: 'The response was cut off (max tokens)', code: 'invalid-output' },
    })
    const no = fakeProvider(() => claude([], { stop: 'refusal' }))
    expect((await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: no.fetchImpl })))).at(-1)!.data).toEqual({ message: 'The model declined this request', code: 'refusal' })
  })

  it('asks again at the model’s own output limit when it refuses a bigger one', async () => {
    const p = fakeProvider((_c, n) =>
      n === 0 ? Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'max_tokens: 32000 > 8192, which is the maximum allowed number of output tokens for claude-x' } }, { status: 400 }) : claude(['ok']),
    )
    const evs = await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl })))
    expect(evs.at(-1)!.data).toMatchObject({ text: 'ok' })
    expect(p.calls.map((c) => JSON.parse(String(c.init.body)).max_tokens)).toEqual([32_000, 8192])
  })

  it('tries a busy provider once more, and says what a refusal was', async () => {
    const busy = fakeProvider((_c, n) => (n === 0 ? new Response('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', { status: 529 }) : claude(['ok'])))
    expect((await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: busy.fetchImpl })))).at(-1)!.data).toMatchObject({ text: 'ok' })
    expect(busy.calls).toHaveLength(2)

    const bad = fakeProvider(() => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }))
    expect((await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: bad.fetchImpl })))).at(-1)!.data).toEqual({ message: 'Anthropic rejected the API key', code: 'auth' })
    expect(bad.calls).toHaveLength(1)

    const odd = fakeProvider(() => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'messages: roles must alternate' } }, { status: 400 }))
    expect((await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: odd.fetchImpl })))).at(-1)!.data).toEqual({ message: 'Anthropic error 400: messages: roles must alternate', code: 'provider' })
  })

  it('stops at the server’s own limit and says so', async () => {
    const p = fakeProvider((c) => new Promise<Response>((_, reject) => c.init.signal!.addEventListener('abort', () => reject(new Error('aborted')))))
    const evs = await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl, maxCallMs: 20 })))
    expect(evs.at(-1)).toEqual({ event: 'error', data: { code: 'timeout', message: 'The AI took longer than CrankHog’s server allows (0 s). Ask something narrower.' } })
  })

  it('never passes up a proxy’s HTML error page', async () => {
    const p = fakeProvider(() => new Response('<html><body>502 Bad Gateway</body></html>', { status: 502, headers: { 'content-type': 'text/html' } }))
    expect((await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl })))).at(-1)!.data).toEqual({ message: 'Anthropic error 502: no details', code: 'provider' })
  })

  it('counts the call’s time from the request’s arrival, so the worker’s own limit never cuts in first', async () => {
    // the session and the count took the whole allowance: the call is given up at once, and says so
    let t = 0
    const now = () => (t += 2000)
    const p = fakeProvider((c) => new Promise<Response>((_, reject) => c.init.signal!.addEventListener('abort', () => reject(new Error('aborted')))))
    const started = Date.now()
    const evs = await events(await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl, maxCallMs: 1500, now })))
    expect(evs.at(-1)).toMatchObject({ event: 'error', data: { code: 'timeout' } })
    expect(Date.now() - started).toBeLessThan(200)
  })

  it('neither counts nor sends a call the page gave up on before it went', async () => {
    const ctrl = new AbortController()
    const { db, service } = anthropicRider()
    const asRider = db.asRider.bind(db)
    // the page leaves while the function reads the rider's settings
    db.asRider = async (...a: Parameters<Db['asRider']>) => {
      ctrl.abort()
      return asRider(...a)
    }
    const p = fakeProvider(() => claude(['never']))
    const res = await handle(post(chatCall(), 'jwt-ray', ctrl.signal), deps(db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'cancelled' })
    expect(p.calls).toEqual([])
    expect(service).toEqual([])
  })

  it('logs nothing of the key, the prompt or the reply', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const p = fakeProvider(() => claude(['secret reply']))
    await (await handle(post(chatCall()), deps(anthropicRider().db, { fetch: p.fetchImpl }))).text()
    await (await handle(post({ op: 'configure', apiKey: KEY, deviceId: 'p' }), deps(anthropicRider().db))).text()
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
})

describe('ai: a call to OpenAI or Grok', () => {
  const openaiRider = (provider: 'openai' | 'grok' = 'openai') => fakeDb({ secrets: { 'ai.config': config({ provider, models: { [provider]: provider === 'openai' ? 'gpt-5.5' : 'grok-5' } }), [`ai.key.${provider}`]: OPENAI_KEY } })
  const responses = (evs: unknown[]) => sse(evs.map((data) => ({ event: (data as { type: string }).type, data })))

  it('sends the Mac’s Responses request and reads text and function calls back', async () => {
    const p = fakeProvider(() =>
      responses([
        { type: 'response.created', response: { model: 'gpt-5.5' } },
        { type: 'response.output_text.delta', delta: 'Easy ' },
        { type: 'response.output_text.delta', delta: 'day.' },
        { type: 'response.output_item.done', item: { type: 'function_call', name: 'propose_changes', arguments: '{"x":1}', status: 'completed' } },
        { type: 'response.completed', response: { model: 'gpt-5.5-2026', usage: { input_tokens: 900, output_tokens: 20 } } },
      ]),
    )
    const evs = await events(await handle(post(chatCall({ provider: 'openai' })), deps(openaiRider().db, { fetch: p.fetchImpl })))
    expect(evs.filter((e) => e.event === 'delta').map((e) => e.data.t)).toEqual(['Easy ', 'day.'])
    expect(evs.at(-1)!.data).toEqual({ text: 'Easy day.', model: 'gpt-5.5-2026', usage: { inputTokens: 900, outputTokens: 20 }, toolCalls: [{ name: 'propose_changes', input: { x: 1 } }] })
    expect(p.calls[0]!.url).toBe('https://openai.test/v1/responses')
    expect((p.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${OPENAI_KEY}`)
    expect(JSON.parse(String(p.calls[0]!.init.body))).toEqual({
      model: 'gpt-5.5',
      instructions: PURPOSE_SYSTEM.chat,
      input: [{ role: 'user', content: 'How was my week?' }],
      max_output_tokens: 32_000,
      tools: [{ type: 'function', name: 'propose_changes', description: 'Change sessions', parameters: { type: 'object', properties: { changes: { type: 'array' } } }, strict: false }],
      stream: true,
    })
  })

  it('keeps only finished calls from a reply cut off at its limit', async () => {
    const p = fakeProvider(() =>
      responses([
        { type: 'response.output_item.done', item: { type: 'function_call', name: 'a', arguments: '{}', status: 'completed' } },
        { type: 'response.output_item.done', item: { type: 'function_call', name: 'b', arguments: '{"x"', status: 'incomplete' } },
        { type: 'response.incomplete', response: { model: 'gpt-5.5', incomplete_details: { reason: 'max_output_tokens' } } },
      ]),
    )
    expect((await events(await handle(post(chatCall({ provider: 'openai' })), deps(openaiRider().db, { fetch: p.fetchImpl })))).at(-1)!.data).toMatchObject({ cutOff: true, toolCalls: [{ name: 'a', input: {} }] })
  })

  it('goes to xAI for Grok, with a structured answer in OpenAI’s schema', async () => {
    const format = { type: 'json_schema', name: 'ride_title', strict: true, schema: { type: 'object' } }
    const p = fakeProvider(() => responses([{ type: 'response.output_text.delta', delta: '{"title":"x"}' }, { type: 'response.completed', response: { model: 'grok-5' } }]))
    const evs = await events(await handle(post(chatCall({ provider: 'grok', purpose: 'ride-title', stream: false, tools: undefined, format: { name: 'ride_title', anthropic: { type: 'json_schema' }, openai: format } })), deps(openaiRider('grok').db, { fetch: p.fetchImpl })))
    expect(evs.at(-1)!.data).toMatchObject({ text: '{"title":"x"}', model: 'grok-5' })
    expect(p.calls[0]!.url).toBe('https://xai.test/v1/responses')
    expect(JSON.parse(String(p.calls[0]!.init.body)).text).toEqual({ format })
  })

  it('says a refusal, and an error mid-stream, in the Mac’s words', async () => {
    const no = fakeProvider(() => responses([{ type: 'response.refusal.delta', delta: 'I can’t help with that.' }, { type: 'response.completed', response: { model: 'gpt-5.5' } }]))
    expect((await events(await handle(post(chatCall({ provider: 'openai' })), deps(openaiRider().db, { fetch: no.fetchImpl })))).at(-1)!.data).toEqual({ message: 'The model declined this request', code: 'refusal' })
    const rate = fakeProvider(() => Response.json({ error: { message: 'Rate limit reached' } }, { status: 429 }))
    expect((await events(await handle(post(chatCall({ provider: 'openai' })), deps(openaiRider().db, { fetch: rate.fetchImpl })))).at(-1)!.data).toEqual({ message: 'OpenAI rate limit reached; try again shortly', code: 'rate-limited' })
    expect(rate.calls).toHaveLength(2)
  })
})

describe('ai: what a call needs first', () => {
  const p = () => fakeProvider(() => claude(['never']))

  it('sends nothing to a provider the rider didn’t allow', async () => {
    const { db, service } = anthropicRider()
    const f = p()
    const res = await handle(post(chatCall({ provider: 'openai' })), deps(db, { fetch: f.fetchImpl }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ message: 'Your AI provider changed. Ask again.', code: 'provider-changed', provider: 'anthropic' })
    expect(f.calls).toEqual([])
    expect(service).toEqual([])
  })

  it('says what’s missing: a provider, one that runs here, a key', async () => {
    const off = await handle(post(chatCall()), deps(fakeDb().db))
    expect(off.status).toBe(409)
    expect(await off.json()).toMatchObject({ code: 'not-configured', message: 'AI is turned off. Pick a provider in Settings → AI.' })
    const ollama = fakeDb({ secrets: { 'ai.config': config({ provider: 'ollama', models: {} }) } })
    expect(await (await handle(post(chatCall()), deps(ollama.db))).json()).toMatchObject({ code: 'not-configured', message: expect.stringContaining('Ollama runs only on your Mac') })
    const noKey = fakeDb({ secrets: { 'ai.config': config({ provider: 'anthropic', models: {} }) } })
    expect(await (await handle(post(chatCall()), deps(noKey.db))).json()).toMatchObject({ code: 'not-configured', message: 'Add your Anthropic API key in Settings → AI' })
  })

  it('stops at the day’s allowance, and never calls uncounted', async () => {
    const f = p()
    const capped = await handle(post(chatCall()), deps(fakeDb({ secrets: { 'ai.config': config({ provider: 'anthropic', models: {} }), 'ai.key.anthropic': KEY }, count: () => null }).db, { fetch: f.fetchImpl, dailyCalls: 5 }))
    expect(capped.status).toBe(429)
    expect(await capped.json()).toMatchObject({ code: 'budget', message: expect.stringContaining('today’s 5 AI requests') })
    const down = anthropicRider()
    down.db.rpc = async () => {
      throw new Error('ai_count_call: 500')
    }
    expect((await handle(post(chatCall()), deps(down.db, { fetch: f.fetchImpl }))).status).toBe(503)
    expect(f.calls).toEqual([])
  })

  it('refuses a request past its limits', async () => {
    const big = 'x'.repeat(60_001)
    expect(readCall(chatCall({ messages: [{ role: 'user', content: big }] }))).toBe('messages')
    expect(readCall(chatCall({ messages: [] }))).toBe('messages')
    expect(readCall(chatCall({ messages: [{ role: 'system', content: 'x' }] }))).toBe('messages')
    expect(readCall(chatCall({ purpose: 'anything' }))).toBe('purpose')
    expect(readCall(chatCall({ tools: [{ name: 'bad name', description: '', schema: {} }] }))).toBe('tools')
    expect(readCall(chatCall({ format: { name: 'x', anthropic: 'not a schema' } }))).toBe('format')
    // and holds the output to the most the purpose asks, and tools to the coach chat
    expect(readCall(chatCall({ maxTokens: 1_000_000 }))).toMatchObject({ maxTokens: MAX_OUTPUT_TOKENS })
    expect(readCall(chatCall({ purpose: 'ride-title', tools: undefined, maxTokens: 32_000 }))).toMatchObject({ maxTokens: 1500 })
    expect(readCall(chatCall({ purpose: 'debrief' }))).toBe('tools')
    expect(readCall(chatCall({ purpose: 'debrief', tools: [] }))).toMatchObject({ purpose: 'debrief', tools: [] })
  })
})

describe('ai: agrees with the apps', () => {
  it('knows every purpose, and room for each one’s output and system prompt', () => {
    expect([...PURPOSES].sort()).toEqual(Object.keys(PURPOSE_DEFAULTS).sort())
    for (const p of PURPOSES) expect(PURPOSE_MAX_TOKENS[p]).toBe(PURPOSE_DEFAULTS[p].maxTokens)
    expect(Math.max(...Object.values(PURPOSE_DEFAULTS).map((d) => d.maxTokens))).toBeLessThanOrEqual(MAX_OUTPUT_TOKENS)
    expect(Math.max(...Object.values(PURPOSE_SYSTEM).map((s) => s.length))).toBeLessThanOrEqual(MAX_SYSTEM)
  })

  it('has the Mac’s default models, chat-model filters and output-limit reading', () => {
    expect(DEFAULT_MODEL).toEqual(MAC_DEFAULT_MODEL)
    for (const id of ['gpt-5.5', 'o4-mini', 'chatgpt-4o-latest', 'gpt-4o-audio-preview', 'gpt-image-1', 'text-embedding-3', 'whisper-1', 'gpt-realtime']) expect(CHAT_MODEL.openai(id)).toBe(OPENAI.chatModel(id))
    for (const id of ['grok-5', 'grok-4-fast', 'grok-2-image', 'grok-imagine-video', 'grok-voice', 'other']) expect(CHAT_MODEL.grok(id)).toBe(GROK.chatModel(id))
    for (const [m, asked] of [
      ['max_tokens: 32000 > 8192, which is the maximum allowed', 32_000],
      ['This model supports at most 16384 completion tokens', 32_000],
      ['max_output_tokens: Expected a value <= 128000', 32_000],
      ['Invalid max_output_tokens', 32_000],
      ['something else entirely', 32_000],
      ['at most 64000 output tokens', 32_000],
    ] as const)
      expect(outputLimitIn(m, asked)).toBe(macOutputLimitIn(m, asked))
  })
})

describe('ai: the prompt cache', () => {
  afterEach(() => vi.useRealTimers())

  it('caches the coach chat’s context after the system prompt, and the history up to the last message', async () => {
    const { db } = anthropicRider()
    const p = fakeProvider(() => claude(['Fine.']))
    const messages = [
      { role: 'user', content: 'How was my week?' },
      { role: 'assistant', content: 'Solid.' },
      { role: 'user', content: 'And today?' },
    ]
    const res = await handle(post(chatCall({ context: '[Coach settings] Sir Loin\n\nThe rider’s training data (JSON):\n{}', messages })), deps(db, { fetch: p.fetchImpl }))
    const ev = await events(res)
    expect(ev.at(-1)?.event).toBe('end')
    const body = JSON.parse(String(p.calls[0]!.init.body)) as Record<string, unknown>
    expect(body.system).toEqual([
      { type: 'text', text: PURPOSE_SYSTEM.chat, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: '[Coach settings] Sir Loin\n\nThe rider’s training data (JSON):\n{}', cache_control: { type: 'ephemeral' } },
    ])
    expect(body.messages).toEqual([
      { role: 'user', content: 'How was my week?' },
      { role: 'assistant', content: 'Solid.' },
      { role: 'user', content: [{ type: 'text', text: 'And today?', cache_control: { type: 'ephemeral' } }] },
    ])
  })

  it('marks no message for a one-off call, which only pays more to write it', async () => {
    const { db } = anthropicRider()
    const p = fakeProvider(() => claude(['Fine.']))
    await events(await handle(post(chatCall()), deps(db, { fetch: p.fetchImpl })))
    const body = JSON.parse(String(p.calls[0]!.init.body)) as Record<string, unknown>
    expect(body.messages).toEqual([{ role: 'user', content: 'How was my week?' }])
    expect((body.system as unknown[]).length).toBe(1)
  })

  it('reports what was written to the cache as well as what was read', async () => {
    const { db } = anthropicRider()
    const reply = sse([
      { event: 'message_start', data: { type: 'message_start', message: { model: 'claude-opus-5-5', usage: { input_tokens: 40, cache_read_input_tokens: 6000, cache_creation_input_tokens: 9000 } } } },
      { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } } },
      { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } } },
    ])
    const p = fakeProvider(() => reply)
    const ev = await events(await handle(post(chatCall()), deps(db, { fetch: p.fetchImpl })))
    expect(ev.at(-1)?.data.usage).toEqual({ inputTokens: 40, cacheReadTokens: 6000, cacheWriteTokens: 9000, outputTokens: 5 })
  })

  it('refuses a context past its limit', () => {
    expect(readCall({ ...chatCall(), context: 'x'.repeat(60_001) })).toBe('context')
    expect(readCall({ ...chatCall(), context: 42 })).toBe('context')
  })

  it('asks Claude Haiku for no server-side fallback, which it doesn’t have', async () => {
    const { db } = fakeDb({ secrets: { 'ai.config': config({ provider: 'anthropic', models: { anthropic: 'claude-haiku-5-5' } }), 'ai.key.anthropic': KEY } })
    const p = fakeProvider(() => claude(['Fine.'], { model: 'claude-haiku-5-5' }))
    await events(await handle(post(chatCall()), deps(db, { fetch: p.fetchImpl })))
    const body = JSON.parse(String(p.calls[0]!.init.body)) as Record<string, unknown>
    expect(body.fallbacks).toBeUndefined()
    expect(new Headers(p.calls[0]!.init.headers).get('anthropic-beta')).toBeNull()
  })

  it('puts the context after OpenAI’s instructions, as one block', async () => {
    const { db } = fakeDb({ secrets: { 'ai.config': config({ provider: 'openai', models: { openai: 'gpt-5' } }), 'ai.key.openai': OPENAI_KEY } })
    const p = fakeProvider(() =>
      sse([
        { data: { type: 'response.output_text.delta', delta: 'Hi' } },
        { data: { type: 'response.completed', response: { model: 'gpt-5', usage: { input_tokens: 1, output_tokens: 1 } } } },
      ]),
    )
    await events(await handle(post(chatCall({ provider: 'openai', context: 'CTX' })), deps(db, { fetch: p.fetchImpl })))
    const body = JSON.parse(String(p.calls[0]!.init.body)) as Record<string, unknown>
    expect(body.instructions).toBe(`${PURPOSE_SYSTEM.chat}\n\nCTX`)
  })
})

describe('ai: set up for you, on CrankHog’s own key', () => {
  const HOSTED_KEY = 'sk-ant-crankhogs-own-key-5678'
  const hosted: Hosted = { key: HOSTED_KEY }
  const PERIOD = '2026-12-16T11:58:00+00:00'
  /** Standard by the month, $2.99: its month of AI, at cost. */
  const MONTH = 2_340_500

  type PlanOf = { active: boolean; status?: string; smallOnly?: boolean; plan?: string; cycle?: string; cents?: number; paid?: number; endsAt?: string; unit?: number }
  /**
   * A rider who chose CrankHog's AI, with a plan (or none), the month's spend and extra months in the bank, held and
   * settled as the database does: on the month as far as its ceiling, then the bank; given back to the bank first.
   */
  function hostedRider(plan: PlanOf | null, spent = 0, config: object = { provider: 'crankhog', models: { anthropic: 'claude-opus-5-5' } }, bank = 0) {
    const base = fakeDb({ secrets: { 'ai.config': JSON.stringify(config), 'ai.key.anthropic': KEY } })
    const month = { spent, bank }
    const holds = new Map<string, { micro: number; bank: number }>()
    const reserved: Record<string, unknown>[] = []
    const settled: Record<string, unknown>[] = []
    const rpc = base.db.rpc.bind(base.db)
    let n = 0
    base.db.rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
      if (fn === 'ai_hosted_state') {
        base.service.push({ fn, args })
        return [
          {
            active: plan?.active ?? false,
            small_only: plan?.smallOnly ?? false,
            status: plan?.status ?? (plan ? 'active' : null),
            period_start: plan ? PERIOD : null,
            period_end: plan ? '2027-01-16T11:58:00+00:00' : null,
            customer_id: null,
            subscription_id: null,
            micro_usd: month.spent,
            small_usd: 0,
            plan: plan ? (plan.plan ?? 'standard') : null,
            cycle: plan ? (plan.cycle ?? 'month') : null,
            price_cents: plan ? (plan.cents ?? 299) : null,
            paid_usd: plan?.paid ?? null,
            ends_at: plan?.endsAt ?? null,
            bank_usd: month.bank,
            bank_unit: plan?.unit ?? null,
          },
        ] as T
      }
      if (fn === 'ai_hosted_reserve') {
        base.service.push({ fn, args })
        reserved.push(args)
        const cost = args.p_micro as number
        if (holds.size >= (args.p_max_holds as number)) return [{ hold: null, reason: 'busy', micro_usd: month.spent, bank_usd: month.bank }] as T
        const onMonth = Math.min(cost, Math.max((args.p_month_ceiling as number) - month.spent, 0))
        if (cost - onMonth > month.bank) return [{ hold: null, reason: 'over', micro_usd: month.spent, bank_usd: month.bank }] as T
        const id = `hold-${++n}`
        holds.set(id, { micro: cost, bank: cost - onMonth })
        month.spent += onMonth
        month.bank -= cost - onMonth
        return [{ hold: id, reason: 'ok', micro_usd: month.spent, bank_usd: month.bank }] as T
      }
      if (fn === 'ai_hosted_settle') {
        base.service.push({ fn, args })
        settled.push(args)
        const held = holds.get(args.p_hold as string) ?? { micro: 0, bank: 0 }
        holds.delete(args.p_hold as string)
        const back = held.micro - (args.p_micro as number)
        const toBank = Math.min(Math.max(back, 0), held.bank)
        month.bank += toBank
        month.spent -= back - toBank
        return null as T
      }
      return rpc<T>(fn, args)
    }
    return { ...base, month, holds, reserved, settled }
  }
  const hostedCall = (over: Record<string, unknown> = {}) => chatCall({ provider: 'crankhog', ...over })
  const sentBody = (p: { calls: Call[] }, i = 0) => JSON.parse(String(p.calls[i]!.init.body)) as Record<string, unknown>
  const chars = (call: Record<string, unknown>) => inputBytes(readCall(call) as CallRequest)

  it('says what the rider’s plan is, how much of the month’s AI is used and what’s in the bank', async () => {
    const { db } = hostedRider({ active: true }, MONTH / 2, undefined, MONTH * 1.5)
    const s = (await (await handle(post({ op: 'status' }), deps(db, { hosted }))).json()) as Record<string, unknown>
    expect(s).toMatchObject({ provider: 'crankhog', configured: true, model: null, hosted: { active: true, status: 'active', plan: 'standard', cycle: 'month', periodEnd: '2027-01-16T11:58:00+00:00', used: 0.5, extra: 1.5, small: false, paused: false } })
  })

  it('makes a plan’s month of AI its price less Paddle’s fee, a yearly one’s a twelfth of it', () => {
    // (price × 95 % − 50¢), in millionths of a dollar
    expect(planMicro(299, 'month')).toBe(MONTH)
    expect(planMicro(499, 'month')).toBe(4_240_500)
    expect(planMicro(999, 'month')).toBe(8_990_500)
    expect(planMicro(3399, 'year')).toBe(Math.floor(31_790_500 / 12))
    expect(planMicro(5599, 'year')).toBe(Math.floor(52_690_500 / 12))
    expect(planMicro(10799, 'year')).toBe(Math.floor(102_090_500 / 12))
    // a plan kept before plans had prices is the cheapest
    expect(planMicro(null, null)).toBe(MONTH)
    expect(planMicro(null, 'year')).toBe(MONTH)
  })

  it('counts a Plus plan’s month, and a yearly plan’s, from its own price', async () => {
    for (const [plan, month] of [[{ active: true, plan: 'plus', cents: 499 }, planMicro(499, 'month')], [{ active: true, plan: 'max', cycle: 'year', cents: 10799 }, planMicro(10799, 'year')]] as const) {
      const { db, reserved } = hostedRider(plan)
      await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN })).fetchImpl })))
      expect(reserved[0]).toMatchObject({ p_month_ceiling: month })
      const s = (await (await handle(post({ op: 'status' }), deps(db, { hosted }))).json()) as { hosted: Record<string, unknown> }
      expect(s.hosted).toMatchObject({ plan: plan.plan, cycle: 'cycle' in plan ? plan.cycle : 'month' })
    }
  })

  it('makes the month what the payment brought in where that’s less than the price less the fee, a year’s a twelfth', async () => {
    const taxed = hostedRider({ active: true, paid: 2_200_000 })
    await events(await handle(post(hostedCall()), deps(taxed.db, { hosted, fetch: fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN })).fetchImpl })))
    expect(taxed.reserved[0]).toMatchObject({ p_month_ceiling: 2_200_000 })
    // never more than the price less the fee, whatever Paddle says came in
    const over = hostedRider({ active: true, paid: 9_000_000 })
    await events(await handle(post(hostedCall()), deps(over.db, { hosted, fetch: fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN })).fetchImpl })))
    expect(over.reserved[0]).toMatchObject({ p_month_ceiling: MONTH })
    const year = hostedRider({ active: true, plan: 'plus', cycle: 'year', cents: 5599, paid: 48_000_000 })
    await events(await handle(post(hostedCall()), deps(year.db, { hosted, fetch: fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN })).fetchImpl })))
    expect(year.reserved[0]).toMatchObject({ p_month_ceiling: 4_000_000 })
    // refunded in full: nothing this month
    const refunded = hostedRider({ active: true, paid: 0 })
    const res = await handle(post(hostedCall()), deps(refunded.db, { hosted, fetch: fakeProvider(() => claude(['no'])).fetchImpl }))
    expect(res.status).toBe(429)
  })

  it('counts the bank in months as bought, and says when a cancellation set in Paddle ends it', async () => {
    // a yearly Standard rider with one extra month (bought at the monthly price): one month, not 0.88 of their yearly month
    const unit = planMicro(299, 'month')
    const { db } = hostedRider({ active: true, cycle: 'year', cents: 3399, unit, endsAt: '2027-01-16T11:58:00+00:00' }, 0, undefined, unit)
    const s = (await (await handle(post({ op: 'status' }), deps(db, { hosted }))).json()) as { hosted: Record<string, unknown> }
    expect(s.hosted).toMatchObject({ extra: 1, endsAt: '2027-01-16T11:58:00+00:00' })
  })

  it('uses the bank once the month’s own AI is spent, and gives a hold back to the bank first', async () => {
    const { db, reserved, settled, month } = hostedRider({ active: true }, MONTH - 100_000, undefined, MONTH)
    const p = fakeProvider(() => claude(['Ride easy.'], { model: HOSTED_MAIN }))
    await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl })))
    // a bank of a month keeps Sonnet on
    expect(sentBody(p).model).toBe(HOSTED_MAIN)
    expect(reserved[0]).toMatchObject({ p_month_ceiling: MONTH })
    // it cost 2,920: all of it on the month, which had 100,000 left; the bank got back all it lent the hold
    expect(settled).toEqual([{ p_hold: 'hold-1', p_micro: 2920, p_small: false }])
    expect(month).toEqual({ spent: MONTH - 100_000 + 2920, bank: MONTH })

    // the month spent: the bank pays
    const out = hostedRider({ active: true }, MONTH, undefined, MONTH)
    await events(await handle(post(hostedCall()), deps(out.db, { hosted, fetch: fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN })).fetchImpl })))
    expect(out.month).toEqual({ spent: MONTH, bank: MONTH - 2920 })
    const s = (await (await handle(post({ op: 'status' }), deps(out.db, { hosted }))).json()) as { hosted: Record<string, unknown> }
    expect(s.hosted).toMatchObject({ used: 1, small: false, paused: false })
  })

  it('isn’t offered by a server without CrankHog’s key', async () => {
    const { db } = hostedRider(null, 0, { provider: 'anthropic', models: {} })
    const s = (await (await handle(post({ op: 'status' }), deps(db))).json()) as Record<string, unknown>
    expect(s.hosted).toBeUndefined()
    expect((await handle(post({ op: 'configure', provider: 'crankhog', deviceId: 'd1' }), deps(db))).status).toBe(400)
  })

  it('can be chosen like any provider, with no key and no model', async () => {
    const { db, vault } = hostedRider(null, 0, { provider: null, models: {} })
    expect((await handle(post({ op: 'configure', provider: 'crankhog', deviceId: 'd1' }), deps(db, { hosted }))).status).toBe(200)
    expect(JSON.parse(vault.get('ai.config')!)).toMatchObject({ provider: 'crankhog' })
    expect(await (await handle(post({ op: 'models', provider: 'crankhog' }), deps(db, { hosted }))).json()).toEqual({ models: [] })
  })

  it('sends nothing for a rider without a plan, or past due past the grace', async () => {
    for (const plan of [null, { active: false, status: 'canceled' }, { active: false, status: 'past_due' }]) {
      const { db, reserved } = hostedRider(plan)
      const p = fakeProvider(() => claude(['no']))
      const res = await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl }))
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ message: NO_PLAN, code: 'not-configured' })
      expect(p.calls).toEqual([])
      expect(reserved).toEqual([])
    }
  })

  it('holds the most the call may cost before it goes, then settles it at what Claude says it cost', async () => {
    const { db, reserved, settled, month } = hostedRider({ active: true })
    const p = fakeProvider(() => claude(['Ride easy.'], { model: HOSTED_MAIN }))
    const ev = await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl })))
    expect(ev.at(-1)).toMatchObject({ event: 'end', data: { text: 'Ride easy.', model: HOSTED_MAIN } })
    expect(new Headers(p.calls[0]!.init.headers).get('x-api-key')).toBe(HOSTED_KEY)
    // no refusal fallback on CrankHog's key: one attempt is the most a call bills, so the hold is half what it'd be
    expect(sentBody(p)).toMatchObject({ model: HOSTED_MAIN })
    expect(sentBody(p).fallbacks).toBeUndefined()
    expect(new Headers(p.calls[0]!.init.headers).get('anthropic-beta')).toBeNull()
    const estimate = estimateMicro(HOSTED_MAIN, chars(hostedCall()), 32_000)
    expect(reserved).toEqual([{ p_user: 'user-ray', p_period_start: PERIOD, p_micro: estimate, p_month_ceiling: MONTH, p_max_holds: HOSTED_IN_FLIGHT }])
    // input 1,200 × $2 + cache read 1,000 × $0.10 + output 42 × $10, per million tokens
    expect(settled).toEqual([{ p_hold: 'hold-1', p_micro: 2920, p_small: false }])
    expect(month.spent).toBe(2920)
  })

  it('never has more than two calls under way for a rider: calls at once can’t run past the ceiling', async () => {
    const { db, settled } = hostedRider({ active: true })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const p = fakeProvider(async () => (await gate, claude(['ok'], { model: HOSTED_MAIN })))
    const d = deps(db, { hosted, fetch: p.fetchImpl })
    const first = handle(post(hostedCall()), d)
    const second = handle(post(hostedCall()), d)
    const [a, b] = await Promise.all([first, second])
    const third = await handle(post(hostedCall()), d)
    expect(third.status).toBe(429)
    expect(((await third.json()) as { code: string }).code).toBe('budget')
    release()
    await Promise.all([events(a), events(b)])
    expect(settled).toHaveLength(2)
  })

  it('writes the app’s own short lines with Claude Haiku, without the fallback Haiku doesn’t have', async () => {
    const { db } = hostedRider({ active: true })
    const p = fakeProvider(() => claude(['{"lines":[]}'], { model: HOSTED_SMALL }))
    await events(await handle(post(hostedCall({ purpose: 'quip-pack', stream: false, tools: [], maxTokens: 8000, format: { name: 'quip_pack', anthropic: { type: 'json_schema', schema: { type: 'object' } } } })), deps(db, { hosted, fetch: p.fetchImpl })))
    expect(sentBody(p).model).toBe(HOSTED_SMALL)
    expect(sentBody(p).fallbacks).toBeUndefined()
    expect(HOSTED_MODEL['quip-pack']).toBe(HOSTED_SMALL)
    expect(HOSTED_MODEL.chat).toBe(HOSTED_MAIN)
  })

  it('moves to Haiku in the month’s last sixth, or when Sonnet’s most is more than is left, and stops when it’s all spent with the day it’s back', async () => {
    const past = hostedRider({ active: true }, Math.ceil(MONTH * (1 - HOSTED_SMALL_SHARE)) + 1)
    const p = fakeProvider(() => claude(['ok'], { model: HOSTED_SMALL }))
    await events(await handle(post(hostedCall()), deps(past.db, { hosted, fetch: p.fetchImpl })))
    expect(sentBody(p).model).toBe(HOSTED_SMALL)
    expect(past.settled[0]).toMatchObject({ p_small: true })

    // before the last sixth, but too little left for this big call's most on Sonnet: Haiku, still counted as main
    const big = hostedCall({ context: 'x'.repeat(60_000), messages: [{ role: 'user', content: 'y'.repeat(60_000) }] })
    const left = Math.ceil(MONTH * HOSTED_SMALL_SHARE) + 10_000
    expect(estimateMicro(HOSTED_MAIN, chars(big), 32_000)).toBeGreaterThan(left)
    const near = hostedRider({ active: true }, MONTH - left)
    const q = fakeProvider(() => claude(['ok'], { model: HOSTED_SMALL }))
    await events(await handle(post(big), deps(near.db, { hosted, fetch: q.fetchImpl })))
    expect(near.reserved.map((r) => r.p_micro)).toEqual([estimateMicro(HOSTED_MAIN, chars(big), 32_000), estimateMicro(HOSTED_SMALL, chars(big), 32_000)])
    expect(sentBody(q).model).toBe(HOSTED_SMALL)
    expect(near.settled[0]).toMatchObject({ p_small: false })

    const done = hostedRider({ active: true }, MONTH)
    const r = fakeProvider(() => claude(['no']))
    const res = await handle(post(hostedCall()), deps(done.db, { hosted, fetch: r.fetchImpl }))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ message: monthUsed('2027-01-16T11:58:00+00:00'), code: 'budget' })
    expect(monthUsed('2027-01-16T11:58:00+00:00')).toBe('That’s this month’s AI. It’s back on January 16.')
    expect(r.calls).toEqual([])
    const s = (await (await handle(post({ op: 'status' }), deps(done.db, { hosted }))).json()) as { configured: boolean; hosted: Record<string, unknown> }
    expect(s).toMatchObject({ configured: false, hosted: { used: 1, extra: 0, small: true, paused: true } })
  })

  it('keeps a past-due rider on Haiku while Paddle tries the card again', async () => {
    const { db } = hostedRider({ active: true, status: 'past_due', smallOnly: true })
    const p = fakeProvider(() => claude(['ok'], { model: HOSTED_SMALL }))
    await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl })))
    expect(sentBody(p).model).toBe(HOSTED_SMALL)
    const s = (await (await handle(post({ op: 'status' }), deps(db, { hosted }))).json()) as { hosted: { small: boolean } }
    expect(s.hosted.small).toBe(true)
  })

  it('keeps the whole hold for a call cut off before Claude said what it used, thinking and all', async () => {
    const { db, settled, reserved } = hostedRider({ active: true })
    const p = fakeProvider(() =>
      sse([
        { event: 'message_start', data: { type: 'message_start', message: { model: HOSTED_MAIN, usage: { input_tokens: 5000 } } } },
        { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
        { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'abcdef' } } },
        { event: 'error', data: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } },
      ]),
    )
    const ev = await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl })))
    expect(ev.at(-1)?.event).toBe('error')
    expect(settled).toEqual([{ p_hold: 'hold-1', p_micro: reserved[0]!.p_micro, p_small: false }])
  })

  it('settles at nothing a call Claude refused before it began', async () => {
    const { db, settled } = hostedRider({ active: true })
    const p = fakeProvider(() => new Response(JSON.stringify({ error: { message: 'Your credit balance is too low' } }), { status: 400 }))
    const ev = await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl })))
    expect(ev.at(-1)?.event).toBe('error')
    expect(settled).toEqual([{ p_hold: 'hold-1', p_micro: 0, p_small: false }])
  })

  it('never passes Anthropic’s own words to the rider: its key or its billing are CrankHog’s to fix', async () => {
    for (const reply of [() => new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 }), () => new Response(JSON.stringify({ error: { message: 'Your credit balance is too low. Go to Plans & Billing' } }), { status: 400 })]) {
      const { db } = hostedRider({ active: true })
      const ev = await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: fakeProvider(reply).fetchImpl })))
      expect(ev.at(-1)).toMatchObject({ event: 'error', data: { code: 'provider' } })
      expect(String(ev.at(-1)!.data.message)).not.toMatch(/API key|Plans|credit/)
    }
  })

  it('refuses a call too big for CrankHog’s AI, holding and sending nothing', async () => {
    const { db, reserved } = hostedRider({ active: true })
    const p = fakeProvider(() => claude(['no']))
    const res = await handle(post(hostedCall({ context: 'x'.repeat(50_000), messages: Array.from({ length: 5 }, () => ({ role: 'user', content: 'y'.repeat(55_000) })) })), deps(db, { hosted, fetch: p.fetchImpl }))
    expect(res.status).toBe(413)
    expect(reserved).toEqual([])
    expect(p.calls).toEqual([])
    expect(MAX_HOSTED_INPUT).toBeLessThan(1_000_000)
  })

  it('never calls with CrankHog’s key for a rider who allowed only their own provider', async () => {
    const { db } = hostedRider({ active: true })
    const p = fakeProvider(() => claude(['no']))
    const res = await handle(post(chatCall()), deps(db, { hosted, fetch: p.fetchImpl }))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { code: string }).code).toBe('provider-changed')
    expect(p.calls).toEqual([])
  })

  it('keeps the worker for the settling once the app has gone', async () => {
    const { db } = hostedRider({ active: true })
    const kept: Promise<unknown>[] = []
    const p = fakeProvider(() => claude(['ok'], { model: HOSTED_MAIN }))
    await events(await handle(post(hostedCall()), deps(db, { hosted, fetch: p.fetchImpl, waitUntil: (w) => void kept.push(w) })))
    expect(kept).toHaveLength(1)
  })

  it('costs every model it may meet, a long Haiku prompt at its higher rate, an unknown model as the dearest, and each attempt of a fallback', () => {
    const base = { chars: 0, sent: true, started: true, done: true, inputKnown: true }
    expect(costMicro({ ...base, model: 'claude-haiku-5-5', usage: { inputTokens: 1000, outputTokens: 100 } })).toBe(150)
    expect(costMicro({ ...base, model: 'claude-haiku-5-5', usage: { inputTokens: 100_000, cacheReadTokens: 10, outputTokens: 0 } })).toBe(Math.ceil(5 * (100_000 * 0.1 + 10 * 0.01)))
    expect(costMicro({ ...base, model: 'claude-sonnet-5-5', usage: { cacheWriteTokens: 1000 } })).toBe(2500)
    expect(costMicro({ ...base, model: 'claude-mystery-9', usage: { inputTokens: 1 } })).toBe(8)
    // declined on Sonnet, answered by Opus: both attempts, each at its own prices
    expect(
      costMicro({ ...base, model: 'claude-opus-5-5', usage: { inputTokens: 100, outputTokens: 10 }, iterations: [{ model: 'claude-sonnet-5-5', usage: { inputTokens: 100, outputTokens: 5 } }, { model: 'claude-opus-5-5', usage: { inputTokens: 100, outputTokens: 10 } }] }),
    ).toBe(100 * 2 + 5 * 10 + 100 * 4 + 10 * 20)
    // a token for every byte of prompt, written to the cache, and all the output (one attempt: no fallback on CrankHog's key)
    expect(estimateMicro(HOSTED_MAIN, 1000, 1000)).toBe(1000 * 2.5 + 1000 * 10)
    expect(estimateMicro(HOSTED_SMALL, 1000, 1000)).toBe(1000 * 0.125 + 1000 * 0.5)
    // Haiku's long-prompt rate past 100,000 tokens
    expect(estimateMicro(HOSTED_SMALL, 200_000, 0)).toBe(5 * 200_000 * 0.125)
  })

  it('counts a prompt in bytes, which no text has fewer of than tokens', () => {
    const req = readCall(hostedCall({ messages: [{ role: 'user', content: '速い🚴' }] })) as CallRequest
    expect(inputBytes(req)).toBeGreaterThan(inputBytes(readCall(hostedCall({ messages: [{ role: 'user', content: 'abc' }] })) as CallRequest))
    expect(inputBytes(req)).toBe(new TextEncoder().encode(PURPOSE_SYSTEM.chat).byteLength + new TextEncoder().encode('速い🚴').byteLength + new TextEncoder().encode(JSON.stringify(req.tools)).byteLength)
  })

  it('settles each way a call can end', () => {
    const seen = (over: object = {}) => ({ model: HOSTED_MAIN, usage: {}, chars: 0, sent: true, started: true, done: false, inputKnown: false, ...over })
    const c = { hold: 900_000, bytes: 100_000, maxTokens: 32_000, stopped: false, aborted: false, seconds: 2 }
    // finished: what Claude said
    expect(settledCost(seen({ done: true, inputKnown: true, usage: { inputTokens: 100, outputTokens: 10 } }), c)).toBe(300)
    // never sent: nothing
    expect(settledCost(seen({ sent: false, started: false }), { ...c, stopped: true, aborted: true })).toBe(0)
    // stopped before Claude said what the prompt came to: the prompt's most, and output for the time it ran
    expect(settledCost(seen({ started: false }), { ...c, stopped: true, aborted: true })).toBe(estimateMicro(HOSTED_MAIN, 100_000, 2 * TOKENS_PER_SECOND))
    expect(settledCost(seen(), { ...c, stopped: true, aborted: true })).toBe(100_000 * 2.5 + 300 * 10)
    expect(settledCost(seen(), { ...c, stopped: true, aborted: true })).toBeLessThan(c.hold)
    // refused before it began: nothing; never begun because it was cut off waiting: the hold
    expect(settledCost(seen({ started: false }), c)).toBe(0)
    expect(settledCost(seen({ started: false }), { ...c, aborted: true })).toBe(900_000)
    // begun, nothing said of what it used: the hold
    expect(settledCost(seen(), c)).toBe(900_000)
    // stopped by the rider two seconds in: its prompt, and output for two seconds
    expect(settledCost(seen({ inputKnown: true, usage: { inputTokens: 5000, cacheReadTokens: 1000 } }), { ...c, stopped: true, aborted: true })).toBe(5000 * 2 + 1000 * 0.1 + 2 * TOKENS_PER_SECOND * 10)
    // cut off otherwise: the most it could have cost, at least the hold
    expect(settledCost(seen({ inputKnown: true, usage: { inputTokens: 5000 } }), c)).toBe(900_000)
    expect(settledCost(seen({ inputKnown: true, usage: { inputTokens: 500_000 } }), c)).toBe(500_000 * 2 + 32_000 * 10)
  })

  it('holds nothing for a call refused before it goes: no plan, too big, cancelled, the day’s cap, a bad format', async () => {
    const capped = hostedRider({ active: true })
    capped.db.rpc = ((orig) => async <T,>(fn: string, args: Record<string, unknown>) => (fn === 'ai_count_call' ? (null as T) : orig<T>(fn, args)))(capped.db.rpc.bind(capped.db))
    expect((await handle(post(hostedCall()), deps(capped.db, { hosted }))).status).toBe(429)
    expect(capped.reserved).toEqual([])

    const gone = hostedRider({ active: true })
    const ac = new AbortController()
    ac.abort()
    expect((await handle(post(hostedCall(), 'jwt-ray', ac.signal), deps(gone.db, { hosted }))).status).toBe(400)
    expect(gone.reserved).toEqual([])

    const badFormat = hostedRider({ active: true })
    expect((await handle(post(hostedCall({ purpose: 'workout', tools: [], format: { name: 'w', openai: { type: 'json_schema' } } })), deps(badFormat.db, { hosted }))).status).toBe(400)
    expect(badFormat.reserved).toEqual([])
  })

  it('settles at nothing a call whose app left between the hold and the asking', async () => {
    const { db, settled } = hostedRider({ active: true })
    const ac = new AbortController()
    const rpc = db.rpc.bind(db)
    db.rpc = async <T,>(fn: string, args: Record<string, unknown>) => {
      const r = await rpc<T>(fn, args)
      if (fn === 'ai_hosted_reserve') ac.abort()
      return r
    }
    const p = fakeProvider(() => claude(['never']))
    await handle(post(hostedCall(), 'jwt-ray', ac.signal), deps(db, { hosted, fetch: p.fetchImpl }))
    await vi.waitFor(() => expect(settled).toHaveLength(1))
    expect(settled[0]).toMatchObject({ p_micro: 0 })
    expect(p.calls).toEqual([])
  })

  it('charges a rider who stopped an answer for its prompt and the time it ran, not the whole hold', async () => {
    const { db, settled, reserved } = hostedRider({ active: true })
    let t = 1_000_000
    const enc = new TextEncoder()
    const p = fakeProvider(
      (call) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(ctrl) {
              ctrl.enqueue(enc.encode(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { model: HOSTED_MAIN, usage: { input_tokens: 4000, cache_read_input_tokens: 2000 } } })}\n\n`))
              call.init.signal!.addEventListener('abort', () => ctrl.error(new Error('aborted')))
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    )
    const ac = new AbortController()
    await handle(post(hostedCall(), 'jwt-ray', ac.signal), deps(db, { hosted, fetch: p.fetchImpl, now: () => t }))
    await vi.waitFor(() => expect(p.calls).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 10))
    t += 3000
    ac.abort()
    await vi.waitFor(() => expect(settled).toHaveLength(1))
    expect(settled[0]!.p_micro).toBe(4000 * 2 + 2000 * 0.1 + 3 * TOKENS_PER_SECOND * 10)
    expect(settled[0]!.p_micro as number).toBeLessThan(reserved[0]!.p_micro as number)
  })

  it('lets a past-due rider spend only a little, on Haiku, while Paddle tries the card again', async () => {
    const fresh = hostedRider({ active: true, status: 'past_due', smallOnly: true })
    const p = fakeProvider(() => claude(['ok'], { model: HOSTED_SMALL }))
    await events(await handle(post(hostedCall()), deps(fresh.db, { hosted, fetch: p.fetchImpl })))
    expect(fresh.reserved[0]).toMatchObject({ p_month_ceiling: HOSTED_GRACE_MICRO })
    const spent = hostedRider({ active: true, status: 'past_due', smallOnly: true }, HOSTED_GRACE_MICRO)
    const res = await handle(post(hostedCall()), deps(spent.db, { hosted }))
    expect(res.status).toBe(429)
    expect(((await res.json()) as { message: string }).message).toMatch(/payment didn’t go through/)
  })
})

describe('pictures in the coach chat', () => {
  const picture = { type: 'image/jpeg', data: 'aGk=' }
  const asked = (images: unknown, o: Record<string, unknown> = {}) => readCall(chatCall({ messages: [{ role: 'user', content: 'Read this', images }], ...o }))

  it('keeps the app’s limits', () => {
    expect([MAX_IMAGES, MAX_IMAGE_CHARS, MAX_IMAGES_CHARS]).toEqual([APP.MAX_IMAGES, APP.MAX_IMAGE_CHARS, APP.MAX_IMAGES_CHARS])
    expect(PICTURE_TOKENS).toBeGreaterThanOrEqual(APP.IMAGE_SIDE ** 2 / 750)
  })

  it('go to each provider before the words, in its own shape', () => {
    const req = asked([picture]) as CallRequest
    expect((anthropicBody(req, 'claude', 100).messages as { content: unknown }[])[0]!.content).toMatchObject([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'aGk=' } }, { type: 'text', text: 'Read this' }])
    expect((openaiBody(req, 'gpt', 100).input as unknown[])[0]).toEqual({ role: 'user', content: [{ type: 'input_image', image_url: 'data:image/jpeg;base64,aGk=', detail: 'high' }, { type: 'input_text', text: 'Read this' }] })
  })

  it('are only the rider’s, only in the chat, and only so many and so big', () => {
    expect(asked([{ ...picture, type: 'image/svg+xml' }])).toBe('images')
    expect(asked([{ ...picture, data: 'https://x.co/a.jpg' }])).toBe('images')
    expect(asked(Array(5).fill(picture))).toBe('images')
    expect(asked([{ ...picture, data: 'A'.repeat(MAX_IMAGE_CHARS + 1) }])).toBe('images')
    expect(asked([picture], { purpose: 'debrief', tools: undefined })).toBe('images')
    expect(readCall(chatCall({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', images: [picture] }] }))).toBe('images')
    const full = { role: 'user', content: 'a', images: Array(4).fill({ ...picture, data: 'A'.repeat(MAX_IMAGE_CHARS) }) }
    expect(typeof readCall(chatCall({ messages: [full] }))).toBe('object')
    expect(readCall(chatCall({ messages: [full, { role: 'user', content: 'b', images: [picture] }] }))).toBe('images')
  })

  it('cost what they’re billed as, never their size', () => {
    const big = { ...picture, data: 'A'.repeat(MAX_IMAGE_CHARS) }
    expect(inputBytes(asked([big, big]) as CallRequest) - inputBytes(asked([]) as CallRequest)).toBe(2 * PICTURE_TOKENS)
  })
})

describe('ai: a coach reply kept for an app that went away', () => {
  /** The rider's kept replies, as the migration's functions keep them. */
  function keeping(over: { table?: boolean } = {}) {
    const r = anthropicRider()
    const rows = new Map<string, { state: string; reply: unknown; age: number }>()
    const rpc = r.db.rpc.bind(r.db)
    r.db.rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      if (!fn.startsWith('ai_reply_')) return rpc<T>(fn, args)
      if (over.table === false) throw new Error(`${fn}: 404`)
      const k = `${args.p_user as string}/${args.p_id as string}`
      const row = rows.get(k)
      if (fn === 'ai_reply_get') return (row ?? null) as T
      if (fn === 'ai_reply_drop') rows.set(k, { state: 'dropped', reply: null, age: 0 })
      else if (fn === 'ai_reply_done') {
        if (row?.state === 'running') Object.assign(row, { state: 'done', reply: args.p_reply })
      } else {
        if (row) return false as T
        rows.set(k, { state: 'running', reply: null, age: 0 })
        return true as T
      }
      return null as T
    }
    return { ...r, rows }
  }
  const ask = (d: Deps, op: string, id = 'stream-1', jwt = 'jwt-ray') => handle(post({ op, id }, jwt), d).then((r) => r.json())
  /** A provider that answers when told to, or fails once its call is aborted. */
  function slow() {
    let go!: () => void
    const ready = new Promise<void>((r) => (go = r))
    let aborted = false
    const p = fakeProvider(async (c) => {
      c.init.signal!.addEventListener('abort', () => (aborted = true))
      await Promise.race([ready, new Promise((_, no) => c.init.signal!.addEventListener('abort', () => no(new Error('aborted'))))])
      return claude(['All ', 'of it'])
    })
    return { ...p, go, aborted: () => aborted }
  }

  it('finishes it once the line has gone, hands it over, and lets go of it', async () => {
    const { db } = keeping()
    const p = slow()
    const work: Promise<unknown>[] = []
    const d = deps(db, { fetch: p.fetchImpl, stopCheckMs: 5, waitUntil: (w) => void work.push(w) })
    const ctrl = new AbortController()
    const res = await handle(post(chatCall({ keep: 'stream-1' }), 'jwt-ray', ctrl.signal), d)
    // the phone locks
    ctrl.abort()
    await res.body!.cancel()
    expect(await ask(d, 'reply')).toEqual({ state: 'running' })
    await new Promise((r) => setTimeout(r, 20))
    expect(p.aborted()).toBe(false)
    p.go()
    await Promise.all(work)
    expect(await ask(d, 'reply')).toMatchObject({ state: 'done', event: 'end', data: { text: 'All of it' } })
    // nobody else's to read
    const other = deps({ ...db, user: async () => 'user-other' }, {})
    expect(await ask(other, 'reply')).toEqual({ state: 'none' })
    await ask(d, 'drop')
    expect(await ask(d, 'reply')).toEqual({ state: 'none' })
  })

  it('starts one whose phone locked before it began, and stops one the rider stopped', async () => {
    const { db } = keeping()
    const early = new AbortController()
    early.abort()
    const quick = deps(db, { fetch: fakeProvider(() => claude(['Yes'])).fetchImpl })
    await (await handle(post(chatCall({ keep: 'locked-1' }), 'jwt-ray', early.signal), quick)).text()
    expect(await ask(quick, 'reply', 'locked-1')).toMatchObject({ state: 'done', data: { text: 'Yes' } })
    // stopped: the app's line goes, and it says so
    const p = slow()
    const work: Promise<unknown>[] = []
    const d = deps(db, { fetch: p.fetchImpl, stopCheckMs: 5, waitUntil: (w) => void work.push(w) })
    const res = await handle(post(chatCall({ keep: 'stream-1' })), d)
    await ask(d, 'drop')
    await res.body!.cancel()
    await Promise.all(work)
    expect(p.aborted()).toBe(true)
    // and one whose Stop got here first is never sent
    await ask(d, 'drop', 'stream-2')
    const before = p.calls.length
    expect((await handle(post(chatCall({ keep: 'stream-2' })), d)).status).toBe(400)
    expect(p.calls).toHaveLength(before)
  })

  it('keeps why it failed, gives up on one whose worker died, and keeps nothing but the coach chat', async () => {
    const { db, rows } = keeping()
    const d = deps(db, { fetch: fakeProvider(() => new Response('{"error":{"message":"no"}}', { status: 401 })).fetchImpl, maxCallMs: 1000 })
    await (await handle(post(chatCall({ keep: 'stream-1' })), d)).text()
    expect(await ask(d, 'reply')).toMatchObject({ state: 'done', event: 'error', data: { code: 'auth' } })
    rows.set('user-ray/stream-9', { state: 'running', reply: null, age: 60 })
    expect(await ask(d, 'reply', 'stream-9')).toEqual({ state: 'none' })
    await (await handle(post(chatCall({ purpose: 'debrief', tools: [], keep: 'debrief-1' })), d)).text()
    expect(rows.has('user-ray/debrief-1')).toBe(false)
    expect((await handle(post({ op: 'reply', id: '../x' }), d)).status).toBe(400)
  })

  it('answers as before on a server without the table yet, and stops when the app goes', async () => {
    const { db } = keeping({ table: false })
    const evs = await events(await handle(post(chatCall({ keep: 'stream-1' })), deps(db, { fetch: fakeProvider(() => claude(['Hi'])).fetchImpl })))
    expect(evs.at(-1)).toMatchObject({ event: 'end', data: { text: 'Hi' } })
    const p = slow()
    const res = await handle(post(chatCall({ keep: 'stream-1' })), deps(db, { fetch: p.fetchImpl }))
    await vi.waitFor(() => expect(p.calls).toHaveLength(1))
    await res.body!.cancel()
    expect(p.aborted()).toBe(true)
  })
})
