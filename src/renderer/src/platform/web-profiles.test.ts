import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings } from '@shared/settings'
import { WEB_PROFILES_KEY } from '@core/profiles/web-keys'
import { webProfileHandlers } from './web-profiles'

const mine = mergeSettings(DEFAULT_SETTINGS, { appearance: 'dark', cloud: { deviceId: 'this-install' } })

describe('profiles in the web and iPhone apps', () => {
  let riding = false
  let reload = vi.fn()
  const handlers = () => webProfileHandlers({ settings: () => mine, riding: () => riding, reload })

  beforeEach(() => {
    localStorage.clear()
    riding = false
    reload = vi.fn()
    vi.useRealTimers()
  })

  it('makes a profile with its own settings, this device’s screen but not its cloud id', async () => {
    const h = handlers()
    const made = await h['profiles.create']({ name: 'Jo' })
    expect(made.ok).toBe(true)
    const list = await h['profiles.list']({})
    expect(list.profiles.map((p) => p.name)).toEqual([null, 'Jo'])
    expect(list.current).toBe('default')
    const saved = JSON.parse(localStorage.getItem(`freegaz.web.p.${made.id}.settings`)!)
    expect(saved.appearance).toBe('dark')
    expect(saved.cloud.deviceId).toBe('')
    // the first profile's own settings are untouched
    expect(localStorage.getItem('freegaz.web.settings')).toBeNull()
  })

  it('switches by writing the choice down and reloading, never during a ride', async () => {
    vi.useFakeTimers()
    const h = handlers()
    const { id } = await h['profiles.create']({ name: 'Jo' })
    riding = true
    expect(await h['profiles.switch']({ id: id! })).toMatchObject({ ok: false })
    expect(JSON.parse(localStorage.getItem(WEB_PROFILES_KEY)!).current).toBe('default')
    riding = false
    expect(await h['profiles.switch']({ id: id! })).toEqual({ ok: true, restarting: true })
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledOnce()
    expect(JSON.parse(localStorage.getItem(WEB_PROFILES_KEY)!)).toMatchObject({ current: id, switched: true })
  })

  it('choosing the open profile answers who’s riding without reloading', async () => {
    const h = handlers()
    expect(await h['profiles.switch']({ id: 'default' })).toEqual({ ok: true, restarting: false })
    expect(reload).not.toHaveBeenCalled()
  })

  it('removes a profile’s keys and database, and only that profile’s', async () => {
    const h = handlers()
    const { id } = await h['profiles.create']({ name: 'Jo' })
    localStorage.setItem(`freegaz.web.p.${id}.cloud.session`, 'token')
    localStorage.setItem('freegaz.web.settings', '{}')
    const other = new Dexie(`freegaz.p.${id}`)
    other.version(1).stores({ kv: 'key' })
    await other.table('kv').put({ key: 'x' })
    other.close()

    expect(await h['profiles.remove']({ id: id! })).toEqual({ ok: true })

    expect(Object.keys(localStorage).filter((k) => k.includes(id!))).toEqual([])
    expect(localStorage.getItem('freegaz.web.settings')).toBe('{}')
    expect(await Dexie.exists(`freegaz.p.${id}`)).toBe(false)
    expect((await h['profiles.list']({})).profiles.map((p) => p.id)).toEqual(['default'])
  })

  it('never removes the first profile', async () => {
    expect(await handlers()['profiles.remove']({ id: 'default' })).toMatchObject({ ok: false })
  })
})
