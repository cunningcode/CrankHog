import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { CATALOG, DEFAULT_OUTFIT, itemById, petHatOf, resolveBody, resolveLook, SLOTS, unlockLabel, withPetHat, type Look, type Outfit, type Slot, type WardrobeItem } from '@core/wardrobe'
import type { Emote } from '@core/avatar/animate'
import { PET_ACT_S, type PetActKind } from '@core/pixel-road/extras'
import '../../../styles.css'
import { FAR_CROP, NEAR_CROP } from '../../wardrobe/crops'
import { PixelScene, PixelSprite } from '../../wardrobe/pixel'
import { renderStills, type Still } from '../../wardrobe/rider-still'
import { WARDROBE_ACCENT } from '../../../wardrobe/store'
import type { AvatarScene } from '../../avatar/avatar-3d'

// The wardrobe lab (wardrobe-lab.html, dev only): every item in the wardrobe
// on the default rider, on the Pixel Road by day and by night and as its
// sprite blown up, and in 3D from three sides, with its draft unlock rule.
// `?only=<slot>` shows one section, `?with=<outfit JSON>` adds to each item's outfit; `?sex=female&skin=<id>&hair=<id>` dresses
// another body (core/wardrobe/body.ts ids). `?avatar` shows the profile's 3D
// avatar instead, standing and riding, with its emotes (`window.avatarLab`). `?petHat=<id>` puts a pet hat from the
// Hogbucks shop on every pet (core/wardrobe/pet-hats.ts), and with `?avatar`, `?trick=<flip|fetch|howl|treat>` has it
// do that trick over and over.

const params = new URLSearchParams(location.search)
const BODY = resolveBody({ sex: params.get('sex') === 'female' ? 'female' : 'male', skin: params.get('skin') ?? undefined, hair: params.get('hair') ?? undefined })

const looks = new Map<string, ReturnType<typeof resolveLook>>()
/** One look object per outfit, so the pixel views draw once. */
const lookOf = (o: Partial<Outfit>) => {
  const key = JSON.stringify(o)
  if (!looks.has(key)) looks.set(key, withPetHat(resolveLook(o, WARDROBE_ACCENT, BODY), petHatOf(params.get('petHat'))))
  return looks.get(key)!
}

function Img({ src, w }: { src: string | undefined; w: number }) {
  return src ? <img src={src} width={w} style={{ borderRadius: 6, display: 'block' }} /> : <div className="bg-panel-2" style={{ width: w, height: w * 0.75, borderRadius: 6 }} />
}

/** Whether a look needs the wide picture: a pet, a trail or an aura rides along. */
const wideLook = (l: Look): boolean => l.pet.kind !== 'none' || l.trail.kind !== 'none' || l.aura.kind !== 'none'

function Card({ title, sub, outfit, stills }: { title: string; sub: string; outfit: Partial<Outfit>; stills: Record<string, Still> | null }) {
  const key = JSON.stringify(outfit)
  const look = lookOf(outfit)
  return (
    <section className="rounded-2xl border border-line bg-panel p-3" data-card={key}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-lg font-semibold">{title}</h3>
        <span className="text-xs text-ink-dim">{sub}</span>
      </div>
      <div className="flex items-end gap-2">
        <div className={`flex shrink-0 flex-col gap-2 ${wideLook(look) ? 'w-[440px]' : 'w-[300px]'}`}>
          <PixelScene look={look} night={0} crop={wideLook(look) ? FAR_CROP : NEAR_CROP} animate />
          <PixelScene look={look} night={1} crop={wideLook(look) ? FAR_CROP : NEAR_CROP} />
        </div>
        <PixelSprite look={look} />
        <Img src={stills?.[key]?.side} w={260} />
        <Img src={stills?.[key]?.three} w={260} />
        <Img src={stills?.[key]?.chase} w={260} />
      </div>
    </section>
  )
}

function Swatches({ slot, stills }: { slot: 'jersey' | 'pants'; stills: Record<string, Still> | null }) {
  const items = CATALOG.filter((i) => i.slot === slot && i.swatch)
  return (
    <div className="grid grid-cols-4 gap-3">
      {items.map((i) => {
        const outfit = { ...DEFAULT_OUTFIT, [slot]: i.id }
        return (
          <section key={i.id} className="rounded-2xl border border-line bg-panel p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="font-display text-base font-semibold">{i.name}</h3>
              <span className="text-xs text-ink-dim">{unlockLabel(i.unlock, 'metric')}</span>
            </div>
            <div className="flex items-end gap-2">
              <PixelScene look={lookOf(outfit)} night={0} scale={1} />
              <PixelSprite look={lookOf(outfit)} scale={2} />
            </div>
            <div className="mt-2">
              <Img src={stills?.[JSON.stringify(outfit)]?.three} w={290} />
            </div>
          </section>
        )
      })}
    </div>
  )
}

const SLOT_TITLE: Record<Slot, string> = {
  helmet: 'Helmets',
  jersey: 'Jerseys',
  pants: 'Pants',
  bike: 'Bikes',
  eyewear: 'Eyewear',
  hat: 'Hats',
  face: 'Faces',
  back: 'Backs',
  bits: 'Bike bits',
  wheels: 'Wheels',
  trail: 'Trails',
  pet: 'Pets',
  aura: 'Auras',
}

const OUTFITS: { title: string; outfit: Outfit }[] = [
  { title: 'Default', outfit: DEFAULT_OUTFIT },
  { title: 'Climber', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.climber', jersey: 'jersey.dots', pants: 'pants.bibs-black', bike: 'bike.steel', eyewear: 'eyewear.classic' } },
  { title: 'Time trial', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.aero', jersey: 'jersey.lanes', pants: 'pants.tights', bike: 'bike.tt', eyewear: 'eyewear.shield' } },
  { title: 'Track sprinter', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.visor', jersey: 'jersey.hoops', pants: 'pants.panel', bike: 'bike.track', eyewear: 'eyewear.none' } },
  { title: 'Retro', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.leather', jersey: 'jersey.sash', pants: 'pants.knickers', bike: 'bike.steel', eyewear: 'eyewear.goggles' } },
  { title: 'Trail', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.trail', jersey: 'jersey.halves', pants: 'pants.trail', bike: 'bike.mtb', eyewear: 'eyewear.mirror-blue' } },
  { title: 'Weekend', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.cap', jersey: 'jersey.stripes', pants: 'pants.jeans', bike: 'bike.steel-green', eyewear: 'eyewear.round' } },
  { title: 'Show-off', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.propeller', jersey: 'jersey.flames', pants: 'pants.trail', bike: 'bike.mtb', eyewear: 'eyewear.mirror-gold' } },
  { title: 'The Roman set', outfit: { ...DEFAULT_OUTFIT, helmet: 'helmet.crested', jersey: 'jersey.cuirass', pants: 'pants.greaves', bike: 'bike.chariot', eyewear: 'eyewear.none', back: 'back.shield' } },
]

/** `?with=<outfit JSON>` wears each item with those (a pet riding a shop bike, a hat on a recumbent's rider). */
const WITH: Partial<Outfit> = (() => {
  try {
    return JSON.parse(params.get('with') ?? '{}') as Partial<Outfit>
  } catch {
    return {}
  }
})()
const itemOutfit = (i: WardrobeItem): Outfit => ({ ...DEFAULT_OUTFIT, ...WITH, [i.slot]: i.id })

/** Every outfit the page shows, for the 3D stills. */
function allOutfits(only: string | null): Outfit[] {
  const list: Outfit[] = []
  for (const i of CATALOG) if (!only || i.slot === only) list.push(itemOutfit(i))
  if (!only) list.push(...OUTFITS.map((o) => o.outfit))
  const seen = new Set<string>()
  return list.filter((o) => !seen.has(JSON.stringify(o)) && seen.add(JSON.stringify(o)))
}

/** The profile's 3D avatar, a few at once: standing, waving and riding, on the stage's sky and grass. */
function AvatarLab() {
  // `items=<id>,<id>…` stands each item on the default outfit instead; `ride` puts them all on their bikes
  const items = params.get('items')?.split(',') ?? null
  const outfits: { title: string; outfit: Outfit; riding: boolean; emote: Emote | null }[] = items
    ? items.map((id) => ({ title: itemById(id)?.name ?? id, outfit: { ...DEFAULT_OUTFIT, [itemById(id)?.slot ?? 'helmet']: id }, riding: params.has('ride'), emote: null }))
    : [
        { title: 'Standing', outfit: DEFAULT_OUTFIT, riding: false, emote: null },
        { title: 'Waving', outfit: OUTFITS[5]!.outfit, riding: false, emote: 'wave' },
        { title: 'Riding', outfit: OUTFITS[2]!.outfit, riding: true, emote: null },
        { title: 'Show-off', outfit: OUTFITS[7]!.outfit, riding: false, emote: null },
      ]
  const canvases = useRef<(HTMLCanvasElement | null)[]>([])
  useEffect(() => {
    const scenes: AvatarScene[] = []
    let live = true
    void import('../../avatar/avatar-3d').then(async ({ createAvatar3D }) => {
      for (const [i, o] of outfits.entries()) {
        const c = canvases.current[i]
        if (!c || !live) continue
        // `trick=<flip|fetch|howl|treat>` has the pet do it over and over (Hogbucks, hogbucks/pets.ts)
        const trick = params.get('trick') as PetActKind | null
        const petAct = trick && trick in PET_ACT_S ? (now: number) => ({ kind: trick, s: (now / 1000) % (PET_ACT_S[trick] + 0.6) }) : undefined
        const s = await createAvatar3D(c, lookOf(o.outfit), { reduceMotion: params.has('still'), ...(petAct ? { petAct } : {}) })
        s.setRiding(o.riding)
        s.setMood(Number(params.get('mood') ?? 0.6))
        scenes.push(s)
      }
      Object.assign(window, { avatarLab: { scenes } })
      document.body.setAttribute('data-avatars', 'ready')
    })
    return () => {
      live = false
      for (const s of scenes) s.dispose()
    }
    // the lab builds its scenes once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="grid grid-cols-4 gap-3">
      {outfits.map((o, i) => (
        <section key={o.title} className="rounded-2xl border border-line bg-panel p-3">
          <h3 className="font-display mb-2 text-lg font-semibold">{o.title}</h3>
          <div className={`relative ${params.has('square') ? 'aspect-square' : 'aspect-[3/4]'} w-full overflow-hidden rounded-xl bg-gradient-to-b from-[#6fb7ec] via-[#b2dcf6] to-[#d4ecfa]`}>
            <div className="absolute inset-x-0 bottom-0 h-[22%] bg-gradient-to-b from-[#6aae4c] to-[#5a9a42]" />
            <canvas ref={(el) => void (canvases.current[i] = el)} className="relative block size-full" data-avatar={i} />
          </div>
        </section>
      ))}
    </div>
  )
}

function Lab() {
  const only = params.get('only')
  if (params.has('avatar'))
    return (
      <div className="min-h-screen bg-bg p-6 text-ink">
        <h1 className="font-display mb-4 text-3xl font-semibold">Avatar study</h1>
        <AvatarLab />
      </div>
    )
  return <Study only={only} />
}

function Study({ only }: { only: string | null }) {
  const [stills, setStills] = useState<Record<string, Still> | null>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void renderStills(
      allOutfits(only).map((o) => ({ key: JSON.stringify(o), look: lookOf(o) })),
      (s) => setStills({ ...s }),
    ).then(() => document.body.setAttribute('data-stills', 'done'))
  }, [only])
  const section = (title: string, children: ReactNode, id: string) => (
    <div key={id} className="mb-8" data-section={id}>
      <h2 className="font-display mb-3 text-2xl font-semibold">{title}</h2>
      {children}
    </div>
  )
  const slots = SLOTS.filter((s) => !only || s === only)
  return (
    <div className="min-h-screen bg-bg p-6 text-ink">
      <h1 className="font-display mb-1 text-3xl font-semibold">Wardrobe study</h1>
      <p className="mb-6 text-sm text-ink-dim">Each item on the default rider. The Pixel Road by day and by night at twice its pixels, the sprite at four times; 3D side, three-quarter and chase.</p>
      {slots.map((slot) =>
        section(
          SLOT_TITLE[slot],
          <>
            <div className="grid grid-cols-1 gap-3">
              {CATALOG.filter((i) => i.slot === slot && !i.swatch).map((i) => (
                <Card key={i.id} title={i.name} sub={unlockLabel(i.unlock, 'metric')} outfit={itemOutfit(i)} stills={stills} />
              ))}
            </div>
            {(slot === 'jersey' || slot === 'pants') && (
              <div className="mt-4">
                <h3 className="font-display mb-2 text-lg font-semibold">Early colours</h3>
                <Swatches slot={slot} stills={stills} />
              </div>
            )}
          </>,
          slot,
        ),
      )}
      {!only &&
        section(
          'Outfits',
          <div className="grid grid-cols-1 gap-3">
            {OUTFITS.map((o) => (
              <Card key={o.title} title={o.title} sub={Object.values(o.outfit).map((id) => itemById(id)!.name).join(' · ')} outfit={o.outfit} stills={stills} />
            ))}
          </div>,
          'outfits',
        )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
)
