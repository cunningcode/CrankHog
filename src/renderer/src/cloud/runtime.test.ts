import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as DataSyncModule from './data-sync'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db } from '../db/db'

// the pass itself is data-sync.ts's, tested there: here it's a stand-in that finishes when the test says
const pass = vi.hoisted(() => ({ calls: 0, next: null as null | { resolve: () => void; reject: (e: Error) => void } }))
vi.mock('./data-sync', async (importOriginal) => ({
  ...(await importOriginal<typeof DataSyncModule>()),
  DataSync: class {
    ensureAccount = async () => {}
    touchSettings = async () => {}
    pass = () => {
      pass.calls++
      return new Promise<{ held: [] }>((resolve, reject) => {
        pass.next = { resolve: () => resolve({ held: [] }), reject }
      })
    }
  },
}))

const { cloudStore, startCloudSync } = await import('./runtime')

const status = { available: true, signedIn: true, email: 'rider@crankhog.test', syncing: false, lastSyncAt: null, lastError: null, held: [] }

/** Lets a write's `storagemutated` and a pass's awaits run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
}

/** The pass a timer started, finishing. */
async function finishPass(ok = true) {
  await vi.waitUntil(() => pass.next !== null, { timeout: 2000 })
  const p = pass.next!
  pass.next = null
  if (ok) p.resolve()
  else p.reject(new Error('offline'))
  await settle()
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  window.crankhog = {
    invoke: async (channel: string) => (channel === 'cloud.status' ? status : { ok: true }),
    on: () => () => {},
  } as unknown as CrankHogBridge
  await db().open()
  await startCloudSync()
  await vi.advanceTimersByTimeAsync(3000)
  await finishPass()
})

afterAll(() => vi.useRealTimers())

describe('changes only on this device (pending)', () => {
  it('is clear after a pass', () => {
    expect(cloudStore.getState()).toMatchObject({ syncing: false, pending: false, lastError: null })
    expect(cloudStore.getState().lastSyncAt).not.toBeNull()
  })

  it('is set by a write until the pass it asks for takes it up', async () => {
    await db().kv.put({ key: 'reinstall.test', value: 1 })
    await settle()
    expect(cloudStore.getState().pending).toBe(true)
    await vi.advanceTimersByTimeAsync(4000)
    expect(cloudStore.getState().pending).toBe(true) // still waiting out the few seconds after a change
    await vi.advanceTimersByTimeAsync(1000)
    expect(cloudStore.getState()).toMatchObject({ syncing: true, pending: false })
    await finishPass()
    expect(cloudStore.getState()).toMatchObject({ syncing: false, pending: false })
  })

  it('is set again by a write while a pass runs', async () => {
    await db().kv.put({ key: 'reinstall.test', value: 2 })
    await settle()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cloudStore.getState()).toMatchObject({ syncing: true, pending: false })
    await db().kv.put({ key: 'reinstall.test', value: 3 })
    await settle()
    await finishPass()
    expect(cloudStore.getState()).toMatchObject({ syncing: false, pending: true })
    await vi.advanceTimersByTimeAsync(5000)
    await finishPass()
    expect(cloudStore.getState().pending).toBe(false)
  })

  it('stays set when the pass fails', async () => {
    await db().kv.put({ key: 'reinstall.test', value: 4 })
    await settle()
    await vi.advanceTimersByTimeAsync(5000)
    await finishPass(false)
    expect(cloudStore.getState()).toMatchObject({ syncing: false, pending: true, lastError: 'offline' })
  })
})

describe('leaving the app and coming back', () => {
  const see = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const synced = async () => {
    await vi.advanceTimersByTimeAsync(5000)
    if (pass.next) await finishPass()
  }

  it('brings in other devices’ changes on return, with no focus event, but not for a flick away', async () => {
    await synced()
    window.dispatchEvent(new Event('online'))
    await synced()
    const before = pass.calls
    see('hidden')
    see('visible')
    await vi.advanceTimersByTimeAsync(5000)
    expect(pass.calls).toBe(before)
    see('hidden')
    await vi.advanceTimersByTimeAsync(20_000)
    see('visible')
    await vi.advanceTimersByTimeAsync(500)
    expect(pass.calls).toBe(before + 1)
    await finishPass()
  })

  it('leaves a window that stayed in sight for five minutes before a click back into it syncs', async () => {
    await synced()
    const before = pass.calls
    await vi.advanceTimersByTimeAsync(60_000)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(pass.calls).toBe(before)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(pass.calls).toBe(before + 1)
    await finishPass()
  })

  it('sends a change at once when the rider leaves', async () => {
    const before = pass.calls
    await db().kv.put({ key: 'reinstall.test', value: 5 })
    await settle()
    expect(pass.calls).toBe(before)
    see('hidden')
    await settle()
    expect(pass.calls).toBe(before + 1)
    await finishPass()
    see('visible')
    expect(cloudStore.getState().pending).toBe(false)
  })

  it('gives up on a request that never answers, so the next pass can run', async () => {
    const { bridgeCloud } = await import('./runtime')
    const was = window.crankhog
    window.crankhog = { ...was, invoke: () => new Promise(() => {}) } as unknown as CrankHogBridge
    const pulled = bridgeCloud.pull(0, 1).catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(90_000)
    window.crankhog = was
    expect(await pulled).toMatch(/didn’t answer/)
  })
})
