import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { currentProfile } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { forgetGarminHealth } from '../../health/garmin-health'
import { GARMIN_WEIGHT_KEY, garminConsent } from '../../plan/garmin-consent'
import { GarminWeightSwitch } from './GarminWeightSwitch'

const invoke = vi.fn()

function account(days: { day: string; data: Record<string, unknown> }[]) {
  invoke.mockImplementation(async (_channel: string, req: { op: string }) => {
    if (req.op === 'status') return { ok: true, data: { connected: true, permissions: ['HEALTH_EXPORT'], connectedAt: 0 } }
    if (req.op === 'health') return { ok: true, data: days }
    return { ok: false, error: 'no' }
  })
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  forgetGarminHealth()
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})
afterEach(() => cleanup())

describe('Use my weight from Garmin Connect', () => {
  it('isn’t there until Garmin has sent a weight', async () => {
    account([{ day: '2026-12-11', data: { restingHr: 48 } }])
    render(<GarminWeightSwitch />)
    await waitFor(() => expect(invoke).toHaveBeenCalled())
    expect(screen.queryByText('Use my weight from Garmin Connect')).toBeNull()
  })

  it('starts off, says where the weight then goes, and turned on makes the latest weight the rider’s', async () => {
    await db().profile.add({ from: 0, weightKg: 80 } as never)
    // typed into Garmin Connect by hand: the weight alone
    account([{ day: '2026-12-11', data: { weightKg: 76.1 } }])
    render(<GarminWeightSwitch />)
    await waitFor(() => screen.getByText('Use my weight from Garmin Connect'))
    expect(document.body.textContent).toContain('your W/kg, the coach and Claude, crew race predictions, and the weight friends see on your rides')
    expect(screen.getByTestId('garmin-weight-latest').textContent).toMatch(/167\.8 lb/)
    expect(await garminConsent(GARMIN_WEIGHT_KEY)).toBe(false)
    expect((await currentProfile())?.weightKg).toBe(80)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(async () => expect((await currentProfile(Date.now() + 1))?.weightKg).toBe(76.1))
    expect(await garminConsent(GARMIN_WEIGHT_KEY)).toBe(true)
  })
})
