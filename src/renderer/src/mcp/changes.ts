// What Claude changed in CrankHog, newest first, each with how to take it
// back: the undo steps of a set of changes (coach-actions.ts), or what a
// saved plan made (the plan import's). Kept in IndexedDB, so the rider can
// undo from Settings, and Claude with undo_change, after a restart too; it
// syncs with the rest, so any of the rider's devices shows it.
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { undoImport, type ImportMade } from '../plan/doc-import'
import { undoSteps, type UndoStep } from '../ai/coach-actions'

export type ClaudeChange = {
  id: string
  at: number
  /** One line for the list: what Claude did. */
  summary: string
  /** Each change in words. */
  lines: string[]
  undone?: number
} & ({ kind: 'changes'; undo: UndoStep[] } | { kind: 'plan'; made: ImportMade })

const KV_KEY = 'claude.changes'
/** The most kept: older ones drop off the list, and can no longer be undone from it. */
const KEEP = 30

/** The list as it's stored now. Read each time: a change Claude made on another device, or from its cloud, comes in with a sync. */
async function read(): Promise<ClaudeChange[]> {
  const row = await db().kv.get(KV_KEY)
  return Array.isArray(row?.value) ? (row.value as ClaudeChange[]) : []
}

export const useClaudeChanges = (): ClaudeChange[] => useLiveQuery(() => read().catch(() => []), []) ?? []

const update = (f: (changes: ClaudeChange[]) => ClaudeChange[]) => db().transaction('rw', db().kv, async () => void (await db().kv.put({ key: KV_KEY, value: f(await read()) })))

const newId = () => `ch${Date.now().toString(36)}${crypto.randomUUID().slice(0, 4)}`

/** A change before it's on the list. */
export type NewClaudeChange = ClaudeChange extends infer C ? (C extends ClaudeChange ? Omit<C, 'id' | 'at'> : never) : never

export async function recordChange(c: NewClaudeChange): Promise<ClaudeChange> {
  const change = { ...c, id: newId(), at: Date.now() } as ClaudeChange
  // the change is made already: a list that can't be written never makes it look as if it wasn't
  await update((had) => [change, ...had].slice(0, KEEP)).catch(() => undefined)
  return change
}

/** Takes a change back: the one with this id, or the latest not yet undone. */
export async function undoChange(id?: string | null): Promise<ClaudeChange> {
  const list = await read()
  const c = id ? list.find((x) => x.id === id.trim()) : list.find((x) => !x.undone)
  if (!c) throw new Error(id ? `There's no change ${id} to undo.` : 'There is nothing to undo.')
  if (c.undone) throw new Error(`"${c.summary}" was undone already.`)
  if (c.kind === 'changes') await undoSteps(c.undo)
  else await undoImport(c.made)
  const done = { ...c, undone: Date.now() }
  await update((had) => had.map((x) => (x.id === c.id ? done : x))).catch(() => undefined)
  return done
}

/** Forgets the list (for tests and "start again"); undoes nothing. */
export async function clearClaudeChanges(): Promise<void> {
  await db().kv.delete(KV_KEY)
}
