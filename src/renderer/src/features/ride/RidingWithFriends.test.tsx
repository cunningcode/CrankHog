import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMUNITY_TERMS_VERSION } from '@core/community/safety'
import type { LiveRide } from '@shared/live'
import { cloudStore } from '../../cloud/runtime'
import { community as client } from '../../community/client'
import { rideWithFriendsStore } from '../../community/ride-with-friends'
import { setShield, shieldStore } from '../../hogbucks/shield'
import { rideStore } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { RideWithFriendsLine, RidingWithFriends } from './RidingWithFriends'

const RIDE = rideStore.getState()
const SETTINGS = settingsStore.getState()
const CLOUD = cloudStore.getState()
const FRIENDS = rideWithFriendsStore.getState()

const riding = () => act(() => rideStore.setState({ active: true, rideId: 'r1', snapshot: { state: 'riding', distanceM: 100, movingS: 30 } as LiveRide }))
const community = (patch: Partial<typeof SETTINGS.community>) =>
  settingsStore.setState({ ...SETTINGS, community: { ...SETTINGS.community, termsAgreed: COMMUNITY_TERMS_VERSION, termsAccepted: COMMUNITY_TERMS_VERSION, ...patch } })

beforeEach(() => {
  rideStore.setState(RIDE, true)
  rideWithFriendsStore.setState(FRIENDS, true)
  cloudStore.setState({ ...CLOUD, status: { ...CLOUD.status, available: true, signedIn: true } })
  community({})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  cloudStore.setState(CLOUD, true)
  settingsStore.setState(SETTINGS, true)
})

describe('the shield before a ride', () => {
  const watchers = SETTINGS.community.watchers
  it('starts off, on the same card, and goes on from its switch', () => {
    vi.spyOn(client, 'friendsRidingWithFriends').mockResolvedValue([])
    render(<RideWithFriendsLine />)
    expect(screen.getByTestId('shield-line').textContent).toContain('Shield off')
    fireEvent.click(screen.getByRole('switch', { name: 'Shield' }))
    expect(shieldStore.getState().on).toBe(true)
    expect(screen.getByTestId('shield-line').textContent).toContain('no dares, boars or tailwinds')
    act(() => setShield(false))
  })

  it('stands without Ride with friends, and goes where nobody could send a dare', () => {
    community({ rideWithFriends: { on: false, watts: true } })
    const { rerender } = render(<RideWithFriendsLine />)
    expect(screen.queryByTestId('ride-with-friends-line')).toBeNull()
    expect(screen.getByTestId('shield-line')).toBeTruthy()
    act(() => community({ rideWithFriends: { on: false, watts: true }, watchers: { ...watchers, dares: 'pranks' } }))
    rerender(<RideWithFriendsLine />)
    expect(screen.queryByTestId('shield-line')).toBeNull()
  })
})

describe('RideWithFriendsLine', () => {
  const out = (names: string[]) => vi.spyOn(client, 'friendsRidingWithFriends').mockResolvedValue(names.map((name, i) => ({ userId: `u${i}`, name })))

  it('says who is out now, and that starting puts you beside them', async () => {
    out(['Will Turner', 'Sam Okafor', 'Jo Park'])
    render(<RideWithFriendsLine />)
    await waitFor(() => expect(screen.getByTestId('ride-with-friends-title').textContent).toBe('Will, Sam and Jo are riding now'))
    expect(screen.getByTestId('ride-with-friends-line').textContent).toContain('Start, and you’ll ride beside them all, with your watts over your head.')
  })

  it('says nobody is out, and turns this ride solo from its switch', async () => {
    out([])
    render(<RideWithFriendsLine />)
    await waitFor(() => expect(screen.getByTestId('ride-with-friends-line').textContent).toContain('No friends riding right now'))
    fireEvent.click(screen.getByRole('switch', { name: 'Ride with friends' }))
    expect(rideWithFriendsStore.getState().withFriends).toBe(false)
    expect(screen.getByTestId('ride-with-friends-title').textContent).toBe('Riding solo')
  })

  it('isn’t offered with the switch off, rides not shared, or signed out, and asks nobody then', () => {
    const asked = out(['Will'])
    community({ rideWithFriends: { on: false, watts: true } })
    const { rerender } = render(<RideWithFriendsLine />)
    expect(screen.queryByTestId('ride-with-friends-line')).toBeNull()
    community({ shareRides: false })
    rerender(<RideWithFriendsLine />)
    expect(screen.queryByTestId('ride-with-friends-line')).toBeNull()
    community({})
    act(() => cloudStore.setState({ ...CLOUD, status: { ...CLOUD.status, signedIn: false } }))
    rerender(<RideWithFriendsLine />)
    expect(screen.queryByTestId('ride-with-friends-line')).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('RidingWithFriends', () => {
  it('shows nothing before the ride', () => {
    render(<RidingWithFriends />)
    expect(screen.queryByTestId('riding-with-friends')).toBeNull()
  })

  it('lists friends out riding by first name, with their watts or paused', () => {
    render(<RidingWithFriends />)
    riding()
    expect(screen.getByTestId('riding-with-friends').dataset.state).toBe('alone')
    act(() =>
      rideWithFriendsStore.setState({
        out: true,
        rideId: 'r1',
        friends: [
          { userId: 'w', name: 'Will Turner', watts: 250, paused: false, at: 0 },
          { userId: 's', name: 'Sam Okafor', watts: null, paused: true, at: 0 },
        ],
      }),
    )
    const rows = screen.getAllByTestId('riding-friend').map((el) => el.textContent)
    expect(rows).toEqual(['Will250 W', 'Sampaused'])
  })

  it('rides solo, and with friends again', () => {
    render(<RidingWithFriends />)
    riding()
    fireEvent.click(screen.getByTestId('riding-with-friends-off'))
    expect(rideWithFriendsStore.getState().withFriends).toBe(false)
    expect(screen.getByTestId('riding-with-friends').dataset.state).toBe('solo')
    fireEvent.click(screen.getByTestId('riding-with-friends-on'))
    expect(rideWithFriendsStore.getState().withFriends).toBe(true)
  })

  it('never shows friends heard on another ride', () => {
    render(<RidingWithFriends />)
    riding()
    act(() => rideWithFriendsStore.setState({ out: true, rideId: 'old', friends: [{ userId: 'w', name: 'Will', watts: 200, paused: false, at: 0 }] }))
    expect(screen.queryAllByTestId('riding-friend')).toHaveLength(0)
  })
})
