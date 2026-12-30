import { useEffect, useState } from 'react'
import { finishAt } from '@core/ride/finish-time'
import { rideStore, useRide } from '../../stores/ride'
import { cn } from '../../ui/cn'

const left = () => rideStore.getState().plan?.remainingS ?? null

/** The time of day the ride ends if it goes on from now, looked at every second so it moves later through a pause; nothing on a ride with no end. */
export function FinishTime({ short = 'never', className }: { /** "Finish" in place of "Est. finish": on a narrow window, or always. */ short?: 'never' | 'narrow' | 'always'; className?: string }) {
  // a skipped or longer interval shows at once
  const remaining = useRide((s) => s.plan?.remainingS ?? null)
  const [at, setAt] = useState(() => finishAt(Date.now(), left()))
  useEffect(() => {
    const look = () => setAt((shown) => finishAt(Date.now(), left(), shown))
    look()
    const timer = setInterval(look, 1000)
    return () => clearInterval(timer)
  }, [remaining])
  if (at === null) return null
  return (
    <div className={cn('tabular whitespace-nowrap text-ink-dim', className)} title="Estimated finish: the time now plus what's left" data-testid="finish-time">
      {short === 'always' ? (
        'Finish '
      ) : short === 'narrow' ? (
        <>
          <span className="sm:hidden">Finish </span>
          <span className="hidden sm:inline">Est. finish </span>
        </>
      ) : (
        'Est. finish '
      )}
      <b className="font-semibold text-ink">{new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b>
    </div>
  )
}
