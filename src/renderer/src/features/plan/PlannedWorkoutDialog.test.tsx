import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, dateKey } from '@core/workout/schedule'
import { db } from '../../db/db'
import { addManualActivity } from '../../plan/activities-repo'
import { listScheduled, scheduleSession, scheduleWorkout } from '../../plan/schedule-repo'
import { PlannedWorkoutDialog } from './PlannedWorkoutDialog'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => async () => undefined }))

beforeEach(async () => {
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('PlannedWorkoutDialog', () => {
  it('moves a planned workout to the day picked', async () => {
    const e = await scheduleWorkout('2026-11-18', { id: 'builtin:sweet-spot-3x12', name: 'Sweet spot 3×12' })
    const onClose = vi.fn()
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={onClose} />)
    fireEvent.change(screen.getByTestId('planned-date'), { target: { value: '2026-11-21' } })
    await act(async () => fireEvent.click(screen.getByTestId('planned-move')))
    expect((await listScheduled('2026-11-01', '2026-11-30')).map((x) => x.date)).toEqual(['2026-11-21'])
    expect(onClose).toHaveBeenCalled()
  })

  it('takes a planned workout off the calendar', async () => {
    const e = await scheduleWorkout('2026-11-18', { id: 'w', name: 'Planned' })
    render(<PlannedWorkoutDialog entry={e} status="missed" onClose={() => undefined} />)
    expect(screen.getByText(/^Missed:/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByTestId('planned-remove')))
    expect(await db().schedule.count()).toBe(0)
  })

  it('says why it cannot ride a workout that has left the library', async () => {
    const e = await scheduleWorkout('2026-11-18', { id: 'deleted-one', name: 'Gone' })
    render(<PlannedWorkoutDialog entry={e} status="today" onClose={() => undefined} />)
    await act(async () => fireEvent.click(screen.getByTestId('planned-ride')))
    expect(screen.getByText(/no longer in your library/)).toBeTruthy()
  })

  it('shows a planned run with what was planned, and no ride button', async () => {
    const e = await scheduleSession('2026-11-18', 'run', 'Long run', { label: 'Long run', durationS: 5400, distanceM: 18_000, effort: 'easy', load: 60 })
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={() => undefined} />)
    const details = screen.getByTestId('planned-session-details').textContent ?? ''
    expect(details).toMatch(/Run: Long run/)
    expect(details).toMatch(/1h 30m/)
    expect(details).toMatch(/Easy/)
    expect(details).toMatch(/60 TSS/)
    expect(screen.queryByTestId('planned-ride')).toBeNull()
    expect(screen.getByText(/done once a run lands on its day, from Garmin Connect/)).toBeTruthy()
  })

  it('sends a planned run to intervals.icu when it is set up, and says it was sent', async () => {
    const invoke = vi.fn(async (channel: string) => (channel === 'intervals.status' ? { configured: true } : { eventId: '55' }))
    window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as typeof window.crankhog
    const e = await scheduleSession('2026-11-18', 'run', 'Long run', { text: '- 90m Z2 HR', durationS: 5400 })
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={() => undefined} />)
    const send = await screen.findByTestId('planned-send')
    await act(async () => fireEvent.click(send))
    expect(await screen.findByTestId('planned-sent')).toBeTruthy()
    expect((await db().schedule.get(e.id))!.pushedEventId).toBe('55')
    window.crankhog = undefined as unknown as typeof window.crankhog
  })

  it('shows a planned run’s steps, repeats and all', async () => {
    const e = await scheduleSession('2026-11-18', 'run', 'Interval run 3x1', { durationS: 3360, text: 'Warmup\n- 15m Z2 HR\n\nMain set 3x\n- 1km 4:10/km Pace\n- 2m Z1 HR' })
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={() => undefined} />)
    const steps = (await screen.findByTestId('planned-steps')).textContent ?? ''
    expect(steps).toContain('15m Z2 HR')
    expect(steps).toMatch(/Main set\s*3×/)
    expect(steps).toContain('1km 4:10/km Pace')
  })

  it('shows a session’s words as written when they aren’t steps CrankHog reads', async () => {
    const e = await scheduleSession('2026-11-18', 'run', 'Club run', { durationS: 3600, text: 'Meet at the track.\n- strides, then a few hills' })
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-steps')).textContent).toContain('strides, then a few hills')
  })

  it('reads a gym session’s reps and weights, and says when nothing but a length was planned', async () => {
    const gym = await scheduleSession('2026-11-18', 'other', 'Legs', { text: 'Squat 3x\n- 8 reps Back squat @60kg\n- 90s rest' })
    const { unmount } = render(<PlannedWorkoutDialog entry={gym} status="planned" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-steps')).textContent).toMatch(/8 reps.*60kg/)
    unmount()
    const bare = await scheduleSession('2026-11-19', 'run', 'Easy run', { durationS: 1800, effort: 'easy' })
    render(<PlannedWorkoutDialog entry={bare} status="planned" onClose={() => undefined} />)
    expect(await screen.findByTestId('planned-no-steps')).toBeTruthy()
  })

  it('shows a planned bike workout’s shape and steps', async () => {
    const e = await scheduleWorkout('2026-11-18', { id: 'builtin:sweet-spot-3x12', name: 'Sweet spot 3×12' })
    render(<PlannedWorkoutDialog entry={e} status="planned" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-steps')).textContent).toMatch(/12m/)
    expect(screen.getByTestId('planned-bike-details').textContent).toMatch(/TSS/)
  })
})

describe('what a planned session is, and marking it done', () => {
  const today = dateKey(Date.now())
  const swim = 'Warmup\n- 300mtr Z1 Pace\n\nMain set 4x\n- 100mtr Z3 Pace\n- 20s rest'

  it('shows a swim’s steps and a bike workout’s shape', async () => {
    render(<PlannedWorkoutDialog entry={await scheduleSession(today, 'swim', 'Easy technique swim', { distanceM: 700, text: swim })} status="today" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-steps')).textContent).toMatch(/300.*4×.*100/)
    cleanup()
    render(<PlannedWorkoutDialog entry={await scheduleWorkout(today, { id: 'builtin:sweet-spot-3x12', name: 'Sweet spot 3×12' })} status="today" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-bike-details')).textContent).toMatch(/TSS/)
  })

  it('marks one done, filled in from the plan', async () => {
    const e = await scheduleSession(today, 'other', 'Squash', { durationS: 3600, effort: 'hard' })
    const onClose = vi.fn()
    render(<PlannedWorkoutDialog entry={e} status="today" onClose={onClose} />)
    fireEvent.click(screen.getByTestId('planned-done'))
    expect(((await screen.findByTestId('done-time')) as HTMLInputElement).value).toBe('60')
    fireEvent.change(screen.getByTestId('done-time'), { target: { value: '50' } })
    fireEvent.click(screen.getByTestId('planned-done-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const [a] = await db().activities.toArray()
    expect(a).toMatchObject({ label: 'Squash', movingS: 3000, effort: 'hard', source: 'manual', confirms: e.id })
    expect((await db().schedule.get(e.id))?.doneBy).toBe(a!.id)
  })

  it('offers the day’s recordings that ticked nothing off, and nothing on a day to come', async () => {
    const e = await scheduleWorkout(today, { id: 'builtin:sweet-spot-3x12', name: 'Sweet spot 3×12' })
    await addManualActivity({ date: today, group: 'ride', label: 'Out on the road', durationS: 60 })
    render(<PlannedWorkoutDialog entry={e} status="today" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-recorded')).textContent).toMatch(/Out on the road/)
    fireEvent.click(screen.getByTestId('planned-it-was'))
    await waitFor(async () => expect((await db().schedule.get(e.id))?.doneBy).toMatch(/^man-/))
    cleanup()
    render(<PlannedWorkoutDialog entry={await scheduleSession(addDays(today, 1), 'run', 'Run', { durationS: 1800 })} status="planned" onClose={() => undefined} />)
    expect(screen.queryByTestId('planned-done')).toBeNull()
  })

  it('says why a session isn’t going to Garmin', async () => {
    let permissions: string[] = []
    window.crankhog = { invoke: vi.fn(async (c: string) => (c === 'garmin' ? { ok: true, data: { connected: true, permissions, connectedAt: 1 } } : { configured: false })), on: () => () => undefined, send: () => undefined } as unknown as typeof window.crankhog
    const e = await scheduleSession(today, 'other', 'Squash', { durationS: 3600 })
    render(<PlannedWorkoutDialog entry={e} status="today" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-garmin-why')).textContent).toMatch(/isn’t letting CrankHog send workouts/)
    cleanup()
    permissions = ['WORKOUT_IMPORT']
    render(<PlannedWorkoutDialog entry={e} status="today" onClose={() => undefined} />)
    expect((await screen.findByTestId('planned-garmin-why')).textContent).toMatch(/Only bike workouts, runs, swims/)
  })
})
