import { useLiveQuery } from 'dexie-react-hooks'
import { memo, useMemo, type ReactNode } from 'react'
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronsRight, MapPin, RotateCcw } from 'lucide-react'
import { distanceUnit, elevationUnit, displayElevation, formatLongDistance } from '@core/units'
import { shownGrade } from '@core/journeys/shown-grade'
import { lookaheadGrade, sampleAt } from '@core/routes/lookup'
import { ergOffEffort, shownTargetW } from '@core/ride/plan'
import type { AthleteSnapshot } from '@core/ride/types'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { formatGrade, gradeClass, gradeVar } from '../../routes/grade'
import { athleteSnapshot, DEFAULT_FTP_W, DEFAULT_WEIGHT_KG } from '../../db/athlete-repo'
import { COCKPIT_DEFAULT, WIDGET_BY_ID, type WidgetDef } from '../../hud/catalog'
import { useWidget } from '../../hud/useHud'
import { getRuntime } from '../../runtime/composition'
import { useLive } from '../../stores/live'
import { courseTickOf, useRide } from '../../stores/ride'
import { useRpmOff } from './rpm-off'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { useHrBottoms } from '../../db/use-athlete'
import { profileBlocks } from '../../workouts/profile'

// The full-window ride view's instruments. A cockpit along the bottom, where the
// eye drops between glances at the road: power in the middle, bigger than the
// rest, with how it sits against the target; the road's numbers to its left and
// the body's to its right; under them the workout, or the journey so far. On a
// workout, the interval sits top centre; on a journey, the road ahead top right.

const command = (cmd: Parameters<ReturnType<typeof getRuntime>['rides']['command']>[0]) => getRuntime().rides.command(cmd)

export const glass = 'rounded-xl border border-line/70 bg-panel/85 shadow-lg backdrop-blur-sm'

const FALLBACK: AthleteSnapshot = { ftpW: DEFAULT_FTP_W, weightKg: DEFAULT_WEIGHT_KG }

/**
 * One number in the cockpit: a small label over it, a short rule in the metric's colour, the unit beside it. `tone` is
 * the colour the number itself wears (a heart rate's zone), with a swatch of it leading the caption that names it.
 */
function Readout({ label, value, unit, sub, colour, tone, testId }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; colour?: string; tone?: string; testId?: string }) {
  const shown = value !== null && value !== undefined
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center px-1.5 py-1.5" data-testid={testId}>
      <div className="eyebrow truncate text-[10px] text-ink-faint">{label}</div>
      <div className="mt-0.5 h-0.5 w-5 rounded-full" style={{ background: colour ?? 'var(--color-line)' }} aria-hidden />
      <div className="mt-0.5 flex items-baseline gap-0.5">
        <span
          className="tabular font-display text-xl font-bold leading-none transition-colors duration-300 lg:text-2xl"
          style={tone && shown ? { color: tone } : undefined}
          data-testid={testId ? `${testId}-value` : undefined}
        >
          {value ?? '—'}
        </span>
        {unit && <span className="text-[10px] text-ink-dim">{unit}</span>}
      </div>
      {sub && (
        <div className="tabular mt-0.5 truncate text-[10px] text-ink-dim">
          {tone && shown && <span aria-hidden className="mr-1 inline-block size-[7px] rounded-[2px]" style={{ background: tone }} />}
          {sub}
        </div>
      )}
    </div>
  )
}

/**
 * The middle of the cockpit, large: power in the form the rider chose (3 s by default), and where 3 s power sits
 * against the target: a meter whose middle is the target, ±50 % at its ends. An FTP-test effort with ERG off has no
 * target to sit against: the rider sets the pace, and the interval card shows how it's going.
 */
function PowerPod({ centre, athlete }: { centre: string; athlete: AthleteSnapshot }) {
  const def = WIDGET_BY_ID.get(centre) ?? WIDGET_BY_ID.get('power3s')!
  const { value, unit } = useWidget(def, athlete)
  const p3 = useLive((f) => f.power3s)
  const target = useRide((s) => shownTargetW(s.plan))
  const effort = useRide((s) => ergOffEffort(s.plan) !== null)
  const range = useRide((s) => (shownTargetW(s.plan) === null ? null : (s.plan?.targetRangeW ?? null)))
  const d = target && p3 !== null ? (p3 - target) / target : null
  const rpmOff = useRpmOff()
  // the watts on target off the step's cadence aren't on target (the training card's rule)
  const tone = d === null ? null : Math.abs(d) <= 0.05 ? (rpmOff ? 'warn' : 'good') : d < 0 ? 'warn' : 'over'
  const toneVar = tone === 'good' ? 'var(--color-good)' : tone === 'warn' ? 'var(--color-warn)' : tone === 'over' ? 'var(--color-ink-dim)' : 'var(--color-power)'
  const words =
    tone === 'good' ? 'On target' : tone === 'warn' ? (d !== null && Math.abs(d) <= 0.05 && rpmOff ? (rpmOff === 'high' ? 'Spin slower' : 'Spin faster') : 'Under') : tone === 'over' ? 'Over' : effort ? 'Your pace' : 'Free ride'
  const at = d === null ? null : Math.max(0, Math.min(1, 0.5 + d))
  return (
    <div className="relative flex min-w-36 flex-col items-center px-4 pb-1.5 pt-1.5" data-testid="expanded-power">
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: toneVar }} aria-hidden />
      <div className="eyebrow text-[10px] text-ink-faint">{def.label}</div>
      <div className="flex items-baseline gap-1">
        <span className="tabular font-display text-4xl font-bold leading-none lg:text-5xl" style={{ color: 'var(--color-power)' }}>
          {value ?? '—'}
        </span>
        {unit && <span className="text-xs text-ink-dim">{unit}</span>}
      </div>
      <div className="tabular mt-0.5 text-[11px]">
        <span className="font-medium" style={{ color: tone ? toneVar : undefined }}>
          {words}
        </span>
        {target !== null && <span className="text-ink-dim"> · {range ? `${range[0]}–${range[1]}` : target} W</span>}
      </div>
      {at !== null && (
        <div className="relative mt-1 h-1 w-28 rounded-full bg-panel-2" aria-hidden>
          <div className="absolute inset-y-0 left-[45%] w-[10%] rounded-full bg-good/40" />
          <div className="absolute -top-0.5 h-2 w-1 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${at * 100}%` }} />
        </div>
      )}
    </div>
  )
}

/** Any metric from the HUD's catalogue, as the rider chose it for a cockpit slot. */
const WidgetReadout = memo(function WidgetReadout({ def, athlete }: { def: WidgetDef; athlete: AthleteSnapshot }) {
  const { value, sub, unit, tone } = useWidget(def, athlete)
  return <Readout label={def.label} value={value} unit={unit} sub={sub} colour={def.accent} tone={tone} testId={`cockpit-${def.id}`} />
})

/** Whether the journey's road is the one the rider rides right now (see shownGrade): not scenery, nor under a slope of the trainer's own. */
function useJourneyRoad(): boolean {
  const tick = useRide(courseTickOf)
  const trainer = useLive((f) => f.trainer.rawGradePct)
  return tick !== null && shownGrade(tick, trainer).road
}

/**
 * The grade underfoot, in the map's grade colours, and the next kilometre's (or mile's) average beneath, while the rider rides the
 * journey's road; on scenery or a slope of the trainer's own, the plain widget, which shows the trainer's.
 */
function GradeReadout({ athlete }: { athlete: AthleteSnapshot }) {
  const course = useRide((s) => s.journeyCourse)
  const tick = useRide(courseTickOf)
  const road = useJourneyRoad()
  // the next kilometre, or the next mile in imperial units
  const imperial = useSettings((s) => s.units) === 'imperial'
  const span = imperial ? 1609.344 : 1000
  const plain = WIDGET_BY_ID.get('grade')
  if (!road) return plain ? <WidgetReadout def={plain} athlete={athlete} /> : null
  if (!course || !tick) return null
  const g = tick.gradePct
  const Icon = g > 0.5 ? ArrowUpRight : g < -0.5 ? ArrowDownRight : ArrowRight
  const ahead = tick.reversed ? -lookaheadGrade(course.route.profile, Math.max(0, tick.positionM - span), span) : lookaheadGrade(course.route.profile, tick.positionM, span)
  return (
    <Readout
      label="Grade"
      value={
        <span className="flex items-center gap-0.5">
          <Icon className="size-4" style={{ color: gradeVar(gradeClass(g)) }} aria-hidden />
          {formatGrade(g).replace(' %', '')}
        </span>
      }
      unit="%"
      colour={gradeVar(gradeClass(g))}
      sub={`Next ${imperial ? 'mi' : 'km'} ${formatGrade(ahead)}`}
      testId="cockpit-grade"
    />
  )
}

function Slot({ id, athlete, journey }: { id: string; athlete: AthleteSnapshot; journey: boolean }) {
  if (id === 'grade' && journey) return <GradeReadout athlete={athlete} />
  const def = WIDGET_BY_ID.get(id)
  return def ? <WidgetReadout def={def} athlete={athlete} /> : null
}

/** The cockpit along the bottom of the window, laid out as the rider set it in Settings → Full-window view. */
export function Cockpit({ idle }: { idle: boolean }) {
  const prefs = useSettings((s) => s.hud.cockpit)
  const workout = useRide((s) => s.workout !== null)
  const journey = useRide((s) => s.journeyCourse !== null)
  const athlete = useLiveQuery(() => athleteSnapshot(), []) ?? FALLBACK
  const left = prefs.left ?? COCKPIT_DEFAULT.left
  const right = prefs.right ?? COCKPIT_DEFAULT.right
  return (
    <div className={cn(glass, 'overflow-hidden rounded-2xl')} data-testid="expanded-cockpit">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr]">
        <div className="order-2 flex items-stretch divide-x divide-line/50 sm:order-1">
          {left.map((id) => (
            <Slot key={id} id={id} athlete={athlete} journey={journey} />
          ))}
        </div>
        <div className="order-1 border-line/50 sm:order-2 sm:border-x">
          <PowerPod centre={prefs.centre} athlete={athlete} />
        </div>
        <div className="order-3 flex items-stretch divide-x divide-line/50">
          {right.map((id) => (
            <Slot key={id} id={id} athlete={athlete} journey={journey} />
          ))}
        </div>
      </div>
      <div className="border-t border-line/50 px-2.5 pb-1.5 pt-1">{workout ? <WorkoutTrack idle={idle} /> : <JourneyTrack />}</div>
    </div>
  )
}

/** The workout under the cockpit, with your power drawn over it, and the interval controls (which fade when still). */
function WorkoutTrack({ idle }: { idle: boolean }) {
  const workout = useRide((s) => s.workout)!
  // with a journey, its line goes beside the buttons, so a ride moment paints them out rather than cutting the row off
  const beside = useRide((s) => courseTickOf(s) !== null)
  const actual = useRide((s) => s.actual)
  const actualHr = useRide((s) => s.actualHr)
  const hrBottoms = useHrBottoms()
  const cursor = useRide((s) => s.plan?.positionS ?? null)
  const ftpW = useRide((s) => s.workout?.plan.ftpW ?? 0)
  const blocks = useMemo(() => profileBlocks(workout.plan.timeline, ftpW), [workout, ftpW])
  return (
    <div data-testid="expanded-workout">
      <WorkoutChart
        blocks={blocks}
        durationS={workout.plan.timeline.durationS}
        ftpW={ftpW}
        actual={actual ?? undefined}
        hr={actualHr ?? undefined}
        hrBottoms={hrBottoms}
        cursorS={cursor}
        height={44}
        compact
        title="Workout profile with your power and heart rate"
      />
      <div className="flex flex-wrap items-center gap-1">
        {/* buttons, left out of a ride moment's picture of the cockpit: cut off, or painted out beside the journey line */}
        <div className={cn('flex items-center gap-1 transition-opacity duration-500', idle && 'opacity-0')} data-snap-hide={beside ? 'cover' : 'trim'} data-testid="expanded-track-buttons">
          <Button size="sm" variant="ghost" onClick={() => command({ type: 'back' })} title="Back: restart this interval, or go to the previous one (B)">
            <RotateCcw className="size-3.5" /> Back
          </Button>
          <Button size="sm" variant="ghost" onClick={() => command({ type: 'skip' })} title="Skip to the next interval (Tab)">
            <ChevronsRight className="size-3.5" /> Skip
          </Button>
          <Button size="sm" variant="ghost" onClick={() => command({ type: 'extend', seconds: 30 })} title="Make this interval 30 s longer (E)">
            +30 s
          </Button>
        </div>
        <JourneyLine className="ml-auto" />
      </div>
    </div>
  )
}

/** The journey under the cockpit: how far along it this ride has come, and what's next. */
function JourneyTrack() {
  const course = useRide((s) => s.journeyCourse)
  const tick = useRide(courseTickOf)
  if (!course || !tick) return null
  const done = Math.max(0, Math.min(1, tick.progressM / Math.max(1, tick.lengthM)))
  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-1 rounded-full bg-panel-2" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${done * 100}%` }} />
        <div className="absolute -top-1 size-3 -translate-x-1/2 rounded-full border-2 border-panel bg-accent shadow" style={{ left: `${done * 100}%` }} />
      </div>
      <JourneyLine />
    </div>
  )
}

/** Where the journey has got to and what's next. */
function JourneyLine({ className }: { className?: string }) {
  const course = useRide((s) => s.journeyCourse)
  const tick = useRide(courseTickOf)
  const units = useSettings((s) => s.units)
  if (!course || !tick) return null
  const dist = (m: number) => `${formatLongDistance(m, units)} ${distanceUnit(units)}`
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-ink-dim', className)}>
      <span className="font-semibold text-ink">{course.name}</span>
      <span className="flex items-center gap-1.5">
        <MapPin className="size-3.5 text-accent" aria-hidden />
        {tick.next ? `${tick.next.name} in ${dist(tick.next.inM)}` : tick.finished ? `Arrived at ${course.end}` : `Heading back toward ${course.start}`}
      </span>
      <span className="tabular">{dist(Math.max(0, tick.lengthM - tick.progressM))} to go</span>
    </div>
  )
}

/**
 * On a workout: the interval now, large, top centre, with its target and the time left. `compact` is a little smaller
 * and leaves off what's next, for a picture whose riders ride up near it (a phone held sideways).
 */
export function IntervalCard({ compact = false }: { compact?: boolean }) {
  const label = useRide((s) => s.plan?.segmentLabel ?? 'Interval')
  const left = useRide((s) => (s.plan?.segmentRemainingS == null ? null : Math.ceil(s.plan.segmentRemainingS)))
  const elapsed = useRide((s) => s.plan?.segmentElapsedS ?? null)
  const target = useRide((s) => shownTargetW(s.plan))
  const range = useRide((s) => s.plan?.targetRangeW ?? null)
  // an FTP-test effort with ERG off: the average so far, which the FTP comes from, in place of a target
  const effort = useRide((s) => ergOffEffort(s.plan))
  const next = useRide((s) => s.plan?.nextLabel ?? null)
  const share = left !== null && elapsed !== null && left + elapsed > 0 ? elapsed / (left + elapsed) : null
  const soon = left !== null && left <= 10
  return (
    <div className={cn(glass, 'pointer-events-auto min-w-48 overflow-hidden px-4 pb-1.5 pt-1.5 text-center transition-colors', soon && 'border-accent')} data-testid="expanded-interval">
      <div className="eyebrow truncate text-[10px] text-ink-faint">{label}</div>
      <div className="flex items-baseline justify-center gap-2">
        <span className={cn('tabular font-display font-bold', compact ? 'text-2xl' : 'text-3xl', 'leading-none', soon && 'text-accent')}>{left === null ? '—' : formatDuration(left)}</span>
        {effort ? (
          <span className="tabular font-display text-lg font-semibold leading-none" style={{ color: 'var(--color-power)' }} data-testid="expanded-effort-avg">
            {effort.avgW ?? '—'}
            <span className="ml-0.5 text-xs text-ink-dim">W avg</span>
          </span>
        ) : (
          target !== null && (
            <span className="tabular font-display text-lg font-semibold leading-none" style={{ color: 'var(--color-power)' }}>
              {range ? `${range[0]}–${range[1]}` : target}
              <span className="ml-0.5 text-xs text-ink-dim">W</span>
            </span>
          )
        )}
      </div>
      {share !== null && (
        <div className="mx-auto mt-1 h-0.5 w-full rounded-full bg-panel-2" aria-hidden>
          <div className="h-0.5 rounded-full bg-accent" style={{ width: `${Math.min(1, share) * 100}%` }} />
        </div>
      )}
      {effort && (
        <div className="tabular mt-0.5 truncate text-[11px] text-ink-dim" data-testid="expanded-effort-projected">
          Projected FTP <b className="text-ink">{effort.projectedFtpW ?? '—'} W</b>
        </div>
      )}
      {next && !compact && <div className="mt-0.5 truncate text-[11px] text-ink-dim">Next: {next}</div>}
    </div>
  )
}

/**
 * What can't wait while the cue banner covers the interval card and the title (a sky with little room): the interval's
 * time left, and on a free-pace test effort the average so far and the FTP it projects, which show nowhere else; and
 * Paused. Nothing on a ride with none of them.
 */
export function IntervalChip() {
  const workout = useRide((s) => s.workout !== null)
  const left = useRide((s) => (s.plan?.segmentRemainingS == null ? null : Math.ceil(s.plan.segmentRemainingS)))
  const effort = useRide((s) => ergOffEffort(s.plan))
  const paused = useRide((s) => s.active && s.snapshot?.state === 'paused')
  if (!workout && !paused) return null
  // narrow, a word or two a line, so it takes little of the banner's width
  return (
    <div className="flex shrink-0 flex-col items-end justify-center border-l border-accent/30 pl-2 text-right leading-tight" data-testid="banner-interval">
      {paused && <span className="text-[11px] font-semibold text-warn">Paused</span>}
      {workout && <span className="tabular font-display text-lg font-bold leading-none">{left === null ? '—' : formatDuration(left)}</span>}
      {effort && (
        <>
          <span className="tabular mt-0.5 text-[11px] text-ink-dim">{effort.avgW ?? '—'} W avg</span>
          <span className="tabular text-[11px] text-ink-dim">FTP {effort.projectedFtpW ?? '—'} W</span>
        </>
      )}
    </div>
  )
}

const AHEAD_M = 2_000
const AHEAD_STEP_M = 25

/**
 * On a journey: the next 2 km of road as a profile in the map's grade colours, the grade now beside it. Only while the
 * rider rides that road: on scenery or a slope of the trainer's own, it isn't the road ahead.
 */
export function RoadAhead() {
  const course = useRide((s) => s.journeyCourse)
  const tick = useRide(courseTickOf)
  const road = useJourneyRoad()
  const units = useSettings((s) => s.units)
  // the profile is redrawn every 25 m, not every tick
  const step = tick ? Math.round(tick.positionM / AHEAD_STEP_M) : 0
  const reversed = tick?.reversed ?? false
  const pts = useMemo(() => {
    if (!course) return []
    const prof = course.route.profile
    const out: { d: number; ele: number; g: number }[] = []
    const from = step * AHEAD_STEP_M
    for (let d = 0; d <= AHEAD_M; d += AHEAD_STEP_M) {
      const m = reversed ? from - d : from + d
      if (m < 0 || m > course.lengthM) break
      const s = sampleAt(prof, m)
      out.push({ d, ele: s.ele, g: reversed ? -s.gradePct : s.gradePct })
    }
    return out
  }, [course, step, reversed])
  if (!road || !course || !tick || pts.length < 2) return null
  const W = 200
  const H = 40
  const lo = Math.min(...pts.map((p) => p.ele))
  const hi = Math.max(...pts.map((p) => p.ele))
  // at least 40 m of height, so a flat road doesn't look like a wall
  const span = Math.max(40, hi - lo)
  const x = (d: number) => (d / AHEAD_M) * W
  const y = (ele: number) => H - 4 - ((ele - lo) / span) * (H - 10)
  const rise = pts[pts.length - 1]!.ele - pts[0]!.ele
  const g = tick.gradePct
  return (
    <div className={cn(glass, 'pointer-events-auto w-52 px-2.5 pb-1.5 pt-1.5')} data-testid="expanded-road-ahead">
      <div className="flex items-baseline justify-between">
        <span className="eyebrow text-[10px] text-ink-faint">Road ahead</span>
        <span className="tabular font-display text-xl font-bold leading-none" style={{ color: gradeVar(gradeClass(g)) }}>
          {formatGrade(g)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-10 w-full" role="img" aria-label={`The next ${formatLongDistance(AHEAD_M, units, 0)} ${distanceUnit(units)} of road`}>
        {pts.slice(1).map((p, i) => {
          const a = pts[i]!
          return <polygon key={p.d} points={`${x(a.d)},${H} ${x(a.d)},${y(a.ele)} ${x(p.d)},${y(p.ele)} ${x(p.d)},${H}`} fill={gradeVar(gradeClass(p.g))} />
        })}
        <circle cx={x(0) + 3} cy={y(pts[0]!.ele)} r={3.5} fill="var(--color-ink)" stroke="var(--color-panel)" strokeWidth={1.5} />
      </svg>
      <div className="tabular flex justify-between text-[10px] text-ink-dim">
        <span>Now</span>
        <span>
          {rise >= 0 ? '+' : '−'}
          {Math.round(displayElevation(Math.abs(rise), units))} {elevationUnit(units)} in {formatLongDistance(AHEAD_M, units, 1)} {distanceUnit(units)}
        </span>
      </div>
    </div>
  )
}
