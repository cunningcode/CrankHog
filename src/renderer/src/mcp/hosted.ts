// Claude's tools on CrankHog's server, for a rider asking from claude.ai or
// their phone with no CrankHog open (supabase/functions/claude). Each call is a
// device of its own that lives for the call: an empty in-memory database, the
// rider's records pulled into it by the sync every device uses
// (cloud/data-sync.ts), the same tools the Mac runs (tools.ts), and, after one
// that changes things, the same sync's push of just what changed. So a change
// is checked, applied, listed with Undo and merged with the rider's devices
// exactly as one made on the Mac is.
//
// `npm run build:claude` bundles this and all it needs into one file for the
// function (vite.claude.config.ts), as a function evaluated afresh for every
// call: the app keeps the open database, settings and caches in its modules, and
// one rider's must never be there for the next. The build hands it Date and Intl
// in the rider's own time zone too (core/time/zoned-date.ts).
//
// Garmin Connect's activities are never even read here (the server leaves their
// records out), nor an activity intervals.icu had from Garmin (`mayRead`).
import Dexie from 'dexie'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { HOSTED_INSTRUCTIONS, mcpTool, mcpToolList, readInput, type McpToolJson } from '@core/mcp/tools'
import { dbKind, KIND, type CloudRecord, type RecordPush } from '@core/cloud/records'
import { notFromGarmin } from '@core/sport/intervals-sources'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings } from '@shared/settings'
import { DataSync, type DataCloud } from '../cloud/data-sync'
import { db } from '../db/db'
import { loadSettings } from '../stores/settings'
import { runTool, type ToolAnswer } from './tools'

/** The tables a call reads: what the tools go by. Never ride streams, routes or journeys, which are big and none of them use. */
const TABLES = ['rides', 'workouts', 'ftpHistory', 'profile', 'kv', 'schedule', 'plans', 'activities', 'dayMarks', 'sessionWorkouts'] as const
/** The ones a change may write. A ride never is. */
const WRITES = TABLES.filter((t) => t !== 'rides')

/** The kinds of record the server pulls for a call: never `db:garminActivities`. */
export const HOSTED_KINDS: readonly string[] = [...TABLES.map(dbKind), KIND.settings]

/** The rider's records and WHOOP days, as the server reaches them. */
export interface HostedCloud extends Omit<DataCloud, 'fetch'> {
  /** Their WHOOP days from `from` on, or null when WHOOP isn't connected. */
  whoop(from: string): Promise<{ day: string; data: unknown }[] | null>
}

export interface HostedCall {
  name: string
  args: unknown
  /** Whether the rider lets Claude make changes. */
  changes: boolean
  cloud: HostedCloud
  /** Whether activities intervals.icu had from Garmin may be read: only once Garmin allows it. */
  garminViaIntervals?: boolean
}

/** Whether a record may be read for Claude at all: an intervals.icu activity only when it's known not to be Garmin's. */
export function mayRead(r: Pick<CloudRecord, 'kind' | 'data'>, garminViaIntervals = false): boolean {
  if (!HOSTED_KINDS.includes(r.kind)) return false
  if (r.kind !== dbKind('activities') || !r.data) return true
  const a = r.data as { source?: unknown; icuSource?: unknown }
  if (a.source === 'garmin') return false
  if (a.source !== 'intervals') return true
  const from = typeof a.icuSource === 'string' ? a.icuSource : null
  return notFromGarmin(from) || (garminViaIntervals && from !== null)
}

/**
 * How far back a call reads rides and other sports, ms: they're most of an account, and the server gives a call two
 * seconds of its processor. get_training reads 400 days, which its best-power year, fitness and fatigue all fit in (a
 * rider training twice a day for that long takes about one). The rest want what marks a planned session done (coach-actions.ts PAST_DAYS); taking a change
 * back may take back an activity logged for any day.
 */
export function readsFrom(kind: string, name: string, args: unknown, now = Date.now()): number {
  if (kind !== dbKind('rides') && kind !== dbKind('activities')) return 0
  if (name === 'undo_change' && kind === dbKind('activities')) return 0
  if (name === 'get_training') return now - 400 * 86_400_000
  const recent = now - 63 * 86_400_000
  if (name !== 'get_calendar') return recent
  const from = Date.parse(String((args as { from?: unknown }).from))
  return Number.isNaN(from) ? recent : from - 2 * 86_400_000
}

export const hostedTools = (changes: boolean): McpToolJson[] => mcpToolList(changes)
export const hostedInstructions = HOSTED_INSTRUCTIONS

const no = (text: string): ToolAnswer => ({ text, isError: true })

/** One of Claude's calls, from pull to push. Never throws. Once per evaluation of the bundle: see above. */
export async function hostedCall(call: HostedCall): Promise<ToolAnswer> {
  const tool = mcpTool(call.name, call.changes)
  if (!tool) return no(mcpTool(call.name, true) ? 'The athlete has let Claude read their training, not change it. They can turn changes on in CrankHog: Settings, Connections, Claude.' : `CrankHog has no tool called ${call.name}.`)
  const input = readInput(tool, call.args)
  if (!input.ok) return no(input.error)

  Dexie.dependencies.indexedDB = new IDBFactory()
  Dexie.dependencies.IDBKeyRange = IDBKeyRange as unknown as typeof Dexie.dependencies.IDBKeyRange
  let settings: AppSettings = DEFAULT_SETTINGS
  window.crankhog = bridgeOver(call.cloud, () => settings)

  const { cloud } = call
  /** What the tool changed, sent in one go: all of it lands or none does. */
  const out: RecordPush[] = []
  const guarded: DataCloud = {
    ...cloud,
    // a page keeps its length and revs, which the cursor goes by: what may not be read arrives as a kind nothing here knows
    pull: async (since, limit) => (await cloud.pull(since, limit)).map((r) => (mayRead(r, call.garminViaIntervals) && wanted(r) ? r : { ...r, kind: 'withheld', data: null, blobPath: null })),
    // the rider's settings, and this passing device's, are none of a call's business
    push: async (records) => {
      if (tool.changes) out.push(...records.filter((r) => (WRITES as readonly string[]).some((t) => dbKind(t) === r.kind)))
      return new Map()
    },
    fetch: async () => [],
  }
  // a name of its own each time: rows numbered here ('<device>.<n>') never land on another call's
  const device = `claude-${crypto.randomUUID()}`
  const wanted = (r: CloudRecord) => {
    const from = readsFrom(r.kind, call.name, input.value)
    const at = (r.data as { startedAt?: unknown } | null)?.startedAt
    return from === 0 || typeof at !== 'number' || at >= from
  }
  const access = {
    get: () => settings,
    patch: async (p: Parameters<typeof mergeSettings>[1]) => (settings = mergeSettings(settings, p)),
  }
  const sync = new DataSync(db(), guarded, access, () => device, Date.now, undefined, new Set(tool.changes ? ['rides'] : TABLES))
  try {
    await sync.pass({ tables: [] })
    await loadSettings()
  } catch {
    return no('CrankHog couldn’t read the athlete’s account just now. Try again in a minute.')
  }
  const answer = await runTool(call.name, input.value)
  if (!tool.changes || answer.isError) return answer
  try {
    // an undone plan takes most of a calendar with it, and the rider asked
    await sync.pass({ tables: WRITES, allowMassDelete: new Set(WRITES.map(dbKind)) })
    if (out.length > 0) await cloud.push(out)
  } catch {
    return no('CrankHog couldn’t save that to the athlete’s account, so nothing was changed. Try again in a minute.')
  }
  return answer
}

/** What the tools ask of the platform, answered for a server: settings and WHOOP. Anything else isn't here, as in an app that's offline. */
function bridgeOver(cloud: HostedCloud, settings: () => AppSettings): CrankHogBridge {
  const invoke = async (channel: string, req: Record<string, unknown>): Promise<unknown> => {
    if (channel === 'settings.get') return settings()
    if (channel === 'whoop') {
      if (req.op === 'sync') return { ok: true, data: { read: false } }
      const days = await cloud.whoop(req.op === 'health' ? String(req.from) : '9999-12-31')
      if (req.op === 'status') return { ok: true, data: { connected: days !== null, refused: false, connectedAt: null } }
      if (req.op === 'health') return { ok: true, data: days ?? [] }
    }
    throw new Error('That needs the CrankHog app.')
  }
  return { platform: 'web', invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
}

// for the server: the rider's clock, which the bundle's next evaluation is handed (supabase/functions/claude/runner.ts)
export { isZone, zonedDate, zonedIntl } from '@core/time/zoned-date'
