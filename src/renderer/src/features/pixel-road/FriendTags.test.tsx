import { useEffect } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { rideWithFriendsStore } from '../../community/ride-with-friends'
import type { FriendHead } from './use-pixel-loop'
import { useFriendTags } from './FriendTags'

// The tags over friends riding alongside: shown over a head the frame says is there, otherwise out of the page
// altogether (display: none), so they take no room and a ride moment never has them.
const STORE = rideWithFriendsStore.getState()
type Place = (heads: readonly FriendHead[]) => void

function Tags({ onReady }: { onReady: (place: Place) => void }) {
  const { tags, onFriendHeads } = useFriendTags()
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
})
