// Runs CrankHog's own tools for the claude function: tools.gen.js is the app's
// code for them in one file (`npm run build:claude`), evaluated afresh for each
// call with the rider's clock and an empty browser around it, so nothing of one
// rider's is ever there for the next (src/renderer/src/mcp/hosted.ts).
import type { Tools, ToolAnswer } from './handler.ts'

interface CloudRecord {
  scope: string
  kind: string
  key: string
  data: unknown
  blobPath: string | null
  deleted: boolean
  hash: string | null
  changedAt: number
  deviceId: string
  rev: number
}

/** The rider's records and WHOOP days, and their folder in Storage. */
export interface Store {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** A file in Storage by its whole path ("<user>/…"). */
  getBlob(path: string): Promise<Uint8Array>
  putBlob(path: string, bytes: Uint8Array): Promise<void>
}

/** What tools.gen.js's `create` gives (src/renderer/src/mcp/hosted.ts). */
interface Hosted {
  hostedTools(changes: boolean): unknown[]
  hostedInstructions: string
  hostedCall(call: Record<string, unknown>): Promise<ToolAnswer>
  HOSTED_KINDS: readonly string[]
  isZone(zone: unknown): zone is string
  zonedDate(zone: string): DateConstructor
  zonedIntl(zone: string): typeof Intl
}

export interface Bundle {
  version: string
  create(host: Record<string, unknown>): unknown
}

/** A browser with nothing in it, as the app's modules see one: what they set stays on it, never on the server's globals. */
function host(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const kept = new Map<string, string>()
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, String(v)), removeItem: (k: string) => void kept.delete(k) }
  const own: Record<PropertyKey, unknown> = { document: undefined, navigator: { onLine: true, language: 'en-US' }, localStorage: storage, sessionStorage: storage, setInterval: () => 0, addEventListener: () => undefined, removeEventListener: () => undefined, Promise, Date, Intl, ...extra }
  const real = globalThis as unknown as Record<PropertyKey, unknown>
  const page: unknown = new Proxy(own, {
    get: (t, k) => (k === 'window' || k === 'self' || k === 'globalThis' ? page : k in t ? t[k] : real[k]),
    has: (t, k) => k in t || k in real,
  })
  return { ...own, globalThis: page, window: page, self: page }
}

export function toolsOver(bundle: Bundle, store: Store, opts: { garminViaIntervals?: boolean } = {}): Tools {
  // One call at a time in each copy of this function: Dexie patches Promise.prototype for a moment as it goes in and out
  // of its transactions, so two databases at work at once in one process could trip each other up.
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const mine = last.then(run)
    last = mine.catch(() => undefined)
    return mine
  }
  // one evaluation that no rider's data ever meets, for what's the same for all of them
  const shared = bundle.create(host()) as Hosted
  return {
    version: bundle.version,
    instructions: shared.hostedInstructions,
    list: (changes) => shared.hostedTools(changes),
    isZone: (zone): zone is string => shared.isZone(zone),
    call: ({ user, changes, zone }, name, args) =>
      inTurn(() => {
        const own = bundle.create(host({ Date: shared.zonedDate(zone), Intl: shared.zonedIntl(zone) })) as Hosted
        return own.hostedCall({ name, args, changes, cloud: cloudOf(user, store, shared.HOSTED_KINDS), garminViaIntervals: opts.garminViaIntervals === true })
      }),
  }
}

/** A blob's path as sync writes it: never up and out of the rider's folder. */
const safe = (path: string) => {
  if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(path) || path.includes('..')) throw new Error('Not a path sync writes')
  return path
}

function cloudOf(user: string, store: Store, kinds: readonly string[]) {
  return {
    pull: async (since: number, limit: number): Promise<CloudRecord[]> => {
      const rows = (await store.rpc<Record<string, unknown>[] | null>('claude_pull', { p_user: user, p_since: since, p_limit: limit, p_kinds: kinds })) ?? []
      return rows.map((r) => ({ scope: r.scope as string, kind: r.kind as string, key: r.key as string, data: r.data ?? null, blobPath: (r.blob_path as string | null) ?? null, deleted: r.deleted === true, hash: (r.hash as string | null) ?? null, changedAt: Date.parse(r.changed_at as string), deviceId: r.device_id as string, rev: Number(r.rev) }))
    },
    push: async (records: CloudRecord[]): Promise<Map<string, number>> => {
      await store.rpc('claude_push', { p_user: user, p_rows: records.map((r) => ({ kind: r.kind, key: r.key, data: r.data ?? null, blob_path: r.blobPath, deleted: r.deleted, hash: r.hash, changed_at: new Date(r.changedAt).toISOString(), device_id: r.deviceId })) })
      return new Map()
    },
    getBlob: (path: string) => store.getBlob(`${user}/${safe(path)}`),
    putBlob: (path: string, bytes: Uint8Array) => store.putBlob(`${user}/${safe(path)}`, bytes),
    // a deleted row's blob is left for the rider's next device to tidy: a call that then fails must not have lost it
    removeBlobs: async () => undefined,
    whoop: (from: string) => store.rpc<{ day: string; data: unknown }[] | null>('claude_whoop', { p_user: user, p_from: from }),
  }
}
