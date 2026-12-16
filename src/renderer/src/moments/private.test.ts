import { describe, expect, it } from 'vitest'
import { NO_PACKS } from '@core/hogbucks/road'
import { markPrivate, viewPrivate } from './private'

const none = { packs: NO_PACKS, ownRoute: false, friends: 0, silly: null }

describe('a map or 3D view in a ride moment', () => {
  it('goes in with nothing of the rider’s own on it', () => {
    expect(viewPrivate(none)).toBe(false)
    expect(viewPrivate({ ...none, packs: null, silly: { statues: [], signs: [] } })).toBe(false)
  })

  it('stays out with a road pack on, the shop’s statues or signs, friends alongside, or the real map of their own route', () => {
    expect(viewPrivate({ ...none, packs: { ...NO_PACKS, weather: 'snow' } })).toBe(true)
    expect(viewPrivate({ ...none, packs: { ...NO_PACKS, sunset: true } })).toBe(true)
    expect(viewPrivate({ ...none, silly: { statues: [{}], signs: [] } })).toBe(true)
    expect(viewPrivate({ ...none, silly: { statues: [], signs: [{}] } })).toBe(true)
    expect(viewPrivate({ ...none, friends: 1 })).toBe(true)
    expect(viewPrivate({ ...none, ownRoute: true })).toBe(true)
  })

  it('is marked on the page, and the mark comes off', () => {
    const el = document.createElement('div')
    markPrivate(el, true)
    expect(el.dataset.snapPrivate).toBe('true')
    markPrivate(el, false)
    expect(el.hasAttribute('data-snap-private')).toBe(false)
  })
})
