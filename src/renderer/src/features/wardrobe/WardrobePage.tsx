import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, Lock } from 'lucide-react'
import {
  costumeCoversLegs,
  DEFAULT_OUTFIT,
  EXTRA_SLOTS,
  HAIR_COLOURS,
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
  tidyPetName,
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
import { WARDROBE_ACCENT, useWardrobe, wardrobeStore } from '../../wardrobe/store'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { SLOT_FOCUS } from '@core/avatar/animate'
import { shopItemForWardrobe } from '@core/hogbucks/shop'
import { AvatarStage } from '../avatar/AvatarStage'
import { PetShopBits } from '../hogbucks/Silly'
import { FAR_CROP, NEAR_CROP, type Crop } from './crops'
import { PixelScene, PixelSprite } from './pixel'
import { releaseStills, riderStills } from './rider-still'

// The Wardrobe: what the rider wears on the road, the same on the Pixel Road
// and in 3D. Items open as they ride (worked out from their rides, never
// stored); a locked one says how to earn it and how far along they are. The
// Roman set isn't listed until it's found: SPQR typed on this page, or written
// into the field a long press on the rider brings up (the iPhone has no keys).

type Tab = Slot | 'you'

const NO_SECRETS: readonly string[] = []

// development builds list shop items not on sale yet, as the shop greys them
const DEV = import.meta.env.DEV

// You first: the body comes before what's worn on it, and it's where the page opens; then head to toe, the bike, and
// what comes along for the ride
const SLOTS: { value: Tab; label: string }[] = [
  { value: 'you', label: 'You' },
  { value: 'helmet', label: 'Helmet' },
  { value: 'hat', label: 'Hat' },
  { value: 'eyewear', label: 'Shades' },
  { value: 'face', label: 'Face' },
  { value: 'jersey', label: 'Jersey' },
  { value: 'back', label: 'Back' },
  { value: 'pants', label: 'Pants' },
  { value: 'bike', label: 'Bike' },
  { value: 'bits', label: 'Bike bits' },
  { value: 'wheels', label: 'Wheels' },
  { value: 'trail', label: 'Trail' },
  { value: 'pet', label: 'Pet' },
  { value: 'aura', label: 'Aura' },
]

const isExtra = (slot: Slot): slot is ExtraSlot => (EXTRA_SLOTS as readonly Slot[]).includes(slot)
/** Slots kept as fields of their own in the settings, outside the outfit (settings.ts says why). */
const ownField = (slot: Slot): slot is ExtraSlot | 'eyewear' => slot === 'eyewear' || isExtra(slot)
/** The extras that need the road behind and the sky above to be seen: pets, trails, auras, and the tall bike bits. */
const WIDE: ReadonlySet<string> = new Set(['bits.flag', 'bits.pirate', 'bits.balloon', 'back.wings'])
const wide = (item: WardrobeItem): boolean => item.slot === 'pet' || item.slot === 'trail' || item.slot === 'aura' || WIDE.has(item.id)
/** How the road picture is cropped round a look: wide when something rides along behind or above. */
const cropFor = (look: Look): Crop => (look.pet.kind !== 'none' || look.trail.kind !== 'none' || look.aura.kind !== 'none' || ['flag', 'pirate', 'balloon'].includes(look.bits.kind) || look.back.kind === 'wings' ? FAR_CROP : NEAR_CROP)
/** A tile's picture of an extra: the whole scene for what's wide, round the rider for the rest. */
const TILE_NEAR: Crop = { x0: -38, x1: 34, y0: -64, y1: 6 }
/** How long a press on the rider takes to bring up the inscription, ms. */
const LONG_PRESS_MS = 700
/**
 * How long a tab has to be on screen before its new items count as seen, ms. A glance on the way to another tab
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

/** Counts the new unlocks in the slots the rider looked at as seen; the ids it marked. */
async function markSeen(slots: readonly Slot[]): Promise<string[]> {
  const ids = wardrobeStore.getState().fresh.filter((id) => slots.includes(slotOf(id)!))
  if (ids.length === 0) return []
  await patchWardrobe((w) => ({ seen: [...new Set([...w.seen, ...ids])].slice(-200) }))
  return ids
}

/** Adds the secret to the rider's wardrobe settings; false when it was already found. */
const findSecret = (): Promise<boolean> => patchWardrobe((w) => (w.secrets.includes(ROMAN_SECRET) ? null : { secrets: [...w.secrets, ROMAN_SECRET] }))

/**
 * The rider on the bike in 3D, as a still: the page keeps one live 3D scene (the avatar above), so this is drawn once
 * per look and its renderer let go straight after.
 */
function RidingStill({ look }: { look: Look }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    riderStills(look, ['three'])
      .then((s) => live && setSrc(s.three))
      .catch((e: unknown) => console.error('[wardrobe] the 3D rider could not be drawn', e))
      .finally(() => void releaseStills())
    return () => {
      live = false
    }
  }, [look])
  // not draggable and not a target, so a long press on the iPhone stays the card's (no image callout to cancel it)
  return src ? (
    <img src={src} alt="You on the bike" draggable={false} className="pointer-events-none mt-3 h-auto w-full rounded-lg" data-testid="wardrobe-ride-still" />
  ) : (
    <div className="mt-3 aspect-[4/3] w-full rounded-lg bg-panel-2" />
  )
}

function ItemTile({ item, worn, open, fresh, note, onWear, compact, nickname }: { item: WardrobeItem; worn: boolean; open: boolean; fresh: boolean; note: string; onWear: () => void; compact?: boolean; nickname?: string }) {
  const body = useWardrobe((s) => s.look.body)
  const look = useMemo(() => itemLook(item, body), [item, body])
  const dim = !open && 'opacity-40 grayscale'
  return (
    <button
      type="button"
      onClick={onWear}
      disabled={!open}
      aria-pressed={worn}
      data-item={item.id}
      className={cn(
        'no-drag flex flex-col items-center gap-1.5 rounded-xl border bg-panel-2 p-2 text-left transition-colors',
        worn ? 'border-accent ring-2 ring-accent' : 'border-line hover:border-line-strong',
        !open && 'cursor-default',
      )}
    >
      {isExtra(item.slot) ? (
        <PixelScene look={look} night={0} scale={wide(item) ? 1 : 2} crop={wide(item) ? FAR_CROP : TILE_NEAR} fill className={cn(dim)} />
      ) : (
        <PixelSprite look={look} scale={compact ? 1 : 2} className={cn(dim)} />
      )}
      <span className="flex w-full items-center gap-1.5 text-sm font-semibold">
        {!open && <Lock className="size-3.5 shrink-0 text-ink-faint" aria-hidden />}
        <span className="truncate">{nickname ? petCalled(item.id, nickname) : item.name}</span>
        {worn && <Check className="ml-auto size-4 shrink-0 text-accent" aria-label="Wearing" />}
        {fresh && !worn && <span className="eyebrow ml-auto rounded-sm bg-accent px-1 text-on-accent">New</span>}
      </span>
      {item.line && <span className="eyebrow w-full text-ink-faint">{`${item.line.name} ${item.line.step} of 5`}</span>}
      {item.blurb && <span className="w-full text-xs leading-snug text-ink-dim">{item.blurb}</span>}
      {note && <span className="w-full text-xs leading-snug text-ink-faint">{note}</span>}
    </button>
  )
}

/** The Wardrobe, on the You page beside your profile (`embedded`: no page title or margins of its own). */
export function WardrobePage({ embedded = false }: { embedded?: boolean }) {
  const [tab, setTab] = useState<Tab>('you')
  const view = useSettings((s) => s.avatar.view)
  const slot: Slot = tab === 'you' ? 'helmet' : tab
  const [inscribing, setInscribing] = useState(false)
  const [inscription, setInscription] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const units = useSettings((s) => s.units)
  const wardrobe = useSettings((s) => s.wardrobe)
  const unlocks = useWardrobe((s) => s.unlocks)
  const worn = useWardrobe((s) => s.worn)
  const look = useWardrobe((s) => s.look)
  const fresh = useWardrobe((s) => s.fresh)
  const loaded = useWardrobe((s) => s.data !== null)
  // the secrets found, as the wardrobe counts them (never the brainrot one on the iPhone, WardrobeSync)
  const found = useWardrobe((s) => s.data?.secrets ?? NO_SECRETS)

  // New unlocks stay marked "New" while the rider is here. Those in the tabs they looked at count as seen once they
  // leave, or put the app away (the badge clears then); a tab with new items they haven't looked at yet has a dot.
  const [viewed, setViewed] = useState<readonly Tab[]>([])
  const viewedRef = useRef<readonly Tab[]>([])
  const [seenHere, setSeenHere] = useState<readonly string[]>([])
  const newHere = useMemo(() => new Set([...fresh, ...seenHere]), [fresh, seenHere])
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (viewedRef.current.includes(tab)) return
      viewedRef.current = [...viewedRef.current, tab]
      setViewed(viewedRef.current)
    }, SEEN_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [tab])
  useEffect(() => {
    const flush = () => {
      void markSeen(viewedRef.current.filter((t): t is Slot => t !== 'you')).then((ids) => {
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
  }, [])
  const freshSlots = new Set(fresh.map(slotOf))
  const tabs = SLOTS.map((t) => (t.value !== 'you' && freshSlots.has(t.value) && !viewed.includes(t.value) ? { ...t, dot: 'new' } : t))

  const reveal = async () => {
    setInscribing(false)
    setInscription('')
    setNotice((await findSecret()) ? 'Something old turned up at the back of the wardrobe.' : 'It has already answered you.')
  }

  // the word, typed anywhere on the page but in a text field, and not while a dialog is open
  useEffect(() => {
    const match = keyMatcher()
    const onKey = (e: KeyboardEvent) => {
      if (!isShortcut(e) || dialogOpen()) return
      if (match(e.key)) void reveal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // a long press on the rider brings up the inscription
  const press = useRef<number | null>(null)
  const startPress = () => {
    if (press.current !== null) window.clearTimeout(press.current)
    press.current = window.setTimeout(() => setInscribing(true), LONG_PRESS_MS)
  }
  const endPress = () => {
    if (press.current !== null) window.clearTimeout(press.current)
    press.current = null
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

  // shades and the minutes ladder's slots came after the outfit and are kept on their own (settings.ts says why)
  const wear = (item: WardrobeItem) => void patchWardrobe((w) => (ownField(item.slot) ? { [item.slot]: item.id } : { outfit: { ...w.outfit, [item.slot]: item.id } }))

  // a secret's items aren't listed until it's found; one bought behind a secret (the shop's secret rider) shows once
  // it's found, bought or not. A shop item shows only once the shop sells it (`ready`), as the shop does: development
  // builds list the rest too
  const items = itemsFor(slot).filter(
    (i) =>
      (i.unlock.kind !== 'secret' || unlocks.unlocked.has(i.id)) &&
      (!i.secret || unlocks.unlocked.has(i.id) || found.includes(i.secret)) &&
      (i.unlock.kind !== 'bought' || DEV || unlocks.unlocked.has(i.id) || shopItemForWardrobe(i.id)?.ready === true),
  )
  const designs = items.filter((i) => !i.swatch)
  const colours = items.filter((i) => i.swatch)
  const note = (i: WardrobeItem): string => {
    if (unlocks.unlocked.has(i.id)) return i.unlock.kind === 'secret' ? 'Found' : ''
    const p = unlocks.progress[i.id]
    const how = unlockLabel(i.unlock, units)
    return p && p.value > 0 ? `${how}. ${progressLabel(i.unlock, p, units)}` : how
  }
  const tile = (i: WardrobeItem, compact?: boolean) => (
    <ItemTile
      key={i.id}
      item={i}
      worn={worn[i.slot] === i.id}
      open={unlocks.unlocked.has(i.id)}
      fresh={newHere.has(i.id)}
      note={note(i)}
      onWear={() => wear(i)}
      compact={compact}
      nickname={i.slot === 'pet' ? wardrobe.petNames[i.id] : undefined}
    />
  )
  const chose = ownField(slot) ? wardrobe[slot] : wardrobe.outfit[slot]
  const fallback = tab !== 'you' && chose !== worn[slot]
  // a costume that covers the legs hides the pants: they're greyed while it's on, and kept for when it comes off
  const wornJersey = itemById(worn.jersey)
  const legsHidden = slot === 'pants' && wornJersey?.slot === 'jersey' && costumeCoversLegs(wornJersey.look as JerseyLook)

  return (
    <div className={embedded ? undefined : 'mx-auto max-w-7xl px-4 pb-12 md:px-8'} data-testid="wardrobe-page">
      {embedded ? (
        <>
          <h1 className="sr-only">Wardrobe</h1>
          <p className="mb-4 text-sm text-ink-dim">What you wear on the road, on the Pixel Road and in 3D, and on your profile. Ride to earn more.</p>
        </>
      ) : (
        <PageHeader title="Wardrobe" subtitle="What you wear on the road, on the Pixel Road and in 3D. Ride to earn more." />
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Card
            className="select-none overflow-hidden p-3 [-webkit-touch-callout:none]"
            onPointerDown={startPress}
            onPointerUp={endPress}
            onPointerLeave={endPress}
            onPointerCancel={endPress}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="wardrobe-preview"
          >
            {/* closes in on what the tab changes; below, the rider on the bike: on the Pixel Road, or in 3D when that's chosen */}
            <AvatarStage look={look} label="You" focus={SLOT_FOCUS[tab]} petActs />
            {view === '3d' ? (
              <RidingStill look={look} />
            ) : (
              <PixelScene look={look} night={0} scale={cropFor(look) === FAR_CROP ? 2 : 3} crop={cropFor(look)} animate fill className="mt-3" />
            )}
          </Card>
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
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Segmented value={tab} onChange={setTab} options={tabs} ariaLabel="What to change" className="flex-wrap self-start" />
          {fallback && loaded && <p className="text-sm text-ink-dim">Your choice here isn't open on this device yet, so you're wearing the default until it is.</p>}
          {tab === 'pet' && worn.pet !== 'pet.none' && <PetNamer key={worn.pet} id={worn.pet} />}
          {/* a treat to give and a hat to pick, from the Hogbucks shop */}
          {tab === 'pet' && <PetShopBits />}
          {legsHidden && <p className="text-sm text-ink-dim">Your costume covers your legs. What you pick here shows again when you take it off.</p>}
          {tab === 'you' ? (
            <BodyPicker />
          ) : (
            <div className={cn('flex flex-col gap-3', legsHidden && 'opacity-50 grayscale')}>
              <div className={cn('grid gap-3', ['pet', 'trail', 'aura'].includes(slot) ? 'grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]')}>
                {designs.map((i) => tile(i))}
              </div>
              {colours.length > 0 && (
                <>
                  <h2 className="font-display text-lg font-semibold">Colours</h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">{colours.map((i) => tile(i, true))}</div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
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
