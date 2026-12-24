import { Gift, PartyPopper, PiggyBank, Zap, type LucideIcon } from 'lucide-react'
import { readSendPrices, SEND_GROUPS, WATCH_SENDS, type SendGroup, type WatchSend } from '@core/hogbucks/watch-sends'
import { daresShown } from '../../hogbucks/dares-shown'
import { useHogbucks } from '../../hogbucks/store'
import { HogAmount } from './HogCoin'

const ICONS: Readonly<Record<SendGroup, LucideIcon>> = { dare: Zap, boar: PiggyBank, gift: Gift, prank: PartyPopper }
const FALLBACK = readSendPrices(null)

/**
 * Under the shop's Dares shelf: everything a watcher sends from the tray on a friend's Watch page, with its price,
 * greyed out and never for sale here (Ray's ask: "can only be purchased while watching"). Prices from the database's
 * list where it has them, else the trays' own (core/hogbucks/watch-sends.ts), so the shop and the tray agree.
 */
export function WatchSends() {
  const prices = useHogbucks((s) => s.sendPrices) ?? FALLBACK
  return (
    <div className="mt-4" data-testid="watch-sends">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-display text-base font-semibold">Send while watching</h3>
        <span className="text-sm text-ink-faint">Only from the tray on a friend’s Watch page, while they ride. Nothing here is bought from the shop.</span>
      </div>
      {SEND_GROUPS.filter((g) => daresShown() || (g.id !== 'dare' && g.id !== 'boar')).map((g) => {
        const sends = WATCH_SENDS.filter((s) => s.group === g.id)
        if (sends.length === 0) return null
        return (
          <section key={g.id} aria-label={g.name} className="mt-3">
            <div className="eyebrow mb-1.5 text-ink-faint">{g.name}</div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {sends.map((s) => (
                <SendCard key={s.id} send={s} price={prices.get(s.id) ?? s.price} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function SendCard({ send: s, price }: { send: WatchSend; price: number | null }) {
  const Icon = ICONS[s.group]
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel p-3 opacity-60" title={s.blurb} aria-disabled data-testid={`watch-send-${s.id}`}>
      <div className="grid h-16 place-items-center rounded-xl bg-panel-2">
        <Icon className="size-8 text-ink-faint" aria-hidden />
      </div>
      <div className="mt-2 text-sm font-semibold">{s.name}</div>
      <p className="mt-0.5 line-clamp-2 text-xs text-ink-faint">{s.blurb}</p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-sm text-ink-faint">
        {s.priceWords ? <span>{s.priceWords}</span> : price !== null ? <HogAmount n={price} /> : null}
        <span className="text-xs">{s.pooled ? 'Pooled, while watching' : 'While watching'}</span>
      </div>
    </div>
  )
}
