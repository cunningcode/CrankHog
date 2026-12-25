// The KICKR CLIMB for the next ride, by its route: on the hills, or level.
// Only for a rider who said they have one (Devices). The CLIMB's own lock is
// what holds it level while the resistance follows the road, and it has to be
// off to follow, so whichever is picked says what to press.
import { useClimb } from '../../runtime/climb'
import { patchSettings, useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { Segmented } from '../../ui/Segmented'

export function ClimbChoice({ className }: { className?: string }) {
  const climb = useSettings((s) => s.climb)
  const tilt = useClimb()
  if (!climb.have) return null
  const locked = tilt?.locked ?? null
  const erg = tilt === null || tilt.status === 'ready' || tilt.status === 'opening' || tilt.status === 'closed' ? '' : ' In ERG it stays where it is.'
  const says = climb.follow
    ? locked === true
      ? 'Your CLIMB is locked: tap the center button on its remote to unlock it.'
      : `The bike tilts with the road.${locked === false ? '' : ' Unlock it first: center button on its remote, light off.'}${erg}`
    : locked === true
      ? 'Your CLIMB is locked, so the bike stays put.'
      : 'Lock it so it stays put: bring it level, then tap the center button on its remote, light on. The road can still change the resistance.'
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)} data-testid="climb-choice">
      <span className="eyebrow text-ink-faint">CLIMB</span>
      <Segmented<'follow' | 'level'>
        ariaLabel="KICKR CLIMB"
        size="sm"
        value={climb.follow ? 'follow' : 'level'}
        onChange={(v) => void patchSettings({ climb: { ...climb, follow: v === 'follow' } })}
        options={[
          { value: 'follow', label: 'Follow the hills', hint: 'The bike tilts with the road, in ERG too' },
          { value: 'level', label: 'Stay level', hint: 'No tilt this ride' },
        ]}
      />
      <span className={cn('min-w-48 flex-1 text-xs', climb.follow === (locked === true) && locked !== null ? 'text-warn' : 'text-ink-dim')} role="status">
        {says}
      </span>
    </div>
  )
}
