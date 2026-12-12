import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Switching profiles starts CrankHog again. With an update downloaded and
// waiting, Squirrel swaps the app bundle at the quit; a relaunch as well could
// start the old binary mid-swap, so the switch installs the update instead.

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, req: unknown) => unknown>(),
  relaunch: vi.fn(),
  quit: vi.fn(),
  base: '',
}))

vi.mock('electron', () => ({
  app: {
    relaunch: electron.relaunch,
    quit: electron.quit,
    setPath: () => undefined,
    getPath: (key: string) => (key === 'documents' ? join(electron.base, 'Documents') : electron.base),
  },
  shell: { trashItem: vi.fn() },
  ipcMain: { handle: (channel: string, fn: (event: unknown, req: unknown) => unknown) => electron.handlers.set(channel, fn) },
  net: {},
  protocol: {},
}))

const { openProfile, readRegistry } = await import('../profiles')
const { registerProfileHandlers } = await import('./profile-handlers')
const { SettingsStore } = await import('../store/settings-store')

const call = (channel: string, req: unknown) => electron.handlers.get(channel)!({ senderFrame: { url: 'app://freegaz/index.html' } }, req) as Promise<Record<string, unknown>>

describe('switching profiles on the Mac', () => {
  let riding = false
  let waiting = false
  const installUpdate = vi.fn(() => Promise.resolve(waiting))

  beforeEach(() => {
    vi.useFakeTimers()
    electron.base = mkdtempSync(join(tmpdir(), 'crankhog-profiles-'))
    electron.handlers.clear()
    electron.relaunch.mockClear()
    electron.quit.mockClear()
    installUpdate.mockClear()
    riding = false
    waiting = false
    openProfile(electron.base)
    registerProfileHandlers({ settings: SettingsStore.inDir(electron.base), riding: () => riding, installUpdate })
  })

  const addJo = async () => (await call('profiles.create', { name: 'Jo' })).id as string

  it('starts again in the chosen profile', async () => {
    const jo = await addJo()
    expect(await call('profiles.switch', { id: jo })).toEqual({ ok: true, restarting: true })
    expect(readRegistry(electron.base)).toMatchObject({ current: jo, switched: true })
    await vi.runAllTimersAsync()
    expect(electron.relaunch).toHaveBeenCalledOnce()
    expect(electron.quit).toHaveBeenCalledOnce()
  })

  it('installs a waiting update instead of relaunching beside it', async () => {
    const jo = await addJo()
    waiting = true
    await call('profiles.switch', { id: jo })
    await vi.runAllTimersAsync()
    expect(installUpdate).toHaveBeenCalledOnce()
    expect(electron.relaunch).not.toHaveBeenCalled()
    expect(electron.quit).not.toHaveBeenCalled()
    // the new version reads the choice and opens Jo's profile
    expect(readRegistry(electron.base).current).toBe(jo)
  })

  it('never switches during a ride', async () => {
    const jo = await addJo()
    riding = true
    expect(await call('profiles.switch', { id: jo })).toMatchObject({ ok: false })
    await vi.runAllTimersAsync()
    expect(readRegistry(electron.base).current).toBe('default')
    expect(electron.quit).not.toHaveBeenCalled()
  })

  it('gives a new profile this Mac’s screen settings but not its cloud id', async () => {
    SettingsStore.inDir(electron.base).patch({ appearance: 'dark', cloud: { deviceId: 'this-mac' } })
    registerProfileHandlers({ settings: SettingsStore.inDir(electron.base), riding: () => riding, installUpdate })
    const jo = await addJo()
    const saved = JSON.parse(readFileSync(join(electron.base, 'Profiles', jo, 'settings.json'), 'utf8'))
    expect(saved.appearance).toBe('dark')
    expect(saved.cloud.deviceId).toBe('')
  })
})
