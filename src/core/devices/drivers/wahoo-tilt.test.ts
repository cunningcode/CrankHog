import { describe, expect, it, vi } from 'vitest'
import { encodeTiltTarget, parseTiltMessage } from '../../ble/codecs'
import type { GattSession } from '../../ble/transport'
import { ALL_OPTIONAL_SERVICES, CHAR, SERVICE } from '../../ble/uuids'
import { WahooTilt } from './wahoo-tilt'

const dv = (...b: number[]) => new DataView(Uint8Array.from(b).buffer)
const LIMITS = [0xfe, 0x69, 0x01, 0x18, 0xfc, 0xd0, 0x07]

describe('the tilt messages', () => {
  it('reads the notes’ own examples', () => {
    expect(parseTiltMessage(dv(0xfe, 0x69, 0x01, 0x24, 0xfa, 0xcf, 0x07))).toEqual({ kind: 'limits', min: -15, max: 19.99 })
    expect(parseTiltMessage(dv(0xfd, 0x34, 0xb1, 0xfe))).toEqual({ kind: 'tilt', pct: -3.35 })
    expect(parseTiltMessage(dv(0xfe, 0x67, 0x01, 0x01))).toEqual({ kind: 'locked', locked: true })
    expect(parseTiltMessage(dv(0xfd, 0x33, 0x00))).toEqual({ kind: 'locked', locked: false })
  })

  it('makes nothing of a message cut short or not known', () => {
    for (const b of [[], [0xfd], [0xfd, 0x34, 0x01], [0xfe, 0x69, 0x01, 0x24], [0xfe, 0x65, 0x01, 0, 0], [0x0d, 0, 0]]) expect(parseTiltMessage(dv(...b))).toBeNull()
  })

  it('writes a tilt in hundredths, low byte first', () => {
    expect([...encodeTiltTarget(5)]).toEqual([0x66, 0xf4, 0x01])
    expect([...encodeTiltTarget(-3.35)]).toEqual([0x66, 0xb1, 0xfe])
  })
})

/** A trainer with the tilt control in `home` (null: none), answering what `answer` says to each write. */
function trainer(home: string | null, answer: (b: Uint8Array) => number[] | null) {
  let hear: (d: DataView) => void = () => undefined
  const writes: number[][] = []
  const session = {
    services: async () => [SERVICE.fitnessMachine, SERVICE.wahooTilt, SERVICE.userData],
    characteristics: async (s: string) => (s === home ? [CHAR.wahooTilt] : []),
    subscribe: async (_s: string, _c: string, l: (d: DataView) => void) => {
      hear = l
      return async () => undefined
    },
    write: async (_s: string, _c: string, b: Uint8Array) => {
      writes.push([...b])
      const a = answer(b)
      if (a) hear(dv(...a))
    },
  } as unknown as GattSession
  return { writes, tilt: new WahooTilt(session, { capture: vi.fn() } as never) }
}

describe('WahooTilt', () => {
  it('says nothing until it’s opened, then finds it in either place and keeps to its limits', async () => {
    for (const home of [SERVICE.wahooTilt, SERVICE.userData]) {
      const { tilt, writes } = trainer(home, (b) => (b[0] === 0x69 ? LIMITS : b[0] === 0x67 ? [0xfe, 0x67, 0x01, 0x00] : [0xfe, 0x66, 0x01]))
      expect(await tilt.setTilt(5)).toBe('unsupported')
      expect(writes).toEqual([])
      await tilt.open()
      expect(tilt.state).toEqual({ status: 'ready', limits: { min: -10, max: 20 }, locked: false })
      await tilt.setTilt(30)
      expect(writes.at(-1)).toEqual([...encodeTiltTarget(20)])
    }
  })

  it('never sends a tilt to a trainer that hasn’t said how far it goes, or says nonsense', async () => {
    for (const limits of [null, [0xfe, 0x69, 0x02], [0xfe, 0x69, 0x01, 0, 0, 0, 0], [0xfe, 0x69, 0x01, 0, 0x80, 0xff, 0x7f]]) {
      const { tilt, writes } = trainer(SERVICE.wahooTilt, (b) => (b[0] === 0x69 ? limits : null))
      await tilt.open()
      expect(await tilt.setTilt(5)).toBe('unsupported')
      expect(writes.map((w) => w[0])).toEqual([0x67, 0x69])
    }
    const none = trainer(null, () => null)
    await none.tilt.open()
    expect(none.tilt.state.status).toBe('none')
    expect(none.writes).toEqual([])
  })

  it('stops asking a trainer that only turns tilts down', async () => {
    const { tilt, writes } = trainer(SERVICE.wahooTilt, (b) => (b[0] === 0x69 ? LIMITS : [0xfe, b[0]!, 0x02]))
    await tilt.open()
    for (let i = 0; i < 6; i++) await tilt.setTilt(i)
    expect(tilt.state.status).toBe('refused')
    expect(writes.filter((w) => w[0] === 0x66)).toHaveLength(3)
  })

  it('asks a browser for both places, each once', () => {
    expect(ALL_OPTIONAL_SERVICES).toContain(SERVICE.userData)
    expect(new Set(ALL_OPTIONAL_SERVICES).size).toBe(ALL_OPTIONAL_SERVICES.length)
  })
})
