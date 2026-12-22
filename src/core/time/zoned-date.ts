// A Date whose local time is a named zone's, wherever it runs. CrankHog works
// out the rider's days with Date's local getters ("today", the week a ride is
// in), which on a device is the rider's own clock. On CrankHog's server, where
// Claude's calls run for riders not at their computer (mcp/hosted.ts), local
// time is UTC, so an evening in Boston would already be tomorrow. The server's
// build is handed this class in place of Date. Everything UTC is Date's own.

type Fields = [year: number, month: number, day: number, hour: number, minute: number, second: number, ms: number]

const QUARTER_MS = 15 * 60_000

/** Whether `zone` is a time zone this runtime knows ("America/New_York"). */
export function isZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** How far `zone` is ahead of UTC at an instant, in ms. Every zone's changes fall on a quarter hour, so one look serves it. */
function offsets(zone: string): (ms: number) => number {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' })
  const kept = new Map<number, number>()
  return (ms) => {
    const quarter = Math.floor(ms / QUARTER_MS)
    const hit = kept.get(quarter)
    if (hit !== undefined) return hit
    const p: Record<string, string> = {}
    for (const { type, value } of format.formatToParts(quarter * QUARTER_MS)) p[type] = value
    const year = p.era === 'BC' ? 1 - Number(p.year) : Number(p.year)
    const local = new Date(0)
    local.setUTCFullYear(year, Number(p.month) - 1, Number(p.day))
    local.setUTCHours(Number(p.hour), Number(p.minute), Number(p.second))
    const offset = local.getTime() - quarter * QUARTER_MS
    kept.set(quarter, offset)
    return offset
  }
}

/** "2026-12-21T06:00", "2026-12-21T06:00:00.5": a time with no zone, which Date reads as local. A date alone is UTC. */
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?$/

export function zonedDate(zone: string): DateConstructor {
  const offsetAt = offsets(zone)

  /** A local time in the zone as an instant: in the hour a clock change skips, as far past it; in one it repeats, the first. */
  const toUtc = ([y, mo, d, h, mi, s, ms]: Fields): number => {
    const wall = new Date(0)
    wall.setUTCFullYear(y, mo, d)
    wall.setUTCHours(h, mi, s, ms)
    const t = wall.getTime()
    if (Number.isNaN(t)) return NaN
    const before = offsetAt(t - 86_400_000)
    const after = offsetAt(t + 86_400_000)
    const first = t - before
    if (offsetAt(first) === before) return first
    const second = t - after
    return offsetAt(second) === after ? second : first
  }

  const parse = (text: string): number => {
    const m = LOCAL.exec(text)
    if (!m) return Date.parse(text)
    return toUtc([Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0), Number((m[7] ?? '0').padEnd(3, '0'))])
  }

  const instant = (a: unknown[]): number => {
    if (a.length === 0) return Date.now()
    if (a.length === 1) {
      const v = a[0]
      if (typeof v === 'string') return parse(v)
      return v instanceof Date ? v.getTime() : new Date(v as number).getTime()
    }
    const n = a.map(Number)
    const year = n[0]! >= 0 && n[0]! <= 99 ? 1900 + Math.trunc(n[0]!) : n[0]!
    return toUtc([year, n[1]!, n[2] ?? 1, n[3] ?? 0, n[4] ?? 0, n[5] ?? 0, n[6] ?? 0])
  }

  class ZonedDate extends Date {
    constructor(...a: unknown[]) {
      super(instant(a))
    }

    static override parse(text: string): number {
      return parse(text)
    }

    /** The zone's clock, as a Date whose UTC getters read it. */
    private wall(): Date {
      const t = this.getTime()
      return new Date(Number.isNaN(t) ? NaN : t + offsetAt(t))
    }

    private change(at: number, values: number[]): number {
      const w = this.wall()
      const f: Fields = [w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds(), w.getUTCMilliseconds()]
      values.forEach((v, i) => {
        if (v !== undefined) f[at + i] = Number(v)
      })
      return this.setTime(toUtc(f))
    }

    override getFullYear() { return this.wall().getUTCFullYear() }
    override getMonth() { return this.wall().getUTCMonth() }
    override getDate() { return this.wall().getUTCDate() }
    override getDay() { return this.wall().getUTCDay() }
    override getHours() { return this.wall().getUTCHours() }
    override getMinutes() { return this.wall().getUTCMinutes() }
    override getSeconds() { return this.wall().getUTCSeconds() }
    override getTimezoneOffset() { return 0 - offsetAt(this.getTime()) / 60_000 }
    override setFullYear(...v: number[]) { return this.change(0, v) }
    override setMonth(...v: number[]) { return this.change(1, v) }
    override setDate(...v: number[]) { return this.change(2, v) }
    override setHours(...v: number[]) { return this.change(3, v) }
    override setMinutes(...v: number[]) { return this.change(4, v) }
    override setSeconds(...v: number[]) { return this.change(5, v) }
    override setMilliseconds(...v: number[]) { return this.change(6, v) }
    override toLocaleString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleString(l, { timeZone: zone, ...o }) }
    override toLocaleDateString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleDateString(l, { timeZone: zone, ...o }) }
    override toLocaleTimeString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleTimeString(l, { timeZone: zone, ...o }) }
  }
  return ZonedDate as unknown as DateConstructor
}

/** Intl, with formats in `zone` unless they name another. */
export function zonedIntl(zone: string): typeof Intl {
  const Real = Intl.DateTimeFormat
  const DateTimeFormat = new Proxy(Real, {
    construct: (_t, [l, o]: [Intl.LocalesArgument?, Intl.DateTimeFormatOptions?]) => new Real(l, { timeZone: zone, ...o }),
    apply: (_t, _this, [l, o]: [Intl.LocalesArgument?, Intl.DateTimeFormatOptions?]) => new Real(l, { timeZone: zone, ...o }),
  })
  return new Proxy(Intl, { get: (t, k) => (k === 'DateTimeFormat' ? DateTimeFormat : Reflect.get(t, k)) })
}
