import { RASHER } from '@core/pixel-road/boar-art'
import { BlockPicture } from '../watch/BoarTray'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Bike, Cloud, Flame, Megaphone, PawPrint, Shirt, Sparkles, Sunset, Umbrella, UserRound, Zap, type LucideIcon } from 'lucide-react'
import { buyProblem, owns, SHELVES, SHOP, shopShows, type Shelf, type ShopItem } from '@core/hogbucks/shop'
import { hogbucks } from '@core/hogbucks/ranks'
import { itemById, resolveLook } from '@core/wardrobe'
import { useCloud } from '../../cloud/runtime'
import { buyItem, burnHogbucks, refreshShop, tapKey } from '../../hogbucks/shop'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { useHogbucks } from '../../hogbucks/store'
import { isNative } from '../../platform/native'
import { useSettings } from '../../stores/settings'
import { WARDROBE_ACCENT, useWardrobe } from '../../wardrobe/store'
import { Button } from '../../ui/Button'
import { Card, CardBody } from '../../ui/Card'
import { Dialog } from '../../ui/Dialog'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { PixelScene } from '../wardrobe/pixel'
import { HogAmount, HogCoin } from './HogCoin'
import { RoadPreview } from './RoadPreview'
import { SkyPreview } from './SkyPreview'
import { UseInSky } from './YourCloud'
import { ShelfArt, ShelfUse } from './ShopExtras'
import { UseOnRides } from './YourRoad'
import { ShaveOffer } from './ShaveOffer'
import { WatchSends } from './WatchSends'
import { SillyArt, SillyPanel } from './Silly'
import { buysItself } from '../../hogbucks/silly'
import { BigHogPanel, BigHogPixels } from './BigHog'
import { ArsonistTitle } from './ArsonistTitle'

// The shop (You → Shop): silly things for Hogbucks, shelf by shelf. Nothing in
// it makes anyone faster. A price you can't pay says how far you have to go,
// and nothing can be bought while the piggy bank is below zero (Ray's rule).
// Development builds also show what isn't drawn yet, greyed, so it can be
// worked on; release builds only what's ready.

const ICONS: Record<Shelf, LucideIcon> = { bikes: Bike, kit: Shirt, riders: UserRound, cloud: Cloud, road: Sunset, coach: Megaphone, profile: Sparkles, pets: PawPrint, dares: Zap, silly: Flame }
const DEV = import.meta.env.DEV
/** The coach's shelf and the profile shelf, which ShopExtras.tsx draws (the crew banner is another piece's). */
const drawsItem = (i: ShopItem): boolean => i.shelf === 'coach' || (i.shelf === 'profile' && i.id !== 'crew-banner')
/** Close in on the rider and their bike (crops.ts): room above the helmet for hats, ahead for the bars. */
const SHOP_CROP = { x0: -40, x1: 40, y0: -62, y1: 4 }

export function Shop() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const navigate = useNavigate()
  const me = useHogbucks((s) => s.me)
  const secrets = useSettings((s) => s.wardrobe.secrets)
  const [shelf, setShelf] = useState<Shelf | 'all'>('all')
  const [open, setOpen] = useState<ShopItem | null>(null)
  useEffect(() => {
    if (!signedIn) return
    void refreshHogbucks()
    void refreshShop()
  }, [signedIn])
  const shown = useMemo(() => SHOP.filter((i) => shopShows(i, { phone: isNative(), secrets }) || (DEV && !i.secret && !(i.noPhone && isNative()))), [secrets])
  if (!signedIn)
    return (
      <Card className="mt-4 max-w-3xl">
        <CardBody className="space-y-3 py-6">
          <p className="text-ink-dim">The shop sells silly things for Hogbucks, which you earn by training. They live in your CrankHog account.</p>
          <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })}>
            Sign in or sign up
          </Button>
        </CardBody>
      </Card>
    )
  const shelves = SHELVES.filter((s) => shown.some((i) => i.shelf === s.id))
  return (
    <div className="mt-4 max-w-6xl space-y-4" data-testid="hog-shop">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5">
          <span className="eyebrow text-ink-faint">You have</span>
          <HogAmount n={me?.balance ?? 0} className={cn('text-lg font-semibold', (me?.balance ?? 0) < 0 && 'text-bad')} />
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Shelves">
          {[{ id: 'all' as const, name: 'Everything' }, ...shelves].map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={shelf === s.id}
              onClick={() => setShelf(s.id)}
              className={cn('rounded-full px-3 py-1 text-sm', shelf === s.id ? 'bg-accent text-on-accent' : 'text-ink-dim hover:bg-panel-2')}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>
      {/* a friend's mustache, and shaving it off early */}
      <ShaveOffer />
      {(me?.balance ?? 0) < 0 && <div className="rounded-2xl border border-bad/40 bg-bad/10 px-5 py-3 text-sm">You lost a dare and you’re below zero. Earn it back by training before you buy anything.</div>}
      {shelves
        .filter((s) => shelf === 'all' || s.id === shelf)
        .map((s) => (
          <section key={s.id} aria-label={s.name}>
            <div className="mb-2 flex items-baseline gap-2">
              <h2 className="font-display text-lg font-semibold">{s.name}</h2>
              <span className="text-sm text-ink-faint">{s.blurb}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shown
                .filter((i) => i.shelf === s.id)
                .map((i) => (
                  <ItemCard key={i.id} item={i} onOpen={() => setOpen(i)} />
                ))}
            </div>
            {/* the dares themselves, priced but never sold here: watchers send them from the tray */}
            {s.id === 'dares' && <WatchSends />}
          </section>
        ))}
      {open && <ItemDialog item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** A wardrobe item's look on the rider as they're dressed now, or null when it isn't drawn in this build. */
function useTryOn(item: ShopItem) {
  const worn = useWardrobe((s) => s.worn)
  const body = useWardrobe((s) => s.look.body)
  return useMemo(() => {
    const w = item.wardrobe ? itemById(item.wardrobe) : undefined
    return w ? resolveLook({ ...worn, [w.slot]: w.id }, WARDROBE_ACCENT, body) : null
  }, [item.wardrobe, worn, body])
}

function ItemArt({ item, big = false }: { item: ShopItem; big?: boolean }) {
  const look = useTryOn(item)
  const rider = useWardrobe((s) => s.look)
  const Icon = item.id === 'counter-umbrella' ? Umbrella : ICONS[item.shelf]
  // the coach's shelf and the profile shelf: each drawn as it shows (ShopExtras.tsx)
  if (drawsItem(item)) return <ShelfArt item={item} big={big} />
  // a road pack: the rider climbing to a summit with it on, the whole sky in the dialog
  if (item.shelf === 'road')
    return big ? (
      <RoadPreview id={item.id} look={rider} artW={240} scale={2} rows={[8, 212]} animate className="mx-auto h-auto max-w-full" />
    ) : (
      <RoadPreview id={item.id} look={rider} artW={200} rows={[24, 200]} className="mx-auto h-24 w-auto" />
    )
  // the rider in the sky in it, or arriving by it (on a loop in the dialog)
  if (item.shelf === 'cloud') return big ? <SkyPreview id={item.id} animate scale={3} className="mx-auto h-auto max-w-full" /> : <SkyPreview id={item.id} className="mx-auto h-24 w-auto" />
  // the bacon decoy: the rasher itself, as the Pixel Road throws it
  if (item.id === 'counter-decoy') return <BlockPicture block={RASHER} className={cn('mx-auto', big ? 'h-16' : 'h-10')} />
  // the pets and the silly shelf: the rider's pet with its hat or trick, the well, a star, a statue, a sign, a board
  if ((item.shelf === 'pets' || item.shelf === 'silly') && item.kind !== 'burn') return <SillyArt item={item} big={big} />
  // the Big Hog: the community's hog itself (at its own size in the dialog; standing still, full grown, on its card)
  if (item.id === 'big-hog') return big ? null : <BigHogPixels total={250_000} still className="mx-auto h-24 w-auto" />
  // the rider on the Pixel Road in it, close in: the scene draws the extras (a hat, a pet) the bare sprite leaves out
  if (look) return <PixelScene look={look} night={0} crop={SHOP_CROP} scale={big ? 4 : 2} animate={big} className="mx-auto" />
  return item.kind === 'burn' ? <Flame className={cn('mx-auto text-warn', big ? 'size-16' : 'size-10')} aria-hidden /> : <Icon className={cn('mx-auto text-ink-faint', big ? 'size-16' : 'size-10')} aria-hidden />
}

function ItemCard({ item, onOpen }: { item: ShopItem; onOpen: () => void }) {
  const price = useHogbucks((s) => s.prices?.get(item.id) ?? item.price)
  const owned = useHogbucks((s) => s.owned)
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  const owed = useHogbucks((s) => s.me?.owed ?? 0)
  const now = useNow(60_000)
  const mine = owns(owned, item.id, now)
  const problem = buyProblem(item, price, balance, owned, now, owed)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('flex flex-col rounded-2xl border border-line bg-panel p-3 text-left transition hover:border-line-strong', !item.ready && 'opacity-50')}
      data-testid={`shop-item-${item.id}`}
    >
      <div className="grid h-24 place-items-center rounded-xl bg-panel-2">
        <ItemArt item={item} />
      </div>
      <div className="mt-2 text-sm font-semibold">{item.name}</div>
      <div className="mt-1 flex items-center justify-between gap-2 text-sm">
        {/* a price the piggy bank can't pay yet, greyed out (Ray's ask) */}
        {price === null ? <span className="text-ink-dim">Any amount</span> : <HogAmount n={price} className={cn(!mine && price > balance && 'text-ink-faint opacity-60')} />}
        <span className={cn('text-xs', mine ? 'text-good' : problem ? 'text-ink-faint' : 'text-accent')}>
          {!item.ready ? 'Not drawn yet' : mine ? (item.kind === 'use' ? 'Have some' : 'Yours') : problem && problem !== 'Already yours.' ? problem : ''}
        </span>
      </div>
    </button>
  )
}

function ItemDialog({ item, onClose }: { item: ShopItem; onClose: () => void }) {
  // the Big Hog is fed, not bought: its own panel, with the hog at the size everyone has fed it
  if (item.id === 'big-hog')
    return (
      <Dialog open onOpenChange={(v) => !v && onClose()} title={item.name} description={item.blurb}>
        <BigHogPanel />
      </Dialog>
    )
  return <BuyDialog item={item} onClose={onClose} />
}

function BuyDialog({ item, onClose }: { item: ShopItem; onClose: () => void }) {
  const price = useHogbucks((s) => s.prices?.get(item.id) ?? item.price)
  const owned = useHogbucks((s) => s.owned)
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  const owed = useHogbucks((s) => s.me?.owed ?? 0)
  const navigate = useNavigate()
  const now = useNow(60_000)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  // one key per purchase: a double tap or a retry sends the same one and buys once; a new one after each success
  const [key, setKey] = useState(tapKey)
  const o = owned.find((x) => x.item === item.id)
  const mine = owns(owned, item.id, now)
  const problem = item.ready ? buyProblem(item, price, balance, owned, now, owed) : 'Not drawn yet.'
  const go = async (fn: () => Promise<void>, done: string) => {
    setBusy(true)
    setSaid(null)
    try {
      await fn()
      setKey(tapKey())
      setSaid(done)
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const burnN = Math.floor(Number(amount))
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={item.name}
      description={item.blurb}
      footer={
        item.kind === 'burn' ? (
          <Button variant="primary" disabled={busy || !(burnN >= 1) || burnN > balance || owed > 0 || !item.ready} onClick={() => void go(() => burnHogbucks(burnN, key), `${hogbucks(burnN)} Hogbucks, gone.`)}>
            <Flame className="size-4" /> Burn {burnN >= 1 ? hogbucks(burnN) : ''}
          </Button>
        ) : (
          <>
            {mine && item.kind === 'wear' && (
              <Button variant="secondary" onClick={() => void navigate({ to: '/you', search: { tab: 'wardrobe' } })}>
                Wear it
              </Button>
            )}
            {/* the well and the billboard buy from their own panel (a toss, a friend and words) */}
            {!buysItself(item.id) && (
              <Button variant="primary" disabled={busy || problem !== null} onClick={() => void go(() => buyItem(item.id, key), item.kind === 'use' ? 'Bought one.' : 'It’s yours.')} data-testid="shop-buy">
                <HogCoin className="size-4" /> {price === null ? 'Buy' : `Buy for ${hogbucks(price)}`}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="grid place-items-center rounded-xl bg-panel-2 py-6">
        <ItemArt item={item} big />
      </div>
      {item.kind === 'burn' ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-ink-dim">It goes up in smoke, and the board of who burned most will remember. You have {hogbucks(balance)}.</p>
          <input type="number" min={1} max={Math.max(1, balance)} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-lg border border-line bg-panel-2 px-3 py-2" aria-label="Hogbucks to burn" />
          {/* the burn pile's earned title: how far to go, or wear it */}
          {item.id === 'burn' && <ArsonistTitle />}
        </div>
      ) : buysItself(item.id) ? null : (
        <p className="mt-3 text-sm text-ink-dim">
          {mine
            ? item.kind === 'use'
              ? `You have ${o?.uses ?? 0} left.`
              : item.kind === 'timed'
                ? `Yours until ${new Date(o?.until ?? now).toLocaleDateString()}. Buying again adds ${item.days} days.`
                : 'It’s yours.'
            : problem && problem !== 'Already yours.'
              ? problem
              : item.kind === 'timed'
                ? `Lasts ${item.days} days.`
                : item.kind === 'use'
                  ? item.shelf === 'dares'
                    ? 'Used up on its own, the next time it’s needed.'
                    : 'Used up one at a time.'
                  : 'Yours for good.'}
        </p>
      )}
      {mine && item.shelf === 'road' && <UseOnRides id={item.id} />}
      {mine && item.shelf === 'cloud' && <UseInSky id={item.id} />}
      {drawsItem(item) && <ShelfUse item={item} />}
      {item.ready && (item.shelf === 'pets' || item.shelf === 'silly') && <SillyPanel item={item} />}
      {said && <p className="mt-2 text-sm font-semibold">{said}</p>}
    </Dialog>
  )
}
