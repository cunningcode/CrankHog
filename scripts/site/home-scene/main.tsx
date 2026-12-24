// crankhog.app's top picture, alive: the app's own Home hero (features/home) with the velodrome, the coach in the
// infield and friends lapping with this week's Hogbucks. Nobody on the website is signed in, so the week is a sample
// with made-up riders, said so on the page; real community counts stay outside it, on the site. Built with
// scripts/site/vite.config.ts into the site, where an iframe shows it (the app's styles stay out of the site's).
import { StrictMode, useCallback, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Play } from 'lucide-react'
import './site.css'
import '@renderer/brand/fonts'
import { previewLine } from '@core/coach/preview'
import { heroWords } from '@core/home/hero'
import { rivalTaunt } from '@core/home/rival'
import { HOG, TRACK_QUIPS, hogLine } from '@core/mascot/hog'
import { DRILL_SERGEANT } from '@core/persona/packs/drill-sergeant'
import { DEFAULT_OUTFIT, resolveLook } from '@core/wardrobe/outfit'
import { itemsFor } from '@core/wardrobe/catalog'
import { SKIN_TONES, HAIR_COLOURS } from '@core/wardrobe/body'
import type { Look } from '@core/wardrobe'
import { HogHead } from '@renderer/brand/hog/HogHead'
import { Velodrome } from '@renderer/features/home/Velodrome'
import { CoachBubble } from '@renderer/features/home/InfieldCoach'
import { coachBody, CoachTalk, freshLine } from '@renderer/features/home/infield-coach'
import { AvatarHead } from '@renderer/features/home/AvatarHead'
import { HOG_LANE, HOG_LAP_S, HOG_SCALE, weekTrack } from '@renderer/features/home/track'
import { Button } from '@renderer/ui/Button'

const COACH = 'drill-sergeant'
const units = navigator.language === 'en-US' ? 'imperial' : 'metric'

// ---- a made-up crew: names nobody in particular has, kits anyone can earn by riding
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!
const open = (slot: Parameters<typeof itemsFor>[0]) => itemsFor(slot).filter((i) => i.unlock.kind !== 'secret' && i.unlock.kind !== 'bought' && i.unlock.kind !== 'mission').map((i) => i.id)
const ACCENTS = ['#1e59cd', '#e0383b', '#2c8a4a', '#f2c23a', '#7a4fd0', '#ec7a1c', '#4fb3d9', '#d7263d']
function kit(sex: 'male' | 'female'): Look {
  const outfit = { ...DEFAULT_OUTFIT, helmet: pick(open('helmet')), jersey: pick(open('jersey')), pants: pick(open('pants')), bike: pick(open('bike')), eyewear: rnd() < 0.5 ? pick(open('eyewear')) : 'eyewear.none' }
  return resolveLook(outfit, pick(ACCENTS), { sex, skin: pick(SKIN_TONES).colour, hair: pick(HAIR_COLOURS).colour } as Look['body'])
}
interface Sample { id: string; name: string; look: Look; rides: number; km: number; hours: number; hogbucks: number; rate: number }
const SAMPLE: Sample[] = [
  ['Maya', 'female', 4, 142, 5.1, 1260],
  ['Theo', 'male', 3, 118, 4.2, 980],
  ['Priya', 'female', 3, 96, 3.4, 845],
  ['Sam', 'male', 2, 71, 2.6, 610],
  ['Lena', 'female', 2, 64, 2.2, 520],
  ['Marco', 'male', 1, 38, 1.4, 290],
].map(([name, sex, rides, km, hours, hogbucks], i) => ({ id: `sample-${i}`, name: name as string, look: kit(sex as 'male' | 'female'), rides: rides as number, km: km as number, hours: hours as number, hogbucks: hogbucks as number, rate: 0.4 + rnd() * 1.2 }))
const ME = { look: kit('male'), rides: 3, km: 104, hours: 3.8, hogbucks: 905, rate: 0.9 }

/**
 * The coach's talk: Home's own rhythm (use-coach-talk.ts, which reaches into the app's stores, so it isn't used here):
 * a line after a moment, then one every 20 to 30 seconds, a click for another; under Reduce Motion the first stays up.
 */
function useSiteCoachTalk(next: () => string | null, still: boolean): { talk: CoachTalk; again: () => void } {
  const [talk] = useState(() => new CoachTalk(7, performance.now()))
  const timer = useMemo(() => ({ id: 0 as unknown as ReturnType<typeof setTimeout> }), [])
  const say = useCallback(() => talk.say(freshLine(next, talk.text), performance.now()), [talk, next])
  const later = useCallback(
    (ms: number) => {
      clearTimeout(timer.id)
      if (!still)
        timer.id = setTimeout(() => {
          say()
          later(12_000 + Math.random() * 8_000)
        }, ms)
    },
    [say, still, timer],
  )
  useEffect(() => {
    if (still) say()
    else later(800)
    return () => clearTimeout(timer.id)
  }, [say, later, still, timer])
  const again = useCallback(() => {
    say()
    later(15_000)
  }, [say, later])
  return useMemo(() => ({ talk, again }), [talk, again])
}

/** Hogbucks tick up while the page is open, as if everyone were out riding. */
function useTicking(still: boolean): number {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (still) return
    const id = setInterval(() => setT((v) => v + 1), 4000)
    return () => clearInterval(id)
  }, [still])
  return t
}

function Hero() {
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const tick = useTicking(still)
  const persona = DRILL_SERGEANT
  const riders = useMemo(() => {
    const week = (s: { rides: number; km: number; hours: number }) => ({ rides: s.rides, distanceM: s.km * 1000, movingS: s.hours * 3600 })
    const coins = (s: { hogbucks: number; rate: number }) => Math.round(s.hogbucks + tick * s.rate * (0.6 + ((tick * 7) % 5) / 5))
    const friends = SAMPLE.map((s) => ({ id: s.id, name: s.name, week: week(s), hogbucks: coins(s), head: <AvatarHead look={s.look} fallback={null} /> }))
    return weekTrack({ id: 'me', name: 'You', week: week(ME), hogbucks: coins(ME) }, friends, units, { hogbucks: true })
  }, [tick])
  const [hogLabel] = useState(() => hogLine(TRACK_QUIPS))
  const hog = { id: HOG.id, label: hogLabel, lapS: HOG_LAP_S, lane: HOG_LANE, scale: HOG_SCALE, head: <HogHead /> }
  const nextLine = useCallback(() => {
    const own = previewLine(persona, { spice: 3, profanity: 'clean', trigger: 'ride_start', rideKinds: ['workout'], withoutFacts: ['workoutName'] })?.text ?? null
    return own === null || Math.random() < 0.35 ? rivalTaunt(COACH) : own
  }, [persona])
  const talk = useSiteCoachTalk(nextLine, still)
  const body = useMemo(() => coachBody(COACH, { toon: null, name: persona.meta.name }), [persona])
  const words = heroWords({ now: new Date(), ridesThisWeek: ME.rides, ridesEver: 120, tsb: 4 })
  const head = <AvatarHead look={ME.look} fallback={null} />

  // tell the site how tall this is, so its frame fits
  useEffect(() => {
    const post = () => parent.postMessage({ crankhogHome: document.documentElement.scrollHeight }, '*')
    const ro = new ResizeObserver(post)
    ro.observe(document.body)
    post()
    return () => ro.disconnect()
  }, [])

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-6 overflow-hidden bg-panel p-5 md:p-6 lg:grid-cols-[1.05fr_1fr] lg:p-8" aria-label="A sample week on CrankHog's Home">
      <div className="min-w-0">
        <div className="eyebrow text-ink-faint">{words.eyebrow}</div>
        <h1 className="mt-2 font-display text-3xl font-bold md:text-4xl leading-tight lg:text-5xl">{words.title}</h1>
        <p className="mt-2 max-w-md text-ink-dim">{words.sub}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button asChild variant="primary" size="lg">
            <a href="https://raytfitzgerald.github.io/CrankHog/" target="_top">
              <Play className="size-4 fill-current" /> Start riding
            </a>
          </Button>
        </div>
        <p className="mt-4 max-w-md text-xs text-ink-faint">A sample week: these riders are made up. Yours fills the track with you and your friends, each with the Hogbucks they earned this week.</p>
      </div>
      <div className="mx-auto flex w-full max-w-xl flex-col items-center">
        {talk && <CoachBubble talk={talk.talk} name={persona.meta.name} />}
        <Velodrome riders={riders} hog={hog} head={head} coach={talk ? { talk: talk.talk, body, onClick: talk.again, label: `Another line from ${persona.meta.name}` } : undefined} className="w-full" />
      </div>
    </section>
  )
}

// Night or Track day, as the visitor's system has it, like the site around it
const light = matchMedia('(prefers-color-scheme: light)')
const theme = () => (light.matches ? document.documentElement.setAttribute('data-theme', 'light') : document.documentElement.removeAttribute('data-theme'))
theme()
light.addEventListener('change', theme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Hero />
  </StrictMode>,
)
