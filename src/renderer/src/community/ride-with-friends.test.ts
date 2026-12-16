import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { BEAT_MS, FRESH_MS, type LiveFriend } from '@core/community/ride-with-friends'
import { RIDING_IDLE_MS } from '@core/community/riding'
import { COMMUNITY_TERMS_VERSION } from '@core/community/safety'
import type { LiveRide } from '@shared/live'
import { cloudStore } from '../cloud/runtime'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { community } from './client'
import { BEAT_TIMEOUT_MS, NO_FUNCTION_BACK_OFF_MS, friendsOutWith, rideWithFriendsStore, setWithFriends, startRideWithFriends } from './ride-with-friends'

// The beat loop: out as a ride starts, its watts only as the rider shares them, back in as the switch or the ride
// says, and never stuck on a call that hangs, a database that doesn't know the function, or a "not any more" that fails.

const RIDE = rideStore.getState()
const SETTINGS = settingsStore.getState()
const CLOUD = cloudStore.getState()
const LIVE = liveStore.getState()
const STORE = rideWithFriendsStore.getState()
const WILL: LiveFriend = { userId: 'w', name: 'Will', watts: 250, paused: false, at: 0 }

let stop: () => void
let beat: MockInstance<typeof community.rideWithFriends>

const ride = (state: LiveRide['state'] = 'riding') => rideStore.setState({ active: true, rideId: 'r1', saving: false, snapshot: { state, distanceM: 0, movingS: 0 } as LiveRide })
const community_ = (patch: Partial<typeof SETTINGS.community>) => settingsStore.setState({ ...settingsStore.getState(), community: { ...settingsStore.getState().community, ...patch } })
const settle = () => vi.advanceTimersByTimeAsync(0)
const outNow = () => friendsOutWith('r1').map((f) => f.userId)

beforeEach(() => {
  vi.useFakeTimers()
  settingsStore.setState({ ...SETTINGS, community: { ...SETTINGS.community, termsAgreed: COMMUNITY_TERMS_VERSION, termsAccepted: COMMUNITY_TERMS_VERSION } })
  cloudStore.setState({ ...CLOUD, status: { ...CLOUD.status, available: true, signedIn: true } })
  liveStore.setState({ ...LIVE, power: 200, power3s: 200 })
  rideStore.setState(RIDE, true)
  rideWithFriendsStore.setState(STORE, true)
  beat = vi.spyOn(community, 'rideWithFriends').mockResolvedValue([WILL])
  vi.spyOn(community, 'riderAvatar').mockResolvedValue(null)
  stop = startRideWithFriends({ simulated: false })
})

afterEach(() => {
  stop()
  vi.restoreAllMocks()
  vi.useRealTimers()
  rideStore.setState(RIDE, true)
  settingsStore.setState(SETTINGS, true)
  cloudStore.setState(CLOUD, true)
  liveStore.setState(LIVE, true)
  rideWithFriendsStore.setState(STORE, true)
})

describe('riding with friends', () => {
  it('goes out as a ride starts, with its watts, and hears who else is', async () => {
    ride()
    await settle()
    expect(beat).toHaveBeenLastCalledWith(true, 200, false)
    expect(outNow()).toEqual(['w'])
    // and again every beat
    await vi.advanceTimersByTimeAsync(BEAT_MS)
    expect(beat).toHaveBeenCalledTimes(2)
  })

  it('keeps its watts back with Show my watts off, or Power and cadence off for watchers', async () => {
    community_({ watch: { ...SETTINGS.community.watch, power: false } })
    ride()
    await settle()
    expect(beat).toHaveBeenLastCalledWith(true, null, false)
    community_({ watch: SETTINGS.community.watch, rideWithFriends: { on: true, watts: false } })
    await settle()
    expect(beat).toHaveBeenLastCalledWith(true, null, false)
  })

  it('says it is not out any more when the switch goes off, and again on for the next ride once it ends', async () => {
    ride()
    await settle()
    setWithFriends(false)
    await settle()
    expect(beat).toHaveBeenLastCalledWith(false, null, false)
    expect(outNow()).toEqual([])
    rideStore.setState({ active: false, snapshot: null })
    await settle()
    expect(rideWithFriendsStore.getState().withFriends).toBe(true)
  })

  it('says nothing when signed out, and draws nobody', async () => {
    ride()
    await settle()
    const calls = beat.mock.calls.length
    cloudStore.setState({ ...CLOUD, status: { ...CLOUD.status, signedIn: false } })
    await vi.advanceTimersByTimeAsync(BEAT_MS * 3)
    expect(beat).toHaveBeenCalledTimes(calls)
    expect(outNow()).toEqual([])
  })

  it('stops going out once paused as long as "Riding now" waits, and comes back as it rolls', async () => {
    ride()
    await settle()
    ride('paused')
    await settle()
    expect(beat).toHaveBeenLastCalledWith(true, null, true)
    await vi.advanceTimersByTimeAsync(RIDING_IDLE_MS + BEAT_MS)
    expect(beat).toHaveBeenLastCalledWith(false, null, false)
    expect(outNow()).toEqual([])
    ride('riding')
    await settle()
    expect(beat).toHaveBeenLastCalledWith(true, 200, false)
  })

  it('lets go of a call that hangs, and never draws friends it hasn’t heard from in FRESH_MS', async () => {
    ride()
    await settle()
    beat.mockReturnValue(new Promise(() => undefined))
    await vi.advanceTimersByTimeAsync(BEAT_MS + BEAT_TIMEOUT_MS)
    const after = beat.mock.calls.length
    // the loop goes on beating past the hung call
    await vi.advanceTimersByTimeAsync(BEAT_MS * 2)
    expect(beat.mock.calls.length).toBeGreaterThan(after)
    await vi.advanceTimersByTimeAsync(FRESH_MS)
    expect(outNow()).toEqual([])
  })

  it('leaves the database alone for a while when it doesn’t know the function yet', async () => {
    beat.mockRejectedValue(new Error('PGRST202: Could not find the function public.ride_with_friends'))
    ride()
    await settle()
    expect(beat).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(NO_FUNCTION_BACK_OFF_MS - BEAT_MS)
    expect(beat).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(BEAT_MS * 2)
    expect(beat.mock.calls.length).toBeGreaterThan(1)
  })

  it('gives up taking a ride back once the database no longer counts it', async () => {
    ride()
    await settle()
    beat.mockRejectedValue(new Error('network down'))
    setWithFriends(false)
    await settle()
    await vi.advanceTimersByTimeAsync(FRESH_MS + BEAT_MS)
    const calls = beat.mock.calls.length
    await vi.advanceTimersByTimeAsync(BEAT_MS * 5)
    expect(beat).toHaveBeenCalledTimes(calls)
  })
})
