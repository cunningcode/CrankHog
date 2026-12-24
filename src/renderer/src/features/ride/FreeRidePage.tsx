import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, CheckCircle2, Minus, Plus } from 'lucide-react'
import type { Desired } from '@core/control/trainer-controller'
import { SLOPE_STEP } from '@core/ride/slope-step'
import type { TrainerMode } from '@shared/live'
import { useJourneyChoice } from '../../journeys/choice'
import { chooseRoad, dropRoadThisRide, endRoadDrop, nextRideOnJourney, useWantsRoad } from '../../journeys/road'
import { getRuntime } from '../../runtime/composition'
import { onShift } from '../../runtime/shifter'
import { useLive } from '../../stores/live'
import { rideStore, useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { MetricTile } from '../../ui/MetricTile'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { HudGrid } from '../../hud/HudGrid'
import { NowPlaying } from './NowPlaying'
import { RecordingBar } from './RecordingBar'
import { RideViews } from './RideViews'
import { WhereTo } from '../journeys/WhereTo'
import { GuardBanner } from './GuardBanner'
import { CueBanner } from './CueBanner'
import { FtpResultCard } from './FtpResultCard'
import { FriendGhostReadout } from './FriendGhostReadout'
import { RideWithFriendsLine, RidingWithFriends } from './RidingWithFriends'
import { SavedRideCard } from './SavedRideCard'
import { IceAxe } from '../missions/IceAxe'
import { missionsShown } from '../../missions/hoarfrost'
import { chooseRide } from './setup'

type Mode = Exclude<TrainerMode, 'idle'>
/** What the page shows: a mode of the trainer's own, or Road (a journey's grade, which reaches the trainer as a slope). */
type Shown = Mode | 'road'

interface Targets {
  erg: number
  resistance: number
  sim: number
  hr: number
}

const MODE_OPTIONS: { value: Shown; label: string; hint: string }[] = [
  { value: 'erg', label: 'ERG', hint: 'Trainer holds the target watts no matter your cadence' },
  { value: 'resistance', label: 'Level', hint: 'Fixed resistance; you choose the effort' },
  { value: 'sim', label: 'Slope', hint: 'Simulated gradient; shift gears like outside' },
  { value: 'road', label: 'Road', hint: 'The journey’s own gradient: feel its climbs and descents' },
  { value: 'hr', label: 'HR', hint: 'Trainer adjusts watts to hold your heart rate' },
]

const STEP: Record<Mode, { small: number; big: number; unit: string; min: number; max: number; decimals: number }> = {
  erg: { small: 5, big: 25, unit: 'W', min: 0, max: 1500, decimals: 0 },
  resistance: { small: 1, big: 5, unit: '%', min: 0, max: 100, decimals: 0 },
  sim: { ...SLOPE_STEP, unit: '%', min: -15, max: 20, decimals: 1 },
  hr: { small: 1, big: 5, unit: 'bpm', min: 90, max: 190, decimals: 0 },
}

function toDesired(mode: Mode, t: Targets): Desired {
  switch (mode) {
    case 'erg':
      return { mode: 'erg', watts: t.erg }
    case 'resistance':
      return { mode: 'resistance', pct: t.resistance }
    case 'sim':
      return { mode: 'sim', gradePct: t.sim }
    case 'hr':
      return { mode: 'hr', targetBpm: t.hr }
  }
}

function initialFromController(): { mode: Mode; targets: Targets } {
  const d = getRuntime().controller.snapshot.desired
  const targets: Targets = { erg: 150, resistance: 20, sim: 0, hr: 135 }
  if (d.mode === 'erg') targets.erg = d.watts
  if (d.mode === 'resistance') targets.resistance = d.pct
  if (d.mode === 'sim') targets.sim = d.gradePct
  if (d.mode === 'hr') targets.hr = d.targetBpm
  // A fresh free ride starts like a normal bike: a light fixed level, not ERG.
  return { mode: d.mode === 'idle' ? 'resistance' : d.mode, targets }
}

/**
 * Whether Road is offered: on a journey the ride really rides (never scenery, never "No journey"), the one recording
 * or, before it starts, the one Where to? will start.
 */
function useRoadOffered(): boolean {
  const recording = useRide((s) => s.active)
  const riding = useRide((s) => !!s.plan?.journey && !s.plan.journey.scenery)
  const prefs = useSettings((s) => s.journeys)
  const choice = useJourneyChoice()
  return recording ? riding : nextRideOnJourney(prefs, choice)
}

/** The grade Road has the trainer on now: the road's under the dot while a ride records, flat before. */
function roadGradeNow(): number {
  const { active, plan } = rideStore.getState()
  return active && plan?.journey && !plan.journey.scenery ? plan.journey.gradePct : 0
}

export function FreeRidePage() {
  const [{ mode, targets }, setState] = useState(initialFromController)
  const trainerConnected = useLive((f) => f.trainer.connected)
  const recording = useRide((s) => s.active)
  // a free ride on a journey starts in Road, unless the rider picked another mode (journeys/road.ts)
  const offered = useRoadOffered()
  const road = useWantsRoad() && offered
  const shown: Shown = road ? 'road' : mode

  // Push the desired state to the controller whenever it changes, and again when a ride starts or ends. In Road the
  // ride's journey then sets the grade every tick (src/core/journeys/layer.ts); before the ride, the road is flat.
  useEffect(() => {
    getRuntime().controller.setDesired(road ? { mode: 'sim', gradePct: roadGradeNow() } : toDesired(mode, targets))
  }, [road, mode, targets, recording])
  // Leaving the page with nothing recording lets the trainer go, rather than holding ERG (or chasing a heart rate) with no one watching,
  // and a drop from Road to Slope for a ride that never started goes with it.
  useEffect(
    () => () => {
      if (rideStore.getState().active) return
      getRuntime().controller.setDesired({ mode: 'idle' })
      endRoadDrop()
    },
    [],
  )

  const choose = (next: Shown) => {
    if (next === 'road') return chooseRoad(true)
    // another mode on a journey is remembered over Road until the rider picks Road again
    if (offered) chooseRoad(false)
    setState((s) => ({ ...s, mode: next }))
  }

  // ↑/↓ in Road drops this ride to Slope at the grade the rider is on (Ray's call), then moves it as Slope does; the
  // next ride starts in Road again unless the rider picked another mode from the switch
  const nudge = (delta: number) => {
    const from = road ? Math.round(roadGradeNow() * 10) / 10 : null
    if (road) dropRoadThisRide()
    setState((s) => {
      const m: Mode = from === null ? s.mode : 'sim'
      const st = STEP[m]
      const at = from ?? s.targets[m]
      const next = Math.round(Math.min(st.max, Math.max(st.min, at + delta)) * 10 ** st.decimals) / 10 ** st.decimals
      return { mode: m, targets: { ...s.targets, [m]: next } }
    })
  }

  // Keyboard: ↑/↓ small step, Shift for big step, M cycles mode.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const st = STEP[road ? 'sim' : mode]
      if (e.key === 'ArrowUp') nudge(e.shiftKey ? st.big : st.small)
      else if (e.key === 'ArrowDown') nudge(-(e.shiftKey ? st.big : st.small))
      else if (e.key === 'm' || e.key === 'M') {
        const order: Shown[] = offered ? ['erg', 'resistance', 'sim', 'road', 'hr'] : ['erg', 'resistance', 'sim', 'hr']
        choose(order[(order.indexOf(shown) + 1) % order.length]!)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    // a shifter's + and − are ↑ and ↓
    const offShift = onShift((d) => {
      const st = STEP[road ? 'sim' : mode]
      nudge(d === 'up' ? st.small : -st.small)
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      offShift()
    }
  })

  const st = STEP[road ? 'sim' : mode]
  const value = targets[mode]

  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-10">
      <PageHeader
        title="Just ride"
        subtitle="No plan, just pedals. Switch modes any time."
        actions={
          <>
            {!recording && (
              <Button variant="ghost" size="sm" onClick={() => chooseRide(null)} data-testid="change-ride">
                <ArrowLeft className="size-3.5" /> Change ride type
              </Button>
            )}
            <NowPlaying />
            <Segmented ariaLabel="Trainer mode" value={shown} onChange={choose} options={offered ? MODE_OPTIONS : MODE_OPTIONS.filter((o) => o.value !== 'road')} />
          </>
        }
      />

      {!trainerConnected && (
        <div className="mb-4 flex items-center justify-between rounded-2xl border border-warn/40 bg-warn/10 px-5 py-3 text-sm">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-warn" /> No trainer connected. You can still see sensor data.
          </span>
          <Button asChild size="sm">
            <Link to="/devices">Connect devices</Link>
          </Button>
        </div>
      )}
      <div className="mb-4 empty:hidden">
        <GuardBanner />
      </div>
      {!recording && (
        <div className="mb-4 space-y-3">
          <WhereTo />
          <RideWithFriendsLine />
        </div>
      )}
      <div className="mb-4 space-y-3">
        <CueBanner />
        <div className="relative">
          <RideViews />
          {/* stuck in the corner of the road before the ride: Operation Hoarfrost */}
          {!recording && missionsShown() && <IceAxe className="absolute right-1.5 bottom-1.5" />}
        </div>
        <FriendGhostReadout />
        <RidingWithFriends />
        <FtpResultCard />
        <SavedRideCard />
        <RecordingBar />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]" data-snap>
        <PowerHero />
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-5" data-testid="target-panel">
          <div className="eyebrow text-ink-faint">
            {road ? 'Road gradient' : mode === 'erg' ? 'ERG target' : mode === 'resistance' ? 'Resistance level' : mode === 'sim' ? 'Gradient' : 'Target heart rate'}
          </div>
          <div className="flex flex-1 items-center justify-center gap-2 py-4 sm:gap-4">
            <Button size="icon" variant="secondary" aria-label="Decrease a lot" onClick={() => nudge(-st.big)} className="max-sm:hidden">
              <Minus className="size-5" />
              <Minus className="-ml-3 size-5" />
            </Button>
            <Button size="icon" variant="secondary" aria-label="Decrease" onClick={() => nudge(-st.small)}>
              <Minus className="size-5" />
            </Button>
            <div className="min-w-36 text-center sm:min-w-44">
              <span className="tabular font-display text-7xl font-bold" data-testid="target-value">
                {road ? <RoadGrade /> : value.toFixed(st.decimals)}
              </span>
              <span className="ml-2 text-lg text-ink-dim">{st.unit}</span>
            </div>
            <Button size="icon" variant="secondary" aria-label="Increase" onClick={() => nudge(st.small)}>
              <Plus className="size-5" />
            </Button>
            <Button size="icon" variant="secondary" aria-label="Increase a lot" onClick={() => nudge(st.big)} className="max-sm:hidden">
              <Plus className="size-5" />
              <Plus className="-ml-3 size-5" />
            </Button>
          </div>
          <SentToTrainer mode={road ? 'sim' : mode} road={road} />
          <div className="mt-3 text-center text-[11px] text-ink-faint" data-snap-hide>
            {road ? (
              <>↑/↓ drops to Slope from here · M switches mode</>
            ) : (
              <>
                ↑/↓ ±{st.small}
                {st.unit} · Shift ±{st.big}
                {st.unit} · M switches mode
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <HudGrid view="free" />
      </div>
    </div>
  )
}

function PowerHero() {
  const power3s = useLive((f) => f.power3s)
  const target = useLive((f) => f.trainer.targetW)
  const mode = useLive((f) => f.trainer.mode)
  const source = useLive((f) => f.sources.power)
  const delta = power3s !== null && target !== null && mode === 'erg' ? power3s - target : null
  const band = target !== null ? Math.max(5, target * 0.05) : 0
  const state = delta === null ? null : Math.abs(delta) <= band ? 'on' : delta < 0 ? 'low' : 'high'
  return (
    <MetricTile
      label="Power · 3 s"
      value={power3s}
      unit="W"
      size="xl"
      testId="power"
      accent="var(--color-power)"
      status={state && <ComplianceChip state={state} delta={delta!} />}
      sub={
        <span className="flex gap-4">
          {target !== null && mode === 'erg' && (
            <span>
              Target <span className="tabular text-ink">{target} W</span>
            </span>
          )}
          {source && <span className="text-ink-faint">from {source}</span>}
        </span>
      }
    />
  )
}

/** ERG compliance: status colour always paired with an icon and a label. */
function ComplianceChip({ state, delta }: { state: 'on' | 'low' | 'high'; delta: number }) {
  const Icon = state === 'on' ? CheckCircle2 : state === 'low' ? ArrowDown : ArrowUp
  const cls = state === 'on' ? 'text-good border-good/40 bg-good/10' : state === 'low' ? 'text-bad border-bad/40 bg-bad/10' : 'text-warn border-warn/40 bg-warn/10'
  const text = state === 'on' ? 'On target' : `${delta > 0 ? '+' : ''}${delta} W`
  return (
    <span className={cn('flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', cls)} data-testid="compliance">
      <Icon className="size-3.5" /> {text}
    </span>
  )
}

/** Road's grade: the road's under the dot while a ride records; before it, the trainer waits on a flat road. */
function RoadGrade() {
  const g = useRide((s) => (s.active && s.plan?.journey?.trainerOnRoad ? s.plan.journey.gradePct : 0))
  return <>{g.toFixed(1)}</>
}

function SentToTrainer({ mode, road = false }: { mode: Mode; road?: boolean }) {
  const grade = useLive((f) => f.trainer.gradePct)
  const raw = useLive((f) => f.trainer.rawGradePct)
  const resistance = useLive((f) => f.trainer.resistancePct)
  const target = useLive((f) => f.trainer.targetW)
  const intensity = useLive((f) => f.trainer.intensityPct)
  const powerMatch = useLive((f) => f.trainer.powerMatch)
  const recording = useRide((s) => s.active)
  let text = ''
  if (road && !recording) text = 'Flat until you start, then the road’s gradient'
  else if (mode === 'sim' && grade !== null) text = raw !== null && Math.abs(raw - grade) >= 0.05 ? `Trainer feels ${grade.toFixed(1)} % (slope scaling)` : `Trainer at ${grade.toFixed(1)} %`
  if (mode === 'resistance' && resistance !== null) text = `Resistance ${resistance.toFixed(0)} %`
  if ((mode === 'erg' || mode === 'hr') && target !== null) {
    const pm = powerMatch !== null && Math.abs(powerMatch - 1) >= 0.005 ? `, PowerMatch ${powerMatch > 1 ? '+' : ''}${((powerMatch - 1) * 100).toFixed(1)} %` : ''
    text = `Trainer asked for ${target} W${intensity !== 100 ? ` (${intensity} % intensity)` : ''}${pm}`
  }
  return <div className="h-5 text-center text-xs text-ink-dim">{text}</div>
}

