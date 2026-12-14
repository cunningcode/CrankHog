import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { describe, expect, it } from 'vitest'
import { COACH_TOOLS, toolJsonSchema } from '@core/ai/coach-tools'
import { PURPOSE_SYSTEM } from '@core/ai/purposes'
import { strictTextFormat } from '@core/ai/strict-schema'
import { AI_SCHEMAS, type AiSchemaId } from '@core/ai/schemas'
import { PURPOSE_DEFAULTS } from '@core/ai/types'
import { callFor, outputFormat } from './ai-request'

describe('what the web and iPhone apps send for a call', () => {
  it('is what the Mac sends: the purpose’s prompt and limits', () => {
    const c = callFor('anthropic', 'debrief', [{ role: 'user', content: 'ride' }], { stream: true })
    expect(c).toEqual({
      provider: 'anthropic',
      purpose: 'debrief',
      stream: true,
      system: PURPOSE_SYSTEM.debrief,
      messages: [{ role: 'user', content: 'ride' }],
      maxTokens: PURPOSE_DEFAULTS.debrief.maxTokens,
      effort: PURPOSE_DEFAULTS.debrief.effort,
      timeoutMs: PURPOSE_DEFAULTS.debrief.timeoutMs,
    })
  })

  it('gives the coach chat, and only the chat, the coach’s tools', () => {
    expect(callFor('openai', 'chat', [{ role: 'user', content: 'hi' }]).tools).toEqual(COACH_TOOLS.map((t) => ({ name: t.name, description: t.description, schema: toolJsonSchema(t) })))
    expect(callFor('openai', 'fitness-summary', [{ role: 'user', content: 'hi' }]).tools).toBeUndefined()
  })

  it('sends every structured answer’s schema as the Mac’s providers make it, as plain JSON', () => {
    for (const id of Object.keys(AI_SCHEMAS) as AiSchemaId[]) {
      const f = outputFormat(id)
      const name = id.replace(/-/g, '_')
      expect(f.name).toBe(name)
      // Anthropic: its own SDK helper, as AnthropicProvider calls it
      expect(f.anthropic).toEqual(JSON.parse(JSON.stringify(betaZodOutputFormat(AI_SCHEMAS[id]))))
      expect(f.anthropic).toMatchObject({ type: 'json_schema', schema: { type: 'object' } })
      // OpenAI and xAI: core's strict schema, as OpenAiProvider makes it (and, for a schema with no optional field,
      // exactly what OpenAI's own helper would: core/ai/strict-schema.test.ts)
      expect(f.openai).toEqual(JSON.parse(JSON.stringify(strictTextFormat(AI_SCHEMAS[id], name))))
      expect(f.openai).toMatchObject({ type: 'json_schema', name, strict: true })
      // and the server takes both (supabase/functions/ai: 100,000 characters a schema)
      expect(JSON.stringify(f.anthropic).length).toBeLessThan(100_000)
      expect(JSON.stringify(f.openai).length).toBeLessThan(100_000)
    }
    expect(callFor('grok', 'plan-import', [{ role: 'user', content: 'doc' }], { schema: 'plan-import' }).format).toBe(outputFormat('plan-import'))
  })

  it('asks OpenAI and Grok for a workout, its optional cadence and label as nullable', () => {
    for (const p of ['openai', 'grok'] as const) {
      const c = callFor(p, 'workout', [{ role: 'user', content: 'x' }], { schema: 'workout' })
      expect(c.format?.openai).toMatchObject({ type: 'json_schema', name: 'workout', strict: true })
    }
    expect(JSON.stringify(outputFormat('workout').openai)).toContain('"null"')
  })
})
