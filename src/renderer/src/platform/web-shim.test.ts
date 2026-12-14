import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke as contract } from '@shared/ipc/contract'
import { AppSettingsPatchSchema, DEFAULT_SETTINGS, type AppSettingsPatch } from '@shared/settings'
import { NO_CLOUD, OLLAMA_HERE } from './web-ai'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('./native', () => ({ isNative: () => native.on }))
const { createWebShim } = await import('./web-shim')

const outfit = { helmet: 'helmet.aero', jersey: 'jersey.hoops', pants: 'pants.tights', bike: 'bike.track' }

describe('settings in the web and iPhone apps', () => {
  beforeEach(() => localStorage.clear())

  it('holds a patch to the same schema as the Mac app', () => {
    expect(contract['settings.patch'].req).toBe(AppSettingsPatchSchema)
  })

  it('leaves out of a patch what the Mac app leaves out, never resetting what the rider has', async () => {
    const shim = createWebShim()
    await shim.invoke('settings.patch', { wardrobe: { outfit, secrets: ['spqr'] } })
    const odd = { units: 'metric', wardrobe: { secrets: 'spqr', seen: ['jersey.hoops'], outfit: { ...outfit, helmet: `helmet.${'x'.repeat(40)}` } } }
    let s = await shim.invoke('settings.patch', odd as unknown as AppSettingsPatch)
    expect(s.units).toBe('metric')
    expect(s.wardrobe).toEqual({ ...DEFAULT_SETTINGS.wardrobe, outfit, secrets: ['spqr'], seen: ['jersey.hoops'] })
    // nine secrets aren't cut to eight, and a wardrobe that isn't one doesn't reset it
    s = await shim.invoke('settings.patch', { wardrobe: { secrets: Array.from({ length: 9 }, (_, i) => `s${i}`) } })
    expect(s.wardrobe.secrets).toEqual(['spqr'])
    s = await shim.invoke('settings.patch', { speedUnit: 'kmh', wardrobe: 42 } as unknown as AppSettingsPatch)
    expect(s.speedUnit).toBe('kmh')
    expect(s.wardrobe.outfit).toEqual(outfit)
    // and what was kept is what comes back after a reload
    expect((await createWebShim().invoke('settings.get', {})).wardrobe).toEqual({ ...DEFAULT_SETTINGS.wardrobe, outfit, secrets: ['spqr'], seen: ['jersey.hoops'] })
  })

  it('refuses a patch the schema refuses, and changes nothing', async () => {
    const shim = createWebShim()
    await expect(shim.invoke('settings.patch', { units: 'furlongs' } as unknown as AppSettingsPatch)).rejects.toThrow(/Invalid request for "settings.patch"/)
    expect((await shim.invoke('settings.get', {})).units).toBe('imperial')
  })
})

describe('AI in the web and iPhone apps', () => {
  beforeEach(() => localStorage.clear())

  // web-ai.ts answers the ai.* channels through the rider's account; a build with no cloud project says so, never "needs the desktop app"
  it('goes through the account, and says so in a build without one', async () => {
    const shim = createWebShim()
    expect(await shim.invoke('ai.status', {})).toMatchObject({ provider: null, configured: false })
    expect(await shim.invoke('ai.complete', { purpose: 'ride-title', input: 'x' })).toEqual({ ok: false, error: NO_CLOUD, code: 'not-configured' })
    expect(await shim.invoke('ai.models', { provider: 'ollama' })).toEqual({ models: [], error: OLLAMA_HERE })
    const ended = new Promise((resolve) => shim.on('ai.stream.end', resolve))
    expect(await shim.invoke('ai.stream.start', { streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'x' }] })).toEqual({ ok: true })
    expect(await ended).toMatchObject({ streamId: 'stream-1', text: null, error: NO_CLOUD, code: 'not-configured' })
  })
})

describe('updates in the web and iPhone apps', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    native.on = false
  })

  it('says the web app updates itself and the iPhone app comes from the App Store', async () => {
    expect(await createWebShim().invoke('update.status', {})).toEqual({ state: 'unsupported', reason: 'web' })
    native.on = true
    const shim = createWebShim()
    for (const channel of ['update.status', 'update.check', 'update.download'] as const) expect(await shim.invoke(channel, {})).toEqual({ state: 'unsupported', reason: 'app-store' })
  })
})
