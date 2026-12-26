import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordId, type CloudRecord, type RecordPush } from '@core/cloud/records'
import { SecretStore, type Cipher } from '../secrets/secret-store'
import { SecretsSync, type SecretsCloud } from './secrets-sync'
import { FilesSync, type FilesCloud } from './files-sync'

const plain: Cipher = { isAvailable: () => true, encrypt: (s) => Buffer.from(s, 'utf8'), decrypt: (b) => b.toString('utf8') }

/** The server's rules: one counter, an older change never overwrites a newer one, secrets kept apart from records. */
class FakeCloud implements SecretsCloud, FilesCloud {
  records = new Map<string, CloudRecord>()
  vault = new Map<string, string>()
  blobs = new Map<string, Uint8Array>()
  private rev = 0
  private write({ baseRev, ...r }: RecordPush): number | null {
    const id = recordId(r.kind, r.key)
    const cur = this.records.get(id)
    if (cur && r.changedAt < cur.changedAt) {
      if (baseRev !== cur.rev) return null
      r.changedAt = cur.changedAt
    }
    const rec = structuredClone({ ...r, rev: ++this.rev })
    this.records.set(id, rec)
    return rec.rev
  }
  async push(rs: readonly RecordPush[]) {
    const out = new Map<string, number>()
    for (const r of rs) {
      const rev = this.write(r)
      if (rev !== null) out.set(recordId(r.kind, r.key), rev)
    }
    return out
  }
  async pull(scope: 'secrets' | 'files', since: number) {
    return [...this.records.values()].filter((r) => r.scope === scope && r.rev > since).sort((a, b) => a.rev - b.rev).map((r) => structuredClone(r))
  }
  async fetch(kind: string, keys: readonly string[]) {
    return keys.map((k) => this.records.get(recordId(kind, k))).filter((r): r is CloudRecord => !!r)
  }
  async putSecret(name: string, value: string, changedAt: number, deviceId: string, baseRev?: number) {
    const rev = this.write({ scope: 'secrets', kind: 'secret', key: name, data: null, blobPath: null, deleted: false, hash: null, changedAt, deviceId, baseRev })
    if (rev !== null) this.vault.set(name, value)
    return rev
  }
  async getSecrets(names: readonly string[]) {
    return new Map(names.filter((n) => this.vault.has(n)).map((n) => [n, this.vault.get(n)!]))
  }
  async deleteSecret(name: string, changedAt: number, deviceId: string, baseRev?: number) {
    const rev = this.write({ scope: 'secrets', kind: 'secret', key: name, data: null, blobPath: null, deleted: true, hash: null, changedAt, deviceId, baseRev })
    if (rev !== null) this.vault.delete(name)
    return rev
  }
  async putBlob(path: string, bytes: Uint8Array) {
    this.blobs.set(path, new Uint8Array(bytes))
  }
  async getBlob(path: string) {
    return new Uint8Array(this.blobs.get(path)!)
  }
  async removeBlobs(paths: readonly string[]) {
    for (const p of paths) this.blobs.delete(p)
  }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crankhog-cloud-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('secrets sync', () => {
  const mac = (name: string, clock: { t: number }) => {
    const secrets = SecretStore.inDir(join(dir, name), plain)
    return { secrets, sync: new SecretsSync(secrets, () => name, () => clock.t) }
  }

  it('carries every key and token to another Mac, but never the session or its own state', async () => {
    const cloud = new FakeCloud()
    const clock = { t: 1000 }
    const a = mac('a', clock)
    const b = mac('b', clock)
    a.secrets.setJson('strava.tokens', { refreshToken: 'r1' })
    a.secrets.set('ai.key.anthropic', 'sk-1')
    a.secrets.set('cloud.session', 'not-for-the-cloud')
    await a.sync.pass(cloud)
    expect([...cloud.vault.keys()].sort()).toEqual(['ai.key.anthropic', 'strava.tokens'])
    expect([...cloud.records.values()].every((r) => r.data === null && r.hash === null)).toBe(true)
    await b.sync.pass(cloud)
    expect(b.secrets.get('ai.key.anthropic')).toBe('sk-1')
    expect(b.secrets.getJson('strava.tokens')).toEqual({ refreshToken: 'r1' })
    expect(b.secrets.get('cloud.session')).toBeNull()
    // nothing bounces back
    const revs = [...cloud.records.values()].map((r) => r.rev)
    await b.sync.pass(cloud)
    await a.sync.pass(cloud)
    expect([...cloud.records.values()].map((r) => r.rev)).toEqual(revs)
  })

  it('takes the newer token when both Macs refreshed, and carries a disconnect across', async () => {
    const cloud = new FakeCloud()
    const clock = { t: 1000 }
    const a = mac('a', clock)
    const b = mac('b', clock)
    a.secrets.set('strava.tokens', 'r1')
    await a.sync.pass(cloud)
    await b.sync.pass(cloud)
    clock.t = 2000
    a.secrets.set('strava.tokens', 'r2-from-a')
    clock.t = 3000
    b.secrets.set('strava.tokens', 'r2-from-b')
    await a.sync.pass(cloud)
    await b.sync.pass(cloud)
    await a.sync.pass(cloud)
    expect(a.secrets.get('strava.tokens')).toBe('r2-from-b')
    expect(b.secrets.get('strava.tokens')).toBe('r2-from-b')

    clock.t = 4000
    b.secrets.delete('strava.tokens')
    await b.sync.pass(cloud)
    await a.sync.pass(cloud)
    expect(a.secrets.get('strava.tokens')).toBeNull()
  })
})

describe('files sync', () => {
  const macFiles = (name: string) => {
    const docs = join(dir, name, 'Documents', 'CrankHog')
    const trashed: string[] = []
    const sync = new FilesSync({
      documents: () => docs,
      exportDir: () => join(docs, 'Rides'),
      outboxFile: join(dir, name, 'outbox.json'),
      stateFile: join(dir, name, 'cloud-files.json'),
      deviceId: () => name,
      trash: async (p) => {
        trashed.push(p)
        rmSync(p)
      },
    })
    return { docs, sync, trashed }
  }

  it('copies FIT files and pictures to another Mac with their dates, and sends the outbox along', async () => {
    const cloud = new FakeCloud()
    const a = macFiles('a')
    const b = macFiles('b')
    mkdirSync(join(a.docs, 'Rides'), { recursive: true })
    writeFileSync(join(a.docs, 'Rides', '2026-11-29 1405 - Hour.fit'), Buffer.from([1, 2, 3, 4]))
    writeFileSync(join(a.docs, 'Rides', '2026-11-29 1405 - Hour - coach.jpg'), Buffer.from([9, 9]))
    writeFileSync(join(a.docs, 'Rides', '.DS_Store'), 'x')
    utimesSync(join(a.docs, 'Rides', '2026-11-29 1405 - Hour.fit'), 1_700_000_000, 1_700_000_000)
    writeFileSync(join(dir, 'a', 'outbox.json'), JSON.stringify([{ id: 'strava:r1', status: 'done', activityId: '42' }]))
    await a.sync.pass(cloud)
    expect([...cloud.records.keys()].sort()).toEqual(['file|Rides/2026-11-29 1405 - Hour - coach.jpg', 'file|Rides/2026-11-29 1405 - Hour.fit', 'outbox|a'])
    await b.sync.pass(cloud)
    const fit = join(b.docs, 'Rides', '2026-11-29 1405 - Hour.fit')
    expect([...readFileSync(fit)]).toEqual([1, 2, 3, 4])
    expect(existsSync(join(b.docs, 'Rides', '.DS_Store'))).toBe(false)
    expect(Math.round((await import('node:fs')).statSync(fit).mtimeMs / 1000)).toBe(1_700_000_000)
    // nothing new goes up from b, and a second pass sends nothing
    const before = cloud.records.size
    const revs = [...cloud.records.values()].map((r) => r.rev)
    await b.sync.pass(cloud)
    await a.sync.pass(cloud)
    expect(cloud.records.size).toBe(before)
    expect([...cloud.records.values()].map((r) => r.rev)).toEqual(revs)
  })

  it('sends a file deleted on one Mac to the Trash on the other', async () => {
    const cloud = new FakeCloud()
    const a = macFiles('a')
    const b = macFiles('b')
    mkdirSync(join(a.docs, 'Rides'), { recursive: true })
    writeFileSync(join(a.docs, 'Rides', 'one.fit'), 'x')
    await a.sync.pass(cloud)
    await b.sync.pass(cloud)
    rmSync(join(a.docs, 'Rides', 'one.fit'))
    await a.sync.pass(cloud)
    await b.sync.pass(cloud)
    expect(b.trashed).toEqual([join(b.docs, 'Rides', 'one.fit')])
    expect(cloud.blobs.size).toBe(0)
  })

  it('brings a file back when the server keeps a newer copy than the one deleted here', async () => {
    const cloud = new FakeCloud()
    const a = macFiles('a')
    const b = macFiles('b')
    const on = (docs: string) => join(docs, 'Rides', 'one.fit')
    mkdirSync(join(a.docs, 'Rides'), { recursive: true })
    writeFileSync(on(a.docs), 'old')
    await a.sync.pass(cloud)
    await b.sync.pass(cloud)
    rmSync(on(b.docs))
    // the other Mac's newer copy lands between this one's pull and its delete
    writeFileSync(on(a.docs), 'newer')
    const soon = Date.now() / 1000 + 60
    utimesSync(on(a.docs), soon, soon)
    const push = cloud.push.bind(cloud)
    cloud.push = async (rs) => {
      cloud.push = push
      await a.sync.pass(cloud)
      return push(rs)
    }
    await b.sync.pass(cloud)
    expect(readFileSync(on(b.docs), 'utf8')).toBe('newer')
    // and it stays, on both
    await b.sync.pass(cloud)
    await a.sync.pass(cloud)
    expect(readFileSync(on(b.docs), 'utf8')).toBe('newer')
    expect(a.trashed).toEqual([])
    expect(cloud.records.get('file|Rides/one.fit')?.deleted).toBe(false)
  })

  it('holds back deleting a whole moved folder', async () => {
    const cloud = new FakeCloud()
    const a = macFiles('a')
    mkdirSync(join(a.docs, 'Rides'), { recursive: true })
    for (let i = 0; i < 30; i++) writeFileSync(join(a.docs, 'Rides', `${i}.fit`), String(i))
    await a.sync.pass(cloud)
    rmSync(join(a.docs, 'Rides'), { recursive: true })
    const { held } = await a.sync.pass(cloud)
    expect(held).toEqual([expect.objectContaining({ kind: 'file', count: 30 })])
    expect([...cloud.records.values()].some((r) => r.deleted)).toBe(false)
  })

  it('never writes outside its folders', () => {
    const a = macFiles('a')
    expect(a.sync.pathOf('../../etc/passwd')).toBeNull()
    expect(a.sync.pathOf('Rides/x.fit')).toBe(join(a.docs, 'Rides', 'x.fit'))
  })
})
