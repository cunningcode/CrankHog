import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FLAT_COURSES } from '@core/journeys/flat-courses'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { chooseJourney, journeyChoiceStore } from '../../journeys/choice'
import { settingsStore } from '../../stores/settings'
import { FlatCourses } from './FlatCourses'

const h = vi.hoisted(() => ({ navigate: vi.fn(async () => {}), native: false }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => h.navigate }))
vi.mock('../../platform/native', () => ({ isNative: () => h.native }))
vi.mock('../../stores/settings', async (load) => {
  const m = await load<{ settingsStore: { setState: (p: object) => void } }>()
  return { ...m, patchSettings: async (p: object) => m.settingsStore.setState(p) }
})

const card = (name: string) => screen.getAllByTestId('flat-course-card').find((c) => c.textContent!.includes(name))!

beforeEach(() => {
  h.native = false
  h.navigate.mockClear()
  chooseJourney(null)
  settingsStore.setState(DEFAULT_SETTINGS, true)
})
afterEach(cleanup)

describe('the flat courses on the Routes page', () => {
  it('lists every course, the picked one marked', () => {
    render(<FlatCourses onNotice={() => {}} />)
    expect(screen.getAllByTestId('flat-course-card')).toHaveLength(FLAT_COURSES.length)
    expect(card('Big Fat Hog loop').textContent).toContain('Your flat course')
    expect(card('The Oval').textContent).not.toContain('Your flat course')
  })

  it('leaves out on the iPhone what the chooser leaves out', () => {
    h.native = true
    render(<FlatCourses onNotice={() => {}} />)
    expect(screen.getAllByTestId('flat-course-card')).toHaveLength(FLAT_COURSES.length - 1)
  })

  it.each([
    ['flat-course-free', { to: '/ride', search: { choose: 'free' } }],
    ['flat-course-time', { to: '/ride', search: { choose: 'time' } }],
    ['flat-course-workout', { to: '/workouts' }],
  ])('%s sets the next ride up round the course', async (button, to) => {
    chooseJourney({ kind: 'drop', courseId: null })
    render(<FlatCourses onNotice={() => {}} />)
    fireEvent.click(card('Coast road'))
    fireEvent.click(screen.getByTestId(button))
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith(to))
    expect(settingsStore.getState().journeys.flatCourse).toBe('coast-road')
    expect(journeyChoiceStore.getState().choice).toEqual({ kind: 'none' })
  })

  it('needs Map on Strava, and can turn it on', async () => {
    settingsStore.setState({ journeys: { ...DEFAULT_SETTINGS.journeys, gps: false } })
    render(<FlatCourses onNotice={() => {}} />)
    fireEvent.click(card('The Bolt'))
    expect((screen.getByTestId('flat-course-free') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Turn it on'))
    await waitFor(() => expect((screen.getByTestId('flat-course-free') as HTMLButtonElement).disabled).toBe(false))
    expect(settingsStore.getState().journeys.gps).toBe(true)
  })
})
