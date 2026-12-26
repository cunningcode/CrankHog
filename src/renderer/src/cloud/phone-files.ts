// The iPhone's own files (Documents/CrankHog: FIT exports, saved files) go up
// to the cloud under the same paths a Mac uses, so every Mac gets them in its
// ~/Documents/CrankHog. The iPhone only sends: Mac files stay off the phone.
import type { CloudApi } from '@cloud/api'
import { planPush, type HeldDelete } from '@core/cloud/plan'
import { KIND, fileBlobPath, recordId } from '@core/cloud/records'
import { db, type SyncStateRow } from '../db/db'
import { phoneFilesRoot } from '../platform/web-profiles'

const MAX_FILE_BYTES = 50 * 1024 * 1024

interface PhoneFile {
  key: string
  path: string
  size: number
  mtimeMs: number
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest('SHA-256', bytes))
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function listFiles(): Promise<PhoneFile[]> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  const out: PhoneFile[] = []
  const walk = async (dir: string, rel: string) => {
    let entries
    try {
      entries = (await Filesystem.readdir({ path: dir, directory: Directory.Documents })).files
    } catch {
      return // no CrankHog folder yet
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const path = `${dir}/${e.name}`
      const key = rel ? `${rel}/${e.name}` : e.name
      if (e.type === 'directory') await walk(path, key)
      else if (e.size <= MAX_FILE_BYTES) out.push({ key, path, size: e.size, mtimeMs: Math.floor(e.mtime) })
    }
  }
  // the open profile's own folder: Documents/CrankHog for the first
  await walk(phoneFilesRoot(), '')
  return out
}

async function readBytes(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  const { data } = await Filesystem.readFile({ path, directory: Directory.Documents })
  return typeof data === 'string' ? fromBase64(data) : new Uint8Array(await data.arrayBuffer())
}

export async function syncPhoneFiles(api: CloudApi, deviceId: () => string, allow: ReadonlySet<string>): Promise<{ held: Pick<HeldDelete, 'kind' | 'count' | 'of'>[] }> {
  const files = await listFiles()
  const state = (await db().syncState.where('kind').equals(KIND.file).toArray()) as SyncStateRow[]
  const byId = new Map(state.map((e) => [e.id, e]))
  const local = []
  for (const f of files) {
    const prev = byId.get(recordId(KIND.file, f.key))
    const hash = prev && !prev.deleted && prev.size === f.size && prev.mtimeMs === f.mtimeMs ? prev.hash : await sha256(await readBytes(f.path))
    local.push({ kind: KIND.file, key: f.key, hash, changedAt: f.mtimeMs })
  }
  const plan = planPush({ local, state, kinds: [KIND.file], allowMassDelete: allow })
  const byKey = new Map(files.map((f) => [f.key, f]))
  const device = deviceId()
  for (const item of plan.upserts) {
    const f = byKey.get(item.key)!
    const bytes = await readBytes(f.path)
    const hash = await sha256(bytes)
    const blobPath = fileBlobPath(item.key)
    await api.putBlob(blobPath, bytes)
    const id = recordId(KIND.file, item.key)
    const revs = await api.push([{ scope: 'files', kind: KIND.file, key: item.key, data: { size: f.size, mtimeMs: f.mtimeMs }, blobPath, deleted: false, hash, changedAt: f.mtimeMs, deviceId: device, baseRev: byId.get(id)?.rev }])
    await db().syncState.put({ id, kind: KIND.file, key: item.key, hash, rev: revs.get(id) ?? 0, size: f.size, mtimeMs: f.mtimeMs })
  }
  if (plan.deletes.length > 0) {
    const now = Date.now()
    const revs = await api.push(plan.deletes.map((d) => ({ scope: 'files' as const, kind: KIND.file, key: d.key, data: null, blobPath: null, deleted: true, hash: null, changedAt: now, deviceId: device, baseRev: byId.get(recordId(KIND.file, d.key))?.rev })))
    // a delete the server refused leaves the newer file its content. It isn't fetched back: files only go up from a phone
    await api.removeBlobs(plan.deletes.filter((d) => revs.has(recordId(KIND.file, d.key))).map((d) => fileBlobPath(d.key)))
    await db().syncState.bulkPut(plan.deletes.map((d) => ({ id: recordId(KIND.file, d.key), kind: KIND.file, key: d.key, hash: '', rev: revs.get(recordId(KIND.file, d.key)) ?? 0, deleted: true })))
  }
  return { held: plan.held.map(({ kind, count, of }) => ({ kind, count, of })) }
}
