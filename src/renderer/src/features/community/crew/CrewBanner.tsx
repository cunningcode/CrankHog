// The crew's banner across the top of its page: everyone standing in their
// kit under a start arch, the crew's name on the beam and, with a race set,
// the race clock hanging from it. Day or night as it is where the rider is.
// Everyone's alive, as the avatar is on a profile, and their pets play behind
// them (core/crew-race/banner-pets.ts). Pointing at a crew-mate
// makes them wave and puts their name over them; clicking (or tapping, on a
// phone with no hover) waves again (even under Reduce Motion: it was asked
// for, as on the avatar, where a mere hover doesn't move them).
// In pixels or in 3D (crew-banner-3d.ts), as this device draws avatars
// (`avatar.view`), flipped with the little button in the corner.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AvatarClock } from '@core/avatar/animate'
import { type AvatarCard } from '@core/avatar/card'
import { nightAt, SKY, SKY_LIGHTS } from '@core/avatar/figure'
import { daysOut } from '@core/crew-race/card'
import { BANNER_G, BANNER_H, BANNER_HEAD_TOP, BANNER_W, BEAM_BOX, bannerPhotos, bannerSpots, crewColour, drawCrewBanner } from '@core/crew-race/scenes'
import { riderOf } from '@core/wardrobe'
import { dateKey } from '@core/workout/schedule'
import { patchSettings, useSettings } from '../../../stores/settings'
import { cn } from '../../../ui/cn'
import { useNow } from '../../../ui/useNow'
import { useReducedMotion } from '../../../ui/use-reduced-motion'
import { friendLook } from '../../../wardrobe/friend-look'
import type { BannerHogbucks3D, BannerRider, CrewBanner3D } from './crew-banner-3d'
import { quietly } from '../../../app/stale-build'
import { paintArtWithPhotos, usePhotoHead } from '../../../wardrobe/photo-head'
import { onFrame, seedOf } from './figure-loop'
import { flairNow } from '../../../hogbucks/flair'
import { GoldName } from '../../hogbucks/Flair'


const pct = (x: number, of: number) => `${(x / of) * 100}%`
const NONE: readonly string[] = []

/** Why the 3D banner went back to pixels: it couldn't be drawn here, or its context was lost once it was up. */
type Failed3D = 'failed' | 'lost'

/** How long a name stays up after a tap (a phone has no hover to leave), as long as the wave. */
const TAG_MS = 2000

/** Whether an element's focus came from the keyboard (a browser that can't say counts as yes, so the name still shows). */
function byKeyboard(el: Element): boolean {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

export function CrewBanner({
  name,
  riders,
  avatars,
  race,
  me,
  crowned = NONE,
  upgrades = NONE,
  colourKey,
}: {
  name: string
  riders: readonly { userId: string; name: string }[]
  avatars: ReadonlyMap<string, AvatarCard | null>
  race: { name: string; raceOn: string; startsAt: number } | null
  me: string | null
  /** Who wears hog of the week's crown (core/hogbucks/crew-pot.ts CrewHogbucks.hogWeek.winners). */
  crowned?: readonly string[]
  /** What the crew pot bought for the banner (CrewItemId: the bunting, the boar, the sashes). */
  upgrades?: readonly string[]
  /** What the crew's colour (the bunting's and the sashes') comes from: its id, so a rename keeps it; the name otherwise. */
  colourKey?: string
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const now = useNow(60_000)
  const reduced = useReducedMotion()
  const view = useSettings((s) => s.avatar.view)
  // why the 3D banner went back to pixels: it couldn't be drawn here, or its context was lost once it was up
  const [failed3d, setFailed3d] = useState<Failed3D | null>(null)
  const three = view === '3d' && !failed3d
  // a context lost while the page was away (an iPhone app sent to the background) comes back with the page
  useEffect(() => {
    if (failed3d !== 'lost' || typeof document === 'undefined') return
    const back = () => {
      if (document.visibilityState === 'visible') setFailed3d(null)
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [failed3d])
  // the pixel banner stays up until the 3D riders are standing
  const [ready3d, setReady3d] = useState(false)
  const pixels = !three || !ready3d
  const scene3d = useRef<CrewBanner3D | null>(null)
  const shown = riders.slice(0, 12)
  const ids = shown.map((r) => r.userId).join('|')
  // whether a race is set (the race itself is a new object on every poll of the crew's page)
  const racing = !!race
  const looks = useMemo(() => shown.map((r) => friendLook(avatars.get(r.userId) ?? null)), [ids, avatars]) // eslint-disable-line react-hooks/exhaustive-deps
  // a crew-mate riding as the secret rider wears its photo head, sharp over the pixels
  const photoHead = usePhotoHead(looks.find((l) => riderOf(l.jersey) === 'clav'))
  const night = nightAt(new Date(now))
  // the crew's Hogbucks on the banner: the crown on hog of the week, and what the pot bought
  const crownKey = crowned.join('|')
  const upKey = upgrades.join('|')
  const colour = crewColour(colourKey ?? name)
  const crownedAt = useMemo(() => shown.map((r) => crowned.includes(r.userId)), [ids, crownKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const hog3d = useMemo((): BannerHogbucks3D => ({ crowned, upgrades, colour }), [crownKey, upKey, colour]) // eslint-disable-line react-hooks/exhaustive-deps
  // each crew-mate's own avatar clock (core/avatar/animate.ts), kept by id as the crew changes
  const [clocks] = useState(() => new Map<string, AvatarClock>())
  const clockFor = (id: string) => {
    let c = clocks.get(id)
    if (!c) {
      c = new AvatarClock(seedOf(id), performance.now())
      clocks.set(id, c)
    }
    return c
  }
  // whose name is up: pointed at or focused, or tapped a moment ago
  const [pointed, setPointed] = useState<string | null>(null)
  // a tap's name, stamped so a second tap on the same rider starts its two seconds again
  const [tapped, setTapped] = useState<{ id: string; at: number } | null>(null)
  useEffect(() => {
    if (!tapped) return
    const t = setTimeout(() => setTapped(null), TAG_MS)
    return () => clearTimeout(t)
  }, [tapped])
  const named = pointed ?? tapped?.id ?? null

  // alive at the Pixel Road's pace while the banner is on screen: breathing, blinking, glancing about, and a wave
  // when clicked (under Reduce Motion they stand still, but a wave asked for still plays)
  useEffect(() => {
    const el = canvas.current
    if (!el || !pixels) return
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    const ids = shown.map((r) => r.userId)
    // under Reduce Motion: drawn once, and again only while a wave plays (and once after)
    let still = false
    const draw = (t: number) => {
      if (!visible) return
      const playing = ids.some((id) => clockFor(id).playing(t) !== null)
      if (reduced && still && !playing) return
      still = reduced && !playing
      const poses = ids.map((id) => clockFor(id).pose(t, reduced))
      const art = drawCrewBanner(looks, night, poses, racing, photoHead, { crowned: crownedAt, upgrades, colour, t, still: reduced })
      paintArtWithPhotos(canvas.current, art.px, art.w, art.h, photoHead ? bannerPhotos(looks, poses, racing) : [])
    }
    draw(performance.now())
    const off = onFrame(draw)
    return () => {
      off()
      io?.disconnect()
    }
  }, [looks, night, reduced, racing, ids, pixels, photoHead, crownedAt, upKey, colour]) // eslint-disable-line react-hooks/exhaustive-deps

  const spots = bannerSpots(shown.length, racing)
  const standing = useMemo(
    () => shown.map((r, i): BannerRider => ({ id: r.userId, look: looks[i]!, clock: clockFor(r.userId), at: spots[i]! / BANNER_W })),
    [looks, ids, racing], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const days = race ? daysOut(dateKey(now), race.raceOn) : null
  // as the poster's flip clock says it: race day from the day itself (or the gun, in another time zone) to twelve hours after the start
  const clock = !race ? null : now >= race.startsAt + 12 * 3_600_000 ? 'Raced' : now >= race.startsAt || (days ?? 1) <= 0 ? 'Race day' : `${days} ${days === 1 ? 'day' : 'days'}`

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-line" style={{ aspectRatio: `${BANNER_W} / ${BANNER_H}` }} data-testid="crew-banner">
      <canvas ref={canvas} width={BANNER_W} height={BANNER_H} className={cn('absolute inset-0 size-full', !pixels && 'invisible')} style={{ imageRendering: 'pixelated' }} aria-hidden />
      {three && (
        <Banner3D
          riders={standing}
          hog={hog3d}
          night={night}
          reduced={reduced}
          onReady={(s) => {
            scene3d.current = s
            setReady3d(!!s)
          }}
          onFail={(why) => {
            setFailed3d(why)
            setReady3d(false)
          }}
          hidden={!ready3d}
        />
      )}
      <div
        className="absolute grid place-items-center overflow-hidden px-2 text-center font-display font-bold leading-none text-board"
        style={{ left: pct(BEAM_BOX.x, BANNER_W), top: pct(BEAM_BOX.y, BANNER_H), width: pct(BEAM_BOX.w, BANNER_W), height: pct(BEAM_BOX.h, BANNER_H), fontSize: 'clamp(12px, 2.6vw, 28px)' }}
        aria-hidden
      >
        <span className="max-w-full truncate">{name}</span>
      </div>
      {clock && race && (
        <div className="absolute left-1/2 -translate-x-1/2 rounded-md border border-board/30 bg-night px-3 py-1 text-center text-board" style={{ top: pct(BEAM_BOX.y + BEAM_BOX.h + 4, BANNER_H) }} data-testid="crew-race-clock">
          <div className="font-display text-lg font-bold leading-tight tabular-nums sm:text-2xl">{clock}</div>
          <div className="max-w-48 truncate text-[10px] uppercase tracking-wider text-board/70">{race.name}</div>
        </div>
      )}
      {shown.map((r, i) => (
        <button
          key={r.userId}
          type="button"
          className="absolute bottom-0 -translate-x-1/2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-board"
          style={{ left: pct(spots[i]!, BANNER_W), width: `max(${pct(26, BANNER_W)}, 40px)`, height: '62%' }}
          aria-label={`Wave at ${r.userId === me ? 'yourself' : r.name}`}
          onPointerEnter={(e) => {
            // a mouse or pen pointing; a finger's tap comes through as the click
            if (e.pointerType === 'touch') return
            setPointed(r.userId)
            const c = clockFor(r.userId)
            const at = performance.now()
            // their wave style from the shop, or the plain wave (core/hogbucks/flair.ts)
            const wave = flairNow(r.userId).wave ?? 'wave'
            if (!reduced && c.playing(at) !== wave) {
              c.play(wave, at)
              scene3d.current?.kick()
            }
          }}
          onPointerLeave={() => setPointed((p) => (p === r.userId ? null : p))}
          // focus from the keyboard names them; a tap focuses the button too, and that shouldn't keep the name up
          onFocus={(e) => {
            if (byKeyboard(e.currentTarget)) setPointed(r.userId)
          }}
          onBlur={() => setPointed((p) => (p === r.userId ? null : p))}
          onClick={() => {
            const at = performance.now()
            clockFor(r.userId).play(flairNow(r.userId).wave ?? 'wave', at)
            scene3d.current?.kick()
            setTapped({ id: r.userId, at })
          }}
          data-testid="crew-banner-rider"
        />
      ))}
      {shown.map(
        (r, i) =>
          r.userId === named && (
            // the race clock's own Night and Board, edged so it shows against the beam it sits on
            <div
              key={r.userId}
              // no wider than twice the room to the banner's nearer edge (the outermost riders stand 46 of its 320 in)
              className="pointer-events-none absolute z-10 max-w-[28%] -translate-x-1/2 -translate-y-full truncate rounded-md border border-board/30 bg-night px-2 py-0.5 text-xs font-semibold leading-tight text-board sm:text-sm"
              style={{ left: pct(spots[i]!, BANNER_W), top: pct(BANNER_HEAD_TOP, BANNER_H) }}
              data-testid="crew-banner-name"
              aria-hidden
            >
              {r.userId === me ? 'You' : <GoldName userId={r.userId}>{r.name}</GoldName>}
            </div>
          ),
      )}
      {/*
        2D or 3D: a small tag naming the other one, in the top right corner (the sky beside the arch on a wide window, the
        beam's end and its flag on a phone), clear of every rider's wave button (they reach 62 % up the banner); the
        button round it is a finger's size on a touch screen, and a name hung over the rightmost rider (z-10) goes over it
      */}
      <button
        type="button"
        className="group absolute right-0 top-0 flex items-start justify-end p-1.5 focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        onClick={() => {
          setFailed3d(null)
          setReady3d(false)
          void patchSettings({ avatar: { view: three ? '2d' : '3d' } })
        }}
        title={three ? 'Show the banner in pixels' : failed3d === 'lost' ? 'The 3D banner stopped. Show it in 3D again' : failed3d ? 'This device couldn’t draw the banner in 3D' : 'Show the banner in 3D'}
        aria-label={three ? 'Show the banner in 2D' : 'Show the banner in 3D'}
        data-testid="crew-banner-view"
      >
        <span className="rounded border border-board/30 bg-night/70 px-1.5 py-px font-display text-[10px] font-bold leading-tight tracking-wide text-board/90 group-hover:bg-night group-hover:text-board group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-board sm:text-[11px]">
          {three ? '2D' : '3D'}
        </span>
      </button>
      <h1 className="sr-only">{name}</h1>
    </div>
  )
}

/** The pixel backdrop's horizon, a share of the banner's height: where the sky's last band ends. */
const HORIZON_AT = (BANNER_G - 34) / BANNER_H

/** The pixel backdrop's stars (figure.ts drawBackdrop), art px: the same ones, in the same places. */
const STARS = (() => {
  const out: { x: number; y: number; bright: boolean }[] = []
  let s = 7
  for (let i = 0; i < 26; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    out.push({ x: s % BANNER_W, y: (s >> 8) % (BANNER_G - 34 - 6), bright: i % 5 === 0 })
  }
  return out
})()

/**
 * The banner in 3D: the sky as the pixel banner's (bands, sun or moon and stars, here in CSS) under a canvas with the
 * ground, the hills, the arch and the crew. Built once; the riders and the light of day are put on it as they change.
 */
function Banner3D({
  riders,
  hog,
  night,
  reduced,
  onReady,
  onFail,
  hidden,
}: {
  riders: readonly BannerRider[]
  hog: BannerHogbucks3D
  night: number
  reduced: boolean
  onReady: (scene: CrewBanner3D | null) => void
  onFail: (why: Failed3D) => void
  hidden: boolean
}) {
  const holder = useRef<HTMLDivElement>(null)
  /** The canvas's own layer, over the sky's: a sun or moon put in as the light changes stays behind the arch. */
  const layer = useRef<HTMLDivElement>(null)
  const scene = useRef<CrewBanner3D | null>(null)
  const latest = useRef({ riders, night, hog })
  const told = useRef({ onReady, onFail })
  useLayoutEffect(() => {
    latest.current = { riders, night, hog }
    told.current = { onReady, onFail }
  })

  useEffect(() => {
    const box = holder.current
    const into = layer.current
    if (!box || !into) return
    let live = true
    // a canvas of its own for each scene (as the 3D avatar's): one disposed is a lost context
    const el = document.createElement('canvas')
    el.className = 'absolute inset-0 block size-full'
    el.setAttribute('aria-hidden', 'true')
    into.appendChild(el)
    let onScreen = true
    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([e]) => {
            onScreen = !!e?.isIntersecting
            scene.current?.setPaused(!onScreen)
          })
        : null
    io?.observe(box)
    // a context lost once it's up (the GPU reset, the iPhone app sent to the background) leaves only the sky: the pixel
    // banner comes back
    const lost = () => {
      if (live) told.current.onFail('lost')
    }
    el.addEventListener('webglcontextlost', lost)
    void (async () => {
      // falls back to the pixel banner: a missing file here never reloads the page under a smack board post (quietly)
      const m = await quietly(() => import('./crew-banner-3d'))
      // gone while the code came: no context made for nothing
      if (!live) return
      const s = await m.createCrewBanner3D(el, { reduceMotion: reduced, night: latest.current.night })
      if (!live) return s.dispose()
      scene.current = s
      s.setPaused(!onScreen)
      s.setHogbucks(latest.current.hog)
      await s.setRiders(latest.current.riders)
      if (live) told.current.onReady(s)
    })().catch((e: unknown) => {
      console.error('[crew banner] the 3D banner could not be drawn', e)
      if (live) told.current.onFail('failed')
    })
    return () => {
      live = false
      // disposing loses the context on purpose: not a failure
      el.removeEventListener('webglcontextlost', lost)
      io?.disconnect()
      scene.current?.dispose()
      scene.current = null
      told.current.onReady(null)
      el.remove()
    }
  }, [reduced])
  useEffect(() => {
    // nobody left standing (every rider failed to build) is an empty arch: back to pixels
    scene.current?.setRiders(riders).catch((e: unknown) => {
      console.error('[crew banner] the crew could not be stood up in 3D', e)
      told.current.onFail('failed')
    })
  }, [riders])
  useEffect(() => scene.current?.setNight(night), [night])
  useEffect(() => {
    scene.current?.setHogbucks(hog)
  }, [hog])

  const sky = night < 0.25 ? SKY.day : night < 0.75 ? SKY.dusk : SKY.night
  const h = HORIZON_AT * 100
  const pct = (x: number, of: number) => `${(x / of) * 100}%`
  return (
    <div
      ref={holder}
      className={cn('absolute inset-0', hidden && 'invisible')}
      style={{ background: `linear-gradient(to bottom, ${sky[0]} 0%, ${sky[1]} ${h * 0.3}%, ${sky[2]} ${h * 0.6}%, ${sky[3]} ${h}%)` }}
      data-testid="crew-banner-3d"
      aria-hidden
    >
      {night >= 0.75 ? (
        <>
          {STARS.map((s, i) => (
            <span key={i} className="absolute" style={{ left: pct(s.x, BANNER_W), top: pct(s.y, BANNER_H), width: pct(1, BANNER_W), height: pct(1, BANNER_H), background: s.bright ? SKY_LIGHTS.star : SKY_LIGHTS.faintStar }} />
          ))}
          {/* the moon: a crescent, the sky taking a bite out of it */}
          <span className="absolute aspect-square rounded-full" style={{ left: pct(13, BANNER_W), top: pct(11, BANNER_H), width: pct(11, BANNER_W), background: `radial-gradient(circle at 72% 28%, ${sky[0]} 0 38%, ${SKY_LIGHTS.moon} 39%)` }} />
        </>
      ) : (
        <span className="absolute aspect-square rounded-full" style={{ left: pct(14, BANNER_W), top: pct(12, BANNER_H), width: pct(13, BANNER_W), background: night >= 0.25 ? SKY_LIGHTS.duskSun : SKY_LIGHTS.sun }} />
      )}
      <div ref={layer} className="absolute inset-0" />
    </div>
  )
}

