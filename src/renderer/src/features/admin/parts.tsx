// The admin page's pieces: a section, its panels, its row of tiles, a table, and a ranked list that opens to all of it.
import { useState, type ReactNode } from 'react'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { RankBars } from './charts'

export function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {subtitle && <p className="mt-0.5 text-sm text-ink-dim">{subtitle}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

export function Panel({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} actions={actions} className="max-sm:flex-col max-sm:gap-2" />
      <CardBody>{children}</CardBody>
    </Card>
  )
}

export function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">{children}</div>
}

export function Table({ head, rows, empty = 'Nothing yet.', narrow = false }: { head: readonly string[]; rows: readonly (readonly ReactNode[])[]; empty?: string; /** Few enough columns to fit half the page, or a phone. */ narrow?: boolean }) {
  if (rows.length === 0) return <p className="py-2 text-sm text-ink-faint">{empty}</p>
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className={`w-full text-sm ${narrow ? '' : 'min-w-[32rem]'}`}>
        <thead>
          <tr className="border-b border-line text-left">
            {head.map((h, i) => (
              <th key={h} className={`eyebrow px-1 pb-2 font-normal text-ink-faint ${i > 0 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line/60 last:border-0 hover:bg-panel-2">
              {r.map((c, j) => (
                <td key={j} className={`px-1 py-1.5 ${j > 0 ? 'text-right font-display tabular-nums' : 'text-ink-dim'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Ranked bars, the first few with the rest a press away, so a long list is never quietly cut short. */
export function LongBars({ rows, first, unit, empty, color }: { rows: Parameters<typeof RankBars>[0]['rows']; first: number; unit?: string; empty?: string; color?: string }) {
  const [all, setAll] = useState(false)
  return (
    <>
      <RankBars rows={all ? rows : rows.slice(0, first)} unit={unit} empty={empty} color={color} />
      {rows.length > first && (
        <Button size="sm" variant="ghost" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString()}`}
        </Button>
      )}
    </>
  )
}
