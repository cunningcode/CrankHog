import { describe, expect, it } from 'vitest'
import { dataView, fromHex, toHex, type GattSession } from '../../ble/transport'
import { CHAR, SERVICE } from '../../ble/uuids'
import type { DriverContext, ShifterPress } from '../driver'
import { ZwiftClickDriver } from './zwift-click'

function fakeSession() {
  const subs = new Map<string, (dv: DataView) => void>()
  const writes: string[] = []
  const session: GattSession = {
    services: async () => [SERVICE.zwiftRide],
    characteristics: async () => [CHAR.zwiftAsync, CHAR.zwiftSyncRx, CHAR.zwiftSyncTx],
    read: async () => new DataView(new ArrayBuffer(0)),
    write: async (_s, c, d) => void writes.push(`${c === CHAR.zwiftSyncRx ? 'rx' : c}: ${toHex(d)}`),
    subscribe: async (_s, c, l) => {
      subs.set(c, l)
      return async () => void subs.delete(c)
    },
  }
  const ctx: DriverContext = { sourceId: 'shifter:zwift-click', now: () => 1, emit: () => undefined, emitRr: () => undefined, capture: () => undefined, warn: () => undefined }
  const send = (c: string, hex: string) => subs.get(c)!(dataView(fromHex(hex)))
  return { session, ctx, writes, send, subs }
}

describe('ZwiftClickDriver', () => {
  it('says RideOn and hears the echo', async () => {
    const f = fakeSession()
    const d = new ZwiftClickDriver()
    await d.attach(f.session, f.ctx)
    expect(f.writes).toEqual(['rx: 52 69 64 65 4f 6e 02 03'])
    expect(d.answered).toBe(false)
    f.send(CHAR.zwiftSyncTx, '52 69 64 65 4f 6e 02 03')
    expect(d.answered).toBe(true)
  })

  it('shifts once a press, however often the Click repeats it', async () => {
    const f = fakeSession()
    const d = new ZwiftClickDriver()
    await d.attach(f.session, f.ctx)
    const got: ShifterPress[] = []
    d.onPress((p) => got.push(p))
    const plus = '23 08 ff df ff ff 0f'
    const idle = '23 08 ff ff ff ff 0f'
    for (const hex of [plus, plus, plus, idle, idle, plus, idle, '37 08 01 10 00', '37 08 01 10 01', '23 08 df ff ff ff 0f'])
      f.send(CHAR.zwiftAsync, hex)
    expect(got.map((p) => [p.button, p.direction])).toEqual([
      ['plus', 'up'],
      ['plus', 'up'],
      ['minus', 'down'],
      ['b', null],
    ])
  })

  it('says when a held button comes back up', async () => {
    const f = fakeSession()
    const d = new ZwiftClickDriver()
    await d.attach(f.session, f.ctx)
    const up: ShifterPress[] = []
    d.onRelease((p) => up.push(p))
    const plus = '23 08 ff df ff ff 0f'
    const idle = '23 08 ff ff ff ff 0f'
    for (const hex of [plus, plus, plus, idle, idle]) f.send(CHAR.zwiftAsync, hex)
    expect(up.map((p) => [p.button, p.direction])).toEqual([['plus', 'up']])
  })

  it('writes with a response when the Click refuses one without', async () => {
    const f = fakeSession()
    const sent: string[] = []
    f.session.write = async (_s, _c, d, o) => {
      if (o?.withResponse === false) throw new Error('not supported')
      sent.push(toHex(d))
    }
    await new ZwiftClickDriver().attach(f.session, f.ctx)
    expect(sent).toEqual(['52 69 64 65 4f 6e 02 03'])
  })

  it('still hears the buttons with no reply channel', async () => {
    const f = fakeSession()
    const subscribe = f.session.subscribe
    f.session.subscribe = async (s, c, l) => {
      if (c === CHAR.zwiftSyncTx) throw new Error('no indicate')
      return subscribe(s, c, l)
    }
    const d = new ZwiftClickDriver()
    await d.attach(f.session, f.ctx)
    const got: string[] = []
    d.onPress((p) => got.push(p.button))
    f.send(CHAR.zwiftAsync, '23 08 ff df ff ff 0f')
    expect(got).toEqual(['plus'])
  })

  it('uses the short FC82 service where the Click puts it there', async () => {
    const f = fakeSession()
    const services: string[] = []
    const subscribe = f.session.subscribe
    f.session.subscribe = async (s, c, l) => (services.push(s), subscribe(s, c, l))
    await new ZwiftClickDriver(SERVICE.zwiftRideShort).attach(f.session, f.ctx)
    expect(new Set(services)).toEqual(new Set([SERVICE.zwiftRideShort]))
  })

  it('lets go of everything on detach', async () => {
    const f = fakeSession()
    const d = new ZwiftClickDriver()
    await d.attach(f.session, f.ctx)
    d.detach()
    await Promise.resolve()
    expect(f.subs.size).toBe(0)
  })
})
