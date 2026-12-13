import { useState } from 'react'
import { mustacheUntilOf, SHAVE_ITEM, SHAVE_PRICE } from '@core/hogbucks/tray'
import { buyItem, tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { Button } from '../../ui/Button'
import { useNow } from '../../ui/useNow'
import { HogAmount } from './HogCoin'

/**
 * A friend drew a mustache on the rider while watching (a Hogbucks prank): how long it stays, and shaving it off early
 * for 300, bought through the shop (`mustache-shave`, hogbucks_buy, which ends the mustache). Nothing without one.
 */
export function ShaveOffer({ className }: { className?: string }) {
  const owned = useHogbucks((s) => s.owned)
  const prices = useHogbucks((s) => s.prices)
  const balance = useHogbucks((s) => s.me?.balance ?? null)
  const now = useNow(60_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const until = mustacheUntilOf(owned, now)
  if (until === null) return null
  // the shop's price list carries the shave too (the database charges its own price either way)
  const price = prices?.get(SHAVE_ITEM) ?? SHAVE_PRICE
  const shave = async () => {
    setBusy(true)
    setError(null)
    try {
      await buyItem(SHAVE_ITEM, tapKey())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={className} data-testid="shave-offer">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-panel px-4 py-3 text-sm">
        <span className="min-w-0 flex-1">
          A friend drew a mustache on you. It washes off in <b className="font-semibold">{washesOff(until - now)}</b>.
        </span>
        <Button size="sm" variant="secondary" disabled={busy || (balance !== null && balance < price)} onClick={() => void shave()} data-testid="shave-buy">
          Shave it off · <HogAmount n={price} />
        </Button>
      </div>
      {error && <p className="mt-1 text-sm text-bad">{error}</p>}
    </div>
  )
}

/** "23 h 40 min", "35 min". */
function washesOff(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000))
  const h = Math.floor(min / 60)
  return h > 0 ? `${h} h ${min % 60} min` : `${min} min`
}
