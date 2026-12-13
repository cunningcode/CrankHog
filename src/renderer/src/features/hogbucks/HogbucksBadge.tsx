import { useEffect, useState } from 'react'
import { activityKind, ledgerWorkout, workoutRef } from '@core/hogbucks/plan'
import { hogbucks } from '@core/hogbucks/ranks'
import { payFor } from '@core/hogbucks/rates'
import { useCloud } from '../../cloud/runtime'
import type { OtherActivity } from '../../db/db'
import { earnedFor, knownPaid, knownTwin } from '../../hogbucks/earn-pass'
import { useHogbucks } from '../../hogbucks/store'
import { HogAmount } from './HogCoin'

/**
 * A small chip with what an imported workout earned in Hogbucks, for the corner of its dialog: intervals.icu's, a FIT
 * file's, one entered by hand, or Garmin's (its own record kind, `activityKind`, and a payment moved to it from
 * intervals.icu's copy, `detail.moved`, counts as its). The amount the database paid when the piggy bank's list has the
 * row; with no row to back it, what this device works out at the rates last read, always said to be "about" that, never
 * as the paid figure. Nothing while signed out, for a workout from before the rider began earning, for one that pays
 * nothing, or for a twin of a workout that was paid instead.
 */
export function HogbucksBadge({ activity }: { activity: Pick<OtherActivity, 'id' | 'source'> }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const me = useHogbucks((s) => s.me)
  const zones = useHogbucks((s) => s.payZones)
  const kind = activityKind(activity)
  const ref = workoutRef(kind, activity.id)
  const paid = useHogbucks((s) =>
    s.ledger.find((r) => {
      if (r.kind !== 'earn') return false
      const w = ledgerWorkout(r)
      return w?.kind === kind && w.key === activity.id
    }),
  )
  const [found, setFound] = useState<{ amount: number; startedAt: number } | null>(null)
  useEffect(() => {
    if (!signedIn || !zones || !me) return
    let live = true
    void earnedFor(kind, activity.id, zones).then((f) => {
      if (live) setFound(f?.activity ? { amount: payFor(f.earned.zoneS, me.rates, me.carryMilli), startedAt: f.activity.startedAt } : null)
    })
    return () => {
      live = false
    }
  }, [kind, activity.id, signedIn, zones, me])
  if (!signedIn || !me || !found || found.startedAt < me.startedAt || knownTwin(ref)) return null
  const amount = paid ? paid.amount : found.amount
  if (amount <= 0) return null
  const words = paid
    ? 'Hogbucks this workout earned'
    : knownPaid(ref)
      ? `About ${hogbucks(amount)} Hogbucks, worked out here: the piggy bank lists what was paid`
      : `About ${hogbucks(amount)} Hogbucks, paid once it syncs`
  return (
    <span title={words} className="inline-flex items-center gap-0.5 rounded-full border border-line bg-panel-2 px-2.5 py-0.5 text-sm" data-testid="hogbucks-badge">
      {!paid && (
        <span aria-hidden className="text-ink-dim">
          ≈
        </span>
      )}
      <HogAmount n={amount} sign className={paid ? 'font-semibold' : 'font-semibold text-ink-dim'} />
      <span className="sr-only">: {words}</span>
    </span>
  )
}
