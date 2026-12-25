// A KICKR's own tilt control, for the KICKR CLIMB paired with it. In Road and
// Slope the KICKR passes the grade on to the CLIMB by itself; in ERG it's sent
// only watts, and the CLIMB stays put, so there the tilt is sent here. Nothing
// is asked or sent until `open` (a rider who says they have a CLIMB), so any
// other KICKR is left exactly as it was.
import { encodeTiltLimitsQuery, encodeTiltLockQuery, encodeTiltTarget, parseTiltMessage } from '../../ble/codecs'
import { toHex, type GattSession } from '../../ble/transport'
import { CHAR, SERVICE } from '../../ble/uuids'
import type { ClimbTilt, ClimbTiltState, DriverContext } from '../driver'
import type { CommandResult } from '../types'

/** Turned down this often with the bike never moving, it isn't asked again. */
const REFUSED_AFTER = 3
/** A CLIMB goes from −10 to 20 %, a KICKR BIKE from −15: limits past this were misread. */
const MOST_PCT = 25

/** Some KICKR COREs keep it under User Data rather than its own service. */
const HOMES = [SERVICE.wahooTilt, SERVICE.userData]

export class WahooTilt implements ClimbTilt {
  private service: string | null = null
  private opened: Promise<void> | null = null
  private unsub: (() => Promise<void>) | null = null
  private closed = false
  private refusals = 0
  private moved = false
  private known: ClimbTiltState = { status: 'closed', limits: null, locked: null }

  constructor(
    private readonly session: GattSession,
    private readonly ctx: DriverContext,
  ) {}

  get state(): ClimbTiltState {
    return this.known
  }

  /** Finds it, listens, and asks how far it goes. Never throws: a KICKR without it is 'none'. */
  open(): Promise<void> {
    this.opened ??= this.find().catch(() => {
      if (this.known.status !== 'ready') this.set({ status: 'none' })
    })
    return this.opened
  }

  private async find(): Promise<void> {
    this.set({ status: 'opening' })
    const services = await this.session.services()
    for (const s of HOMES) {
      if (!services.includes(s)) continue
      const chars = await this.session.characteristics(s).catch(() => [] as string[])
      if (chars.includes(CHAR.wahooTilt)) {
        this.service = s
        break
      }
    }
    if (!this.service || this.closed) return this.set({ status: 'none' })
    const unsub = await this.session.subscribe(this.service, CHAR.wahooTilt, (dv) => this.heard(dv))
    if (this.closed) return void unsub().catch(() => undefined)
    this.unsub = unsub
    await this.write(encodeTiltLockQuery())
    await this.write(encodeTiltLimitsQuery())
  }

  close(): void {
    this.closed = true
    void this.unsub?.().catch(() => undefined)
    this.unsub = null
    this.set({ status: 'closed' })
  }

  async setTilt(pct: number): Promise<CommandResult> {
    const { status, limits } = this.known
    if (this.closed) return 'disconnected'
    if (status !== 'ready' || !limits || !Number.isFinite(pct)) return 'unsupported'
    try {
      await this.write(encodeTiltTarget(Math.max(limits.min, Math.min(limits.max, pct))))
      return 'ok'
    } catch {
      return 'timeout'
    }
  }

  private heard(dv: DataView): void {
    this.ctx.capture({ dir: 'rx', service: this.service!, characteristic: CHAR.wahooTilt, hex: toHex(dv) })
    const m = parseTiltMessage(dv)
    if (!m || this.closed) return
    if (m.kind === 'locked') this.set({ locked: m.locked })
    else if (m.kind === 'tilt') this.moved = true
    else if (m.kind === 'limits') {
      // level has to be in reach, or it isn't a tilt
      if (m.min <= 0 && m.max > 0 && m.min >= -MOST_PCT && m.max <= MOST_PCT) this.set({ status: 'ready', limits: { min: m.min, max: m.max } })
      else this.set({ status: 'none' })
    } else if (m.ok) this.refusals = 0
    else if (++this.refusals >= REFUSED_AFTER && !this.moved) this.set({ status: 'refused' })
  }

  private set(patch: Partial<ClimbTiltState>): void {
    this.known = { ...this.known, ...patch }
  }

  private async write(bytes: Uint8Array): Promise<void> {
    this.ctx.capture({ dir: 'tx', service: this.service!, characteristic: CHAR.wahooTilt, hex: toHex(bytes) })
    await this.session.write(this.service!, CHAR.wahooTilt, bytes, { withResponse: false })
  }
}
