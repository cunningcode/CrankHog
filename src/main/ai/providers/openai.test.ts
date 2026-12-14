import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { toStrictJsonSchema } from 'openai/lib/transform'
import { zodTextFormat } from 'openai/helpers/zod'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AI_SCHEMAS, GeneratedWorkoutSchema } from '@core/ai/schemas'
import { strictJsonSchema, strictTextFormat } from '@core/ai/strict-schema'
import { GROK, OPENAI, OpenAiProvider, type OpenAiFlavor } from './openai'

describe('OpenAI-compatible flavours', () => {
  it('keeps each service to its own chat models', () => {
    const ids = ['gpt-5', 'gpt-image-1', 'o4-mini', 'grok-4.7', 'grok-imagine-image', 'grok-2-vision', 'text-embedding-3']
    expect(ids.filter(OPENAI.chatModel)).toEqual(['gpt-5', 'o4-mini'])
    expect(ids.filter(GROK.chatModel)).toEqual(['grok-4.7'])
  })

  it('points Grok at xAI and names it in errors', () => {
    expect(GROK.baseURL).toBe('https://api.x.ai/v1')
    expect(new OpenAiProvider({ apiKey: 'xai-test' }, GROK).id).toBe('grok')
    expect(() => new OpenAiProvider({}, GROK)).toThrow(/xAI/)
    expect(new OpenAiProvider({ apiKey: 'sk-test' }).id).toBe('openai')
  })
})

describe('a model that allows less output than asked', () => {
  it('is asked once more at the limit its refusal names', async () => {
    const asked: number[] = []
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        const max = (JSON.parse(body) as { max_output_tokens: number }).max_output_tokens
        asked.push(max)
        res.setHeader('content-type', 'application/json')
        if (max > 16_384) {
          res.statusCode = 400
          res.end(JSON.stringify({ error: { message: `max_output_tokens is too large: ${max}. This model supports at most 16384 completion tokens, whereas you provided ${max}.`, type: 'invalid_request_error', param: 'max_output_tokens', code: null } }))
          return
        }
        const text = JSON.stringify({ name: 'Tempo' })
        res.end(JSON.stringify({ id: 'resp_1', object: 'response', created_at: 0, model: 'gpt-4o-mini', status: 'completed', output: [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }] }))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const p = new OpenAiProvider({ apiKey: 'sk-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` })
      const out = await p.structured({ system: 's', messages: [{ role: 'user', content: 'hi' }], maxTokens: 32_000 }, z.object({ name: z.string() }), 'plan_import', { model: 'gpt-4o-mini', signal: new AbortController().signal, timeoutMs: 5000 })
      expect(out.value).toEqual({ name: 'Tempo' })
      expect(asked).toEqual([32_000, 16_384])
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
})

describe('the coach chat’s tools', () => {
  it('are offered as functions, and a streamed function call comes back as a tool call', async () => {
    const { COACH_TOOLS } = await import('@core/ai/coach-tools')
    let body: { tools?: { type: string; name: string; strict: boolean; parameters: { type: string } }[] } = {}
    const events = [
      { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'Moving it.', sequence_number: 1, logprobs: [] },
      {
        type: 'response.output_item.done',
        output_index: 1,
        sequence_number: 2,
        item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'propose_changes', arguments: '{"summary":"Move","actions":[{"type":"move","ref":"c1","to":"2026-11-20"}]}', status: 'completed' },
      },
      { type: 'response.completed', sequence_number: 3, response: { id: 'resp_1', object: 'response', created_at: 0, model: 'gpt-5', status: 'completed', output: [] } },
    ]
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c.toString()))
      req.on('end', () => {
        body = JSON.parse(raw) as typeof body
        res.setHeader('content-type', 'text/event-stream')
        for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
        res.end()
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const p = new OpenAiProvider({ apiKey: 'sk-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` })
      const deltas: string[] = []
      const out = await p.stream({ system: 's', messages: [{ role: 'user', content: 'move it' }], tools: COACH_TOOLS }, { model: 'gpt-5', signal: new AbortController().signal, timeoutMs: 5000 }, (d) => deltas.push(d))
      expect(body.tools?.map((t) => [t.type, t.name, t.strict, t.parameters.type])).toEqual([
        ['function', 'propose_changes', false, 'object'],
        ['function', 'draft_plan', false, 'object'],
        ['function', 'revise_plan', false, 'object'],
      ])
      expect(deltas).toEqual(['Moving it.'])
      expect(out).toMatchObject({ text: 'Moving it.', model: 'gpt-5', toolCalls: [{ name: 'propose_changes', input: { summary: 'Move', actions: [{ type: 'move' }] } }] })
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
})

/** An OpenAI stream served from `events`. */
async function streamFrom(events: { type: string }[]) {
  const server = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.setHeader('content-type', 'text/event-stream')
      for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
      res.end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    const p = new OpenAiProvider({ apiKey: 'sk-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` })
    return await p.stream({ system: 's', messages: [{ role: 'user', content: 'take off the other races' }] }, { model: 'gpt-5', signal: new AbortController().signal, timeoutMs: 5000 }, () => {})
  } finally {
    await new Promise((r) => server.close(r))
  }
}

const call = (n: number, args: string, status?: string) => ({
  type: 'response.output_item.done',
  output_index: n,
  sequence_number: n,
  item: { type: 'function_call', id: `fc_${n}`, call_id: `call_${n}`, name: 'propose_changes', arguments: args, ...(status ? { status } : {}) },
})
const ended = (status: 'completed' | 'incomplete') => ({
  type: `response.${status}`,
  sequence_number: 9,
  response: { id: 'resp_3', object: 'response', created_at: 0, model: 'gpt-5', status, ...(status === 'incomplete' ? { incomplete_details: { reason: 'max_output_tokens' } } : {}), output: [] },
})

describe('a streamed call', () => {
  const whole = '{"summary":"Drop one","actions":[{"type":"remove_day_mark","ref":"m1"}]}'
  it('cut off by the output limit is left out, and the finished ones stay', async () => {
    const out = await streamFrom([call(1, whole, 'completed'), call(2, '{"summary":"Drop both","actions":[{"type":"remove', 'incomplete'), ended('incomplete')])
    expect(out).toEqual({ text: '', model: 'gpt-5', cutOff: true, toolCalls: [{ name: 'propose_changes', input: JSON.parse(whole) }] })
    // stopped at the limit, a call that doesn't say it finished isn't trusted either
    expect((await streamFrom([call(1, whole), ended('incomplete')])).toolCalls).toBeUndefined()
  })

  it('with no status, from a service that leaves it out, counts when the reply finished', async () => {
    expect((await streamFrom([call(1, whole), ended('completed')])).toolCalls).toEqual([{ name: 'propose_changes', input: JSON.parse(whole) }])
  })
})

describe('a streamed reply', () => {
  it('is asked again at the model’s own output limit, and says when it stopped there', async () => {
    const asked: number[] = []
    const events = [
      { type: 'response.incomplete', sequence_number: 1, response: { id: 'resp_2', object: 'response', created_at: 0, model: 'gpt-4o-mini', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] } },
    ]
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c.toString()))
      req.on('end', () => {
        const max = (JSON.parse(raw) as { max_output_tokens: number }).max_output_tokens
        asked.push(max)
        if (max > 16_384) {
          res.statusCode = 400
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: { message: `max_output_tokens is too large: ${max}. This model supports at most 16384 completion tokens, whereas you provided ${max}.`, type: 'invalid_request_error', param: 'max_output_tokens', code: null } }))
          return
        }
        res.setHeader('content-type', 'text/event-stream')
        for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
        res.end()
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const p = new OpenAiProvider({ apiKey: 'sk-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` })
      const out = await p.stream({ system: 's', messages: [{ role: 'user', content: 'take off the other races' }], maxTokens: 32_000 }, { model: 'gpt-4o-mini', signal: new AbortController().signal, timeoutMs: 5000 }, () => {})
      expect(asked).toEqual([32_000, 16_384])
      expect(out).toEqual({ text: '', model: 'gpt-4o-mini', cutOff: true })
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
})

describe('a structured answer', () => {
  const ids = Object.keys(AI_SCHEMAS) as (keyof typeof AI_SCHEMAS)[]

  it.each(ids)('for %s goes with a schema the SDK’s own strict rules have nothing to change in or refuse', (id) => {
    const schema = strictJsonSchema(AI_SCHEMAS[id])
    expect(toStrictJsonSchema(schema)).toEqual(schema)
  })

  it.each(ids.filter((id) => id !== 'workout'))('for %s goes exactly as the SDK’s helper sent it before', (id) => {
    const name = id.replace(/-/g, '_')
    expect(strictTextFormat(AI_SCHEMAS[id], name)).toEqual(JSON.parse(JSON.stringify(zodTextFormat(AI_SCHEMAS[id], name))))
  })

  it('for a workout is one the SDK’s helper refuses, for its optional cadence and labels', () => {
    expect(() => zodTextFormat(GeneratedWorkoutSchema, 'workout')).toThrow(/uses `\.optional\(\)` without `\.nullable\(\)`/)
  })

  it.each([OPENAI, GROK])('creates a workout over $name: strict schema out, a null cadence and label back as none', async (flavor: OpenAiFlavor) => {
    let body: { text?: { format?: unknown } } = {}
    const answer = {
      name: 'Sweet spot 2x10',
      description: 'Two blocks just under threshold.',
      tags: [],
      segments: [
        { kind: 'ramp', role: 'warmup', durationS: 600, from: 0.5, to: 0.75, label: null },
        { kind: 'steady', durationS: 600, power: 0.9, cadence: null, label: null },
        { kind: 'steady', durationS: 600, power: 0.9, cadence: 88, label: 'Second' },
        { kind: 'ramp', role: 'cooldown', durationS: 300, from: 0.6, to: 0.4, label: null },
      ],
      cues: [],
    }
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c.toString()))
      req.on('end', () => {
        body = JSON.parse(raw) as typeof body
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ id: 'resp_1', object: 'response', created_at: 0, model: 'm-1', status: 'completed', output: [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(answer), annotations: [] }] }] }))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const p = new OpenAiProvider({ apiKey: 'sk-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` }, flavor)
      const out = await p.structured({ system: 's', messages: [{ role: 'user', content: '2x10 sweet spot' }] }, GeneratedWorkoutSchema, 'workout', { model: 'm-1', signal: new AbortController().signal, timeoutMs: 5000 })
      expect(body.text?.format).toEqual(strictTextFormat(GeneratedWorkoutSchema, 'workout'))
      expect(GeneratedWorkoutSchema.parse(out.value).segments).toEqual([
        { kind: 'ramp', role: 'warmup', durationS: 600, from: 0.5, to: 0.75 },
        { kind: 'steady', durationS: 600, power: 0.9 },
        { kind: 'steady', durationS: 600, power: 0.9, cadence: 88, label: 'Second' },
        { kind: 'ramp', role: 'cooldown', durationS: 300, from: 0.6, to: 0.4 },
      ])
      expect(out.raw).toBe(JSON.stringify(answer))
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
})
