import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { RideSummary } from '@core/ride/types'
import { addDays, dateKey } from '@core/workout/schedule'
import { db } from '../../db/db'
import { TrainingCalendar } from './TrainingCalendar'
import { calendarMonth, monthCursor, weekCursor, weekStart } from './calendar'
import { hoursMinutes, workoutPreview } from './preview'
import { BUILTINS } from '../../workouts/library'
import { DEFAULT_FTP_W } from '../../db/athlete-repo'
import { settingsStore } from '../../stores/settings'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { createWebShim } from '../../platform/web-shim'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => async () => undefined }))

const today = dateKey(Date.now())
const dayMs = (key: string, h = 18) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, h).getTime()
}
const ride = (id: string, key: string, workoutId: string, tss: number): RideSummary =>
  ({ id, name: id, kind: 'workout', simulated: false, startedAt: dayMs(key), endedAt: dayMs(key) + 3_600_000, movingS: 3600, tss, workoutId, mmp: [], laps: [], athlete: { ftpW: 250, weightKg: 75 } }) as unknown as RideSummary

beforeEach(async () => {
  await db().delete()
  await db().open()
})
afterEach(() => {
  cleanup()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

/** The element once it exists: waitFor retries only while the callback throws. */
const appears = (selector: string) =>
  waitFor(
    () => {
      const el = document.querySelector<HTMLElement>(selector)
      if (!el) throw new Error(`waiting for ${selector}`)
      return el
    },
    { timeout: 5000 },
  )

/** Days of the current month only, so the test holds on any date. */
const inMonth = (offset: number) => {
  const key = addDays(today, offset)
  return key.slice(0, 7) === today.slice(0, 7) ? key : null
}

/** Opens the month's week with `key` in it: only the open week shows whole cards and its volume by sport. */
const openWeekOf = async (key: string) => {
  const week = `[data-week="${weekStart(key)}"]`
  const row = await appears(week)
  if (!row.hasAttribute('data-open')) fireEvent.click(row.querySelector('[data-testid="week-volume"] button')!)
  await appears(`${week}[data-open]`)
}

describe('TrainingCalendar', () => {
  it('highlights today and greys the days before it', async () => {
    render(<TrainingCalendar />)
    const cell = await appears(`[data-date="${today}"]`)
    expect(cell.getAttribute('data-today')).toBe('true')
    // yesterday and tomorrow are on the grid unless the month starts or ends with a whole week (February 2027)
    const yesterday = document.querySelector(`[data-date="${addDays(today, -1)}"]`)
    if (yesterday) expect(yesterday.getAttribute('data-past')).toBe('true')
    const tomorrow = document.querySelector(`[data-date="${addDays(today, 1)}"]`)
    if (tomorrow) expect(tomorrow.getAttribute('data-past')).toBeNull()
  })

  it('ticks a done workout and strikes out a missed one', async () => {
    const past = inMonth(-1) ?? inMonth(1)
    // pick two days this month: one ridden as planned, one missed (needs a day before today)
    const missedDay = inMonth(-2)
    if (!past || !missedDay) return // the 1st or 2nd of a month: nothing earlier to miss
    await db().schedule.bulkPut([
      { id: 'done', date: past, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 },
      { id: 'missed', date: missedDay, workoutId: 'builtin:vo2max-5x4', workout: null, name: 'VO2', source: 'manual', createdAt: 2 },
    ])
    await db().rides.put(ride('r1', past, 'builtin:sweet-spot-3x12', 60))
    render(<TrainingCalendar />)
    // the chips' own markers: role queries are slow under a loaded test run
    const doneChip = await appears(`[data-date="${past}"] [data-testid="calendar-ride"][data-done="true"]`)
    expect(doneChip.getAttribute('data-done')).toBe('true')
    const missedChip = await appears(`[data-date="${missedDay}"] [data-testid="calendar-planned"]`)
    expect(missedChip.getAttribute('data-status')).toBe('missed')
    expect(missedChip.getAttribute('aria-label')).toBe('VO2, missed')
  })

  it('shows each week’s planned and completed volume beside it', async () => {
    const day = inMonth(1) ?? inMonth(-1)!
    await db().schedule.put({ id: 'p', date: day, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 })
    render(<TrainingCalendar />)
    await openWeekOf(day)
    await waitFor(() => expect(screen.getAllByTestId('week-volume').some((w) => /1h \d\dm\s*planned/.test(w.textContent ?? ''))).toBe(true), { timeout: 5000 })
    const week = screen.getAllByTestId('week-volume').find((w) => /1h \d\dm\s*planned/.test(w.textContent ?? ''))!
    // Sweet spot 3×12 is about an hour at the default FTP
    expect(within(week).getByText(/0 done · 1 planned/)).toBeTruthy()
    expect(screen.getByTestId('month-volume').textContent).toMatch(/1 session(?!s)/)
  })

  it('splits a week’s volume by sport: a ride planned, a run and a squash game done', async () => {
    const day = inMonth(-1) ?? inMonth(1)!
    await db().schedule.put({ id: 'p', date: day, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 })
    await db().activities.bulkPut([
      { id: 'run', startedAt: dayMs(day, 7), sport: 'running', subSport: null, name: 'Morning run', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 45, trainingEffect: null, garminLoad: null, device: null, fileName: 'run.fit' },
      { id: 'sq', startedAt: dayMs(day, 20), sport: 'racket', subSport: 'squash', name: 'Evening squash', movingS: 3600, distanceM: null, avgHr: 160, maxHr: 185, hrLoad: 70, trainingEffect: null, garminLoad: null, device: null, fileName: 'squash.fit' },
    ])
    render(<TrainingCalendar />)
    await openWeekOf(day)
    // the planned ride's length comes once the library has loaded
    await waitFor(
      () => {
        const rows = [...(screen.getAllByTestId('week-volume').find((w) => w.querySelector('[data-sport="run"]'))?.querySelectorAll('[data-sport]') ?? [])]
        expect(rows.map((r) => r.getAttribute('data-sport'))).toEqual(['ride', 'run', 'other'])
        expect(rows[0]!.textContent).toMatch(/Ride0m \/ 1h/)
        expect(rows[1]!.textContent).toMatch(/Run40m/)
        expect(rows[1]!.textContent).toMatch(/km|mi/)
        expect(rows[2]!.textContent).toMatch(/Other1h 00m/)
        // the month's line counts them too: 40 min of running and an hour of squash, 45 + 70 load
        expect(screen.getByTestId('calendar-summary').textContent).toMatch(/0 rides \+ 2 other · 1h 40m · 115 TSS/)
      },
      { timeout: 5000 },
    )
  })

  it('counts a week’s swimming in metres, since swims are often planned with no time', async () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, units: 'metric' }, true)
    const day = inMonth(-1) ?? inMonth(1)!
    // a CSS set planned by distance alone, and a swim done
    await db().schedule.put({ id: 'ps', date: day, workoutId: null, workout: null, name: 'CSS 10x100', source: 'manual', sport: 'swim', session: { distanceM: 1800 }, createdAt: 1 })
    await db().activities.put({ id: 'sw', startedAt: dayMs(day, 7), sport: 'swimming', subSport: 'lap_swimming', name: 'Morning swim', movingS: 2400, distanceM: 2000, avgHr: null, maxHr: null, hrLoad: 40, trainingEffect: null, garminLoad: null, device: null, fileName: 'swim.fit', source: 'fit', group: 'swim' })
    render(<TrainingCalendar />)
    await openWeekOf(day)
    await waitFor(
      () => {
        const row = screen.getAllByTestId('week-volume').map((w) => w.querySelector('[data-sport="swim"]')).find(Boolean)
        expect(row?.textContent).toMatch(/Swim2,000 m \/ 1,800 m40 min/)
      },
      { timeout: 5000 },
    )
  })

  it('keeps the time of a swim planned with no distance, in yards for imperial units', async () => {
    const day = inMonth(-1) ?? inMonth(1)!
    await db().schedule.put({ id: 'ps', date: day, workoutId: null, workout: null, name: 'CSS 10x100', source: 'manual', sport: 'swim', session: { distanceM: 1800 }, createdAt: 1 })
    await db().schedule.put({ id: 'pt', date: day, workoutId: null, workout: null, name: 'Easy swim', source: 'manual', sport: 'swim', session: { durationS: 2700 }, createdAt: 2 })
    render(<TrainingCalendar />)
    await openWeekOf(day)
    await waitFor(
      () => {
        const row = screen.getAllByTestId('week-volume').map((w) => w.querySelector('[data-sport="swim"]')).find(Boolean)
        expect(row?.textContent).toBe('Swim0 yd / 1,969 yd + 45 min')
      },
      { timeout: 5000 },
    )
  })

  it('shows fitness and form at each week’s end, projected after today', async () => {
    // a ride last month, so every week of this one has fitness
    await db().rides.put(ride('old', addDays(today, -35), 'builtin:sweet-spot-3x12', 300))
    render(<TrainingCalendar />)
    await waitFor(() => expect(screen.getAllByTestId('week-fitness').length).toBeGreaterThan(0), { timeout: 5000 })
    const weeks = screen.getAllByTestId('week-fitness')
    expect(weeks.at(-1)!.textContent).toMatch(/Fitness \d+.*Form/)
    // a week that ends after today is projected (unless today is the grid's last day)
    const now = new Date()
    const lastWeekEnd = calendarMonth(now.getFullYear(), now.getMonth(), { rides: [] }).weeks.at(-1)!.endKey
    if (lastWeekEnd > today) expect(weeks.at(-1)!.getAttribute('data-projected')).toBe('true')
  })

  it('shows each planned workout’s length, average planned power and shape', async () => {
    // tomorrow, or today on a month's last day: never a past day, which would be the done or missed one
    const ahead = inMonth(1) ?? today
    const missedDay = inMonth(-2)
    const doneDay = inMonth(-1)
    await db().schedule.bulkPut([
      { id: 'p', date: ahead, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 },
      { id: 'ramp', date: ahead, workoutId: 'builtin:ramp-test', workout: null, name: 'Ramp test', source: 'manual', createdAt: 2 },
      ...(missedDay ? [{ id: 'm', date: missedDay, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Missed one', source: 'manual' as const, createdAt: 3 }] : []),
      ...(doneDay ? [{ id: 'd', date: doneDay, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Done one', source: 'manual' as const, createdAt: 4 }] : []),
    ])
    if (doneDay) await db().rides.put(ride('r1', doneDay, 'builtin:sweet-spot-3x12', 60))
    const ss = workoutPreview(BUILTINS.find((w) => w.id === 'builtin:sweet-spot-3x12')!, DEFAULT_FTP_W)
    render(<TrainingCalendar />)
    await openWeekOf(ahead)

    // the card shows first; its numbers and shape follow once the library has loaded
    const card = `[data-date="${ahead}"] [data-testid="calendar-planned"][aria-label^="Sweet spot"]`
    expect((await appears(`${card} [data-testid="calendar-card-stats"]`)).textContent).toMatch(new RegExp(`^${hoursMinutes(ss.plannedS)}· ${ss.avgW} W· \\d+ TSS$`))
    await appears(`${card} [data-testid="calendar-card-shape"] svg path`)
    // a ramp test: its usual length, and no average
    expect((await appears(`[data-date="${ahead}"] [data-testid="calendar-planned"][aria-label^="Ramp test"] [data-testid="calendar-card-stats"]`)).textContent).toMatch(/^0:25· ramp/)

    if (missedDay) {
      await openWeekOf(missedDay)
      const shape = await appears(`[data-date="${missedDay}"] [data-testid="calendar-planned"] [data-testid="calendar-card-shape"]`)
      expect(shape.className).toMatch(/opacity-45/)
    }
    if (doneDay) {
      await openWeekOf(doneDay)
      // done as planned: what was ridden, over the planned workout's shape
      const done = `[data-date="${doneDay}"] [data-testid="calendar-ride"][data-done]`
      expect((await appears(`${done} [data-testid="calendar-card-stats"]`)).textContent).toMatch(/^1h 00m.*60 TSS$/)
      expect((await appears(`${done} [data-testid="calendar-card-shape"]`)).className).not.toMatch(/opacity-45/)
    }
  })
})

describe('TrainingCalendar: a week at a time', () => {
  const week = () => settingsStore.setState({ ...DEFAULT_SETTINGS, calendar: { view: 'week' } }, true)
  const days = () => [...document.querySelectorAll<HTMLElement>('[data-testid="ride-calendar"] [data-date]')].map((d) => d.getAttribute('data-date'))
  const thisWeek = () => Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i))
  const longName = 'Saturday long ride with the club, out to the coast and back over the hills'

  it('switches between the month and the week, and keeps the choice', async () => {
    localStorage.clear()
    const before = window.crankhog
    window.crankhog = createWebShim()
    onTestFinished(() => {
      window.crankhog = before
      localStorage.clear()
    })
    render(<TrainingCalendar />)
    await appears(`[data-date="${today}"]`)
    expect(document.querySelector('[data-testid="ride-calendar"]')!.getAttribute('data-view')).toBe('month')
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'Week' }))
      await new Promise<void>((r) => setTimeout(r, 0))
    })
    expect(settingsStore.getState().calendar.view).toBe('week')
    expect(await window.crankhog.invoke('settings.get', {})).toMatchObject({ calendar: { view: 'week' } })
    await waitFor(() => expect(days()).toEqual(thisWeek()))
    expect(screen.getByTestId('calendar-week')).toBeTruthy()
  })

  it('shows every card of a day in full: whole names, time, distance and load, and no "+ more"', async () => {
    week()
    await db().schedule.bulkPut([
      { id: 'p1', date: today, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 },
      { id: 'p2', date: today, workoutId: null, workout: null, name: 'CSS 10x100', source: 'manual', sport: 'swim', session: { durationS: 2700, distanceM: 2000, load: 40 }, createdAt: 2 },
    ])
    await db().rides.put({ ...ride('r1', today, 'none', 60), name: longName, distanceM: 30_000 })
    await db().activities.put({ id: 'run', startedAt: dayMs(today, 7), sport: 'running', subSport: null, name: 'Morning run', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 45, trainingEffect: null, garminLoad: null, device: null, fileName: 'run.fit' })
    render(<TrainingCalendar />)
    await waitFor(() => expect(days()).toEqual(thisWeek()))
    const cell = await appears(`[data-date="${today}"]`)
    // four cards, where the month shows three and "+1 more"
    await waitFor(() => expect(cell.querySelectorAll('[data-testid="calendar-ride"], [data-testid="calendar-activity"], [data-testid="calendar-planned"]')).toHaveLength(4))
    expect(cell.textContent).not.toMatch(/more/)
    // the name wraps instead of being cut short
    const rideCard = cell.querySelector<HTMLElement>('[data-testid="calendar-ride"]')!
    expect(rideCard.textContent).toContain(longName)
    expect(rideCard.querySelector('.truncate')).toBeNull()
    expect(rideCard.querySelector('[data-testid="calendar-card-stats"]')!.textContent).toBe('1h 00m· 18.6 mi· 60 TSS')
    expect(cell.querySelector('[data-testid="calendar-activity"] [data-testid="calendar-card-stats"]')!.textContent).toBe('40m· 5 mi· 45 TSS')
    expect(cell.querySelector('[data-testid="calendar-planned"][data-sport="swim"] [data-testid="calendar-card-stats"]')!.textContent).toBe('45m· 2,187 yd· 40 TSS')
    // a bike workout: length, watts and planned load, and its shape even on a phone
    const ss = workoutPreview(BUILTINS.find((w) => w.id === 'builtin:sweet-spot-3x12')!, DEFAULT_FTP_W)
    const bike = `[data-date="${today}"] [data-testid="calendar-planned"][data-sport="ride"]`
    expect((await appears(`${bike} [data-testid="calendar-card-stats"]`)).textContent).toMatch(new RegExp(`^${hoursMinutes(ss.plannedS)}· ${ss.avgW} W· \\d+ TSS$`))
    expect((await appears(`${bike} [data-testid="calendar-card-shape"]`)).classList.contains('hidden')).toBe(false)
  })

  it('shows the week’s planned and done volume, by sport, with fitness and form at its end', async () => {
    week()
    await db().rides.put(ride('old', addDays(today, -35), 'builtin:sweet-spot-3x12', 300))
    await db().schedule.put({ id: 'p', date: today, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 1 })
    render(<TrainingCalendar />)
    const summary = await appears('[data-testid="week-summary"]')
    await waitFor(() => expect(summary.querySelector('[data-sport="ride"]')?.textContent).toMatch(/Ride0m \/ 1h/), { timeout: 5000 })
    expect(summary.textContent).toMatch(/Planned.*Done/)
    await waitFor(() => expect(summary.querySelector('[data-testid="week-fitness"]')?.textContent).toMatch(/Fitness \d+.*Form/))
    expect(screen.getByTestId('calendar-summary').textContent).toMatch(/0 rides · 0m · 0 TSS · 1 planned/)
  })

  it('steps a week at a time and comes back to this week', async () => {
    week()
    render(<TrainingCalendar />)
    await waitFor(() => expect(days()).toEqual(thisWeek()))
    expect(screen.queryByRole('button', { name: 'This week' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => expect(days()).toEqual(thisWeek().map((d) => addDays(d, 7))))
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    await waitFor(() => expect(days()).toEqual(thisWeek().map((d) => addDays(d, -7))))
    fireEvent.click(screen.getByRole('button', { name: 'This week' }))
    await waitFor(() => expect(days()).toEqual(thisWeek()))
    expect(document.querySelector('[data-today]')!.getAttribute('data-date')).toBe(today)
  })

  it('stays near the same dates when the view changes: a week ahead shows its month, a month ahead its first week', async () => {
    week()
    const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
    render(<TrainingCalendar />)
    await waitFor(() => expect(days()).toEqual(thisWeek()))
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    const thursday = weekCursor(addDays(weekStart(today), 35), today)
    await waitFor(() => expect(days()[0]).toBe(weekStart(thursday)))
    act(() => settingsStore.setState({ ...settingsStore.getState(), calendar: { view: 'month' } }))
    const at = new Date(dayMs(thursday))
    expect(screen.getByTestId('calendar-month').textContent).toBe(month.format(at))
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    const next = new Date(at.getFullYear(), at.getMonth() + 1, 1)
    act(() => settingsStore.setState({ ...settingsStore.getState(), calendar: { view: 'week' } }))
    await waitFor(() => expect(days()[0]).toBe(weekStart(monthCursor(next.getFullYear(), next.getMonth(), today))))
  })

  it('moves on to the new week at midnight when it was showing today', () => {
    // Sunday 6 December 2026, a minute before midnight; the page's clock ticks once a minute
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    onTestFinished(() => void vi.useRealTimers())
    vi.setSystemTime(new Date(2026, 11, 6, 23, 59, 30))
    week()
    render(<TrainingCalendar />)
    expect(days()[0]).toBe('2026-11-30')
    act(() => void vi.advanceTimersByTime(60_000))
    expect(days()).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'])
    expect(document.querySelector('[data-today]')!.getAttribute('data-date')).toBe('2026-12-07')
    expect(screen.queryByRole('button', { name: 'This week' })).toBeNull()
  })

  it('opens a day from its number, as the month does', async () => {
    week()
    const onDay = vi.fn()
    render(<TrainingCalendar onDay={onDay} />)
    const cell = await appears(`[data-date="${today}"]`)
    fireEvent.click(within(cell).getByTestId('calendar-day-menu'))
    expect(onDay).toHaveBeenCalledWith(expect.objectContaining({ key: today, isToday: true }))
  })
})
