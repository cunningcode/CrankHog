import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRide } from '@core/ride/normalize'
import type { RideSummary } from '@core/ride/types'
import type { CrankHogBridge, OutboxItemDto } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { db } from '../../db/db'
import { settingsStore } from '../../stores/settings'
import { StravaSendButton, StravaSendNote } from './StravaSend'
import { useStravaSend } from './use-upload'

/** A ride saved before Strava was connected. */
const past = (extra: Partial<RideSummary> = {}): RideSummary =>
  normalizeRide({
    id: 'r-past',
    name: 'Tempo',
    startedAt: Date.UTC(2026, 11, 1, 18),
    movingS: 3600,
    fit: { fileName: 'tempo.fit', path: '/Users/rider/Documents/CrankHog/tempo.fit', bytes: 90_000 },
    ...extra,
  } as RideSummary)

const item = (o: Partial<OutboxItemDto>): OutboxItemDto => ({
  id: 'strava:r-past',
  rideId: 'r-past',
  provider: 'strava',
  fitPath: '/Users/rider/Documents/CrankHog/tempo.fit',
  fileName: 'tempo.fit',
  name: 'Tempo',
  status: 'queued',
  attempts: 0,
  nextAttemptAt: 0,
  createdAt: 1,
  updatedAt: 1,
  ...o,
})

const invoke = vi.fn()
let changed: ((i: OutboxItemDto) => void)[] = []
/** Main, with Strava connected or not, a queue holding `items`, and `enqueue` answering a send. */
function fakeMain(o: { connected: boolean; items?: OutboxItemDto[]; enqueue?: () => Promise<unknown> }) {
  invoke.mockImplementation(async (channel: string) => {
    if (channel === 'strava.status') return { configured: true, connected: o.connected }
    if (channel === 'uploads.list') return { items: o.items ?? [] }
    if (channel === 'uploads.enqueue') return (o.enqueue ?? (async () => ({ id: 'strava:r-past', status: 'queued' })))()
    return { ok: true }
  })
}
const emit = (i: OutboxItemDto) => act(() => changed.forEach((f) => f(i)))

function RidePageStrava({ ride }: { ride: RideSummary }) {
  const strava = useStravaSend(ride.id, ride)
  return (
    <>
      <StravaSendButton control={strava} />
      <StravaSendNote control={strava} />
    </>
  )
}

beforeEach(async () => {
  invoke.mockReset()
  changed = []
  window.crankhog = {
    invoke,
    on: (channel: string, f: (i: OutboxItemDto) => void) => {
      if (channel === 'uploads.changed') changed.push(f)
      return () => (changed = changed.filter((g) => g !== f))
    },
    send: () => undefined,
  } as unknown as CrankHogBridge
  settingsStore.setState(DEFAULT_SETTINGS, true)
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('Send to Strava on a ride in History', () => {
  it('sends a past ride and follows it to its Strava activity, and then never offers it again', async () => {
    fakeMain({ connected: true })
    const ride = past()
    await db().rides.put(ride)
    render(<RidePageStrava ride={ride} />)
    const send = await screen.findByText('Send to Strava')
    await act(async () => fireEvent.click(send))
    expect(invoke).toHaveBeenCalledWith('uploads.enqueue', expect.objectContaining({ rideId: 'r-past', provider: 'strava', fitPath: '/Users/rider/Documents/CrankHog/tempo.fit', name: 'Tempo' }))

    emit(item({ status: 'queued', updatedAt: 10 }))
    expect(screen.getByRole('status').textContent).toBe('Queued for Strava')
    emit(item({ status: 'uploading', attempts: 1, updatedAt: 11 }))
    expect(screen.getByRole('status').textContent).toBe('Sending to Strava…')
    emit(item({ status: 'done', attempts: 1, activityId: '16234567890', updatedAt: 12 }))
    fireEvent.click(screen.getByText('View on Strava'))
    expect(invoke).toHaveBeenCalledWith('files.openUrl', { url: 'https://www.strava.com/activities/16234567890' })
    expect(screen.queryByText('Send to Strava')).toBeNull()
  })

  it('opens the Strava activity of a ride that went up when it was saved', async () => {
    fakeMain({ connected: true, items: [item({ status: 'done', attempts: 1, activityId: '42424242' })] })
    render(<RidePageStrava ride={past()} />)
    const link = await screen.findByText('View on Strava')
    // Strava's brand guidelines: the link back says "View on Strava" and stands out as a link (bold here)
    expect(link.closest('button')!.className).toContain('font-bold')
    expect(screen.queryByText('Send to Strava')).toBeNull()
  })

  it('keeps the manual upload on strava.com when Strava isn’t connected', async () => {
    fakeMain({ connected: false })
    render(<RidePageStrava ride={past()} />)
    fireEvent.click(await screen.findByText('Strava upload'))
    expect(invoke).toHaveBeenCalledWith('files.openUrl', { url: 'https://www.strava.com/upload/select' })
    expect(screen.queryByText('Send to Strava')).toBeNull()
  })

  it('offers nothing for a simulated or an imported ride', async () => {
    fakeMain({ connected: true })
    const { container, rerender } = render(<RidePageStrava ride={past({ simulated: true })} />)
    await act(async () => undefined)
    expect(container.textContent).toBe('')
    rerender(<RidePageStrava ride={past({ imported: { fileName: 'garmin.fit' } })} />)
    await act(async () => undefined)
    expect(container.textContent).toBe('')
  })

  it('says why Strava turned it down and sends it again on Try again', async () => {
    fakeMain({ connected: true, items: [item({ status: 'error', attempts: 1, lastError: 'Strava rejected the upload: Improperly formatted data' })] })
    render(<RidePageStrava ride={past()} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Couldn’t send this ride to Strava. Strava rejected the upload: Improperly formatted data.')
    await act(async () => fireEvent.click(screen.getByText('Try Strava again')))
    expect(invoke).toHaveBeenCalledWith('uploads.enqueue', expect.objectContaining({ rideId: 'r-past', provider: 'strava' }))
    emit(item({ status: 'queued', updatedAt: 20 }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Queued for Strava')
  })

  it('says so when the queue won’t take it, in main’s own words when it has them', async () => {
    fakeMain({ connected: true, enqueue: async () => ({ id: 'strava:r-past', status: 'error' }) })
    render(<RidePageStrava ride={past()} />)
    const send = await screen.findByText('Send to Strava')
    await act(async () => fireEvent.click(send))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t send this ride to Strava.')

    fakeMain({
      connected: true,
      enqueue: async () => {
        throw new Error("Error invoking remote method 'uploads.enqueue': Error: That FIT file isn’t in the CrankHog export folder.")
      },
    })
    await act(async () => fireEvent.click(screen.getByText('Try Strava again')))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t send this ride to Strava. That FIT file isn’t in the CrankHog export folder.')
  })
})
