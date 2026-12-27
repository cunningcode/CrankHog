import { useEffect } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { LiveFriend } from '@core/community/ride-with-friends'
import { rideWithFriendsStore } from '../../community/ride-with-friends'
import type { FriendHead } from './use-pixel-loop'
import { useFriendTags } from './FriendTags'

// The tags over friends riding alongside: shown over a head the frame says is there, otherwise out of the page
// altogether (display: none), so they take no room and a ride moment never has them.
const STORE = rideWithFriendsStore.getState()
type Place = (heads: readonly FriendHead[]) => void

function Tags({ onReady, beside }: { onReady: (place: Place) => void; beside?: readonly LiveFriend[] }) {
  const { tags, onFriendHeads } = useFriendTags(beside)
  useEffect(() => onReady(onFriendHeads), [onReady, onFriendHeads])
  return <div>{tags}</div>
}

afterEach(() => {
  cleanup()
  rideWithFriendsStore.setState(STORE, true)
})

describe('friend tags', () => {
  it('says the name and watts, shown only over a head the frame drew', () => {
    rideWithFriendsStore.setState({ out: true, rideId: 'r1', heardAt: Date.now(), friends: [{ userId: 'w', name: 'Will Turner', watts: 250, paused: false, at: 0 }] })
    let place: Place = () => undefined
    render(
      <Tags
        onReady={(p) => {
          place = p
        }}
      />,
    )
    const tag = screen.getByTestId('friend-tag')
    expect(tag.textContent).toBe('Will·250 W')
    expect(tag.style.display).toBe('none')
    act(() => place([{ id: 'w', x: 100, top: 60 }]))
    expect(tag.style.display).toBe('')
    act(() => place([]))
    expect(tag.style.display).toBe('none')
    expect(tag.hasAttribute('data-snap-hide')).toBe(false)
  })

  it('names those beside a friend being watched in place of this rider’s own ride’s, with no watts', () => {
    rideWithFriendsStore.setState({ out: true, rideId: 'r1', heardAt: Date.now(), friends: [{ userId: 's', name: 'Sam', watts: 250, paused: false, at: 0 }] })
    render(<Tags onReady={() => undefined} beside={[{ userId: 'w', name: 'Will Turner', watts: null, paused: false, at: 0 }]} />)
    expect(screen.getAllByTestId('friend-tag').map((t) => t.textContent)).toEqual(['Will'])
  })

  it('puts the names over the clouds only while watching a friend', () => {
    const will: LiveFriend = { userId: 'w', name: 'Will', watts: null, paused: false, at: 0 }
    rideWithFriendsStore.setState({ out: true, rideId: 'r1', heardAt: Date.now(), friends: [will] })
    const { rerender } = render(<Tags onReady={() => undefined} beside={[will]} />)
    expect(screen.getByTestId('friend-tag').className).toContain('z-[2]')
    rerender(<Tags onReady={() => undefined} />)
    expect(screen.getByTestId('friend-tag').className).not.toContain('z-')
  })
})
