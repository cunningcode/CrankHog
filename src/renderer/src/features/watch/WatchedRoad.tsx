import { useContext, useEffect, useRef, useState } from 'react'
import type { Look } from '@core/wardrobe/look'
import { carriedM, easeCoachGap } from '@core/community/watch'
import { coachAvatar } from '@core/avatar/coaches'
import { FastCadence } from '@core/pixel-road/extras'
import {
  ART_H,
  castScreenX,
  createWorld,
  hillsRoad,
  nightAmount,
  pixelFillLayout,
  placeForZone,
  PX_PER_M,
  Raster,
  reliefRoad,
  renderFrame,
  SpriteCache,
  standingNext,
  stepCamera,
  steadyRise,
  weatherNow,
  weatherTimeline,
  biomeAt,
  type FrameCaches,
  type PixelLayout,
  type World,
  type WeatherTimeline,
} from '@core/pixel-road'
import { noteSeen } from '@core/pixel-road/moments'
import { tossActOf } from '@core/hogbucks/moments'
import { watchViewStore } from '../../community/watch-view'
import { ridingBesideStore, useRidingBeside } from '../../community/riding-beside'
import { friendOffsetPx, MAX_ON_ROAD } from '@core/community/ride-with-friends'
import { useFriendTags } from '../pixel-road/FriendTags'
import { currentPace, pixelFrameDue } from '../journeys/frame-pace'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { PhotoHeadOverlay, wantsPhotoHead } from '../../wardrobe/photo-head'
import { SkySpotContext, type SkySpot } from '../../hogbucks/sky-spot'
import { COACH_RPM, GHOST_RPM, setSpot } from '../pixel-road/use-pixel-loop'
import { avatarHue } from '../../coach/avatar'
import { drawnCoachId } from './watched-coach'
import { waveStyleOf } from '../../hogbucks/flair'
import { statueOn } from '../../hogbucks/big-hog-unlocks'
import { CrownBanner } from '../wardrobe/CrownBanner'
import { dropFrame, nextFrame } from '../journeys/next-frame'

// A friend's ride on the Pixel Road, on the Watch page: their world (the same
// seed their screen draws), their kit, their cadence, the grade they're on,
// carried along between the ticks that come every two seconds. Their coach
// rides with them where their own screen puts them (the tick's `coach`: as
// far ahead or behind as their road has them, beside them when they don't
// share their FTP), in the coach's own look; Sir Loin is theirs to see.
// Friends riding with them who are friends here too ride beside them in their
// own looks, their names over them, as on their own road (riding-beside.ts).
// What friends watching
// send them (a wave back, gifts and pranks) plays on it as on their own
// screen, and a mustache drawn on them shows while it lasts.

function clockNight(): number {
  let zone: string | undefined
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    zone = undefined
  }
  const now = Date.now()
  return nightAmount(now, placeForZone(zone, new Date(now).getTimezoneOffset()))
}

/** The rider's look with a friend's mustache on it while it lasts, made once per look (the sprites are cached by look). */
const withMustache = new WeakMap<Look, Look>()
function mustached(look: Look, on: boolean): Look {
  if (!on || look.mustache) return look
  let m = withMustache.get(look)
  if (!m) {
    m = { ...look, mustache: true }
    withMustache.set(look, m)
  }
  return m
}

export function WatchedRoad({ look, onLayout, spot: given = null }: { look: Look; onLayout?: (l: PixelLayout) => void; spot?: SkySpot | null }) {
  // where the rider is on screen, for the sky's flying props: given, or the page's
  const shared = useContext(SkySpotContext)
  const spot = given ?? shared
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const photo = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const { tags: friendTags, onFriendHeads } = useFriendTags(useRidingBeside((s) => s.friends))
  const [layout, setLayout] = useState<PixelLayout | null>(null)
  const lookRef = useRef(look)
  useEffect(() => {
    lookRef.current = look
  }, [look])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      if (w > 0 && h > 0) setLayout(pixelFillLayout(w, h, window.devicePixelRatio || 1))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (layout) onLayout?.(layout)
  }, [layout, onLayout])

  useEffect(() => {
    const el = canvas.current
    const box = wrap.current
    if (!el || !box || !layout) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    // their photo head, if they ride as the secret rider, sharp over the art (wardrobe/photo-head.ts)
    const overlay = photo.current ? new PhotoHeadOverlay(photo.current) : null
    const dpr = window.devicePixelRatio || 1
    const image = new ImageData(layout.artW, ART_H)
    const raster = new Raster(layout.artW, ART_H, new Uint32Array(image.data.buffer))
    const caches: FrameCaches = { sprites: new SpriteCache(), sky: new Map() }
    let seed: number | null = null
    let world: World | null = null
    let weather: WeatherTimeline | null = null
    let cameraM = 0
    // how fast it rolls, m/s: eased, so a tick that comes late over the network never jolts the road
    let cameraV = 0
    let animS = 0
    let crank = 0
    let standing = false
    // their coach (watched-coach.ts): who, eased to where the ticks put them, pedalling at the coach's own cadence
    let coach: { id: string; look: Look | undefined; hue: number } | null = null
    let coachGap = 0
    let coachCrank = 0
    let coachStanding = false
    // friends riding beside them: each one's own cranks, so they never pedal in step
    const beside = new Map<string, { crank: number; standing: boolean }>()
    let last = 0
    let prev = 0
    let raf = 0
    let night = clockNight()
    let nightAt = performance.now()
    // their cadence over 100 rpm, with some give (the Big Wheel's blur)
    const spin = new FastCadence()
    const seenAt = new Map<string, number>()

    const draw = (now: number) => {
      const s = watchViewStore.getState()
      const tick = s.tick
      if (!s.hello || !tick) return
      if (seed !== s.hello.seed) {
        seed = s.hello.seed
        world = createWorld(seed)
        weather = weatherTimeline(seed)
        cameraM = tick.m
        cameraV = 0
        coachGap = tick.coach?.gap ?? 0
      }
      const dt = last === 0 ? 0 : Math.min(0.5, (now - last) / 1000)
      last = now
      if (now - nightAt > 5_000) {
        night = clockNight()
        nightAt = now
      }
      const ageS = (Date.now() - s.tickAt) / 1000
      const target = carriedM(tick, ageS)
      const moving = tick.state === 'riding' && (tick.v ?? 0) > 0
      if (!reduced) {
        const cam = stepCamera({ m: cameraM, v: cameraV }, target, moving ? (tick.v ?? 0) : 0, dt, 0)
        cameraM = cam.m
        cameraV = cam.v
        animS += dt
        if (moving) {
          crank += ((tick.c ?? 85) / 60) * Math.PI * 2 * dt
          coachCrank += (COACH_RPM / 60) * Math.PI * 2 * dt
        }
        coachGap = easeCoachGap(coachGap, tick.coach?.gap ?? 0, dt)
      } else {
        cameraM = tick.m
        coachGap = tick.coach?.gap ?? 0
      }
      // an app from before says no coach, and then none rides
      const wire = tick.coach ?? null
      if (!wire) coach = null
      else if (coach?.id !== drawnCoachId(wire.id)) {
        const id = drawnCoachId(wire.id)
        coach = { id, look: coachAvatar(id)?.look, hue: avatarHue(id) }
      }
      // their road climbs as the grade they're on says, near enough to see; with no grade, the seed's own hills
      const road = tick.g !== null && !reduced ? reliefRoad(steadyRise(tick.g), cameraM) : hillsRoad(world!)
      const x = castScreenX(layout, 'rider', 0)
      standing = standingNext(standing, road.poseGradePct(cameraM + (x - layout.riderX) / PX_PER_M))
      const coachX = castScreenX(layout, 'coach', coachGap)
      if (coach) coachStanding = standingNext(coachStanding, road.poseGradePct(cameraM + (coachX - layout.riderX) / PX_PER_M))
      const { friends, looks } = ridingBesideStore.getState()
      for (const id of beside.keys()) if (!friends.some((f) => f.userId === id)) beside.delete(id)
      const drawn = friends.flatMap((f) => (looks[f.userId] ? [{ id: f.userId, look: looks[f.userId]! }] : [])).slice(0, MAX_ON_ROAD)
      const friendCast = drawn.map(({ id, look: friendWears }, k) => {
        const fx = layout.riderX + friendOffsetPx(k)
        const m = cameraM + (fx - layout.riderX) / PX_PER_M
        const f = beside.get(id) ?? { crank: k * 1.7, standing: false }
        f.standing = standingNext(f.standing, road.poseGradePct(m))
        if (!reduced && moving) f.crank += (GHOST_RPM / 60) * Math.PI * 2 * dt
        beside.set(id, f)
        return { kind: 'friend' as const, x: fx, crankRad: f.crank, wheelM: m, standing: f.standing, bob: f.standing && !reduced && Math.sin(f.crank * 2) > 0 ? 1 : 0, look: friendWears }
      })
      const photoHead = !!overlay && wantsPhotoHead(lookRef.current)
      const moments = s.moments
      if (moments.length > 0 || seenAt.size > 0) noteSeen(seenAt, moments, cameraM)
      const clock = Date.now()
      // room for everyone on the road, so a sprite is never drawn again every frame
      caches.sprites.fit(friendCast.length + 2)
      const shown = renderFrame(
        raster,
        {
          world: world!,
          artW: layout.artW,
          riderX: layout.riderX,
          cameraM,
          animS,
          weather: weatherNow(weather!, tick.s, biomeAt(world!, cameraM)),
          night,
          cast: [
            // the far lane first, so they ride in front of their coach
            ...(coach
              ? [
                  {
                    kind: 'coach' as const,
                    x: coachX,
                    crankRad: coachCrank,
                    wheelM: cameraM + coachGap,
                    standing: coachStanding,
                    bob: coachStanding && !reduced && Math.sin(coachCrank * 2) > 0 ? 1 : 0,
                    jerseyHue: coach.hue,
                    look: coach.look,
                  },
                ]
              : []),
            ...friendCast,
            {
              kind: 'rider',
              x,
              crankRad: crank,
              wheelM: cameraM,
              standing,
              bob: standing && !reduced && Math.sin(crank * 2) > 0 ? 1 : 0,
              look: mustached(lookRef.current, s.mustacheUntil !== null && s.mustacheUntil > clock),
              ride: { effort: null, speedKmh: (tick.v ?? 0) * 3.6, moving, still: reduced, spinning: spin.update(tick.c, now / 1000) },
              photoHead,
              // a treat someone tossed their pet: the catch, the swell and the burp (core/hogbucks/moments.ts)
              petAct: moments.length > 0 ? tossActOf(moments, clock) : null,
            },
          ],
          boards: null,
          road,
          billboards: { set: 'tame', onTheClock: false },
          // their wave in their style from the shop, as the database has it for a friend (friends_now), never their app's word
          moments: moments.length > 0 ? { list: moments, now: clock, still: reduced, seenAt, waveStyle: waveStyleOf(watchViewStore.getState().rider), cadence: tick.c } : null,
          // everyone's road has the golden statue once the Big Hog is big enough
          statue: statueOn(),
        },
        caches,
      )
      ctx.putImageData(image, 0, 0)
      overlay?.show(photoHead ? shown.photos?.[0] : null, layout.cssPerArt * dpr, layout.offsetX, 0, dpr)
      if (spot && shown.rider) setSpot(spot, el, layout, shown.rider)
      // each friend's name over their head: they come after the coach, where one rides
      const first = coach ? 1 : 0
      onFriendHeads(
        drawn.flatMap(({ id }, i) => {
          const b = shown.cast[first + i]
          return b ? [{ id, x: layout.offsetX + (b.x + b.w / 2) * layout.cssPerArt, top: b.y * layout.cssPerArt }] : []
        }),
      )
      // the sky carries on above art too short for the box
      const top = raster.px[0]!
      box.style.background = `rgb(${top & 255}, ${(top >>> 8) & 255}, ${(top >>> 16) & 255})`
    }
    const step = (now: number) => {
      raf = nextFrame(step)
      const pace = currentPace()
      if (reduced ? pace === 'paused' || now - prev < 999 : !pixelFrameDue(pace, now, prev)) return
      prev = now
      draw(now)
    }
    raf = nextFrame(step)
    return () => {
      dropFrame(raf)
      caches.sprites.clear()
      caches.sky.clear()
      overlay?.hide()
    }
  }, [layout, reduced, spot, onFriendHeads])

  return (
    <div ref={wrap} className="absolute inset-0 overflow-hidden bg-panel-2" data-testid="watched-road">
      {layout && (
        <div className="absolute inset-x-0" style={{ bottom: 0, height: layout.cssH }}>
          <canvas
            ref={canvas}
            width={layout.artW}
            height={ART_H}
            className="absolute top-0 block h-full max-w-none [image-rendering:pixelated]"
            style={{ width: layout.canvasCssW, left: layout.offsetX }}
            role="img"
            aria-label="Your friend riding through a pixel-art world"
          />
          <canvas ref={photo} className="pointer-events-none absolute left-0 top-0 hidden" aria-hidden />
          {friendTags}
          {/* their full pet's words while the pointer moves over the road, as on their own screen */}
          <CrownBanner pet={look.pet} target={wrap} className="left-4 right-auto top-20 h-auto w-[min(40%,18rem)]" />
        </div>
      )}
    </div>
  )
}
