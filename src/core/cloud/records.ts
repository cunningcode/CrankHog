// What a rider's cloud copy is made of (supabase/migrations/*_cloud_sync.sql).
// Everything is a record: a kind, a key, and either JSON data, a pointer to a
// blob in Storage, or (for secrets) nothing but the time it changed.

import { contentHash } from './hash'

/** Who pulls a record: the app's page (its database and settings), the Mac's keys and tokens, or the Mac's files. */
export type CloudScope = 'data' | 'secrets' | 'files'

export interface CloudRecord {
  scope: CloudScope
  /** 'db:<table>', 'settings', 'device', 'outbox', 'secret' or 'file'. */
  kind: string
  key: string
  /** JSON content; null when deleted, kept in a blob, or a secret. */
  data: unknown
  /** Path under the rider's Storage folder when the content is a blob. */
  blobPath: string | null
  deleted: boolean
  /** The content hash (src/core/cloud/hash.ts); null for secrets, which never send one. */
  hash: string | null
  /** When the change was made, epoch ms by this device's clock (CloudApi turns it into the server's and back). The later change wins a conflict. */
  changedAt: number
  deviceId: string
  /** Set by the server: the rider's own counter, in commit order. */
  rev: number
}

/** A record on its way up: the server sets rev. */
export type RecordPush = Omit<CloudRecord, 'rev'> & {
  /**
   * The rev this change was made on: the record's when it last synced here. When that's still the server's, nothing
   * came in between, and the change goes in whatever either clock says.
   */
  baseRev?: number
}

/** Kinds. Dexie tables are 'db:' plus the table name. */
export const KIND = {
  settings: 'settings',
  device: 'device',
  outbox: 'outbox',
  secret: 'secret',
  file: 'file',
} as const

export const dbKind = (table: string) => `db:${table}`
export const tableOfKind = (kind: string): string | null => (kind.startsWith('db:') ? kind.slice(3) : null)

/** The key of the rider-level settings record. */
export const RIDER_SETTINGS_KEY = 'rider'

/** JSON bigger than this goes to Storage as a gzipped blob instead of into the table. */
export const INLINE_MAX_CHARS = 200_000

/** Records per request, up and down. */
export const PUSH_BATCH = 200
export const PULL_PAGE = 500

/** One id for a record in maps and in the local sync state. Kinds never contain '|'. */
export const recordId = (kind: string, key: string) => `${kind}|${key}`

export function splitRecordId(id: string): { kind: string; key: string } {
  const at = id.indexOf('|')
  return { kind: id.slice(0, at), key: id.slice(at + 1) }
}

/** A blob's path for a record: the kind, then a hash of the key, so any key makes a name Storage accepts. */
export function blobPathFor(kind: string, key: string): string {
  return `${kind.replace(/[^a-z0-9_-]/gi, '_')}/${contentHash(key)}.json.gz`
}

/** A document's blob path: 'files/' and a hash of its path below ~/Documents/CrankHog. The Mac and the iPhone name the same file the same way. */
export const fileBlobPath = (key: string) => `files/${contentHash(key)}`
