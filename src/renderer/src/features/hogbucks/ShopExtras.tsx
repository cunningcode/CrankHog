import { useEffect, useMemo, useRef, useState } from 'react'
import { CoachClock, COACH_SCENE, type Gesture } from '@core/avatar/coach-talk'
import { COACH_OUTFITS, COACH_RIDES, type CoachOutfit, type CoachRide } from '@core/hogbucks/coach-shop'
import { EARNED_TITLES, FRAMES, flairSlot, TITLES, WAVE_STYLES, wornIn } from '@core/hogbucks/flair'
import { owns, type ShopItem } from '@core/hogbucks/shop'
import { STICKER_PACKS } from '@core/crew-race/stickers'
import { useCoachPack, useCustomCoach } from '../../coach/custom'
import { toonFor } from '../../coach/toon/heads'
import { useCommunity } from '../../community/runtime'
import { useRider } from '../../db/rider'
import { setCoachItem, useCoachDress, useCoachPicks } from '../../hogbucks/coach'
import { wearFlair } from '../../hogbucks/flair'
import { daresShown } from '../../hogbucks/dares-shown'
import { useHogbucks } from '../../hogbucks/store'
import { useSettings } from '../../stores/settings'
import { Switch } from '../../ui/form'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { useWardrobe } from '../../wardrobe/store'
import { WavingAvatar } from '../avatar/AvatarStage'
import { Sticker } from '../community/crew/Sticker'
import { coachBody, CoachPainter, HEADROOM, PAINT_SCALE } from '../home/infield-coach'
import { FrameRing } from './Flair'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

// The shop's coach and profile shelves (core/hogbucks/coach-shop.ts, flair.ts): how each item looks on its card and
// in its dialog, drawn the way it shows (the rider's own coach in the outfit or on the ride, as on Home's infield; the
// rider's name in gold, with a title; their face in the frame; their avatar waving in the style; the pack's stickers),
// and, once it's theirs, putting it on.

/** The coach as the shop shows them: the rider's own, in an outfit or on a ride, or shouting a line with a gesture. */
function CoachPreview({ outfit, ride, gesture, big }: { outfit: CoachOutfit | null; ride: CoachRide | null; gesture?: Gesture; big: boolean }) {
  const personaId = useSettings((s) => s.coach.personaId)
  const pack = useCoachPack(personaId)
  const photo = useCustomCoach(personaId)?.photo ?? null
  const body = useMemo(() => coachBody(personaId, { photo, toon: toonFor(personaId), name: pack.meta.name, outfit, ride }), [personaId, photo, pack.meta.name, outfit, ride])
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const font = getComputedStyle(canvas).getPropertyValue('--font-display').trim() || 'system-ui, sans-serif'
    const painter = new CoachPainter(body, font)
    const clock = new CoachClock(7, 0, { roam: false })
    // a still picture on a card and under Reduce Motion: mid-shout with the gesture, or standing at ease
    const at = (t: number) => (gesture ? clock.at(t, { lookAt: 0, textLength: 40 }) : clock.at(t, { still: true, lookAt: 0 }))
    if (gesture) clock.say('Come on, come on, come on, pick it up now.', 0, { gesture, side: 1 })
    const still = !big || reduced
    let raf = 0
    let painted = false
    const draw = (now: number) => {
      raf = 0
      const t = still ? 600 : now
      painter.paint(canvas, at(t), t, still)
      if (still && painter.complete) {
        painted = true
        return
      }
      if (!still || !painted) raf = nextDecorationFrame(draw)
    }
    if (gesture && !still) {
      // a new shout every few seconds while the dialog is open
      const id = setInterval(() => clock.say('Come on, come on, come on, pick it up now.', performance.now(), { gesture, side: 1 }), 4_000)
      clock.say('Come on, come on, come on, pick it up now.', performance.now(), { gesture, side: 1 })
      raf = nextDecorationFrame(draw)
      return () => {
        clearInterval(id)
        dropFrame(raf)
      }
    }
    raf = nextDecorationFrame(draw)
    return () => dropFrame(raf)
  }, [body, gesture, big, reduced])
  return (
    <canvas
      ref={ref}
      aria-hidden
      className="mx-auto"
      width={COACH_SCENE.w * PAINT_SCALE}
      height={(COACH_SCENE.h + HEADROOM) * PAINT_SCALE}
      style={{ height: big ? 220 : 96, aspectRatio: `${COACH_SCENE.w} / ${COACH_SCENE.h + HEADROOM}` }}
    />
  )
}

/** The rider's name as friends would see it, with a title or in gold. */
function NamePreview({ title, gold, big }: { title?: string; gold?: boolean; big: boolean }) {
  const rider = useRider()
  const profileName = useCommunity((s) => s.profile?.displayName)
  const name = profileName ?? rider.name ?? 'You'
  return (
    <div className="text-center">
      <div className={cn('font-display font-bold', big ? 'text-3xl' : 'text-lg', gold && 'gold-name')}>{name}</div>
      {title && <div className={cn('font-semibold italic text-ink-dim', big ? 'text-base' : 'text-xs')}>{title}</div>}
    </div>
  )
}

/** The rider's face in a frame. */
function FramePreview({ id, big }: { id: string; big: boolean }) {
  const rider = useRider()
  const photo = useCommunity((s) => s.profile?.photo) ?? rider.photo
  const name = useCommunity((s) => s.profile?.displayName) ?? rider.name ?? 'You'
  const kind = FRAMES[id]!
  return (
    <span className="relative inline-flex">
      <span className={cn('grid place-items-center overflow-hidden rounded-full border border-accent bg-panel font-display font-bold text-ink', big ? 'size-24 text-3xl' : 'size-12 text-base')}>
        {photo ? <img src={photo} alt="" className="size-full object-cover" /> : name.slice(0, 1).toUpperCase()}
      </span>
      <FrameRing frame={kind} shape="round" />
    </span>
  )
}

/** The rider's avatar waving in a style. */
function WavePreview({ id, big }: { id: string; big: boolean }) {
  const look = useWardrobe((s) => s.look)
  return <WavingAvatar look={look} wave={WAVE_STYLES[id]!} held={!big} className={big ? 'size-40' : 'size-20'} />
}

/** The item drawn as it shows, for its card (`big` false) and its dialog. */
export function ShelfArt({ item, big }: { item: ShopItem; big: boolean }) {
  const { outfit, ride } = useCoachDress()
  const id = item.id
  if (Object.hasOwn(COACH_OUTFITS, id)) return <CoachPreview outfit={COACH_OUTFITS[id]!} ride={null} big={big} />
  if (Object.hasOwn(COACH_RIDES, id)) return <CoachPreview outfit={outfit} ride={COACH_RIDES[id]!} big={big} />
  if (id === 'coach-hype') return <CoachPreview outfit={outfit} ride={ride} gesture="megaphone" big={big} />
  if (id === 'coach-roast') return <CoachPreview outfit={outfit} ride={ride} gesture="point" big={big} />
  if (id === 'coach-bribe') return <CoachPreview outfit={outfit} ride={ride} gesture="beckon" big={big} />
  const title = TITLES.find((t) => t.id === id)
  if (title) return <NamePreview title={title.text} big={big} />
  if (id === 'gold-name') return <NamePreview gold big={big} />
  if (Object.hasOwn(FRAMES, id)) return <FramePreview id={id} big={big} />
  if (Object.hasOwn(WAVE_STYLES, id)) return <WavePreview id={id} big={big} />
  const pack = STICKER_PACKS.find((p) => p.item === id)
  if (pack)
    return (
      <div className={cn('grid gap-1', big ? 'grid-cols-3' : 'grid-cols-3')}>
        {pack.stickers.map((s) => (
          <Sticker key={s.id} id={s.id} size={big ? 72 : 28} />
        ))}
      </div>
    )
  return null
}

/** The earned titles in words: "A (how), B (how) and C (how)". */
const earnedList = (): string => {
  const parts = EARNED_TITLES.map((t) => {
    const how = t.earnedBy.replace(/\.$/, '')
    return `${t.text} (${how.charAt(0).toLowerCase()}${how.slice(1)})`
  })
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '')
}

/** What to do with the item once it's the rider's: put it on the coach, wear it, or where to use it. */
export function ShelfUse({ item }: { item: ShopItem }) {
  const owned = useHogbucks((s) => s.owned)
  const flair = useHogbucks((s) => s.flair)
  const picks = useCoachPicks()
  const now = useNow(60_000)
  const [said, setSaid] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = item.id
  const mine = owns(owned, id, now)
  // the titles that can't be bought, only earned (they come with dares)
  const earned = TITLES.some((t) => t.id === id) ? (
    <p className="mt-3 text-xs text-ink-faint">
      Some titles are earned, never bought: {earnedList()}. {daresShown() && 'Boars and bolts come with dares, worn from the tusk trophies on your profile. '}Arsonist comes from the burn pile, where you wear it.
    </p>
  ) : null
  if (!mine) return earned
  if (Object.hasOwn(COACH_OUTFITS, id) || Object.hasOwn(COACH_RIDES, id)) {
    const on = picks.outfit === id || picks.ride === id
    return (
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
        <span className="text-sm">{Object.hasOwn(COACH_OUTFITS, id) ? 'Your coach wears it' : 'Your coach rides it on Home'}</span>
        <Switch checked={on} onChange={(v) => void setCoachItem(id, v)} label={on ? 'On' : 'Off'} />
      </div>
    )
  }
  const slot = flairSlot(id)
  if (slot) {
    const on = wornIn(flair, slot) === id
    const flip = async (v: boolean) => {
      setBusy(true)
      setSaid(null)
      try {
        await wearFlair(slot, v ? id : null)
      } catch (e) {
        setSaid(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="mt-3 space-y-1">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
          <span className="text-sm">{slot === 'title' ? 'Under your name' : slot === 'frame' ? 'Round your face' : 'How you wave'}</span>
          <Switch checked={on} disabled={busy} onChange={(v) => void flip(v)} label={on ? 'Wearing it' : 'Off'} />
        </div>
        {said && <p className="text-sm text-bad">{said}</p>}
        {earned}
      </div>
    )
  }
  const where: Record<string, string> = {
    'coach-bribe': 'Use it from Home, beside today’s workout.',
    'coach-hype': 'Your next ride gets it, as it starts.',
    'coach-roast': 'Send it from a friend’s profile.',
    'stickers-1': 'Post them on your crew’s smack board.',
    'gold-name': 'Your name is in gold wherever friends see it.',
  }
  return where[id] ? <p className="mt-3 text-sm text-ink-dim">{where[id]}</p> : null
}
