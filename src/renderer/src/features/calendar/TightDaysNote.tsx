import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock } from 'lucide-react'
import type { TightDay } from '@core/calendar-busy/busy'
import { dateKey, dateKeyToMs } from '@core/workout/schedule'
import { plannedFacts } from '../../ai/client'
import { currentFtp, DEFAULT_FTP_W } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { tightSessions, usePlanAround } from '../../plan/calendar-busy'
import { formatDurationShort } from '../../ui/format'

// Over the Calendar with Plan around my calendar on: the planned sessions with no gap long enough for them.

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
const SHOWN = 3

export function TightDaysNote() {
  const on = usePlanAround()
  // asked again as the plan changes (Google's times are kept ten minutes)
  const planned = useLiveQuery(() => db().schedule.where('date').aboveOrEqual(dateKey(Date.now())).toArray(), [])
  const [tight, setTight] = useState<TightDay[]>([])
  useEffect(() => {
    let live = true
    if (!on) return
    void (async () => {
      const ftpW = (await currentFtp())?.ftpW ?? DEFAULT_FTP_W
      const found = await tightSessions(async (id) => {
        const e = await db().schedule.get(id)
        return e ? (await plannedFacts(e, ftpW)).durationS : null
      })
      if (live) setTight(found)
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [on, planned])
  if (!on || tight.length === 0) return null
  return (
    <section className="mb-4 rounded-2xl border border-warn/50 bg-panel px-5 py-3 text-sm" aria-label="Sessions that don’t fit" data-testid="tight-days">
      <h2 className="flex items-center gap-2 font-semibold">
        <CalendarClock className="size-4 text-warn" aria-hidden /> Tight around your calendar
      </h2>
      <ul className="mt-1 space-y-0.5 text-ink-dim">
        {tight.slice(0, SHOWN).map((t) => (
          <li key={t.id}>
            {DAY.format(dateKeyToMs(t.date))}: {t.name} is {formatDurationShort(t.sessionMin * 60)}, and {t.longestFreeMin > 0 ? `your longest gap is ${formatDurationShort(t.longestFreeMin * 60)}` : 'you’re busy all day'}.
          </li>
        ))}
        {tight.length > SHOWN && <li>And {tight.length - SHOWN} more.</li>}
      </ul>
    </section>
  )
}
