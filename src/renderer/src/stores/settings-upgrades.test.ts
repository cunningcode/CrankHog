import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { createWebShim } from '../platform/web-shim'
import { patchSettings, settingsStore } from './settings'
import { runSettingsUpgrades, type SettingsUpgrade } from './settings-upgrades'

/** The web shim, with intervals.icu set up or not (the shim itself never has a key) and Strava connected or not. */
function withIntervals(configured: boolean, strava: boolean | Record<string, boolean> = false) {
  const shim = createWebShim()
  const invoke: typeof shim.invoke = (channel, req) =>
    (channel === 'intervals.status'
      ? Promise.resolve({ configured })
      : channel === 'strava.status'
        ? Promise.resolve(typeof strava === 'boolean' ? { configured: false, connected: strava } : { configured: false, ...strava })
        : shim.invoke(channel, req)) as never
  window.crankhog = { ...shim, invoke }
}

/** An install from before the change: its settings file says auto-upload to intervals.icu and Completed activities are off. */
async function olderInstall() {
  settingsStore.setState(await patchSettings({ autoUpload: { intervals: false }, intervalsSync: { activities: false } }), true)
  expect(settingsStore.getState().upgrades).toEqual([])
}

const BOTH = ['intervals-auto-upload-on', 'intervals-activities-on']
/** Every upgrade there is, in order. */
const ALL = [...BOTH, 'journeys-on', 'strava-auto-upload-on']

beforeEach(() => {
  localStorage.clear()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('switching intervals.icu auto-upload and Completed activities on once', () => {
  it('turns both on where a key is saved, and only the once: switched back off, they stay off', async () => {
    withIntervals(true)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload).toEqual({ strava: true, intervals: true })
    expect(settingsStore.getState().intervalsSync.activities).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(ALL)

    await patchSettings({ autoUpload: { intervals: false }, intervalsSync: { activities: false } })
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
  })

  it('turns Completed activities on for a Mac that already had 1.6.3, where auto-upload was done', async () => {
    withIntervals(true)
    await olderInstall()
    await patchSettings({ autoUpload: { intervals: false }, upgrades: ['intervals-auto-upload-on'] })
    await runSettingsUpgrades()
    // the rider turned auto-upload off after 1.6.3 switched it on: that stays
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(ALL)
  })

  it('leaves them alone without a key, and saving one later is what turns them on (main does that)', async () => {
    withIntervals(false)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(ALL)
  })

  it('has nothing to change on a new install without a key', async () => {
    withIntervals(false)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(true)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(ALL)
  })

  it('switches Journeys on once for a rider who had it off, keeps their No map, and leaves it off once they turn it off again', async () => {
    withIntervals(false)
    settingsStore.setState(await patchSettings({ journeys: { enabled: false, mode: 'none', view: 'road' } }), true)
    await runSettingsUpgrades()
    expect(settingsStore.getState().journeys).toMatchObject({ enabled: true, mode: 'none', view: 'road', gps: true })
    expect(settingsStore.getState().upgrades).toEqual(ALL)

    await patchSettings({ journeys: { enabled: false } })
    await runSettingsUpgrades()
    expect(settingsStore.getState().journeys.enabled).toBe(false)
  })

  it('switches Strava auto-upload on once where Strava is connected, and leaves it off once the rider turns it off again', async () => {
    withIntervals(false, true)
    settingsStore.setState(await patchSettings({ autoUpload: { strava: false } }), true)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.strava).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(ALL)

    await patchSettings({ autoUpload: { strava: false } })
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.strava).toBe(false)
  })

  it('leaves Strava auto-upload alone where Strava isn’t connected: connecting is what turns it on', async () => {
    withIntervals(false, false)
    settingsStore.setState(await patchSettings({ autoUpload: { strava: false } }), true)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.strava).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(ALL)
  })

  it('waits for the web and iPhone apps to be signed in before deciding, then switches Strava auto-upload on once', async () => {
    withIntervals(false, { connected: false, account: true, shared: true, signedIn: false })
    settingsStore.setState(await patchSettings({ autoUpload: { strava: false } }), true)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.strava).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(ALL.filter((id) => id !== 'strava-auto-upload-on'))

    withIntervals(false, { connected: true, account: true, shared: true, signedIn: true })
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.strava).toBe(true)
    expect(settingsStore.getState().upgrades).toContain('strava-auto-upload-on')
  })

  it('tries a step again next launch when it fails, and still runs the ones after it', async () => {
    withIntervals(true)
    let fail = true
    const steps: SettingsUpgrade[] = [
      { id: 'flaky', patch: async () => (fail ? Promise.reject(new Error('main did not answer')) : { units: 'metric' }) },
      { id: 'steady', patch: async () => ({ weightUnit: 'kg' }) },
    ]
    await runSettingsUpgrades(steps)
    expect(settingsStore.getState().upgrades).toEqual(['steady'])
    expect(settingsStore.getState().units).toBe('imperial')
    fail = false
    await runSettingsUpgrades(steps)
    expect(settingsStore.getState().upgrades).toEqual(['steady', 'flaky'])
    expect(settingsStore.getState().units).toBe('metric')
  })
})
