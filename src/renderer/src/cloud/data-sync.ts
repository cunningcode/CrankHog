// The page's side of cloud sync: every table in the local database, and the
// settings. A pass pulls what changed elsewhere, then pushes what changed
// here. Changes are found by comparing each row's hash with the one it had
// when it last synced (src/core/cloud/plan.ts), so no save code anywhere has
// to know about sync: a restore, an import or an upgrade are all picked up.
//
// The local database stays the one the app reads and writes. Sync only adds
// and replaces rows, deletes the ones deleted on another device, and never
// touches anything when the rider is signed out.

import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { hashValue } from '@core/cloud/hash'
import { planPull, planPush, stateAfterPull, maxRev, type HeldDelete, type LocalItem, type PullDecision, type SyncEntry } from '@core/cloud/plan'
import { INLINE_MAX_CHARS, KIND, PULL_PAGE, PUSH_BATCH, RIDER_SETTINGS_KEY, blobPathFor, dbKind, recordId, tableOfKind, type CloudRecord, type RecordPush } from '@core/cloud/records'
import type { RideStreams } from '@core/ride/streams'
import type { AppSettings, AppSettingsPatch } from '@shared/settings'
import { RIDER_SETTINGS_VERSION, deviceSettings, joinRiderSettings, lacksSettings, recordSettings, recordVersion, riderRecord, riderSettings } from '@shared/settings-sync'
import { completeActivity, type CrankHogDb, type OtherActivity, type SyncStateRow } from '../db/db'
import { GARMIN_CONNECT_ZONES_KEY, WHOOP_MAX_KEY } from '../db/hr-zones'
import { decodeStreams, encodeStreams, typedReplacer, typedReviver } from '../db/backup'
import { GARMIN_CARRY_KEY, GARMIN_COVERS_KEY, GARMIN_HIDDEN_KEY, HIDDEN_KEY } from '../plan/activities-repo'
import { clearLater } from '../plan/garmin-later'
import { forgetGarminDetail } from '../plan/garmin-detail'
import { forgetAiConsent } from '../ai/cloud-consent'
import { GAME_MERGES } from '@game/merges'

export interface DataCloud {
  push(records: RecordPush[]): Promise<Map<string, number>>
  pull(since: number, limit: number): Promise<CloudRecord[]>
  fetch(kind: string, keys: string[]): Promise<CloudRecord[]>
  putBlob(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>
  getBlob(path: string): Promise<Uint8Array>
  removeBlobs(paths: string[]): Promise<void>
}

export interface SettingsAccess {
  get(): AppSettings
  patch(patch: AppSettingsPatch): Promise<unknown>
}

/**
 * Tables that describe this device's copy only and never sync: sync's own
 * state, and caches every device rebuilds from synced data (each ride's
 * progression score, rebuilt from its streams).
 */
/**
 * Drops this device's Garmin rows and Garmin's lists (a different account is signing in, or the account is deleted):
 * they belong to the Garmin connection of the account before. The intervals.icu twins Garmin covered come off
 * intervals.icu's hidden list, so its next sync brings them back.
 */
export async function forgetGarminHere(d: CrankHogDb): Promise<void> {
  // the old rider's activity details in memory go too
  forgetGarminDetail()
  await d.transaction('rw', [d.activities, d.kv], async () => {
    await d.activities.where('source').equals('garmin').delete()
    // Use my weight and Use my heart rate from Garmin Connect, and what each last applied
    await d.kv.bulkDelete(['garmin.consent.weight', 'garmin.weighIn.applied', 'garmin.consent.heartRate', 'garmin.restingHr.applied', 'garmin.maxHr.applied', GARMIN_CONNECT_ZONES_KEY])
    const covers = (await d.kv.get(GARMIN_COVERS_KEY))?.value
    const hidden = (await d.kv.get(HIDDEN_KEY))?.value
    if (Array.isArray(covers) && Array.isArray(hidden)) await d.kv.put({ key: HIDDEN_KEY, value: (hidden as string[]).filter((id) => !(covers as string[]).includes(id)) })
    // and the old rider's say-so goes with them: a new account never inherits it
    await d.kv.bulkDelete([GARMIN_COVERS_KEY, GARMIN_CARRY_KEY, GARMIN_HIDDEN_KEY, 'garmin.activities.cursor', 'garmin.consent.coach', 'garmin.consent.autoSend', 'garmin.autoSend.last', 'garmin.autoSend.fails', 'garmin.edits.fails'])
    // WHOOP is the account's too: the say-so for the coach goes with it, and the max heart rate from it
    await d.kv.bulkDelete(['whoop.consent.coach', WHOOP_MAX_KEY])
    // and Plan around my calendar: whose calendar is read is the old rider's say-so
    await d.kv.delete('calendar.planAround')
    // with the library workouts sent to that Garmin Connect
    await clearLater(d)
  })
}

/**
 * Rows of a synced table that sync as a record kind of their own, which a CrankHog from before it doesn't know and so
 * skips (apply leaves out any kind it can't place): Garmin Connect's activities, which no build from before Garmin may
 * hand to its coach or to Claude (Garmin's agreement), live in `activities` here but go up as `db:garminActivities`.
 */
const PARTITIONS: readonly { kind: string; table: SyncedTable; holds: (row: Row) => boolean }[] = [{ kind: 'db:garminActivities', table: 'activities', holds: (row) => row.source === 'garmin' }]

/** The table a kind's records go in: its own, or the table a partition of rows lives in. */
const tableOf = (kind: string): string | null => PARTITIONS.find((p) => p.kind === kind)?.table ?? tableOfKind(kind)

/**
 * Whether a local row is one of `kind`'s: a row that changed kinds (a Garmin row that became something else, say) is
 * no longer the business of its old kind, so that kind's delete, pulled after the new kind's put, never takes it.
 */
function belongs(kind: string, table: string, row: Row): boolean {
  const part = PARTITIONS.find((p) => p.kind === kind)
  if (part) return part.holds(row)
  return !PARTITIONS.some((p) => p.table === table && p.holds(row))
}

export const LOCAL_ONLY_TABLES = ['syncState', 'rideScores', 'chatPhotos'] as const

/** Every other table in the local database. A new table must be added here or to LOCAL_ONLY_TABLES, or it won't sync (a test checks). */
export const SYNCED_TABLES = ['rides', 'rideStreams', 'workouts', 'ftpHistory', 'profile', 'kv', 'routes', 'routeRides', 'journeys', 'schedule', 'plans', 'activities', 'dayMarks', 'sessionWorkouts'] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

/** Tables numbered by the device (++id): their cloud key is '<deviceId>.<id>', mapped back to a local id here. */
const AUTO_ID: ReadonlySet<string> = new Set(['ftpHistory', 'profile'])
/** Written once when a ride is saved, never changed: pushed once, never hashed again. */
const STREAMS = 'rideStreams'

const META = '#meta'
const metaId = (k: string) => `${META}|${k}`
/** Bump when records are read differently, to pull everything again. */
const FORMAT = 1

type Row = Record<string, unknown>

/** A row as JSON the cloud keeps (typed arrays as base64, like backups). */
function encodeRow(table: string, row: Row): unknown {
  if (table === STREAMS) return encodeStreams(row as unknown as RideStreams)
  const json = JSON.parse(JSON.stringify(row, typedReplacer)) as Row
  if (AUTO_ID.has(table)) delete json.id
  return json
}

function decodeRow(table: string, data: unknown): Row {
  if (table === STREAMS) return decodeStreams(data as Record<string, unknown>) as unknown as Row
  const row = JSON.parse(JSON.stringify(data), typedReviver) as Row
  return table === 'activities' ? (completeActivity(row as unknown as OtherActivity) as unknown as Row) : row
}

const changedAtOf = (row: Row): number | undefined => (typeof row.updatedAt === 'number' ? row.updatedAt : undefined)

/** The account this database last synced with, kept after signing out (src/core/profiles/sign-in.ts); null if it never has. */
export async function lastAccountEmail(db: CrankHogDb): Promise<string | null> {
  return (await db.syncState.get(metaId('account')))?.hash || null
}

export interface PassResult {
  pulled: number
  pushed: number
  held: HeldDelete[]
}

export class DataSync {
  constructor(
    private readonly db: CrankHogDb,
    private readonly cloud: DataCloud,
    private readonly settings: SettingsAccess,
    private readonly deviceId: () => string,
    private readonly now: () => number = Date.now,
    /** The shape of the rider settings this version sends (a test plays other versions). */
    private readonly settingsVersion = RIDER_SETTINGS_VERSION,
    /**
     * Tables this copy never pushes, taking each row's hash from its record rather than working it out: a passing copy
     * that only reads (mcp/hosted.ts) has no use for it.
     */
    private readonly readOnly: ReadonlySet<string> = new Set(),
  ) {}

  /** This device's rider settings as the account's copy holds them. */
  private riderRecord(): Record<string, unknown> {
    return riderRecord(this.settings.get(), this.settingsVersion)
  }

  private table(name: string) {
    return this.db.table<Row, unknown>(name)
  }

  private keyPath(name: string): string {
    return this.table(name).schema.primKey.keyPath as string
  }

  private async meta(k: string): Promise<number> {
    return (await this.db.syncState.get(metaId(k)))?.rev ?? 0
  }

  private async setMeta(k: string, v: number, hash = ''): Promise<void> {
    await this.db.syncState.put({ id: metaId(k), kind: META, key: k, hash, rev: v })
  }

  /** Starts over when the signed-in account isn't the one this device last synced with, or records are read differently now. */
  async ensureAccount(email: string): Promise<void> {
    const row = await this.db.syncState.get(metaId('account'))
    if (row?.hash === email && (await this.meta('format')) === FORMAT) return
    // Garmin Connect's activities belong to the account that connected it: another account signing in here never gets them
    if (row?.hash && row.hash !== email) await forgetGarminHere(this.db)
    // and the last rider's OK for sending their data to an AI provider: a new rider gives their own
    if (row?.hash && row.hash !== email) await forgetAiConsent(this.db)
    await this.db.syncState.clear()
    await this.setMeta('account', 0, email)
    await this.setMeta('format', FORMAT)
  }

  /** Records that the rider's settings changed here, for last-writer-wins against another device's. */
  async touchSettings(at = this.now()): Promise<void> {
    await this.setMeta('settingsTouched', at)
  }

  /**
   * Pull, then push. `tables` limits the push to tables that changed since the
   * last pass (pulls always cover everything new). Kinds in `allowMassDelete`
   * may delete as many records as they need to.
   */
  async pass(opts: { tables?: readonly string[]; allowMassDelete?: ReadonlySet<string> } = {}): Promise<PassResult> {
    const pulled = await this.pull()
    const { pushed, held } = await this.push(opts.tables ?? SYNCED_TABLES, opts.allowMassDelete)
    return { pulled, pushed, held }
  }

  // ---- pull ------------------------------------------------------------------

  private async pull(): Promise<number> {
    let count = 0
    for (;;) {
      const since = await this.meta('cursor')
      const page = await this.cloud.pull(since, PULL_PAGE)
      if (page.length === 0) return count
      count += await this.apply(page)
      await this.setMeta('cursor', maxRev(page, since))
    }
  }

  /** Applies pulled records. Returns how many changed something here. */
  async apply(records: readonly CloudRecord[]): Promise<number> {
    let changed = 0
    const byKind = new Map<string, CloudRecord[]>()
    for (const r of records) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r])
    for (const [kind, recs] of byKind) {
      const table = tableOf(kind)
      if (table && (SYNCED_TABLES as readonly string[]).includes(table)) changed += await this.applyTable(table, recs, kind)
      else if (kind === KIND.settings) changed += await this.applySettings(recs)
      // 'device' records belong to the device that made them; anything else is from a newer CrankHog
    }
    return changed
  }

  private async stateFor(ids: readonly string[]): Promise<Map<string, SyncStateRow>> {
    const rows = await this.db.syncState.bulkGet([...ids])
    return new Map(rows.filter((r): r is SyncStateRow => !!r).map((r) => [r.id, r]))
  }

  private async applyTable(table: string, recs: readonly CloudRecord[], kind = dbKind(table)): Promise<number> {
    const auto = AUTO_ID.has(table)
    const state = await this.stateFor(recs.map((r) => recordId(r.kind, r.key)))
    // the local rows these records name
    const localKeys = recs.map((r) => (auto ? state.get(recordId(kind, r.key))?.localId : r.key))
    const rows = await this.table(table).bulkGet(localKeys.map((k) => k ?? '\u0000none'))
    const local = new Map<string, { hash: string; changedAt: number }>()
    recs.forEach((r, i) => {
      const row = localKeys[i] === undefined ? undefined : rows[i]
      if (!row || !belongs(kind, table, row)) return
      const id = recordId(kind, r.key)
      const st = state.get(id)
      const hash = table === STREAMS && st && !st.deleted ? st.hash : hashValue(encodeRow(table, row))
      local.set(id, { hash, changedAt: changedAtOf(row) ?? 0 })
    })
    const planned = planPull({ remote: recs, local: (id) => local.get(id), state, deviceId: this.deviceId() })
    // a kv record both sides changed whose key has a merge (Hoggeymon's records, `@game/merges`): taken as a put of the two merged, its state
    // the account's hash so the merge goes up on the next push
    const localRows = new Map<string, Row>()
    recs.forEach((r, i) => {
      const row = localKeys[i] === undefined ? undefined : rows[i]
      if (row) localRows.set(recordId(kind, r.key), row as Row)
    })
    const merged = new Set<string>()
    const decisions: PullDecision[] = planned.map((d) => {
      const id = recordId(kind, d.record.key)
      const st = state.get(id)
      const here = local.get(id)
      const changedHere = !!here && (!st || st.deleted === true || st.hash !== here.hash)
      if (table !== 'kv' || d.record.deleted || !GAME_MERGES[d.record.key] || !changedHere || (d.action !== 'put' && d.action !== 'keep-local')) return d
      merged.add(id)
      return { ...d, action: 'put' }
    })

    // fetch what's in blobs first: a Dexie transaction can't wait on the network
    const content = new Map<string, Row>()
    for (const d of decisions) {
      if (d.action !== 'put') continue
      const data = d.record.blobPath ? JSON.parse(strFromU8(gunzipSync(await this.cloud.getBlob(d.record.blobPath)))) : d.record.data
      content.set(recordId(kind, d.record.key), decodeRow(table, data))
    }
    if (auto) await this.matchUnsynced(table, decisions, content, state)

    let changed = 0
    const nextState: SyncStateRow[] = []
    await this.db.transaction('rw', this.table(table), async () => {
      for (const d of decisions) {
        const id = recordId(kind, d.record.key)
        const prev = state.get(id)
        if (d.action === 'put') {
          const theirs = content.get(id)!
          const mine = merged.has(id) ? localRows.get(id) : undefined
          const row: Row = mine ? { ...theirs, value: GAME_MERGES[d.record.key]!(mine.value, theirs.value) } : { ...theirs }
          if (auto && prev?.localId !== undefined) row.id = prev.localId
          const key = await this.table(table).put(row)
          const st = stateAfterPull(d, this.readOnly.has(table) ? (d.record.hash ?? '') : hashValue(encodeRow(table, mine ? theirs : row)), prev)!
          nextState.push(auto ? { ...st, localId: Number(key) } : st)
          changed++
        } else if (d.action === 'delete') {
          const key = auto ? prev?.localId : d.record.key
          const here = key === undefined ? undefined : ((await this.table(table).get(key)) as Row | undefined)
          if (key !== undefined && (!here || belongs(kind, table, here))) await this.table(table).delete(key)
          nextState.push(stateAfterPull(d, undefined, prev)!)
          changed++
        } else if (d.action === 'same') {
          const st = stateAfterPull(d, local.get(id)?.hash, prev)
          if (st) nextState.push(st)
        }
      }
    })
    await this.db.syncState.bulkPut(nextState)
    return changed
  }

  /**
   * An auto-numbered row pulled for the first time, whose content this device
   * already holds unsynced (the same FTP entered on both devices before they
   * met), takes that row's id instead of making a twin.
   */
  private async matchUnsynced(table: string, decisions: PullDecision[], content: Map<string, Row>, state: Map<string, SyncStateRow>): Promise<void> {
    const fresh = decisions.filter((d) => d.action === 'put' && state.get(recordId(d.record.kind, d.record.key))?.localId === undefined)
    if (fresh.length === 0) return
    const mapped = new Set((await this.db.syncState.where('kind').equals(dbKind(table)).toArray()).map((e) => e.localId).filter((x) => x !== undefined))
    const unsynced = new Map<string, number>()
    for (const row of await this.table(table).toArray()) {
      const id = row.id as number
      if (!mapped.has(id)) unsynced.set(hashValue(encodeRow(table, row)), id)
    }
    for (const d of fresh) {
      const id = recordId(d.record.kind, d.record.key)
      const h = hashValue(encodeRow(table, content.get(id)!))
      const localId = unsynced.get(h)
      if (localId === undefined) continue
      unsynced.delete(h)
      const prev = state.get(id)
      state.set(id, { ...(prev ?? { id, kind: d.record.kind, key: d.record.key, hash: h, rev: 0 }), localId })
    }
  }

  private async applySettings(recs: readonly CloudRecord[]): Promise<number> {
    const r = [...recs].filter((x) => x.key === RIDER_SETTINGS_KEY).sort((a, b) => b.rev - a.rev)[0]
    if (!r) return 0
    const id = recordId(KIND.settings, RIDER_SETTINGS_KEY)
    const state = await this.stateFor([id])
    if (!state.has(id) && !r.deleted && r.data) {
      // the first time this device meets the account's settings: merged, never replaced (joinRiderSettings says why)
      const { settings, kept } = joinRiderSettings(this.settings.get(), recordSettings(r.data))
      try {
        await this.settings.patch(settings)
      } catch (e) {
        console.warn('[cloud] settings from another device were not applied', e)
        return 0
      }
      if (kept) {
        // later than the account's copy, so the merge goes up and the server takes it
        await this.touchSettings(Math.max(this.now(), r.changedAt + 1))
        await this.db.syncState.put({ id, kind: r.kind, key: r.key, hash: r.hash ?? '', rev: r.rev })
        return 1
      }
    }
    const touched = await this.meta('settingsTouched')
    const [d] = planPull({
      remote: [r],
      local: () => ({ hash: hashValue(this.riderRecord()), changedAt: touched }),
      state,
      deviceId: this.deviceId(),
    })
    if (!d) return 0
    if (d.action === 'put') {
      try {
        await this.settings.patch(recordSettings(r.data))
      } catch (e) {
        console.warn('[cloud] settings from another device were not applied', e)
        return 0
      }
    }
    const st = stateAfterPull(d, hashValue(this.riderRecord()), state.get(id))
    const older = recordVersion(r.data) < this.settingsVersion
    if (st && d.action === 'put' && older && lacksSettings(recordSettings(r.data), riderSettings(this.settings.get()))) {
      // An older CrankHog's copy lacks a setting this device kept through the merge (its schema leaves out what it
      // doesn't know, the wardrobe say). Recorded as the account's hash, the merge goes up on the next push; otherwise
      // new devices never get that setting. It's the account's copy plus what that can't hold, so nothing in it is
      // newer: stamped just after the account's copy, the server takes it, and an edit the older device made since
      // (later than that) still wins when it comes up.
      // The limit, accepted (docs/CLOUD.md): what goes back is this device's value, which may be stale. A device that
      // slept through a newer value from another device and wakes to an older version's copy puts its old value back.
      // Only an older version's push sets that up, and it only takes the setting back to an earlier choice.
      await this.touchSettings(r.changedAt + 1)
      await this.db.syncState.put({ ...st, hash: r.hash ?? '' })
    } else if (st) await this.db.syncState.put(st)
    return d.action === 'put' ? 1 : 0
  }

  /** Brings back records the rider chose to keep after a held delete: their cloud copies are written here again. */
  async restore(kind: string, keys: readonly string[]): Promise<number> {
    const table = tableOf(kind)
    if (!table) return 0
    // forget the synced state, so each cloud copy is new to this device and goes in
    await this.db.syncState.bulkDelete(keys.map((k) => recordId(kind, k)))
    let n = 0
    for (let i = 0; i < keys.length; i += 200) {
      const recs = (await this.cloud.fetch(kind, keys.slice(i, i + 200))).filter((r) => !r.deleted)
      n += await this.applyTable(table, recs, kind)
    }
    return n
  }

  // ---- push ------------------------------------------------------------------

  private async push(tables: readonly string[], allowMassDelete: ReadonlySet<string> | undefined): Promise<{ pushed: number; held: HeldDelete[] }> {
    let pushed = 0
    const held: HeldDelete[] = []
    for (const table of tables) {
      if (!(SYNCED_TABLES as readonly string[]).includes(table) || this.readOnly.has(table)) continue
      const r = await this.pushTable(table, allowMassDelete)
      pushed += r.pushed
      held.push(...r.held)
    }
    pushed += await this.pushSettings()
    return { pushed, held }
  }

  private async pushTable(table: string, allowMassDelete: ReadonlySet<string> | undefined): Promise<{ pushed: number; held: HeldDelete[] }> {
    const parts = PARTITIONS.filter((p) => p.table === table)
    if (parts.length === 0) return this.pushKind(table, dbKind(table), null, allowMassDelete)
    // a table some of whose rows go as a kind of their own: its own kind takes the rest
    let pushed = 0
    const held: HeldDelete[] = []
    for (const [kind, holds] of [[dbKind(table), (row: Row) => !parts.some((p) => p.holds(row))] as const, ...parts.map((p) => [p.kind, p.holds] as const)]) {
      const r = await this.pushKind(table, kind, holds, allowMassDelete)
      pushed += r.pushed
      held.push(...r.held)
    }
    return { pushed, held }
  }

  private async pushKind(table: string, kind: string, holds: ((row: Row) => boolean) | null, allowMassDelete: ReadonlySet<string> | undefined): Promise<{ pushed: number; held: HeldDelete[] }> {
    const auto = AUTO_ID.has(table)
    const now = this.now()
    const state = (await this.db.syncState.where('kind').equals(kind).toArray()) as SyncStateRow[]
    const byLocalId = new Map(state.filter((e) => e.localId !== undefined && !e.deleted).map((e) => [e.localId!, e]))
    const byId = new Map(state.map((e) => [e.id, e]))
    const keyPath = this.keyPath(table)
    const rows = new Map<string, Row>()
    const local: LocalItem[] = []

    if (table === STREAMS) {
      // write-once: only rides this device hasn't synced yet are read and hashed
      for (const key of (await this.table(table).toCollection().primaryKeys()) as string[]) {
        const st = byId.get(recordId(kind, key))
        if (st && !st.deleted) {
          local.push({ kind, key, hash: st.hash, changedAt: now })
          continue
        }
        const row = await this.table(table).get(key)
        if (!row) continue
        rows.set(key, row)
        local.push({ kind, key, hash: hashValue(encodeRow(table, row)), changedAt: now })
      }
    } else {
      for (const row of await this.table(table).toArray()) {
        if (holds && !holds(row)) continue
        const localKey = row[keyPath]
        const key = auto ? (byLocalId.get(localKey as number)?.key ?? `${this.deviceId()}.${String(localKey)}`) : String(localKey)
        rows.set(key, row)
        local.push({ kind, key, hash: hashValue(encodeRow(table, row)), changedAt: changedAtOf(row) ?? now })
      }
    }

    const plan = planPush({ local, state, kinds: [kind], ...(allowMassDelete ? { allowMassDelete } : {}) })
    const device = this.deviceId()
    const records: RecordPush[] = []
    const localIds = new Map<string, number>()
    for (const item of plan.upserts) {
      const row = rows.get(item.key)!
      if (auto) localIds.set(item.key, row.id as number)
      const json = encodeRow(table, row)
      const text = JSON.stringify(json)
      let blobPath: string | null = null
      if (table === STREAMS || text.length > INLINE_MAX_CHARS) {
        blobPath = blobPathFor(kind, item.key)
        await this.cloud.putBlob(blobPath, gzipSync(strToU8(text)) as Uint8Array<ArrayBuffer>)
      }
      records.push({ scope: 'data', kind, key: item.key, data: blobPath ? null : json, blobPath, deleted: false, hash: item.hash, changedAt: item.changedAt, deviceId: device, baseRev: byId.get(recordId(kind, item.key))?.rev })
    }
    for (const del of plan.deletes) {
      records.push({ scope: 'data', kind, key: del.key, data: null, blobPath: null, deleted: true, hash: null, changedAt: now, deviceId: device, baseRev: byId.get(recordId(kind, del.key))?.rev })
    }
    const next: SyncStateRow[] = []
    /** What the server refused, for a newer change of its own. */
    const refused = new Set<string>()
    for (let i = 0; i < records.length; i += PUSH_BATCH) {
      const batch = records.slice(i, i + PUSH_BATCH)
      const revs = await this.cloud.push(batch)
      for (const r of batch) {
        const id = recordId(kind, r.key)
        if (!revs.has(id)) refused.add(r.key)
        const entry: SyncEntry = r.deleted ? { id, kind, key: r.key, hash: '', rev: revs.get(id) ?? 0, deleted: true } : { id, kind, key: r.key, hash: r.hash!, rev: revs.get(id) ?? 0 }
        next.push(auto && !r.deleted ? { ...entry, localId: localIds.get(r.key)! } : entry)
      }
    }
    await this.db.syncState.bulkPut(next)
    // deleted rows' blobs (only streams and big rows have one; removing a missing blob is harmless)
    const gone = plan.deletes.filter((d) => !refused.has(d.key)).map((d) => blobPathFor(kind, d.key))
    if (gone.length > 0) await this.cloud.removeBlobs(gone)
    // the newer change is taken now: the pull's cursor may be past it, and this device would keep its own for good
    if (refused.size > 0) await this.applyTable(table, await this.cloud.fetch(kind, [...refused]), kind)
    return { pushed: records.length, held: plan.held }
  }

  private async pushSettings(): Promise<number> {
    const s = this.settings.get()
    const device = this.deviceId()
    const now = this.now()
    const touched = (await this.meta('settingsTouched')) || now
    const items = [
      { kind: KIND.settings, key: RIDER_SETTINGS_KEY, data: riderRecord(s, this.settingsVersion), changedAt: touched },
      { kind: KIND.device, key: device, data: deviceSettings(s), changedAt: now },
    ]
    const state = await this.stateFor(items.map((i) => recordId(i.kind, i.key)))
    const records: RecordPush[] = []
    for (const i of items) {
      const hash = hashValue(i.data)
      if (state.get(recordId(i.kind, i.key))?.hash === hash) continue
      records.push({ scope: 'data', kind: i.kind, key: i.key, data: i.data, blobPath: null, deleted: false, hash, changedAt: i.changedAt, deviceId: device, baseRev: state.get(recordId(i.kind, i.key))?.rev })
    }
    if (records.length === 0) return 0
    const revs = await this.cloud.push(records)
    await this.db.syncState.bulkPut(records.map((r) => ({ id: recordId(r.kind, r.key), kind: r.kind, key: r.key, hash: r.hash!, rev: revs.get(recordId(r.kind, r.key)) ?? 0 })))
    // refused for a newer copy: taken now, as for any row
    if (records.some((r) => r.kind === KIND.settings) && !revs.has(recordId(KIND.settings, RIDER_SETTINGS_KEY))) await this.applySettings(await this.cloud.fetch(KIND.settings, [RIDER_SETTINGS_KEY]))
    return records.length
  }
}
