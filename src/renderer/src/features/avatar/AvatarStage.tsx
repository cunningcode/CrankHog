import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { AvatarClock, pickTrick, type AvatarFocus, type Emote } from '@core/avatar/animate'
import type { FrameKind } from '@core/hogbucks/flair'
import { AVATAR_H, AVATAR_W, drawAvatarScene, drawRidingScene, focusZoom, nightAt, ridingPhoto, RIDING_H, RIDING_W, scenePhoto } from '@core/avatar/figure'
import type { CoachFace } from '@core/avatar/coaches'
import type { Look } from '@core/wardrobe'
import { patchSettings, useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { Segmented } from '../../ui/Segmented'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { currentPace } from '../journeys/frame-pace'
import type { AvatarScene } from './avatar-3d'
import { quietly } from '../../app/stale-build'
import { paintArtWithPhotos, PhotoHeadOverlay, usePhotoHead } from '../../wardrobe/photo-head'
import { FrameRing } from '../hogbucks/Flair'
import { avatarTrick, type PetAct } from '@core/pixel-road/extras'
import { avatarPetAct, ownsTricks } from '../../hogbucks/pets'

// The rider's avatar: big, in their kit, beside their bike, alive like a Mii
// (core/avatar). In pixels or in 3D, as this device last chose. The mouse
// coming over it gets a wave; a click sets off a trick (a jump, a flex, a
// cheer or a spin; on a phone, with nothing to hover, a tap can wave too).
// While the rider is out riding it's on the bike, pedalling. Nothing animates
// off screen, with the window hidden, or (but for the emote asked for) under
// Reduce Motion.

/** Pixel art moves at the Pixel Road's pace, not the screen's. */
const FRAME_MS = 80

/** Whether this device has a mouse (or pen) to hover with. */
const canHover = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover)').matches

/** Runs `frame` on animation frames while the element is on screen and the window shown. */
function useLiveLoop(el: React.RefObject<HTMLElement | null>, frame: (now: number) => void, on: boolean): void {
  const cb = useRef(frame)
  useLayoutEffect(() => {
    cb.current = frame
  })
  useEffect(() => {
    const node = el.current
    if (!node || !on) return
    let visible = true
    let raf = 0
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(node)
    // the Mac app never lets the page see it's hidden (background throttling is off), so main's word is asked
    // (frame-pace.ts): nothing is drawn while the window is minimized or hidden, and the loop waits for it
    const loop = (t: number) => {
      if (visible && currentPace() !== 'paused') cb.current(t)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      io?.disconnect()
    }
  }, [el, on])
}

export interface AvatarStageProps {
  look: Look
  /** Out riding now: on the bike, pedalling. */
  riding?: boolean
  /** 0 worn out .. 1 fresh (core/avatar/animate.ts moodFromForm). */
  mood?: number
  /** Said in a bubble over their head: the rider's status line. */
  says?: string | null
  /** The 2D / 3D switch. */
  switcher?: boolean
  /** An emote asked for from outside (a wave sent): plays when this changes. */
  cue?: { emote: Emote; at: number } | null
  /**
   * The part being changed (the Wardrobe's tab): the picture closes in on it, unless the rider has asked for the whole
   * fit with the button in the corner (remembered on this device).
   */
  focus?: AvatarFocus
  seed?: number
  className?: string
  label?: string
  /** A coach off the bike (core/avatar/coaches.ts): their own face and hat, in pixels or in 3D. */
  face?: CoachFace
  /** Saying a line: the mouth moves. */
  talking?: boolean
  /**
   * 2D or 3D, and what the switch does, when it isn't this device's choice for avatars (`avatar.view`): the coach card
   * keeps its own, starting in 2D.
   */
  view?: '2d' | '3d'
  onViewChange?: (view: '2d' | '3d') => void
  /** How they wave hello when the mouse comes over them: the plain wave, or a wave style from the shop (core/hogbucks/flair.ts). */
  wave?: Emote | null
  /** A frame from the shop round the picture (core/hogbucks/flair.ts), square. */
  frame?: FrameKind | null
  /**
   * The rider's own avatar (the Wardrobe, the You page): their pet eats a treat just given, and with the tricks bought
   * shows them off on a loop (Hogbucks, hogbucks/pets.ts). Never on anyone else's.
   */
  petActs?: boolean
}

/** What the rider's own pet is doing at `now`: a treat just given, else (tricks owned, and motion allowed) its trick loop. */
function ownPetAct(now: number, reduced: boolean): PetAct | null {
  return avatarPetAct(now) ?? (!reduced && ownsTricks() ? avatarTrick(now) : null)
}

export function AvatarStage({ look, riding = false, mood = 0.6, says, switcher = true, cue, focus = 'all', seed = 7, className, label = 'Avatar', face, talking = false, view: ownView, onViewChange, wave, frame, petActs = false }: AvatarStageProps) {
  const deviceView = useSettings((s) => s.avatar.view)
  const view = ownView ?? deviceView
  const closeUp = useSettings((s) => s.avatar.closeUp)
  const shown: AvatarFocus = closeUp && !riding ? focus : 'all'
  const reduced = useReducedMotion()
  const [clock] = useState(() => new AvatarClock(seed, performance.now()))
  const [failed3d, setFailed3d] = useState(false)
  const three = view === '3d' && !failed3d
  const box = useRef<HTMLDivElement>(null)
  const scene = useRef<AvatarScene | null>(null)
  const last = useRef<Emote | null>(null)

  useEffect(() => clock.setMood(mood), [clock, mood])

  const play = (emote: Emote) => {
    clock.play(emote, performance.now())
    scene.current?.play(emote)
  }
  useEffect(() => {
    if (!cue) return
    clock.play(cue.emote, performance.now())
    scene.current?.play(cue.emote)
  }, [cue, clock])

  const trick = () => {
    // a spin isn't cut short: they'd be left turned away
    if (clock.playing(performance.now()) === 'spin') return
    const e = pickTrick(last.current, Math.random(), { canHover: canHover(), reduced })
    last.current = e
    play(e)
  }
  // a hello when the mouse comes over them, unless they're in the middle of something (or the Mac asks for less motion)
  const hello = (e: React.PointerEvent) => {
    if (reduced || e.pointerType === 'touch' || clock.playing(performance.now())) return
    play(wave ?? 'wave')
  }

  return (
    <div className={cn('flex flex-col gap-2', className)} data-testid="avatar-stage">
      <div className="relative">
        <div
          ref={box}
          className="relative aspect-square w-full cursor-pointer select-none overflow-hidden rounded-xl bg-[#8fcaf2] outline-none ring-accent [-webkit-touch-callout:none] focus-visible:ring-2"
          role="button"
          tabIndex={0}
          aria-label={`${label}${riding ? ', riding now' : ''}: press for a trick`}
          onClick={trick}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            trick()
          }}
          onPointerEnter={hello}
          onContextMenu={(e) => e.preventDefault()}
        >
          {three ? (
            <Avatar3D look={look} face={face} talking={talking} riding={riding} mood={mood} focus={shown} reduced={reduced} onReady={(s) => (scene.current = s)} onFail={() => setFailed3d(true)} boxRef={box} petActs={petActs} />
          ) : (
            <Avatar2D look={look} riding={riding} focus={shown} clock={clock} reduced={reduced} boxRef={box} face={face} talking={talking} petActs={petActs} />
          )}
          {says && !riding && (
            <div className="pointer-events-none absolute left-3 right-[30%] top-3 rounded-xl border border-line bg-panel px-3 py-1.5 text-sm font-semibold leading-snug text-ink shadow-md" data-testid="avatar-says">
              {says}
              <span className="absolute -bottom-1.5 right-6 size-3 rotate-45 border-b border-r border-line bg-panel" aria-hidden />
            </div>
          )}
        </div>
        {focus !== 'all' && !riding && (
          // the close-up or the whole fit: beside the stage, not in it (a button in a button is lost to screen readers),
          // named for what it does, and a finger's width on a touch screen
          <button
            type="button"
            onClick={() => void patchSettings({ avatar: { closeUp: !closeUp } })}
            className="no-drag absolute bottom-2 right-2 flex items-center justify-center gap-1 rounded-full border border-line bg-panel/90 px-2.5 py-1 text-xs font-semibold text-ink shadow hover:bg-panel pointer-coarse:min-h-11 pointer-coarse:px-3.5"
            title={closeUp ? 'Show the whole fit' : 'Close in on what you’re changing'}
            data-testid="avatar-zoom"
          >
            {closeUp ? <ZoomOut className="size-3.5" aria-hidden /> : <ZoomIn className="size-3.5" aria-hidden />}
            {closeUp ? 'Whole fit' : 'Close up'}
          </button>
        )}
        {frame && <FrameRing frame={frame} shape="square" />}
      </div>
      {switcher && (
        <div className="flex justify-end">
          <Segmented
            value={three ? '3d' : '2d'}
            onChange={(v) => {
              setFailed3d(false)
              if (onViewChange) onViewChange(v)
              else void patchSettings({ avatar: { view: v } })
            }}
            options={[
              { value: '2d', label: '2D' },
              { value: '3d', label: '3D', hint: failed3d ? 'This device couldn’t draw the 3D avatar' : undefined },
            ]}
            ariaLabel="Draw the avatar"
          />
        </div>
      )}
    </div>
  )
}

function Avatar2D({
  look,
  riding,
  focus,
  clock,
  reduced,
  boxRef,
  face,
  talking = false,
  petActs = false,
}: {
  look: Look
  riding: boolean
  focus: AvatarFocus
  clock: AvatarClock
  reduced: boolean
  boxRef: React.RefObject<HTMLDivElement | null>
  face?: CoachFace
  talking?: boolean
  petActs?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const photo = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<PhotoHeadOverlay | null>(null)
  const last = useRef(-Infinity)
  const [night] = useState(() => nightAt(new Date()))
  // the secret rider's photo head, sharp over the pixels once it's in (wardrobe/photo-head.ts)
  const photoHead = usePhotoHead(face ? null : look)
  // closing in is a zoom of the whole picture: pixel art stays sharp however big it's drawn, and the photo is drawn for it
  const z = focusZoom(focus)
  const draw = useCallback(
    (now: number) => {
      const el = canvas.current
      // no canvas to draw on (tests, or a browser that won't give one)
      const ctx = el?.getContext('2d')
      if (!el || !ctx) return
      if (now - last.current < FRAME_MS) return
      last.current = now
      const pose = clock.pose(now, reduced)
      // talking: the mouth opens and shuts as the line is said (held still under Reduce Motion)
      if (talking && !reduced && Math.floor(now / 160) % 2 === 1) pose.mouth = 'open'
      const t = reduced ? 0 : now
      // the pixel head comes off only with somewhere to put the photo
      const head = photoHead && !!photo.current
      // the rider's own pet: a treat just given, or its trick loop (Hogbucks)
      const petAct = petActs && !face ? ownPetAct(now, reduced) : null
      const scene = { night, face, t: reduced ? 0 : Math.floor(now / 110), photoHead: head, petAct, still: reduced }
      const art = riding ? drawRidingScene(look, t, night, head, petAct, reduced) : drawAvatarScene(look, pose, scene)
      if (el.width !== art.w) {
        el.width = art.w
        el.height = art.h
      }
      const img = new ImageData(art.w, art.h)
      new Uint32Array(img.data.buffer).set(art.px)
      ctx.putImageData(img, 0, 0)
      if (photo.current) {
        overlay.current ??= new PhotoHeadOverlay(photo.current)
        const box = !head ? null : riding ? ridingPhoto(look, t, true) : scenePhoto(look, pose, scene)
        const dpr = window.devicePixelRatio || 1
        overlay.current.show(box, (el.clientWidth / art.w) * dpr * z.scale, 0, 0, dpr, z.scale)
      }
    },
    [look, riding, reduced, night, clock, face, talking, photoHead, z.scale, petActs],
  )
  // a first frame at once, and again whenever the look or the ride changes
  useEffect(() => {
    last.current = -Infinity
    draw(performance.now())
  }, [draw])
  useLiveLoop(boxRef, draw, true)
  return (
    <div
      className={cn('relative size-full', !reduced && 'transition-transform duration-500 ease-out')}
      style={{ transform: `translate(${z.x * 100}%, ${z.y * 100}%) scale(${z.scale})` }}
      data-focus={focus}
      data-testid="avatar-2d"
    >
      <canvas ref={canvas} width={riding ? RIDING_W : AVATAR_W} height={riding ? RIDING_H : AVATAR_H} className="block size-full" style={{ imageRendering: 'pixelated' }} aria-hidden />
      <canvas ref={photo} className="pointer-events-none absolute left-0 top-0 hidden" aria-hidden />
    </div>
  )
}

function Avatar3D({
  look,
  riding,
  mood,
  focus,
  reduced,
  onReady,
  onFail,
  boxRef,
  face,
  talking = false,
  petActs = false,
}: {
  look: Look
  face?: CoachFace
  talking?: boolean
  riding: boolean
  mood: number
  focus: AvatarFocus
  reduced: boolean
  onReady: (s: AvatarScene | null) => void
  onFail: () => void
  boxRef: React.RefObject<HTMLDivElement | null>
  petActs?: boolean
}) {
  const holder = useRef<HTMLDivElement>(null)
  const scene = useRef<AvatarScene | null>(null)
  /** On screen, as last seen: a scene that comes up off screen starts paused. */
  const onScreen = useRef(true)
  // what to draw as of the last render: a change that comes while the scene is still coming up (a friend's avatar
  // arriving) is put on it once it's ready
  const latest = useRef({ look, riding, mood, focus, talking })
  const told = useRef({ onReady, onFail })
  useLayoutEffect(() => {
    told.current = { onReady, onFail }
    latest.current = { look, riding, mood, focus, talking }
  })
  useEffect(() => {
    let live = true
    const box = holder.current
    if (!box) return
    // a canvas of its own for each scene: disposing one forces its WebGL context lost, and a scene still coming up on
    // the same canvas (React mounts twice in development) would be left drawing into a dead one
    const el = document.createElement('canvas')
    el.className = 'relative block size-full'
    el.setAttribute('aria-hidden', 'true')
    box.appendChild(el)
    // falls back to the pixel avatar: a missing file here never reloads the page (quietly)
    void quietly(() => import('./avatar-3d'))
      .then((m) => {
        const drawn = latest.current.look
        return m.createAvatar3D(el, drawn, { reduceMotion: reduced, face, ...(petActs && !face ? { petAct: (now: number) => ownPetAct(now, reduced) } : {}) }).then((s) => ({ s, drawn }))
      })
      .then(({ s, drawn }) => {
        if (!live) return s.dispose()
        scene.current = s
        s.setPaused(!onScreen.current)
        if (latest.current.look !== drawn) void s.setLook(latest.current.look)
        s.setRiding(latest.current.riding)
        s.setMood(latest.current.mood)
        s.setFocus(latest.current.focus)
        s.setTalking(latest.current.talking)
        told.current.onReady(s)
      })
      .catch((e: unknown) => {
        console.error('[avatar] the 3D avatar could not be drawn', e)
        if (live) told.current.onFail()
      })
    return () => {
      live = false
      scene.current?.dispose()
      scene.current = null
      told.current.onReady(null)
      el.remove()
    }
  }, [reduced, face, petActs])
  useEffect(() => void scene.current?.setLook(look), [look])
  useEffect(() => scene.current?.setRiding(riding), [riding])
  useEffect(() => scene.current?.setMood(mood), [mood])
  useEffect(() => scene.current?.setFocus(focus), [focus])
  useEffect(() => scene.current?.setTalking(talking), [talking])
  // the scene runs its own loop: stopped off screen (it rests by itself while the window is hidden, frame-pace.ts)
  useEffect(() => {
    const node = boxRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => {
      onScreen.current = !!e?.isIntersecting
      scene.current?.setPaused(!onScreen.current)
    })
    io.observe(node)
    return () => io.disconnect()
  }, [boxRef])
  return (
    <div ref={holder} className="absolute inset-0 bg-gradient-to-b from-[#6fb7ec] via-[#b2dcf6] to-[#d4ecfa]">
      <div className="absolute inset-x-0 bottom-0 h-[22%] bg-gradient-to-b from-[#6aae4c] to-[#5a9a42]" />
    </div>
  )
}

/**
 * A friend's little avatar waving, for the wave toast: the plain wave, or their wave style from the shop
 * (core/hogbucks/flair.ts), which under Reduce Motion is held still.
 */
export function WavingAvatar({ look, className, wave, held = false }: { look: Look; className?: string; wave?: Emote | null; held?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [clock] = useState(() => new AvatarClock(3, performance.now()))
  const [night] = useState(() => nightAt(new Date()))
  const last = useRef(-Infinity)
  const reduced = useReducedMotion()
  const photoHead = usePhotoHead(look)
  useLiveLoop(
    box,
    (now) => {
      const el = canvas.current
      if (!el || now - last.current < FRAME_MS) return
      last.current = now
      if (!clock.playing(now) && (!reduced || wave)) clock.play(wave ?? 'wave', now)
      // `held`: the style's pose held still (a shop card's picture), as under Reduce Motion
      const pose = clock.pose(now, reduced || held)
      const scene = { night, bike: false, pets: false, photoHead }
      const art = drawAvatarScene(look, pose, scene)
      // the head and shoulders (a little higher for the secret rider's photo head, which stands taller)
      const top = photoHead ? 22 : 26
      const crop = new Uint32Array(56 * 56)
      for (let y = 0; y < 56; y++) for (let x = 0; x < 56; x++) crop[y * 56 + x] = art.px[(y + top) * AVATAR_W + x + 54]!
      const photo = photoHead ? scenePhoto(look, pose, scene) : null
      paintArtWithPhotos(el, crop, 56, 56, photo ? [{ ...photo, x: photo.x - 54, y: photo.y - top }] : [])
    },
    true,
  )
  return (
    <div ref={box} className={cn('overflow-hidden rounded-lg', className)}>
      <canvas ref={canvas} width={56} height={56} className="block size-full" style={{ imageRendering: 'pixelated' }} aria-hidden />
    </div>
  )
}
