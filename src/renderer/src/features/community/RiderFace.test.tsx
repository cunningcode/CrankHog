import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FriendNow } from '@cloud/community'

const refreshFriendsNow = vi.fn(async () => undefined)
const riderAvatar = vi.fn(async (id: string) => (id === 'bare' ? null : { v: 1 as const, outfit: {}, sex: 'male' as const, skin: 'peach', hair: 'dark-brown' }))
type State = { now: FriendNow[]; friends: { userId: string; direction: string }[]; profile: { userId: string } | null }
let state: State
/** What the faces read, with nobody a friend unless a test says so. */
const of = (now: FriendNow[], more: Partial<State> = {}): State => ({ now, friends: [], profile: null, ...more })
vi.mock('../../community/client', () => ({ community: { riderAvatar: (id: string) => riderAvatar(id) } }))
// no canvas to draw on here: any picture will do
vi.mock('../home/avatar-head', () => ({ avatarHeadUrl: () => 'data:image/png;base64,AAAA' }))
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
  riderAvatar.mockClear()
})

describe('a rider’s face, wherever it is', () => {
  it('carries a friend’s dot: green riding, blue on CrankHog, named on hover and for screen readers', () => {
    state = of([stamp('jo', Date.now() - 60_000, Date.now())])
    const riding = render(<RiderFace rider={jo} size="sm" />)
    expect(screen.getByTestId('presence-riding')).toBeTruthy()
    expect(screen.getByTitle('Riding now').textContent).toContain('Riding now')
    riding.unmount()

    state = of([stamp('jo', null, Date.now() - 2 * 60_000)])
    render(<RiderFace rider={jo} />)
    expect(screen.getByTestId('presence-on')).toBeTruthy()
    expect(screen.getByTitle('On CrankHog')).toBeTruthy()
  })

  it('says nothing for a friend who was on a while ago, someone who isn’t a friend, or a face with no rider id', () => {
    state = of([stamp('jo', null, Date.now() - 3 * 3_600_000)])
    render(<RiderFace rider={jo} />)
    render(<RiderFace rider={{ userId: 'ann', name: 'Ann', photo: null }} />)
    render(<RiderFace rider={{ name: 'Me', photo: null }} />)
    expect(screen.queryByTestId('presence-on')).toBeNull()
    expect(screen.queryByTestId('presence-seen')).toBeNull()
    expect(screen.queryByTitle(/Active/)).toBeNull()
  })

  it('leaves the dot to a page that shows it its own way', () => {
    state = of([stamp('jo', null, Date.now())])
    render(<RiderFace rider={jo} presence={false} />)
    expect(screen.queryByTestId('presence-on')).toBeNull()
  })

  it('reads friends’ stamps while a friend’s face is up, once a minute for all the faces on the page', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      // well after the other tests' faces were up, so this page's first read isn't skipped as fresh
      vi.setSystemTime(Date.now() + 3_600_000)
      state = of([stamp('jo', null, Date.now()), stamp('cy', null, null)])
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
      state = of([])
      render(<RiderFace rider={{ userId: 'ann', name: 'Ann', photo: null }} />)
      vi.advanceTimersByTime(120_000)
      expect(refreshFriendsNow).not.toHaveBeenCalled()
    } finally {
      // unmounted while the fake clock still holds their timer
      cleanup()
      vi.useRealTimers()
    }
  })

  it('is a friend’s avatar where they have no photo, read once however many faces they have', async () => {
    state = of([], { friends: [{ userId: 'dee', direction: 'friend' }] })
    const dee = { userId: 'dee', name: 'Dee', photo: null }
    render(
      <>
        <RiderFace rider={dee} />
        <RiderFace rider={dee} size="sm" />
      </>,
    )
    expect(screen.getAllByText('D')).toHaveLength(2)
    expect(await screen.findAllByTestId('avatar-face')).toHaveLength(2)
    expect(screen.queryByText('D')).toBeNull()
    expect(riderAvatar).toHaveBeenCalledTimes(1)
  })

  it('is your own avatar as you’re dressed now, without asking the cloud', () => {
    state = of([], { profile: { userId: 'me' } })
    render(<RiderFace rider={{ userId: 'me', name: 'Me', photo: null }} />)
    expect(screen.getByTestId('avatar-face')).toBeTruthy()
    expect(riderAvatar).not.toHaveBeenCalled()
  })

  it('stays a photo where there is one, and initials for a friend with no avatar yet or someone who isn’t a friend', async () => {
    state = of([], {
      friends: [
        { userId: 'pic', direction: 'friend' },
        { userId: 'bare', direction: 'friend' },
        { userId: 'asked', direction: 'outgoing' },
      ],
    })
    render(
      <>
        <RiderFace rider={{ userId: 'pic', name: 'Pic', photo: 'data:image/png;base64,BBBB' }} />
        <RiderFace rider={{ userId: 'bare', name: 'Bare', photo: null }} />
        <RiderFace rider={{ userId: 'asked', name: 'Asked', photo: null }} />
      </>,
    )
    await act(async () => undefined)
    expect(riderAvatar.mock.calls.map(([id]) => id)).toEqual(['bare'])
    expect(screen.queryByTestId('avatar-face')).toBeNull()
    expect(screen.getByText('B')).toBeTruthy()
    expect(screen.getByText('A')).toBeTruthy()
  })
})
