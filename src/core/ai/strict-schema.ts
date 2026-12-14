// Structured outputs for providers with a strict mode: OpenAI's, and xAI's
// Grok, which speaks the same API. Strict mode wants every property listed as
// required and every object closed, so an optional field goes as one that may
// be null (OpenAI's SDK helper refuses an optional field outright). What comes
// back is read with those nulls left out, so the schema's own zod check
// (src/main/ai/service.ts) sees what it always has. Claude and Ollama take
// optional fields as they are and don't come through here.
import { z } from 'zod'

type Json = Record<string, unknown>

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The schema as zod writes it, in the draft OpenAI's own helper asks for. */
const written = new WeakMap<z.ZodType, Json>()
function writtenOf(schema: z.ZodType): Json {
  let js = written.get(schema)
  if (!js) {
    js = z.toJSONSchema(schema, { target: 'draft-7' }) as Json
    written.set(schema, js)
  }
  return js
}

/** Whether a JSON schema already lets a value be null. */
function acceptsNull(s: unknown): boolean {
  if (!isObj(s)) return s === true
  if (s.type === 'null' || (Array.isArray(s.type) && s.type.includes('null'))) return true
  if (s.const === null || (Array.isArray(s.enum) && s.enum.includes(null))) return true
  const branches = s.anyOf ?? s.oneOf
  return Array.isArray(branches) && branches.some(acceptsNull)
}

/**
 * A property that may be null as well, written as zod writes `.nullable()`
 * (and so as the plan import's nullable fields already go): a bare type as a
 * list of types, anything with limits, values or fields as any-of with null,
 * its description on the outside.
 */
function orNull(s: unknown): Json {
  if (!isObj(s)) return { anyOf: [s, { type: 'null' }] }
  const { description, title, ...rest } = s
  const notes = { ...(title !== undefined ? { title } : {}), ...(description !== undefined ? { description } : {}) }
  if (Object.keys(rest).length === 1 && typeof rest.type === 'string') return { ...notes, type: [rest.type, 'null'] }
  return { ...notes, anyOf: [rest, { type: 'null' }] }
}

function strict(node: unknown, at: string): unknown {
  if (!isObj(node)) return node
  // zod inlines every schema used more than once; only a recursive one would come as a reference
  if ('$ref' in node) throw new Error(`Strict structured outputs: ${at} is a $ref, which this conversion doesn't follow`)
  // what strict mode would refuse at call time fails here, in the tests, rather than closing it silently
  if ('prefixItems' in node || Array.isArray(node.items)) throw new Error(`Strict structured outputs: ${at} is a tuple, which strict mode doesn't take`)
  if (node.additionalProperties !== undefined && node.additionalProperties !== false) {
    throw new Error(`Strict structured outputs: ${at} is open to more keys (a record or loose object), which strict mode doesn't take`)
  }
  const out: Json = { ...node }
  // a discriminated union's branches exclude each other, so any-of says the same; strict mode has no one-of
  if (Array.isArray(out.oneOf)) {
    out.anyOf = out.oneOf
    delete out.oneOf
  }
  if (Array.isArray(out.anyOf)) out.anyOf = out.anyOf.map((s, i) => strict(s, `${at}/anyOf/${i}`))
  if (isObj(out.items)) out.items = strict(out.items, `${at}/items`)
  if (isObj(out.properties)) {
    const required = new Set(Array.isArray(out.required) ? out.required : [])
    const properties = Object.fromEntries(
      Object.entries(out.properties).map(([k, s]) => {
        const inner = strict(s, `${at}/properties/${k}`)
        return [k, required.has(k) || acceptsNull(inner) ? inner : orNull(inner)]
      }),
    )
    out.properties = properties
    out.required = Object.keys(properties)
    out.additionalProperties = false
  }
  return out
}

/**
 * The schema as JSON Schema for a strict structured output: every property
 * required, an optional one nullable instead, every object closed, one-of as
 * any-of. A schema with no optional field comes out as OpenAI's own helper
 * writes it (the OpenAI provider's tests check both).
 */
export function strictJsonSchema(schema: z.ZodType): Json {
  return strict(writtenOf(schema), '#') as Json
}

/** The Responses API's `text.format` for a strict structured output, as plain JSON. */
export function strictTextFormat(schema: z.ZodType, name: string) {
  return { type: 'json_schema' as const, name, strict: true, schema: strictJsonSchema(schema) }
}

/**
 * A strict structured output read back for the schema: a null in a field the
 * schema has as optional (and not nullable) is that field left out, the way the
 * schema has always had it. Everything else stays as it came, for the schema's
 * own check to judge.
 */
export function fromStrictOutput(schema: z.ZodType, value: unknown): unknown {
  return withoutNulls(writtenOf(schema), value)
}

/**
 * Whether an object or array is of this branch's kind: an array for an array,
 * an object whose fixed values (a union's discriminator) match for an object.
 * A union of objects with no `const` to tell them apart takes its first object
 * branch; every union in schemas.ts is discriminated, or an object or null.
 */
function fits(s: unknown, v: object): boolean {
  if (!isObj(s)) return false
  if (Array.isArray(v)) return s.type === 'array' || s.items !== undefined
  if (s.type !== 'object' && !isObj(s.properties)) return false
  const props = isObj(s.properties) ? s.properties : {}
  return Object.entries(props).every(([k, p]) => !isObj(p) || !('const' in p) || (v as Json)[k] === p.const)
}

function withoutNulls(node: unknown, v: unknown): unknown {
  if (!isObj(node) || typeof v !== 'object' || v === null) return v
  const branches = node.anyOf ?? node.oneOf
  if (Array.isArray(branches)) {
    const branch = branches.find((b) => fits(b, v))
    return branch === undefined ? v : withoutNulls(branch, v)
  }
  if (Array.isArray(v)) return isObj(node.items) ? v.map((x) => withoutNulls(node.items, x)) : v
  if (!isObj(node.properties)) return v
  const props = node.properties
  const required = Array.isArray(node.required) ? node.required : []
  const out: Json = {}
  for (const [k, x] of Object.entries(v)) {
    const s = props[k]
    if (x === null && s !== undefined && !required.includes(k) && !acceptsNull(s)) continue
    out[k] = s === undefined ? x : withoutNulls(s, x)
  }
  return out
}
