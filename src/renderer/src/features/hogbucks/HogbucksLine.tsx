import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BASIS_WORDS, type Earned } from '@core/hogbucks/earn'
import { workoutRef } from '@core/hogbucks/plan'
import { payFor, ZONE_SHORT } from '@core/hogbucks/rates'
import { useCloud } from '../../cloud/runtime'
import { earnedFor, knownPaid } from '../../hogbucks/earn-pass'
import { useHogbucks } from '../../hogbucks/store'
import { HogAmount } from './HogCoin'
import { hrZoneVar } from '../../ui/zones'

/**
 * On the saved ride's card: what the ride earns in Hogbucks, its minutes in each zone as one stacked bar, and how they
 * were found. Worked out here at the rates last read; the database pays it once the ride has synced.
 */
export function HogbucksLine({ rideId }: { rideId: string }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const me = useHogbucks((s) => s.me)
  const zones = useHogbucks((s) => s.payZones)
  const paid = useHogbucks((s) => s.ledger.find((r) => r.kind === 'earn' && r.ref.split('#')[0] === workoutRef('db:rides', rideId)))
  const [earned, setEarned] = useState<Earned | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  useEffect(() => {
    if (!signedIn || !zones) return
    let live = true
    void earnedFor('db:rides', rideId, zones).then((f) => {
      if (!live) return
      setEarned(f?.earned ?? null)
      setStartedAt(f?.ride?.startedAt ?? null)
    })
    return () => {
      live = false
    }
  }, [rideId, signedIn, zones])
  // nothing for a ride from before the rider began earning: it never pays
  if (!signedIn || !me || !earned || startedAt === null || startedAt < me.startedAt) return null
  // paid, as the list or this device knows (a ride older than the list's newest page)
  const done = !!paid || knownPaid(workoutRef('db:rides', rideId))
  const amount = paid ? paid.amount : payFor(earned.zoneS, me.rates, me.carryMilli)
  const total = Math.max(1, earned.zoneS.reduce((a, b) => a + b, 0))
  return (
    <div className="mt-3 border-t border-good/20 pt-3" data-testid="hogbucks-line">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <HogAmount n={amount} sign className="text-lg font-semibold" />
        <span className="text-ink-dim">
          Hogbucks for this ride{done ? '' : ', paid once it syncs'} ·{' '}
          <Link to="/you" search={{ tab: 'hogbucks' }} className="font-semibold text-accent hover:underline">
            Piggy bank
          </Link>
        </span>
      </div>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-panel-3" role="img" aria-label={earned.zoneS.map((s, i) => (s >= 60 ? `${ZONE_SHORT[i]} ${Math.round(s / 60)} min` : '')).filter(Boolean).join(', ')}>
        {earned.zoneS.map((s, i) => (s > 0 ? <div key={i} style={{ width: `${(s / total) * 100}%`, background: hrZoneVar(i) }} /> : null))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-faint">
        {earned.zoneS.map((s, i) => (s >= 60 ? <span key={i}>{`${ZONE_SHORT[i]} ${Math.round(s / 60)} min`}</span> : null))}
        <span>{BASIS_WORDS[earned.basis]}</span>
      </div>
    </div>
  )
}
