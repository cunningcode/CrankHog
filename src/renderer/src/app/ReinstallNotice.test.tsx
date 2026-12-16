import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge, OutboxItemDto } from '@shared/ipc/contract'
import type * as OldInstall from './old-install'
import { cloudStore, type CloudState } from '../cloud/runtime'
import type { PendingRecovery } from '../db/rides-repo'
import { rideStore } from '../stores/ride'
import type { InstallFacts } from './old-install'
import { ReinstallNotice } from './ReinstallNotice'

const IOS26_HOME_SCREEN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const OLD: InstallFacts = { standalone: true, insetTop: 62, upright: true, screenShort: 402, native: false, userAgent: IOS26_HOME_SCREEN }

// what the page reads off the phone: happy-dom has no Home Screen or safe area
const device = vi.hoisted(() => ({ facts: null as InstallFacts | null }))
vi.mock('./old-install', async (importOriginal) => ({
  ...(await importOriginal<typeof OldInstall>()),
  readInstallFacts: () => device.facts!,
}))

const crashed: PendingRecovery = { rideId: 'ride-1', name: 'Sweet spot', startedAt: 1, records: 1200, simulated: false }

/** Signed in, a pass gone through with nothing held and nothing changed since. */
const synced: Partial<CloudState> = { syncing: false, lastSyncAt: 1, lastError: null, held: [], pending: false }

const upload = (status: OutboxItemDto['status'], updatedAt = 1): OutboxItemDto => ({
  id: 'up-1',
  rideId: 'ride-2',
  provider: 'strava',
  fitPath: 'Downloads/ride-2.fit',
  fileName: 'ride-2.fit',
  name: 'Tempo',
  status,
  attempts: 0,
  nextAttemptAt: 0,
  createdAt: 1,
  updatedAt,
})

/** The page's side of the bridge: the upload queue and the device's profiles, as the web shim answers them. */
const phone = { uploads: [] as OutboxItemDto[] | Error | 'no answer', profiles: 1 as number | Error, changed: null as null | ((item: OutboxItemDto) => void) }

const shown = () => screen.queryByTestId('reinstall-notice') !== null

/** Renders the note and lets the queue and profile reads answer. */
async function show() {
  render(<ReinstallNotice />)
  await act(async () => {})
}

beforeEach(() => {
  localStorage.clear()
  device.facts = OLD
  phone.uploads = []
  phone.profiles = 1
  phone.changed = null
  window.crankhog = {
    invoke: async (channel: string) => {
      if (channel === 'uploads.list') {
        if (phone.uploads === 'no answer') return new Promise(() => {})
        if (phone.uploads instanceof Error) throw phone.uploads
        return { items: phone.uploads }
      }
      if (channel === 'profiles.list') {
        if (phone.profiles instanceof Error) throw phone.profiles
        return { current: 'default', ask: false, profiles: Array.from({ length: phone.profiles }, (_, i) => ({ id: `p${i}`, name: null, createdAt: 1 })) }
      }
      throw new Error(`unexpected ${channel}`)
    },
    on: (event: string, listener: (item: OutboxItemDto) => void) => {
      if (event === 'uploads.changed') phone.changed = listener
      return () => {
        if (event === 'uploads.changed') phone.changed = null
      }
    },
  } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true }, ...synced })
  rideStore.setState({ active: false, saving: false, recoveries: [] })
})

afterEach(() => cleanup())

describe('the reinstall note', () => {
  it('shows on an old install once everything here is in the account, with the address to open in Safari', async () => {
    await show()
    expect(shown()).toBe(true)
    const words = screen.getByTestId('reinstall-notice').textContent
    expect(words).toContain(`${location.host}${location.pathname}`.replace(/\/$/, ''))
    expect(words).toContain('FIT file')
    expect(words).not.toContain('!')
  })

  it('never over a ride, or one still saving', async () => {
    rideStore.setState({ active: true })
    await show()
    expect(shown()).toBe(false)
    act(() => rideStore.setState({ active: false, saving: true }))
    expect(shown()).toBe(false)
    act(() => rideStore.setState({ saving: false }))
    expect(shown()).toBe(true)
  })

  it('waits for a sync to go through', async () => {
    cloudStore.setState({ lastSyncAt: null })
    await show()
    expect(shown()).toBe(false)
    act(() => cloudStore.setState({ syncing: true, lastSyncAt: 1 }))
    expect(shown()).toBe(false)
    act(() => cloudStore.setState({ syncing: false, lastError: 'offline' }))
    expect(shown()).toBe(false)
    act(() => cloudStore.setState({ lastError: null }))
    expect(shown()).toBe(true)
    act(() => cloudStore.setState({ status: { ...cloudStore.getState().status, signedIn: false } }))
    expect(shown()).toBe(false)
  })

  it('never while an unfinished ride waits to be recovered: it is only on this iPhone', async () => {
    rideStore.setState({ recoveries: [crashed] })
    await show()
    expect(shown()).toBe(false)
    act(() => rideStore.setState({ recoveries: [] }))
    expect(shown()).toBe(true)
  })

  it('waits while a change is still only on this device', async () => {
    await show()
    expect(shown()).toBe(true)
    act(() => cloudStore.setState({ pending: true }))
    expect(shown()).toBe(false)
    act(() => cloudStore.setState({ syncing: true, pending: false }))
    expect(shown()).toBe(false)
    act(() => cloudStore.setState({ syncing: false, lastSyncAt: 2 }))
    expect(shown()).toBe(true)
  })

  it('waits while a ride is on its way to Strava, not for one that stopped on an error', async () => {
    phone.uploads = [upload('queued')]
    await show()
    expect(shown()).toBe(false)
    act(() => phone.changed!(upload('uploading', 2)))
    expect(shown()).toBe(false)
    act(() => phone.changed!(upload('error', 3)))
    expect(shown()).toBe(true)
    act(() => phone.changed!(upload('queued', 4))) // Try again
    expect(shown()).toBe(false)
    act(() => phone.changed!(upload('done', 5)))
    expect(shown()).toBe(true)
  })

  it('stays down until the queue and the profiles have been read, and when they can’t be', async () => {
    phone.uploads = 'no answer' // the profiles are in, the queue isn't yet
    await show()
    expect(shown()).toBe(false)
    cleanup()
    phone.uploads = new Error('no queue')
    await show()
    expect(shown()).toBe(false)
    cleanup()
    phone.uploads = []
    phone.profiles = new Error('no profiles')
    await show()
    expect(shown()).toBe(false)
  })

  it('never with another profile on this iPhone', async () => {
    phone.profiles = 2
    await show()
    expect(shown()).toBe(false)
  })

  it('never in the iPhone app', async () => {
    device.facts = { ...OLD, native: true }
    await show()
    expect(shown()).toBe(false)
  })

  it('never on iOS before 26', async () => {
    device.facts = { ...OLD, userAgent: IOS26_HOME_SCREEN.replace('18_6', '18_5') }
    await show()
    expect(shown()).toBe(false)
  })

  it('stays gone once dismissed', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(shown()).toBe(false)
    cleanup()
    await show()
    expect(shown()).toBe(false)
  })
})
