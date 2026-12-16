import { useEffect, useState } from 'react'
import { Cog } from 'lucide-react'
import { GEAR_COUNT } from '@core/control/gears'
import { gearStore, useGear } from '../../stores/gear'

const SHOW_MS = 2500

/** "Gear 14 of 24" for a moment after each shift, over everything (the full-window ride too). */
export function GearChip() {
  const gear = useGear((s) => s.gear)
  const changedAt = useGear((s) => s.changedAt)
  const [shownFor, setShownFor] = useState(0)
  useEffect(() => {
    if (changedAt === 0) return
    const left = changedAt + SHOW_MS - Date.now()
    if (left <= 0) return
    const show = setTimeout(() => setShownFor(changedAt), 0)
    const hide = setTimeout(() => setShownFor((at) => (at === gearStore.getState().changedAt && at === changedAt ? 0 : at)), left)
    return () => {
      clearTimeout(show)
      clearTimeout(hide)
    }
  }, [changedAt])
  if (shownFor === 0 || shownFor !== changedAt) return null
  return (
    <div className="pointer-events-none fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-[75] -translate-x-1/2" role="status" aria-live="polite" data-testid="gear-chip">
      <div className="flex items-center gap-2 rounded-full border border-line-strong bg-panel-2 px-4 py-2 shadow-xl">
        <Cog className="size-4 text-accent" />
        <span className="tabular text-sm font-semibold">Gear {gear}</span>
        <span className="text-xs text-ink-dim">of {GEAR_COUNT}</span>
      </div>
    </div>
  )
}

