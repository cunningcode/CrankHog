import 'fake-indexeddb/auto'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, dateKey, dateKeyToMs } from '@core/workout/schedule'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { coachContext } from '../../ai/client'
import { db } from '../../db/db'
import { forgetBusy, setPlanAround } from '../../plan/calendar-busy'
import { TightDaysNote } from './TightDaysNote'

const invoke = vi.fn()
const TOMORROW = addDays(dateKey(Date.now()), 1)
const at = (h: number) => new Date(dateKeyToMs(TOMORROW)).setHours(h, 0, 0, 0)

beforeEach(async () => {
  await db().delete()
  await db().open()
  forgetBusy()
  invoke.mockReset()
  // busy all but 5 to 6 AM tomorrow
  invoke.mockImplementation(async (c: string) => (c === 'google.busy' ? { ok: true, busy: [{ start: at(6), end: at(21) }] } : { ok: false, error: 'no' }))
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  await db().schedule.put({ id: 'a', date: TOMORROW, workoutId: null, workout: null, name: 'Threshold run', source: 'manual', sport: 'run', session: { durationS: 4500 }, createdAt: 0 } as never)
})
afterEach(() => cleanup())

describe('Plan around my calendar', () => {
  it('says which session has no gap long enough, once it’s on', async () => {
    await setPlanAround(true)
    render(<TightDaysNote />)
    expect((await screen.findByTestId('tight-days')).textContent).toMatch(/Threshold run is 1 ?h ?15.*longest gap is 1 ?h/)
  })

  it('leaves today be: its session may be done, and the day may be over', async () => {
    await setPlanAround(true)
    await db().schedule.update('a', { date: dateKey(Date.now()) })
    render(<TightDaysNote />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('google.busy', expect.anything()))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('tight-days')).toBeNull()
  })

  it('asks Google nothing while it’s off, the default', async () => {
    render(<TightDaysNote />)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('tight-days')).toBeNull()
    expect(invoke).not.toHaveBeenCalledWith('google.busy', expect.anything())
  })

  it('gives the coach each day’s room, only where a caller asks', async () => {
    await setPlanAround(true)
    const room = JSON.parse(await coachContext(Date.now(), undefined, undefined, { calendar: true })).roomToTrain as { date: string; longestGapMin: number; from?: string }[]
    expect(room).toHaveLength(14)
    expect(room[1]).toMatchObject({ longestGapMin: 60, from: '05:00' })
    expect(JSON.parse(await coachContext()).roomToTrain).toBeUndefined()
  })

  it('goes quiet when Google can’t be read', async () => {
    await setPlanAround(true)
    invoke.mockImplementation(async () => ({ ok: false, error: 'offline' }))
    render(<TightDaysNote />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('google.busy', expect.anything()))
    expect(screen.queryByTestId('tight-days')).toBeNull()
  })
})
