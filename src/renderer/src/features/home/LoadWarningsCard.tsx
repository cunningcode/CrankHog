import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { TriangleAlert } from 'lucide-react'
import type { LoadWarning } from '@core/metrics/load-watch'
import { dateKey } from '@core/workout/schedule'
import { dismissLoadWarnings, unseenLoadWarnings } from '../../db/load-watch'
import { Button } from '../../ui/Button'
import { track } from '../../usage/track'
import { useNow } from '../../ui/useNow'

// Home's load warnings (core/metrics/load-watch.ts): there only when there's something to say, each with the numbers
// behind it, and gone for a week with Got it. `changed` asks again when a session comes in or the plan moves.
/** The warnings' kinds for the usage stats, and the last ones counted: Home opens many times a day. */
const kindsOf = (w: readonly LoadWarning[]) => w.map((x) => x.kind).join(',')
let counted = ''

export function LoadWarningsCard({ changed }: { changed?: unknown }) {
  const [warnings, setWarnings] = useState<LoadWarning[]>([])
  const today = dateKey(useNow())
  useEffect(() => {
    let live = true
    void unseenLoadWarnings()
      .then((w) => {
        if (!live) return
        setWarnings(w)
        const now = `${today} ${kindsOf(w)}`
        if (w.length === 0 || now === counted) return
        counted = now
        track('load.warning', { kinds: kindsOf(w) })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [today, changed])
  if (warnings.length === 0) return null
  return (
    <section className="mt-4 rounded-2xl border border-warn/50 bg-panel px-5 py-4" aria-label="Training load" data-testid="load-warnings">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <TriangleAlert className="size-4 text-warn" aria-hidden /> Watch your load
      </h2>
      <ul className="mt-1 space-y-1 text-sm text-ink-dim">
        {warnings.map((w) => (
          <li key={w.kind}>{w.text}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link to="/calendar" className="text-sm text-accent underline underline-offset-2">
          Look at your week
        </Link>
        <Button size="sm" variant="ghost" onClick={() => {
            track('load.seen', { kinds: kindsOf(warnings) })
            void dismissLoadWarnings(warnings.map((w) => w.kind)).then(() => setWarnings([]))
          }}>
          Got it
        </Button>
      </div>
    </section>
  )
}
