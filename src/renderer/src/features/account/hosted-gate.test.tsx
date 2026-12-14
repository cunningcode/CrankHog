import 'fake-indexeddb/auto'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudStatus } from '@shared/ipc/contract'
import type { CloudConfig } from '@cloud/api'
import type * as WebCloud from '../../platform/web-cloud'

const native = vi.hoisted(() => ({ on: true }))
const build = vi.hoisted(() => ({ cloud: { url: 'http://127.0.0.1:54321', key: 'anon' } as CloudConfig | null }))
vi.mock('../../platform/native', () => ({ isNative: () => native.on }))
vi.mock('../../platform/web-cloud', async (importOriginal) => ({ ...(await importOriginal<typeof WebCloud>()), webCloudConfig: () => build.cloud }))
const { hostedGateShows, useHostedGate } = await import('./hosted-gate')
const { useTier } = await import('./tier')
const { webSessionKept } = await import('../../platform/web-cloud')
const { cloudStore } = await import('../../cloud/runtime')
const { rideStore } = await import('../../stores/ride')

// where supabase-js keeps the first profile's sign-in in the web and iPhone apps (web-cloud.ts, web-profiles.ts)
const SESSION_KEY = 'freegaz.web.cloud.crankhog-cloud'
const status = (patch: Partial<CloudStatus> = {}): CloudStatus => ({ available: true, signedIn: false, email: null, syncing: false, lastSyncAt: null, lastError: null, held: [], ...patch })
const facts = { iphone: true, cloud: true, signedIn: false, sessionKept: false, hold: null }

describe('the Hosted gate, decided', () => {
  it('stands in place of the iPhone app while the profile has no sign-in', () => {
    expect(hostedGateShows(facts)).toBe(true)
  })

  it('never in the Mac or web app, nor in a build with no cloud project (it fails open)', () => {
    expect(hostedGateShows({ ...facts, iphone: false })).toBe(false)
    expect(hostedGateShows({ ...facts, cloud: false })).toBe(false)
  })

  it('never for being offline: a sign-in kept on the phone counts even when the account can’t be reached', () => {
    expect(hostedGateShows({ ...facts, signedIn: true })).toBe(false)
    expect(hostedGateShows({ ...facts, sessionKept: true })).toBe(false)
  })

  it('never over a ride being recorded or saved, nor an FTP result waiting for the rider', () => {
    expect(hostedGateShows({ ...facts, hold: 'riding' })).toBe(false)
    expect(hostedGateShows({ ...facts, hold: 'ftp-choice' })).toBe(false)
  })
})

describe('the Hosted gate in the iPhone app', () => {
  beforeEach(() => {
    localStorage.clear()
    native.on = true
    build.cloud = { url: 'http://127.0.0.1:54321', key: 'anon' }
    cloudStore.setState({ status: status() })
    rideStore.setState({ active: false, saving: false, ftpTest: null })
  })
  afterEach(() => cleanup())

  it('reads the open profile’s own stored sign-in', () => {
    expect(webSessionKept()).toBe(false)
    localStorage.setItem(SESSION_KEY, JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u1' } }))
    expect(webSessionKept()).toBe(true)
    // another profile's sign-in is that profile's alone
    localStorage.clear()
    localStorage.setItem('freegaz.web.p.jo1a2b3c.cloud.crankhog-cloud.jo1a2b3c', '{}')
    expect(webSessionKept()).toBe(false)
  })

  it('shows with no sign-in, goes once signed in, and comes back on signing out or deleting the account', () => {
    const { result } = renderHook(() => useHostedGate())
    expect(result.current).toBe(true)
    act(() => {
      localStorage.setItem(SESSION_KEY, '{}')
      cloudStore.setState({ status: status({ signedIn: true, email: 'jo@example.com' }) })
    })
    expect(result.current).toBe(false)
    // supabase-js takes the stored session away before it says the rider signed out
    act(() => {
      localStorage.removeItem(SESSION_KEY)
      cloudStore.setState({ status: status() })
    })
    expect(result.current).toBe(true)
  })

  it('stays away offline, Hosted all along, while the session is kept but couldn’t be refreshed', () => {
    localStorage.setItem(SESSION_KEY, '{}')
    const gate = renderHook(() => useHostedGate())
    const tier = renderHook(() => useTier())
    act(() => cloudStore.setState({ status: status({ signedIn: false, lastError: 'Couldn’t reach the cloud.' }) }))
    expect(gate.result.current).toBe(false)
    expect(tier.result.current).toBe('hosted')
  })

  it('waits for a ride to be saved before standing in, if a sign-in goes mid-ride', () => {
    act(() => rideStore.setState({ active: true }))
    const { result } = renderHook(() => useHostedGate())
    expect(result.current).toBe(false)
    act(() => rideStore.setState({ active: false, saving: true }))
    expect(result.current).toBe(false)
    act(() => rideStore.setState({ saving: false }))
    expect(result.current).toBe(true)
  })

  it('never shows in a build without a cloud project, nor in the Mac and web apps, where Local stays Local', () => {
    build.cloud = null
    expect(renderHook(() => useHostedGate()).result.current).toBe(false)
    build.cloud = { url: 'http://127.0.0.1:54321', key: 'anon' }
    native.on = false
    localStorage.setItem(SESSION_KEY, '{}')
    expect(renderHook(() => useHostedGate()).result.current).toBe(false)
    expect(renderHook(() => useTier()).result.current).toBe('local')
  })
})
