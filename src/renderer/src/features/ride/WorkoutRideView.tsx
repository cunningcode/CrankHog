import { useEffect, useMemo } from 'react'
import { shownTargetW, type ErgOffDesired } from '@core/ride/plan'
import { SLOPE_STEP } from '@core/ride/slope-step'
import { ArrowDown, ArrowUp, CheckCircle2, ChevronsRight, Minus, Mountain, Plus, RotateCcw, TimerReset, Trophy } from 'lucide-react'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { dialogOpen } from '../../app/hotkeys'
import { getRuntime } from '../../runtime/composition'
import { onShift } from '../../runtime/shifter'
import { useLive } from '../../stores/live'
import { useRide } from '../../stores/ride'
import { useRpmOff } from './rpm-off'
import { Button } from '../../ui/Button'
import { MetricTile } from '../../ui/MetricTile'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { hrZoneVar } from '../../ui/zones'
import { useHrBottoms } from '../../db/use-athlete'
import { profileBlocks } from '../../workouts/profile'
import { HudGrid } from '../../hud/HudGrid'
import { RideViews } from './RideViews'
import { FinishTime } from './FinishTime'
import { GuardBanner } from './GuardBanner'
import { CueBanner } from './CueBanner'
import { HeartRateTile } from './HeartRateTile'
import { FriendGhostReadout } from './FriendGhostReadout'
import { RidingWithFriends } from './RidingWithFriends'
import { NowPlaying } from './NowPlaying'
import { RecordingBar } from './RecordingBar'
import { RescueBanner } from './RescueBanner'

type Mode = 'erg' | 'resistance' | 'sim'
type Level = Exclude<Mode, 'erg'>

const MODES = [
  { value: 'erg' as const, label: 'ERG', hint: 'The trainer holds each target for you' },
  { value: 'resistance' as const, label: 'Level', hint: 'Fixed resistance: you make the watts (↑/↓ to change)' },
  { value: 'sim' as const, label: 'Slope', hint: 'A virtual gradient: shift gears to hit the targets' },
]
const NUDGE: Record<Level, { small: number; big: number; unit: string }> = {
  resistance: { small: 5, big: 20, unit: '%' },
  sim: { ...SLOPE_STEP, unit: '%' },
}

/** The rider's level or slope, else the road under an ERG-off step; null while ERG holds a target. */
const levelOf = (plan: { manual?: ErgOffDesired | null; road?: ErgOffDesired | null } | null): ErgOffDesired | null => plan?.manual ?? plan?.road ?? null

const command = (cmd: Parameters<ReturnType<typeof getRuntime>['rides']['command']>[0]) => getRuntime().rides.command(cmd)

/** The in-ride HUD for structured workouts and FTP tests. */
export function WorkoutRideView() {
  const workout = useRide((s) => s.workout)
  const name = useRide((s) => s.snapshot?.name ?? workout?.plan.name ?? '')
  // From the plan's tick, which the runner republishes right after a command, so the switch follows a click.
  const mode: Mode = useRide((s) => s.plan?.manual?.mode ?? 'erg')
  const level = useRide((s) => levelOf(s.plan)?.mode ?? null)
  const value = useRide((s) => {
    const l = levelOf(s.plan)
    return l === null ? null : l.mode === 'resistance' ? l.pct : l.gradePct
  })
  useWorkoutHotkeys(mode, level)

  if (!workout) return null
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 md:px-8 pb-10 pt-6 md:pt-14">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">{name}</h1>
          <Progress />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <NowPlaying />
          <Segmented ariaLabel="Trainer mode" value={mode} onChange={(m) => command({ type: 'mode', mode: m })} options={MODES} />
          {level && value !== null ? <ManualLevel mode={level} value={value} ergOff={mode === 'erg'} /> : <Intensity />}
        </div>
      </div>

      <GuardBanner />
      <CueBanner />
      <RideViews />
      <FriendGhostReadout />
      <RidingWithFriends />
      <RescueBanner />
      <FinishedBanner />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-snap>
        <IntervalTile />
        <PowerTile />
        <CadenceTile />
        <HeartRateTile size="lg" testId="heart-rate" />
      </div>
      <EffortRow />

      <div className="rounded-2xl border border-line bg-panel p-4" data-snap>
        <ChartWithControls />
      </div>

      <HudGrid view="workout" />
      <RecordingBar />
    </div>
  )
}

function Progress() {
  const elapsed = useRide((s) => s.snapshot?.elapsedS ?? 0)
  const remaining = useRide((s) => s.plan?.remainingS ?? null)
  return (
    <div className="tabular text-sm text-ink-dim" data-testid="workout-progress">
      {formatDuration(elapsed)} elapsed{remaining !== null && ` · ${formatDuration(remaining)} to go`}
      <FinishTime />
    </div>
  )
}

function Intensity() {
  const pct = useLive((f) => f.trainer.intensityPct)
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line bg-panel px-1.5 py-1" title="Intensity (↑/↓, Shift for 5 %)">
      <Button size="iconSm" variant="ghost" aria-label="Easier by 1 %" onClick={() => command({ type: 'intensity', deltaPct: -1 })}>
        <Minus className="size-4" />
      </Button>
      <span className={cn('tabular w-14 text-center text-sm font-semibold', pct !== 100 && 'text-accent')} data-testid="intensity">
        {pct} %
      </span>
      <Button size="iconSm" variant="ghost" aria-label="Harder by 1 %" onClick={() => command({ type: 'intensity', deltaPct: 1 })}>
        <Plus className="size-4" />
      </Button>
    </div>
  )
}

/**
 * Level or slope: the rider's own in place of ERG, or (`ergOff`) the road under a free ride or test effort. On a
 * journey that road is the journey's (Road): ↑/↓ drops the block to a slope of the rider's own, and Road takes it back,
 * as it does a Level or Slope picked from the switch.
 */
function ManualLevel({ mode, value, ergOff }: { mode: Level; value: number; ergOff: boolean }) {
  const n = NUDGE[mode]
  const onRoad = useRide((s) => s.plan?.journey?.trainerOnRoad === true)
  // off the journey's road on a block that could ride it (↑/↓, or Level or Slope from the switch): the way back
  const leftRoad = useRide((s) => s.plan?.leftRoad === true && !!s.plan.journey && !s.plan.journey.scenery)
  const what = onRoad ? 'The journey’s gradient (↑/↓ drops to a slope of your own for this block)' : `${mode === 'resistance' ? 'Resistance level' : 'Virtual gradient'} (↑/↓, Shift for more)`
  return (
    <div
      className="flex items-center gap-1 rounded-xl border border-line bg-panel px-1.5 py-1"
      title={ergOff ? `ERG is off for this block. ${what}` : what}
      data-testid="trainer-level"
    >
      {ergOff && (
        <span className="pl-1.5 text-xs text-ink-faint" data-testid="trainer-level-kind">
          {onRoad ? 'Road' : mode === 'sim' ? 'Slope' : 'Level'}
        </span>
      )}
      <Button size="iconSm" variant="ghost" aria-label="Easier" onClick={() => command({ type: 'nudge', delta: -n.small })}>
        <Minus className="size-4" />
      </Button>
      <span className="tabular w-16 text-center text-sm font-semibold" data-testid="trainer-level-value">
        {mode === 'sim' ? value.toFixed(1) : value} {n.unit}
      </span>
      <Button size="iconSm" variant="ghost" aria-label="Harder" onClick={() => command({ type: 'nudge', delta: n.small })}>
        <Plus className="size-4" />
      </Button>
      {leftRoad && (
        <Button size="sm" variant="ghost" onClick={() => command({ type: 'mode', mode: 'road' })} title="Back to the workout as written, on the journey’s gradient" data-testid="back-to-road">
          <Mountain className="size-3.5" /> Road
        </Button>
      )}
    </div>
  )
}

function IntervalTile() {
  const label = useRide((s) => s.plan?.segmentLabel ?? '—')
  const remaining = useRide((s) => (s.plan?.segmentRemainingS === null || s.plan?.segmentRemainingS === undefined ? null : Math.ceil(s.plan.segmentRemainingS)))
  const next = useRide((s) => s.plan?.nextLabel ?? null)
  const soon = remaining !== null && remaining <= 10
  return (
    <MetricTile
      label={label}
      value={remaining === null ? null : formatDuration(remaining)}
      size="lg"
      testId="interval-remaining"
      className={cn(soon && 'border-accent/60')}
      sub={next ? <span data-testid="next-interval">Next: {next}</span> : undefined}
    />
  )
}

/** The live power, big, with the target it should match underneath (none in an FTP-test effort with ERG off: the effort tile has its pace). */
function PowerTile() {
  const p3 = useLive((f) => f.power3s)
  const target = useRide((s) => shownTargetW(s.plan))
  const range = useRide((s) => s.plan?.targetRangeW ?? null)
  const ftpW = useRide((s) => s.workout?.plan.ftpW ?? 0)
  const effort = useRide((s) => !!s.plan?.effort)
  const pct = target !== null && ftpW > 0 ? `${Math.round((target / ftpW) * 100)} % FTP` : null
  const rpmOff = useRpmOff()
  return (
    <MetricTile
      label="Power · 3 s"
      value={p3}
      unit="W"
      size="lg"
      accent="var(--color-power)"
      testId="power"
      status={target !== null && !effort ? <Compliance power={p3} target={target} rpmOff={rpmOff} /> : undefined}
      sub={
        target === null ? (
          'ERG off: your call'
        ) : (
          <span className="tabular" data-testid="target">
            Target <b className="text-ink" data-testid="target-value">{target}</b> W{pct && ` · ${pct}`}
            {range && ` · ${range[0]}–${range[1]} W`}
          </span>
        )
      }
    />
  )
}

function CadenceTile() {
  const cadence = useLive((f) => f.cadence)
  const want = useRide((s) => s.plan?.cadence ?? null)
  const sub = want ? (want.low !== undefined && want.high !== undefined ? `Target ${want.low}–${want.high} rpm` : want.rpm !== undefined ? `Target ${want.rpm} rpm` : undefined) : undefined
  return <MetricTile label="Cadence" value={cadence === null ? null : Math.round(cadence)} unit="rpm" size="lg" accent="var(--color-cadence)" testId="cadence" sub={sub} />
}

/** FTP tests: the effort's average and projection, in its own row during the effort. */
function EffortRow() {
  const effort = useRide((s) => !!s.plan?.effort)
  return effort ? <EffortTile /> : null
}

function EffortTile() {
  const e = useRide((s) => s.plan?.effort)!
  const p3 = useLive((f) => f.power3s)
  const lo = e.targetW === null ? null : Math.round(e.targetW * 0.97)
  const hi = e.targetW === null ? null : Math.round(e.targetW * 1.03)
  const pos = lo !== null && hi !== null && p3 !== null ? Math.max(0, Math.min(1, (p3 - lo * 0.9) / (hi * 1.1 - lo * 0.9))) : null
  return (
    <div className="flex flex-col rounded-2xl border border-accent/50 bg-accent/5 px-5 py-4" data-testid="ftp-effort">
      <div className="flex items-center gap-2 eyebrow text-ink-faint">
        <Trophy className="size-3.5 text-accent" /> {e.label}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="tabular font-display text-6xl font-bold leading-none">{e.avgW ?? '—'}</span>
        <span className="text-sm text-ink-dim">W average</span>
      </div>
      <div className="tabular mt-2 text-sm text-ink-dim">
        Projected FTP <b className="text-ink">{e.projectedFtpW ?? '—'} W</b>
        {e.targetW !== null && (
          <>
            {' '}
            · pace {lo}–{hi} W
          </>
        )}
      </div>
      {pos !== null && (
        <div className="relative mt-3 h-2 rounded-full bg-panel-3" aria-hidden>
          <div className="absolute inset-y-0 rounded-full bg-good/40" style={{ left: `${((lo! - lo! * 0.9) / (hi! * 1.1 - lo! * 0.9)) * 100}%`, right: `${100 - ((hi! - lo! * 0.9) / (hi! * 1.1 - lo! * 0.9)) * 100}%` }} />
          <div className="absolute -top-1 h-4 w-1 rounded bg-ink" style={{ left: `calc(${pos * 100}% - 2px)` }} />
        </div>
      )}
    </div>
  )
}


/** On target / under / over, as an icon + label (never colour alone). The watts on target off the step's cadence aren't on target: it says which way to spin. */
function Compliance({ power, target, rpmOff }: { power: number | null; target: number; rpmOff: 'high' | 'low' | null }) {
  if (power === null || target <= 0) return null
  const d = (power - target) / target
  const [Icon, text, tone] =
    Math.abs(d) <= 0.05
      ? rpmOff
        ? [rpmOff === 'high' ? ArrowDown : ArrowUp, rpmOff === 'high' ? 'Spin slower' : 'Spin faster', 'text-warn']
        : [CheckCircle2, 'On target', 'text-good']
      : d < 0
        ? [ArrowDown, 'Under', 'text-warn']
        : [ArrowUp, 'Over', 'text-ink-dim']
  return (
    <span className={cn('flex items-center gap-1 text-xs font-medium', tone)} data-testid="compliance">
      <Icon className="size-3.5" /> {text}
    </span>
  )
}

function ChartWithControls() {
  const workout = useRide((s) => s.workout)!
  const actual = useRide((s) => s.actual)
  const actualHr = useRide((s) => s.actualHr)
  const hasHr = useRide((s) => !!s.actualHr?.some((v) => v !== null && v > 0))
  const hrBottoms = useHrBottoms()
  const cursor = useRide((s) => s.plan?.positionS ?? null)
  const ftpW = useRide((s) => s.workout?.plan.ftpW ?? 0)
  const blocks = useMemo(() => profileBlocks(workout.plan.timeline, ftpW), [workout, ftpW])
  return (
    <div>
      {hasHr && <ChartKey />}
      <WorkoutChart
        blocks={blocks}
        durationS={workout.plan.timeline.durationS}
        ftpW={ftpW}
        actual={actual ?? undefined}
        hr={actualHr ?? undefined}
        hrBottoms={hrBottoms}
        cursorS={cursor}
        height={170}
        title={hasHr ? 'Workout profile with your power and heart rate' : 'Workout profile with your power'}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2" data-snap-hide>
        <Button size="sm" variant="ghost" onClick={() => command({ type: 'back' })} title="Back: restart this interval, or go to the previous one (B)">
          <RotateCcw className="size-3.5" /> Back
        </Button>
        <Button size="sm" variant="ghost" onClick={() => command({ type: 'skip' })} title="Skip to the next interval (Tab)" data-testid="skip-interval">
          <ChevronsRight className="size-3.5" /> Skip
        </Button>
        <Button size="sm" variant="ghost" onClick={() => command({ type: 'extend', seconds: 30 })} title="Make this interval 30 s longer (E)">
          <TimerReset className="size-3.5" /> +30 s
        </Button>
        <span className="ml-auto text-xs text-ink-faint">Space pause · Tab skip · B back · E +30 s · ↑/↓ intensity · M mode · L lap</span>
      </div>
    </div>
  )
}

/** What the chart's two lines are, once heart rate is on it: power in ink, heart rate in its zones' colours. */
function ChartKey() {
  return (
    <div className="mb-1 flex flex-wrap justify-end gap-x-4 gap-y-1 text-xs text-ink-dim" data-testid="chart-key">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-0.5 w-4 rounded-full bg-ink" /> Your power
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="flex gap-px">
          {[0, 1, 2, 3, 4].map((z) => (
            <span key={z} className="h-0.5 w-1 rounded-full" style={{ background: hrZoneVar(z) }} />
          ))}
        </span>
        Heart rate in its zones, bpm on the right
      </span>
    </div>
  )
}

function FinishedBanner() {
  const finished = useRide((s) => s.planFinished)
  if (!finished) return null
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-good/40 bg-good/5 px-5 py-3 text-sm" role="status" data-testid="workout-complete">
      <CheckCircle2 className="size-4 text-good" /> Workout complete. Spin easy as long as you like, then press Finish to save.
    </div>
  )
}

/** Workout keys: Tab skip, B back, E extend, ↑/↓ (and a shifter's + and −) intensity (or level/slope), M cycles mode. None while a dialog is open. */
function useWorkoutHotkeys(mode: Mode, level: Level | null) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey || dialogOpen()) return
      const big = e.shiftKey
      if (e.key === 'Tab') command({ type: 'skip' })
      else if (e.key === 'b' || e.key === 'B') command({ type: 'back' })
      else if (e.key === 'e' || e.key === 'E') command({ type: 'extend', seconds: 30 })
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const sign = e.key === 'ArrowUp' ? 1 : -1
        if (level) command({ type: 'nudge', delta: sign * (big ? NUDGE[level].big : NUDGE[level].small) })
        else command({ type: 'intensity', deltaPct: sign * (big ? 5 : 1) })
      } else if (e.key === 'm' || e.key === 'M') {
        const order: Mode[] = ['erg', 'resistance', 'sim']
        command({ type: 'mode', mode: order[(order.indexOf(mode) + 1) % order.length]! })
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    // a shifter's + and − are ↑ and ↓
    const offShift = onShift((d) => {
      if (dialogOpen()) return
      const sign = d === 'up' ? 1 : -1
      if (level) command({ type: 'nudge', delta: sign * NUDGE[level].small })
      else command({ type: 'intensity', deltaPct: sign })
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      offShift()
    }
  }, [mode, level])
}
