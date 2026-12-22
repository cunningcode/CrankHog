import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { currentProfile } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { forgetGarminHealth } from '../../health/garmin-health'
import { GARMIN_HEART_KEY, garminConsent } from '../../plan/garmin-consent'
import { GarminHeartRateSwitch } from './GarminHeartRateSwitch'

const invoke = vi.fn()
const today = () => new Date()
const dayKey = (back: number) => {
  const d = today()
  d.setDate(d.getDate() - back)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function account(days: { day: string; data: Record<string, unknown> }[]) {
  invoke.mockImplementation(async (_channel: string, req: { op: string }) => {
    if (req.op === 'status') return { ok: true, data: { connected: true, permissions: ['HEALTH_EXPORT'], connectedAt: 0 } }
    if (req.op === 'health') return { ok: true, data: days }
    return { ok: false, error: 'no' }
  })
}
const ride = (id: string, daysAgo: number, maxHr: number) =>
  db().activities.put({ id, startedAt: Date.now() - daysAgo * 86_400_000, sport: 'Ride', subSport: null, name: 'Ride', movingS: 3600, distanceM: null, avgHr: null, maxHr, hrLoad: null, trainingEffect: null, garminLoad: null, device: 'Edge 840', source: 'garmin' })

beforeEach(async () => {
  await db().delete()
  await db().open()
  forgetGarminHealth()
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})
afterEach(() => cleanup())

describe('Use my heart rate from Garmin Connect', () => {
  it('isn’t there until Garmin has sent a resting HR or a max', async () => {
    // a weight, and too few days of resting HR to go on
    account([{ day: dayKey(1), data: { weightKg: 75, restingHr: 48 } }])
    render(<GarminHeartRateSwitch />)
    await waitFor(() => expect(invoke).toHaveBeenCalled())
    expect(screen.queryByText('Use my heart rate from Garmin Connect')).toBeNull()
  })

  it('starts on, says where the numbers go, and turned off then on fills resting and max HR', async () => {
    await db().profile.add({ from: 0, restHr: 55, maxHr: 180, lthr: 165 } as never)
    account([0, 1, 2, 3, 4, 5, 6].map((back) => ({ day: dayKey(back), data: { restingHr: 47 } })))
    await ride('garmin-1', 2, 186)
    await ride('garmin-2', 6, 183)
    render(<GarminHeartRateSwitch />)
    await waitFor(() => screen.getByText('Use my heart rate from Garmin Connect'))
    expect(document.body.textContent).toContain('your zones (on the rides friends see too), your Hogbucks and your crew race predictions')
    expect(document.body.textContent).toContain('Garmin doesn’t share threshold HR')
    expect(screen.getByTestId('garmin-rest-hr').textContent).toMatch(/47 bpm, the middle of 7 days/)
    expect(screen.getByTestId('garmin-max-hr').textContent).toMatch(/186 bpm/)
    expect(await garminConsent(GARMIN_HEART_KEY)).toBe(true)
    await waitFor(() => screen.getByText('On'))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(async () => expect(await garminConsent(GARMIN_HEART_KEY)).toBe(false))
    await waitFor(() => screen.getByText('Off'))
    expect(await currentProfile()).toMatchObject({ restHr: 55, maxHr: 180 })
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(async () => expect(await currentProfile(Date.now() + 1)).toMatchObject({ restHr: 47, maxHr: 186, lthr: 165 }))
    expect(await garminConsent(GARMIN_HEART_KEY)).toBe(true)
  })
})
