import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AI_SCHEMAS, GeneratedWorkoutSchema, PlanImportSchema } from './schemas'
import { fromStrictOutput, strictJsonSchema, strictTextFormat } from './strict-schema'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Every way a JSON schema breaks OpenAI's strict structured outputs, as paths: an object not closed, a property not required, a one-of. */
function strictProblems(node: unknown, at = '#'): string[] {
  if (!isObj(node)) return []
  const out: string[] = []
  if ('oneOf' in node) out.push(`${at}: oneOf`)
  if ('$ref' in node) out.push(`${at}: $ref`)
  if (isObj(node.properties)) {
    if (node.additionalProperties !== false) out.push(`${at}: additionalProperties`)
    const required = Array.isArray(node.required) ? node.required : []
    for (const k of Object.keys(node.properties)) if (!required.includes(k)) out.push(`${at}/properties/${k}: not required`)
    for (const [k, s] of Object.entries(node.properties)) out.push(...strictProblems(s, `${at}/properties/${k}`))
  }
  if (isObj(node.items)) out.push(...strictProblems(node.items, `${at}/items`))
  for (const k of ['anyOf', 'oneOf'] as const) {
    const branches = node[k]
    if (Array.isArray(branches)) branches.forEach((s, i) => out.push(...strictProblems(s, `${at}/${k}/${i}`)))
  }
  return out
}

const nullable = (s: unknown) => isObj(s) && ((Array.isArray(s.anyOf) && s.anyOf.some((b) => isObj(b) && b.type === 'null')) || (Array.isArray(s.type) && s.type.includes('null')))

describe('the strict schema sent to OpenAI and Grok', () => {
  it('is what zod writes for the workout but for the strict rules, which it breaks as zod writes it', () => {
    expect(strictProblems(z.toJSONSchema(GeneratedWorkoutSchema, { target: 'draft-7' }))).toContain('#/properties/segments/items/oneOf/0/properties/cadence: not required')
    expect(strictProblems(strictJsonSchema(GeneratedWorkoutSchema))).toEqual([])
  })

  it.each(Object.keys(AI_SCHEMAS))('keeps to the strict rules for %s', (id) => {
    expect(strictProblems(strictJsonSchema(AI_SCHEMAS[id as keyof typeof AI_SCHEMAS]))).toEqual([])
  })

  it('makes an optional field required and nullable, keeping its limits and description', () => {
    const segments = (strictJsonSchema(GeneratedWorkoutSchema).properties as Json).segments as Json
    const [steady, , intervals] = (segments.items as Json).anyOf as Json[]
    const cadence = (steady!.properties as Json).cadence
    expect(cadence).toEqual({ anyOf: [{ type: 'integer', minimum: 50, maximum: 130 }, { type: 'null' }], description: 'Target rpm, optional' })
    expect(steady!.required).toEqual(['kind', 'durationS', 'power', 'cadence', 'label'])
    expect(nullable((steady!.properties as Json).label)).toBe(true)
    expect(nullable((intervals!.properties as Json).onCadence)).toBe(true)
    // a required field stays as it was
    expect((steady!.properties as Json).power).toEqual({ type: 'number', minimum: 0.2, maximum: 3, description: 'Fraction of FTP, e.g. 0.88 for 88 %' })
  })

  it('writes an optional field exactly as zod writes it nullable', () => {
    const optional = z.object({
      a: z.string().optional(),
      b: z.number().int().min(1).max(9).optional().describe('d'),
      c: z.enum(['x', 'y']).optional(),
      d: z.object({ e: z.string(), f: z.boolean().optional() }).optional(),
      g: z.array(z.string()).optional(),
    })
    const nullable = z.object({
      a: z.string().nullable(),
      b: z.number().int().min(1).max(9).nullable().describe('d'),
      c: z.enum(['x', 'y']).nullable(),
      d: z.object({ e: z.string(), f: z.boolean().nullable() }).nullable(),
      g: z.array(z.string()).nullable(),
    })
    expect(strictJsonSchema(optional)).toEqual(z.toJSONSchema(nullable, { target: 'draft-7' }))
  })

  it('leaves a field that is nullable already as it is, never null twice', () => {
    const s = strictJsonSchema(z.object({ a: z.string().nullable(), b: z.string().nullable().optional() }))
    expect(s.properties).toEqual({ a: { type: ['string', 'null'] }, b: { type: ['string', 'null'] } })
    expect(s.required).toEqual(['a', 'b'])
  })

  it('refuses what strict mode can’t take, so a new schema fails in the tests rather than at OpenAI', () => {
    expect(() => strictJsonSchema(z.object({ t: z.tuple([z.string(), z.number()]) }))).toThrow(/#\/properties\/t is a tuple/)
    expect(() => strictJsonSchema(z.object({ r: z.record(z.string(), z.number()) }))).toThrow(/#\/properties\/r is open to more keys/)
    expect(() => strictJsonSchema(z.looseObject({ a: z.string() }))).toThrow(/# is open to more keys/)
  })

  it('goes as the Responses API’s strict text format', () => {
    expect(strictTextFormat(GeneratedWorkoutSchema, 'workout')).toEqual({ type: 'json_schema', name: 'workout', strict: true, schema: strictJsonSchema(GeneratedWorkoutSchema) })
  })
})

const strictWorkout = {
  name: 'Sweet spot 3x10',
  description: 'Three blocks just under threshold.',
  tags: ['sweet-spot'],
  segments: [
    { kind: 'ramp', role: 'warmup', durationS: 600, from: 0.5, to: 0.75, label: null },
    { kind: 'steady', durationS: 600, power: 0.9, cadence: null, label: null },
    { kind: 'steady', durationS: 300, power: 0.55, cadence: 90, label: 'Spin' },
    { kind: 'intervals', repeat: 3, onS: 60, onPower: 1.2, offS: 60, offPower: 0.5, onCadence: null, label: 'Openers' },
    { kind: 'freeride', durationS: 300, label: null },
  ],
  cues: [{ atS: 600, message: 'Settle in' }],
}

describe('a strict answer read back', () => {
  it('reads a null in an optional field as the field left out, so the workout schema takes it', () => {
    expect(GeneratedWorkoutSchema.safeParse(strictWorkout).success).toBe(false)
    const read = fromStrictOutput(GeneratedWorkoutSchema, strictWorkout)
    expect(GeneratedWorkoutSchema.parse(read).segments).toEqual([
      { kind: 'ramp', role: 'warmup', durationS: 600, from: 0.5, to: 0.75 },
      { kind: 'steady', durationS: 600, power: 0.9 },
      { kind: 'steady', durationS: 300, power: 0.55, cadence: 90, label: 'Spin' },
      { kind: 'intervals', repeat: 3, onS: 60, onPower: 1.2, offS: 60, offPower: 0.5, label: 'Openers' },
      { kind: 'freeride', durationS: 300 },
    ])
  })

  it('keeps the nulls of a nullable field, which the schema wants', () => {
    const doc = { planName: null, raceName: null, raceDate: null, startDate: null, countdown: null, items: [{ date: null, week: 1, weekday: 1, sport: 'run', name: 'Easy', steps: '- 40m Z2 HR', minutes: null, effort: null, notes: null }], skipped: [] }
    expect(fromStrictOutput(PlanImportSchema, doc)).toEqual(doc)
  })

  it('leaves a null the schema doesn’t allow in a required field for the schema to refuse', () => {
    const read = fromStrictOutput(GeneratedWorkoutSchema, { ...strictWorkout, name: null })
    expect((read as Json).name).toBeNull()
    expect(GeneratedWorkoutSchema.safeParse(read).success).toBe(false)
  })

  it('leaves a segment of no kind it knows, and anything that isn’t an object, as it came', () => {
    const odd = { kind: 'sprint', durationS: 10, cadence: null }
    expect((fromStrictOutput(GeneratedWorkoutSchema, { ...strictWorkout, segments: [odd] }) as Json).segments).toEqual([odd])
    expect(fromStrictOutput(GeneratedWorkoutSchema, 'not JSON')).toBe('not JSON')
    expect(fromStrictOutput(GeneratedWorkoutSchema, null)).toBeNull()
  })

  it('reads nested optional fields in arrays and nullable objects', () => {
    const schema = z.object({ legs: z.array(z.object({ note: z.string().optional() })), extra: z.object({ tag: z.string().optional() }).nullable() })
    expect(strictProblems(strictJsonSchema(schema))).toEqual([])
    expect(fromStrictOutput(schema, { legs: [{ note: null }, { note: 'x' }], extra: { tag: null } })).toEqual({ legs: [{}, { note: 'x' }], extra: {} })
    expect(fromStrictOutput(schema, { legs: [], extra: null })).toEqual({ legs: [], extra: null })
  })
})
