// The admin page's charts: hand-drawn SVG and HTML in the house chart spec (docs/BRAND.md, Data colours). Thin marks
// with rounded data ends on the baseline, a 2px gap between fills, a recessive grid, text in ink tokens, identity from
// the series colours in their checked order (never cycled), a legend for two series or more, and a readout on hover.
import { useState, type ReactNode } from 'react'
import { SERIES } from './series'

const fmt = (v: number) => v.toLocaleString()
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

export function Legend({ items }: { items: readonly { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-dim" aria-label="Legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

const niceMax = (v: number): number => {
  if (v <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(v))
  // halves of these are whole numbers, as the middle tick counts riders or rides
  for (const m of [1, 2, 3, 4, 6, 10]) if (m * p >= v) return m * p
  return 10 * p
}

/**
 * Columns over time (days or weeks), stacked or side by side. `series` name each part; `rows` give a label and a value
 * per series. Hovering a column shows its numbers.
 */
export function Columns({
  rows,
  series,
  stacked = true,
  height = 160,
  ariaLabel,
  tickEvery = 1,
}: {
  rows: readonly { label: string; values: readonly number[] }[]
  series: readonly { label: string; color: string }[]
  stacked?: boolean
  height?: number
  ariaLabel: string
  /** Label every nth column on the axis. */
  tickEvery?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640
  const top = 8
  const bottom = 22
  const total = (r: { values: readonly number[] }) => (stacked ? r.values.reduce((a, b) => a + b, 0) : Math.max(0, ...r.values))
  const max = niceMax(Math.max(1, ...rows.map(total)))
  const ticks = [0, max / 2, max]
  const tickText = (t: number) => (t >= 1000 ? compact.format(t) : Number.isInteger(t) ? String(t) : t.toFixed(1))
  // room for the widest tick, so nothing is cut off at the left
  const left = 12 + 6.5 * Math.max(...ticks.map((t) => tickText(t).length))
  const plotH = height - top - bottom
  const plotW = W - left - 4
  const colW = plotW / Math.max(1, rows.length)
  const gap = Math.min(4, colW * 0.25)
  const y = (v: number) => top + plotH - (v / max) * plotH
  const shown = hover === null ? null : rows[hover]
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - 4} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={left - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--color-ink-faint)">
              {tickText(t)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const x0 = left + i * colW + gap / 2
          const w = colW - gap
          let acc = 0
          const parts = r.values.map((v, s) => {
            if (v <= 0) return null
            if (stacked) {
              const y1 = y(acc + v)
              const y0 = y(acc)
              acc += v
              // a 2px gap between stacked parts; the top part's data end is rounded
              const h = Math.max(0, y0 - y1 - (acc > v ? 2 : 0))
              return <rect key={s} x={x0} y={y1} width={w} height={h} rx={Math.min(2, w / 2)} fill={series[s]!.color} />
            }
            const bw = (w - 2 * (r.values.length - 1)) / r.values.length
            return <rect key={s} x={x0 + s * (bw + 2)} y={y(v)} width={Math.max(1, bw)} height={top + plotH - y(v)} rx={Math.min(2, bw / 2)} fill={series[s]!.color} />
          })
          return (
            <g key={r.label}>
              {hover === i && <rect x={left + i * colW} y={top} width={colW} height={plotH} fill="var(--color-ink)" opacity={0.06} />}
              {parts}
              {i % tickEvery === 0 && (
                <text x={x0 + w / 2} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--color-ink-faint)">
                  {r.label}
                </text>
              )}
              {/* the hit target is the whole column, bigger than its marks */}
              <rect x={left + i * colW} y={top} width={colW} height={plotH + bottom} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
            </g>
          )
        })}
      </svg>
      {shown && hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs shadow-md"
          style={{ left: `${Math.min(80, Math.max(0, ((left + (hover + 0.5) * colW) / W) * 100 - 10))}%` }}
          role="status"
        >
          <div className="font-semibold text-ink">{shown.label}</div>
          {series.map((s, k) => (
            <div key={s.label} className="flex items-center gap-2 text-ink-dim">
              <span aria-hidden className="size-2 rounded-sm" style={{ background: s.color }} />
              <span>{s.label}</span>
              <span className="ml-auto font-display tabular-nums text-ink">{fmt(shown.values[k] ?? 0)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** A ranked list as horizontal bars, one hue, the number at the end of each in ink. */
export function RankBars({ rows, empty = 'Nothing yet.', color = 'var(--color-cadence)', unit }: { rows: readonly { label: ReactNode; value: number; sub?: string; key: string }[]; empty?: string; color?: string; unit?: string }) {
  if (rows.length === 0) return <p className="py-2 text-sm text-ink-faint">{empty}</p>
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li
          key={r.key}
          className="group grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 rounded-md px-1 py-0.5 text-sm hover:bg-panel-2"
          title={[typeof r.label === 'string' ? r.label : null, r.sub].filter(Boolean).join(' · ')}
        >
          <span className="truncate text-ink-dim">{r.label}</span>
          <span className="h-2.5 rounded-r-full rounded-l-sm" style={{ width: r.value > 0 ? `${Math.max(2, (r.value / max) * 100)}%` : 0, background: color }} aria-hidden />
          <span className="font-display tabular-nums text-ink">
            {fmt(r.value)}
            {unit && <span className="ml-1 text-xs text-ink-faint">{r.value === 1 ? unit.replace(/s$/, '') : unit}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** How a whole splits (ride views, platforms): one bar of parts with a gap between, each named with its share. */
export function SplitBar({ parts, empty = 'Nothing yet.' }: { parts: readonly { label: string; value: number }[]; empty?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  if (total === 0) return <p className="py-2 text-sm text-ink-faint">{empty}</p>
  // past five parts the rest fold into Other: a sixth colour would be a guess
  const top = parts.slice(0, 4)
  const rest = parts.slice(4).reduce((a, p) => a + p.value, 0)
  const shown = rest > 0 ? [...top, { label: 'Other', value: rest }] : parts.slice(0, 5)
  return (
    <div className="space-y-2">
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={shown.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}>
        {shown.map((p, i) => (
          <span key={p.label} style={{ flexGrow: p.value, background: SERIES[i] }} title={`${p.label}: ${fmt(p.value)}`} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-dim">
        {shown.map((p, i) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: SERIES[i] }} />
            {p.label}
            <span className="font-display tabular-nums text-ink">{Math.round((p.value / total) * 100)}%</span>
            <span className="text-ink-faint">({fmt(p.value)})</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
