import { describe, expect, it } from 'vitest'
import { fromHex, toHex } from './bytes'
import { encodeZwiftHandshake, isZwiftRideOn, parseZwiftFrame, shiftFor } from './zwift-click'

const frame = (hex: string) => parseZwiftFrame(new DataView(fromHex(hex).buffer))

describe('Zwift Click handshake', () => {
  it('is "RideOn", with 02 03 for a v2 pod', () => {
    expect(toHex(encodeZwiftHandshake(false))).toBe('52 69 64 65 4f 6e')
    expect(toHex(encodeZwiftHandshake())).toBe('52 69 64 65 4f 6e 02 03')
  })

  it('knows the echo', () => {
    expect(isZwiftRideOn(new DataView(fromHex('52 69 64 65 4f 6e 02 03').buffer))).toBe(true)
    expect(isZwiftRideOn(new DataView(fromHex('52 69 64 65').buffer))).toBe(false)
    expect(frame('52 69 64 65 4f 6e 01 03')).toEqual({ kind: 'rideOn' })
  })
})

describe('Zwift Click v1 keypad (0x37)', () => {
  it('0 is pressed, 1 released', () => {
    expect(frame('37 08 01 10 01')).toEqual({ kind: 'buttons', pressed: [] })
    expect(frame('37 08 00 10 01')).toEqual({ kind: 'buttons', pressed: ['plus'] })
    expect(frame('37 08 01 10 00')).toEqual({ kind: 'buttons', pressed: ['minus'] })
    expect(frame('37 08 00 10 00')).toEqual({ kind: 'buttons', pressed: ['plus', 'minus'] })
  })
})

describe('Zwift Click v2 keypad (0x23)', () => {
  it('a clear bit is pressed', () => {
    expect(frame('23 08 ff ff ff ff 0f')).toEqual({ kind: 'buttons', pressed: [], map: 0xffffffff })
    expect(frame('23 08 ff df ff ff 0f')).toMatchObject({ kind: 'buttons', pressed: ['plus'] })
    expect(frame('23 08 ff fd ff ff 0f')).toMatchObject({ kind: 'buttons', pressed: ['minus'] })
    expect(frame('23 08 df ff ff ff 0f')).toMatchObject({ kind: 'buttons', pressed: ['b'] })
  })

  it('skips analog paddle fields after the map', () => {
    expect(frame('23 08 ff df ff ff 0f 12 02 08 01')).toMatchObject({ kind: 'buttons', pressed: ['plus'] })
  })
})

describe('other Zwift frames', () => {
  it('reads battery and passes the rest', () => {
    expect(frame('19 10 50')).toEqual({ kind: 'battery', pct: 80 })
    expect(frame('15')).toEqual({ kind: 'other', type: 0x15 })
    expect(frame('ff 03 00 0a 02 01 02')).toEqual({ kind: 'other', type: 0xff })
    expect(frame('')).toBeNull()
  })

  it('maps shift buttons to directions: right harder, left easier', () => {
    expect(shiftFor('plus')).toBe('up')
    expect(shiftFor('minus')).toBe('down')
    expect(shiftFor('rightLower')).toBe('up')
    expect(shiftFor('leftLower')).toBe('down')
    expect(shiftFor('a')).toBeNull()
  })

  it('reads a Ride’s lower shift buttons', () => {
    // 0x0200 clear: the left pod's lower shift; 0x2000 clear: the right pod's
    expect(frame('23 08 ff fb ff ff 0f')).toMatchObject({ pressed: ['leftLower'] })
    expect(frame('23 08 ff bf ff ff 0f')).toMatchObject({ pressed: ['rightLower'] })
  })
})
