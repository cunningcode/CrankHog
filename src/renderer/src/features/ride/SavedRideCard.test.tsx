import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRide } from '@core/ride/normalize'
import type { RideSummary } from '@core/ride/types'
import { GARMIN_IMPORT_URL } from '@core/support/garmin-import'
import type { CrankHogBridge } from '@shared/ipc/contract'
import type { SaveResult } from '../../db/rides-repo'
import { rideStore } from '../../stores/ride'
import { SavedRideCard } from './SavedRideCard'

const FIT = '/Users/rider/Documents/CrankHog/tempo.fit'
const invoke = vi.fn(async (channel: string) => (channel === 'uploads.list' ? { items: [] } : { ok: true }))

function show(o: { fitPath?: string | null; simulated?: boolean; uploads?: string[] } = {}) {
  const summary = normalizeRide({ id: 'r-1', name: 'Tempo', startedAt: Date.UTC(2026, 11, 1, 18), movingS: 3600, kj: 700, simulated: o.simulated ?? false } as RideSummary)
  const lastSaved: SaveResult = { summary, fitPath: o.fitPath === undefined ? FIT : o.fitPath, uploads: o.uploads ?? [], stravaSkip: null }
  rideStore.setState({ lastSaved, error: null })
  render(<SavedRideCard />)
  return within(screen.getByTestId('saved-ride'))
}

beforeEach(() => {
  invoke.mockClear()
  window.crankhog = { invoke, on: () => () => {} } as unknown as CrankHogBridge
})
afterEach(() => {
  cleanup()
  rideStore.setState({ lastSaved: null })
})

describe('Garmin Connect import on the saved ride', () => {
  it('comes right after the FIT file and opens Garmin’s import page', () => {
    const card = show()
    const garmin = card.getByRole('button', { name: 'Garmin Connect import' })
    expect(garmin.previousElementSibling).toBe(card.getByRole('button', { name: /FIT file/ }))
    fireEvent.click(garmin)
    expect(invoke).toHaveBeenCalledWith('files.openUrl', { url: GARMIN_IMPORT_URL })
  })

  it('isn’t offered for a simulated ride, or with no file to import', () => {
    expect(show({ simulated: true }).queryByRole('button', { name: 'Garmin Connect import' })).toBeNull()
    cleanup()
    expect(show({ fitPath: null }).queryByRole('button', { name: 'Garmin Connect import' })).toBeNull()
  })
})
