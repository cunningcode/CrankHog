// @vitest-environment node
/* eslint-disable no-restricted-imports -- builds the server's file and loads it, as the server does: Node's own */
// The server's build of Claude's tools, end to end: a rider's phone syncs its
// database up, Claude calls the bundle the claude function loads, and the phone
// syncs again. The store here keeps the rules of supabase/migrations' records.
import 'fake-indexeddb/auto'
import { resolve } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CloudRecord, RecordPush } from '@core/cloud/records'
import { addDays } from '@core/workout/schedule'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { toolsOver, type Bundle, type Store } from '../../../../supabase/functions/claude/runner'
import type { Tools } from '../../../../supabase/functions/claude/handler'
import { DataSync, type DataCloud } from '../cloud/data-sync'
import { CrankHogDb, type OtherActivity } from '../db/db'

const USER = '00000000-0000-4000-8000-00000000000a'
const ZONE = 'America/New_York'
let bundle: Bundle

beforeAll(async () => {
  const out = mkdtempSync(resolve(tmpdir(), 'crankhog-claude-'))
  await build({ configFile: resolve(__dirname, '../../../../vite.claude.config.ts'), logLevel: 'silent', build: { outDir: out } })
  bundle = (await import(/* @vite-ignore */ pathToFileURL(resolve(out, 'tools.gen.js')).href)) as Bundle
}, 120_000)

/** The account's records, as the database keeps them, and what the function was given of them. */
function account() {
  const rows = new Map<string, CloudRecord>()
  let rev = 0
  let whoop: { day: string; data: unknown }[] | null = null
  const put = (r: RecordPush) => {
    const id = `${r.kind}|${r.key}`
    const had = rows.get(id)
    if (had && r.changedAt < had.changedAt) return
    rows.set(id, { ...structuredClone(r), rev: ++rev })
    return rev
  }
  const after = (since: number) => [...rows.values()].filter((r) => r.rev > since).sort((a, b) => a.rev - b.rev)
  const device: DataCloud = {
    push: async (records) => new Map(records.flatMap((r) => { const v = put(r); return v ? [[`${r.kind}|${r.key}`, v] as const] : [] })),
    pull: async (since, limit) => structuredClone(after(since).slice(0, limit)),
    fetch: async () => [],
    putBlob: async () => undefined,
    getBlob: async () => new Uint8Array(),
    removeBlobs: async () => undefined,
  }
  const pushes: { kind: string; key: string; deleted: boolean }[][] = []
  let failPush = false
  const store: Store = {
    async rpc<T>(fn: string, a: Record<string, unknown>) {
      expect(a.p_user).toBe(USER)
      if (fn === 'claude_whoop') return (whoop && whoop.filter((d) => d.day >= (a.p_from as string))) as T
      if (fn === 'claude_pull')
        return after(a.p_since as number)
          .filter((r) => (a.p_kinds as string[]).includes(r.kind) && r.kind !== 'db:garminActivities')
          .slice(0, a.p_limit as number)
          .map((r) => ({ scope: r.scope, kind: r.kind, key: r.key, data: r.data, blob_path: r.blobPath, deleted: r.deleted, hash: r.hash, changed_at: new Date(r.changedAt).toISOString(), device_id: r.deviceId, rev: r.rev })) as T
      if (failPush) throw new Error('down')
      const sent = a.p_rows as { kind: string; key: string; data: unknown; blob_path: string | null; deleted: boolean; hash: string; changed_at: string; device_id: string }[]
      pushes.push(sent)
      for (const r of sent) put({ scope: 'data', kind: r.kind, key: r.key, data: r.data, blobPath: r.blob_path, deleted: r.deleted, hash: r.hash, changedAt: Date.parse(r.changed_at), deviceId: r.device_id })
      return sent.length as T
    },
    getBlob: async () => new Uint8Array(),
    putBlob: async () => undefined,
  }
  return { device, store, pushes, setWhoop: (d: typeof whoop) => (whoop = d), fail: () => (failPush = true) }
}

let n = 0
/** A rider's device: a database of its own, syncing with the account. */
function phone(cloud: DataCloud) {
  const d = new CrankHogDb(`phone-${++n}`)
  const sync = new DataSync(d, cloud, { get: () => DEFAULT_SETTINGS, patch: async () => undefined }, () => 'phone')
  return { d, sync: () => sync.pass() }
}

let acct: ReturnType<typeof account>
let mine: ReturnType<typeof phone>
let tools: Tools
// the rider's day, as the tools go by: wherever this runs, it's often another day there
const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(Date.now())

const call = async (name: string, args: unknown = {}, changes = true, zone = ZONE) => {
  const a = await tools.call({ user: USER, changes, zone }, name, args)
  let data: Record<string, unknown> = {}
  try {
    data = JSON.parse(a.text) as Record<string, unknown>
  } catch {
    // an error in words
  }
  return { ...a, data }
}
const squash = (date: string) => ({ summary: 'Squash', actions: [{ type: 'add_session', date, sport: 'other', name: 'Squash', minutes: 60, effort: 'hard' }] })
const run = (o: Partial<OtherActivity>): OtherActivity => ({ id: 'x', startedAt: Date.now() - 86_400_000, sport: 'Run', subSport: null, name: 'Run', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 50, trainingEffect: null, garminLoad: null, device: null, group: 'run', ...o })

beforeEach(() => {
  acct = account()
  mine = phone(acct.device)
  tools = toolsOver(bundle, acct.store)
})

describe('Claude’s tools on the server', () => {
  it('lists the tools the rider allows, with instructions for an account rather than a Mac', () => {
    expect((tools.list(false) as { name: string }[]).map((t) => t.name)).not.toContain('make_changes')
    expect((tools.list(true) as { name: string }[]).map((t) => t.name)).toContain('save_plan')
    expect(tools.instructions).not.toMatch(/on their Mac/)
    expect(tools.instructions.length).toBeLessThanOrEqual(4096)
  })

  it('makes a change the rider’s phone takes at its next sync, and one undo there or here takes back', async () => {
    await mine.sync()
    const day = addDays(today, 3)
    const made = await call('make_changes', squash(day))
    expect(made.isError, made.text).toBe(false)
    await mine.sync()
    expect((await mine.d.schedule.toArray()).map((e) => [e.date, e.name])).toEqual([[day, 'Squash']])
    // Settings' list of what Claude did comes along
    expect((await mine.d.kv.get('claude.changes'))?.value).toMatchObject([{ id: made.data.id, kind: 'changes' }])
    // nothing but what changed goes up: no settings, no device
    expect(new Set(acct.pushes.flat().map((r) => r.kind))).toEqual(new Set(['db:schedule', 'db:kv']))

    expect((await call('undo_change')).data).toMatchObject({ undone: made.data.id })
    await mine.sync()
    expect(await mine.d.schedule.count()).toBe(0)
  })

  it('writes nothing for a read, or when the rider lets Claude only read', async () => {
    await mine.d.schedule.put({ id: 's1', date: today, name: 'Easy run', workoutId: null, workout: null, sport: 'run', session: { label: 'Easy run', durationS: 2400 }, source: 'user' } as never)
    await mine.sync()
    const cal = await call('get_calendar', { from: today, to: addDays(today, 7) }, false)
    expect(cal.data.sessions).toMatchObject([{ name: 'Easy run', minutes: 40 }])
    await call('get_training', {}, false)
    expect(await call('make_changes', squash(addDays(today, 1)), false)).toMatchObject({ isError: true, text: expect.stringMatching(/not change it/) })
    expect(acct.pushes).toEqual([])
  })

  it('keeps calls made at once apart, and every change of theirs', async () => {
    await mine.sync()
    const other = toolsOver(bundle, account().store)
    const days = [1, 2, 3, 4, 5].map((d) => addDays(today, d))
    const all = await Promise.all([...days.map((d) => call('make_changes', squash(d))), other.call({ user: USER, changes: true, zone: 'Asia/Tokyo' }, 'get_training', {})])
    expect(all.map((a) => a.isError)).toEqual(Array(6).fill(false))
    await mine.sync()
    expect((await mine.d.schedule.toArray()).map((e) => e.date).sort()).toEqual(days)
    expect(((await mine.d.kv.get('claude.changes'))?.value as unknown[]).length).toBe(5)
  })

  it('says so, and changes nothing, when the account can’t be written', async () => {
    await mine.sync()
    acct.fail()
    expect(await call('make_changes', squash(addDays(today, 1)))).toMatchObject({ isError: true, text: expect.stringMatching(/nothing was changed/) })
    await mine.sync()
    expect(await mine.d.schedule.count()).toBe(0)
  })

  it('saves a whole plan and takes it back again', async () => {
    await mine.sync()
    const start = addDays(today, 7)
    const saved = await call('save_plan', {
      name: 'Lake Placid base',
      sessions: Array.from({ length: 4 }, (_, w) => [
        { date: addDays(start, w * 7), sport: 'run', name: `Easy run ${w}`, steps: '- 40m Z2 Pace' },
        { date: addDays(start, w * 7 + 2), sport: 'bike', name: `Sweet spot ${w}`, steps: '- 10m 55%\n3x\n- 10m 90%\n- 5m 55%\n\n- 10m 50%' },
      ]).flat(),
    })
    expect(saved.isError, saved.text).toBe(false)
    await mine.sync()
    expect(await mine.d.schedule.count()).toBe(8)
    expect((await mine.d.plans.toArray()).map((p) => p.name)).toEqual(['Lake Placid base'])
    await call('undo_change')
    await mine.sync()
    expect([await mine.d.schedule.count(), await mine.d.plans.count()]).toEqual([0, 0])
  })

  it('takes back an FTP by when it’s from, never by a number another device gave another row', async () => {
    for (const ftpW of [200, 210, 220]) await mine.d.ftpHistory.add({ date: Date.now() - (300 - ftpW) * 1e6, ftpW, source: 'manual' })
    await mine.sync()
    expect((await call('make_changes', { summary: 'FTP', actions: [{ type: 'set_thresholds', ftpW: 250 }] })).isError).toBe(false)
    expect((await call('make_changes', { summary: 'FTP', actions: [{ type: 'set_thresholds', ftpW: 260 }] })).isError).toBe(false)
    await mine.sync()
    const ftps = async () => (await mine.d.ftpHistory.orderBy('date').toArray()).map((f) => f.ftpW)
    expect(await ftps()).toEqual([200, 210, 220, 250, 260])
    await call('undo_change')
    await mine.sync()
    expect(await ftps()).toEqual([200, 210, 220, 250])
  })

  it('never reads a Garmin activity, by whatever way it came', async () => {
    await mine.d.activities.bulkPut([
      run({ id: 'garmin-1', name: 'Norfolk Running', source: 'garmin', garminId: '1' }),
      run({ id: 'icu-1', name: 'Via intervals', source: 'intervals', externalId: '1', icuSource: 'GARMIN_CONNECT', startedAt: Date.now() - 2 * 86_400_000 }),
      run({ id: 'icu-2', name: 'Before labels', source: 'intervals', externalId: '2', startedAt: Date.now() - 3 * 86_400_000 }),
      run({ id: 'icu-3', name: 'Uploaded file', source: 'intervals', externalId: '3', icuSource: 'UPLOAD', startedAt: Date.now() - 4 * 86_400_000 }),
      run({ id: 'act-4', name: 'Imported here', source: 'fit', startedAt: Date.now() - 5 * 86_400_000 }),
    ])
    await mine.sync()
    const { text } = await call('get_training')
    expect(text).toMatch(/Uploaded file/)
    expect(text).toMatch(/Imported here/)
    expect(text).not.toMatch(/Norfolk|Via intervals|Before labels/)
    // the one switch, for when Garmin allows it: what intervals.icu passes on, still never Garmin Connect's own
    tools = toolsOver(bundle, acct.store, { garminViaIntervals: true })
    const allowed = (await call('get_training')).text
    expect(allowed).toMatch(/Via intervals/)
    expect(allowed).not.toMatch(/Norfolk/)
  })

  it('leaves what it didn’t read alone', async () => {
    await mine.d.activities.bulkPut([run({ id: 'garmin-1', source: 'garmin', garminId: '1' }), run({ id: 'icu-1', source: 'intervals', externalId: '1', icuSource: 'GARMIN_CONNECT' })])
    await mine.sync()
    await call('make_changes', { summary: 'Log', actions: [{ type: 'log_activity', date: today, sport: 'other', name: 'Squash', minutes: 60, effort: 'hard' }] })
    await mine.sync()
    expect((await mine.d.activities.toArray()).map((a) => a.source).sort()).toEqual(['garmin', 'intervals', 'manual'])
  })

  it('shows WHOOP only with Let my coach see WHOOP data on', async () => {
    acct.setWhoop(Array.from({ length: 10 }, (_, i) => ({ day: addDays(today, -i), data: { recovery: 41, hrv: 61, restingHr: 52 } })))
    await mine.sync()
    expect((await call('get_training')).text).not.toMatch(/WHOOP/i)
    await mine.d.kv.put({ key: 'whoop.consent.coach', value: true })
    await mine.sync()
    expect((await call('get_training')).text).toMatch(/WHOOP/)
  })

  it('goes by the rider’s own day, and keeps nothing from one call to the next', async () => {
    await mine.d.profile.add({ from: 0, name: 'Will', weightKg: 80 } as never)
    await mine.sync()
    const here = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(Date.now())
    // fourteen hours ahead and eleven behind: whatever the time now, they're on different days
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) expect((await call('get_calendar', { from: today, to: today }, true, zone)).data.today).toContain(here(zone))
    const other = toolsOver(bundle, account().store)
    expect((await other.call({ user: USER, changes: true, zone: ZONE }, 'get_training', {})).text).not.toMatch(/"weightKg":80/)
  })
})
