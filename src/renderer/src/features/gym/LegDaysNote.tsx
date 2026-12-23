import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Dumbbell } from 'lucide-react'
import type { LegClash } from '@core/gym/muscles'
import { dateKey, dateKeyToMs } from '@core/workout/schedule'
import { plannedFacts } from '../../ai/client'
import { currentFtp, DEFAULT_FTP_W } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { plannedLegClashes } from '../../db/gym-repo'
import { moveScheduled } from '../../plan/schedule-repo'
import { Button } from '../../ui/Button'

// Over the Calendar: planned leg days the day before a long or hard ride or run, or too near a race, each with a day it
// would sit better on.

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
const SHOWN = 3

export function LegDaysNote() {
  const planned = useLiveQuery(() => db().schedule.where('date').aboveOrEqual(dateKey(Date.now())).toArray(), [])
  const marks = useLiveQuery(() => db().dayMarks.toArray(), [])
  const [clashes, setClashes] = useState<LegClash[]>([])
  useEffect(() => {
    let live = true
    void (async () => {
      const ftpW = (await currentFtp())?.ftpW ?? DEFAULT_FTP_W
      const found = await plannedLegClashes(async (id) => {
        const e = await db().schedule.get(id)
        return e ? plannedFacts(e, ftpW) : null
      })
      if (live) setClashes(found)
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [planned, marks])
  if (clashes.length === 0) return null
  return (
    <section className="mb-4 rounded-2xl border border-warn/50 bg-panel px-5 py-3 text-sm" aria-label="Leg days to move" data-testid="leg-days">
      <h2 className="flex items-center gap-2 font-semibold">
        <Dumbbell className="size-4 text-warn" aria-hidden /> Heavy legs in the way
      </h2>
      <ul className="mt-1 space-y-1.5 text-ink-dim">
        {clashes.slice(0, SHOWN).map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{c.text}</span>
            {c.better && (
              <Button size="sm" onClick={() => void moveScheduled(c.id, c.better!)} data-testid="leg-days-move">
                Move to {DAY.format(dateKeyToMs(c.better))}
              </Button>
            )}
          </li>
        ))}
        {clashes.length > SHOWN && <li>And {clashes.length - SHOWN} more.</li>}
      </ul>
    </section>
  )
}
