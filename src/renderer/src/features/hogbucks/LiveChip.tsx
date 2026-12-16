import { payFor, ZONE_SHORT } from '@core/hogbucks/rates'
import { useCloud } from '../../cloud/runtime'
import { useLiveHogbucks } from '../../hogbucks/live'
import { useHogbucks } from '../../hogbucks/store'
import { useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { useIdle } from '../../ui/use-idle'
import { HogCoin } from './HogCoin'
import { hrZoneVar } from '../../ui/zones'

/**
 * The ride screen's Hogbucks counter: this ride's so far and what a minute pays now, tinted by the zone. Low key, as
 * Ray asked: by default it shows with the controls when the pointer moves and fades with them (`hogbucks.liveChip`
 * 'peek'), or always, or never, as the piggy bank's switch says (per device). Signed-in rides only.
 */
export function LiveChip({ idle: idleFromParent, className }: { idle?: boolean; className?: string }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const mode = useSettings((s) => s.hogbucks.liveChip)
  const active = useRide((s) => s.active)
  const counting = useRide((s) => s.rideId) === useLiveHogbucks((s) => s.rideId)
  const zoneS = useLiveHogbucks((s) => s.zoneS)
  const zone = useLiveHogbucks((s) => s.zone)
  const rates = useHogbucks((s) => s.me?.rates ?? null)
  const ownIdle = useIdle(3_000)
  const idle = idleFromParent ?? ownIdle
  if (!signedIn || !active || !counting || mode === 'off' || !rates) return null
  const hidden = mode === 'peek' && idle
  const so = payFor(zoneS, rates)
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2/90 px-2.5 py-1 text-xs transition-opacity duration-500',
        hidden ? 'pointer-events-none opacity-0' : 'opacity-100',
        className,
      )}
      data-testid="hogbucks-live"
      aria-hidden={hidden || undefined}
      title="Hogbucks this ride, and what a minute pays now"
    >
      <HogCoin className="size-3.5" />
      <span className="font-display font-semibold tabular-nums">+{so}</span>
      {zone !== null && (
        <span className="inline-flex items-center gap-1 text-ink-dim">
          <span className="size-2 rounded-sm" style={{ background: hrZoneVar(zone) }} aria-hidden />+{rates[zone]}/min · {ZONE_SHORT[zone]}
        </span>
      )}
    </div>
  )
}
