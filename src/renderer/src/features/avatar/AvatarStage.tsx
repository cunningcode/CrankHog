import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { AvatarClock, pickTrick, type AvatarFocus, type Emote } from '@core/avatar/animate'
import type { FrameKind } from '@core/hogbucks/flair'
import { AVATAR_H, AVATAR_W, bikeBox, drawAvatarScene, drawRidingScene, focusZoom, nightAt, ridingPhoto, RIDING_H, RIDING_W, scenePhoto } from '@core/avatar/figure'
import type { CoachFace } from '@core/avatar/coaches'
import type { Look } from '@core/wardrobe'
import { patchSettings, useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { heldIn, HOME, pinched, viewTransform, zoomed, type UserView } from './view-transform'
import { Segmented } from '../../ui/Segmented'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { currentPace } from '../journeys/frame-pace'
import type { AvatarScene } from './avatar-3d'
import { quietly } from '../../app/stale-build'
import { paintArtWithPhotos, PhotoHeadOverlay, usePhotoHead } from '../../wardrobe/photo-head'
import { FrameRing } from '../hogbucks/Flair'
import { avatarTrick, type PetAct } from '@core/pixel-road/extras'
import { avatarPetAct, ownsTricks } from '../../hogbucks/pets'
import { CrownBanner } from '../wardrobe/CrownBanner'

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
  /**
   * The rider can look around (the Locker and the Trough): drag to swivel round them in 3D, and in 2D pinch (two
   * fingers, or a trackpad's ctrl-scroll) to close in and drag to move about, with a finger too. A drag or a pinch never
   * counts as the click that sets off a trick.
   */
  explore?: boolean
}

/** A press that moves this far, px, is a drag, not a click. */
const DRAG_PX = 5
/** A drag across the 3D picture's width turns the camera this far round the rider, radians. */
const TURN_PER_WIDTH = Math.PI * 1.2

/** What the rider's own pet is doing at `now`: a treat just given, else (tricks owned, and motion allowed) its trick loop. */
function ownPetAct(now: number, reduced: boolean): PetAct | null {
  return avatarPetAct(now) ?? (!reduced && ownsTricks() ? avatarTrick(now) : null)
}

export function AvatarStage({ look, riding = false, mood = 0.6, says, switcher = true, cue, focus = 'all', seed = 7, className, label = 'Avatar', face, talking = false, view: ownView, onViewChange, wave, frame, petActs = false, explore = false }: AvatarStageProps) {
  const deviceView = useSettings((s) => s.avatar.view)
  const view = ownView ?? deviceView
  const closeUp = useSettings((s) => s.avatar.closeUp)
  const shown: AvatarFocus = closeUp && !riding ? focus : 'all'
  // their back is the part being changed: they turn round to show it, close up or not
  const turned = focus === 'back' && !riding
  // the bike is: in 3D the camera goes round to its far side, where the rider and their pet stand behind it rather than
  // in front of its back wheel, and the whole fit takes in the bike, however long (in pixels it stands beside them)
  const bikeBehind = focus === 'bike' && !riding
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

  // looking around: the 2D picture's own nearer-and-moved, back home whenever the part changes (the 3D camera glides
  // back by itself); a press that moves is a drag, and the click after it isn't a trick
  // kept with the part it was made on: a new part (or 2D/3D) starts from its own close-up again
  const lookKey = `${shown}:${three}`
  const [looked, setLooked] = useState<{ key: string; v: UserView }>({ key: lookKey, v: HOME })
  const user = looked.key === lookKey ? looked.v : HOME
  const setUser = (f: (u: UserView) => UserView) => setLooked((l) => ({ key: lookKey, v: f(l.key === lookKey ? l.v : HOME) }))
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  // the part's own close-up, which the rider's look around goes on top of (the bike's framed as drawn)
  const zoomOf = () => focusZoom(shown, shown === 'bike' ? bikeBox(look.bike) : null)
  // every finger (or the mouse) down on the picture; two in 2D are a pinch, from how far apart they started
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d0: number; k0: number; mx: number; my: number } | null>(null)
  const spread = () => {
    const [a, b] = [...fingers.current.values()]
    return { d: Math.hypot(b!.x - a!.x, b!.y - a!.y) || 1, mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 }
  }
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!explore || (e.pointerType === 'mouse' && e.button !== 0)) return
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size === 2 && !three) {
      // a second finger: a pinch, never a drag or the click for a trick
      const s = spread()
      pinch.current = { d0: s.d, k0: user.k, mx: s.mx, my: s.my }
      press.current = null
      dragged.current = true
      for (const id of fingers.current.keys()) if (!e.currentTarget.hasPointerCapture(id)) e.currentTarget.setPointerCapture(id)
      return
    }
    if (fingers.current.size > 1) return
    press.current = { x: e.clientX, y: e.clientY, moved: false }
    dragged.current = false
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.has(e.pointerId)) return
    // a mouse let go off the picture before a drag captured it (a quick flick): no button down now, so it's over
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      onPointerUp(e)
      return
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const pz = pinch.current
    if (pz) {
      if (fingers.current.size < 2) return
      // nearer as the fingers part, and moved with the point between them
      const s = spread()
      const w = e.currentTarget.clientWidth || 1
      const z = zoomOf()
      const dx = (s.mx - pz.mx) / w
      const dy = (s.my - pz.my) / w
      pz.mx = s.mx
      pz.my = s.my
      setUser((u) => heldIn(z, zoomed({ ...u, x: u.x + dx, y: u.y + dy }, pz.k0 * (s.d / pz.d0), z.scale)))
      return
    }
    const p = press.current
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (!p.moved && Math.hypot(dx, dy) < DRAG_PX) return
    if (!p.moved) {
      p.moved = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    p.x = e.clientX
    p.y = e.clientY
    const w = e.currentTarget.clientWidth || 1
    if (three) scene.current?.turn((-dx / w) * TURN_PER_WIDTH)
    else {
      const z = zoomOf()
      setUser((u) => heldIn(z, { ...u, x: u.x + dx / w, y: u.y + dy / w }))
    }
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (pinch.current) {
      // a pinch ends with a finger up; the one left doesn't start a drag from where the pinch left it
      if (fingers.current.size < 2) pinch.current = null
      press.current = null
      return
    }
    const p = press.current
    press.current = null
    if (!p?.moved) return
    dragged.current = true
  }
  // a pinch on a trackpad (a ctrl-scroll) closes in on the 2D picture; anything else scrolls the page as ever
  useEffect(() => {
    const el = box.current
    if (!explore || three || !el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const z = focusZoom(shown, shown === 'bike' ? bikeBox(look.bike) : null)
      setLooked((l) => ({ key: lookKey, v: heldIn(z, pinched(l.key === lookKey ? l.v : HOME, e.deltaY, z.scale)) }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [explore, three, lookKey, shown, look.bike])

  const trick = () => {
    if (dragged.current) {
      dragged.current = false
      return
    }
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
          className={cn(
            'relative aspect-square w-full select-none overflow-hidden rounded-xl bg-[#8fcaf2] outline-none ring-accent [-webkit-touch-callout:none] focus-visible:ring-2',
            // looking around: a hand to grab with; on a touch screen the 2D picture takes every finger (pinch and drag),
            // and the 3D one only sideways drags, which swivel, so a drag up or down there still scrolls the page
            explore ? cn('cursor-grab active:cursor-grabbing', three ? 'touch-pan-y' : 'touch-none') : 'cursor-pointer',
          )}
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
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={() => explore && setUser(() => HOME)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {three ? (
            <Avatar3D look={look} face={face} talking={talking} riding={riding} mood={mood} focus={shown} turned={turned || bikeBehind} bikeBehind={bikeBehind} reduced={reduced} onReady={(s) => (scene.current = s)} onFail={() => setFailed3d(true)} boxRef={box} petActs={petActs} />
          ) : (
            <Avatar2D look={look} riding={riding} focus={shown} turned={turned} user={user} clock={clock} reduced={reduced} boxRef={box} face={face} talking={talking} petActs={petActs} />
          )}
          {says && !riding && (
            <div className="pointer-events-none absolute left-3 right-[30%] top-3 rounded-xl border border-line bg-panel px-3 py-1.5 text-sm font-semibold leading-snug text-ink shadow-md" data-testid="avatar-says">
              {says}
              <span className="absolute -bottom-1.5 right-6 size-3 rotate-45 border-b border-r border-line bg-panel" aria-hidden />
            </div>
          )}
          {/* a full pet's words, while the pointer moves over the picture (or after a tap) */}
          {!says && <CrownBanner pet={look.pet} target={box} />}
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
        <div className="flex items-center justify-end gap-3">
          {/* how to look around, beside the switch */}
          {explore && <span className="mr-auto text-xs text-ink-faint">{three ? 'Drag to turn round' : 'Pinch to zoom, drag to move'}</span>}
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
  turned = false,
  user = HOME,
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
  /** Turned round, their back to us (their back being changed); they turn as it changes. */
  turned?: boolean
  /** The rider's own look around, on top of the part's close-up. */
  user?: UserView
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
  /** Which way they face now, 1 out .. -1 their back to us, and when that was worked out. */
  const facing = useRef(turned ? -1 : 1)
  const lastTurn = useRef<number | null>(null)
  const [night] = useState(() => nightAt(new Date()))
  // the secret rider's photo head, sharp over the pixels once it's in (wardrobe/photo-head.ts)
  const photoHead = usePhotoHead(face ? null : look)
  // closing in is a zoom of the whole picture: pixel art stays sharp however big it's drawn, and the photo is drawn for it
  // the bike's close-up frames the bike drawn (a shop bike can be a penny-farthing or a tandem)
  const bike = useMemo(() => (focus === 'bike' ? bikeBox(look.bike) : null), [focus, look.bike])
  const z = viewTransform(focusZoom(focus, bike), user)
  // a drag moves the picture with the finger at once; the part's close-up glides
  const moving = user !== HOME
  const draw = useCallback(
    (now: number) => {
      const el = canvas.current
      // no canvas to draw on (tests, or a browser that won't give one)
      const ctx = el?.getContext('2d')
      if (!el || !ctx) return
      if (now - last.current < FRAME_MS) return
      last.current = now
      const pose = clock.pose(now, reduced)
      // turning round to show their back, and back again: about a second either way, at once under Reduce Motion; a spin
      // asked for plays as it is
      const want = turned ? -1 : 1
      const step = reduced ? 2 : lastTurn.current === null ? 0 : ((now - lastTurn.current) / 1000) * 2.4
      lastTurn.current = now
      facing.current = want < facing.current ? Math.max(want, facing.current - step) : Math.min(want, facing.current + step)
      if (clock.playing(now) !== 'spin' && facing.current < 0.999) {
        pose.turn = facing.current
        // hands by their sides while they're turned (a hand on the saddle would reach through them)
        pose.armL = pose.armR = 'down'
      }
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
    [look, riding, reduced, night, clock, face, talking, photoHead, z.scale, petActs, turned],
  )
  // a first frame at once, and again whenever the look or the ride changes
  useEffect(() => {
    last.current = -Infinity
    draw(performance.now())
  }, [draw])
  useLiveLoop(boxRef, draw, true)
  return (
    <div
      className={cn('relative size-full', !reduced && !moving && 'transition-transform duration-500 ease-out')}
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
  turned = false,
  bikeBehind = false,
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
  turned?: boolean
  /** Seen from behind for the bike's sake: the whole fit takes in the bike. */
  bikeBehind?: boolean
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
  const latest = useRef({ look, riding, mood, focus, talking, turned, bikeBehind })
  const told = useRef({ onReady, onFail })
  useLayoutEffect(() => {
    told.current = { onReady, onFail }
    latest.current = { look, riding, mood, focus, talking, turned, bikeBehind }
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
        s.setBehind(latest.current.turned, latest.current.bikeBehind)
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
  useEffect(() => scene.current?.setBehind(turned, bikeBehind), [turned, bikeBehind])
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
