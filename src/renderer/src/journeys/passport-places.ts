import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { Border } from '@core/journeys/countries'
import { db } from '../db/db'
import { loadCourse } from './catalogue'

// What the Passport needs beyond its card: each course's borders (for the countries ridden), and, on your own, the
// journey each stamp opens.

/** Each shipped course's borders, loaded as the Passport asks for them (null while loading). */
export function useCourseBorders(courseIds: readonly string[]): ((courseId: string) => Border[] | null) | null {
  const key = [...new Set(courseIds)].sort().join(',')
  const [shown, setShown] = useState<{ key: string; byId: Map<string, Border[]> } | null>(null)
  useEffect(() => {
    let live = true
    const ids = key ? key.split(',') : []
    void Promise.all(
      ids.map((id) =>
        loadCourse(id)
          .then((c) => [id, c.milestones.filter((m) => m.kind === 'border').map((m) => ({ atM: m.atM, name: m.name }))] as const)
          .catch(() => null),
      ),
    ).then((rows) => live && setShown({ key, byId: new Map(rows.filter((r) => r !== null)) }))
    return () => {
      live = false
    }
  }, [key])
  if (shown?.key !== key) return null
  return (id) => shown.byId.get(id) ?? null
}

/** The latest saved journey on each course, for your own Passport's stamps to open. */
export function useJourneyIdsByCourse(on: boolean): Map<string, string> {
  return (
    useLiveQuery(async () => {
      if (!on) return new Map<string, string>()
      const all = (await db().journeys.toArray()).sort((a, b) => a.updatedAt - b.updatedAt)
      return new Map(all.map((j) => [j.courseId, j.id]))
    }, [on]) ?? new Map<string, string>()
  )
}
