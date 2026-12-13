import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FriendNow } from '@cloud/community'

const refreshFriendsNow = vi.fn(async () => undefined)
let state: { now: FriendNow[] }
vi.mock('../../community/runtime', () => ({
  refreshFriendsNow: () => refreshFriendsNow(),
  useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state),
}))

const { RiderFace } = await import('./shared')

const stamp = (userId: string, ridingAt: number | null, seenAt: number | null): FriendNow => ({ userId, status: null, ridingAt, hills: [], seenAt, watchOpen: false })
const jo = { userId: 'jo', name: 'Jo Bloggs', photo: null }

afterEach(() => {
  cleanup()
  refreshFriendsNow.mockClear()
})

describe('a rider’s face, wherever it is', () => {
  it('carries a friend’s dot: green riding, blue on CrankHog, named on hover and for screen readers', () => {
    state = { now: [stamp('jo', Date.now() - 60_000, Date.now())] }
    const riding = render(<RiderFace rider={jo} size="sm" />)
    expect(screen.getByTestId('presence-riding')).toBeTruthy()
    expect(screen.getByTitle('Riding now').textContent).toContain('Riding now')
    riding.unmount()

    state = { now: [stamp('jo', null, Date.now() - 2 * 60_000)] }
    render(<RiderFace rider={jo} />)
    expect(screen.getByTestId('presence-on')).toBeTruthy()
    expect(screen.getByTitle('On CrankHog')).toBeTruthy()
  })

  it('says nothing for a friend who was on a while ago, someone who isn’t a friend, or a face with no rider id', () => {
    state = { now: [stamp('jo', null, Date.now() - 3 * 3_600_000)] }
    render(<RiderFace rider={jo} />)
    render(<RiderFace rider={{ userId: 'ann', name: 'Ann', photo: null }} />)
    render(<RiderFace rider={{ name: 'Me', photo: null }} />)
    expect(screen.queryByTestId('presence-on')).toBeNull()
    expect(screen.queryByTestId('presence-seen')).toBeNull()
    expect(screen.queryByTitle(/Active/)).toBeNull()
  })

  it('leaves the dot to a page that shows it its own way', () => {
    state = { now: [stamp('jo', null, Date.now())] }
    render(<RiderFace rider={jo} presence={false} />)
    expect(screen.queryByTestId('presence-on')).toBeNull()
  })

  it('reads friends’ stamps while a friend’s face is up, once a minute for all the faces on the page', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      // well after the other tests' faces were up, so this page's first read isn't skipped as fresh
      vi.setSystemTime(Date.now() + 3_600_000)
      state = { now: [stamp('jo', null, Date.now()), stamp('cy', null, null)] }
      const page = render(
        <>
          <RiderFace rider={jo} />
          <RiderFace rider={{ userId: 'cy', name: 'Cy', photo: null }} />
          <RiderFace rider={{ userId: 'ann', name: 'Ann', photo: null }} />
        </>,
      )
      expect(refreshFriendsNow).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(60_000)
      expect(refreshFriendsNow).toHaveBeenCalledTimes(2)
      // the next page's faces, straight after, don't read again until the minute's up
      page.unmount()
      render(<RiderFace rider={jo} />)
      expect(refreshFriendsNow).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(60_000)
      expect(refreshFriendsNow).toHaveBeenCalledTimes(3)
    } finally {
      // unmounted while the fake clock still holds their timer
      cleanup()
      vi.useRealTimers()
    }
  })

  it('reads nothing for a page whose faces are nobody’s friends', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      vi.setSystemTime(Date.now() + 7_200_000)
      state = { now: [] }
      render(<RiderFace rider={{ userId: 'ann', name: 'Ann', photo: null }} />)
      vi.advanceTimersByTime(120_000)
      expect(refreshFriendsNow).not.toHaveBeenCalled()
    } finally {
      // unmounted while the fake clock still holds their timer
      cleanup()
      vi.useRealTimers()
    }
  })
})
