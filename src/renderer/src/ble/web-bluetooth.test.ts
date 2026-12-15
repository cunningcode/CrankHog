import { afterEach, beforeEach, describe, expect, it, vi, type Mock as MockOf } from 'vitest'
import { GattQueue, HANDSHAKE_TIMEOUT_MS, queuedSession } from '@core/ble/transport'
import { ALL_OPTIONAL_SERVICES, CHAR, SERVICE } from '@core/ble/uuids'
import { defaultDriverFactory } from '@core/devices/drivers/index'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { PROBE_DEADLINE_MS, WebBluetoothTransport, describeWebBluetooth, resetWebBluetoothFallbacks } from './web-bluetooth'

const FTMS = SERVICE.fitnessMachine
const HR = SERVICE.heartRate

interface FakeOpts {
  /** Leave out the no-argument getPrimaryServices / getCharacteristics. */
  noLists?: boolean
  /** The no-argument lookups exist but throw. */
  listsThrow?: Error
  /** Leave out writeValueWithResponse / writeValueWithoutResponse. */
  oldWrites?: boolean
  /** The device's services and their characteristics, in place of the default trainer's. */
  tables?: Record<string, string[]>
  /** Leave out only getCharacteristics: the services list, the characteristics don't. */
  noCharLists?: boolean
  /** Each service lookup takes this long. */
  delayMs?: number
  /** Each characteristic lookup takes this long. */
  charDelayMs?: number
  /** Service lookups and characteristic reads, as they start and end. */
  log?: string[]
}

const browserError = (name: string, message = name) => Object.assign(new Error(message), { name })
const gattFailed = () => browserError('NotSupportedError', 'GATT operation failed for unknown reason.')

/** FTMS feature bits: power and simulation targets, as a KICKR has them. */
const FTMS_FEATURES = [0x02, 0x40, 0x00, 0x00, 0x08, 0x20, 0x00, 0x00]

/** A KICKR: FTMS beside Cycling Power with Wahoo's own control. */
const KICKR = {
  [FTMS]: [CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint, CHAR.fitnessMachineFeature],
  [SERVICE.cyclingPower]: [CHAR.cyclingPowerMeasurement, CHAR.wahooTrainerControl],
}

/** A trainer with FTMS (control point, bike data) and Device Information (model). */
function fakeDevice(opts: FakeOpts = {}) {
  const writes: { kind: string; bytes: number[] }[] = []
  const tables: Record<string, string[]> = opts.tables ?? {
    [FTMS]: [CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint, CHAR.fitnessMachineFeature],
    [SERVICE.deviceInformation]: [CHAR.modelNumber],
  }
  const short = (u: string) => u.slice(4, 8)
  const notFound = () => browserError('NotFoundError', 'not found')
  const makeChar = (uuid: string) => {
    const c: Record<string, unknown> = {
      uuid,
      value: null,
      readValue: vi.fn(async () => {
        opts.log?.push(`read ${short(uuid)}`)
        if (uuid === CHAR.fitnessMachineFeature) return new DataView(Uint8Array.from(FTMS_FEATURES).buffer)
        return new DataView(new TextEncoder().encode('KICKR CORE').buffer)
      }),
      writeValue: vi.fn(async (b: ArrayBuffer) => void writes.push({ kind: 'writeValue', bytes: [...new Uint8Array(b)] })),
      startNotifications: vi.fn(async () => c),
      stopNotifications: vi.fn(async () => c),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    if (!opts.oldWrites) {
      c.writeValueWithResponse = vi.fn(async (b: ArrayBuffer) => void writes.push({ kind: 'withResponse', bytes: [...new Uint8Array(b)] }))
      c.writeValueWithoutResponse = vi.fn(async (b: ArrayBuffer) => void writes.push({ kind: 'withoutResponse', bytes: [...new Uint8Array(b)] }))
    }
    return c
  }
  const makeService = (uuid: string) => {
    const s: Record<string, unknown> = {
      uuid,
      getCharacteristic: vi.fn(async (c: string) => {
        opts.log?.push(`char start ${short(c)} at ${Date.now()}`)
        if (opts.charDelayMs) await new Promise((r) => setTimeout(r, opts.charDelayMs))
        opts.log?.push(`char end ${short(c)}`)
        if (!tables[uuid]!.includes(c)) throw notFound()
        return makeChar(c)
      }),
    }
    if (!opts.noLists && !opts.noCharLists)
      s.getCharacteristics = vi.fn(async () => {
        if (opts.listsThrow) throw opts.listsThrow
        return tables[uuid]!.map(makeChar)
      })
    return s
  }
  const server: Record<string, unknown> & { connected: boolean } = {
    connected: true,
    getPrimaryService: vi.fn(async (u: string) => {
      opts.log?.push(`start ${short(u)}`)
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
      opts.log?.push(`end ${short(u)}`)
      if (!tables[u]) throw notFound()
      return makeService(u)
    }),
  }
  if (!opts.noLists)
    server.getPrimaryServices = vi.fn(async () => {
      if (opts.listsThrow) throw opts.listsThrow
      return Object.keys(tables).map(makeService)
    })
  // the device's gatt is its server, as in Web Bluetooth
  server.connect = vi.fn(async () => server)
  server.disconnect = vi.fn()
  const device = { id: 'dev-1', name: 'KICKR CORE 1234', gatt: server, addEventListener: vi.fn() }
  return { device, server, writes }
}

const bridge = {
  invoke: vi.fn(async () => ({ ok: true })),
  on: vi.fn(() => () => undefined),
} as unknown as CrankHogBridge

const req = {
  role: 'trainer' as const,
  filterServices: [FTMS, SERVICE.cyclingPower],
  namePrefixes: ['KICKR'],
  optionalServices: [SERVICE.deviceInformation, HR],
}

function navWith(bluetooth: Record<string, unknown> | undefined): Navigator {
  return (bluetooth ? { bluetooth } : {}) as unknown as Navigator
}

async function sessionFor(opts: FakeOpts = {}, request = req) {
  const fake = fakeDevice(opts)
  const t = new WebBluetoothTransport(bridge, navWith({ requestDevice: vi.fn(async () => fake.device) }))
  const p = await t.acquire(request)
  return { session: await p.connect(), ...fake }
}

/** What the device manager asks for a trainer: every service a driver may touch. */
const trainerReq = { ...req, optionalServices: ALL_OPTIONAL_SERVICES }

/** A fake's GATT lookup: getPrimaryService(s), getCharacteristic. */
type Mock = MockOf<(uuid: string) => Promise<unknown>>

const drivers = (list: { kind: string }[]) => list.map((d) => d.kind)

beforeEach(() => resetWebBluetoothFallbacks())
afterEach(() => vi.useRealTimers())

describe('describeWebBluetooth', () => {
  it('says none without navigator.bluetooth', () => {
    expect(describeWebBluetooth(navWith(undefined))).toBe('none')
  })

  it('names what this browser leaves out', () => {
    expect(describeWebBluetooth(navWith({ requestDevice: vi.fn() }))).toBe('requestDevice; no getAvailability, getDevices')
  })
})

describe('WebBluetoothTransport.acquire', () => {
  it('asks by service and name prefix', async () => {
    const { device } = fakeDevice()
    const requestDevice = vi.fn(async () => device)
    await new WebBluetoothTransport(bridge, navWith({ requestDevice })).acquire(req)
    expect(requestDevice).toHaveBeenCalledTimes(1)
    expect(requestDevice.mock.calls[0]).toEqual([
      { filters: [{ services: [FTMS] }, { services: [SERVICE.cyclingPower] }, { namePrefix: 'KICKR' }], optionalServices: req.optionalServices },
    ])
  })

  it('asks again by service alone when the browser rejects the name filter', async () => {
    const { device } = fakeDevice()
    const requestDevice = vi.fn().mockRejectedValueOnce(new TypeError('namePrefix is not supported')).mockResolvedValueOnce(device)
    const p = await new WebBluetoothTransport(bridge, navWith({ requestDevice })).acquire(req)
    expect(p.name).toBe('KICKR CORE 1234')
    expect(requestDevice.mock.calls[1]).toEqual([{ filters: [{ services: [FTMS] }, { services: [SERVICE.cyclingPower] }], optionalServices: req.optionalServices }])
  })

  it('passes a cancelled chooser on as cancelled, without asking again', async () => {
    const requestDevice = vi.fn(async () => Promise.reject(Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' })))
    await expect(new WebBluetoothTransport(bridge, navWith({ requestDevice })).acquire(req)).rejects.toMatchObject({ code: 'cancelled' })
    expect(requestDevice).toHaveBeenCalledTimes(1)
  })
})

describe('WebGattSession', () => {
  it('lists services and characteristics where the browser can', async () => {
    const { session, server } = await sessionFor()
    expect(await session.services()).toEqual([FTMS, SERVICE.deviceInformation])
    expect(await session.characteristics(FTMS)).toEqual([CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint, CHAR.fitnessMachineFeature])
    expect(server.getPrimaryServices).toHaveBeenCalled()
    expect(describeWebBluetooth(navWith({ requestDevice: vi.fn(), getAvailability: vi.fn(), getDevices: vi.fn() }))).toBe('requestDevice, getAvailability, getDevices')
  })

  it('probes known services and characteristics one by one when the browser has no list calls', async () => {
    const { session } = await sessionFor({ noLists: true })
    // the chooser's services and the optional ones, in that order, only those the device has
    expect(await session.services()).toEqual([FTMS, SERVICE.deviceInformation])
    expect(await session.characteristics(FTMS)).toEqual([CHAR.fitnessMachineFeature, CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint])
    expect(await session.characteristics(SERVICE.deviceInformation)).toEqual([CHAR.modelNumber])
    expect(describeWebBluetooth(navWith({ requestDevice: vi.fn() }))).toContain('fallbacks: probe-characteristics, probe-services')
  })

  it('never probes because a list call failed: a transient GATT error fails the call', async () => {
    const { session, server } = await sessionFor({ listsThrow: gattFailed() })
    await expect(session.services()).rejects.toMatchObject({ code: 'gatt' })
    await expect(session.characteristics(FTMS)).rejects.toMatchObject({ code: 'gatt' })
    expect(server.getPrimaryService).toHaveBeenCalledTimes(1) // characteristics' own service lookup, no probing
    expect(describeWebBluetooth(navWith({ requestDevice: vi.fn() }))).not.toContain('fallbacks')
  })

  it('Chrome: a failed service list fails the connection rather than handing a KICKR to the Wahoo driver', async () => {
    const { session, server } = await sessionFor({ tables: KICKR }, trainerReq)
    ;(server.getPrimaryServices as Mock).mockRejectedValueOnce(gattFailed())
    const queued = queuedSession(session)
    await expect(defaultDriverFactory(queued, 'trainer')).rejects.toMatchObject({ code: 'gatt' })
    expect(server.getPrimaryService).not.toHaveBeenCalled() // no probe, so no second failure to lose FTMS to
    // connecting again: FTMS, never Wahoo's control alongside it
    expect(drivers(await defaultDriverFactory(queued, 'trainer'))).toEqual(['ftms'])
  })

  it('a probe takes only not-found and not-allowed as absent', async () => {
    const { session, server } = await sessionFor({ noLists: true, tables: KICKR }, trainerReq)
    const lookUp = server.getPrimaryService as Mock
    const real = lookUp.getMockImplementation()!
    // FTMS answers with a GATT failure once; a service the browser won't let the page have is just absent
    lookUp.mockImplementationOnce(async () => Promise.reject(gattFailed()))
    await expect(session.services()).rejects.toMatchObject({ code: 'gatt' })
    lookUp.mockImplementation(async (u: string) => (u === SERVICE.heartRate ? Promise.reject(browserError('SecurityError')) : real(u)))
    // the failed probe wasn't kept: the next call asks again and finds FTMS
    expect(await session.services()).toEqual([FTMS, SERVICE.cyclingPower])
    expect(drivers(await defaultDriverFactory(queuedSession(session), 'trainer'))).toEqual(['ftms'])
  })

  it('never probes over a dropped link', async () => {
    const { session, server } = await sessionFor()
    ;(server.getPrimaryServices as Mock).mockRejectedValueOnce(browserError('NetworkError', 'gone'))
    await expect(session.services()).rejects.toMatchObject({ code: 'disconnected' })
    expect(server.getPrimaryService).not.toHaveBeenCalled()
  })

  it('counts any error from a server that is no longer connected as a disconnect', async () => {
    const { session, server } = await sessionFor()
    ;(server.getPrimaryServices as Mock).mockImplementationOnce(async () => {
      server.connected = false
      throw browserError('InvalidStateError', 'GATT Server is disconnected.')
    })
    await expect(session.services()).rejects.toMatchObject({ code: 'disconnected' })
  })

  it('an iPhone browser: a link that drops mid-probe rejects as a disconnect, never a short list', async () => {
    const { session, server } = await sessionFor({ noLists: true, tables: KICKR }, trainerReq)
    const lookUp = server.getPrimaryService as Mock
    const real = lookUp.getMockImplementation()!
    let n = 0
    lookUp.mockImplementation(async (u: string) => {
      if (++n < 2) return real(u)
      server.connected = false
      throw browserError('InvalidStateError', 'GATT Server is disconnected.')
    })
    await expect(session.services()).rejects.toMatchObject({ code: 'disconnected' })
    expect(lookUp).toHaveBeenCalledTimes(2) // nothing asked after the drop
  })

  it('stops probing as soon as the server says the link is gone', async () => {
    const { session, server } = await sessionFor({ noLists: true, tables: KICKR }, trainerReq)
    const lookUp = server.getPrimaryService as Mock
    const real = lookUp.getMockImplementation()!
    lookUp.mockImplementationOnce(async (u: string) => {
      const found = await real(u)
      server.connected = false // dropped right after an answer
      return found
    })
    await expect(session.services()).rejects.toMatchObject({ code: 'disconnected' })
    expect(lookUp).toHaveBeenCalledTimes(1)
  })

  it('probes once a session: the battery poll asking again costs no GATT operations', async () => {
    const { session, server } = await sessionFor({ noLists: true })
    const lookUp = server.getPrimaryService as Mock
    await session.services()
    const first = lookUp.mock.calls.length
    expect(first).toBeGreaterThan(2)
    expect(await session.services()).toEqual([FTMS, SERVICE.deviceInformation])
    expect(lookUp).toHaveBeenCalledTimes(first)
    await session.characteristics(FTMS)
    const getChar = (await (lookUp.mock.results[0]!.value as Promise<{ getCharacteristic: Mock }>)).getCharacteristic
    const charCalls = getChar.mock.calls.length
    expect(await session.characteristics(FTMS)).toEqual([CHAR.fitnessMachineFeature, CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint])
    expect(getChar).toHaveBeenCalledTimes(charCalls)
  })

  it('a slow probe starts no lookup past its deadline, so the next operation waits for the last one', async () => {
    const log: string[] = []
    // every lookup takes 4 s: the whole list would take far longer than the queue waits
    const { session } = await sessionFor({ noLists: true, tables: KICKR, delayMs: 4000, log }, trainerReq)
    vi.useFakeTimers()
    const queued = queuedSession(session, new GattQueue())
    const services = queued.services().catch((e: unknown) => e)
    const read = queued.read(FTMS, CHAR.fitnessMachineFeature).then(
      () => log.push('read done'),
      (e: unknown) => log.push(`read failed: ${String(e)}`),
    )
    await vi.advanceTimersByTimeAsync(2 * HANDSHAKE_TIMEOUT_MS)
    const err = await services
    await read
    expect(err).toMatchObject({ code: 'timeout', message: expect.stringContaining('Probing') })
    // no lookup starts once the deadline is up
    const starts = log.filter((l) => l.startsWith('start')).length
    expect(starts * 4000).toBeLessThanOrEqual(PROBE_DEADLINE_MS + 4000)
    // the read comes after the last lookup has finished, one operation at a time
    const lastEnd = log.map((l) => l.startsWith('end')).lastIndexOf(true)
    expect(log.indexOf(`read ${CHAR.fitnessMachineFeature.slice(4, 8)}`)).toBeGreaterThan(lastEnd)
    expect(log.at(-1)).toBe('read done')
  })

  it('times a characteristics probe from the call, its service lookup included', async () => {
    const log: string[] = []
    // services list, characteristics don't; the service lookup takes 6 s and each characteristic 4 s
    const { session } = await sessionFor({ noCharLists: true, tables: KICKR, delayMs: 6000, charDelayMs: 4000, log }, trainerReq)
    vi.useFakeTimers()
    const t0 = Date.now()
    const queued = queuedSession(session, new GattQueue())
    const chars = queued.characteristics(FTMS).catch((e: unknown) => e)
    const read = queued.read(FTMS, CHAR.fitnessMachineFeature).then(() => log.push('read done'))
    await vi.advanceTimersByTimeAsync(2 * HANDSHAKE_TIMEOUT_MS)
    expect(await chars).toMatchObject({ code: 'timeout', message: expect.stringContaining('Probing') })
    await read
    // no characteristic lookup starts once PROBE_DEADLINE_MS from the call is up, nor at the queue's timeout
    const times = log.filter((l) => l.startsWith('char start')).map((l) => Number(l.split(' at ')[1]) - t0)
    expect(times.length).toBeGreaterThan(0)
    expect(Math.max(...times)).toBeLessThan(PROBE_DEADLINE_MS)
    // the read starts only after the last lookup ended
    const lastEnd = log.map((l) => l.startsWith('char end')).lastIndexOf(true)
    expect(log.indexOf(`read ${CHAR.fitnessMachineFeature.slice(4, 8)}`)).toBeGreaterThan(lastEnd)
  })

  it('two calls at once share one probe', async () => {
    const { session, server } = await sessionFor({ noLists: true })
    const [a, b] = await Promise.all([session.services(), session.services()])
    expect(a).toEqual([FTMS, SERVICE.deviceInformation])
    expect(b).toEqual(a)
    expect(server.getPrimaryService).toHaveBeenCalledTimes(req.filterServices.length + req.optionalServices.length)
  })

  it('a failed characteristics probe is forgotten, and the next call asks again', async () => {
    const { session, server } = await sessionFor({ noLists: true })
    await session.services()
    const svc = await ((server.getPrimaryService as Mock).mock.results[0]!.value as Promise<{ getCharacteristic: Mock }>)
    svc.getCharacteristic.mockImplementationOnce(async () => Promise.reject(gattFailed()))
    await expect(session.characteristics(FTMS)).rejects.toMatchObject({ code: 'gatt' })
    expect(await session.characteristics(FTMS)).toEqual([CHAR.fitnessMachineFeature, CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint])
  })

  it('writes with and without a response where the browser has both', async () => {
    const { session, writes } = await sessionFor()
    await session.write(FTMS, CHAR.fitnessMachineControlPoint, new Uint8Array([0x00]))
    await session.write(FTMS, CHAR.fitnessMachineControlPoint, new Uint8Array([0x05, 0xc8, 0x00]), { withResponse: false })
    expect(writes).toEqual([
      { kind: 'withResponse', bytes: [0x00] },
      { kind: 'withoutResponse', bytes: [0x05, 0xc8, 0x00] },
    ])
  })

  it('falls back to writeValue where the browser has only that', async () => {
    const { session, writes } = await sessionFor({ oldWrites: true })
    await session.write(FTMS, CHAR.fitnessMachineControlPoint, new Uint8Array([0x00]))
    await session.write(FTMS, CHAR.fitnessMachineControlPoint, new Uint8Array([0x07]), { withResponse: false })
    expect(writes).toEqual([
      { kind: 'writeValue', bytes: [0x00] },
      { kind: 'writeValue', bytes: [0x07] },
    ])
    expect(describeWebBluetooth(navWith({ requestDevice: vi.fn() }))).toContain('write-value')
  })
})
