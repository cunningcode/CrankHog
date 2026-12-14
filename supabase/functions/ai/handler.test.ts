import { afterEach, describe, expect, it, vi } from 'vitest'
import { PURPOSE_SYSTEM } from '../../../src/core/ai/purposes'
import { PURPOSE_DEFAULTS } from '../../../src/core/ai/types'
import { DEFAULT_MODEL as MAC_DEFAULT_MODEL, outputLimitIn as macOutputLimitIn } from '../../../src/main/ai/provider'
import { GROK, OPENAI } from '../../../src/main/ai/providers/openai'
import { CHAT_MODEL, DEFAULT_MODEL, MAX_OUTPUT_TOKENS, MAX_SYSTEM, PURPOSES, PURPOSE_MAX_TOKENS, handle, outputLimitIn, readCall, type Db, type Deps, type ProviderUrls } from './handler'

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
    expect(evs.at(-1)).toEqual({ event: 'error', data: { code: 'timeout', message: 'The AI took longer than CrankHog’s server allows (0 s). Ask something narrower, or use the Mac app for long jobs.' } })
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
