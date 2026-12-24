import { Eye } from 'lucide-react'
import { trayItem } from '@core/hogbucks/tray'
import { boarLabel, chaseSize, isChaseItem, SIZE_WORDS, STAMPEDE_ID } from '@core/hogbucks/boars'
import { isLineItem, itemName } from '@core/hogbucks/dares'
import { daresShown } from '../../hogbucks/dares-shown'
import { daresNet, tipsIn, useRecap, type WatchRecap } from '../../hogbucks/watch-recap'
import { HogAmount } from '../hogbucks/HogCoin'
import { ShaveOffer } from '../hogbucks/ShaveOffer'

/**
 * "Who watched", on the saved ride's card (Ray's pick): the friends who came to watch this ride, what each sent and
 * dared, what the rider got in tips, and what they won and lost to dares (and when the day's cap on dare winnings sent
 * stakes back). Kept on this device (hogbucks/watch-recap.ts). Nothing when nobody came.
 */
export function WhoWatched({ rideId }: { rideId: string }) {
  const recap = useRecap(rideId)
  if (!recap || recap.watchers.length === 0) return null
  const tips = tipsIn(recap)
  const net = daresShown() ? daresNet(recap) : { won: 0, lost: 0, capped: 0 }
  const mustached = recap.sends.some((s) => s.item === 'prank-mustache')
  return (
    <div className="mt-3 border-t border-accent/20 pt-3" data-testid="who-watched">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Eye className="size-4 text-accent" aria-hidden />
        <span className="font-semibold">{recap.watchers.length === 1 ? '1 friend watched' : `${recap.watchers.length} friends watched`}</span>
        {tips > 0 && (
          <span className="flex items-center gap-1 text-ink-dim">
            · you got <HogAmount n={tips} className="font-semibold text-good" /> in tips
          </span>
        )}
        {net.won > 0 && (
          <span className="flex items-center gap-1 text-ink-dim" data-testid="dares-won">
            · won <HogAmount n={net.won} className="font-semibold text-good" /> on dares
          </span>
        )}
        {net.lost > 0 && (
          <span className="flex items-center gap-1 text-ink-dim" data-testid="dares-lost">
            · lost <HogAmount n={net.lost} className="font-semibold text-bad" />
          </span>
        )}
      </div>
      {net.capped > 0 && <p className="mt-1 text-xs text-ink-faint">You’d won all you can from friends that day, so some stakes went back instead.</p>}
      <ul className="mt-1.5 flex flex-col gap-1 text-sm">
        {recap.watchers.map((w) => (
          <li key={w.id} className="flex flex-wrap gap-x-2 text-ink-dim">
            <b className="font-semibold text-ink">{w.name}</b>
            <span>{[sentBy(recap, w.id), daresShown() ? daredBy(recap, w.id) : ''].filter(Boolean).join('; ') || 'watched and cheered'}</span>
          </li>
        ))}
      </ul>
      {mustached && <ShaveOffer className="mt-2" />}
    </div>
  )
}

/** What one friend dared, and how each went: "dared a lightning bolt (you beat it)". */
function daredBy(r: WatchRecap, id: string): string {
  const mine = (r.dares ?? []).filter((d) => d.from === id && d.outcome !== 'void' && d.outcome !== 'expired')
  if (mine.length === 0) return ''
  const how = (o: string) => (o === 'passed' ? 'you beat it' : o === 'failed' ? 'it beat you' : o === 'reflected' ? 'your rod sent it back' : o === 'blocked' ? 'your umbrella blocked it' : o === 'declined' ? 'not taken' : '')
  // a chase: the boar by name, "Gary the razorback (you escaped)"
  const chase = (o: string) => (o === 'passed' ? 'you escaped' : o === 'failed' ? 'it caught you' : o === 'decoyed' || o === 'blocked' ? 'your bacon decoy sent it off' : o === 'declined' ? 'not taken' : '')
  const parts = mine.map((d) => {
    if (isChaseItem(d.item)) {
      const c = chase(d.outcome)
      const who = d.item === STAMPEDE_ID ? 'a stampede' : d.boar ? boarLabel(d.boar) : `a ${SIZE_WORDS[chaseSize(d.item)]}`
      return `${who}${c ? ` (${c})` : ''}`
    }
    const name = isLineItem(d.item) ? itemName(d.item).toLowerCase() : 'a dare'
    const h = how(d.outcome)
    return d.item === 'gift-tailwind' ? 'a tailwind' : `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}${h ? ` (${h})` : ''}`
  })
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!
  return mine.every((d) => d.item === 'gift-tailwind') ? `sent ${list}` : `dared ${list}`
}

/** Each gift or prank, once, in a sentence. */
const ONE: Record<string, string> = {
  'gift-bottle': 'a water bottle',
  'gift-compliment': 'a coach compliment',
  'prank-cowbell': 'a cowbell',
  'prank-confetti': 'confetti',
  'prank-banana': 'a banana peel',
  'prank-chicken': 'a rubber chicken',
  'prank-fog': 'fog',
  'prank-disco': 'disco',
  'prank-swap': 'a coach swap',
  'prank-mustache': 'the mustache',
  // a treat tossed to the rider's pet (core/hogbucks/tray.ts TOSS_ITEM)
  'pet-treat': 'your pet a treat',
}

/** What one friend sent: "sent a water bottle, confetti and a 50 tip". */
function sentBy(r: WatchRecap, id: string): string {
  const mine = r.sends.filter((s) => s.from === id)
  if (mine.length === 0) return ''
  const counts = new Map<string, number>()
  let tipped = 0
  for (const s of mine) {
    if (s.item === 'gift-tip') tipped += s.amount
    else counts.set(s.item, (counts.get(s.item) ?? 0) + 1)
  }
  const parts = [...counts].map(([item, n]) => (n > 1 ? `${item === 'pet-treat' ? 'your pet treats' : (trayItem(item)?.name ?? 'gift').toLowerCase()} ×${n}` : (ONE[item] ?? 'a gift')))
  if (tipped > 0) parts.push(`a ${tipped.toLocaleString('en-US')} tip`)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!
  return `sent ${list}`
}
