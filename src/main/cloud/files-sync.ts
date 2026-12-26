// The files CrankHog keeps in ~/Documents/CrankHog (FIT files, ride pictures,
// anything else there) and in the export folder when the rider moved it
// elsewhere. Each file is a record keyed by its path below its root, with the
// bytes in Storage. Every Mac gets every file; a file deleted elsewhere goes
// to this Mac's Trash, never straight out. The upload outbox rides along as
// this device's record, for a reinstall.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync, existsSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { hashValue } from '@core/cloud/hash'
import { planPull, planPush, stateAfterPull, maxRev, type HeldDelete, type SyncEntry } from '@core/cloud/plan'
import { INLINE_MAX_CHARS, KIND, fileBlobPath, recordId, type CloudRecord, type RecordPush } from '@core/cloud/records'

export interface FilesCloud {
  pull(scope: 'files', since: number): Promise<CloudRecord[]>
  fetch(kind: string, keys: readonly string[]): Promise<CloudRecord[]>
  push(records: readonly RecordPush[]): Promise<Map<string, number>>
  putBlob(path: string, bytes: Uint8Array): Promise<void>
  getBlob(path: string): Promise<Uint8Array>
  removeBlobs(paths: readonly string[]): Promise<void>
}

/** Storage's per-file limit on the free plan. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024
const EXPORT_PREFIX = 'export/'

interface FileEntry extends SyncEntry {
  size?: number
  mtimeMs?: number
}

interface State {
  cursor: number
  entries: Record<string, FileEntry>
  outboxHash?: string
}

export interface FilesSyncDeps {
  /** ~/Documents/CrankHog */
  documents: () => string
  /** Where FIT files go; usually inside documents. */
  exportDir: () => string
  /** userData/outbox.json */
  outboxFile: string
  stateFile: string
  deviceId: () => string
  /** Moves a file to the Trash (Electron's shell.trashItem). */
  trash: (path: string) => Promise<void>
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const blobPath = fileBlobPath

export class FilesSync {
  constructor(private readonly deps: FilesSyncDeps) {}

  private roots(): { prefix: string; dir: string }[] {
    const docs = resolve(this.deps.documents())
    const exp = resolve(this.deps.exportDir())
    const inside = exp === docs || exp.startsWith(docs + sep)
    return inside ? [{ prefix: '', dir: docs }] : [{ prefix: '', dir: docs }, { prefix: EXPORT_PREFIX, dir: exp }]
  }

  /** Where a key lives on this Mac, or null when it would land outside its root. */
  pathOf(key: string): string | null {
    const isExport = key.startsWith(EXPORT_PREFIX)
    const root = resolve(isExport ? this.deps.exportDir() : this.deps.documents())
    const path = resolve(root, isExport ? key.slice(EXPORT_PREFIX.length) : key)
    return path.startsWith(root + sep) ? path : null
  }

  private load(): State {
    try {
      const s = JSON.parse(readFileSync(this.deps.stateFile, 'utf8')) as State
      return { cursor: s.cursor ?? 0, entries: s.entries ?? {}, ...(s.outboxHash ? { outboxHash: s.outboxHash } : {}) }
    } catch {
      return { cursor: 0, entries: {} }
    }
  }

  private save(s: State): void {
    mkdirSync(dirname(this.deps.stateFile), { recursive: true })
    const tmp = `${this.deps.stateFile}.tmp`
    writeFileSync(tmp, JSON.stringify(s))
    renameSync(tmp, this.deps.stateFile)
  }

  reset(): void {
    this.save({ cursor: 0, entries: {} })
  }

  /** Every file under the roots: key, path, size, mtime. Dotfiles, links and files over the limit are left out. */
  scan(): { key: string; path: string; size: number; mtimeMs: number }[] {
    const out: { key: string; path: string; size: number; mtimeMs: number }[] = []
    const seen = new Set<string>()
    for (const { prefix, dir } of this.roots()) {
      if (!existsSync(dir)) continue
      const walk = (d: string) => {
        for (const name of readdirSync(d)) {
          if (name.startsWith('.')) continue
          const path = join(d, name)
          const st = lstatSync(path)
          if (st.isSymbolicLink()) continue
          if (st.isDirectory()) walk(path)
          else if (st.isFile() && st.size <= MAX_FILE_BYTES) {
            const key = prefix + relative(dir, path).split(sep).join('/')
            if (seen.has(key)) continue
            seen.add(key)
            out.push({ key, path, size: st.size, mtimeMs: Math.floor(st.mtimeMs) })
          }
        }
      }
      walk(dir)
    }
    return out
  }

  async pass(cloud: FilesCloud, opts: { allowMassDelete?: ReadonlySet<string> } = {}): Promise<{ held: HeldDelete[] }> {
    const s = this.load()
    await this.pull(cloud, s)
    const held = await this.push(cloud, s, opts.allowMassDelete)
    await this.pushOutbox(cloud, s)
    this.save(s)
    return { held }
  }

  private localHash(path: string, size: number, mtimeMs: number, prev: FileEntry | undefined): string {
    if (prev && !prev.deleted && prev.size === size && prev.mtimeMs === mtimeMs) return prev.hash
    return sha256(readFileSync(path))
  }

  private async pull(cloud: FilesCloud, s: State): Promise<void> {
    for (;;) {
      const page = await cloud.pull('files', s.cursor)
      if (page.length === 0) return
      await this.apply(cloud, s, page)
      s.cursor = maxRev(page, s.cursor)
      this.save(s)
    }
  }

  /** Writes, trashes or leaves each file these records name. */
  private async apply(cloud: FilesCloud, s: State, records: readonly CloudRecord[]): Promise<void> {
    const files = records.filter((r) => r.kind === KIND.file && this.pathOf(r.key) !== null)
    const decisions = planPull({
      remote: files,
      local: (id) => {
        const key = id.slice(KIND.file.length + 1)
        const path = this.pathOf(key)
        if (!path || !existsSync(path)) return undefined
        const st = statSync(path)
        return { hash: this.localHash(path, st.size, Math.floor(st.mtimeMs), s.entries[id]), changedAt: Math.floor(st.mtimeMs) }
      },
      state: new Map(Object.entries(s.entries)),
      deviceId: this.deps.deviceId(),
    })
    for (const d of decisions) {
      const r = d.record
      const id = recordId(r.kind, r.key)
      const path = this.pathOf(r.key)!
      if (d.action === 'put') {
        if (!r.blobPath) continue
        const bytes = await cloud.getBlob(r.blobPath)
        if (r.hash && sha256(bytes) !== r.hash) continue // damaged on the way: try again next pass
        mkdirSync(dirname(path), { recursive: true })
        const tmp = `${path}.crankhog-tmp`
        writeFileSync(tmp, bytes)
        const mtime = Number((r.data as { mtimeMs?: number } | null)?.mtimeMs ?? r.changedAt) / 1000
        utimesSync(tmp, mtime, mtime)
        renameSync(tmp, path)
        const st = statSync(path)
        s.entries[id] = { ...stateAfterPull(d, r.hash ?? sha256(bytes), s.entries[id])!, size: st.size, mtimeMs: Math.floor(st.mtimeMs) }
      } else if (d.action === 'delete') {
        if (existsSync(path)) await this.deps.trash(path)
        s.entries[id] = stateAfterPull(d, undefined, s.entries[id])!
      } else if (d.action === 'same') {
        const next = stateAfterPull(d, r.hash ?? undefined, s.entries[id])
        if (next && existsSync(path)) {
          const st = statSync(path)
          s.entries[id] = { ...next, size: st.size, mtimeMs: Math.floor(st.mtimeMs) }
        } else if (next) s.entries[id] = next
      }
    }
  }

  private async push(cloud: FilesCloud, s: State, allowMassDelete: ReadonlySet<string> | undefined): Promise<HeldDelete[]> {
    const files = this.scan()
    const byKey = new Map(files.map((f) => [f.key, f]))
    const local = files.map((f) => ({
      kind: KIND.file,
      key: f.key,
      hash: this.localHash(f.path, f.size, f.mtimeMs, s.entries[recordId(KIND.file, f.key)]),
      changedAt: f.mtimeMs,
    }))
    const plan = planPush({ local, state: Object.values(s.entries), kinds: [KIND.file], ...(allowMassDelete ? { allowMassDelete } : {}) })
    const device = this.deps.deviceId()
    for (const item of plan.upserts) {
      const f = byKey.get(item.key)!
      const bytes = new Uint8Array(readFileSync(f.path))
      const hash = sha256(bytes)
      const path = blobPath(item.key)
      await cloud.putBlob(path, bytes)
      const id = recordId(KIND.file, item.key)
      const revs = await cloud.push([{ scope: 'files', kind: KIND.file, key: item.key, data: { size: f.size, mtimeMs: f.mtimeMs }, blobPath: path, deleted: false, hash, changedAt: f.mtimeMs, deviceId: device, baseRev: s.entries[id]?.rev }])
      s.entries[id] = { id, kind: KIND.file, key: item.key, hash, rev: revs.get(id) ?? 0, size: f.size, mtimeMs: f.mtimeMs }
    }
    if (plan.deletes.length > 0) {
      const now = Date.now()
      const revs = await cloud.push(plan.deletes.map((d) => ({ scope: 'files', kind: KIND.file, key: d.key, data: null, blobPath: null, deleted: true, hash: null, changedAt: now, deviceId: device, baseRev: s.entries[recordId(KIND.file, d.key)]?.rev })))
      // a delete the server refused leaves the newer file its content
      await cloud.removeBlobs(plan.deletes.filter((d) => revs.has(recordId(KIND.file, d.key))).map((d) => blobPath(d.key)))
      for (const d of plan.deletes) {
        const id = recordId(KIND.file, d.key)
        s.entries[id] = { id, kind: KIND.file, key: d.key, hash: '', rev: revs.get(id) ?? 0, deleted: true }
      }
      // and the newer file comes back now: the pull's cursor may be past it
      const refused = plan.deletes.filter((d) => !revs.has(recordId(KIND.file, d.key))).map((d) => d.key)
      if (refused.length > 0) await this.apply(cloud, s, await cloud.fetch(KIND.file, refused))
    }
    return plan.held
  }

  /** This device's upload queue and results, pushed when it changes. */
  private async pushOutbox(cloud: FilesCloud, s: State): Promise<void> {
    let data: unknown
    try {
      data = JSON.parse(readFileSync(this.deps.outboxFile, 'utf8'))
    } catch {
      return
    }
    const hash = hashValue(data)
    if (hash === s.outboxHash) return
    const device = this.deps.deviceId()
    const text = JSON.stringify(data)
    let path: string | null = null
    if (text.length > INLINE_MAX_CHARS) {
      path = `outbox/${encodeURIComponent(device)}.json.gz`
      await cloud.putBlob(path, gzipSync(Buffer.from(text, 'utf8')))
    }
    await cloud.push([{ scope: 'files', kind: KIND.outbox, key: device, data: path ? null : data, blobPath: path, deleted: false, hash, changedAt: Date.now(), deviceId: device }])
    s.outboxHash = hash
  }
}
