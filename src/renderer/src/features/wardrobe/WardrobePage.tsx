import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  Backpack,
  Bike,
  Check,
  ChevronRight,
  Cloud,
  Cog,
  Disc3,
  Flame,
  Footprints,
  Glasses,
  GraduationCap,
  HardHat,
  Lock,
  Megaphone,
  Package,
  PawPrint,
  Shirt,
  Smile,
  Sparkles,
  Sun,
  Sunset,
  UserRound,
  Wind,
  type LucideIcon,
} from 'lucide-react'
import {
  costumeCoversLegs,
  DEFAULT_OUTFIT,
  EXTRA_SLOTS,
  HAIR_COLOURS,
  hiddenUntilOpen,
  inscribes,
  itemById,
  itemsFor,
  keyMatcher,
  PET_NAME_MAX,
  petCalled,
  petNameProblem,
  petNoun,
  progressLabel,
  resolveLook,
  ROMAN_SECRET,
  SKIN_TONES,
  minutesShown,
  tidyPetName,
  troughCost,
  unlockLabel,
  type ExtraSlot,
  type JerseyLook,
  type Look,
  type Slot,
  type Swatch,
  type WardrobeItem,
} from '@core/wardrobe'
import { dialogOpen, isShortcut } from '../../app/hotkeys'
import type { AppSettings } from '@shared/settings'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { dressedLook, WARDROBE_ACCENT, useWardrobe, wardrobeStore } from '../../wardrobe/store'
import { Button } from '../../ui/Button'
import { Card, CardBody } from '../../ui/Card'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { SLOT_FOCUS } from '@core/avatar/animate'
import { buyProblem, owns, SHOP, shopItemForWardrobe, shopShows, type Shelf, type ShopItem } from '@core/hogbucks/shop'
import { track } from '../../usage/track'
import { hogbucks } from '@core/hogbucks/ranks'
import { useCloud } from '../../cloud/runtime'
import { daresShown } from '../../hogbucks/dares-shown'
import { buyItem, refreshShop, tapKey } from '../../hogbucks/shop'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { useHogbucks } from '../../hogbucks/store'
import { useRoadChoice } from '../../hogbucks/road'
import { useSkyChoice } from '../../hogbucks/sky'
import { useCoachPicks } from '../../hogbucks/coach'
import { roadPackOn } from '@core/hogbucks/road'
import { isNative } from '../../platform/native'
import { AvatarStage } from '../avatar/AvatarStage'
import { HogAmount, HogCoin } from '../hogbucks/HogCoin'
import { ItemCard, ItemDialog } from '../hogbucks/Shop'
import { ShaveOffer } from '../hogbucks/ShaveOffer'
import { PetShopBits } from '../hogbucks/Silly'
import { WatchSends } from '../hogbucks/WatchSends'
import { FAR_CROP, NEAR_CROP, tileCrop, type Crop } from './crops'
import { PixelScene, PixelSprite } from './pixel'
import { RidingLive } from './RidingLive'
import { toPart, type TroughPart } from './trough-search'

// The equipment screen, twice: the rider's Locker (You → Locker: everything
// they've earned and bought, to wear and to use, and what riding opens next)
// and the Trough (a tab of its own: the Hogbucks shop, where anything for sale
// can be tried on before it's bought; Ray's name). The parts of the rider sit
// round them, head to toe on one side and the bike and what rides along on the
// other, and the things off the bike (the road, the sky, the coach, the
// profile, what's used up, the silly) under them. Items open as they ride
// (worked out from their rides, never stored), or once bought; a locked one
// says how to earn it and how far along they are. The Roman set isn't listed
// until it's found: SPQR typed in the Locker, or written into the field a long
// press on the rider brings up (the iPhone has no keys).

type Mode = 'locker' | 'shop'
type Off = Exclude<TroughPart, Slot | 'body'>

const NO_SECRETS: readonly string[] = []

/** The parts of the rider: head to toe down one side, the bike and what comes along down the other, the body last. */
const RIDER: { part: Slot; label: string; icon: LucideIcon }[] = [
  { part: 'helmet', label: 'Helmet', icon: HardHat },
  { part: 'hat', label: 'Hat', icon: GraduationCap },
  { part: 'eyewear', label: 'Shades', icon: Glasses },
  { part: 'face', label: 'Face', icon: Smile },
  { part: 'jersey', label: 'Jersey', icon: Shirt },
  { part: 'back', label: 'Back', icon: Backpack },
  { part: 'pants', label: 'Pants', icon: Footprints },
]
const RIDE: { part: Slot; label: string; icon: LucideIcon }[] = [
  { part: 'bike', label: 'Bike', icon: Bike },
  { part: 'bits', label: 'Bits', icon: Cog },
  { part: 'wheels', label: 'Wheels', icon: Disc3 },
  { part: 'pet', label: 'Pet', icon: PawPrint },
  { part: 'trail', label: 'Trail', icon: Wind },
  { part: 'aura', label: 'Aura', icon: Sun },
]
const BODY = { part: 'body' as const, label: 'Body', icon: UserRound }
/** Off the bike: the shop's other shelves, and what's used up or runs out (the stash) from all of them. */
const OFF: { part: Off; label: string; icon: LucideIcon; shelves: readonly Shelf[]; blurb: string }[] = [
  { part: 'road', label: 'Your road', icon: Sunset, shelves: ['road'], blurb: 'Weather and scenery for your own rides.' },
  { part: 'cloud', label: 'Your cloud', icon: Cloud, shelves: ['cloud'], blurb: 'What you watch your friends from.' },
  { part: 'coach', label: 'Coach', icon: Megaphone, shelves: ['coach'], blurb: 'For the coach, and for bothering it.' },
  { part: 'profile', label: 'Profile', icon: Sparkles, shelves: ['profile'], blurb: 'What friends see.' },
  { part: 'stash', label: 'Stash', icon: Package, shelves: ['pets', 'dares', 'coach', 'profile', 'silly'], blurb: 'Used up as you go, or gone after a while. Buying more adds to it.' },
  { part: 'silly', label: 'Silly', icon: Flame, shelves: ['silly', 'pets'], blurb: 'Hogbucks for nothing at all.' },
]
const PARTS = [...RIDER, ...RIDE, BODY, ...OFF]
const isSlot = (p: TroughPart): p is Slot => RIDER.some((r) => r.part === p) || RIDE.some((r) => r.part === p)
/** The parts the standing avatar doesn't draw (they ride on the road under it): the riding picture shows them, phones too. */
const ON_THE_ROAD: ReadonlySet<TroughPart> = new Set(['bits', 'wheels', 'trail', 'aura'])
/** Where a thing for sale goes on the equipment screen: the riders shelf's whole bodies under Body, the rest by their slot. */
const partOf = (i: ShopItem & { worn: WardrobeItem }): TroughPart => (i.shelf === 'riders' ? 'body' : i.worn.slot)
/**
 * What an item takes to get, for the one order everything's listed in, least first (Ray's call: "lowest to get to most
 * to get, whether that is hogbucks or mins ridden"): a shop item its price, anything else the minutes of riding it
 * takes (core/wardrobe/trough-cost.ts).
 */
function useCostOf(): (i: WardrobeItem) => number {
  const prices = useHogbucks((s) => s.prices)
  return (i) => {
    const sale = i.unlock.kind === 'bought' ? SHOP.find((x) => x.wardrobe === i.id) : undefined
    return sale ? (prices?.get(sale.id) ?? sale.price ?? 0) : troughCost(i.unlock)
  }
}
const byCost = (cost: (i: WardrobeItem) => number) => (a: WardrobeItem, b: WardrobeItem) => cost(a) - cost(b) || a.name.localeCompare(b.name)
/** Used up or runs out: they live in the stash, with how many or how long are left. */
const inStash = (i: ShopItem) => i.kind === 'use' || i.kind === 'timed'

const isExtra = (slot: Slot): slot is ExtraSlot => (EXTRA_SLOTS as readonly Slot[]).includes(slot)
/** Slots kept as fields of their own in the settings, outside the outfit (settings.ts says why). */
const ownField = (slot: Slot): slot is ExtraSlot | 'eyewear' => slot === 'eyewear' || isExtra(slot)
/**
 * The parts whose tiles need the road behind and the sky above to be seen: pets, trails and auras. Everything else on
 * the bike or the rider, the tall bike bits and the wings too, is drawn round the rider at the part's own crop
 * (crops.ts), so a tile is never the whole scene shrunk into a narrow box.
 */
const wideSlot = (slot: Slot) => slot === 'pet' || slot === 'trail' || slot === 'aura'
/** How the road picture is cropped round a look: wide when something rides along behind or above. */
const cropFor = (look: Look): Crop => (look.pet.kind !== 'none' || look.trail.kind !== 'none' || look.aura.kind !== 'none' || ['flag', 'pirate', 'balloon'].includes(look.bits.kind) || look.back.kind === 'wings' ? FAR_CROP : NEAR_CROP)
/** How long a press on the rider takes to bring up the inscription, ms. */
const LONG_PRESS_MS = 700
/**
 * How long a part has to be on screen before its new items count as seen, ms. A glance on the way to another part
 * doesn't count, and neither does React's trial mount and unmount in development, which would clear them at once.
 */
const SEEN_AFTER_MS = 500

/** The rider in one item, for its tile, on their own body. */
const itemLook = (item: WardrobeItem, body: Look['body']): Look => resolveLook({ ...DEFAULT_OUTFIT, [item.slot]: item.id }, WARDROBE_ACCENT, body)

const slotOf = (id: string): Slot | undefined => itemById(id)?.slot

type Wardrobe = AppSettings['wardrobe']

let writes: Promise<unknown> = Promise.resolve()

/**
 * Changes one field of the rider's wardrobe settings. Writes go one at a time, each from the settings the one before
 * left (the store only catches up once a patch comes back), and each sends only its own field, so wearing something
 * and then leaving straight away never puts the old outfit back. `change` returns null to leave things as they are.
 */
function patchWardrobe(change: (w: Wardrobe) => Partial<Wardrobe> | null): Promise<boolean> {
  const done = writes.then(async () => {
    const patch = change(settingsStore.getState().wardrobe)
    if (!patch) return false
    await patchSettings({ wardrobe: patch })
    return true
  })
  writes = done.catch(() => undefined)
  return done
}

/** Counts the new unlocks the rider looked at as seen; the ids it marked (those still new). */
async function markSeen(looked: readonly string[]): Promise<string[]> {
  const ids = wardrobeStore.getState().fresh.filter((id) => looked.includes(id))
  if (ids.length === 0) return []
  await patchWardrobe((w) => ({ seen: [...new Set([...w.seen, ...ids])].slice(-200) }))
  return ids
}

/** Adds the secret to the rider's wardrobe settings; false when it was already found. */
const findSecret = (): Promise<boolean> => patchWardrobe((w) => (w.secrets.includes(ROMAN_SECRET) ? null : { secrets: [...w.secrets, ROMAN_SECRET] }))

/** Puts an item on: shades and the minutes ladder's slots came after the outfit and are kept on their own. */
const wear = (item: WardrobeItem) => void patchWardrobe((w) => (ownField(item.slot) ? { [item.slot]: item.id } : { outfit: { ...w.outfit, [item.slot]: item.id } }))

/** The secrets found, as the wardrobe counts them (never the brainrot one on the iPhone, WardrobeSync): the one source. */
const useFound = (): readonly string[] => useWardrobe((s) => s.data?.secrets ?? NO_SECRETS)

/** The Trough's wearables: on sale in this build (drawn, the secret found where there is one), by the slot they go in. */
function useForSale(): (ShopItem & { worn: WardrobeItem })[] {
  const secrets = useFound()
  return useMemo(
    () =>
      SHOP.filter((i) => i.kind === 'wear' && i.wardrobe && shopShows(i, { phone: isNative(), secrets })).flatMap((i) => {
        const worn = itemById(i.wardrobe!)
        return worn ? [{ ...i, worn }] : []
      }),
    [secrets],
  )
}

/**
 * One item. In the Locker: what's open is worn with a tap and says where it came from; what isn't says how riding
 * opens it, and how far along. In the Trough: its price on the picture and a tap tries it on; or Owned, a tap tries it
 * on too, and an Equip in the corner while it's on (Ray's call: see it in the Trough, never sent off to the Locker); or
 * greyed, what riding still takes (`earn`).
 */
function ItemTile({
  item,
  worn,
  open,
  fresh,
  note,
  onPick,
  compact,
  nickname,
  price,
  short,
  trying,
  progress,
  owned = false,
  onEquip,
  earn,
}: {
  item: WardrobeItem
  worn: boolean
  open: boolean
  fresh: boolean
  note: string
  onPick?: () => void
  compact?: boolean
  nickname?: string
  /** For sale (the Trough). */
  price?: number
  /** Hogbucks short of the price, or 0. */
  short?: number
  trying?: boolean
  /** How far along riding is to opening it, 0 to 1. */
  progress?: number
  /** The Trough: the rider's already (tagged Owned; a tap tries it on). */
  owned?: boolean
  /** The Trough: an owned item tried on and not worn yet: the corner's Equip puts it on. */
  onEquip?: () => void
  /** The Trough: not for sale, opened by riding: the tag's words (minutes still to ride), or null for a plain lock. */
  earn?: string | null
}) {
  // on the rider's own body, never a shop rider's they're wearing
  const body = useWardrobe((s) => s.body)
  const look = useMemo(() => itemLook(item, body), [item, body])
  const dim = !open && price === undefined && 'opacity-40 grayscale'
  const tag = 'absolute right-3 top-3 z-10 flex items-center gap-1 rounded-full px-2 py-0.5 font-display text-xs font-semibold'
  // the corner's Equip is a button of its own beside the tile's (a button in a button is lost to screen readers)
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onPick}
        disabled={!onPick}
        aria-pressed={owned ? worn || !!trying : price === undefined ? worn : trying}
        data-item={item.id}
        className={cn(
          'no-drag relative flex size-full flex-col items-center gap-1.5 rounded-xl border p-2 text-left transition-colors',
          price !== undefined ? 'bg-panel' : 'bg-panel-2',
          worn ? 'border-accent ring-2 ring-accent' : trying ? 'border-gold ring-2 ring-gold' : 'border-line hover:border-line-strong',
          !onPick && 'cursor-default',
        )}
      >
        {/* the Trough's tag, on the picture: the price, Owned, or what riding still takes */}
        {price !== undefined && (
          <span className={cn(tag, 'bg-night/85 text-board')} data-testid="trough-price">
            <HogCoin className="size-3.5" /> {hogbucks(price)}
          </span>
        )}
        {owned && !onEquip && (
          <span className={cn(tag, 'bg-good text-on-accent')} data-testid="trough-owned">
            <Check className="size-3.5" aria-hidden /> Owned
          </span>
        )}
        {earn !== undefined && (
          <span className={cn(tag, 'bg-panel-3 text-ink-dim')} data-testid="trough-earn">
            <Lock className="size-3" aria-hidden /> {earn ?? 'Ride for it'}
          </span>
        )}
        {isExtra(item.slot) ? (
          <PixelScene look={look} night={0} scale={wideSlot(item.slot) ? 1 : 2} crop={wideSlot(item.slot) ? FAR_CROP : tileCrop(item.slot)} fill className={cn(dim)} />
        ) : (
          <PixelSprite look={look} scale={compact ? 1 : 2} className={cn(dim)} />
        )}
        <span className="flex w-full items-center gap-1.5 text-sm font-semibold">
          {!open && price === undefined && earn === undefined && <Lock className="size-3.5 shrink-0 text-ink-faint" aria-hidden />}
          <span className="truncate">{nickname ? petCalled(item.id, nickname) : item.name}</span>
          {worn && <Check className="ml-auto size-4 shrink-0 text-accent" aria-label="Wearing" />}
          {fresh && !worn && <span className="eyebrow ml-auto rounded-sm bg-accent px-1 text-on-accent">New</span>}
        </span>
        {item.line && <span className="eyebrow w-full text-ink-faint">{`${item.line.name} ${item.line.step} of 5`}</span>}
        {item.blurb && (
          <span className="w-full text-xs leading-snug text-ink-dim" data-testid="item-blurb">
            {item.blurb}
          </span>
        )}
        {price !== undefined ? (
          <span className={cn('w-full text-right text-xs', short ? 'text-ink-faint' : 'text-accent')}>{trying ? 'On you now' : short ? `${hogbucks(short)} to go` : 'Try it on'}</span>
        ) : owned ? (
          <span className={cn('w-full text-right text-xs', worn ? 'text-ink-faint' : 'text-accent')}>{worn ? 'Wearing' : trying ? 'On you now' : 'Try it on'}</span>
        ) : (
          <>
            {note && <span className="w-full text-xs leading-snug text-ink-faint">{note}</span>}
            {progress !== undefined && progress > 0 && (
              <span className="block h-1 w-full overflow-hidden rounded-full bg-panel-3" aria-hidden>
                <span className="block h-full rounded-full bg-good" style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }} />
              </span>
            )}
          </>
        )}
      </button>
      {onEquip && (
        <button type="button" onClick={onEquip} aria-label={`Equip ${item.name}`} className={cn(tag, 'no-drag z-20 bg-good text-on-accent shadow-md hover:brightness-110')} data-testid="trough-equip-tile">
          <Check className="size-3.5" aria-hidden /> Equip
        </button>
      )}
    </div>
  )
}

/** One band of the Locker's grid, so what's the rider's and what riding opens never mix. */
function Band({ tone, title, count, note, children }: { tone: 'yours' | 'earn'; title: string; count?: number; note?: string; children: ReactNode }) {
  const Icon = tone === 'earn' ? Lock : Check
  return (
    <section aria-label={title}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <Icon className={cn('size-4 self-center', tone === 'earn' ? 'text-ink-faint' : 'text-accent')} aria-hidden />
        <h2 className={cn('font-display text-lg font-semibold', tone === 'earn' && 'text-ink-dim')}>{title}</h2>
        {count !== undefined && <span className="font-display text-sm text-ink-faint">{count}</span>}
        {note && <span className="text-sm text-ink-faint">{note}</span>}
      </div>
      {children}
    </section>
  )
}

/** The Trough: the Hogbucks shop, a tab of its own. */
export function TroughPage() {
  const { slot } = useSearch({ from: '/trough' })
  const signedIn = useCloud((s) => s.status.signedIn)
  // a build with no accounts (no cloud project) has nowhere to sign in: the Trough says what it is, as Community does
  const available = useCloud((s) => s.status.available)
  const me = useHogbucks((s) => s.me)
  const navigate = useNavigate()
  useEffect(() => {
    if (!signedIn) return
    void refreshHogbucks()
    void refreshShop()
  }, [signedIn])
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 md:px-8" data-testid="trough-page">
      <PageHeader
        title="Trough"
        subtitle="Silly things for Hogbucks. Nothing here makes you any faster. Try anything on before you buy it, and what you buy is in your Locker for good."
        actions={
          signedIn && me ? (
            <span className="flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5">
              <span className="eyebrow text-ink-faint">You have</span>
              <HogAmount n={me.balance} className={cn('text-lg font-semibold', me.balance < 0 && 'text-bad')} />
            </span>
          ) : undefined
        }
      />
      {signedIn ? (
        <>
          {/* a friend's mustache, and shaving it off early */}
          <ShaveOffer />
          {(me?.balance ?? 0) < 0 && <div className="mb-4 rounded-2xl border border-bad/40 bg-bad/10 px-5 py-3 text-sm">{daresShown() ? 'You lost a dare and you’re below zero.' : 'You’re below zero.'} Earn it back by training before you buy anything.</div>}
          {/* the part that's open follows the URL, replacing the entry as tabs do */}
          <Gear mode="shop" part={toPart(slot) ?? 'bike'} onPart={(p) => void navigate({ to: '/trough', search: { slot: p }, replace: true })} />
        </>
      ) : (
        <Card className="max-w-3xl">
          <CardBody className="space-y-3 py-6">
            <p className="text-ink-dim">The Trough sells silly things for Hogbucks, which you earn by training. They live in your CrankHog account.</p>
            {available && (
              <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })}>
                Sign in or sign up
              </Button>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  )
}

/** The rider's Locker, on the You page (its own header is the You page's). */
export function LockerView({ part, onPart }: { part: TroughPart | undefined; onPart: (p: TroughPart) => void }) {
  return (
    <div data-testid="wardrobe-page">
      <h1 className="sr-only">Locker</h1>
      <p className="mb-4 text-sm text-ink-dim">Everything you’ve earned and bought, to wear and to use. Ride to earn more, or find more in the Trough.</p>
      <Gear mode="locker" part={toPart(part) ?? 'bike'} onPart={onPart} />
    </div>
  )
}


/** The nearest box that scrolls `el`: the app's page area (or the window, for none). */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p
  return null
}

/**
 * Where the equipment screen's rider column sticks, px from the top of what scrolls: 3rem down when it fits; taller than
 * that (a short window), as far up as puts its foot on the window's (a negative top), so the riding picture and the Buy
 * or Equip under it are never out of reach while the list scrolls on.
 */
function useStickyTop(ref: RefObject<HTMLElement | null>, top = 48, foot = 16): number {
  const [at, setAt] = useState(top)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const scroller = scrollerOf(el)
    const fit = () => setAt(Math.min(top, (scroller?.clientHeight ?? window.innerHeight) - el.offsetHeight - foot))
    fit()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null
    ro?.observe(el)
    if (scroller) ro?.observe(scroller)
    window.addEventListener('resize', fit)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [ref, top, foot])
  return at
}

/** The equipment screen, as the Locker or the Trough. */
function Gear({ mode, part, onPart }: { mode: Mode; part: TroughPart; onPart: (p: TroughPart) => void }) {
  const shop = mode === 'shop'
  const view = useSettings((s) => s.avatar.view)
  const units = useSettings((s) => s.units)
  const wardrobe = useSettings((s) => s.wardrobe)
  const unlocks = useWardrobe((s) => s.unlocks)
  const worn = useWardrobe((s) => s.worn)
  const ownLook = useWardrobe((s) => s.look)
  const fresh = useWardrobe((s) => s.fresh)
  const loaded = useWardrobe((s) => s.data !== null)
  const signedIn = useCloud((s) => s.status.signedIn)
  const found = useFound()
  const forSale = useForSale()
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  // what's being tried on belongs to the part it was tried on in: another part (picked here, or by the URL: back,
  // forward, a link) takes it off
  const [tried, setTried] = useState<{ part: TroughPart; item: WardrobeItem } | null>(null)
  // a part left behind forgets what was tried on in it, so coming back to it starts clean
  const [shownPart, setShownPart] = useState(part)
  if (part !== shownPart) {
    setShownPart(part)
    setTried(null)
  }
  const trying = tried?.part === part ? tried.item : null
  const setTrying = (item: WardrobeItem | null) => setTried(item ? { part, item } : null)
  const [open, setOpen] = useState<ShopItem | null>(null)
  // what a rider looks at in the Trough counts, as it did in the shop (usage stats' shop.look, the shop item's id): an
  // item opened, or one for sale tried on; nothing in the Locker, and nothing riding opens
  const countLook = (id: string | undefined) => {
    if (shop && id) track('shop.look', { item: id })
  }
  const openItem = (i: ShopItem) => {
    setOpen(i)
    countLook(i.id)
  }
  const tryOn = (i: WardrobeItem | null) => {
    setTrying(i)
    // one for sale, not one of the rider's own tried on again
    if (i && !unlocks.unlocked.has(i.id)) countLook(shopItemForWardrobe(i.id)?.id)
  }
  const pick = (p: TroughPart) => {
    setTried(null)
    onPart(p)
  }

  // New unlocks stay marked "New" while the rider is in the Locker. Those they looked at (their part open a moment)
  // count as seen once they leave, or put the app away (the badge clears then); a part with new items not looked at
  // has a dot, so one that gets another (the secret's) has its dot again
  const [viewed, setViewed] = useState<readonly string[]>([])
  const viewedRef = useRef<readonly string[]>([])
  const [seenHere, setSeenHere] = useState<readonly string[]>([])
  const newHere = useMemo(() => new Set([...fresh, ...seenHere]), [fresh, seenHere])
  useEffect(() => {
    if (shop) return
    const t = window.setTimeout(() => {
      const looked = fresh.filter((id) => slotOf(id) === part && !viewedRef.current.includes(id))
      if (looked.length === 0) return
      viewedRef.current = [...viewedRef.current, ...looked]
      setViewed(viewedRef.current)
    }, SEEN_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [part, shop, fresh])
  useEffect(() => {
    if (shop) return
    const flush = () => {
      void markSeen(viewedRef.current).then((ids) => {
        if (ids.length > 0) setSeenHere((s) => [...s, ...ids])
      })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [shop])
  const unseenSlots = new Set(fresh.filter((id) => !viewed.includes(id)).map(slotOf))

  // the Roman set: the word typed anywhere in the Locker but in a text field, not while a dialog is open, or inscribed
  // after a long press on the rider
  const [inscribing, setInscribing] = useState(false)
  const [inscription, setInscription] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const reveal = async () => {
    setInscribing(false)
    setInscription('')
    setNotice((await findSecret()) ? 'Something old turned up at the back of the locker.' : 'It has already answered you.')
  }
  useEffect(() => {
    if (shop) return
    const match = keyMatcher()
    const onKey = (e: KeyboardEvent) => {
      if (!isShortcut(e) || dialogOpen()) return
      if (match(e.key)) void reveal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shop])
  const press = useRef<number | null>(null)
  const pressAt = useRef<{ x: number; y: number } | null>(null)
  const startPress = (e: React.PointerEvent) => {
    if (shop) return
    if (press.current !== null) window.clearTimeout(press.current)
    pressAt.current = { x: e.clientX, y: e.clientY }
    press.current = window.setTimeout(() => setInscribing(true), LONG_PRESS_MS)
  }
  // a press that wanders is someone looking around the rider, not asking for the inscription
  const movePress = (e: React.PointerEvent) => {
    const at = pressAt.current
    if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 6) endPress()
  }
  const endPress = () => {
    if (press.current !== null) window.clearTimeout(press.current)
    press.current = null
    pressAt.current = null
  }
  const inscribe = (e: FormEvent) => {
    e.preventDefault()
    if (inscribes(inscription)) void reveal()
    else {
      setInscribing(false)
      setInscription('')
      setNotice('Nothing happens.')
    }
  }

  // what's on the rider in the pictures: what they wear, with whatever they're trying on in the Trough swapped in, on
  // their own body (not a shop rider's they're wearing) and dressed as the real look is (the minutes, the pet's hat and
  // treats, a mustache); once it's worn (Equip), the real look
  const ownBody = useWardrobe((s) => s.body)
  const { petHat, petFed, mustache } = useWardrobe((s) => s.dressing)
  const look = useMemo(
    () => (trying && worn[trying.slot] !== trying.id ? dressedLook({ ...worn, [trying.slot]: trying.id }, ownBody, unlocks.minutes, { petHat, petFed, mustache }) : ownLook),
    [trying, worn, ownLook, ownBody, unlocks.minutes, petHat, petFed, mustache],
  )
  // in the Trough, the parts with something for sale the rider hasn't got
  const saleSlots = useMemo(() => new Set<TroughPart>(forSale.filter((i) => !unlocks.unlocked.has(i.worn.id)).map(partOf)), [forSale, unlocks])

  const slotButton = ({ part: p, label, icon: Icon }: { part: TroughPart; label: string; icon: LucideIcon }) => {
    const on = part === p
    const dot = !shop && isSlot(p) && unseenSlots.has(p)
    const coin = shop && saleSlots.has(p)
    return (
      <button
        key={p}
        type="button"
        onClick={() => pick(p)}
        aria-pressed={on}
        aria-label={`${label}${dot ? ' (new)' : ''}`}
        title={isSlot(p) ? (itemById(worn[p])?.name ?? label) : label}
        className={cn(
          'no-drag relative flex h-14 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] leading-none transition-colors',
          on ? 'border-accent bg-accent/15 text-ink' : 'border-line bg-panel-2 text-ink-dim hover:border-line-strong hover:text-ink',
        )}
        data-testid={`part-${p}`}
      >
        <Icon className={cn('size-5', on ? 'text-accent' : 'text-ink-faint')} aria-hidden />
        {label}
        {dot && <span className="absolute right-1 top-1 size-2 rounded-full bg-accent" aria-hidden />}
        {coin && <HogCoin className="absolute right-1 top-1 size-2.5" />}
      </button>
    )
  }

  const road = <PixelScene look={look} night={0} scale={cropFor(look) === FAR_CROP ? 2 : 3} crop={cropFor(look)} animate riding fill className="mt-3" />
  const meta = PARTS.find((p) => p.part === part) ?? RIDE[0]!
  const HeadIcon = meta.icon
  const column = useRef<HTMLDivElement>(null)
  const stickAt = useStickyTop(column)
  const wearing = isSlot(part) ? itemById(worn[part]) : undefined
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]" data-testid={shop ? 'trough' : 'locker'}>
      <div ref={column} className="flex flex-col gap-3 self-start lg:sticky" style={{ top: stickAt }}>
        <Card
          className="select-none overflow-hidden p-3 [-webkit-touch-callout:none]"
          onPointerDown={startPress}
          onPointerMove={movePress}
          onPointerUp={endPress}
          onPointerLeave={endPress}
          onPointerCancel={endPress}
          onContextMenu={(e) => e.preventDefault()}
          data-testid="wardrobe-preview"
        >
          {/* the equipment screen: the rider's parts round them, the bike's on the other side */}
          <div className="grid grid-cols-[3.75rem_minmax(0,1fr)_3.75rem] items-start gap-2">
            <div className="flex flex-col gap-1.5">{RIDER.map(slotButton)}</div>
            <div className="min-w-0 self-center">
              {/* closes in on the part that's open */}
              <AvatarStage look={look} label="You" focus={isSlot(part) ? SLOT_FOCUS[part] : 'all'} petActs explore />
            </div>
            <div className="flex flex-col gap-1.5">{[...RIDE, BODY].map(slotButton)}</div>
          </div>
          {/* the rider on the bike: on the Pixel Road, or in 3D when that's chosen; left out on a phone, where it would
              push what's there to pick a screen further down (the avatar above wears it all) */}
          <div className={cn(!ON_THE_ROAD.has(part) && 'hidden md:block')}>
            {view === '3d' ? <RidingLive look={look} fallback={road} /> : road}
          </div>
        </Card>
        {/* one card per item tried on: what happened to the last (bought, say) never carries over to the next */}
        {shop && trying && <TryOn key={trying.id} item={trying} onOff={() => setTrying(null)} />}
        {inscribing && (
          <form onSubmit={inscribe} className="flex items-end gap-2">
            <label className="flex flex-1 flex-col gap-1 text-sm">
              <span className="eyebrow text-ink-faint">Inscribe</span>
              <input
                autoFocus
                value={inscription}
                onChange={(e) => setInscription(e.target.value)}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                className="rounded-lg border border-line-strong bg-panel-2 px-3 py-2 font-display text-lg tracking-widest"
                data-testid="wardrobe-inscribe"
              />
            </label>
            <Button type="submit">Inscribe</Button>
          </form>
        )}
        {notice && (
          <p className="text-sm text-ink-dim" role="status" data-testid="wardrobe-notice">
            {notice}
          </p>
        )}
        {/* off the bike: Hogbucks things, so only with an account */}
        {signedIn && (
          <div>
            <div className="eyebrow mb-1.5 text-ink-faint">Off the bike</div>
            <div className="grid grid-cols-3 gap-1.5">
              {OFF.map(({ part: p, label, icon: Icon }) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => pick(p)}
                  aria-pressed={part === p}
                  className={cn(
                    'no-drag flex items-center gap-2 rounded-lg border px-2.5 py-2 text-sm transition-colors',
                    part === p ? 'border-accent bg-accent/15 text-ink' : 'border-line bg-panel-2 text-ink-dim hover:border-line-strong hover:text-ink',
                  )}
                  data-testid={`part-${p}`}
                >
                  <Icon className={cn('size-4 shrink-0', part === p ? 'text-accent' : 'text-ink-faint')} aria-hidden />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex items-center gap-3 border-b border-line pb-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/15">
            <HeadIcon className="size-5 text-accent" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold leading-tight">{meta.label}</h2>
            {trying && worn[trying.slot] !== trying.id ? (
              <div className="text-sm text-ink-dim">
                Trying on <b className="text-ink">{trying.name}</b>
              </div>
            ) : wearing ? (
              <div className="text-sm text-ink-dim">
                Wearing <b className="text-ink">{wardrobe.petNames[wearing.id] ? petCalled(wearing.id, wardrobe.petNames[wearing.id]!) : wearing.name}</b>
              </div>
            ) : (
              'blurb' in meta && <div className="text-sm text-ink-dim">{meta.blurb}</div>
            )}
          </div>
        </div>
        {part === 'body' && !shop ? (
          <BodyPicker />
        ) : part === 'body' ? (
          <TroughSlot part="body" forSale={forSale} trying={trying} onTry={tryOn} balance={balance} units={units} found={found} />
        ) : isSlot(part) ? (
          shop ? (
            <TroughSlot part={part} forSale={forSale} trying={trying} onTry={tryOn} balance={balance} units={units} found={found} />
          ) : (
            <LockerSlot slot={part} units={units} found={found} newHere={newHere} loaded={loaded} />
          )
        ) : (
          <OffBike part={part} shop={shop} onOpen={openItem} />
        )}
      </div>
      {open && <ItemDialog item={open} onClose={() => setOpen(null)} inLocker={!shop} />}
    </div>
  )
}

/** The Locker's part of the rider: what's theirs to wear, and what riding opens next (never for sale). */
function LockerSlot({ slot, units, found, newHere, loaded }: { slot: Slot; units: AppSettings['units']; found: readonly string[]; newHere: ReadonlySet<string>; loaded: boolean }) {
  const wardrobe = useSettings((s) => s.wardrobe)
  const unlocks = useWardrobe((s) => s.unlocks)
  const worn = useWardrobe((s) => s.worn)
  const signedIn = useCloud((s) => s.status.signedIn)
  const forSale = useForSale()
  const navigate = useNavigate()
  // a secret's items aren't listed until it's found; one bought behind a secret (the shop's secret rider) shows once
  // it's found, bought or not. A shop item the rider hasn't bought is the Trough's, never the Locker's
  const items = itemsFor(slot).filter((i) => (!hiddenUntilOpen(i.unlock) || unlocks.unlocked.has(i.id)) && (!i.secret || unlocks.unlocked.has(i.id) || found.includes(i.secret)) && (i.unlock.kind !== 'bought' || unlocks.unlocked.has(i.id)))
  // least to get first, as in the Trough
  const costOf = useCostOf()
  const mine = items.filter((i) => unlocks.unlocked.has(i.id)).sort(byCost(costOf))
  const earn = items.filter((i) => !unlocks.unlocked.has(i.id)).sort(byCost(costOf))
  const inTrough = forSale.filter((i) => partOf(i) === slot && !unlocks.unlocked.has(i.worn.id)).length
  const where = (i: WardrobeItem) => (i.unlock.kind === 'bought' ? 'Bought' : i.unlock.kind === 'secret' ? 'Found' : i.unlock.kind === 'free' ? '' : 'Earned')
  const note = (i: WardrobeItem): string => {
    const p = unlocks.progress[i.id]
    const how = unlockLabel(i.unlock, units)
    return p && p.value > 0 ? `${how}. ${progressLabel(i.unlock, p, units)}` : how
  }
  const tile = (i: WardrobeItem, compact?: boolean) => {
    const open = unlocks.unlocked.has(i.id)
    const p = unlocks.progress[i.id]
    return (
      <ItemTile
        key={i.id}
        item={i}
        worn={worn[i.slot] === i.id}
        open={open}
        fresh={newHere.has(i.id)}
        note={open ? where(i) : note(i)}
        onPick={open ? () => wear(i) : undefined}
        compact={compact}
        nickname={i.slot === 'pet' ? wardrobe.petNames[i.id] : undefined}
        progress={!open && p && p.target > 0 ? p.value / p.target : undefined}
      />
    )
  }
  const grid = cn('grid gap-3', wideSlot(slot) ? 'grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]')
  const chose = ownField(slot) ? wardrobe[slot] : wardrobe.outfit[slot]
  const fallback = chose !== worn[slot]
  // a costume that covers the legs hides the pants: they're greyed while it's on, and kept for when it comes off
  const wornJersey = itemById(worn.jersey)
  const legsHidden = slot === 'pants' && wornJersey?.slot === 'jersey' && costumeCoversLegs(wornJersey.look as JerseyLook)
  const designs = (list: WardrobeItem[]) => list.filter((i) => !i.swatch)
  const colours = (list: WardrobeItem[]) => list.filter((i) => i.swatch)
  return (
    <>
      {fallback && loaded && <p className="text-sm text-ink-dim">Your choice here isn't open on this device yet, so you're wearing the default until it is.</p>}
      {slot === 'pet' && worn.pet !== 'pet.none' && <PetNamer key={worn.pet} id={worn.pet} />}
      {/* a treat to give and a hat to pick, bought in the Trough */}
      {slot === 'pet' && <PetShopBits />}
      {legsHidden && <p className="text-sm text-ink-dim">Your costume covers your legs. What you pick here shows again when you take it off.</p>}
      <div className={cn('flex flex-col gap-6', legsHidden && 'opacity-50 grayscale')}>
        <Band tone="yours" title="Yours" count={mine.length} note="Tap one to wear it.">
          <div className={grid}>{designs(mine).map((i) => tile(i))}</div>
          {colours(mine).length > 0 && <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">{colours(mine).map((i) => tile(i, true))}</div>}
        </Band>
        {signedIn && inTrough > 0 && (
          <button
            type="button"
            onClick={() => void navigate({ to: '/trough', search: { slot } })}
            className="no-drag flex items-center gap-2 self-start rounded-xl border border-gold/40 bg-gold/5 px-4 py-2.5 text-sm hover:border-gold/70"
            data-testid="locker-to-trough"
          >
            <HogCoin className="size-4" /> {inTrough === 1 ? 'One more' : `${inTrough} more`} in the Trough <ChevronRight className="size-4 text-ink-faint" aria-hidden />
          </button>
        )}
        {earn.length > 0 && (
          <Band tone="earn" title="Earn by riding" count={earn.length} note="Never for sale. They open as you ride.">
            <div className={grid}>{designs(earn).map((i) => tile(i))}</div>
            {colours(earn).length > 0 && <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">{colours(earn).map((i) => tile(i, true))}</div>}
          </Band>
        )}
      </div>
    </>
  )
}

/**
 * The Trough's part of the rider (whole bodies under Body): everything for it in one list, least to get first (Ray's
 * call: Hogbucks and minutes ridden count the same): what's for sale at its price, tried on with a tap; what's the
 * rider's already, Owned, tried on with a tap too and put on with Equip; and what riding opens, greyed, with how far
 * there is to go.
 */
function TroughSlot({ part, forSale, trying, onTry, balance, units, found }: { part: Slot | 'body'; forSale: (ShopItem & { worn: WardrobeItem })[]; trying: WardrobeItem | null; onTry: (i: WardrobeItem | null) => void; balance: number; units: AppSettings['units']; found: readonly string[] }) {
  const unlocks = useWardrobe((s) => s.unlocks)
  const worn = useWardrobe((s) => s.worn)
  const prices = useHogbucks((s) => s.prices)
  const costOf = useCostOf()
  // a whole body is worn as a jersey, so it's under Jersey in the Locker
  const slot: Slot = part === 'body' ? 'jersey' : part
  const sale = new Map(forSale.map((i) => [i.worn.id, i]))
  const bodies = new Set(forSale.filter((i) => partOf(i) === 'body').map((i) => i.worn.id))
  // the designs for this part (not the colours): a secret's only once found; a shop item only where the Trough sells it
  const items =
    part === 'body'
      ? forSale.filter((i) => partOf(i) === 'body').map((i) => i.worn)
      : itemsFor(slot).filter(
          (i) =>
            !i.swatch &&
            !bodies.has(i.id) &&
            (!hiddenUntilOpen(i.unlock) || unlocks.unlocked.has(i.id)) &&
            (!i.secret || unlocks.unlocked.has(i.id) || found.includes(i.secret)) &&
            (i.unlock.kind !== 'bought' || unlocks.unlocked.has(i.id) || sale.has(i.id)),
        )
  const rows = items
    .map((i) => {
      const owned = unlocks.unlocked.has(i.id)
      const forSaleHere = !owned ? sale.get(i.id) : undefined
      const price = forSaleHere ? (prices?.get(forSaleHere.id) ?? forSaleHere.price ?? 0) : 0
      const p = unlocks.progress[i.id]
      return { i, owned, forSaleHere, price, p, cost: costOf(i) }
    })
    .sort((a, b) => a.cost - b.cost || a.i.name.localeCompare(b.i.name))
  const grid = cn('grid gap-3', wideSlot(slot) ? 'grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]')
  /** What riding still takes, on the tag, where time is the whole rule: exact minutes to go. */
  const toGo = (i: WardrobeItem, p: { value: number; target: number } | undefined): string | null => {
    const total = minutesShown(i.unlock)
    if (total === null) return null
    // hours count in hours, the minutes ladder and the egg in minutes
    const done = !p ? 0 : i.unlock.kind === 'hours' ? p.value * 60 : p.value
    // the egg with its minutes in: what's left is the long ride it hatches on
    if (i.unlock.kind === 'hatch' && done >= total) return `A ${i.unlock.rideMin}-min ride`
    return `${hogbucks(Math.max(1, Math.ceil(total - done)))} min to go`
  }
  if (rows.length === 0) return <p className="text-sm text-ink-dim">Nothing in the Trough for this yet.</p>
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-faint">
        <span>Least to get first: a minute of riding counts the same as a Hogbuck.</span>
        <span className="flex items-center gap-1">
          <HogCoin className="size-3.5" /> for sale
        </span>
        <span className="flex items-center gap-1 text-good">
          <Check className="size-3.5" aria-hidden /> owned
        </span>
        <span className="flex items-center gap-1">
          <Lock className="size-3" aria-hidden /> earn by riding
        </span>
      </p>
      <div className={grid}>
        {rows.map(({ i, owned, forSaleHere, price, p }) =>
          forSaleHere ? (
            <ItemTile
              key={i.id}
              item={i}
              worn={false}
              open={false}
              fresh={false}
              note=""
              onPick={() => onTry(trying?.id === i.id ? null : i)}
              price={price}
              short={Math.max(0, price - balance)}
              trying={trying?.id === i.id}
            />
          ) : owned ? (
            <ItemTile
              key={i.id}
              item={i}
              worn={worn[i.slot] === i.id}
              open
              fresh={false}
              note=""
              owned
              trying={trying?.id === i.id}
              // tried on here, as anything for sale is; what they wear already takes off whatever's being tried
              onPick={() => onTry(trying?.id === i.id || worn[i.slot] === i.id ? null : i)}
              onEquip={trying?.id === i.id && worn[i.slot] !== i.id ? () => wear(i) : undefined}
            />
          ) : (
            <ItemTile
              key={i.id}
              item={i}
              worn={false}
              open={false}
              fresh={false}
              note={p && p.value > 0 ? `${unlockLabel(i.unlock, units)}. ${progressLabel(i.unlock, p, units)}` : unlockLabel(i.unlock, units)}
              progress={p && p.target > 0 ? p.value / p.target : undefined}
              earn={toGo(i, p)}
            />
          ),
        )}
      </div>
    </div>
  )
}

/**
 * Trying something on in the Trough: what it is, and what it costs and buying it (then it's worn, and in the Locker);
 * or, one of the rider's own, putting it on with Equip.
 */
function TryOn({ item, onOff }: { item: WardrobeItem; onOff: () => void }) {
  const sale = SHOP.find((i) => i.wardrobe === item.id)
  const price = useHogbucks((s) => (sale ? (s.prices?.get(sale.id) ?? sale.price) : null))
  const owned = useHogbucks((s) => s.owned)
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  const owed = useHogbucks((s) => s.me?.owed ?? 0)
  // the rider's already: earned by riding, found, or bought before
  const mine = useWardrobe((s) => s.unlocks.unlocked.has(item.id))
  const wearingIt = useWardrobe((s) => s.worn[item.slot] === item.id)
  const now = useNow(60_000)
  // one key per purchase: a double tap or a retry sends the same one and buys once
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [bought, setBought] = useState(false)
  const navigate = useNavigate()
  if (!sale && !mine) return null
  const problem = sale ? buyProblem(sale, price, balance, owned, now, owed) : null
  const buy = async () => {
    if (!sale) return
    setBusy(true)
    setSaid(null)
    try {
      await buyItem(sale.id, key)
      setKey(tapKey())
      // bought: it's worn at once (it's on in the picture already), and the Trough moves on
      wear(item)
      setBought(true)
      setSaid('It’s yours, and you’re wearing it. It’s in your Locker for good.')
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const toLocker = (
    <Button size="sm" variant="secondary" onClick={() => void navigate({ to: '/you', search: { tab: 'locker', slot: item.slot } })} data-testid="trough-view-in-locker">
      View in Locker
    </Button>
  )
  const takeOff = (
    <Button size="sm" variant="ghost" onClick={onOff}>
      Take it off
    </Button>
  )
  // the rider's own, not bought just now: Equip, or worn already
  if (mine && !bought)
    return (
      <Card className="border-good/60 p-4" data-testid="trough-try-on">
        <div className="eyebrow flex items-center gap-1 text-good">
          <Check className="size-3.5" aria-hidden /> {wearingIt ? 'Wearing' : 'Yours'}
        </div>
        <div className="mt-0.5 font-display text-xl font-semibold">{sale?.name ?? item.name}</div>
        {(sale?.blurb ?? item.blurb) && <p className="mt-1 text-sm text-ink-dim">{sale?.blurb ?? item.blurb}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {wearingIt ? (
            toLocker
          ) : (
            <>
              <Button size="sm" variant="primary" onClick={() => wear(item)} data-testid="trough-equip">
                <Check className="size-4" aria-hidden /> Equip
              </Button>
              {takeOff}
            </>
          )}
        </div>
      </Card>
    )
  if (!sale) return null
  return (
    <Card className="border-gold/60 p-4" data-testid="trough-try-on">
      <div className="eyebrow text-ink-faint">Trying on</div>
      <div className="mt-0.5 flex items-center justify-between gap-3">
        <div className="font-display text-xl font-semibold">{sale.name}</div>
        {price !== null && <HogAmount n={price} className="text-lg font-semibold" />}
      </div>
      <p className="mt-1 text-sm text-ink-dim">{sale.blurb}</p>
      {problem && problem !== 'Already yours.' && <p className="mt-1 text-sm text-ink-faint">{problem}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy || problem !== null || owns(owned, sale.id, now)} onClick={() => void buy()} data-testid="trough-buy">
          <HogCoin className="size-4" /> {price === null ? 'Buy' : `Buy for ${hogbucks(price)}`}
        </Button>
        {bought ? toLocker : takeOff}
      </div>
      {said && <p className="mt-2 text-sm font-semibold">{said}</p>}
    </Card>
  )
}

/**
 * Off the bike, in the Locker (what the rider has: a tap opens it to turn on or use) or the Trough (what's for sale;
 * the stash's things can always be bought again).
 */
function OffBike({ part, shop, onOpen }: { part: Off; shop: boolean; onOpen: (i: ShopItem) => void }) {
  const secrets = useFound()
  const owned = useHogbucks((s) => s.owned)
  const prices = useHogbucks((s) => s.prices)
  const onNow = useOnNow()
  const now = useNow(60_000)
  const def = OFF.find((o) => o.part === part)
  if (!def) return null
  const items = SHOP.filter((i) => def.shelves.includes(i.shelf) && !i.wardrobe && shopShows(i, { phone: isNative(), secrets }) && (part === 'stash') === inStash(i))
  // the Trough lists it all, the rider's own tagged (a tap opens it, with the way to it in the Locker), cheapest first;
  // the Locker only what's the rider's
  const price = (i: ShopItem) => prices?.get(i.id) ?? i.price ?? Infinity
  const list = shop ? [...items].sort((a, b) => price(a) - price(b)) : items.filter((i) => owns(owned, i.id, now))
  return (
    <div className="flex flex-col gap-4">
      {list.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
          {list.map((i) => (
            <ItemCard key={i.id} item={i} onOpen={() => onOpen(i)} locker={!shop} on={!shop && onNow.has(i.id)} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-dim">{shop ? 'Nothing in the Trough for this yet.' : 'Nothing here yet. The Trough has some.'}</p>
      )}
      {/* the dares themselves, priced but never sold here: watchers send them from the tray */}
      {shop && part === 'stash' && <WatchSends />}
    </div>
  )
}

/** What the rider has on off the bike, so the Locker can mark it: road packs, the ride and entrance in the sky, the coach's outfit and ride. */
function useOnNow(): ReadonlySet<string> {
  const road = useRoadChoice()
  const sky = useSkyChoice()
  const coach = useCoachPicks()
  return useMemo(() => {
    const on = new Set<string>(SHOP.filter((i) => i.shelf === 'road' && roadPackOn(road, i.id)).map((i) => i.id))
    for (const id of [sky.ride, sky.entrance, coach.outfit, coach.ride]) if (id) on.add(id)
    return on
  }, [road, sky, coach])
}

/** A name for the pet the rider has with them, which friends see with the avatar: held to the word filter. */
function PetNamer({ id }: { id: string }) {
  const saved = useSettings((s) => s.wardrobe.petNames[id] ?? '')
  const [name, setName] = useState(saved)
  const [problem, setProblem] = useState<string | null>(null)
  const pet = petNoun(id)
  const save = (e: FormEvent) => {
    e.preventDefault()
    const p = petNameProblem(name)
    setProblem(p)
    if (p) return
    const tidy = tidyPetName(name)
    setName(tidy)
    void patchWardrobe((w) => {
      const { [id]: _old, ...rest } = w.petNames
      return { petNames: tidy ? { ...rest, [id]: tidy } : rest }
    })
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-1.5" data-testid="pet-namer">
      <label className="flex flex-col gap-1 text-sm">
        <span className="eyebrow text-ink-faint">Name your {pet}</span>
        <span className="flex items-center gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={PET_NAME_MAX}
            autoComplete="off"
            className="w-56 rounded-lg border border-line-strong bg-panel-2 px-3 py-1.5"
            data-testid="pet-name"
          />
          <Button type="submit" disabled={tidyPetName(name) === saved}>
            Save
          </Button>
        </span>
      </label>
      {problem ? (
        <p className="text-sm text-ink-dim" role="alert">
          {problem}
        </p>
      ) : (
        <p className="text-xs text-ink-faint">Only you see it.</p>
      )}
    </form>
  )
}

/** The rider's own body: all of it free, and the same on the road, in 3D and on the profile friends see. */
function BodyPicker() {
  const w = useSettings((s) => s.wardrobe)
  const sex = useWardrobe((s) => s.look.body.sex)
  const swatches = (label: string, list: readonly Swatch[], chosen: string, field: 'skin' | 'hair') => (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-lg font-semibold">{label}</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {list.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={chosen === s.id}
            title={s.name}
            aria-label={s.name}
            onClick={() => void patchWardrobe(() => ({ [field]: s.id }))}
            className={cn('no-drag size-10 rounded-full border-2 transition-transform hover:scale-105', chosen === s.id ? 'border-accent ring-2 ring-accent' : 'border-line')}
            style={{ background: s.colour }}
            data-testid={`${field}-${s.id}`}
          />
        ))}
      </div>
    </section>
  )
  return (
    <div className="flex flex-col gap-5" data-testid="wardrobe-you">
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Body</h2>
        <Segmented
          value={w.sex ?? 'profile'}
          onChange={(v) => void patchWardrobe(() => ({ sex: v === 'profile' ? null : v }))}
          options={[
            { value: 'profile', label: 'As my profile', hint: 'The sex in Settings → Profile' },
            { value: 'male', label: 'Male' },
            { value: 'female', label: 'Female' },
          ]}
          ariaLabel="Body"
          className="self-start"
        />
        {w.sex === null && <p className="text-sm text-ink-dim">From your profile: {sex === 'female' ? 'female' : 'male'}.</p>}
      </section>
      {swatches('Skin', SKIN_TONES, w.skin, 'skin')}
      {swatches('Hair', HAIR_COLOURS, w.hair, 'hair')}
      <p className="text-sm text-ink-dim">Friends see you like this on your profile, and you ride like this on the Pixel Road and in 3D.</p>
    </div>
  )
}
