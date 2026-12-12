import { describe, expect, it } from 'vitest'
import { askedFoundWords, foundNote, readRelation, relationAfter, searchQuery } from './rider-search'

describe('finding riders by name', () => {
  it('sends a search of two letters or more, spaces tidied', () => {
    expect(searchQuery('')).toBeNull()
    expect(searchQuery('  j ')).toBeNull()
    expect(searchQuery('j o')).toBe('j o')
    expect(searchQuery('  Jack   Fitz ')).toBe('Jack Fitz')
    expect(searchQuery('x'.repeat(80))).toHaveLength(60)
  })

  it('says where a found rider stands, or what they share', () => {
    const none = { relation: 'none' as const, friendsInCommon: 0, sharesCrew: false }
    expect(foundNote(none)).toBeNull()
    expect(foundNote({ ...none, friendsInCommon: 1 })).toBe('1 friend in common')
    expect(foundNote({ ...none, friendsInCommon: 3, sharesCrew: true })).toBe('In a crew with you · 3 friends in common')
    expect(foundNote({ ...none, relation: 'friend', friendsInCommon: 3 })).toBe('Friends')
    expect(foundNote({ ...none, relation: 'incoming' })).toBe('Asked you')
    expect(foundNote({ ...none, relation: 'outgoing' })).toBe('You asked')
  })

  it('reads the database’s relation, anything unknown as none', () => {
    expect(readRelation('friend')).toBe('friend')
    expect(readRelation('stranger')).toBe('none')
    expect(readRelation(null)).toBe('none')
  })

  it('moves a row on once asked', () => {
    expect(relationAfter('none', 'requested')).toBe('outgoing')
    expect(relationAfter('incoming', 'accepted')).toBe('friend')
    expect(relationAfter('none', 'already')).toBe('friend')
    expect(relationAfter('none', 'blocked')).toBe('none')
  })

  it('says what happened, by name', () => {
    expect(askedFoundWords('Jo', 'requested')).toBe('Asked Jo. They’ll see it in their Community Inbox.')
    expect(askedFoundWords('Jo', 'accepted')).toBe('You and Jo are friends now: they had already asked.')
    expect(askedFoundWords('Jo', 'not_found')).toBe('Couldn’t ask Jo: they can’t be found by name any more.')
  })
})
