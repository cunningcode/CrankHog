import { describe, expect, it } from 'vitest'
import { DEFAULT_REMOTE_LAYOUT, moveId, readRemoteLayout, toggleId } from './layout'

describe('the phone remote layout', () => {
  it('skips ids this build does not know, and repeats', () => {
    const l = readRemoteLayout({ tiles: ['hr', 'warp', 'hr', 'power'], controls: ['lap', 'teleport', 'shift', 'lap'], coachLine: false })
    expect(l).toEqual({ tiles: ['hr', 'power'], controls: ['lap', 'shift'], coachLine: false })
  })

  it('always shows a number, but may have no buttons', () => {
    const l = readRemoteLayout({ tiles: ['nope'], controls: [], coachLine: true })
    expect(l.tiles).toEqual(DEFAULT_REMOTE_LAYOUT.tiles)
    expect(l.controls).toEqual([])
  })

  it('moves and toggles', () => {
    expect(moveId(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(moveId(['a', 'b', 'c'], 'z', 1)).toEqual(['a', 'b', 'c'])
    expect(toggleId(['a'], 'b', true)).toEqual(['a', 'b'])
    expect(toggleId(['a', 'b'], 'a', false)).toEqual(['b'])
    expect(toggleId(['a'], 'a', true)).toEqual(['a'])
  })
})
