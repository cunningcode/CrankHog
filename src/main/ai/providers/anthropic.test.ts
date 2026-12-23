import { describe, expect, it } from 'vitest'
import { toolCallsOf } from './anthropic'

describe('toolCallsOf', () => {
  it('takes the tool_use blocks from a reply, in order, and nothing else', () => {
    const content = [
      { type: 'thinking', thinking: '…' },
      { type: 'text', text: 'Here you go.' },
      { type: 'tool_use', id: 'tu_1', name: 'propose_changes', input: { summary: 's', actions: [] } },
      { type: 'tool_use', id: 'tu_2', name: 'draft_plan', input: { name: 'Plan' } },
    ]
    expect(toolCallsOf(content)).toEqual([
      { name: 'propose_changes', input: { summary: 's', actions: [] } },
      { name: 'draft_plan', input: { name: 'Plan' } },
    ])
    expect(toolCallsOf([{ type: 'text' }])).toEqual([])
  })
})

describe('the coach chat’s tools on Claude', () => {
  it('are offered as tools, and a streamed tool_use comes back as a tool call', async () => {
    const { createServer } = await import('node:http')
    const { COACH_TOOLS } = await import('@core/ai/coach-tools')
    const { AnthropicProvider } = await import('./anthropic')
    let body: { tools?: { name: string; input_schema: { type: string } }[]; tool_choice?: unknown } = {}
    const input = JSON.stringify({ summary: 'Rest', actions: [{ type: 'days_off', kind: 'rest', from: '2026-11-20', to: '2026-11-20' }] })
    const events: [string, unknown][] = [
      ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Take Friday off.' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu_1', name: 'propose_changes', input: {} } }],
      ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: input.slice(0, 20) } }],
      ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: input.slice(20) } }],
      ['content_block_stop', { type: 'content_block_stop', index: 1 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 40 } }],
      ['message_stop', { type: 'message_stop' }],
    ]
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c.toString()))
      req.on('end', () => {
        body = JSON.parse(raw) as typeof body
        res.setHeader('content-type', 'text/event-stream')
        for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
        res.end()
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const before = process.env.ANTHROPIC_BASE_URL
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const deltas: string[] = []
      const out = await new AnthropicProvider({ apiKey: 'sk-ant-test' }).stream(
        { system: 's', messages: [{ role: 'user', content: 'I need a rest' }], tools: COACH_TOOLS },
        { model: 'claude-opus-5-5', signal: new AbortController().signal, timeoutMs: 5000 },
        (d) => deltas.push(d),
      )
      expect(body.tools?.map((t) => [t.name, t.input_schema.type])).toEqual([
        ['propose_changes', 'object'],
        ['draft_plan', 'object'],
        ['revise_plan', 'object'],
      ])
      expect(body.tool_choice).toEqual({ type: 'auto' })
      expect(deltas).toEqual(['Take Friday off.'])
      expect(out.text).toBe('Take Friday off.')
      expect(out.toolCalls).toEqual([{ name: 'propose_changes', input: JSON.parse(input) }])
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_BASE_URL
      else process.env.ANTHROPIC_BASE_URL = before
      await new Promise((r) => server.close(r))
    }
  })
})

/** A Claude stream served from `events`, and the max_tokens it was asked with. */
async function streamFrom(events: [string, unknown][], maxTokens = 32_000) {
  const { createServer } = await import('node:http')
  const { AnthropicProvider } = await import('./anthropic')
  let asked = 0
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c: Buffer) => (raw += c.toString()))
    req.on('end', () => {
      asked = (JSON.parse(raw) as { max_tokens: number }).max_tokens
      res.setHeader('content-type', 'text/event-stream')
      for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
      res.end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const before = process.env.ANTHROPIC_BASE_URL
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  try {
    const out = await new AnthropicProvider({ apiKey: 'sk-ant-test' }).stream(
      { system: 's', messages: [{ role: 'user', content: 'take off the other races' }], maxTokens },
      { model: 'claude-opus-5-5', signal: new AbortController().signal, timeoutMs: 5000 },
      () => {},
    )
    return { out, asked }
  } finally {
    if (before === undefined) delete process.env.ANTHROPIC_BASE_URL
    else process.env.ANTHROPIC_BASE_URL = before
    await new Promise((r) => server.close(r))
  }
}

const start: [string, unknown] = ['message_start', { type: 'message_start', message: { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }]
const stopAt = (reason: string): [string, unknown][] => [
  ['message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 32000 } }],
  ['message_stop', { type: 'message_stop' }],
]
const toolUse = (index: number, id: string, json: string): [string, unknown][] => [
  ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id, name: 'propose_changes', input: {} } }],
  ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: json } }],
  ['content_block_stop', { type: 'content_block_stop', index }],
]

describe('a reply that runs out of room', () => {
  it('comes back cut off with no words when it thought past its budget', async () => {
    const { out, asked } = await streamFrom([
      start,
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ...stopAt('max_tokens'),
    ])
    expect(asked).toBe(32_000)
    expect(out.text).toBe('')
    expect(out.toolCalls).toBeUndefined()
    expect(out.cutOff).toBe(true)
  })

  it('never hands on the call it was still writing, only the ones it finished', async () => {
    const whole = JSON.stringify({ summary: 'Drop one', actions: [{ type: 'remove_day_mark', ref: 'm1' }] })
    // the second call stopped part way through its list of changes: what had arrived still reads as JSON
    const cut = '{"summary":"Drop both","actions":[{"type":"remove_day_mark","ref":"m1"}'
    const { out } = await streamFrom([
      start,
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Clearing them.' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ...toolUse(1, 'tu_1', whole),
      ...toolUse(2, 'tu_2', cut),
      ...stopAt('max_tokens'),
    ])
    expect(out).toMatchObject({ text: 'Clearing them.', cutOff: true, toolCalls: [{ name: 'propose_changes', input: JSON.parse(whole) }] })
    // stopped for the call, as a reply with a call does, the last one is whole and stays
    const done = await streamFrom([start, ...toolUse(0, 'tu_3', whole), ...stopAt('tool_use')])
    expect(done.out.toolCalls).toEqual([{ name: 'propose_changes', input: JSON.parse(whole) }])
    expect(done.out.cutOff).toBeUndefined()
  })
})

describe('the prompt cache on Claude', () => {
  it('caches the system prompt, then the context, and the history up to a chat’s last message', async () => {
    const { messagesOf, systemBlocks } = await import('./anthropic')
    const req = { system: 'SYS', context: 'CTX', messages: [{ role: 'user' as const, content: 'a' }, { role: 'assistant' as const, content: 'b' }, { role: 'user' as const, content: 'c' }] }
    expect(systemBlocks(req)).toEqual([
      { type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'CTX', cache_control: { type: 'ephemeral' } },
    ])
    expect(messagesOf(req)).toEqual([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: [{ type: 'text', text: 'c', cache_control: { type: 'ephemeral' } }] },
    ])
  })

  it('marks no message of a one-off call', async () => {
    const { messagesOf, systemBlocks } = await import('./anthropic')
    const req = { system: 'SYS', messages: [{ role: 'user' as const, content: 'a' }] }
    expect(systemBlocks(req)).toHaveLength(1)
    expect(messagesOf(req)).toEqual([{ role: 'user', content: 'a' }])
  })

  it('agrees with CrankHog’s server on which models have a server-side fallback', async () => {
    const { hasServerFallback } = await import('./anthropic')
    const server = await import('../../../../supabase/functions/ai/handler')
    for (const m of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-haiku-4-5']) expect(hasServerFallback(m)).toBe(server.hasServerFallback(m))
    expect(hasServerFallback('claude-haiku-5-5')).toBe(false)
  })
})

describe('a message with a picture', () => {
  const messages = [{ role: 'user' as const, content: 'Read this', images: [{ type: 'image/jpeg' as const, data: 'aGk=' }] }]

  it('goes to Claude picture first, and is still marked for the cache in a chat', async () => {
    const { messagesOf } = await import('./anthropic')
    const picture = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'aGk=' } }
    expect(messagesOf({ system: '', messages })).toEqual([{ role: 'user', content: [picture, { type: 'text', text: 'Read this' }] }])
    expect(messagesOf({ system: '', context: 'x', messages })).toEqual([{ role: 'user', content: [picture, { type: 'text', text: 'Read this', cache_control: { type: 'ephemeral' } }] }])
  })

  it('goes to OpenAI and Grok as a data URL, and leaves plain messages plain', async () => {
    const { inputOf } = await import('./openai')
    expect(inputOf({ messages: [...messages, { role: 'assistant', content: 'ok' }] })).toEqual([
      { role: 'user', content: [{ type: 'input_image', image_url: 'data:image/jpeg;base64,aGk=', detail: 'high' }, { type: 'input_text', text: 'Read this' }] },
      { role: 'assistant', content: 'ok' },
    ])
  })
})
