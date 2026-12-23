import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { dateKey } from '@core/workout/schedule'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { GARMIN_AUTOSEND_KEY, setGarminConsent } from '../../plan/garmin-consent'
import { GarminSection } from './GarminSection'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

const invoke = vi.fn()
let connected = false

beforeEach(async () => {
  await db().delete()
  await db().open()
  connected = false
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: { op?: string; claim?: string }) => {
    if (channel !== 'garmin') return { ok: true }
    if (req.op === 'status') return { ok: true, data: { connected, permissions: connected ? ['ACTIVITY_EXPORT'] : [], connectedAt: connected ? 1 : null } }
    if (req.op === 'finish') {
      if (req.claim === 'ABCDE-FGHJK') {
        connected = true
        return { ok: true, data: { connected: true, switched: false } }
      }
      return { ok: false, error: 'This Garmin sign-in was started from another CrankHog account, so it wasn’t connected here.' }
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

const finishes = () => invoke.mock.calls.filter(([c, r]) => c === 'garmin' && (r as { op: string }).op === 'finish').map(([, r]) => (r as { claim: string }).claim)

describe('finishing a Garmin sign-in in the app', () => {
  it('takes the code Garmin’s page shows, typed in (the iPhone app)', async () => {
    render(<GarminSection />)
    fireEvent.change(await screen.findByLabelText('Code from Garmin’s page'), { target: { value: 'ABCDE-FGHJK' } })
    fireEvent.click(screen.getByTestId('garmin-finish'))
    await screen.findByTestId('garmin-connected')
    expect(finishes()).toEqual(['ABCDE-FGHJK'])
  })

  it('says why when the server won’t link it', async () => {
    render(<GarminSection />)
    fireEvent.change(await screen.findByLabelText('Code from Garmin’s page'), { target: { value: 'ZZZZZ-ZZZZZ' } })
    fireEvent.click(screen.getByTestId('garmin-finish'))
    expect(await screen.findByText(/started from another CrankHog account/)).toBeTruthy()
  })

  it('finishes with the claim the landing page put in the web app’s address, once', async () => {
    window.location.hash = '#/settings?tab=connections&garmin=ABCDE-FGHJK'
    render(<GarminSection />)
    await waitFor(() => expect(finishes()).toEqual(['ABCDE-FGHJK']))
    await screen.findByTestId('garmin-connected')
  })
})

describe('Send my week', () => {
  it('says what stays here and why, and when Garmin doesn’t let workouts in', async () => {
    connected = true
    await setGarminConsent(GARMIN_AUTOSEND_KEY, true)
    await db().schedule.put({ id: 'r', date: dateKey(Date.now()), name: 'Easy run', workoutId: null, workout: null, sport: 'run', session: { durationS: 2400 }, source: 'manual', createdAt: 0 } as never)
    render(<GarminSection />)
    expect((await screen.findByTestId('garmin-autosend-skips')).textContent).toMatch(/Easy run, \w+: It has no steps to send\./)
    expect(screen.getByTestId('garmin-no-workouts').textContent).toMatch(/allow Workouts for CrankHog in Garmin Connect/)
  })
})
