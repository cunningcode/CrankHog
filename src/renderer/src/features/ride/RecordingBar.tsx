import { Circle } from 'lucide-react'
import type { RidePlan } from '@core/ride/plan'
import { getRuntime } from '../../runtime/composition'
import { pushToast, useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { useRequiredUpdate } from '../../stores/updates'
import { UpdateGateBar } from '../updates/UpdateGate'
import { Button } from '../../ui/Button'
import { formatDuration } from '../../ui/format'
import { distanceUnit, formatLongDistanceFixed } from '@core/units'
import { RideButtons } from './RideButtons'

/** Start/pause/lap/finish controls plus the running ride totals. */
/**
 * `compact` (a live bout's footer): on a narrow window only the state, moving time and buttons, so the fight keeps its
 * room; 'tight' looks that way whatever the window's width (the bout's short side column, a phone held sideways).
 */
export function RecordingBar({ plan, startLabel = 'Start recording', compact = false }: { plan?: () => RidePlan; startLabel?: string; compact?: boolean | 'tight' }) {
  const active = useRide((s) => s.active)
  const state = useRide((s) => s.snapshot?.state ?? 'idle')
  const moving = useRide((s) => s.snapshot?.movingS ?? 0)
  const distance = useRide((s) => s.snapshot?.distanceM ?? 0)
  const np = useRide((s) => s.snapshot?.np ?? null)
  const tss = useRide((s) => s.snapshot?.tss ?? null)
  const kj = useRide((s) => s.snapshot?.kj ?? 0)
  const wbal = useRide((s) => s.snapshot?.wbalPct ?? null)
  const units = useSettings((s) => s.units)
  const rt = getRuntime()
  const waiting = state === 'waiting'
  const update = useRequiredUpdate({ check: !active })

  if (!active && update) return <UpdateGateBar update={update} />
  if (!active) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-3 md:px-5">
        <div className="text-sm text-ink-dim">Not recording. Everything you do on the trainer still shows live.</div>
        <Button variant="primary" onClick={() => void rt.rides.start({ plan: plan?.() }).catch((e: unknown) => pushToast({ tone: 'info', title: e instanceof Error ? e.message : String(e) }))} data-testid="start-ride">
          <Circle className="size-3.5 fill-current" /> {startLabel}
        </Button>
      </div>
    )
  }

  return (
    <div
      className={`flex flex-wrap items-center rounded-2xl border border-accent/40 bg-accent/5 ${compact === 'tight' ? 'gap-x-2 gap-y-1 px-3 py-1' : compact ? 'gap-x-2 gap-y-1 px-3 py-1 md:gap-x-4 md:px-5 md:py-2' : 'gap-x-6 gap-y-3 px-4 py-3 md:px-5'}`}
      data-testid="recording-bar"
    >
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className={waiting ? 'size-2.5 rounded-full bg-ink-faint' : state === 'paused' ? 'size-2.5 rounded-full bg-warn' : 'size-2.5 animate-pulse rounded-full bg-bad'} />
        <span data-testid="ride-state">{waiting ? 'Start pedaling to begin' : state === 'paused' ? 'Paused' : 'Recording'}</span>
      </div>
      <Stat label="Moving" value={formatDuration(moving)} testId="ride-moving" bare={!!compact} tight={compact === 'tight'} />
      <div className={compact === 'tight' ? 'hidden' : compact ? 'contents max-md:hidden' : 'contents'}>
        <Stat label="Distance" value={`${formatLongDistanceFixed(distance, units, 2)} ${distanceUnit(units)}`} />
        <Stat label="NP" value={np === null ? '—' : `${np} W`} />
        <Stat label="TSS" value={tss === null ? '—' : tss.toFixed(0)} />
        <Stat label="Work" value={`${kj} kJ`} />
        {wbal !== null && <Stat label="W′bal" value={`${wbal} %`} />}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <RideButtons compact={compact} />
      </div>
    </div>
  )
}

/** `bare`: the label left off on a narrow window, the value alone. */
function Stat({ label, value, testId, bare = false, tight = false }: { label: string; value: string; testId?: string; bare?: boolean; tight?: boolean }) {
  return (
    <div className="text-sm">
      <span className={tight ? 'sr-only' : bare ? 'text-ink-faint max-md:sr-only' : 'text-ink-faint'}>{label} </span>
      <span className="tabular font-semibold" data-testid={testId}>
        {value}
      </span>
    </div>
  )
}
