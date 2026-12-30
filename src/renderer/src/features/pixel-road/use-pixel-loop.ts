// The Pixel Road's frame loop. It reads the ride from the stores (never React
// state), hands a scene to the pure renderer in core and copies the pixels to
// the canvas, every display frame up to 60 a second while the window is in use
// (30 while it isn't: frame-pace.ts); under Reduce Motion the camera holds still and
// a frame comes once a second, for the riders, numbers, sky and weather; and
// nothing at all while nobody can see the window. It never touches the trainer.
// A friend's ghost, when one races the ride (community/ghost.ts), rides along
// see-through at its gap; friends out riding now (community/ride-with-friends.ts)
// ride beside you in their own looks, their names over them (FriendTags.tsx).
import { useEffect, type RefObject } from 'react'
import {
  ART_H,
  BIOMES,
  biomeAt,
  castScreenX,
  CLEAR,
  commonColour,
  createWorld,
  describeWeather,
  easeWeather,
  FLAT_ROAD,
  GHOST_IN_SHOT_M,
  hillsRoad,
  HOG_IN_SHOT_M,
  nightAmount,
  keptOf,
  onTheClock,
  packWeather,
  placeForZone,
  Raster,
  reliefRoad,
  renderFrame,
  seedFromId,
  smokeClick,
  smokeOn,
  stepCamera,
  SMOKER_IDLE,
  SpriteCache,
  standingNext,
  toHex,
  weatherNow,
  weatherTimeline,
  PX_PER_M,
  BUBBLE_TIP,
  LANE,
  ROAD_BASE,
  type BillboardContext,
  type CastInput,
  type CastKind,
  type FrameShown,
  type PixelLayout,
  type ScenePacks,
  type SceneInput,
  type Smoker,
  type WeatherKind,
  type WeatherNow,
  type World,
  type WeatherTimeline,
  type FrameCaches,
} from '@core/pixel-road'
import { ghostDistAt } from '@core/community/ghost'
import { HATCH, hatchAtS, type Look } from '@core/wardrobe'
import { FastCadence, HATCH_S, OverFtp } from '@core/pixel-road/extras'
import { anyPack } from '@core/hogbucks/road'
import { getRuntime } from '../../runtime/composition'
import { burstsNow, crowdNames, roadPacksNow } from '../../hogbucks/road'
import { roadPetAct } from '../../hogbucks/pets'
import { tossActOf } from '@core/hogbucks/moments'
import { pixelSilly } from '../../hogbucks/silly'
import { roadHeld, roadSource } from './moment-frames'
import { advanceHogRace, hogIsOut } from '../../brand/hog/useHogRace'
import { friendGhostFor } from '../../community/ghost'
import { friendLookOf, friendsOutWith } from '../../community/ride-with-friends'
import { friendOffsetPx, MAX_ON_ROAD } from '@core/community/ride-with-friends'
import { isNative } from '../../platform/native'
import { currentPace, pixelFrameDue } from '../journeys/frame-pace'
import { advanceRideAlong } from '../../coach/ride-along/race'
import { liveStore } from '../../stores/live'
import { rideStore, riderSpeedKmh } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { wardrobeStore } from '../../wardrobe/store'
import { rideRise } from './ride-relief'
import { PhotoHeadOverlay, wantsPhotoHead } from '../../wardrobe/photo-head'
import { watchHostStore } from '../../community/watch-host'
import type { RiderBox } from './companion'
import type { SkySpot } from '../../hogbucks/sky-spot'
import { hogbucksStore } from '../../hogbucks/store'
import { noteSeen } from '@core/pixel-road/moments'
import { statueOn } from '../../hogbucks/big-hog-unlocks'
import { dropFrame, nextFrame } from '../journeys/next-frame'

/** No friends' boards on the road. */
const NO_FRIENDS: readonly string[] = []
/** No friends riding beside you. */
const NO_FRIENDS_OUT: readonly never[] = []
/** How often to ask the clock whether it is night (a sunset fades over DUSK_S either side, in five palette steps), and whether the rider is on the clock. */
const NIGHT_CHECK_MS = 5_000
/** The coach's cadence on the road, rpm (and on a friend's road being watched, WatchedRoad.tsx). */
export const COACH_RPM = 88
const HOG_RPM = 94
export const GHOST_RPM = 90
const TAU = Math.PI * 2

/** Where a friend riding beside you is on screen, CSS px from the art's top left: their middle, and the top of their head. */
export interface FriendHead {
  id: string
  x: number
  top: number
}

export interface Place {
  biome: string
  weather: WeatherKind
  /** The sky along the art's top row, its most common colour (#rrggbb): the full window carries it on above art too narrow to fill it. */
  sky: string
}

/**
 * Where the view is, kept across remounts and tab switches so the world
 * doesn't jump: one per ride, started over when the ride changes.
 */
const view = {
  rideId: '' as string,
  world: null as World | null,
  weather: null as WeatherTimeline | null,
  cameraM: 0,
  /** How fast the camera is rolling, m/s (core/pixel-road/camera.ts): its pace eases, so the road never lurches. */
  cameraV: 0,
  animS: 0,
  crank: { rider: 0, coach: 0, hog: 0, ghost: 0, friend: 0 } as Record<CastKind, number>,
  standing: { rider: false, coach: false, hog: false, ghost: false, friend: false } as Record<CastKind, boolean>,
  caches: { sprites: new SpriteCache(), sky: new Map<string, Uint32Array>() } as FrameCaches,
  /** A hog rider's board being smoked (`@core/pixel-road/smoker`). */
  smoker: SMOKER_IDLE as Smoker,
  /** What the last frame showed, for working out what a click landed on. */
  shown: null as (FrameShown & { billboards: BillboardContext }) | null,
  /** The boards it showed, by stretch, so a board never changes while it's on screen (`BillboardContext.keep`). */
  kept: new Map() as NonNullable<BillboardContext['keep']>,
  /** The weather as last drawn, eased toward what it should be, so a road pack turned on or off fades in or out. */
  weatherShown: null as WeatherNow | null,
  weatherAt: 0,
  /** Where each of friends' moments was first drawn (core/pixel-road/moments.ts `seenAt`): a peel stays where it fell. */
  seenAt: new Map<string, number>(),
  /** Friends riding beside you (Ride with friends): each one's cranks and whether they stand, by user id. */
  friends: new Map<string, { crank: number; standing: boolean }>(),
}

/**
 * A click on the road at (x, y), art px: it smokes the hog rider's board it lands on, or keeps one smoking, unless it
 * lands on a rider in front of it. True on the click that fills a board. Only where the joke boards are (never the
 * iPhone build).
 */
export function smokeHogAt(x: number, y: number): boolean {
  const s = view.shown
  if (!s || s.billboards.set !== 'all') return false
  const r = smokeClick(view.smoker, s.boards, x, y, performance.now(), s.cast)
  view.smoker = r.smoker
  return r.fired
}

/** The smoke clears (once the pulled pork has been seen). */
export function clearSmoke(): void {
  view.smoker = SMOKER_IDLE
}

/**
 * Lets the drawn sprites and skies go: when the view closes and when a new ride starts, so the ~20 MB they can
 * grow to doesn't stay for the app's whole life.
 */
export function releasePixelCaches(): void {
  view.caches.sprites.clear()
  view.caches.sky.clear()
  // the wardrobe extras' layers too (about half a megabyte), made again the next time someone wears one
  delete view.caches.extras
}

/** How much the caches hold right now (for tests). */
export function pixelCacheSizes(): { sprites: number; skies: number } {
  return { sprites: view.caches.sprites.size, skies: view.caches.sky.size }
}

function forRide(rideId: string, distanceM: number): void {
  if (view.rideId === rideId && view.world) return
  if (view.world) releasePixelCaches()
  const seed = seedFromId(rideId)
  view.rideId = rideId
  view.world = createWorld(seed)
  view.weather = weatherTimeline(seed)
  view.cameraM = distanceM
  view.cameraV = 0
  view.animS = 0
  view.smoker = SMOKER_IDLE
  view.kept = new Map()
  view.weatherShown = null
  view.seenAt = new Map()
  view.friends = new Map()
}

/** Where the frame drew the rider (art px), in the viewport, for the sky's flying props. */
export function setSpot(spot: SkySpot, el: HTMLCanvasElement, layout: PixelLayout, r: NonNullable<FrameShown['rider']>): void {
  const box = el.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return
  const sx = box.width / layout.artW
  const sy = box.height / ART_H
  const at = (p: readonly [number, number]) => ({ x: box.left + (p[0] + 0.5) * sx, y: box.top + (p[1] + 0.5) * sy })
  spot.set({ hands: at(r.hands), head: at(r.head), ahead: at(r.ahead) })
}

/** The world the ride screen shows before recording starts. */
const PREVIEW_RIDE = 'preview'

/**
 * Which billboards stand by the road: the hog riders everywhere, and the boards that are only the joke everywhere
 * but the App Store build, like the two wolves on Home. The company truck comes out on a weekday between nine and five.
 * Before recording, a hog rider's board also stands at the start of the road, so there's one to smoke off the bike.
 */
function billboardsNow(): { riding: BillboardContext; before: BillboardContext } {
  const now = new Date()
  const riding: BillboardContext = { set: isNative() ? 'tame' : 'all', onTheClock: onTheClock(now.getDay(), now.getHours()) }
  return { riding, before: { ...riding, start: true } }
}

function clockNight(): number {
  const zone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch {
      return undefined
    }
  })()
  const now = Date.now()
  return nightAmount(now, placeForZone(zone, new Date(now).getTimezoneOffset()))
}

/** A ride on simulated devices: it never counts, so the egg never hatches on one. */
function simulatedRide(): boolean {
  try {
    return getRuntime().info.sim
  } catch {
    return true
  }
}

export function usePixelLoop(
  canvas: RefObject<HTMLCanvasElement | null>,
  layout: PixelLayout | null,
  o: {
    ftpW: number
    coachHue: number
    coachLook?: Look
    reduced: boolean
    onPlace: (p: Place) => void
    onCoachHead?: (head: { x: number; y: number }) => void
    /** A canvas over the art for the secret rider's photo head (wardrobe/photo-head.ts), sharp at the screen's resolution. */
    photo?: RefObject<HTMLCanvasElement | null>
    /** Where the rider is on screen, set every frame for the sky's flying props. */
    spot?: SkySpot | null
    /** Where each friend riding beside you is on screen, every frame (none when nobody is), for their tags. */
    onFriendHeads?: (heads: readonly FriendHead[]) => void
    /** Where the rider is on screen every frame, for something riding along beside them (companion.tsx). */
    onRiderBox?: (box: RiderBox | null) => void
  },
): void {
  const { ftpW, coachHue, coachLook, reduced, onPlace, onCoachHead, photo, spot, onFriendHeads, onRiderBox } = o
  useEffect(() => {
    const el = canvas.current
    if (!el || !layout) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    // the photo head goes over the art at the screen's own resolution: device px per art px, as the layout scaled it
    const overlay = photo?.current ? new PhotoHeadOverlay(photo.current) : null
    const dpr = window.devicePixelRatio || 1
    // the raster draws straight into the image's pixels: no copy per frame
    const image = new ImageData(layout.artW, ART_H)
    const raster = new Raster(layout.artW, ART_H, new Uint32Array(image.data.buffer))
    // for ride moments: the frame on the canvas, held still while one is taken, and drawn again with no road packs
    const { source, forget } = roadSource(el, raster, view.caches)
    // a ride moment being taken: friends' names and watts come off the page with them (moment-frames.ts)
    source.onHold = () => {
      onFriendHeads?.([])
      onRiderBox?.(null)
    }
    // the road packs' part of the scene, one object filled in again each frame
    const scenePacks: ScenePacks = {}
    const eased: WeatherNow = { ...CLEAR }
    let night = clockNight()
    let billboards = billboardsNow()
    let lastNightCheck = performance.now()
    let last = 0
    let lastPlace = ''
    // when the ride's distance last changed: it comes about once a second, and the camera reckons it on by the time since
    let reading: { m: number | null; at: number } = { m: null, at: 0 }
    // over FTP with some give, so laser eyes and fire don't flicker at FTP in ERG
    const over = new OverFtp()
    // and the cadence over 100 rpm with the same give, so the Big Wheel's blur doesn't flicker at 100
    const spin = new FastCadence()
    // and its moving time, which a friend's ghost is placed by, the same way
    let clock: { s: number; at: number } = { s: 0, at: 0 }

    const draw = (now: number) => {
      // a ride moment is being taken: the canvas stays on the frame the moment is made from
      if (roadHeld(source, now)) return
      const ride = rideStore.getState()
      const live = liveStore.getState()
      forRide(ride.rideId ?? PREVIEW_RIDE, ride.snapshot?.distanceM ?? 0)
      const world = view.world!
      const dt = last === 0 ? 0 : Math.min(0.5, (now - last) / 1000)
      last = now
      // often enough that a sunset fades through all its steps rather than jumping
      if (now - lastNightCheck > NIGHT_CHECK_MS) {
        night = clockNight()
        billboards = billboardsNow()
        lastNightCheck = now
      }

      const state = ride.snapshot?.state
      const power = live.power3s ?? live.power ?? 0
      const moving = state === 'riding' || (!ride.active && power > 0)
      const speedMps = moving ? (riderSpeedKmh(ride.plan, live.speedKmh) ?? 0) / 3.6 : 0
      const target = ride.active && ride.snapshot ? ride.snapshot.distanceM : null
      if (target !== reading.m) reading = { m: target, at: now }
      const movingS = ride.snapshot?.movingS ?? 0
      if (movingS !== clock.s) clock = { s: movingS, at: now }
      if (!reduced) {
        const cam = stepCamera({ m: view.cameraM, v: view.cameraV }, target, speedMps, dt, (now - reading.at) / 1000)
        view.cameraM = cam.m
        view.cameraV = cam.v
        view.animS += dt
        if (moving) {
          view.crank.rider += ((live.cadence ?? 0) / 60) * TAU * dt
          view.crank.coach += (COACH_RPM / 60) * TAU * dt
          view.crank.hog += (HOG_RPM / 60) * TAU * dt
        }
      }
      // under Reduce Motion the camera stays put, so nothing scrolls: the riders, numbers, sky and weather still update

      // a ride with a real grade draws its own road, never one that climbs where the grade box says it falls; held
      // flat under Reduce Motion, where following it would mean moving it. A ride with no grade gets the seed's hills
      const rise = rideRise(view.cameraM)
      const road = rise ? (reduced ? FLAT_ROAD : reliefRoad(rise, view.cameraM)) : hillsRoad(world)

      const coachGap = advanceRideAlong(now, ftpW).gapM
      const hogGap = advanceHogRace(now, ftpW).gapM
      // a friend's ghost, from the ride's moving time and distance: smoothed between readings like the camera, except
      // under Reduce Motion, where the camera holds still and the ghost goes by the once-a-second numbers
      const ghost = ride.active && ride.snapshot ? friendGhostFor(ride.rideId) : null
      let ghostGap: number | null = null
      if (ghost) {
        const t = movingS + (moving && !reduced ? Math.min(1, (now - clock.at) / 1000) : 0)
        const ghostM = ghostDistAt(ghost.samples, t)
        ghostGap = ghostM - (reduced ? (ride.snapshot?.distanceM ?? 0) : view.cameraM)
        const rolling = moving && t < (ghost.samples.at(-1)?.tS ?? 0)
        if (rolling && !reduced) view.crank.ghost += (GHOST_RPM / 60) * TAU * dt
      }
      const mix = biomeAt(world, view.cameraM)
      // the rider's own road packs (the shop's Your road): a weather pack over the ride's own weather, which the moon
      // has none of. Scenery only: none of it reaches the trainer
      const packs = roadPacksNow()
      const natural = weatherNow(view.weather!, ride.snapshot?.movingS ?? 0, mix)
      const wanted = packs.moon ? CLEAR : packs.weather && packs.weather !== 'meteors' ? packWeather(packs.weather) : natural
      const weather = view.weatherShown ? easeWeather(view.weatherShown, wanted, Math.min(2, (now - view.weatherAt) / 1000), eased) : wanted
      view.weatherShown = weather
      view.weatherAt = now
      const on = anyPack(packs)
      if (on) {
        scenePacks.sunset = packs.sunset
        scenePacks.moon = packs.moon
        scenePacks.meteors = packs.weather === 'meteors'
        scenePacks.snowLies = packs.weather === 'snow' && !packs.moon
        scenePacks.storm = packs.weather === 'sandstorm' && !packs.moon
        scenePacks.crowd = packs.crowd ? crowdNames() : null
        scenePacks.mariachi = packs.mariachi
        scenePacks.bursts = packs.fireworks ? burstsNow(now) : undefined
        scenePacks.still = reduced
      }

      // the rider's egg hatching on this ride: on the first real ride of 90 minutes or more once 30,000 are in (shown
      // done at once under Reduce Motion)
      const w = wardrobeStore.getState()
      let hatchS: number | undefined
      if (ride.active && ride.snapshot && w.data && !w.unlocks.unlocked.has('pet.hatchling') && !simulatedRide()) {
        const at = hatchAtS(w.unlocks.rideMinutes, HATCH)
        const t = movingS + (moving && !reduced ? Math.min(1, (now - clock.at) / 1000) : 0)
        if (t >= at) hatchS = reduced ? HATCH_S * 2 : t - at
      }

      const effort = ftpW > 0 ? power / ftpW : null
      const overFtp = over.update(effort, now / 1000)
      const spinning = spin.update(live.cadence, now / 1000)

      const cast: CastInput[] = []
      const riderLook = wardrobeStore.getState().look
      // a treat a friend watching tossed the pet (core/hogbucks/moments.ts) over its own tricks and treats
      const petAct = tossActOf(watchHostStore.getState().moments, Date.now()) ?? roadPetAct(now)
      // the secret rider's photo head, once it's in and there's a canvas to put it on: the frame leaves the pixel head
      // off and says where the photo goes
      const photoHead = !!overlay && wantsPhotoHead(riderLook)
      const add = (kind: CastKind, gapM: number) => {
        const x = castScreenX(layout, kind, gapM)
        const m = view.cameraM + (x - layout.riderX) / PX_PER_M
        view.standing[kind] = standingNext(view.standing[kind], road.poseGradePct(m))
        const crank = view.crank[kind]
        cast.push({
          kind,
          x,
          crankRad: crank,
          wheelM: view.cameraM + gapM,
          standing: view.standing[kind],
          bob: view.standing[kind] && !reduced && Math.sin(crank * 2) > 0 ? 1 : 0,
          jerseyHue: kind === 'coach' ? coachHue : undefined,
          // the rider in their wardrobe, a drawn coach in theirs (the sprites are cached by look, so this costs nothing
          // per frame)
          look: kind === 'rider' ? riderLook : kind === 'coach' ? coachLook : undefined,
          // how the ride is going, for the wardrobe's extras that react to it (fire over FTP, a honk when you ease off)
          ride: kind === 'rider' ? { effort, speedKmh: speedMps * 3.6, moving: moving && speedMps > 0, still: reduced, overFtp, spinning } : undefined,
          hatchS: kind === 'rider' ? hatchS : undefined,
          photoHead: kind === 'rider' && photoHead,
          // the pet's trick at the end of an interval, or the treat at the start of the ride (Hogbucks)
          petAct: kind === 'rider' ? petAct : undefined,
        })
      }
      // the far lane first, so you ride in front of them
      add('coach', coachGap)
      // (never while he rides in the rider's rickshaw: one Sir Loin on screen)
      if (Math.abs(hogGap) <= HOG_IN_SHOT_M && hogIsOut()) add('hog', hogGap)
      if (ghostGap !== null && Math.abs(ghostGap) <= GHOST_IN_SHOT_M) add('ghost', ghostGap)
      // friends out riding now, beside you in their own looks (once their avatar card is in): level with you for now,
      // a bike apart behind your shoulder (friendOffsetPx), each pedalling while they do, with their own cranks so
      // they never pedal in step
      const friends = ride.active ? friendsOutWith(ride.rideId).slice(0, MAX_ON_ROAD) : NO_FRIENDS_OUT
      const friendAt: { id: string; i: number }[] = []
      let k = 0
      for (const g of friends) {
        const look = friendLookOf(g.userId)
        if (!look) continue
        const x = layout.riderX + friendOffsetPx(k)
        const m = view.cameraM + (x - layout.riderX) / PX_PER_M
        const f = view.friends.get(g.userId) ?? { crank: k * 1.7, standing: false }
        f.standing = standingNext(f.standing, road.poseGradePct(m))
        if (!reduced && !g.paused && g.watts !== 0) f.crank += (GHOST_RPM / 60) * TAU * dt
        view.friends.set(g.userId, f)
        friendAt.push({ id: g.userId, i: cast.length })
        cast.push({ kind: 'friend', x, crankRad: f.crank, wheelM: m, standing: f.standing, bob: f.standing && !reduced && Math.sin(f.crank * 2) > 0 ? 1 : 0, look })
        k++
      }
      add('rider', 0)

      const imperial = settingsStore.getState().units === 'imperial'
      const boards = view.rideId === PREVIEW_RIDE ? billboards.before : billboards.riding
      // the shop's silly shelf: named stars, friends' boards, and on a journey its statues and named climbs
      const silly = pixelSilly(view.cameraM)
      // what friends watching have set going on this road: a wave, gifts and pranks (watch-host.ts)
      const moments = watchHostStore.getState().moments
      if (moments.length > 0 || view.seenAt.size > 0) noteSeen(view.seenAt, moments, view.cameraM)
      const scene: SceneInput = {
          world,
          artW: layout.artW,
          riderX: layout.riderX,
          cameraM: view.cameraM,
          animS: view.animS,
          weather,
          night,
          cast,
          // a board stuck on a still screen would soon say the wrong distance
          boards: reduced ? null : imperial ? { unitM: 1609.344, label: 'mi' } : { unitM: 1000, label: 'km' },
          road,
          billboards: { ...boards, keep: view.kept, friends: silly?.boardIds ?? NO_FRIENDS },
          smoke: view.smoker.n !== null ? { n: view.smoker.n, amount: smokeOn(view.smoker, view.smoker.n, now) } : null,
          packs: on ? scenePacks : null,
          // the rider's wave in their style from the shop, where they wear one (the database's word for it)
          moments: moments.length > 0 ? { list: moments, now: Date.now(), still: reduced, seenAt: view.seenAt, waveStyle: hogbucksStore.getState().flair.wave, cadence: live.cadence } : null,
          silly,
          // the golden hog statue, once the community has fed the Big Hog that far (read as the frame is made)
          statue: statueOn(),
        }
      // room for every rider on the road (friends riding along), so a sprite is never drawn again every frame
      view.caches.sprites.fit(cast.length)
      const shown = renderFrame(raster, scene, view.caches)
      source.scene = scene
      source.natural = natural
      if (spot && shown.rider) setSpot(spot, el, layout, shown.rider)
      view.shown = { ...shown, billboards: boards }
      view.kept = new Map(shown.boards.map((b) => [b.n, keptOf(b)]))
      ctx.putImageData(image, 0, 0)
      overlay?.show(photoHead ? shown.photos?.[0] : null, layout.cssPerArt * dpr, layout.offsetX, 0, dpr)

      // where each friend's head is, in CSS px, for the tag with their name and watts over it
      if (onFriendHeads) {
        const s = layout.cssPerArt
        // the frame leaves out only Sir Loin, who's before them in the cast, while he hitches a ride (a dare)
        const skipped = cast.length - shown.cast.length
        onFriendHeads(
          friendAt.flatMap(({ id, i }) => {
            const box = shown.cast[i - skipped]
            return box ? [{ id, x: layout.offsetX + (box.x + box.w / 2) * s, top: box.y * s }] : []
          }),
        )
      }

      // where the rider is, in CSS px, for whatever rides along beside them (the rider is drawn last)
      if (onRiderBox) {
        const s = layout.cssPerArt
        const box = cast.at(-1)?.kind === 'rider' ? shown.cast.at(-1) : undefined
        onRiderBox(box ? { left: layout.offsetX + box.x * s, top: box.y * s, w: box.w * s, h: box.h * s } : null)
      }

      // where the coach's head is on screen, in CSS px, for their speech bubble to ride over
      const coach = cast.find((c) => c.kind === 'coach')
      if (onCoachHead && coach) {
        const s = layout.cssPerArt
        const m = view.cameraM + (coach.x - layout.riderX) / PX_PER_M
        onCoachHead({ x: layout.offsetX + (coach.x + 6) * s, y: (ROAD_BASE - road.height(m) + LANE.coach - BUBBLE_TIP) * s })
      }

      const here = mix.t < 0.5 ? mix.a : mix.b
      const sky = toHex(commonColour(raster.px, 0, layout.artW))
      const biome = packs.moon ? 'The Moon' : BIOMES[here].name
      const place = `${biome}|${describeWeather(weather)}|${sky}`
      if (place !== lastPlace) {
        lastPlace = place
        onPlace({ biome, weather: describeWeather(weather), sky })
      }
    }

    let raf = 0
    let timer: ReturnType<typeof setInterval> | null = null
    let prev = 0
    // Nothing is drawn while nobody can see the window: the Mac app keeps background throttling off so a ride ticks
    // on, so the page never hears it is hidden and main says so instead (the same pace the 3D view rests by)
    if (reduced) {
      draw(performance.now())
      timer = setInterval(() => {
        if (currentPace() !== 'paused') draw(performance.now())
      }, 1000)
    } else {
      const step = (now: number) => {
        raf = nextFrame(step)
        if (!pixelFrameDue(currentPace(), now, prev)) return
        prev = now
        draw(now)
      }
      raf = nextFrame(step)
    }
    // and while it rests, both races go on, so the coach and Sir Loin are where they should be when it's back
    const races = setInterval(() => {
      if (currentPace() !== 'paused') return
      advanceRideAlong(performance.now(), ftpW)
      advanceHogRace(performance.now(), ftpW)
    }, 500)
    return () => {
      dropFrame(raf)
      if (timer) clearInterval(timer)
      clearInterval(races)
      overlay?.hide()
      forget()
    }
  }, [canvas, layout, ftpW, coachHue, coachLook, reduced, onPlace, onCoachHead, photo, spot, onFriendHeads, onRiderBox])

  // the view closing lets its drawn sprites and skies go
  useEffect(() => releasePixelCaches, [])
}
