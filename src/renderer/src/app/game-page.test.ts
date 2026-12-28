import { describe, expect, it } from 'vitest'
import { isGamePage, isTownPage } from './game-page'

describe('isGamePage', () => {
  it("is the campaign and the town, not the game's front door", () => {
    expect(['/pokehog/campaign', '/pokehog/town', '/pokehog/town/'].every(isGamePage)).toBe(true)
    expect(isGamePage('/pokehog')).toBe(false)
  })
  it('is no other page of the app', () => {
    expect(['/', '/ride', '/community', '/settings', '/pokehog/towns', '/x/pokehog/town'].some(isGamePage)).toBe(false)
  })
})

describe('isTownPage', () => {
  it('is the town alone: the campaign keeps the tab bar on a small phone', () => {
    expect(['/pokehog/town', '/pokehog/town/'].every(isTownPage)).toBe(true)
    expect(['/pokehog/campaign', '/pokehog', '/pokehog/towns', '/'].some(isTownPage)).toBe(false)
  })
})
