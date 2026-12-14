import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { settingsStore } from '../../stores/settings'
import { StravaSection } from './StravaSection'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))
let native = false
vi.mock('../../platform/native', () => ({ isNative: () => native }))

type Status = Record<string, unknown>
let status: Status
const invoke = vi.fn()
const calls = (channel: string) => invoke.mock.calls.filter(([c]) => c === channel).map(([, r]) => r as Record<string, unknown>)

beforeEach(async () => {
  await db().delete()
  await db().open()
  native = false
  settingsStore.setState(DEFAULT_SETTINGS, true)
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: Record<string, unknown>) => {
    if (channel === 'strava.status') return status
    if (channel === 'strava.connect') return { ok: false, error: 'Authorization Error: limit of connected athletes exceeded' }
    if (channel === 'strava.start') return { url: 'https://www.strava.com/oauth/authorize?client_id=283634' }
    if (channel === 'strava.finish') {
      if (req.claim === 'ABCDE-FGHJK') {
        status = { ...status, connected: true, via: 'account', athleteName: 'Jess K' }
        return { ok: true, athleteName: 'Jess K' }
      }
      return { ok: false, error: 'This Strava sign-in was started from another CrankHog account, so it wasn’t connected here.' }
    }
    if (channel === 'uploads.list') return { items: [] }
    if (channel === 'settings.patch') {
      const auto = (req as { autoUpload?: Partial<typeof DEFAULT_SETTINGS.autoUpload> }).autoUpload
      return { ...settingsStore.getState(), ...(auto ? { autoUpload: { ...settingsStore.getState().autoUpload, ...auto } } : {}) }
    }
    return { ok: true }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('Strava on the Mac', () => {
  it('shows one Connect with Strava button, and no API app boxes', async () => {
    status = { configured: false, connected: false, shared: true }
    render(<StravaSection />)
    expect(await screen.findByRole('button', { name: 'Connect with Strava' })).toBeTruthy()
    expect(screen.queryByPlaceholderText('123456')).toBeNull()
    expect(screen.queryByTestId('strava-own-app')).toBeNull()
  })

  it('offers a Strava API app of the rider’s own only once CrankHog’s app is turned away', async () => {
    status = { configured: false, connected: false, shared: true }
    render(<StravaSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect with Strava' }))
    expect(await screen.findByText(/limited number of riders/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('strava-own-app'))
    expect(screen.getByPlaceholderText('123456')).toBeTruthy()
  })

  it('keeps the setup open for a rider who has their own app saved already', async () => {
    status = { configured: true, connected: false, shared: true, clientId: '98765' }
    render(<StravaSection />)
    expect(await screen.findByPlaceholderText('98765')).toBeTruthy()
  })

  it('says whose app a connection is through', async () => {
    status = { configured: false, connected: true, shared: true, via: 'crankhog', athleteName: 'Jess K' }
    render(<StravaSection />)
    expect(await screen.findByText(/Connected as Jess K/)).toBeTruthy()
    expect(screen.getByText(/^Through CrankHog’s Strava app\. Strava keeps one connection to CrankHog per Strava account/)).toBeTruthy()
  })
})

describe('Strava in the web and iPhone apps, through the CrankHog account', () => {
  it('asks the rider to sign in to CrankHog first', async () => {
    status = { configured: false, connected: false, shared: true, account: true, signedIn: false }
    render(<StravaSection />)
    expect(await screen.findByTestId('strava-sign-in')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect with Strava' })).toBeNull()
  })

  it('opens Strava’s page from the account’s sign-in', async () => {
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect with Strava' }))
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://www.strava.com/oauth/authorize?client_id=283634' }]))
    expect(calls('strava.start')).toEqual([{ client: 'web' }])
    expect(calls('strava.connect')).toEqual([])
    expect(screen.queryByLabelText('Code from Strava’s page')).toBeNull()
  })

  it('takes the code Strava’s landing page shows, typed in (the iPhone app)', async () => {
    native = true
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    fireEvent.change(await screen.findByLabelText('Code from Strava’s page'), { target: { value: 'ABCDE-FGHJK' } })
    fireEvent.click(screen.getByTestId('strava-finish'))
    expect(await screen.findByTestId('strava-connected')).toBeTruthy()
    expect(screen.getByText(/Through your CrankHog account/)).toBeTruthy()
    expect(calls('strava.finish')).toEqual([{ claim: 'ABCDE-FGHJK' }])
  })

  it('says why when the server won’t connect it', async () => {
    native = true
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    fireEvent.change(await screen.findByLabelText('Code from Strava’s page'), { target: { value: 'ZZZZZ-ZZZZZ' } })
    fireEvent.click(screen.getByTestId('strava-finish'))
    expect(await screen.findByText(/started from another CrankHog account/)).toBeTruthy()
  })

  it('finishes with the claim the landing page put in the web app’s address, once', async () => {
    window.location.hash = '#/settings?tab=connections&strava=ABCDE-FGHJK'
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    expect((await screen.findByTestId('strava-connected')).textContent).toContain('Connected as Jess K')
    expect(screen.getByTestId('strava-message').textContent).toMatch(/^Connected as Jess K\. Rides now upload/)
    expect(calls('strava.finish')).toEqual([{ claim: 'ABCDE-FGHJK' }])
  })

  it('turns auto-upload on when the account connects Strava, for a rider who had it off', async () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, autoUpload: { strava: false, intervals: true } }, true)
    native = true
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    fireEvent.change(await screen.findByLabelText('Code from Strava’s page'), { target: { value: 'ABCDE-FGHJK' } })
    fireEvent.click(screen.getByTestId('strava-finish'))
    expect(await screen.findByTestId('strava-connected')).toBeTruthy()
    await waitFor(() => expect(settingsStore.getState().autoUpload).toEqual({ strava: true, intervals: true }))
    expect(calls('settings.patch')).toEqual([{ autoUpload: { strava: true } }])
  })

  it('never shows API app boxes', async () => {
    status = { configured: false, connected: false, shared: true, account: true, signedIn: true }
    render(<StravaSection />)
    await screen.findByRole('button', { name: 'Connect with Strava' })
    expect(screen.queryByPlaceholderText('123456')).toBeNull()
    expect(screen.queryByTestId('strava-own-app')).toBeNull()
  })
})
