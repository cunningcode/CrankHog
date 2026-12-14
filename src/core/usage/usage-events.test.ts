import { describe, expect, it } from 'vitest'
import { BATCH_MAX, cleanProps, QUEUE_MAX, screenOf, USAGE_EVENTS, UsageQueue, usagePlatform, type UsageEvent } from './usage-events'

// the database's own rules (usage_events.name, usage_clean_props), so the apps never send what it would skip
const NAME = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/
const KEY = /^[a-z][a-z0-9_]{0,23}$/

describe('usage events', () => {
  it('names and props the database keeps', () => {
    for (const [name, keys] of Object.entries(USAGE_EVENTS)) {
      expect(name).toMatch(NAME)
      expect(name.length).toBeLessThanOrEqual(40)
      expect(keys.length).toBeLessThanOrEqual(8)
      for (const k of keys) expect(k).toMatch(KEY)
    }
  })

  it('keeps only the props an event names, as short strings, numbers or yes/no', () => {
    expect(cleanProps('ride.start', { view: '3d', workout: true, course: 'journey', journey: 'paris-rome', power: 250 })).toEqual({ view: '3d', workout: true, course: 'journey', journey: 'paris-rome' })
    expect(cleanProps('wardrobe.wear', { slot: ' hat ', item: '' })).toEqual({ slot: 'hat' })
    expect(cleanProps('ride.end', { min: Number.NaN })).toEqual({})
    expect(cleanProps('ride.end', { min: 42 })).toEqual({ min: 42 })
    expect(cleanProps('shop.look', { item: { id: 'x' } })).toEqual({})
    expect(cleanProps('app.open', { anything: 'x' })).toEqual({})
    expect(cleanProps('app.open', { coach: 'angry-goose' })).toEqual({ coach: 'angry-goose' })
    const long = cleanProps('shop.look', { item: 'x'.repeat(100) })
    expect(String(long.item).length).toBe(60)
  })

  it('names a screen by its route, never an id, with a plain tab', () => {
    expect(screenOf('/community/rider/$userId', {})).toEqual({ screen: '/community/rider/$userId' })
    expect(screenOf('/you', { tab: 'locker', slot: 'pet' })).toEqual({ screen: '/you', tab: 'locker' })
    // the shop and the Wardrobe redirect, so they're never a tab of You
    expect(screenOf('/you', { tab: 'shop' })).toEqual({ screen: '/you' })
    // the Trough's part is its slot
    expect(screenOf('/trough', { slot: 'bike' })).toEqual({ screen: '/trough', tab: 'bike' })
    expect(screenOf('/trough', { slot: 'made-up' })).toEqual({ screen: '/trough' })
    expect(screenOf('/trough', { tab: 'bike' })).toEqual({ screen: '/trough' })
    expect(screenOf('/community', { tab: 'crews', ride: 'abc' })).toEqual({ screen: '/community', tab: 'crews' })
    // a tab the screen doesn't have (a pasted link, say) is left out
    expect(screenOf('/settings', { tab: 'Some Words here' })).toEqual({ screen: '/settings' })
    expect(screenOf('/settings', { tab: 'made-up' })).toEqual({ screen: '/settings' })
    expect(screenOf('/ride', { tab: 'shop' })).toEqual({ screen: '/ride' })
    expect(screenOf('/community/crew/$crewId', { tab: 'smack' })).toEqual({ screen: '/community/crew/$crewId', tab: 'smack' })
    expect(screenOf('__root__', {})).toBeNull()
    expect(screenOf('', {})).toBeNull()
  })

  it('knows which app it is', () => {
    expect(usagePlatform(false, false)).toBe('mac')
    expect(usagePlatform(true, false)).toBe('web')
    expect(usagePlatform(true, true)).toBe('iphone')
  })
})

describe('usage queue', () => {
  const ev = (name: UsageEvent['name'], props: UsageEvent['props'] = {}, at = 1): UsageEvent => ({ name, at, props })

  it('counts a screen opened again straight after itself once', () => {
    const q = new UsageQueue()
    q.add(ev('screen', { screen: '/you', tab: 'shop' }))
    q.add(ev('screen', { screen: '/you', tab: 'shop' }))
    q.add(ev('screen', { screen: '/you', tab: 'wardrobe' }))
    q.add(ev('screen', { screen: '/you', tab: 'shop' }))
    expect(q.size).toBe(3)
  })

  it('keeps the newest when it fills, and hands out batches until they went', () => {
    const q = new UsageQueue()
    for (let i = 0; i < QUEUE_MAX + 10; i++) q.add(ev('ride.end', { min: i }, i))
    expect(q.size).toBe(QUEUE_MAX)
    const batch = q.peek()
    expect(batch).toHaveLength(BATCH_MAX)
    expect(batch[0]!.props.min).toBe(10)
    // not gone until it went
    expect(q.size).toBe(QUEUE_MAX)
    q.done(batch.length)
    expect(q.size).toBe(QUEUE_MAX - BATCH_MAX)
    expect(q.peek()[0]!.props.min).toBe(10 + BATCH_MAX)
    q.clear()
    expect(q.size).toBe(0)
  })
})
