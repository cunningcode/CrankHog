import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRide } from '@core/ride/normalize'
import type { RideSummary } from '@core/ride/types'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { db } from '../../db/db'
import { settingsStore } from '../../stores/settings'
import { IntegrationsSection } from './IntegrationsSection'
import { StravaBackfillDialog } from './StravaBackfillDialog'

const day = 86_400_000
const ride = (id: string, name: string, daysAgo: number, extra: Partial<RideSummary> = {}): RideSummary =>
  normalizeRide({
    id,
    name,
    startedAt: Date.now() - daysAgo * day,
    movingS: 2700,
    fit: { fileName: `${id}.fit`, path: `/Users/rider/Documents/CrankHog/${id}.fit`, bytes: 60_000 },
    ...extra,
  } as RideSummary)

const invoke = vi.fn()
let connected = false
/** The build can connect riders to CrankHog's own Strava app. */
let shared = false
/** What a connect answers; null connects. */
let connectError: string | null = null
/** Main with a Strava app saved but not connected yet, and a queue that takes what it's given unless `refuse` says no. */
function fakeMain(refuse: (rideId: string) => boolean = () => false) {
  invoke.mockImplementation(async (channel: string, req: { rideId?: string }) => {
    switch (channel) {
      case 'strava.status':
        return { configured: !shared, connected, shared, ...(connected ? { athleteName: 'Jess', via: shared ? 'crankhog' : 'own' } : {}) }
      case 'strava.connect':
        if (connectError) return { ok: false, error: connectError }
        connected = true
        return { ok: true, athleteName: 'Jess' }
      case 'intervals.status':
        return { configured: false }
      case 'files.exportDir':
        return { dir: '/Users/rider/Documents/CrankHog' }
      case 'google.status':
        return { configured: false, builtInApp: false, connected: false, syncing: false }
      case 'uploads.list':
        return { items: [] }
      case 'uploads.enqueue':
        return { id: `strava:${req.rideId}`, status: refuse(req.rideId!) ? 'error' : 'queued' }
      default:
        return { ok: true }
    }
  })
}
const enqueued = () => invoke.mock.calls.filter(([c]) => c === 'uploads.enqueue').map(([, req]) => (req as { rideId: string }).rideId)

beforeEach(async () => {
  invoke.mockReset()
  connected = false
  shared = false
  connectError = null
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  settingsStore.setState(DEFAULT_SETTINGS, true)
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('Connecting Strava offers the rides saved before it', () => {
  it('lists them after Connect, sends the ticked ones, and says so', async () => {
    await db().rides.bulkPut([
      ride('tue', 'Sweet spot', 6),
      ride('sat', 'Endurance with the hog', 2),
      ride('sim', 'Simulated spin', 1, { simulated: true }),
      ride('old', 'Back in October', 45),
    ])
    fakeMain()
    render(<IntegrationsSection />)
    const connect = await screen.findByText('Connect Strava')
    await waitFor(() => expect((connect as HTMLButtonElement).disabled).toBe(false))
    await act(async () => fireEvent.click(connect))

    const list = await screen.findByTestId('strava-backfill')
    expect([...list.querySelectorAll('.font-semibold')].map((e) => e.textContent)).toEqual(['Endurance with the hog', 'Sweet spot'])
    fireEvent.click(screen.getByText('Sweet spot')) // untick it
    fireEvent.click(screen.getByText('Send 1 ride'))
    await waitFor(() => expect(screen.queryByTestId('strava-backfill')).toBeNull())
    expect(enqueued()).toEqual(['sat'])
    screen.getByText(/Connected as Jess\. .* Queued 1 ride for Strava\. They go up one at a time; each ride’s page in History shows how it went\./)
    expect((await db().rides.get('sat'))!.uploads?.strava?.status).toBe('queued')
    expect((await db().rides.get('tue'))!.uploads).toBeUndefined()
  })

  it('asks nothing when there is nothing to send', async () => {
    await db().rides.put(ride('sent', 'Already queued', 1, { uploads: { strava: { status: 'queued', at: 1 } } }))
    fakeMain()
    render(<IntegrationsSection />)
    const connect = await screen.findByText('Connect Strava')
    await waitFor(() => expect((connect as HTMLButtonElement).disabled).toBe(false))
    await act(async () => fireEvent.click(connect))
    await screen.findByText(/Rides now upload when you finish/)
    expect(screen.queryByTestId('strava-backfill')).toBeNull()
  })
})

describe("Connecting through CrankHog's own Strava app", () => {
  it('is one button, with no API app boxes, nor the way to them', async () => {
    shared = true
    fakeMain()
    render(<IntegrationsSection />)
    const connect = await screen.findByTestId('strava-connect')
    // Strava's own button image, named for screen readers
    expect(connect.querySelector('img')?.getAttribute('alt')).toBe('Connect with Strava')
    expect(screen.queryByPlaceholderText('123456')).toBeNull()
    expect(screen.queryByTestId('strava-own-app')).toBeNull()
    await act(async () => fireEvent.click(connect))
    expect(invoke).toHaveBeenCalledWith('strava.connect', { via: 'crankhog' })
    await screen.findByText(/Connected as Jess\. Rides now upload when you finish/)
    screen.getByText(/^Through CrankHog’s Strava app\./)
  })

  it('points to the rider’s own app when it fails, but not when the rider said no on Strava', async () => {
    shared = true
    connectError = 'Timed out waiting for Strava authorization'
    fakeMain()
    render(<IntegrationsSection />)
    const connect = await screen.findByTestId('strava-connect')
    await act(async () => fireEvent.click(connect))
    await screen.findByText(/^Timed out waiting for Strava authorization\. .*if it said the app is full, you can use a Strava API app of your own instead \(below\)\.$/)
    fireEvent.click(screen.getByTestId('strava-own-app'))
    screen.getByPlaceholderText('123456')

    connectError = 'Strava authorization access_denied'
    await act(async () => fireEvent.click(connect))
    await screen.findByText('Strava authorization access_denied.')
  })
})

describe('StravaBackfillDialog', () => {
  const earlier = [ride('a', 'Tempo', 1), ride('b', 'Recovery spin', 3), ride('c', 'VO2 max', 5)]

  it('sends nothing on Not now', async () => {
    fakeMain()
    const onClose = vi.fn()
    render(<StravaBackfillDialog earlier={earlier} onClose={onClose} />)
    fireEvent.click(screen.getByText('Not now'))
    expect(onClose).toHaveBeenCalledWith(null)
    expect(enqueued()).toEqual([])
  })

  it('can’t send with every ride unticked', () => {
    fakeMain()
    render(<StravaBackfillDialog earlier={earlier.slice(0, 1)} onClose={() => undefined} />)
    expect((screen.getByTestId('strava-backfill-send') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByText('Tempo'))
    expect(screen.getByTestId('strava-backfill-send').textContent).toBe('Send 0 rides')
    expect((screen.getByTestId('strava-backfill-send') as HTMLButtonElement).disabled).toBe(true)
  })

  it('says how many went and how many the queue turned down', async () => {
    await db().rides.bulkPut(earlier)
    fakeMain((id) => id === 'b')
    const onClose = vi.fn()
    render(<StravaBackfillDialog earlier={earlier} onClose={onClose} />)
    fireEvent.click(screen.getByText('Send 3 rides'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(enqueued()).toEqual(['a', 'b', 'c'])
    expect(onClose).toHaveBeenCalledWith('Queued 2 rides for Strava. They go up one at a time; each ride’s page in History shows how it went. 1 ride couldn’t be queued; send it from History.')
  })

  it('says so when none could be queued', async () => {
    fakeMain(() => true)
    const onClose = vi.fn()
    render(<StravaBackfillDialog earlier={earlier.slice(0, 2)} onClose={onClose} />)
    fireEvent.click(screen.getByText('Send 2 rides'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalledWith('Couldn’t queue those rides for Strava. Open one in History and send it from there to see why.')
  })
})
