import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrainingPlan } from '@core/workout/plan'
import { addDays, dateKey, type ScheduledWorkout } from '@core/workout/schedule'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { db } from '../../db/db'
import { createWebShim } from '../../platform/web-shim'
import { settingsStore } from '../../stores/settings'
import { weekStart } from './calendar'
import { TrainingCalendar } from './TrainingCalendar'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => async () => undefined, Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))

const today = dateKey(Date.now())
const start = addDays(weekStart(today), 7)
const entry = (id: string, date: string, sport: 'ride' | 'run' | 'swim' | 'other', minutes: number | null, extra: Partial<ScheduledWorkout> = {}): ScheduledWorkout =>
  ({ id, date, workoutId: null, workout: null, name: id, source: 'plan', planId: 'p', sport, session: minutes ? { durationS: minutes * 60 } : {}, createdAt: 1, ...extra }) as ScheduledWorkout
const plan = (blocks?: TrainingPlan['blocks']) => ({ id: 'p', name: 'Lakeside half', items: [], rideDays: [1], startDate: start, onCalendar: true, createdAt: 1, updatedAt: 1, ...(blocks ? { blocks } : {}) }) as unknown as TrainingPlan

const open = async () => {
  render(<TrainingCalendar />)
  fireEvent.click(screen.getByRole('radio', { name: 'Plan' }))
  await waitFor(() => expect(screen.queryByTestId('plan-overview') ?? screen.queryByTestId('plan-overview-empty')).toBeTruthy(), { timeout: 5000 })
}

beforeEach(async () => {
  localStorage.clear()
  window.crankhog = createWebShim()
  await db().delete()
  await db().open()
  await db().schedule.bulkPut([
    entry('Long ride', start, 'ride', 120),
    entry('Long run', addDays(start, 1), 'run', 60),
    entry('Gym strength', addDays(start, 8), 'other', 45),
    entry('Long ride 2', addDays(start, 8), 'ride', 180),
    // a distance and no time: 2,000 m at an ordinary 2:00 per 100 m
    entry('CSS swim', addDays(start, 15), 'swim', null, { session: { distanceM: 2000 } }),
    entry('Mystery', addDays(start, 16), 'run', null),
  ])
})
afterEach(() => {
  cleanup()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('the plan overview', () => {
  it('groups the weeks under the plan’s blocks, with the hours of each discipline', async () => {
    await db().plans.put(plan([{ name: 'Base', start }, { name: 'Build', start: addDays(start, 14) }]))
    await open()
    const [base, build] = screen.getAllByTestId('plan-block-row')
    expect(base!.textContent).toMatch(/BaseWeeks 1 to 2/)
    expect(base!.textContent).toMatch(/Ride 5h 00m.*Run 1h 00m.*Strength 45m/)
    expect(base!.textContent).toMatch(/6h 45m3h 23m a week/)
    expect(build!.textContent).toMatch(/Swim 40m/)
    // a bar a week, in its block, stacked by discipline
    const bars = screen.getAllByTestId('plan-block').map((b) => within(b).getAllByTestId('plan-week-bar'))
    expect(bars.map((b) => b.length)).toEqual([2, 1])
    expect([...bars[0]![1]!.querySelectorAll('[data-discipline]')].map((s) => s.getAttribute('data-discipline'))).toEqual(['ride', 'strength'])
    // what's a guess, and what isn't counted, is said
    expect(screen.getByTestId('plan-notes').textContent).toMatch(/1 session has a distance and no time/)
    expect(screen.getByTestId('plan-notes').textContent).toMatch(/1 session has no time or distance/)
  })

  it('says when CrankHog worked the blocks out, and lets the rider name them', async () => {
    await db().plans.put(plan())
    await open()
    expect(screen.getByTestId('plan-notes').textContent).toMatch(/came with no named blocks/)
    fireEvent.click(screen.getByTestId('plan-blocks-edit'))
    fireEvent.change(screen.getAllByLabelText('Block name')[0]!, { target: { value: 'Winter base' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save blocks' }))
    await waitFor(async () => expect((await db().plans.get('p'))!.blocks![0]).toEqual({ name: 'Winter base', start }))
    await waitFor(() => expect(screen.getAllByTestId('plan-block-row')[0]!.textContent).toMatch(/^Winter base/))
  })

  it('opens a week picked there in the week view', async () => {
    await db().plans.put(plan())
    await open()
    fireEvent.click(screen.getAllByTestId('plan-week-bar')[1]!)
    fireEvent.click(screen.getByRole('button', { name: 'Open week' }))
    await waitFor(() => expect(screen.getByTestId('ride-calendar').dataset.view).not.toBe('plan'))
    await waitFor(() => expect(document.querySelector(`[data-date="${addDays(start, 8)}"]`)).toBeTruthy())
  })

  it('says how to get a plan when there is none', async () => {
    await db().schedule.clear()
    await open()
    expect(screen.getByTestId('plan-overview-empty').textContent).toMatch(/No plan on your calendar/)
  })
})
