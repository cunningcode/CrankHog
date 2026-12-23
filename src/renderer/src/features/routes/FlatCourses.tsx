import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Bike, ListChecks, Repeat, Timer } from 'lucide-react'
import { flatCourseForBuild, flatCoursesOffered, type FlatCourse } from '@core/journeys/flat-courses'
import { distanceUnit, type UnitSystem } from '@core/units'
import { rideOnFlatCourse } from '../../journeys/flat'
import { isNative } from '../../platform/native'
import { formatKm } from '../../routes/format'
import { useRide } from '../../stores/ride'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { FlatCourseThumb } from '../journeys/FlatCourseThumb'
import type { RideChoice } from '../ride/setup'
import type { Notice } from './RouteDetailDialog'

// The flat courses on the Routes page (Ray, December 2026: "all those flat courses should also be in the routes
// section"). They aren't routes: a ride round one is a Flat ride, so opening one leads to the kinds of ride that can be
// Flat (free, for time, a workout) with the course picked, rather than to Reactive, Steady and a ghost.

const lap = (c: FlatCourse, units: UnitSystem) => `${formatKm(c.lapM, 1, units)} ${distanceUnit(units)}`

export function FlatCourses({ onNotice }: { onNotice: (n: Notice) => void }) {
  const units = useSettings((s) => s.units)
  const prefs = useSettings((s) => s.journeys)
  const [open, setOpen] = useState<FlatCourse | null>(null)
  const picked = prefs.gps ? flatCourseForBuild(prefs.flatCourse, isNative())?.id : undefined
  return (
    <section className="mb-8" data-testid="flat-courses">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-ink-dim">Flat courses</h2>
        <span className="text-xs text-ink-faint">No hills: laps out in CrankHogLandia, drawn on Strava’s map.</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {flatCoursesOffered(isNative()).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setOpen(c)}
            className="group flex flex-col rounded-2xl border border-line bg-panel p-4 text-left transition-colors hover:border-line-strong hover:bg-panel-2"
            data-testid="flat-course-card"
          >
            <div className="h-24 w-full rounded-lg bg-panel-2 p-2 group-hover:bg-panel-3">
              <FlatCourseThumb course={c} height={80} />
            </div>
            <div className="mt-3 font-semibold leading-snug">{c.name}</div>
            <div className="mt-1 text-xs text-ink-dim">
              {lap(c, units)} a lap · {c.line}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              <span className="flex items-center gap-1 rounded bg-panel-3 px-1.5 py-0.5 text-[10px] text-ink-dim">
                <Repeat className="size-3" aria-hidden /> Flat loop
              </span>
              {c.id === picked && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-ink">Your flat course</span>}
            </div>
          </button>
        ))}
      </div>
      {open && <FlatCourseDialog course={open} onClose={() => setOpen(null)} onNotice={onNotice} />}
    </section>
  )
}

function FlatCourseDialog({ course, onClose, onNotice }: { course: FlatCourse; onClose: () => void; onNotice: (n: Notice) => void }) {
  const navigate = useNavigate()
  const units = useSettings((s) => s.units)
  const gps = useSettings((s) => s.journeys.gps)
  const riding = useRide((s) => s.active)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      onNotice({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
      onClose()
    } finally {
      setBusy(false)
    }
  }
  const ride = (kind: Exclude<RideChoice, 'route'>) =>
    run(async () => {
      await rideOnFlatCourse(course.id)
      onClose()
      await (kind === 'workout' ? navigate({ to: '/workouts' }) : navigate({ to: '/ride', search: { choose: kind } }))
    })
  const off = busy || riding || !gps
  const why = riding ? 'Finish the ride in progress first' : undefined

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={course.name} description={`${course.line}.`} className="w-[min(640px,calc(100vw-32px))]">
      <div className="space-y-4" data-testid="flat-course-detail">
        <div className="h-64 rounded-xl border border-line bg-panel-2/40 p-4">
          <FlatCourseThumb course={course} height={224} stroke={1.8} />
        </div>
        <p className="text-sm text-ink-dim">
          A lap is {lap(course, units)}, with no climbing. Your speed is what your watts give on a level road, and Strava’s map shows the laps you ride; a full lap draws the whole picture.
        </p>
        {!gps && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
            <span className="min-w-0 flex-1">Map on Strava is off, so rides have no map and no course to go round.</span>
            <Button size="sm" disabled={busy} onClick={() => void run(() => patchSettings({ journeys: { ...settingsStore.getState().journeys, gps: true } }))}>
              Turn it on
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="primary" disabled={off} title={why} onClick={() => void ride('free')} data-testid="flat-course-free">
            <Bike className="size-4" /> Free ride
          </Button>
          <Button disabled={off} title={why} onClick={() => void ride('time')} data-testid="flat-course-time">
            <Timer className="size-4" /> Ride for time
          </Button>
          <Button disabled={off} title={why} onClick={() => void ride('workout')} data-testid="flat-course-workout">
            <ListChecks className="size-4" /> Pick a workout
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
