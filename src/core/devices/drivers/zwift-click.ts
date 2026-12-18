// Zwift Click shifter (v1 puck or one v2 pod). It controls nothing: it says
// "the rider pressed +" or "−", and the ride decides what that means
// (runtime/shifter.ts). The protocol is in ble/codecs/zwift-click.ts.
import { encodeZwiftHandshake, isZwiftRideOn, parseZwiftFrame, shiftFor, type ShiftDirection, type ZwiftButton } from '../../ble/codecs'
import { toHex, type GattSession } from '../../ble/transport'
import { CHAR, SERVICE } from '../../ble/uuids'
import type { DriverContext, ShifterDriver, ShifterPress } from '../driver'

export class ZwiftClickDriver implements ShifterDriver {
  readonly kind = 'zwift-click' as const
  readonly role = 'shifter' as const
  private session: GattSession | null = null
  private ctx: DriverContext | null = null
  private unsubs: (() => Promise<void>)[] = []
  private held = new Set<ZwiftButton>()
  private readonly listeners = new Set<(p: ShifterPress) => void>()
  private readonly releaseListeners = new Set<(p: ShifterPress) => void>()
  /** Set once the Click answers the handshake. */
  answered = false
  battery: number | null = null

  /** The service its characteristics live under: the long Zwift one, or FC82 on newer firmware. */
  constructor(private readonly service: string = SERVICE.zwiftRide) {}

  async attach(session: GattSession, ctx: DriverContext): Promise<void> {
    this.session = session
    this.ctx = ctx
    this.held.clear()
    this.answered = false
    const s = this.service
    const chars = await session.characteristics(s)
    if (!chars.includes(CHAR.zwiftAsync) || !chars.includes(CHAR.zwiftSyncRx)) {
      throw new Error(`Zwift Click: unexpected characteristics ${chars.join(', ') || 'none'}`)
    }
    this.unsubs.push(await session.subscribe(s, CHAR.zwiftAsync, (dv) => this.onAsync(dv)))
    try {
      this.unsubs.push(
        await session.subscribe(s, CHAR.zwiftSyncTx, (dv) => {
          ctx.capture({ dir: 'rx', service: s, characteristic: CHAR.zwiftSyncTx, hex: toHex(dv) })
          if (isZwiftRideOn(dv)) this.answered = true
        }),
      )
    } catch (e) {
      // the echo is only a courtesy: the buttons come on Async either way
      ctx.warn(`Zwift Click: no handshake reply channel (${String(e)})`)
    }
    await this.write(encodeZwiftHandshake(true))
  }

  detach(): void {
    for (const u of this.unsubs) void u().catch(() => undefined)
    this.unsubs = []
    this.session = null
    this.held.clear()
  }

  onPress(listener: (p: ShifterPress) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onRelease(listener: (p: ShifterPress) => void): () => void {
    this.releaseListeners.add(listener)
    return () => this.releaseListeners.delete(listener)
  }

  private onAsync(dv: DataView): void {
    const ctx = this.ctx
    ctx?.capture({ dir: 'rx', service: this.service, characteristic: CHAR.zwiftAsync, hex: toHex(dv) })
    const frame = parseZwiftFrame(dv)
    if (!frame) return
    if (frame.kind === 'rideOn') this.answered = true
    else if (frame.kind === 'battery') this.battery = frame.pct
    else if (frame.kind === 'buttons') {
      // the Click repeats a frame several times a press: act on a button going down only
      const now = new Set(frame.pressed)
      for (const b of this.held) {
        if (now.has(b)) continue
        const release: ShifterPress = { button: b, direction: shiftFor(b), t: ctx?.now() ?? 0 }
        for (const l of this.releaseListeners) l(release)
      }
      for (const b of now) {
        if (this.held.has(b)) continue
        const direction: ShiftDirection | null = shiftFor(b)
        const press: ShifterPress = { button: b, direction, t: ctx?.now() ?? 0 }
        for (const l of this.listeners) l(press)
      }
      this.held = now
    }
  }

  private async write(bytes: Uint8Array): Promise<void> {
    const session = this.session
    if (!session) return
    this.ctx?.capture({ dir: 'tx', service: this.service, characteristic: CHAR.zwiftSyncRx, hex: toHex(bytes) })
    try {
      await session.write(this.service, CHAR.zwiftSyncRx, bytes, { withResponse: false })
    } catch {
      await session.write(this.service, CHAR.zwiftSyncRx, bytes, { withResponse: true })
    }
  }
}
