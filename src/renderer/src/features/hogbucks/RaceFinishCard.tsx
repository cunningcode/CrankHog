// A crew race finish on the smack board, with its own look (Ray: a special
// look for the post): a chequered finish tape over the race's name and the
// bike split the rider gave, big. Nothing of the race-day ride itself: the
// crew includes riders who aren't friends.
import { formatSplit } from '@core/crew-race/book'
import { RACE_KIND_LABEL, type RaceKind } from '@core/crew-race/types'
import type { RaceFinish } from '@core/hogbucks/race-finish'
import { cn } from '../../ui/cn'

/** The finish tape: a row of squares in two of the theme's own colours. */
function Tape() {
  return (
    <div className="flex h-2.5 overflow-hidden rounded-t-xl" aria-hidden>
      {Array.from({ length: 48 }, (_, i) => (
        <span key={i} className={cn('h-full flex-1', i % 2 === 0 ? 'bg-ink' : 'bg-panel')} />
      ))}
    </div>
  )
}

export function RaceFinishCard({ finish, who, className }: { finish: RaceFinish; who?: string; className?: string }) {
  const kind = RACE_KIND_LABEL[finish.kind as RaceKind] ?? null
  return (
    <div className={cn('overflow-hidden rounded-xl border border-line-strong bg-panel-2', className)} data-testid="race-finish">
      <Tape />
      <div className="flex flex-wrap items-baseline justify-between gap-2 p-3">
        <div className="min-w-0">
          <div className="eyebrow text-accent">Crew race finish{kind ? ` · ${kind}` : ''}</div>
          <div className="truncate font-display text-lg font-bold">{who ? `${who} finished ${finish.name}` : finish.name}</div>
        </div>
        <div className="text-right">
          <div className="eyebrow text-ink-faint">Bike split</div>
          <div className="font-display text-2xl font-bold tabular-nums">{formatSplit(finish.seconds, true)}</div>
        </div>
      </div>
    </div>
  )
}
