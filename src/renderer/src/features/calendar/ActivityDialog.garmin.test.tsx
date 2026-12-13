import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OtherActivity } from '../../db/db'
import { ActivityDialog } from './ActivityDialog'

const navigate = vi.fn(async () => undefined)
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
afterEach(() => {
  cleanup()
  navigate.mockClear()
})

const garmin: OtherActivity = { id: 'garmin-77', startedAt: Date.UTC(2026, 11, 12, 7), sport: 'Run', subSport: null, name: 'Norfolk Running', movingS: 3600, distanceM: 12_000, avgHr: 151, maxHr: 175, hrLoad: 80, trainingEffect: { aerobic: 3.4, anaerobic: 0.8 }, garminLoad: 143, device: 'Forerunner 965', source: 'garmin', group: 'run', garminId: '77' }

describe('ActivityDialog for a Garmin activity', () => {
  it('opens its page, charts and map when Garmin sent them, and shows Training Effect from its file', () => {
    const onClose = vi.fn()
    render(<ActivityDialog activity={{ ...garmin, garmin: { files: { streams: 1, fit: 1 } } }} onClose={onClose} />)
    expect(screen.getByTestId('activity-details').textContent).toMatch(/Training Effect3\.4 aerobic · 0\.8 anaerobic/)
    fireEvent.click(screen.getByTestId('activity-open'))
    expect(screen.getByTestId('activity-open').textContent).toMatch(/Charts and map/)
    expect(onClose).toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith({ to: '/history/activity/$activityId', params: { activityId: 'garmin-77' } })
  })

  it('still opens the page of one from before, for all its numbers', () => {
    render(<ActivityDialog activity={garmin} onClose={() => undefined} />)
    expect(screen.getByTestId('activity-open').textContent).toMatch(/All its numbers/)
  })
})
