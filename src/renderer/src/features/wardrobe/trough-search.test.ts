import { describe, expect, it } from 'vitest'
import { parseTroughSearch, toPart } from './trough-search'

describe('the Trough and the Locker in the URL', () => {
  it('takes a part it knows', () => {
    expect(parseTroughSearch({ slot: 'pet' })).toEqual({ slot: 'pet' })
    expect(toPart('stash')).toBe('stash')
  })

  it('always says the part, undefined for anything else, so a bad one never comes through from the raw search', () => {
    expect(parseTroughSearch({ slot: 'road?r=4' })).toEqual({ slot: undefined })
    expect(parseTroughSearch({})).toEqual({ slot: undefined })
    expect(toPart(3)).toBeUndefined()
  })
})
