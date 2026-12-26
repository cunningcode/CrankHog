import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readiness, type HealthDay } from '@core/health/readiness'
import { dateKey } from '@core/workout/schedule'
import type { TodaysReadiness } from '../../health/recovery'
import { ReadinessCard } from './ReadinessCard'

const days: { now: HealthDay[] } = { now: [] }
const read = (): TodaysReadiness | null => {
  const r = readiness(days.now, dateKey(Date.now()))
  return r ? { readiness: r, days: days.now, source: days.now.some((d) => d.recovery != null) ? 'whoop' : 'garmin' } : null
}
const plan = { offer: null as unknown, kept: false }
vi.mock('../../health/readiness-swap', () => ({
  hardToday: async (level: string) => (level === 'ready' ? null : plan.offer),
  keptToday: async () => plan.kept,
  keepPlan: async () => void (plan.kept = true),
  swapMade: async () => null,
  swapToday: async () => null,
  undoSwap: async () => undefined,
  SwapChanged: class extends Error {},
}))

afterEach(() => cleanup())

const today = dateKey(Date.now())

describe('ReadinessCard', () => {
  it('shows the first night’s numbers and Body Battery on waking, without a verdict', async () => {
    days.now = [{ day: today, hrv: 44, restingHr: 52, sleepS: 27000, sleepScore: 81, bbWake: 85, bbCharged: 60 }]
    render(<ReadinessCard read={read()} />)
    const card = await screen.findByTestId('readiness-card')
    expect(card.textContent).toContain('Last night')
    expect(card.textContent).not.toContain('Ready to train')
    expect(card.textContent).toContain('Getting to know your normal: 1 of 3 nights.')
    expect(card.textContent).toContain('HRV 44 ms')
    expect(card.textContent).toContain('Body Battery 85 this morning')
  })

  it('gives the verdict once a week is in', async () => {
    const week: HealthDay[] = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ day: dateKey(Date.now() - n * 86_400_000), hrv: 52, restingHr: 48, sleepS: 27000 }))
    days.now = [...week, { day: today, hrv: 53, restingHr: 48, sleepS: 27000, bbCharged: 62 }]
    render(<ReadinessCard read={read()} />)
    await waitFor(() => expect(screen.getByTestId('readiness-card').textContent).toContain('Ready to train'))
    expect(screen.getByTestId('readiness-card').textContent).toContain('Body Battery +62 charged today')
    expect(screen.queryByTestId('readiness-learning')).toBeNull()
  })

  it('agrees with an easy headline when a good night meets a lot of fatigue, and offers the easier session', async () => {
    const week: HealthDay[] = [1, 2, 3, 4].map((n) => ({ day: dateKey(Date.now() - n * 86_400_000), hrv: 52, restingHr: 48, sleepS: 27000 }))
    days.now = [...week, { day: today, hrv: 53, restingHr: 48, sleepS: 27000 }]
    plan.offer = { entryId: 'e', name: 'Tempo run', sport: 'run', action: {} }
    render(<ReadinessCard read={read()} day={{ call: 'easy', why: 'fatigue' }} />)
    const text = screen.getByTestId('readiness-card').textContent
    expect(text).toContain('Rested, but go easy')
    expect(text).not.toContain('Ready to train')
    expect((await screen.findByTestId('readiness-swap')).textContent).toBe('Make today’s Tempo run easy')
    plan.offer = null
  })

  it('talks about today’s run on a low night, not an easy spin', () => {
    days.now = [{ day: today, hrv: 53, restingHr: 48, sleepS: 27000, recovery: 20 }]
    render(<ReadinessCard read={read()} day={{ call: 'easy', why: 'recovery' }} plan={{ name: 'Long run 12 mi', effort: 'easy', durationS: 6240 }} />)
    const text = screen.getByTestId('readiness-card').textContent
    expect(text).toContain('Long run 12 mi is on your plan: keep it easy, and cut it short')
    expect(text).not.toContain('spin')
  })

  it('gives the easy call while still learning the rider’s normal', () => {
    days.now = [{ day: today, hrv: 44, restingHr: 52, sleepS: 27000 }]
    render(<ReadinessCard read={read()} day={{ call: 'easy', why: 'fatigue' }} />)
    expect(screen.getByTestId('readiness-card').textContent).toContain('Rested, but go easy')
    expect(screen.getByTestId('readiness-learning')).toBeTruthy()
  })

  it('says whose numbers they are, with WHOOP’s recovery first', async () => {
    days.now = [{ day: dateKey(Date.now()), recovery: 28, hrv: 40, sleepS: 27000 }]
    render(<ReadinessCard read={read()} />)
    await waitFor(() => expect(screen.getByTestId('readiness-card').textContent).toContain('Easy day'))
    const text = screen.getByTestId('readiness-card').textContent!
    expect(text).toContain('From your WHOOP, last night')
    expect(text).toContain('Recovery 28 %')
    expect(text).toContain('WHOOP recovery 28 %, in the red')
  })

  it('takes no for an answer: kept as planned, with the easier session still there to pick', async () => {
    days.now = [{ day: dateKey(Date.now()), recovery: 20 }]
    plan.offer = { entryId: 'e', name: 'Tempo run', sport: 'run', action: {} }
    render(<ReadinessCard read={read()} />)
    expect((await screen.findByTestId('readiness-swap')).textContent).toBe('Make today’s Tempo run easy')
    fireEvent.click(screen.getByTestId('readiness-keep'))
    await screen.findByText('Kept as planned.')
    expect(screen.getByTestId('readiness-swap')).toBeTruthy()
    cleanup()
    // and again on coming back to Home
    render(<ReadinessCard read={read()} />)
    await screen.findByText('Kept as planned.')
    plan.offer = null
    plan.kept = false
  })
})
