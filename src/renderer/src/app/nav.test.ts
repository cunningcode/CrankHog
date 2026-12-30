import { describe, expect, it } from 'vitest'
import { badgeText, NAV, placeTab, shownTabs } from './nav'

describe('a nav count', () => {
  it('shows up to 9, then 9+', () => {
    expect(badgeText(1)).toBe('1')
    expect(badgeText(9)).toBe('9')
    expect(badgeText(10)).toBe('9+')
    expect(badgeText(32)).toBe('9+')
  })
})

describe('the phone’s bottom row', () => {
  const show = (chosen: string[], items = NAV) => shownTabs(chosen, items).map((n) => n.to)

  it('is Home, Workouts and Coach until the rider picks', () => {
    expect(show([])).toEqual(['/', '/workouts', '/coach'])
  })
  it('keeps the rider’s picks in their order', () => {
    expect(show(['/', '/calendar', '/coach'])).toEqual(['/', '/calendar', '/coach'])
    expect(show(['/coach', '/fitness', '/calendar'])).toEqual(['/coach', '/fitness', '/calendar'])
  })
  it('always fills three places, each once, whatever was saved', () => {
    const noCloud = NAV.filter((n) => !n.cloud)
    expect(show(['/community', '/calendar', '/coach'], noCloud)).toEqual(['/', '/calendar', '/coach'])
    expect(show(['/coach', '/coach', '/gone'])).toEqual(['/coach', '/', '/workouts'])
    expect(show(['/pokehog', '/', '/coach'])).toEqual(['/workouts', '/', '/coach'])
  })
  it('swaps two places when the page is already in the row', () => {
    expect(placeTab(['/', '/workouts', '/coach'], 1, '/calendar')).toEqual(['/', '/calendar', '/coach'])
    expect(placeTab(['/', '/workouts', '/coach'], 0, '/coach')).toEqual(['/coach', '/workouts', '/'])
  })
})
