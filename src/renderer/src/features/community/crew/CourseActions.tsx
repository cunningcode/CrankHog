// Under The course card's chart: the bike course into the rider's routes, to
// ride on the trainer, and the bike and run courses out as GPX files
// (community/race-course.ts says why the run stays out of the library).
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Bike, Download } from 'lucide-react'
import type { CrewRace } from '@cloud/crew-race'
import type { CourseLeg } from '@core/crew-race/course'
import { downloadRaceCourse, saveRaceCourse } from '../../../community/race-course'
import { Button } from '../../../ui/Button'

type Status = { tone: 'good' | 'bad'; text: string } | null

export function CourseActions({ race, leg }: { race: CrewRace; leg: CourseLeg }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const course = leg === 'bike' ? race.bikeCourse : leg === 'run' ? race.runCourse : null
  if (leg === 'swim' || !course) return null

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setStatus(null)
    try {
      await fn()
    } catch (e) {
      setStatus({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  // saved (or found already saved), then opened in Routes, where the rider picks Reactive, Steady or a ghost
  const ride = () =>
    run(async () => {
      const { route } = await saveRaceCourse(race)
      await navigate({ to: '/routes', search: { open: route.id } })
    })

  const download = () =>
    run(async () => {
      const path = await downloadRaceCourse(race, leg)
      if (path) setStatus({ tone: 'good', text: `Saved to ${path}` })
    })

  return (
    <div className="space-y-1.5" data-testid={`course-actions-${leg}`}>
      <div className="flex flex-wrap items-center gap-2">
        {leg === 'bike' && (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void ride()} data-testid="course-ride">
            <Bike className="size-3.5" /> Ride this course
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void download()} data-testid="course-gpx">
          <Download className="size-3.5" /> Download GPX
        </Button>
      </div>
      <p className="text-xs text-ink-faint">
        {leg === 'bike' ? 'Ride this course puts it in your routes: the trainer gives you its real climbs. The GPX file is for a watch or another app.' : 'The GPX file is for a watch or another app.'}
      </p>
      {status && (
        <p className={status.tone === 'bad' ? 'text-xs text-bad' : 'text-xs text-ink-dim'} role="status" data-testid="course-actions-status">
          {status.text}
        </p>
      )}
    </div>
  )
}
