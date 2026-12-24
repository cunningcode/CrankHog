import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { NO_ALERTS } from '@core/community/ride-texts'
import { community } from '../../community/client'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { hrZonesNow } from '../../db/athlete-repo'
import { WhoopSection } from './WhoopSection'

const navigate = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))

const invoke = vi.fn()
let connected = false
let refused = false
let morning: object | [] = []
let maxHr: number | null = null

beforeEach(async () => {
  await db().delete()
  await db().open()
  connected = false
  refused = false
  morning = []
  maxHr = null
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: { op?: string; claim?: string }) => {
    if (channel !== 'whoop') return { ok: true }
    if (req.op === 'status') return { ok: true, data: { connected, refused, connectedAt: connected ? 1 : null, maxHr } }
    if (req.op === 'morning') return { ok: true, data: morning }
    if (req.op === 'finish') {
      if (req.claim === 'ABCDE-FGHJK') {
        connected = true
        return { ok: true, data: { connected: true } }
      }
      return { ok: false, error: 'This WHOOP sign-in was started from another CrankHog account, so it wasn’t connected here.' }
    }
    return { ok: true, data: [] }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

const finishes = () => invoke.mock.calls.filter(([c, r]) => c === 'whoop' && (r as { op: string }).op === 'finish').map(([, r]) => (r as { claim: string }).claim)

describe('finishing a WHOOP sign-in in the app', () => {
  it('takes the code WHOOP’s page shows, typed in (the iPhone app)', async () => {
    render(<WhoopSection />)
    fireEvent.change(await screen.findByLabelText('Code from WHOOP’s page'), { target: { value: 'ABCDE-FGHJK' } })
    fireEvent.click(screen.getByTestId('whoop-finish'))
    await screen.findByTestId('whoop-connected')
    expect(finishes()).toEqual(['ABCDE-FGHJK'])
  })

  it('says why when the server won’t link it', async () => {
    render(<WhoopSection />)
    fireEvent.change(await screen.findByLabelText('Code from WHOOP’s page'), { target: { value: 'ZZZZZ-ZZZZZ' } })
    fireEvent.click(screen.getByTestId('whoop-finish'))
    expect(await screen.findByText(/started from another CrankHog account/)).toBeTruthy()
  })

  it('finishes with the claim the landing page put in the web app’s address, once', async () => {
    window.location.hash = '#/settings?tab=connections&whoop=ABCDE-FGHJK'
    render(<WhoopSection />)
    await waitFor(() => expect(finishes()).toEqual(['ABCDE-FGHJK']))
    await screen.findByTestId('whoop-connected')
  })

  it('sets the zones by the max heart rate WHOOP has, and lets go of it once disconnected', async () => {
    connected = true
    maxHr = 193
    const { unmount } = render(<WhoopSection />)
    expect((await screen.findByTestId('whoop-max-hr')).textContent).toBe('193 bpm')
    expect(await hrZonesNow()).toMatchObject({ source: 'whoop', maxHr: 193 })
    unmount()
    // disconnected on another device
    connected = false
    maxHr = null
    render(<WhoopSection />)
    await waitFor(async () => expect((await hrZonesNow()).source).toBe('guess'))
  })

  it('offers to connect again for the max heart rate, to a rider who connected before it was asked for', async () => {
    connected = true
    render(<WhoopSection />)
    await screen.findByTestId('whoop-connected')
    expect(screen.getByTestId('whoop-connect').textContent).toBe('Connect again')
    expect(screen.getByText(/allow body measurements/)).toBeTruthy()
  })

  it('offers to connect again when WHOOP stopped taking the connection', async () => {
    connected = true
    refused = true
    render(<WhoopSection />)
    expect((await screen.findByTestId('whoop-connected')).textContent).toContain('needs you to connect again')
    expect(screen.getByTestId('whoop-connect').textContent).toBe('Connect again')
  })

  it('offers a morning text, and the way to add a number, only where the server sends texts', async () => {
    connected = true
    morning = { notify: false, text: false, devices: 1, hasNumber: false }
    const asked = vi.spyOn(community, 'rideTextsAvailable').mockResolvedValue(NO_ALERTS)
    const { unmount } = render(<WhoopSection />)
    await screen.findByTestId('whoop-morning')
    await waitFor(() => expect(asked).toHaveBeenCalled())
    expect(screen.queryByText('Text')).toBeNull()
    expect(screen.queryByText(/needs your number/)).toBeNull()
    unmount()
    asked.mockResolvedValue({ ...NO_ALERTS, texts: true })
    render(<WhoopSection />)
    expect(await screen.findByText(/needs your number/)).toBeTruthy()
    expect(screen.getByText('Text')).toBeTruthy()
    fireEvent.click(screen.getByText(/Add it in Settings/))
    expect(navigate).toHaveBeenCalledWith({ to: '/settings', search: { tab: 'community', alerts: 'open' } })
    asked.mockRestore()
  })
})
