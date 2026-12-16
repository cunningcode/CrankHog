import { describe, expect, it } from 'vitest'
import { beatWatts, wattsShared, firstName, namesOut, outLineWords, readFriendsOut, friendOffsetPx, friendSpot3d, friendTag, keepOrder, MAX_FRIENDS, readFriends, ridesWithFriends, stackTags, type LiveFriend, type RideWithFriendsGate } from './ride-with-friends'

const gate = (over: Partial<RideWithFriendsGate> = {}): RideWithFriendsGate => ({
  signedIn: true,
  prefs: { on: true, watts: true },
  shareRides: true,
  sharingPaused: false,
  termsAgreed: true,
  thisRide: true,
  simulated: false,
  devBuild: false,
  pausedForMs: 0,
  ...over,
})

const friend = (userId: string, at = 0, over: Partial<LiveFriend> = {}): LiveFriend => ({ userId, name: userId, watts: 200, paused: false, at, ...over })

describe('ridesWithFriends', () => {
  it('goes out by default', () => {
    expect(ridesWithFriends(gate())).toBe(true)
  })

  it('stays home with any switch off', () => {
    expect(ridesWithFriends(gate({ signedIn: false }))).toBe(false)
    expect(ridesWithFriends(gate({ prefs: { on: false, watts: true } }))).toBe(false)
    expect(ridesWithFriends(gate({ thisRide: false }))).toBe(false)
    expect(ridesWithFriends(gate({ shareRides: false }))).toBe(false)
    expect(ridesWithFriends(gate({ sharingPaused: true }))).toBe(false)
    expect(ridesWithFriends(gate({ termsAgreed: false }))).toBe(false)
  })

  it('stops going out once paused as long as "Riding now" waits, and back as it rolls', () => {
    expect(ridesWithFriends(gate({ pausedForMs: 60_000 }))).toBe(true)
    expect(ridesWithFriends(gate({ pausedForMs: 3 * 60_000 }))).toBe(false)
    expect(ridesWithFriends(gate({ pausedForMs: 0 }))).toBe(true)
  })

  it('takes a simulated ride out only in a development build', () => {
    expect(ridesWithFriends(gate({ simulated: true }))).toBe(false)
    expect(ridesWithFriends(gate({ simulated: true, devBuild: true }))).toBe(true)
  })
})

describe('beatWatts', () => {
  it('sends whole watts in range', () => {
    expect(beatWatts(true, 249.6)).toBe(250)
    expect(beatWatts(true, -3)).toBe(0)
    expect(beatWatts(true, 9999)).toBe(3000)
  })

  it('sends none when not shared or with no reading (missing is not zero)', () => {
    expect(beatWatts(false, 250)).toBeNull()
    expect(beatWatts(true, null)).toBeNull()
    expect(beatWatts(true, undefined)).toBeNull()
    expect(beatWatts(true, Number.NaN)).toBeNull()
  })

  it('shares them only with Show my watts and power shown to watchers', () => {
    expect(wattsShared({ on: true, watts: true }, true)).toBe(true)
    expect(wattsShared({ on: true, watts: false }, true)).toBe(false)
    // a rider who kept power and cadence from watchers keeps their watts from friends riding too
    expect(wattsShared({ on: true, watts: true }, false)).toBe(false)
  })
})

describe('the tag over a friend', () => {
  it('is the first name and the watts', () => {
    expect(friendTag({ name: 'Will Turner', watts: 250, paused: false })).toEqual({ name: 'Will', detail: '250 W' })
  })

  it('says paused, or just the name with no watts', () => {
    expect(friendTag({ name: 'Will', watts: 250, paused: true })).toEqual({ name: 'Will', detail: 'paused' })
    expect(friendTag({ name: 'Will', watts: null, paused: false })).toEqual({ name: 'Will', detail: null })
  })

  it('keeps a first name short, and never blank', () => {
    expect(firstName('  ')).toBe('Rider')
    expect(firstName('Bartholomewsworth-Smythe')).toBe('Bartholomewsw…')
  })
})

describe('readFriends', () => {
  const now = Date.parse('2026-12-15T12:00:10Z')

  it('reads rows, newest first, each friend once', () => {
    const rows = [
      { user_id: 'a', display_name: 'Ann', watts: 180, paused: false, at: '2026-12-15T12:00:05Z' },
      { user_id: 'b', display_name: 'Bo', watts: null, paused: true, at: '2026-12-15T12:00:09Z' },
      { user_id: 'a', display_name: 'Ann', watts: 190, paused: false, at: '2026-12-15T12:00:06Z' },
    ]
    expect(readFriends(rows, now)).toEqual([
      { userId: 'b', name: 'Bo', watts: null, paused: true, at: Date.parse('2026-12-15T12:00:09Z') },
      { userId: 'a', name: 'Ann', watts: 190, paused: false, at: Date.parse('2026-12-15T12:00:06Z') },
    ])
  })

  it('drops what it can’t read and watts out of range', () => {
    const rows = [null, 'x', { display_name: 'No id' }, { user_id: 'c', display_name: '', watts: 4000, at: 'soon' }]
    expect(readFriends(rows, now)).toEqual([{ userId: 'c', name: 'Rider', watts: null, paused: false, at: now }])
  })

  it('never keeps more than the database sends', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ user_id: `u${i}`, display_name: 'X', watts: 100, at: '2026-12-15T12:00:00Z' }))
    expect(readFriends(rows, now)).toHaveLength(MAX_FRIENDS)
  })
})

describe('keepOrder', () => {
  it('keeps everyone where they were, newcomers on the end', () => {
    const order = keepOrder(['b', 'a'], [friend('a', 9), friend('c', 8), friend('b', 7)])
    expect(order.map((g) => g.userId)).toEqual(['b', 'a', 'c'])
  })

  it('closes up when someone goes', () => {
    expect(keepOrder(['b', 'a', 'c'], [friend('c'), friend('b')]).map((g) => g.userId)).toEqual(['b', 'c'])
  })
})

describe('where friends ride', () => {
  it('on the Pixel Road: behind your shoulder a bike apart, then past Sir Loin, never two on one spot', () => {
    const xs = Array.from({ length: 6 }, (_, i) => friendOffsetPx(i))
    expect(xs).toEqual([-18, -40, -62, -84, 88, 110])
    expect(new Set(xs).size).toBe(xs.length)
  })

  it('in 3D: the first beside you, the rest in pairs ahead, never behind you in the camera’s way', () => {
    const spots = Array.from({ length: 6 }, (_, i) => friendSpot3d(i, 1, 2.5))
    expect(spots[0]).toEqual({ alongM: 0, sideM: 1 })
    expect(spots.slice(1).every((s) => s.alongM > 0 && (s.sideM === 1 || s.sideM === -2.5))).toBe(true)
    expect(new Set(spots.map((s) => `${s.alongM},${s.sideM}`)).size).toBe(spots.length)
  })
})

describe('stackTags', () => {
  it('leaves tags that don’t touch where they are', () => {
    expect(stackTags([{ x: 0, bottom: 100, w: 40, h: 16 }, { x: 100, bottom: 100, w: 40, h: 16 }])).toEqual([100, 100])
  })

  it('lifts a tag over the one it would cover', () => {
    const [a, b, c] = stackTags([
      { x: 0, bottom: 100, w: 60, h: 16 },
      { x: 20, bottom: 100, w: 60, h: 16 },
      { x: 10, bottom: 100, w: 60, h: 16 },
    ])
    expect(a).toBe(100)
    expect(b).toBe(82)
    expect(c).toBe(64)
  })
})

describe('the line before a ride', () => {
  it('names who is out by first name', () => {
    expect(namesOut(['Will Turner'])).toBe('Will')
    expect(namesOut(['Will', 'Sam'])).toBe('Will and Sam')
    expect(namesOut(['Will', 'Sam', 'Jo'])).toBe('Will, Sam and Jo')
    expect(namesOut(['Will', 'Sam', 'Jo', 'Ana', 'Bo'])).toBe('Will, Sam and 3 others')
  })

  it('says what starting means, with the switch on or off', () => {
    expect(outLineWords(['Will'], true, true)).toEqual({ title: 'Will is riding now', sub: 'Start, and you’ll ride beside them, with your watts over your head.' })
    expect(outLineWords(['Will', 'Sam'], true, false).sub).toBe('Start, and you’ll ride beside them all, with your name over your head.')
    expect(outLineWords(['Will'], false, true).sub).toBe('Turn on Ride with friends to ride beside them.')
    expect(outLineWords([], true, true).title).toBe('Ride with friends')
    expect(outLineWords([], false, true).title).toBe('Riding solo')
  })

  it('reads who is out, each once', () => {
    expect(readFriendsOut([{ user_id: 'a', display_name: 'Ann' }, { user_id: 'a', display_name: 'Ann' }, { user_id: 'b', display_name: ' ' }, null, { display_name: 'x' }])).toEqual([
      { userId: 'a', name: 'Ann' },
      { userId: 'b', name: 'Rider' },
    ])
  })
})
