import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TrainerController } from '@core/control/trainer-controller'
import { RideSession, type JournalSink } from '@core/ride/session'
import { SensorHub } from '@core/sensors/hub'
import { FakeClock } from '@core/time/clock'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { bridge } from '../platform/bridge'
import { createWebShim } from '../platform/web-shim'
import { settingsStore } from '../stores/settings'
import { db } from './db'
import { normalizeRide } from '@core/ride/normalize'
import type { RideSummary } from '@core/ride/types'
import { pendingRecoveries, recoverRide, saveFinishedRide, sendRideToStrava, sendRidesToStrava, stravaBackfillRides } from './rides-repo'

// the journal sink the ride runner uses, through the web shim's journal
const journal: JournalSink = {
  begin: async (rideId, meta) => {
    await bridge().invoke('journal.begin', { rideId, meta })
  },
  append: async (rideId, seq, lines) => (await bridge().invoke('journal.append', { rideId, seq, lines })).durableSeq,
  close: async (rideId) => {
    await bridge().invoke('journal.close', { rideId })
  },
}

/** A ride on a classic trainer with a speed sensor and an HR strap, left behind by a crash after `seconds`. */
async function crashedSpeedRide(rideId: string, seconds: number) {
  const clock = new FakeClock(Date.UTC(2026, 10, 15, 7, 0, 0))
  const hub = new SensorHub()
  const session = new RideSession(
    { clock, hub, controller: new TrainerController(), journal, setPaused: () => undefined },
    { rideId, name: 'Morning spin', kind: 'free', simulated: false, athlete: { ftpW: 250, weightKg: 75 }, autoPause: true },
  )
  session.start()
  session.command({ type: 'togglePause' }) // "Start now"
  for (let t = 250; t <= seconds * 1000; t += 250) {
    clock.advance(250)
    hub.ingest({ metric: 'speed', value: 9, tMono: t, sourceId: 'csc:wheel' })
    if (t % 1000 === 0) hub.ingest({ metric: 'hr', value: 140, tMono: t, sourceId: 'hr:hrs' })
    session.tick(t)
    await new Promise((r) => setTimeout(r, 0))
  }
  return session
}

beforeEach(async () => {
  window.crankhog = createWebShim()
  localStorage.clear()
  settingsStore.setState(DEFAULT_SETTINGS, true)
  await db().delete()
  await db().open()
})

describe('recovering a crashed ride', () => {
  it('recovers every second of a speed-and-HR ride started by hand, and only then lets the journal go', async () => {
    const session = await crashedSpeedRide('r-speed', 600)
    expect(session.records.length).toBeGreaterThanOrEqual(599)
    const [pending] = await pendingRecoveries()
    expect(pending).toMatchObject({ rideId: 'r-speed', name: 'Morning spin' })

    const saved = await recoverRide('r-speed')
    expect(saved!.summary).toMatchObject({ movingS: session.records.length, elapsedS: session.records.length, recovered: true, avgHr: 140 })
    expect(saved!.summary.distanceM).toBeGreaterThan(5000)
    expect((await db().rides.get('r-speed'))!.movingS).toBe(session.records.length)
    expect(await pendingRecoveries()).toEqual([])
  })

  it('lets a journal of a few seconds go, as finishing would have', async () => {
    await crashedSpeedRide('r-blip', 3)
    expect(await pendingRecoveries()).toEqual([])
    expect((await bridge().invoke('journal.pending', {})).journals).toEqual([])
    expect(await recoverRide('r-blip')).toBeNull()
  })
})

describe('uploading a saved ride', () => {
  it('queues it for intervals.icu only once a key is saved there, though auto-upload is on from the start', async () => {
    expect(settingsStore.getState().autoUpload.intervals).toBe(true)
    await crashedSpeedRide('r-no-key', 120)
    expect((await recoverRide('r-no-key'))!.uploads).toEqual([])

    const shim = window.crankhog
    const invoke: typeof shim.invoke = (channel, req) => (channel === 'intervals.status' ? Promise.resolve({ configured: true }) : shim.invoke(channel, req)) as never
    window.crankhog = { ...shim, invoke }
    await crashedSpeedRide('r-key', 120)
    expect((await recoverRide('r-key'))!.uploads).toEqual(['intervals'])

    settingsStore.setState({ autoUpload: { strava: true, intervals: false } })
    await crashedSpeedRide('r-off', 120)
    expect((await recoverRide('r-off'))!.uploads).toEqual([])
  })

  it("puts the journey's line in the description only with Journey ticked", async () => {
    const shim = window.crankhog
    const sent: string[] = []
    const invoke: typeof shim.invoke = (channel, req) => {
      if (channel === 'intervals.status') return Promise.resolve({ configured: true }) as never
      if (channel === 'uploads.enqueue') {
        sent.push((req as { description: string }).description)
        return Promise.resolve({ id: 'intervals:x', status: 'queued' }) as never
      }
      return shim.invoke(channel, req)
    }
    window.crankhog = { ...shim, invoke }
    settingsStore.setState({ autoUpload: { strava: false, intervals: true }, rideDescription: { text: 'Shed\nCrankHog.app', stats: [], journey: false } })
    const save = async (rideId: string) => {
      const session = await crashedSpeedRide(rideId, 120)
      const saved = await saveFinishedRide({ rideId, name: 'Free ride', kind: 'free', simulated: false, startedAt: Date.UTC(2026, 10, 15, 7), athlete: { ftpW: 250, weightKg: 75 }, records: session.records, descriptionExtra: 'Paris → Rome, day 9: 38.4 km today, 312 of 1421 km.' })
      expect(saved.uploads).toEqual(['intervals'])
    }
    await save('r-journey-off')
    settingsStore.setState({ rideDescription: { text: 'Shed\nCrankHog.app', stats: [], journey: true } })
    await save('r-journey-on')
    expect(sent).toEqual(['Shed\nCrankHog.app', 'Shed\nParis → Rome, day 9: 38.4 km today, 312 of 1421 km.\nCrankHog.app'])
  })
})

describe('sending a past ride to Strava', () => {
  /** A ride saved on 1 December, before Strava was connected. */
  const past = (extra: Partial<RideSummary> = {}): RideSummary =>
    normalizeRide({
      id: 'r-past',
      name: 'Tempo with Jess',
      kind: 'workout',
      startedAt: Date.UTC(2026, 11, 1, 18),
      movingS: 3600,
      avgPower: 182,
      np: 196,
      kj: 655,
      fit: { fileName: '2026-12-01-tempo.fit', path: '/Users/rider/Documents/CrankHog/2026-12-01-tempo.fit', bytes: 90_000 },
      ...extra,
    } as RideSummary)

  /** Main as the Mac app has it: the queue takes the ride. */
  const queue = (answer: { id: string; status: string } | Error = { id: 'strava:r-past', status: 'queued' }) => {
    const shim = window.crankhog
    const enqueue = vi.fn<(req: unknown) => Promise<{ id: string; status: string }>>(async () => {
      if (answer instanceof Error) throw answer
      return answer
    })
    const invoke: typeof shim.invoke = (channel, req) => (channel === 'uploads.enqueue' ? enqueue(req) : shim.invoke(channel, req)) as never
    window.crankhog = { ...shim, invoke }
    return enqueue
  }

  it('queues it for Strava with the name and description an automatic upload gets, and notes it on the ride', async () => {
    settingsStore.setState({ rideDescription: { text: 'Evening session · {stats}\nRidden on crankhog.app', stats: ['avgPower', 'np'], journey: true } })
    const ride = past()
    await db().rides.put(ride)
    const enqueue = queue()
    expect(await sendRideToStrava(ride)).toEqual({ id: 'strava:r-past', status: 'queued' })
    expect(enqueue).toHaveBeenCalledWith({
      rideId: 'r-past',
      provider: 'strava',
      fitPath: '/Users/rider/Documents/CrankHog/2026-12-01-tempo.fit',
      fileName: '2026-12-01-tempo.fit',
      name: 'Tempo with Jess',
      description: 'Evening session · Avg power 182 W · NP 196 W\nRidden on crankhog.app',
    })
    expect((await db().rides.get('r-past'))!.uploads).toEqual({ strava: { status: 'queued', at: expect.any(Number) } })
  })

  it('keeps an intervals.icu upload it already had', async () => {
    const ride = past({ uploads: { intervals: { status: 'queued', at: 1 } } })
    await db().rides.put(ride)
    queue()
    await sendRideToStrava(ride)
    expect((await db().rides.get('r-past'))!.uploads).toEqual({ intervals: { status: 'queued', at: 1 }, strava: { status: 'queued', at: expect.any(Number) } })
  })

  it('leaves the ride as it was when the queue turns it down', async () => {
    const ride = past()
    await db().rides.put(ride)
    // a queue that answers with an error rather than throwing
    queue({ id: 'strava:r-past', status: 'error' })
    expect(await sendRideToStrava(ride)).toEqual({ id: 'strava:r-past', status: 'error' })
    queue(new Error("Error invoking remote method 'uploads.enqueue': Error: That FIT file isn’t in the CrankHog export folder."))
    await expect(sendRideToStrava(ride)).rejects.toThrow(/export folder/)
    expect((await db().rides.get('r-past'))!.uploads).toBeUndefined()
  })

  it('never sends a simulated or imported ride, or one without a FIT file', async () => {
    const enqueue = queue()
    await expect(sendRideToStrava(past({ simulated: true }))).rejects.toThrow()
    await expect(sendRideToStrava(past({ imported: { fileName: 'garmin.fit' } }))).rejects.toThrow()
    await expect(sendRideToStrava(past({ fit: undefined }))).rejects.toThrow()
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('offering earlier rides once Strava is connected', () => {
  const now = Date.UTC(2026, 11, 8, 20)
  const day = 86_400_000
  const ride = (id: string, daysAgo: number, extra: Partial<RideSummary> = {}): RideSummary =>
    normalizeRide({
      id,
      name: id,
      startedAt: now - daysAgo * day,
      movingS: 2400,
      fit: { fileName: `${id}.fit`, path: `/Users/rider/Documents/CrankHog/${id}.fit`, bytes: 60_000 },
      ...extra,
    } as RideSummary)

  /** This Mac's queue holds `items`; enqueue answers `answer(rideId)`. */
  const queue = (items: { rideId: string; provider: string }[], answer: (rideId: string) => string | Error = () => 'queued') => {
    const shim = window.crankhog
    const enqueued: string[] = []
    const invoke: typeof shim.invoke = (channel, req) => {
      if (channel === 'uploads.list') return Promise.resolve({ items }) as never
      if (channel === 'uploads.enqueue') {
        const id = (req as { rideId: string }).rideId
        enqueued.push(id)
        const a = answer(id)
        return (a instanceof Error ? Promise.reject(a) : Promise.resolve({ id: `strava:${id}`, status: a })) as never
      }
      return shim.invoke(channel, req)
    }
    window.crankhog = { ...shim, invoke }
    return enqueued
  }

  it('finds the real rides of the last 30 days that never went to Strava, newest first', async () => {
    await db().rides.bulkPut([
      ride('tue', 6),
      ride('sat', 2),
      ride('old', 31),
      ride('sim', 1, { simulated: true }),
      ride('garmin', 1, { imported: { fileName: 'garmin.fit' } }),
      ride('sent-elsewhere', 3, { uploads: { strava: { status: 'queued', at: 1 } } }),
      ride('in-queue', 4),
    ])
    queue([{ rideId: 'in-queue', provider: 'strava' }])
    expect((await stravaBackfillRides(now)).map((r) => r.id)).toEqual(['sat', 'tue'])
  })

  it('sends each ride, and one the queue turns down doesn’t stop the rest', async () => {
    const rides = [ride('a', 1), ride('b', 2), ride('c', 3)]
    await db().rides.bulkPut(rides)
    const enqueued = queue([], (id) => (id === 'b' ? new Error('That FIT file isn’t in the CrankHog export folder.') : 'queued'))
    expect(await sendRidesToStrava(rides)).toEqual({ queued: 2, failed: 1 })
    expect(enqueued).toEqual(['a', 'b', 'c'])
    expect((await db().rides.get('c'))!.uploads?.strava?.status).toBe('queued')
    expect((await db().rides.get('b'))!.uploads).toBeUndefined()
  })
})
