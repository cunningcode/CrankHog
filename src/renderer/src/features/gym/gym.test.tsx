import 'fake-indexeddb/auto'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionFromFile } from '@core/multisport/build'
import type { GymEntry } from '@core/gym/ai-entry'
import { db } from '../../db/db'
import { gymNow, gymSessions } from '../../db/gym-repo'
import { saveSessionWorkout } from '../../workouts/sessions-repo'
import { settingsStore } from '../../stores/settings'
import { GymPage } from './GymPage'

const ai = vi.hoisted(() => ({ on: false, answer: null as unknown, asked: [] as string[] }))
vi.mock('../../platform/bridge', () => ({
  bridge: () => ({
    invoke: async (ch: string, p: { input?: string }) => {
      if (ch === 'ai.status') return { provider: ai.on ? 'anthropic' : null, configured: ai.on }
      if (ch === 'ai.structured') return (ai.asked.push(p.input!), { ok: true, value: ai.answer, model: 'm' })
      return {}
    },
    on: () => () => undefined,
  }),
}))

const TEXT = `sport: other
kind: strength
name: Legs

Back squat 2x
- 8 reps Back squat @80kg
- 2m rest
`
async function open(at = '/gym?routine=legs') {
  const root = createRootRoute()
  const gym = createRoute({ getParentRoute: () => root, path: '/gym', validateSearch: (s: Record<string, unknown>) => s as { routine?: string }, component: GymPage })
  const cal = createRoute({ getParentRoute: () => root, path: '/calendar', component: () => <p>calendar</p> })
  render(<RouterProvider router={createRouter({ routeTree: root.addChildren([gym, cal]), history: createMemoryHistory({ initialEntries: [at] }) }) as never} />)
  await screen.findByTestId('gym-page')
}
const say = (words: string) => {
  fireEvent.change(screen.getByTestId('gym-say-words'), { target: { value: words } })
  fireEvent.click(screen.getByTestId('gym-say-send'))
}

beforeEach(async () => {
  Object.assign(ai, { on: false, answer: null, asked: [] })
  settingsStore.setState({ weightUnit: 'metric' } as never)
  localStorage.clear()
  await db().delete()
  await db().open()
  await saveSessionWorkout({ ...sessionFromFile('x.txt', TEXT, {}, 1).workout!, id: 'legs' })
})
afterEach(() => cleanup())

describe('the gym page', () => {
  it('ticks sets, starts the rest, and saves with the change to the routine', async () => {
    await open()
    const weight = screen.getByLabelText('Back squat set 1 weight in kg') as HTMLInputElement
    fireEvent.focus(weight)
    fireEvent.change(weight, { target: { value: '82.5' } })
    // the next set, still at the old weight, follows
    expect((screen.getByLabelText('Back squat set 2 weight in kg') as HTMLInputElement).value).toBe('82.5')
    fireEvent.click(screen.getAllByTestId('gym-tick')[0]!)
    expect(within(screen.getByTestId('gym-rest')).getByRole('timer').textContent).toMatch(/Rest(2:00|1:59)/)
    expect(gymNow()!.exercises[0]!.sets[0]).toMatchObject({ done: true, weightKg: 82.5 })
    fireEvent.click(screen.getAllByTestId('gym-tick')[1]!)
    fireEvent.click(screen.getByTestId('gym-finish'))
    expect((await screen.findByTestId('gym-changes')).textContent).toBe('Back squat: 80 kg to 82.5 kg')
    fireEvent.click(screen.getByRole('radio', { name: 'Update Legs' }))
    fireEvent.click(screen.getByTestId('gym-save'))
    await screen.findByText('calendar')
    expect((await db().sessionWorkouts.get('legs'))!.text).toContain('@82.5kg')
    expect((await gymSessions())[0]!.log.exercises[0]!.sets).toHaveLength(2)
    expect(gymNow()).toBeNull()
  })

  it('takes what was said without an AI, and says what it can’t read', async () => {
    await open()
    say('8 at 82.5 with one left')
    await waitFor(() => expect(gymNow()!.exercises[0]!.sets[0]).toMatchObject({ reps: 8, weightKg: 82.5, left: 1, done: true }))
    expect(screen.getByTestId('gym-heard').textContent).toContain('1 set in: Back squat.')
    say('that was horrible')
    expect((await screen.findByTestId('gym-say-error')).textContent).toMatch(/Couldn’t read “that was horrible”/)
    expect(gymNow()!.exercises[0]!.sets[1]!.done).toBe(false)
  })

  it('asks the AI only for words it can’t read itself', async () => {
    ai.on = true
    const none = { together: null, note: null }
    const set = { count: 1, reps: null, seconds: null, metres: null, weight: null, unit: null, left: null, kind: null, restSeconds: null }
    ai.answer = { name: null, kind: null, unclear: null, exercises: [{ ...none, name: null, note: 'a grind', sets: [{ ...set, reps: 7 }] }, { ...none, name: 'lap pull down', sets: [{ ...set, count: 2, reps: 10, weight: 50, unit: 'kg' }] }] } satisfies GymEntry
    await open()
    say('8 at 80')
    await waitFor(() => expect(gymNow()!.exercises[0]!.sets[0]!.done).toBe(true))
    expect(ai.asked).toEqual([])
    say('seven that time, a grind, then two lots of ten on the pulldown with fifty')
    await waitFor(() => expect(gymNow()!.exercises).toHaveLength(2))
    expect(ai.asked[0]).toContain('- Back squat: 2 × 8 @ 80 kg, 120 s rest [1 of 2 done]')
    // the weight on the bar goes with a set that didn't name one
    expect(gymNow()!.exercises[0]).toMatchObject({ note: 'a grind', sets: [{}, { reps: 7, weightKg: 80, done: true }] })
    expect(gymNow()!.exercises[1]!.sets).toHaveLength(2)
  })

  it('swaps an exercise for the sets still to do, and keeps the ones done', async () => {
    await open()
    fireEvent.click(screen.getAllByTestId('gym-tick')[0]!)
    fireEvent.click(screen.getByTestId('gym-swap'))
    fireEvent.change(screen.getByTestId('gym-swap-name'), { target: { value: 'leg press' } })
    fireEvent.submit(screen.getByTestId('gym-swap-name').closest('form')!)
    expect(gymNow()!.exercises.map((e) => [e.name, e.sets.length, e.sets[0]!.weightKg])).toEqual([['Back squat', 1, 80], ['Leg press', 1, undefined]])
  })

  it('never throws away a session under way for another one opened', async () => {
    await open()
    fireEvent.click(screen.getAllByTestId('gym-tick')[0]!)
    cleanup()
    await saveSessionWorkout({ ...sessionFromFile('x.txt', TEXT.replace('Legs', 'Other'), {}, 1).workout!, id: 'other' })
    const root = createRootRoute()
    const gym = createRoute({ getParentRoute: () => root, path: '/gym', validateSearch: (s: Record<string, unknown>) => s as { routine?: string }, component: GymPage })
    render(<RouterProvider router={createRouter({ routeTree: root.addChildren([gym]), history: createMemoryHistory({ initialEntries: ['/gym?routine=other'] }) }) as never} />)
    fireEvent.click(await screen.findByTestId('gym-go-on'))
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Legs')
    expect(gymNow()!.exercises[0]!.sets[0]!.done).toBe(true)
  })
})
