// The tilt control a KICKR carries for a KICKR CLIMB (and a KICKR BIKE for
// itself), characteristic a026e037. Unpublished: written from the community
// notes in StephenDone/kickr_bluetooth's wiki ("Tilt Service"), tried there on
// a KICKR BIKE. Tilts are sint16 little-endian, hundredths.
//
//   write  [0x67]                 is it locked?    → [0xFE, 0x67, 0x01, locked]
//   write  [0x69]                 how far it goes  → [0xFE, 0x69, 0x01, min, max]
//   write  [0x66, tilt]           go to this tilt  → [0xFE, 0x66, status, …]
//   notify [0xFD, 0x33, locked]   the lock button was pressed
//   notify [0xFD, 0x34, tilt]     it moved
//
// 0x66 is the one the notes leave out (they list 0x65 and 0x67 to 0x6B): it's
// inferred, not confirmed on a real CLIMB. So nothing is sent before the
// trainer has said how far it tilts, never past that, and not again once it
// has only turned it down (devices/drivers/wahoo-tilt.ts).
import { ByteReader, ByteWriter } from './bytes'

const SET_TARGET = 0x66
const GET_LOCK = 0x67
const GET_LIMITS = 0x69
const EVENT = 0xfd
const REPLY = 0xfe
const EVENT_LOCK = 0x33
const EVENT_TILT = 0x34
const OK = 0x01

export const encodeTiltTarget = (pct: number): Uint8Array => new ByteWriter().uint8(SET_TARGET).sint16(Math.round(pct * 100), 'tilt').toBytes()
export const encodeTiltLockQuery = (): Uint8Array => Uint8Array.of(GET_LOCK)
export const encodeTiltLimitsQuery = (): Uint8Array => Uint8Array.of(GET_LIMITS)

export type TiltMessage =
  | { kind: 'locked'; locked: boolean }
  | { kind: 'tilt'; pct: number }
  | { kind: 'limits'; min: number; max: number }
  | { kind: 'target'; ok: boolean }

/** What the trainer said about its tilt, or null for anything else (or cut short). */
export function parseTiltMessage(dv: DataView): TiltMessage | null {
  try {
    const r = new ByteReader(dv, 'KICKR tilt')
    const type = r.uint8('type')
    const what = r.uint8('what')
    if (type === EVENT) {
      if (what === EVENT_LOCK) return { kind: 'locked', locked: (r.uint8('locked') & 1) === 1 }
      if (what === EVENT_TILT) return { kind: 'tilt', pct: r.sint16('tilt') / 100 }
      return null
    }
    if (type !== REPLY) return null
    const ok = r.uint8('status') === OK
    if (what === SET_TARGET) return { kind: 'target', ok }
    if (!ok) return null
    if (what === GET_LOCK) return { kind: 'locked', locked: (r.uint8('locked') & 1) === 1 }
    if (what === GET_LIMITS) return { kind: 'limits', min: r.sint16('min') / 100, max: r.sint16('max') / 100 }
    return null
  } catch {
    return null
  }
}
