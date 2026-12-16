// Zwift Click shifters (the original single puck, v1, and the two-pod v2 that
// comes with the Zwift Cog). Zwift publishes no spec, so this follows community
// notes (facts only, no code), checked against a real Click:
//   * service 00000001-19ca-4651-86e5-fa29dcdd09d1 (advertised as 16-bit FC82)
//   * ...0002 Async  notify    button, battery and log frames
//   * ...0003 SyncRx write     commands from the app
//   * ...0004 SyncTx indicate  replies (the handshake echo)
// The app writes "RideOn" (v2 adds 02 03) and the Click answers "RideOn" on
// SyncTx. After that, frames on Async are plain: a type byte, then protobuf.
//
//   0x37  v1 keypad: field 1 = plus, field 2 = minus, 0 pressed, 1 released
//   0x23  v2 keypad: field 1 = a 32-bit button map, a CLEAR bit is pressed
//   0x19  battery: field 2 = percent
//   0x15 idle, 0x2a log, 0x3c/0x3e replies, 0xff lock frames: nothing for us

/** "RideOn" in ASCII. */
const RIDE_ON = [0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e] as const

/** The handshake the app writes to SyncRx. v2 pods want 02 03 after "RideOn"; v1 takes the bare word. */
export function encodeZwiftHandshake(v2 = true): Uint8Array {
  return Uint8Array.from(v2 ? [...RIDE_ON, 0x02, 0x03] : RIDE_ON)
}

/** True for a SyncTx (or Async) frame that starts with "RideOn": the Click's answer to the handshake. */
export function isZwiftRideOn(dv: DataView): boolean {
  if (dv.byteLength < RIDE_ON.length) return false
  return RIDE_ON.every((b, i) => dv.getUint8(i) === b)
}

export type ZwiftButton = 'plus' | 'minus' | 'a' | 'b' | 'y' | 'z' | 'left' | 'up' | 'right' | 'down' | 'leftLower' | 'rightLower'

/**
 * The v2 button map: each button's bit in field 1 of a 0x23 frame. The right
 * pod's shift button is + (bit 12), the left pod's is − (bit 8). A Zwift Ride
 * has a second, lower shift button on each side: the left one easier, the right
 * one harder, as its upper ones.
 */
export const ZWIFT_V2_BITS: Readonly<Record<ZwiftButton, number>> = {
  left: 0x0001,
  up: 0x0002,
  right: 0x0004,
  down: 0x0008,
  a: 0x0010,
  b: 0x0020,
  y: 0x0040,
  z: 0x0080,
  minus: 0x0100,
  leftLower: 0x0200,
  plus: 0x1000,
  rightLower: 0x2000,
}

export type ZwiftFrame =
  | { kind: 'buttons'; pressed: ZwiftButton[]; /** the raw v2 map, for the capture log */ map?: number }
  | { kind: 'battery'; pct: number }
  | { kind: 'rideOn' }
  | { kind: 'other'; type: number }

interface Field {
  no: number
  value: number
}

/** The varint fields of a protobuf message (length-delimited ones are skipped). Stops at anything it can't read. */
function varintFields(bytes: Uint8Array, start: number): Field[] {
  const out: Field[] = []
  let i = start
  const varint = (): number | null => {
    let v = 0
    let mul = 1
    for (let n = 0; n < 10 && i < bytes.length; n++) {
      const b = bytes[i++]!
      v += (b & 0x7f) * mul
      if ((b & 0x80) === 0) return v
      mul *= 128
    }
    return null
  }
  while (i < bytes.length) {
    const key = varint()
    if (key === null) break
    const no = Math.floor(key / 8)
    const wire = key % 8
    if (wire === 0) {
      const v = varint()
      if (v === null) break
      out.push({ no, value: v })
    } else if (wire === 2) {
      const len = varint()
      if (len === null) break
      i += len
    } else if (wire === 5) i += 4
    else if (wire === 1) i += 8
    else break
  }
  return out
}

/** Reads one Async notification. */
export function parseZwiftFrame(dv: DataView): ZwiftFrame | null {
  if (dv.byteLength === 0) return null
  if (isZwiftRideOn(dv)) return { kind: 'rideOn' }
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)
  const type = bytes[0]!
  if (type === 0x37) {
    // v1: a missing field is a released button
    const f = varintFields(bytes, 1)
    const pressed: ZwiftButton[] = []
    if (f.find((x) => x.no === 1)?.value === 0) pressed.push('plus')
    if (f.find((x) => x.no === 2)?.value === 0) pressed.push('minus')
    return { kind: 'buttons', pressed }
  }
  if (type === 0x23) {
    const map = varintFields(bytes, 1).find((x) => x.no === 1)?.value
    if (map === undefined) return { kind: 'other', type }
    const lo = map % 0x100000000
    const pressed = (Object.keys(ZWIFT_V2_BITS) as ZwiftButton[]).filter((b) => (lo & ZWIFT_V2_BITS[b]) === 0)
    return { kind: 'buttons', pressed, map: lo >>> 0 }
  }
  if (type === 0x19) {
    const pct = varintFields(bytes, 1).find((x) => x.no === 2)?.value
    return pct !== undefined && pct <= 100 ? { kind: 'battery', pct } : { kind: 'other', type }
  }
  return { kind: 'other', type }
}

/** What a shifter press asks the ride to do. */
export type ShiftDirection = 'up' | 'down'

/** The buttons that shift: the right-hand ones (+, and a Ride's lower right) harder, the left-hand ones easier. */
export function shiftFor(button: ZwiftButton): ShiftDirection | null {
  if (button === 'plus' || button === 'rightLower') return 'up'
  if (button === 'minus' || button === 'leftLower') return 'down'
  return null
}
