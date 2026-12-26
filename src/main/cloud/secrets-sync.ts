// Every key and token in the SecretStore, synced through Vault: the value goes
// up through put_my_secret and comes down through get_my_secrets, and the
// records table only says when each changed. The sync's own state (and the
// cloud session) live in the SecretStore too, under 'cloud.', and never sync.
import { contentHash } from '@core/cloud/hash'
import { planPull, planPush, stateAfterPull, maxRev, type HeldDelete, type SyncEntry } from '@core/cloud/plan'
import { KIND, recordId, type CloudRecord } from '@core/cloud/records'
import type { SecretStore } from '../secrets/secret-store'

/** What secrets sync needs from the cloud (CloudApi has it all). */
export interface SecretsCloud {
  pull(scope: 'secrets', since: number): Promise<CloudRecord[]>
  fetch(kind: string, keys: readonly string[]): Promise<CloudRecord[]>
  putSecret(name: string, value: string, changedAt: number, deviceId: string, baseRev?: number): Promise<number | null>
  getSecrets(names: readonly string[]): Promise<Map<string, string>>
  deleteSecret(name: string, changedAt: number, deviceId: string, baseRev?: number): Promise<number | null>
}

const STATE = 'cloud.state.secrets'
const KINDS = [KIND.secret]
/** Kept on this Mac only: the cloud session and sync's own bookkeeping. */
export const isSyncedSecret = (name: string) => !name.startsWith('cloud.')

interface State {
  cursor: number
  entries: Record<string, SyncEntry>
  /** When each secret last changed on this Mac, for last-writer-wins. */
  touched: Record<string, number>
}

export class SecretsSync {
  private applying = false
  private mem: State | null = null

  constructor(
    private readonly secrets: SecretStore,
    private readonly deviceId: () => string,
    private readonly now: () => number = Date.now,
  ) {
    secrets.onChange((name) => {
      if (this.applying || !isSyncedSecret(name)) return
      this.state().touched[name] = this.now()
      this.save()
    })
  }

  /** The sync state, kept in memory and saved encrypted next to the secrets. */
  private state(): State {
    if (!this.mem) {
      const s = this.secrets.getJson<State>(STATE)
      this.mem = { cursor: s?.cursor ?? 0, entries: s?.entries ?? {}, touched: s?.touched ?? {} }
    }
    return this.mem
  }

  private save(): void {
    this.write(() => this.secrets.setJson(STATE, this.state()))
  }

  private write(fn: () => void): void {
    this.applying = true
    try {
      fn()
    } finally {
      this.applying = false
    }
  }

  /** Forgets what synced (on sign-out), so another account starts clean. */
  reset(): void {
    this.mem = null
    this.write(() => this.secrets.delete(STATE))
  }

  /** Pull what changed elsewhere, then push what changed here. */
  async pass(cloud: SecretsCloud, opts: { allowMassDelete?: ReadonlySet<string> } = {}): Promise<{ held: HeldDelete[] }> {
    await this.pull(cloud)
    const held = await this.push(cloud, opts.allowMassDelete)
    this.save()
    return { held }
  }

  private local(name: string): { hash: string; changedAt: number } | undefined {
    const v = this.secrets.get(name)
    return v === null ? undefined : { hash: contentHash(v), changedAt: this.state().touched[name] ?? 0 }
  }

  private async pull(cloud: SecretsCloud): Promise<void> {
    const s = this.state()
    for (;;) {
      const page = await cloud.pull('secrets', s.cursor)
      if (page.length === 0) return
      await this.apply(cloud, page.filter((r) => r.kind === KIND.secret && isSyncedSecret(r.key)))
      s.cursor = maxRev(page, s.cursor)
      this.save()
    }
  }

  private async apply(cloud: SecretsCloud, records: readonly CloudRecord[]): Promise<void> {
    const s = this.state()
    const decisions = planPull({
      remote: records,
      local: (id) => this.local(id.slice(KIND.secret.length + 1)),
      state: new Map(Object.entries(s.entries)),
      deviceId: this.deviceId(),
    })
    const wanted = decisions.filter((d) => d.action === 'put').map((d) => d.record.key)
    const values = await cloud.getSecrets(wanted)
    for (const d of decisions) {
      const name = d.record.key
      const id = recordId(KIND.secret, name)
      if (d.action === 'put') {
        const v = values.get(name)
        if (v === undefined) continue // the value isn't in Vault: leave this one for later
        this.write(() => this.secrets.set(name, v))
        delete s.touched[name]
        s.entries[id] = stateAfterPull(d, contentHash(v), s.entries[id])!
      } else if (d.action === 'delete') {
        this.write(() => this.secrets.delete(name))
        delete s.touched[name]
        s.entries[id] = stateAfterPull(d, undefined, s.entries[id])!
      } else if (d.action === 'same') {
        const next = stateAfterPull(d, this.local(name)?.hash, s.entries[id])
        if (next) s.entries[id] = next
      }
    }
  }

  private async push(cloud: SecretsCloud, allowMassDelete: ReadonlySet<string> | undefined): Promise<HeldDelete[]> {
    const s = this.state()
    const now = this.now()
    const local = this.secrets
      .names()
      .filter(isSyncedSecret)
      .map((name) => ({ kind: KIND.secret, key: name, hash: contentHash(this.secrets.get(name) ?? ''), changedAt: s.touched[name] ?? now }))
    const plan = planPush({ local, state: Object.values(s.entries), kinds: KINDS, ...(allowMassDelete ? { allowMassDelete } : {}) })
    for (const item of plan.upserts) {
      const value = this.secrets.get(item.key)
      if (value === null) continue
      const id = recordId(KIND.secret, item.key)
      const rev = await cloud.putSecret(item.key, value, item.changedAt, this.deviceId(), s.entries[id]?.rev)
      if (rev !== null) s.entries[id] = { id, kind: KIND.secret, key: item.key, hash: item.hash, rev }
      else await this.apply(cloud, await cloud.fetch(KIND.secret, [item.key])) // the cloud has a newer one: take it
    }
    for (const del of plan.deletes) {
      const id = recordId(KIND.secret, del.key)
      const rev = await cloud.deleteSecret(del.key, now, this.deviceId(), s.entries[id]?.rev)
      if (rev !== null) s.entries[id] = { id, kind: KIND.secret, key: del.key, hash: '', rev, deleted: true }
      else await this.apply(cloud, await cloud.fetch(KIND.secret, [del.key]))
    }
    return plan.held
  }
}
