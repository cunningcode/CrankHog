import { useState } from 'react'
import { Flame } from 'lucide-react'
import { pickRoast, roastText, ROASTS } from '@core/hogbucks/roasts'
import { hogbucks } from '@core/hogbucks/ranks'
import { owns, shopItem } from '@core/hogbucks/shop'
import { PACKS } from '@core/persona'
import { useCloud } from '../../cloud/runtime'
import { useCommunity } from '../../community/runtime'
import { hogbucksCloud } from '../../hogbucks/client'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { refreshShop, tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { useNow } from '../../ui/useNow'
import { HogCoin } from './HogCoin'

// Coach roast (the Hogbucks shop's, core/hogbucks/roasts.ts): the rider's coach roasts a friend in the middle of the
// friend's next ride, with the rider's name on it. A canned line, by number: nothing typed goes. One bought in the shop
// is spent, or one is bought there and then; the database refuses non-friends, below zero, and too many waiting.

const ITEM = 'coach-roast'

export function RoastButton({ userId, name }: { userId: string; name: string }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const [open, setOpen] = useState(false)
  if (!signedIn || !shopItem(ITEM)?.ready) return null
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="roast-open">
        <Flame className="size-3.5" /> Roast them
      </Button>
      {open && <RoastDialog userId={userId} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}

function RoastDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const personaId = useSettings((s) => s.coach.personaId)
  const coachName = PACKS.find((p) => p.meta.id === personaId)?.meta.name ?? 'Your coach'
  const me = useCommunity((s) => s.profile?.displayName ?? 'You')
  const owned = useHogbucks((s) => s.owned)
  const price = useHogbucks((s) => s.prices?.get(ITEM) ?? shopItem(ITEM)!.price) ?? 0
  const now = useNow(60_000)
  const have = owns(owned, ITEM, now)
  const [line, setLine] = useState(() => pickRoast(Math.random()))
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const go = async () => {
    setBusy(true)
    setSaid(null)
    try {
      // only a built-in coach's id goes: the friend's app names and voices them from its own catalogue
      const coach = PACKS.some((p) => p.meta.id === personaId) ? personaId : null
      await hogbucksCloud.roast(userId, coach, line, key)
      setKey(tapKey())
      setSent(true)
      void refreshHogbucks()
      void refreshShop()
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
      title={`Roast ${name}`}
      description={`${coachName} roasts them in the middle of their next ride, and they see you paid for it.`}
      footer={
        sent ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setLine((l) => (l + 1 + Math.floor(Math.random() * (ROASTS.length - 1))) % ROASTS.length)} data-testid="roast-another">
              Another line
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void go()} data-testid="roast-send">
              <HogCoin className="size-4" /> {have ? 'Use one you bought' : `Send for ${hogbucks(price)}`}
            </Button>
          </>
        )
      }
    >
      <figure className="rounded-xl border border-line bg-panel-2 px-4 py-3">
        <blockquote className="text-sm leading-relaxed">“{roastText(line, me) ?? ''}”</blockquote>
        <figcaption className="mt-1 text-xs text-ink-faint">{coachName}, on {name}’s next ride</figcaption>
      </figure>
      {sent && <p className="mt-2 text-sm font-semibold">Sent. It plays a few minutes into their next ride.</p>}
      {said && <p className="mt-2 text-sm font-semibold text-bad">{said}</p>}
    </Dialog>
  )
}
