// Workouts from other apps (docs/WORKOUTS-API.md). A rider makes a link in
// Settings → Connections and gives it to an app of theirs; the app sends each
// workout as it's finished, with its sets, and they land in the rider's
// CrankHog as gym sessions their coach can read. The key in the link can add
// workouts and change or take back what this door let in, and reads nothing.
//
//   GET     is the key good? { ok, name }
//   POST    { app, workouts: [...] }: adds them, or updates ones sent before (by their id)
//   DELETE  { app, ids: [...] }: takes them back
//
// Everything is checked here and a workout that makes no sense is refused with
// words saying which field: the app's author reads them. The rows it makes are
// the shapes the app keeps (OtherActivity in src/renderer/src/db/db.ts, GymLog
// in src/core/gym/model.ts); a test holds them to that.

/** The database, as the function reaches it (service role). */
export interface Db {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>
}
export interface Deps {
  db: Db
  now?: () => number
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })

export const MAX_BODY = 512_000
export const MAX_WORKOUTS = 100
export const MAX_IDS = 200
/** As core/gym/model.ts GYM_MAX (a test checks they agree). */
export const LIMITS = { exercises: 40, sets: 60, reps: 1000, durationS: 4 * 3600, distanceM: 50_000, weightKg: 1000, left: 10, restS: 3600 } as const
/** As core/sport/load.ts EFFORT_TSS_PER_HOUR (likewise). */
export const TSS_PER_HOUR = { easy: 40, moderate: 60, hard: 80, max: 100 } as const
const SET_KINDS = ['warmup', 'max', 'drop']
/** The oldest workout taken: a first send brings the app's history. */
const OLDEST = Date.UTC(2000, 0, 1)

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return json(405, { message: 'GET, POST or DELETE only' })
  const key = /^Bearer\s+(chw_[0-9a-f]{64})$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!key) return json(401, { message: 'Send the key from the CrankHog link: "Authorization: Bearer chw_…"' })
  const text = req.method === 'GET' ? '' : await readCapped(req)
  if (text === null) return json(413, { message: `Too big: send at most ${MAX_WORKOUTS} workouts at a time` })
  try {
    const who = (await deps.db.rpc<{ user_id: string; name: string; busy: boolean }[] | null>('workout_key_use', { p_hash: await sha256(key.toLowerCase()) }))?.[0]
    if (!who) return json(401, { message: 'That CrankHog link was removed. Make a new one in CrankHog, Settings → Connections' })
    if (who.busy) return json(429, { message: 'Too many calls this hour: send workouts together, and try again later' })
    if (req.method === 'GET') return json(200, { ok: true, name: who.name })
    const body = parse(text)
    if (!body) return json(400, { message: 'The body must be a JSON object' })
    const app = appOf(body.app)
    if (!app) return json(400, { message: 'app: the sending app’s name, 1 to 40 characters with a letter or number in it' })
    if (req.method === 'DELETE') {
      const ids = Array.isArray(body.ids) ? body.ids : []
      if (ids.length === 0 || ids.length > MAX_IDS || !ids.every(isId)) return json(400, { message: `ids: 1 to ${MAX_IDS} ids, as they were sent` })
      return json(200, { removed: await deps.db.rpc<number>('workouts_remove', { p_user: who.user_id, p_ids: (ids as string[]).map((id) => rowId(app.slug, id)) }) })
    }
    const list = Array.isArray(body.workouts) ? body.workouts : []
    if (list.length === 0 || list.length > MAX_WORKOUTS) return json(400, { message: `workouts: 1 to ${MAX_WORKOUTS} of them` })
    const good: Row[] = []
    const errors: { id: unknown; message: string }[] = []
    const seen = new Set<string>()
    list.forEach((w: unknown, i) => {
      const r = readWorkout(w, app, (deps.now ?? Date.now)())
      if (typeof r === 'string') errors.push({ id: (w as { id?: unknown } | null)?.id ?? i, message: r })
      else if (seen.has(r.id)) errors.push({ id: r.sent, message: 'id: sent twice in one call' })
      else {
        seen.add(r.id)
        good.push(r)
      }
    })
    const done = good.length > 0 ? await deps.db.rpc<{ id: string; result: string }[]>('workouts_put', { p_user: who.user_id, p_rows: good.map(({ id, activity, sets }) => ({ id, activity, sets })) }) : []
    const result = new Map(done.map((d) => [d.id, d.result]))
    // one bad workout never holds up the rest, so an app's whole history can go at once
    return json(good.length > 0 ? 200 : 400, { results: good.map((g) => ({ id: g.sent, result: result.get(g.id) ?? 'added' })), errors, ...(good.length === 0 ? { message: errors[0]!.message } : {}) })
  } catch {
    return json(502, { message: 'CrankHog’s database didn’t answer: try again in a minute' })
  }
}

interface Row {
  sent: string
  id: string
  activity: Record<string, unknown>
  sets: Record<string, unknown> | null
}

const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(v)
const words = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
/** The row's id: the app's name and its own id, so two apps never share one and sending again finds it. */
const rowId = (app: string, id: string) => `wo-${app}-${id}`

function appOf(v: unknown): { name: string; slug: string } | null {
  const name = words(v, 40)
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug ? { name, slug } : null
}

/** A workout as its rows, or what's wrong with it. */
export function readWorkout(v: unknown, app: { name: string; slug: string }, now: number): Row | string {
  if (!v || typeof v !== 'object') return 'a workout is an object'
  const w = v as Record<string, unknown>
  if (!isId(w.id)) return 'id: 1 to 64 letters, numbers, dots, dashes or underscores, the same every time this workout is sent'
  const name = words(w.name, 80)
  if (!name) return 'name: what to call it, "Push-ups, week 3"'
  const startedAt = typeof w.startedAt === 'number' ? w.startedAt : typeof w.startedAt === 'string' && /T.*(Z|[+-]\d{2}:?\d{2})$/.test(w.startedAt) ? Date.parse(w.startedAt) : NaN
  if (!Number.isFinite(startedAt)) return 'startedAt: milliseconds since 1970, or an ISO time with its zone ("2026-12-22T18:05:00-05:00")'
  // a clock a few minutes fast is no reason to lose one
  if (startedAt < OLDEST || startedAt > now + 10 * 60_000) return 'startedAt: in the past'
  if (typeof w.durationS !== 'number' || !Number.isFinite(w.durationS) || w.durationS < 1 || w.durationS > 24 * 3600) return 'durationS: seconds from start to finish, 1 to 86400'
  const durationS = Math.round(w.durationS)
  const effort = w.effort ?? null
  if (effort !== null && !(typeof effort === 'string' && effort in TSS_PER_HOUR)) return 'effort: easy, moderate, hard or max, or left out'
  const notes = words(w.notes, 500)
  const list = w.exercises ?? []
  if (!Array.isArray(list) || list.length > LIMITS.exercises) return `exercises: a list of at most ${LIMITS.exercises}`
  const exercises: Record<string, unknown>[] = []
  for (const [i, x] of list.entries()) {
    const e = readExercise(x)
    if (typeof e === 'string') return `exercises[${i}].${e}`
    exercises.push(e)
  }
  const load = effort === null ? null : Math.round((durationS / 3600) * TSS_PER_HOUR[effort as keyof typeof TSS_PER_HOUR] * 10) / 10
  const id = rowId(app.slug, w.id)
  return {
    sent: w.id,
    id,
    // an activity entered by hand, as plan/activities-repo.ts makes one: every CrankHog there is can show and edit it
    activity: {
      id,
      startedAt: Math.round(startedAt),
      sport: 'generic',
      subSport: null,
      name,
      movingS: durationS,
      distanceM: null,
      avgHr: null,
      maxHr: null,
      hrLoad: null,
      trainingEffect: null,
      garminLoad: null,
      device: null,
      source: 'manual',
      group: 'other',
      label: name,
      manualLoad: load,
      ...(effort !== null ? { effort } : {}),
      ...(notes ? { notes } : {}),
    },
    sets: exercises.length > 0 ? { app: app.name, exercises } : null,
  }
}

function readExercise(v: unknown): Record<string, unknown> | string {
  if (!v || typeof v !== 'object') return 'is an object with a name and sets'
  const e = v as Record<string, unknown>
  const name = words(e.name, 80)
  if (!name) return 'name: the exercise, "Push-up"'
  if (!Array.isArray(e.sets) || e.sets.length === 0 || e.sets.length > LIMITS.sets) return `sets: 1 to ${LIMITS.sets} of them`
  if (e.together !== undefined && e.together !== null && !Number.isInteger(e.together)) return 'together: a whole number, the same on exercises done in turn'
  const sets: Record<string, unknown>[] = []
  for (const [i, x] of e.sets.entries()) {
    const s = readSet(x)
    if (typeof s === 'string') return `sets[${i}].${s}`
    sets.push(s)
  }
  const note = words(e.note, 200)
  return { name, sets, ...(note ? { note } : {}), ...(Number.isInteger(e.together) ? { together: e.together } : {}) }
}

function readSet(v: unknown): Record<string, unknown> | string {
  if (!v || typeof v !== 'object') return 'is an object'
  const s = v as Record<string, unknown>
  const done = readNumbers(s)
  if (typeof done === 'string') return done
  let target: Record<string, unknown> | null = null
  if (s.target !== undefined && s.target !== null) {
    if (typeof s.target !== 'object') return 'target: an object with what was planned'
    const t = readNumbers(s.target as Record<string, unknown>)
    if (typeof t === 'string') return `target.${t}`
    if (Object.keys(t).length > 0) target = t
  }
  if (s.skipped === true) {
    if (!target) return 'target: say what was planned for a set that was skipped'
    return { target, skipped: true }
  }
  if (!('reps' in done) && !('durationS' in done) && !('distanceM' in done)) return 'reps: how many, or durationS or distanceM for a set not counted in reps'
  if (s.kind !== undefined && s.kind !== null && !SET_KINDS.includes(s.kind as string)) return 'kind: warmup, max or drop, or left out'
  for (const [k, low] of [['left', 0], ['restS', 1]] as const) {
    const x = s[k]
    if (k === 'restS' && x === 0) continue
    if (x !== undefined && x !== null && !(typeof x === 'number' && Number.isFinite(x) && x >= low && x <= LIMITS[k])) return `${k}: ${low} to ${LIMITS[k]}, or left out`
  }
  return { ...done, ...(s.kind ? { kind: s.kind } : {}), ...(typeof s.left === 'number' ? { left: Math.round(s.left) } : {}), ...(target ? { target } : {}), ...(typeof s.restS === 'number' && s.restS > 0 ? { restS: Math.round(s.restS) } : {}) }
}

/** What a set is counted in. Null or left out is unknown; no reps is a set tried and missed. */
function readNumbers(o: Record<string, unknown>): Record<string, unknown> | string {
  const out: Record<string, unknown> = {}
  for (const [k, low] of [['reps', 0], ['durationS', 1], ['distanceM', 1], ['weightKg', 0.01]] as const) {
    const v = o[k]
    // apps write no weight and no hold as 0: nothing to keep, except for reps, where 0 is a set tried and missed
    if (v === undefined || v === null || (v === 0 && k !== 'reps')) continue
    if (typeof v !== 'number' || !Number.isFinite(v) || v < low || v > LIMITS[k]) return `${k}: a number from ${low} to ${LIMITS[k]}, or left out`
    out[k] = k === 'weightKg' ? Math.round(v * 1e4) / 1e4 : Math.round(v)
  }
  return out
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The body, or null once it's past the limit (never read whole first). */
async function readCapped(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return null
  const reader = req.body?.getReader()
  if (!reader) return ''
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return new TextDecoder().decode(all)
}

async function sha256(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
}
