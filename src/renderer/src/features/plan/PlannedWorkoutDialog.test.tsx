import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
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
    expect(screen.getByText(/turns green once a run lands on its day/)).toBeTruthy()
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
