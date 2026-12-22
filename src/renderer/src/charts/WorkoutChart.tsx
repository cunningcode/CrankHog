import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { HR_ZONE_NAMES, hrZoneNow } from '@core/metrics/hr-zones5'
import { hrZoneVar, POWER_ZONE_EDGES, POWER_ZONE_SHORT, zoneIndexForFraction, zoneVar } from '../ui/zones'
import { formatDuration } from '../ui/format'

/** One drawable step of a workout profile (from a compiled timeline). */
export interface ProfileBlock {
  startS: number
  endS: number
  /** Target as a fraction of FTP at start/end (equal for steady blocks). null = free ride / max effort. */
  from: number | null
  to: number | null
  kind: string
  label?: string
}

export interface WorkoutChartProps {
  blocks: ProfileBlock[]
  durationS: number
  ftpW: number
  /** Actual power per second of workout time (null = missing). */
  actual?: ArrayLike<number | null>
  /**
   * Heart rate per second of workout time (null = missing), drawn over the workout as a line in its zones' colours, on
   * a scale of its own (Ray, December 2026): the full chart gives the scale on the right, ticked where Zones 2 to 5
   * start; the compact one has no room for it, and hovering gives the number.
   */
  hr?: ArrayLike<number | null>
  /** Where the rider's five heart-rate zones start, bpm: the line's colours and the scale's ticks (red without). */
  hrBottoms?: readonly number[] | null
  cursorS?: number | null
  height?: number
  /** A slim strip (the full-window view's cockpit): the blocks get the height, the labels shrink or go. */
  compact?: boolean
  selected?: number | null
  onSelect?: (index: number) => void
  /** Accessible title. */
  title: string
}

const FULL_PAD = { top: 12, right: 12, bottom: 22, left: 40 }
/** Room on the right of the full chart for the heart-rate scale. */
const HR_SCALE_W = 40
/**
 * The heart-rate scale, bpm, bottom to top: riding heart rates sit in the chart's upper half, mostly over the target
 * blocks and clear of the power line. The compact strip, a few dozen pixels high, spreads them wider.
 */
const HR_SCALE = { full: [40, 200], compact: [60, 195] } as const
/** For a strip a few dozen pixels high: no %-of-FTP labels down the side, small time labels under it. */
const COMPACT_PAD = { top: 3, right: 4, bottom: 11, left: 4 }
const FREE_FRAC = 0.6
const MAX_FRAC = 1.5
const ROUND = 4

/**
 * Workout profile: zone-coloured target blocks (height = % FTP, colour = zone,
 * both labelled on hover), the FTP reference line, and the actual power line
 * on the same watts axis. SVG so it's crisp, themeable and hoverable.
 */
export function WorkoutChart({ blocks, durationS, ftpW, actual, hr, hrBottoms, cursorS, height = 180, selected, onSelect, title, compact = false }: WorkoutChartProps) {
  const hasHr = useMemo(() => {
    if (!hr) return false
    for (let i = 0; i < hr.length; i++) if (validBpm(hr[i])) return true
    return false
  }, [hr])
  const PAD = compact ? COMPACT_PAD : hasHr ? { ...FULL_PAD, right: HR_SCALE_W } : FULL_PAD
  const ref = useRef<SVGSVGElement>(null)
  const [width, setWidth] = useState(900)
  const [hover, setHover] = useState<{ x: number; s: number } | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(200, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const maxFrac = useMemo(() => {
    let m = 1.2
    for (const b of blocks) m = Math.max(m, b.from ?? (b.kind === 'maxeffort' ? MAX_FRAC : FREE_FRAC), b.to ?? 0)
    if (actual) for (let i = 0; i < actual.length; i++) {
      const v = actual[i]
      if (v !== null && v !== undefined) m = Math.max(m, v / ftpW)
    }
    return Math.min(2.6, m * 1.08)
  }, [blocks, actual, ftpW])

  // what's drawn below is kept by innerW, not width: the heart-rate scale narrows it when the strap comes in mid-ride
  const innerW = width - PAD.left - PAD.right
  const innerH = height - PAD.top - PAD.bottom
  const x = (s: number) => PAD.left + (durationS > 0 ? (s / durationS) * innerW : 0)
  const y = (frac: number) => PAD.top + innerH - (frac / maxFrac) * innerH
  const baseY = y(0)

  const shapes = useMemo(() => {
    const out: { d: string; zone: number; index: number }[] = []
    blocks.forEach((b, index) => {
      const x0 = x(b.startS) + 1
      const x1 = Math.max(x0 + 0.5, x(b.endS) - 1)
      if (b.from === null || b.to === null) {
        const f = b.kind === 'maxeffort' ? MAX_FRAC : FREE_FRAC
        out.push({ d: roundedTop(x0, x1, y(f), baseY), zone: b.kind === 'maxeffort' ? 6 : -1, index })
        return
      }
      if (b.from === b.to) {
        out.push({ d: roundedTop(x0, x1, y(b.from), baseY), zone: zoneIndexForFraction(b.from), index })
        return
      }
      // Ramp: split at zone boundaries so each piece is one solid zone colour.
      const cuts = [0, 1]
      for (const e of POWER_ZONE_EDGES) {
        if (!Number.isFinite(e)) continue
        const t = (e - b.from) / (b.to - b.from)
        if (t > 0 && t < 1) cuts.push(t)
      }
      cuts.sort((a, c) => a - c)
      for (let i = 0; i < cuts.length - 1; i++) {
        const t0 = cuts[i]!
        const t1 = cuts[i + 1]!
        const f0 = b.from + (b.to - b.from) * t0
        const f1 = b.from + (b.to - b.from) * t1
        const px0 = x0 + (x1 - x0) * t0
        const px1 = x0 + (x1 - x0) * t1
        out.push({ d: `M${px0},${baseY} L${px0},${y(f0)} L${px1},${y(f1)} L${px1},${baseY} Z`, zone: zoneIndexForFraction((f0 + f1) / 2), index })
      }
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, innerW, height, maxFrac, durationS, compact])

  const actualPath = useMemo(() => {
    if (!actual || actual.length === 0) return ''
    let d = ''
    let pen = false
    for (let i = 0; i < actual.length; i++) {
      const v = actual[i]
      if (v === null || v === undefined) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${x(i + 0.5).toFixed(1)},${y(v / ftpW).toFixed(1)}`
      pen = true
    }
    return d
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actual, actual?.length, innerW, height, maxFrac, durationS, ftpW, compact])

  const [hrLo, hrHi] = compact ? HR_SCALE.compact : HR_SCALE.full
  const yHr = (bpm: number) => PAD.top + innerH - ((Math.max(hrLo, Math.min(hrHi, bpm)) - hrLo) / (hrHi - hrLo)) * innerH

  // heart rate as runs of one zone each (a reading every few seconds at this width), broken where it's missing
  const hrRuns = useMemo(() => {
    if (!hr || !hasHr) return { all: '', runs: [] as { d: string; zone: number | null }[] }
    const step = Math.max(1, Math.round(durationS / Math.max(1, innerW) / 1.5))
    const runs: { d: string; zone: number | null }[] = []
    let all = ''
    let run = ''
    let runZone: number | null = null
    let last: string | null = null
    for (let i = 0; i < hr.length; i += step) {
      const v = hr[i]
      if (!validBpm(v)) {
        if (run) runs.push({ d: run, zone: runZone })
        run = ''
        last = null
        continue
      }
      const pt = `${x(i + 0.5).toFixed(1)},${yHr(v).toFixed(1)}`
      const zone = hrZoneNow(v, hrBottoms)
      all += `${last ? 'L' : 'M'}${pt}`
      if (!run) {
        run = `M${pt}`
        runZone = zone
      } else if (zone !== runZone) {
        // a new zone starts where the last one ended, so the line has no gap
        runs.push({ d: `${run}L${pt}`, zone: runZone })
        run = `M${last}L${pt}`
        runZone = zone
      } else run += `L${pt}`
      last = pt
    }
    if (run) runs.push({ d: run, zone: runZone })
    return { all, runs }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hr, hr?.length, hasHr, hrBottoms, innerW, height, durationS, compact])
  const hrScale = useMemo(() => {
    const b = hrBottoms && hrBottoms.length === 5 ? hrBottoms : null
    return b ? b.slice(1).map((bpm, i) => ({ bpm, zone: i + 1 })) : []
  }, [hrBottoms])

  const ticks = useMemo(() => timeTicks(durationS), [durationS])
  const blockAt = (s: number) => blocks.findIndex((b) => s >= b.startS && s < b.endS)

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - rect.left
    const s = Math.max(0, Math.min(durationS, ((px - PAD.left) / innerW) * durationS))
    setHover({ x: x(s), s })
  }

  const hb = hover ? blocks[blockAt(hover.s)] : undefined
  const hFrac = hb && hb.from !== null && hb.to !== null ? hb.from + (hb.to - hb.from) * ((hover!.s - hb.startS) / Math.max(1, hb.endS - hb.startS)) : null
  const hActual = hover && actual ? actual[Math.floor(hover.s)] : undefined
  const hHr = hover && hr && hasHr ? hr[Math.floor(hover.s)] : undefined
  const hHrZone = validBpm(hHr) ? hrZoneNow(hHr, hrBottoms) : null

  return (
    <div className="relative w-full select-none" style={{ height }}>
      <svg
        ref={ref}
        role="img"
        aria-label={title}
        width="100%"
        height={height}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={() => {
          if (hover && onSelect) {
            const i = blockAt(hover.s)
            if (i >= 0) onSelect(i)
          }
        }}
        className={onSelect ? 'cursor-pointer' : undefined}
      >
        {/* recessive hairline grid at 50 / 100 / 150 % FTP */}
        {[0.5, 1, 1.5].filter((f) => f < maxFrac).map((f) => (
          <g key={f}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(f)} y2={y(f)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(f) + 3} textAnchor="end" fontSize={10} fill="var(--color-ink-faint)" display={compact ? 'none' : undefined}>
              {f === 1 ? 'FTP' : `${Math.round(f * 100)}%`}
            </text>
          </g>
        ))}
        {shapes.map((sh, i) => (
          <path
            key={i}
            d={sh.d}
            fill={sh.zone < 0 ? 'var(--color-panel-3)' : zoneVar(sh.zone)}
            opacity={selected !== null && selected !== undefined && selected !== sh.index ? 0.45 : 0.92}
          />
        ))}
        {selected !== null && selected !== undefined && blocks[selected] && (
          <rect x={x(blocks[selected].startS)} y={PAD.top} width={Math.max(1, x(blocks[selected].endS) - x(blocks[selected].startS))} height={innerH} fill="none" stroke="var(--color-accent)" strokeWidth={1.5} rx={4} />
        )}
        {actualPath && (
          <>
            <path d={actualPath} fill="none" stroke="var(--color-panel)" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
            <path d={actualPath} fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" data-testid="actual-power-line" />
          </>
        )}
        {hrRuns.all && (
          <g data-testid="actual-hr-line">
            <path d={hrRuns.all} fill="none" stroke="var(--color-panel)" strokeWidth={compact ? 4.5 : 5.5} strokeLinejoin="round" strokeLinecap="round" />
            {hrRuns.runs.map((r, i) => (
              <path
                key={i}
                d={r.d}
                fill="none"
                stroke={r.zone === null ? 'var(--color-hr)' : hrZoneVar(r.zone)}
                strokeWidth={compact ? 1.75 : 2.25}
                strokeLinejoin="round"
                strokeLinecap="round"
                data-zone={r.zone === null ? undefined : r.zone + 1}
              />
            ))}
          </g>
        )}
        {hasHr && !compact && (
          // the heart-rate scale: where Zones 2 to 5 start, in their colours
          <g data-testid="hr-scale">
            <text x={width - PAD.right + 6} y={PAD.top + 2} fontSize={9.5} fill="var(--color-ink-faint)">
              bpm
            </text>
            {hrScale.map((t) => (
              <g key={t.zone}>
                <line x1={width - PAD.right + 1} x2={width - PAD.right + 5} y1={yHr(t.bpm)} y2={yHr(t.bpm)} stroke={hrZoneVar(t.zone)} strokeWidth={2} />
                <text x={width - PAD.right + 7} y={yHr(t.bpm) + 3.5} fontSize={10} fill="var(--color-ink-faint)">
                  {t.bpm}
                </text>
              </g>
            ))}
          </g>
        )}
        <line x1={PAD.left} x2={width - PAD.right} y1={baseY} y2={baseY} stroke="var(--color-line-strong)" strokeWidth={1} />
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={height - (compact ? 1 : 6)} textAnchor="middle" fontSize={compact ? 8 : 10} fill="var(--color-ink-faint)">
            {formatDuration(t)}
          </text>
        ))}
        {cursorS !== null && cursorS !== undefined && (
          <line x1={x(cursorS)} x2={x(cursorS)} y1={PAD.top} y2={baseY} stroke="var(--color-accent)" strokeWidth={2} data-testid="workout-cursor" />
        )}
        {hover && <line x1={hover.x} x2={hover.x} y1={PAD.top} y2={baseY} stroke="var(--color-ink-dim)" strokeWidth={1} />}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg border border-line-strong bg-panel-2/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: Math.min(Math.max(hover.x + 10, 0), width - 170) }}
        >
          <div className="text-ink-faint">{formatDuration(hover.s)}{hb?.label ? ` · ${hb.label}` : ''}</div>
          {hFrac !== null ? (
            <div className="mt-1 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: zoneVar(zoneIndexForFraction(hFrac)) }} />
              <span className="tabular font-semibold text-ink">{Math.round(hFrac * ftpW)} W</span>
              <span className="text-ink-dim">
                {Math.round(hFrac * 100)}% · {POWER_ZONE_SHORT[zoneIndexForFraction(hFrac)]}
              </span>
            </div>
          ) : (
            hb && <div className="mt-1 text-ink-dim">{hb.kind === 'maxeffort' ? 'All-out, ERG off' : 'Free ride, ERG off'}</div>
          )}
          {hActual !== undefined && (
            <div className="mt-1 flex items-center gap-2">
              <span className="h-0.5 w-3 rounded bg-ink" />
              <span className="tabular font-semibold text-ink">{hActual === null ? '—' : `${Math.round(hActual)} W`}</span>
              <span className="text-ink-dim">actual</span>
            </div>
          )}
          {hHr !== undefined && (
            <div className="mt-1 flex items-center gap-2">
              <span className="h-[3px] w-3 rounded" style={{ background: hHrZone === null ? 'var(--color-hr)' : hrZoneVar(hHrZone) }} />
              <span className="tabular font-semibold text-ink">{validBpm(hHr) ? `${Math.round(hHr)} bpm` : '—'}</span>
              {hHrZone !== null && (
                <span className="text-ink-dim">
                  Z{hHrZone + 1} {HR_ZONE_NAMES[hHrZone]}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** A heart rate worth drawing: a number over 0 (a strap that lost contact sends 0). */
function validBpm(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}

function roundedTop(x0: number, x1: number, top: number, base: number): string {
  const r = Math.min(ROUND, (x1 - x0) / 2, Math.max(0, base - top))
  return `M${x0},${base} L${x0},${top + r} Q${x0},${top} ${x0 + r},${top} L${x1 - r},${top} Q${x1},${top} ${x1},${top + r} L${x1},${base} Z`
}

function timeTicks(durationS: number): number[] {
  if (durationS <= 0) return []
  const steps = [60, 120, 300, 600, 900, 1200, 1800, 3600]
  const step = steps.find((s) => durationS / s <= 8) ?? 3600
  const out: number[] = []
  for (let t = 0; t <= durationS; t += step) out.push(t)
  return out
}
