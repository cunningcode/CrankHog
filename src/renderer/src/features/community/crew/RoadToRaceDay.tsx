// Road to race day: the hours everyone in the race rode, added up or week by
// week, and how each rider's line moved, with a week's hours and line move
// side by side when it's hovered, so the crew can see what the training did
// to the odds (core/crew-race/road.ts). Hours are totals from shared rides
// over whole UTC weeks, as the crew board counts them: never a ride.
import { useMemo, useState } from 'react'
import type { RaceEntry } from '@cloud/crew-race'
import { hoursByWeek, linesByWeek, movesSinceFirst, runningTotal, weekLabel, weeklyMoves, type WeekHours } from '@core/crew-race/road'
import { Segmented } from '../../../ui/Segmented'
import { riderColour, signedShort } from './format'

type Mode = 'total' | 'week' | 'line'

const MODE_NOTE: Record<Mode, string> = {
  total: 'Hours ridden, added up week by week.',
  week: 'Hours ridden each week.',
  line: 'How each predicted bike split has moved since the first week here. Up is faster.',
}

// the chart's box, in its own units: the plot runs from L to W - R across and T to H - B down
const W = 640
const H = 236
const L = 46
const R = 124
const T = 12
const B = 34
const PLOT_W = W - L - R
const PLOT_H = H - T - B

interface Series {
  id: string
  name: string
  me: boolean
  colour: string
  hours: number[]
  lines: (number | null)[]
}

/** A round step for about `n` gridlines across `span`. */
function niceStep(span: number, n = 4): number {
  const raw = Math.max(span, 1e-9) / n
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p
}

/** A step in time for about `n` gridlines across `span` seconds, on the clock's own marks (30 s, a minute, five...). */
function timeStep(span: number, n = 4): number {
  const raw = Math.max(span, 1) / n
  return [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].find((s) => s >= raw) ?? Math.ceil(raw / 3600) * 3600
}

const hoursText = (h: number) => `${h.toFixed(1)} h`

export function RoadToRaceDay({ raceOn, entries, hours, me }: { raceOn: string; entries: readonly RaceEntry[]; hours: readonly WeekHours[]; me: string | null }) {
  const [mode, setMode] = useState<Mode>('total')
  const [at, setAt] = useState<number | null>(null)

  const { weeks, series } = useMemo(() => {
    const { weeks, hours: byRider } = hoursByWeek(hours, entries.map((e) => e.userId))
    const series: Series[] = entries.map((e, i) => ({
      id: e.userId,
      name: e.userId === me ? 'You' : e.name,
      me: e.userId === me,
      colour: riderColour(i),
      hours: byRider.get(e.userId) ?? weeks.map(() => 0),
      lines: e.card ? linesByWeek(weeks, e.card.weeks) : weeks.map(() => null),
    }))
    return { weeks, series }
  }, [hours, entries, me])

  const n = weeks.length
  const valuesOf = (s: Series): (number | null)[] => (mode === 'total' ? runningTotal(s.hours) : mode === 'week' ? s.hours : movesSinceFirst(s.lines))
  const shown = series.map((s) => ({ ...s, values: valuesOf(s) })).filter((s) => mode !== 'line' || s.values.some((v) => v !== null))
  const all = shown.flatMap((s) => s.values).filter((v): v is number => v !== null)

  // hours count up from zero; a line's move is centred on no move, faster (negative) at the top
  let lo: number
  let hi: number
  if (mode === 'line') {
    lo = Math.min(-60, ...all)
    hi = Math.max(60, ...all)
  } else {
    lo = 0
    hi = Math.max(2, ...all)
  }
  const step = mode === 'line' ? timeStep(hi - lo) : niceStep(hi - lo)
  lo = Math.floor(lo / step) * step
  hi = Math.ceil(hi / step) * step
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
  const y = (v: number) => (mode === 'line' ? T + ((v - lo) / (hi - lo)) * PLOT_H : T + ((hi - v) / (hi - lo)) * PLOT_H)
  const x = (i: number) => (n <= 1 ? L + PLOT_W / 2 : L + (i * PLOT_W) / (n - 1))
  const fmt = (v: number) => (mode === 'line' ? signedShort(v) : hoursText(v))
  const tickText = (v: number) => (mode === 'line' ? signedShort(v) : `${Math.round(v * 10) / 10} h`)

  // each rider named at the end of their line, nudged apart so no two names sit on each other
  const ends = shown
    .map((s) => {
      const last = s.values.reduce<number>((k, v, i) => (v !== null ? i : k), -1)
      return last < 0 ? null : { s, i: last, y: y(s.values[last]!), label: `${s.name} ${fmt(s.values[last]!)}` }
    })
    .filter((e): e is NonNullable<typeof e> => e !== null)
    .sort((a, b) => a.y - b.y)
  const labelY = ends.map((e) => e.y)
  for (let k = 1; k < labelY.length; k++) labelY[k] = Math.max(labelY[k]!, labelY[k - 1]! + 13)
  const overflow = (labelY.at(-1) ?? 0) - (H - B + 4)
  if (overflow > 0) for (let k = labelY.length - 1; k >= 0; k--) labelY[k] = Math.min(labelY[k]! - overflow, k === labelY.length - 1 ? Infinity : labelY[k + 1]! - 13)

  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const sx = ((e.clientX - r.left) / r.width) * W
    setAt(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((sx - L) / PLOT_W) * (n - 1)))))
  }
  const hover = at !== null && at < n ? at : null
  const weekName = (i: number) => {
    const label = weekLabel(weeks[i]!, raceOn)
    const when = new Date(`${weeks[i]}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    return label === 'Race wk' ? `Race week, from ${when}` : `${label} ${label === '1' ? 'week' : 'weeks'} to go, from ${when}`
  }

  if (n === 0) return <p className="text-sm text-ink-dim">The hours come once someone’s in the race.</p>

  return (
    <div className="space-y-3" data-testid="road-to-race-day">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-dim" aria-label="Riders">
          {shown.map((s) => (
            <li key={s.id} className="inline-flex items-center gap-1.5">
              <span className="h-[3px] w-4 rounded-full" style={{ background: s.colour }} aria-hidden />
              <span className={s.me ? 'font-semibold text-ink' : undefined}>{s.name}</span>
            </li>
          ))}
        </ul>
        <Segmented
          ariaLabel="What the chart shows"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'total', label: 'So far' },
            { value: 'week', label: 'Each week' },
            { value: 'line', label: 'Their line' },
          ]}
        />
      </div>
      {mode === 'line' && shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-dim">Nobody’s line has been set yet.</p>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="block w-full touch-pan-y select-none" role="img" aria-label={`${MODE_NOTE[mode]} Hover a week to see its hours and how each line moved.`} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={L} x2={L + PLOT_W} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={mode === 'line' && t === 0 ? 1.2 : 0.6} />
                <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--color-ink-faint)" className="tabular-nums">
                  {tickText(t)}
                </text>
              </g>
            ))}
            {weeks.map((w, i) => (
              <text key={w} x={x(i)} y={H - B + 16} textAnchor="middle" fontSize={11} fill="var(--color-ink-faint)">
                {weekLabel(w, raceOn)}
              </text>
            ))}
            <text x={L} y={H - 4} fontSize={11} fill="var(--color-ink-faint)">
              Weeks to race
            </text>
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + PLOT_H} stroke="var(--color-line-strong)" strokeWidth={1} />}
            {shown.map((s) => {
              const pts = s.values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean)
              return <polyline key={s.id} points={pts.join(' ')} fill="none" stroke={s.colour} strokeWidth={s.me ? 2.6 : 2} strokeLinejoin="round" strokeLinecap="round" />
            })}
            {ends.map((e, k) => (
              <g key={e.s.id}>
                <circle cx={x(e.i)} cy={e.y} r={3.5} fill={e.s.colour} stroke="var(--color-panel)" strokeWidth={2} />
                <text x={L + PLOT_W + 10} y={labelY[k]! + 4} fontSize={11} fill="var(--color-ink)" fontWeight={e.s.me ? 700 : 400} className="tabular-nums">
                  {e.label}
                </text>
              </g>
            ))}
            {hover !== null &&
              shown.map((s) => {
                const v = s.values[hover]
                return v == null ? null : <circle key={s.id} cx={x(hover)} cy={y(v)} r={4} fill={s.colour} stroke="var(--color-panel)" strokeWidth={2} />
              })}
          </svg>
          {hover !== null && (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-56 rounded-xl border border-line-strong bg-panel px-3 py-2 text-xs shadow-lg"
              style={x(hover) / W > 0.5 ? { right: `${(1 - x(hover) / W) * 100 + 2}%` } : { left: `${(x(hover) / W) * 100 + 2}%` }}
              data-testid="road-tooltip"
            >
              <div className="mb-1 font-semibold">{weekName(hover)}</div>
              <div className="mb-0.5 flex justify-end gap-2 whitespace-nowrap text-ink-faint">
                <span>hours</span>
                <span className="w-16 text-right">line moved</span>
              </div>
              {[...series]
                .sort((a, b) => (a.lines[hover] ?? Infinity) - (b.lines[hover] ?? Infinity) || b.hours[hover]! - a.hours[hover]!)
                .map((s) => {
                  const move = weeklyMoves(s.lines)[hover]
                  return (
                    <div key={s.id} className="flex items-center gap-2 py-0.5">
                      <span className="size-2 rounded-full" style={{ background: s.colour }} aria-hidden />
                      <span className={s.me ? 'flex-1 font-semibold' : 'flex-1'}>{s.name}</span>
                      <span className="tabular-nums text-ink-dim">{hoursText(s.hours[hover]!)}</span>
                      <span className="w-16 text-right tabular-nums text-ink-dim">{move == null ? '–' : signedShort(move)}</span>
                    </div>
                  )
                })}
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-ink-faint">
        {MODE_NOTE[mode]} Hours are from rides shared on CrankHog, by the week (UTC), and can include activities recorded on Garmin devices; lines move with each ride, FTP and weight change.
        {mode === 'line' && entries.some((e) => e.card?.filledFrom !== undefined) ? ' Weeks before a rider joined are worked out from their training then.' : ''}
        {mode === 'line' && entries.some((e) => e.card?.rebuiltAt !== undefined) ? ' When a rider’s own past races retune their line, its earlier weeks are recalculated too.' : ''}
      </p>
      <table className="sr-only">
        <caption>Hours ridden and each line, by week</caption>
        <thead>
          <tr>
            <th>Week</th>
            {series.map((s) => (
              <th key={s.id}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={w}>
              <th>{weekName(i)}</th>
              {series.map((s) => (
                <td key={s.id}>
                  {hoursText(s.hours[i]!)}
                  {s.lines[i] != null ? `, line moved ${signedShort(movesSinceFirst(s.lines)[i]!)}` : ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
