import { Activity, Bike, Dumbbell, Footprints, Gauge, Waves, type LucideIcon, type LucideProps } from 'lucide-react'
import { DISCIPLINE_LABEL, DISCIPLINES, type Discipline } from '@core/sport/discipline'
import { cn } from '../../ui/cn'
import { DISCIPLINE_COLOR } from './discipline-color'

const ICON: Record<Discipline, LucideIcon> = { ride: Bike, run: Footprints, swim: Waves, strength: Dumbbell, other: Activity }

/** A discipline's icon. `workout` shows the bike-workout gauge instead of the plain bike. */
export function DisciplineIcon({ discipline, workout = false, ...props }: { discipline: Discipline; workout?: boolean } & LucideProps) {
  const Icon = discipline === 'ride' && workout ? Gauge : ICON[discipline]
  return <Icon {...props} />
}

/** The colours by name, for the disciplines on screen, and what filled and washed mean. */
export function DisciplineLegend({ shown = DISCIPLINES, states = true, className }: { shown?: readonly Discipline[]; states?: boolean; className?: string }) {
  if (shown.length === 0) return null
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-dim', className)} aria-label="Key">
      {shown.map((d) => (
        <li key={d} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: DISCIPLINE_COLOR[d] }} aria-hidden />
          {DISCIPLINE_LABEL[d]}
        </li>
      ))}
      {states && (
        <>
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-ink-faint" aria-hidden /> Done
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-ink-faint/30" aria-hidden /> Planned
          </li>
        </>
      )}
    </ul>
  )
}
