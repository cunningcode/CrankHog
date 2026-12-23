import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import { rememberConnectZones } from '../../db/hr-zones'
import { GARMIN_HEART_KEY, garminConsent, garminConsentAnswered } from '../../plan/garmin-consent'
import { GarminHeartNote } from './GarminHeartNote'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a> }))

const zones = { activityId: 'garmin-1', at: 1, maxHr: 194, bottoms: [98, 117, 137, 156, 176] }

beforeEach(async () => {
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('the note that heart rate comes from Garmin Connect', () => {
  it('shows only once Garmin has brought something, and Turn it off is kept as a no', async () => {
    render(<GarminHeartNote />)
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('garmin-heart-note')).toBeNull()
    await rememberConnectZones(zones)
    await waitFor(() => screen.getByTestId('garmin-heart-note'))
    fireEvent.click(screen.getByText('Turn it off'))
    await waitFor(() => expect(screen.queryByTestId('garmin-heart-note')).toBeNull())
    expect(await garminConsent(GARMIN_HEART_KEY)).toBe(false)
  })

  it('Got it keeps it on and never asks again', async () => {
    await rememberConnectZones(zones)
    render(<GarminHeartNote />)
    fireEvent.click(await screen.findByText('Got it'))
    await waitFor(() => expect(screen.queryByTestId('garmin-heart-note')).toBeNull())
    expect(await garminConsent(GARMIN_HEART_KEY)).toBe(true)
    expect(await garminConsentAnswered(GARMIN_HEART_KEY)).toBe(true)
  })
})
