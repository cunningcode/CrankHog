import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Flag, X } from 'lucide-react'
import { gameItemPicture } from '@game/ui'
import { owns, type ShopItem } from '@core/hogbucks/shop'
import { BOARD_WORDS_MAX, fortuneFor, HILL_NAME_MAX, sillyTextProblem, STAR_NAME_MAX, statueSpots, tidy, type MyBoard, type Showcase } from '@core/hogbucks/silly'
import { drawBoardPreview, drawHillPreview, drawStarPreview, drawStatuePreview, drawToilet, drawWell, TOSS_MS } from '@core/hogbucks/silly-art'
import { hogbucks } from '@core/hogbucks/ranks'
import { climbsOf, type Climb } from '@core/journeys/climbs'
import { drawAvatarScene } from '@core/avatar/figure'
import type { Pose } from '@core/avatar/animate'
import { avatarTrick, PET_ACT_S, type PetAct } from '@core/pixel-road/extras'
import { SpriteCache } from '@core/pixel-road'
import { crownWords, PET_FULL, PET_HATS, petNoun, resolveLook, toCrown, withPetHat, type Look, type PetHatKind } from '@core/wardrobe'
import { useCoachPack } from '../../coach/custom'
import { PersonaAvatar } from '../../coach/PersonaAvatar'
import { speak } from '../../audio/tts'
import { builtInCourse, JOURNEY_CHOICES } from '../../community/course-outline'
import { useCommunity } from '../../community/runtime'
import { useCloud } from '../../cloud/runtime'
import { openReport } from '../../community/safety'
import { hogbucksCloud } from '../../hogbucks/client'
import { dietPet, giveTreat, sentence } from '../../hogbucks/pets'
import { buyItem, refreshShop, tapKey, useItem as spendItem } from '../../hogbucks/shop'
import { refreshSilly, useSilly } from '../../hogbucks/silly'
import { useHogbucks } from '../../hogbucks/store'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { WARDROBE_ACCENT, useWardrobe } from '../../wardrobe/store'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Select } from '../../ui/form'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { HogCoin } from './HogCoin'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

// The shop's pets and silly shelves (core/hogbucks/shop.ts): their pictures,
// what each does once it's the rider's (a treat to give, a hat to pick, a
// coin to toss, a star or a hill to name, a statue to stand, a board to put up
// on a friend's road), what a profile shows from them, and the boards friends
// put on the rider's own road, with a way to report or take each one down.
// What riders write goes through Community's word filter before it goes up,
// and the database checks the rest (supabase/migrations/*_hogbucks_shop_silly.sql).

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const sprites = new SpriteCache()
const STAND: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'rest', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }
type Picture = { w: number; h: number; px: Uint32Array }

/** A picture from core on a canvas, sharp at any size; drawn again each frame (about 12 a second) while `animate`. */
export function PixelArt({ paint, animate = false, className, label }: { paint: (ms: number) => Picture; animate?: boolean; className?: string; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const put = (ms: number) => {
      const art = paint(ms)
      if (el.width !== art.w || el.height !== art.h) {
        el.width = art.w
        el.height = art.h
      }
      const img = new ImageData(art.w, art.h)
      new Uint32Array(img.data.buffer).set(art.px)
      ctx.putImageData(img, 0, 0)
    }
    put(performance.now())
    if (!animate || reduced) return
    let raf = 0
    let last = 0
    const loop = (now: number) => {
      const due = now - last >= 80
      if (due) last = now
      raf = nextDecorationFrame(loop, last + 80 - now)
      if (!due) return
      put(now)
    }
    raf = nextDecorationFrame(loop)
    return () => dropFrame(raf)
  }, [animate, reduced, paint])
  return <canvas ref={canvas} className={cn('block', className)} style={{ imageRendering: 'pixelated' }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}

/** The rider's own look, with a pet to show off when they have none (a sausage dog). */
function usePetLook(hat?: PetHatKind | null): Look {
  const look = useWardrobe((s) => s.look)
  return useMemo(() => {
    const base = look.pet.kind === 'none' ? { ...look, pet: resolveLook({ pet: 'pet.dog' }, WARDROBE_ACCENT).pet } : look
    return hat === undefined ? base : withPetHat(base, hat)
  }, [look, hat])
}

/** The avatar's corner the pet stands in: the whole picture, small, for the shop's cards. */
function paintPet(look: Look, act: (ms: number) => PetAct | null) {
  return (ms: number) => drawAvatarScene(look, STAND, { night: 0, t: Math.floor(ms / 110), petAct: act(ms) })
}

/** A pets-shelf item's picture: the rider's pet (or a dog) with a hat, doing its tricks, or eating a treat. */
function PetArt({ item, big }: { item: ShopItem; big: boolean }) {
  const [hatAt] = useState(() => performance.now())
  const look = usePetLook(item.id === 'pet-hat' ? undefined : null)
  const paint = useMemo(() => {
    if (item.id === 'pet-hat')
      return (ms: number) => {
        // the hats in turn, each for a second and a half
        const hat = PET_HATS[Math.floor((ms - hatAt) / 1500) % PET_HATS.length]!.id
        return drawAvatarScene(withPetHat(look, hat), STAND, { night: 0, t: Math.floor(ms / 110) })
      }
    if (item.id === 'pet-tricks') return paintPet(look, (ms) => avatarTrick(ms + 4000))
    return paintPet(look, (ms) => {
      const s = ((ms - hatAt) / 1000) % (PET_ACT_S.treat + 1)
      return s < PET_ACT_S.treat ? { kind: 'treat', s } : null
    })
  }, [item.id, look, hatAt])
  return <PixelArt paint={paint} animate={big} className={big ? 'w-72 max-w-full' : 'h-24 w-24'} label={big ? `${item.name}, shown on your pet` : undefined} />
}

/** An item from the pets or silly shelf, pictured: what the rider (or their friends) would see. */
export function SillyArt({ item, big = false }: { item: ShopItem; big?: boolean }) {
  const look = useWardrobe((s) => s.look)
  const name = useCommunity((s) => s.profile?.displayName) ?? 'You'
  const road = useSilly((s) => s.road)
  const myStar = road.stars.find((s) => s.mine)?.name
  const myHill = road.hills.find((h) => h.mine)?.name
  const size = big ? 'w-80 max-w-full' : 'h-20 w-auto'
  const own = gameItemPicture(item.id)
  if (own) return <PixelArt paint={own.paint} className={big ? 'w-72 max-w-full' : 'h-20 w-auto'} label={big ? own.label : undefined} />
  if (item.shelf === 'pets') return <PetArt item={item} big={big} />
  switch (item.id) {
    case 'well':
      return <PixelArt paint={() => drawWell(null)} className={size} />
    case 'toilet':
      return <PixelArt paint={drawToilet} className={big ? 'w-40' : 'h-20 w-auto'} label={big ? 'A golden toilet on a plinth' : undefined} />
    case 'star':
      return <PixelArt paint={() => drawStarPreview(myStar ?? name)} className={size} />
    case 'statue':
      return <PixelArt paint={() => drawStatuePreview(look, name, sprites)} className={big ? 'w-72 max-w-full' : 'h-20 w-auto'} />
    case 'hill':
      return <PixelArt paint={() => drawHillPreview(myHill ?? 'Your hill')} className={size} />
    case 'billboard':
      return <PixelArt paint={() => drawBoardPreview(look, 'Your words on their road', name, sprites)} className={size} />
    default:
      return null
  }
}

/** What an item from the pets or silly shelf does in its shop dialog: before it's bought, after, or both. */
export function SillyPanel({ item }: { item: ShopItem }) {
  const owned = useHogbucks((s) => s.owned)
  const now = useNow(60_000)
  const mine = owns(owned, item.id, now)
  switch (item.id) {
    case 'pet-treat':
      return <PetGrowth />
    case 'pet-tricks':
      return mine ? <p className="mt-3 text-sm text-ink-dim">Your pet does a backflip, fetches a stick or howls at the end of every interval a workout finishes, and shows off on your avatar.</p> : null
    case 'pet-hat':
      return mine ? <PetHatPicker /> : null
    case 'well':
      return <WishingWell />
    case 'star':
      return mine ? <NameForm kind="star" /> : null
    case 'hill':
      return mine ? <NameForm kind="hill" /> : null
    case 'statue':
      return mine ? <StatuePlacer /> : null
    case 'billboard':
      return <BoardBuyer />
    case 'toilet':
      return mine ? <ToiletNote /> : null
    default:
      return null
  }
}

// ---- pets ----

/**
 * The pet the rider has with them and its treats (core/wardrobe/pet-growth.ts): "Biscuit · 32 of 50 treats" over a bar,
 * a treat to give (one the rider has, or one bought for the list's price; "Can't eat another bite" once it's full), and
 * a diet, free, that takes it down a size with nothing back.
 */
export function PetGrowth({ compact = false }: { compact?: boolean }) {
  const pet = useWardrobe((s) => s.look.pet.kind)
  const fed = useHogbucks((s) => (pet === 'none' ? 0 : (s.me?.petFed?.[pet] ?? 0)))
  const name = useSettings((s) => (pet === 'none' ? undefined : s.wardrobe.petNames[`pet.${pet}`]))
  const have = useHogbucks((s) => s.owned.find((o) => o.item === 'pet-treat')?.uses ?? 0)
  const price = useHogbucks((s) => s.prices?.get('pet-treat') ?? 50)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  if (pet === 'none') return compact ? null : <p className="mt-3 text-sm text-ink-dim">Pick a pet in your Locker first: the treats are for whatever follows you.</p>
  const called = name ?? `Your ${petNoun(`pet.${pet}`)}`
  const full = fed >= PET_FULL
  const run = async (what: () => Promise<number>, words: (n: number) => string | null) => {
    setBusy(true)
    setSaid(null)
    try {
      setSaid(words(await what()))
    } catch (e) {
      setSaid(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const give = () => void run(giveTreat, (n) => (n >= PET_FULL ? null : `${called} loved that, and grew a little. ${toCrown(n) === 1 ? 'One more' : `${toCrown(n)} more`} to the crown.`))
  const diet = () => void run(dietPet, () => `${called} is on a diet: a size smaller. Getting it back takes another treat.`)
  return (
    <div className={cn('flex flex-col gap-2', !compact && 'mt-3')} data-testid="pet-growth">
      <div className="flex flex-col gap-1">
        <span className="text-sm">
          <b className="text-ink">{called}</b> · <span className="font-display tabular-nums">{fed}</span> of {PET_FULL} treats
        </span>
        <div className="h-2 overflow-hidden rounded-full bg-panel-2" role="progressbar" aria-label={`${called}'s treats`} aria-valuemin={0} aria-valuemax={PET_FULL} aria-valuenow={fed}>
          <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${(fed / PET_FULL) * 100}%` }} />
        </div>
        {full && (
          <p className="text-sm text-ink-dim" data-testid="pet-full">
            {called} is full. {sentence(crownWords(pet))}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={compact ? 'secondary' : 'primary'} disabled={busy || full} onClick={give} data-testid="give-treat">
          {full ? (
            'Can’t eat another bite'
          ) : (
            <>
              <HogCoin className="size-4" /> {have > 0 ? `Give a treat (${have} left)` : `Give a treat for ${hogbucks(price ?? 50)}`}
            </>
          )}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy || fed <= 0} onClick={diet} data-testid="pet-diet">
          Put on a diet
        </Button>
      </div>
      {said && (
        <p className="text-sm text-ink-dim" role="status">
          {said}
        </p>
      )}
    </div>
  )
}

/** A treat's card in the Stash and the Trough: what it does for the pet with the rider now. */
export function TreatNote() {
  const pet = useWardrobe((s) => s.look.pet.kind)
  const fed = useHogbucks((s) => (pet === 'none' ? 0 : (s.me?.petFed?.[pet] ?? 0)))
  if (pet === 'none') return null
  const noun = petNoun(`pet.${pet}`)
  return <div className="mt-1 text-xs text-ink-faint">{fed >= PET_FULL ? `Your ${noun} is full` : `Feeds your ${noun}: ${toCrown(fed)} more to the crown`}</div>
}

/** The pet's hat, once the hats are the rider's: one of them, or none. */
export function PetHatPicker() {
  const chosen = useSettings((s) => s.wardrobe.petHat)
  const pet = useWardrobe((s) => s.look.pet.kind)
  const set = (petHat: string) => void patchSettings({ wardrobe: { petHat } })
  return (
    <div className="mt-3 flex flex-col gap-1.5" data-testid="pet-hat-picker">
      <span className="eyebrow text-ink-faint">Your pet’s hat</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Your pet’s hat">
        {[{ id: 'none', name: 'No hat' }, ...PET_HATS].map((h) => (
          <button
            key={h.id}
            type="button"
            role="radio"
            aria-checked={chosen === h.id}
            onClick={() => set(h.id)}
            className={cn('rounded-full border px-3 py-1 text-sm', chosen === h.id ? 'border-accent bg-accent text-on-accent' : 'border-line text-ink-dim hover:bg-panel-2')}
          >
            {h.name}
          </button>
        ))}
      </div>
      {pet === 'none' && <p className="text-xs text-ink-faint">It goes on whatever pet you pick on the Wardrobe.</p>}
    </div>
  )
}

/** The Wardrobe's pet tab: the treat and the hat, when the shop's pets shelf has them (signed in, as the shop is). */
export function PetShopBits() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const owned = useHogbucks((s) => s.owned)
  const now = useNow(60_000)
  const hats = owns(owned, 'pet-hat', now)
  if (!signedIn) return null
  return (
    <div className="flex flex-col gap-2" data-testid="pet-shop-bits">
      <PetGrowth compact />
      {hats && <PetHatPicker />}
    </div>
  )
}

// ---- the wishing well ----

/** A coin in the well (one the rider has, or one bought), and the coach's fortune for it. */
function WishingWell() {
  const coach = useSettings((s) => s.coach)
  const persona = useCoachPack(coach.personaId).meta
  const reduced = useReducedMotion()
  const [toss, setToss] = useState<{ at: number; fortune: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const price = useHogbucks((s) => s.prices?.get('well') ?? 25)
  // the coach reads the fortune once the coin's in: never after the dialog has gone
  const reading = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (reading.current) clearTimeout(reading.current)
    },
    [],
  )
  const paint = useMemo(() => (ms: number) => drawWell(toss ? Math.min(TOSS_MS * 1.5, ms - toss.at) : null, reduced), [toss, reduced])
  const go = async () => {
    setBusy(true)
    setSaid(null)
    try {
      const key = tapKey()
      const have = (await hogbucksCloud.owned().catch(() => [])).find((o) => o.item === 'well')?.uses ?? 0
      if (have <= 0) await buyItem('well', tapKey())
      if (!(await spendItem('well', key))) throw new Error('The well didn’t take it. Try again.')
      const fortune = fortuneFor(key)
      setToss({ at: performance.now(), fortune })
      // the coach reads it out, if they talk (a toss and a wish, nothing more)
      if (coach.enabled) {
        if (reading.current) clearTimeout(reading.current)
        reading.current = setTimeout(() => speak(fortune, { prefs: settingsStore.getState().coach, hint: persona.voiceHint, interrupt: true }), reduced ? 0 : TOSS_MS * 0.6)
      }
    } catch (e) {
      setSaid(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3 flex flex-col items-center gap-3" data-testid="wishing-well">
      <PixelArt paint={paint} animate={!!toss} className="w-56" label="The wishing well" />
      {toss && (
        <div className="flex max-w-sm items-start gap-2 self-stretch" role="status">
          <PersonaAvatar persona={persona} size="sm" />
          <div className="rounded-2xl border border-line bg-panel-2 px-3 py-2 text-sm">
            <span className="eyebrow block text-ink-faint">{persona.name} reads your fortune</span>
            {toss.fortune}
          </div>
        </div>
      )}
      <Button variant="primary" disabled={busy} onClick={() => void go()} data-testid="well-toss">
        <HogCoin className="size-4" /> Toss a coin for {hogbucks(price ?? 25)}
      </Button>
      {said && <p className="text-sm text-ink-dim">{said}</p>}
      <p className="text-xs text-ink-faint">A toss and a wish. It doesn’t change anything.</p>
    </div>
  )
}

// ---- names, the statue ----

/** Naming the rider's star, or one of a journey's climbs for their hill. */
function NameForm({ kind }: { kind: 'star' | 'hill' }) {
  const road = useSilly((s) => s.road)
  const star = road.stars.find((s) => s.mine)
  const hill = road.hills.find((h) => h.mine)
  const max = kind === 'star' ? STAR_NAME_MAX : HILL_NAME_MAX
  const [name, setName] = useState((kind === 'star' ? star?.name : hill?.name) ?? '')
  const [course, setCourse] = useState<string>(hill?.course ?? JOURNEY_CHOICES[0]?.id ?? '')
  const [climb, setClimb] = useState<string>(hill?.climb ?? '')
  const climbs = useClimbs(kind === 'hill' ? course : null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  // the climb picked, or the journey's first when the one picked isn't on it
  const climbId = climbs?.some((c) => c.id === climb) ? climb : (climbs?.[0]?.id ?? '')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const problem = sillyTextProblem(name, max)
    if (problem) return setSaid(problem)
    if (kind === 'hill' && !climbId) return setSaid('Pick a climb.')
    setBusy(true)
    setSaid(null)
    try {
      await hogbucksCloud.nameSet(kind, tidy(name), kind === 'hill' ? course : null, kind === 'hill' ? climbId : null)
      await refreshSilly()
      setSaid(kind === 'star' ? 'Named. It’s in the night sky on your Pixel Road, and your friends’.' : 'Named. You and your friends see it on that climb.')
    } catch (er) {
      setSaid(errorText(er))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void save(e)} className="mt-3 flex flex-col gap-2" data-testid={`name-${kind}`}>
      {kind === 'hill' && (
        <div className="flex flex-wrap gap-2">
          <Select value={course} onChange={(e) => setCourse(e.target.value)} aria-label="Journey">
            {JOURNEY_CHOICES.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </Select>
          <Select value={climbId} onChange={(e) => setClimb(e.target.value)} aria-label="Climb" disabled={!climbs}>
            {(climbs ?? []).length === 0 && <option value="">{climbs ? 'No climbs on this one' : 'Loading…'}</option>}
            {(climbs ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <span className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={max}
          placeholder={kind === 'star' ? 'Your star’s name' : 'The climb’s new name'}
          aria-label={kind === 'star' ? 'Your star’s name' : 'The climb’s new name'}
          autoComplete="off"
          className="w-64 max-w-full rounded-lg border border-line-strong bg-panel-2 px-3 py-1.5"
        />
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </span>
      <p className="text-xs text-ink-faint">{said ?? 'Your friends see it. Keep it friendly: it can be reported.'}</p>
    </form>
  )
}

/** A built-in journey's climbs, once its course has loaded (null while it loads). */
function useClimbs(courseId: string | null): Climb[] | null {
  const [climbs, setClimbs] = useState<{ id: string; list: Climb[] } | null>(null)
  useEffect(() => {
    if (!courseId) return
    let live = true
    void builtInCourse(courseId).then((c) => live && setClimbs({ id: courseId, list: c ? climbsOf(c) : [] }))
    return () => {
      live = false
    }
  }, [courseId])
  return courseId && climbs?.id === courseId ? climbs.list : null
}

/** Standing the rider's statue: a journey, and a spot on it (the start, the top of a climb, the finish). */
function StatuePlacer() {
  const road = useSilly((s) => s.road)
  const mine = road.statues.find((s) => s.mine)
  const [course, setCourse] = useState(mine?.course ?? JOURNEY_CHOICES[0]?.id ?? '')
  const [at, setAt] = useState<number | null>(mine?.atM ?? null)
  const climbs = useClimbs(course)
  const lengthM = JOURNEY_CHOICES.find((j) => j.id === course)?.lengthM ?? 0
  const spots = useMemo(() => (climbs ? statueSpots(lengthM, climbs) : []), [climbs, lengthM])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const spot = spots.find((s) => s.atM === at) ?? spots[0]
  const save = async () => {
    if (!spot) return
    setBusy(true)
    setSaid(null)
    try {
      await hogbucksCloud.statueSet(course, spot.atM)
      await refreshSilly()
      setSaid('It stands there now, for you and your friends to ride past.')
    } catch (e) {
      setSaid(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3 flex flex-col gap-2" data-testid="statue-placer">
      <div className="flex flex-wrap gap-2">
        <Select value={course} onChange={(e) => (setCourse(e.target.value), setAt(null))} aria-label="Journey">
          {JOURNEY_CHOICES.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </Select>
        <Select value={spot?.atM ?? ''} onChange={(e) => setAt(Number(e.target.value))} aria-label="Where on it" disabled={!climbs}>
          {spots.map((s) => (
            <option key={s.atM} value={s.atM}>
              {s.label}
            </option>
          ))}
        </Select>
        <Button onClick={() => void save()} disabled={busy || !spot}>
          Stand it here
        </Button>
      </div>
      <p className="text-xs text-ink-faint">{said ?? (mine ? 'You can move it whenever you like.' : 'It wears what you wear, in bronze.')}</p>
    </div>
  )
}

function ToiletNote() {
  const navigate = useNavigate()
  const me = useCommunity((s) => s.profile?.userId)
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-dim">
      It’s in your trophy case, for your friends to wonder about.
      {me && (
        <Button size="sm" variant="secondary" onClick={() => void navigate({ to: '/community/rider/$userId', params: { userId: me } })}>
          See it
        </Button>
      )}
    </div>
  )
}

// ---- billboards ----

/** Putting a board up on a friend's road for a week, and the boards the rider has up. */
function BoardBuyer() {
  const all = useCommunity((s) => s.friends)
  const friends = useMemo(() => all.filter((f) => f.direction === 'friend'), [all])
  const price = useHogbucks((s) => s.prices?.get('billboard') ?? 500)
  const [friend, setFriend] = useState('')
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [key, setKey] = useState(tapKey)
  const [mine, setMine] = useState<MyBoard[] | null>(null)
  const reload = () => void hogbucksCloud.boardsMine().then(setMine, () => setMine([]))
  useEffect(reload, [])
  const chosen = friend || friends[0]?.userId || ''
  const put = async (e: FormEvent) => {
    e.preventDefault()
    const problem = sillyTextProblem(words, BOARD_WORDS_MAX)
    if (problem) return setSaid(problem)
    if (!chosen) return setSaid('Add a friend first: boards go on a friend’s road.')
    setBusy(true)
    setSaid(null)
    try {
      await hogbucksCloud.boardBuy(chosen, tidy(words), key)
      setKey(tapKey())
      setWords('')
      await refreshShop()
      reload()
      setSaid('It’s up on their road for a week.')
    } catch (er) {
      setSaid(errorText(er))
    } finally {
      setBusy(false)
    }
  }
  const down = async (id: string) => {
    await hogbucksCloud.boardDown(id).catch(() => false)
    reload()
  }
  return (
    <div className="mt-3 flex flex-col gap-3" data-testid="board-buyer">
      {friends.length === 0 ? (
        <p className="text-sm text-ink-dim">Boards go on a friend’s road. Add a friend in Community first.</p>
      ) : (
        <form onSubmit={(e) => void put(e)} className="flex flex-col gap-2">
          <Select value={chosen} onChange={(e) => setFriend(e.target.value)} aria-label="Whose road">
            {friends.map((f) => (
              <option key={f.userId} value={f.userId}>
                {f.name}
              </option>
            ))}
          </Select>
          <input
            value={words}
            onChange={(e) => setWords(e.target.value)}
            maxLength={BOARD_WORDS_MAX}
            placeholder="What it says"
            aria-label="What it says"
            autoComplete="off"
            className="rounded-lg border border-line-strong bg-panel-2 px-3 py-1.5"
          />
          <Button type="submit" variant="primary" disabled={busy} data-testid="board-buy">
            <HogCoin className="size-4" /> Put it up for {hogbucks(price ?? 500)} a week
          </Button>
          <p className="text-xs text-ink-faint">{said ?? 'Your rider and your words, in the trees beside their road. They can report it or take it down, and then it stays down.'}</p>
        </form>
      )}
      {mine && mine.length > 0 && (
        <div className="space-y-1">
          <span className="eyebrow text-ink-faint">Your boards</span>
          <ul className="divide-y divide-line text-sm">
            {mine.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate">
                  “{b.words}” on {b.friendName}’s road
                </span>
                {b.up ? (
                  <span className="flex shrink-0 items-center gap-2 text-xs text-ink-faint">
                    until {new Date(b.until).toLocaleDateString()}
                    <Button size="sm" variant="ghost" onClick={() => void down(b.id)}>
                      Take down
                    </Button>
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-ink-faint">Taken down</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Settings → Community: the boards friends have up on the rider's road, each with Report and Take down. A board taken
 * down, reported, or from someone blocked comes off the road and stays off.
 */
export function BoardsOnMyRoad() {
  const boards = useSilly((s) => s.road.boards)
  const [gone, setGone] = useState<string[]>([])
  const shown = boards.filter((b) => !gone.includes(b.id))
  if (shown.length === 0) return null
  const down = async (id: string) => {
    setGone((g) => [...g, id])
    await hogbucksCloud.boardDown(id).catch(() => false)
    await refreshSilly()
  }
  return (
    <div className="space-y-1.5" data-testid="boards-on-my-road">
      <span className="eyebrow text-ink-faint">Billboards friends put on your road</span>
      <ul className="divide-y divide-line text-sm">
        {shown.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0 truncate">
              “{b.words}” <span className="text-ink-faint">from {b.name}</span>
            </span>
            <span className="flex shrink-0 gap-1">
              <Button size="sm" variant="ghost" onClick={() => openReport({ kind: 'hog_board', id: b.id, rider: { userId: b.user, name: b.name } }, () => void down(b.id))} aria-label={`Report ${b.name}’s billboard`}>
                <Flag className="size-3.5" /> Report
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void down(b.id)} aria-label={`Take ${b.name}’s billboard down`}>
                <X className="size-3.5" /> Take down
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Settings → Community: the star and hill names friends gave that show on the rider's road, each with its owner and a
 * Report button (the names are reportable where they're seen, not only on the owner's profile). A reported name comes
 * off the road at once.
 */
export function NamesOnMyRoad() {
  const road = useSilly((s) => s.road)
  const friends = useCommunity((s) => s.friends)
  const owner = (id: string) => friends.find((f) => f.userId === id)?.name ?? 'A friend'
  const names = [...road.stars.filter((x) => !x.mine).map((x) => ({ ...x, what: 'Star' })), ...road.hills.filter((x) => !x.mine).map((x) => ({ ...x, what: 'Hill' }))]
  if (names.length === 0) return null
  return (
    <div className="space-y-1.5" data-testid="names-on-my-road">
      <span className="eyebrow text-ink-faint">Stars and hills friends named</span>
      <ul className="divide-y divide-line text-sm">
        {names.map((n) => (
          <li key={n.id} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0 truncate">
              <span className="text-ink-faint">{n.what}:</span> {n.name} <span className="text-ink-faint">from {owner(n.user)}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => openReport({ kind: 'hog_name', id: n.id, rider: { userId: n.user, name: owner(n.user) } }, () => void refreshSilly())} aria-label={`Report ${owner(n.user)}’s ${n.what.toLowerCase()} name`}>
              <Flag className="size-3.5" /> Report
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---- what a profile shows ----

/**
 * What a profile shows from the shop (hogbucks_showcase): the golden toilet, the statue (in bronze, where it stands),
 * the named star and hill, each name reportable on a friend's. Only what they own now; nothing when there's none.
 */
export function ShopShelf({ userId, mine, name, look }: { userId: string; mine: boolean; name: string; look: Look }) {
  const signedIn = useCommunity((s) => !!s.profile)
  const [shelf, setShelf] = useState<Showcase | null>(null)
  const road = useSilly((s) => s.road)
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void hogbucksCloud.showcase(userId).then((s) => live && setShelf(s), () => live && setShelf(null))
    return () => {
      live = false
    }
  }, [userId, signedIn, road])
  const course = shelf?.hill ? (JOURNEY_CHOICES.find((j) => j.id === shelf.hill!.course)?.name ?? null) : null
  const climbs = useClimbs(shelf?.hill?.course ?? null)
  if (!shelf || (!shelf.toilet && !shelf.statue && !shelf.star && !shelf.hill)) return null
  const hillWas = shelf.hill ? climbs?.find((c) => c.id === shelf.hill!.climb)?.name : undefined
  const statueCourse = shelf.statue ? (JOURNEY_CHOICES.find((j) => j.id === shelf.statue!.course)?.name ?? 'a journey') : null
  const report = (id: string) =>
    openReport({ kind: 'hog_name', id, rider: { userId, name } }, () => {
      setShelf((s) => (s ? { ...s, star: s.star?.id === id ? null : s.star, hill: s.hill?.id === id ? null : s.hill } : s))
      // and off the road at once
      void refreshSilly()
    })
  return (
    <div className="flex flex-wrap items-end gap-5" data-testid="shop-shelf">
      {shelf.toilet && (
        <figure className="flex flex-col items-center gap-1">
          <PixelArt paint={drawToilet} className="h-24 w-auto" label="A golden toilet" />
          <figcaption className="text-xs text-ink-faint">Golden toilet</figcaption>
        </figure>
      )}
      {shelf.statue && (
        <figure className="flex flex-col items-center gap-1">
          <PixelArt paint={() => drawStatuePreview(look, name, sprites)} className="h-24 w-auto" label={`A bronze statue of ${mine ? 'you' : name}`} />
          <figcaption className="text-xs text-ink-faint">Statue on {statueCourse}</figcaption>
        </figure>
      )}
      {(shelf.star || shelf.hill) && (
        <ul className="space-y-1 text-sm">
          {shelf.star && (
            <li className="flex items-center gap-2">
              <span className="eyebrow text-ink-faint">Star</span> {shelf.star.name}
              {!mine && <ReportName onClick={() => report(shelf.star!.id)} />}
            </li>
          )}
          {shelf.hill && (
            <li className="flex items-center gap-2">
              <span className="eyebrow text-ink-faint">Hill</span> {shelf.hill.name}
              {hillWas && <span className="text-ink-faint">({hillWas}{course ? `, ${course}` : ''})</span>}
              {!mine && <ReportName onClick={() => report(shelf.hill!.id)} />}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

function ReportName({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded p-1 text-ink-faint hover:bg-panel-2 hover:text-ink" aria-label="Report this name" title="Report this name">
      <Flag className="size-3.5" />
    </button>
  )
}

/** The shop's shelf as a card of its own, for a profile with no trophy case to put it in. */
export function ShopShelfCard(p: { userId: string; mine: boolean; name: string; look: Look }) {
  return (
    <Card>
      <CardHeader title="From the shop" />
      <CardBody>
        <ShopShelf {...p} />
      </CardBody>
    </Card>
  )
}
