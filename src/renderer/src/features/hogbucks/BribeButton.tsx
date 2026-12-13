import { useState } from 'react'
import { BRIBE_TAKEN, skipKind, skipWords } from '@core/hogbucks/coach-shop'
import { hogbucks } from '@core/hogbucks/ranks'
import { owns, shopItem } from '@core/hogbucks/shop'
import { PACKS } from '@core/persona'
import { entrySport, type ScheduledWorkout } from '@core/workout/schedule'
import { useCloud } from '../../cloud/runtime'
import { hogbucksCloud } from '../../hogbucks/client'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { refreshShop, tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { removeScheduled } from '../../plan/schedule-repo'
import { pushToast } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { useNow } from '../../ui/useNow'
import { HogCoin } from './HogCoin'

// Bribe your coach (the Hogbucks shop's, core/hogbucks/coach-shop.ts): pay the coach to skip today's workout. One the
// rider bought in the shop is spent, or one is bought there and then at the shop's price; the database refuses below
// zero, and tells every crew the rider is in, in the coach's voice (hogbucks_bribe). Then the workout comes off the
// calendar, and the coach says they never saw a thing.

const ITEM = 'coach-bribe'

/** What the coach says taking it, one of a few. */
const takenLine = (): string => BRIBE_TAKEN[Math.floor(Math.random() * BRIBE_TAKEN.length)]!

/** The bribe, beside today's planned workout on Home: shown only signed in, with the item for sale. */
export function BribeButton({ entry, onSaid }: { entry: ScheduledWorkout; onSaid?: (line: string) => void }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const [open, setOpen] = useState(false)
  // a workout from intervals.icu would only come back at the next sync, after the coach had been paid
  if (!signedIn || !shopItem(ITEM)?.ready || entry.source === 'intervals') return null
  return (
    <>
      <button type="button" className="text-xs text-accent underline-offset-2 hover:underline" onClick={() => setOpen(true)} data-testid="bribe-open">
        Bribe your coach to skip it
      </button>
      {open && <BribeDialog entry={entry} onClose={() => setOpen(false)} onSaid={onSaid} />}
    </>
  )
}

function BribeDialog({ entry, onClose, onSaid }: { entry: ScheduledWorkout; onClose: () => void; onSaid?: (line: string) => void }) {
  const personaId = useSettings((s) => s.coach.personaId)
  const coachName = PACKS.find((p) => p.meta.id === personaId)?.meta.name ?? 'Your coach'
  const owned = useHogbucks((s) => s.owned)
  const price = useHogbucks((s) => s.prices?.get(ITEM) ?? shopItem(ITEM)!.price) ?? 0
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  const now = useNow(60_000)
  const have = owns(owned, ITEM, now)
  const [key] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const kind = skipKind({ sport: entrySport(entry), name: entry.name, durationS: entry.session?.durationS ?? null })

  const go = async () => {
    setBusy(true)
    setSaid(null)
    try {
      // only a built-in coach's id goes: a custom coach's name is the rider's own words
      const coach = PACKS.some((p) => p.meta.id === personaId) ? personaId : null
      const r = await hogbucksCloud.bribe(kind, coach, key)
      await removeScheduled(entry.id)
      const line = takenLine()
      onSaid?.(line)
      pushToast({ tone: 'hogbucks', title: `${coachName} took the bribe`, body: r.crews > 0 ? `${entry.name} is off today. Your crew${r.crews === 1 ? ' knows' : 's know'}.` : `${entry.name} is off today.` })
      void refreshHogbucks()
      void refreshShop()
      onClose()
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Bribe your coach"
      description={`${coachName} skips ${entry.name} for you, and tells your crew you paid them to skip ${skipWords(kind)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep the workout
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void go()} data-testid="bribe-pay">
            <HogCoin className="size-4" /> {have ? 'Use one you bought' : `Pay ${hogbucks(price)}`}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-dim">{have ? 'You have a bribe from the shop to spend.' : `You have ${hogbucks(balance)}.`} It comes off today’s calendar, and nothing else changes.</p>
      {said && <p className="mt-2 text-sm font-semibold text-bad">{said}</p>}
    </Dialog>
  )
}
