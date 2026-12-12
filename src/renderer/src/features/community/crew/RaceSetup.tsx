// Setting the crew's race (whoever runs the crew): its name, day, start and
// kind; its facts, read by their AI from the race's page or athlete guide and
// checked here; and its courses from the race's own GPX files (one exported
// from Strava brings its Strava route along, for Strava's card on The course).
import { useState } from 'react'
import { FileUp, Sparkles } from 'lucide-react'
import type { CrewRace, CrewRacePatch } from '@cloud/crew-race'
import { COURSE_DB_BYTES, coursePoints, shareCourse, type SharedCourse } from '@core/crew-race/course'
import { pickableZones, raceZone, zonedStart } from '@core/crew-race/zone'
import { swimDistance } from './format'
import { bookShown } from '../../../community/crew-race'
import { EMPTY_INFO, infoHasBlockedWords, MAX_SCHEDULE, raceWebsite, readStravaRoutes, type RaceInfo } from '@core/crew-race/info'
import { stravaRouteId, stravaRouteInFile, stravaRouteLink } from '@core/crew-race/strava'
import { readScheduleLine, scheduleLine } from '@core/crew-race/lists'
import { isTriathlon, RACE_KIND_LABEL, RACE_KINDS, type RaceKind } from '@core/crew-race/types'
import { hasBlockedWords } from '@core/community/filter'
import { jsonbBytes } from '@core/community/profile-card'
import { routeFromFile } from '@core/routes/route'
import { displayElevation, displayTempC, distanceUnit, elevationUnit, formatElevation, formatLongDistance, tempUnit, type UnitSystem } from '@core/units'
import { community } from '../../../community/client'
import { readRaceFacts, textOfFile } from '../../../community/race-info'
import { useSettings } from '../../../stores/settings'
import { Button } from '../../../ui/Button'
import { Dialog } from '../../../ui/Dialog'
import { Input, Select, Switch } from '../../../ui/form'

/** A label over its box: the form is in a dialog, in columns. */
function F({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 space-y-1 ${className ?? ''}`}>
      <span className="block text-xs font-medium text-ink-dim">
        {label}
        {hint && <span className="font-normal text-ink-faint"> · {hint}</span>}
      </span>
      {children}
    </label>
  )
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const pad = (n: number) => String(n).padStart(2, '0')
const localTime = (ms: number) => `${pad(new Date(ms).getHours())}:${pad(new Date(ms).getMinutes())}`

/** km or miles as typed, back to metres. */
const toM = (typed: string, units: UnitSystem, swim = false) => {
  const v = Number(typed)
  if (!typed.trim() || !Number.isFinite(v) || v <= 0) return null
  if (swim) return Math.round(units === 'imperial' ? v * 0.9144 : v)
  return Math.round(v * (units === 'imperial' ? 1609.344 : 1000))
}
const fromM = (m: number | null | undefined, units: UnitSystem, swim = false) => {
  if (!m) return ''
  if (swim) return String(Math.round(units === 'imperial' ? m / 0.9144 : m))
  return String(Math.round((m / (units === 'imperial' ? 1609.344 : 1000)) * 10) / 10)
}
const toC = (typed: string, units: UnitSystem) => {
  const v = Number(typed)
  if (!typed.trim() || !Number.isFinite(v)) return null
  return Math.round((units === 'imperial' ? ((v - 32) * 5) / 9 : v) * 10) / 10
}
const fromC = (c: number | null | undefined, units: UnitSystem) => (c == null ? '' : String(Math.round(displayTempC(c, units))))
/**
 * A height as typed (ft or m, as the rider's units), m; blank is none. "165,2" is a decimal comma; "1,448" is
 * thousands.
 */
const toElevM = (typed: string, units: UnitSystem): number | null => {
  const t = typed.trim().replace(/^[−–]/, '-')
  const v = Number(/^-?\d+,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, ''))
  return t && Number.isFinite(v) ? Math.round((units === 'imperial' ? v * 0.3048 : v) * 10) / 10 : null
}
const fromElevM = (m: number | null | undefined, units: UnitSystem) => (m == null ? '' : String(Math.round(displayElevation(m, units))))

interface Draft {
  name: string
  raceOn: string
  start: string
  kind: RaceKind
  bunch: boolean
  location: string
  /** The race's web page, as typed. */
  website: string
  swimVenue: string
  swimDist: string
  wetsuit: string
  bikeTerrain: string
  bikeDist: string
  aid: string
  bikeCutoff: string
  /** The bike's start and finish elevation and its gain, in the rider's units (ft or m). */
  bikeStart: string
  bikeFinish: string
  bikeGain: string
  runTerrain: string
  runDist: string
  runCutoff: string
  runStart: string
  runFinish: string
  runGain: string
  high: string
  low: string
  water: string
  wind: string
  notes: string
  /** Race week, a line each: "Thu: Packet pickup, 12 to 6 pm" (core/crew-race/lists.ts). */
  schedule: string
  /** Where the start time is a wall-clock time (core/crew-race/zone.ts). */
  timeZone: string
  /** Each leg's course on Strava, as typed or read from its course file: a route's link, or blank. */
  strava: { swim: string; bike: string; run: string }
}

/** This device's time zone: where a race without one has always had its start set. */
const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
/** The start in this device's own time, when the race's zone isn't this device's: a wrong zone shows at once. */
function startHere(d: Pick<Draft, 'raceOn' | 'start' | 'timeZone'>): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.raceOn) || !/^\d{2}:\d{2}$/.test(d.start) || d.timeZone === ownZone()) return null
  const at = new Date(zonedStart(d.raceOn, d.start, d.timeZone))
  const there = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const day = at.toLocaleDateString(undefined, { weekday: 'short' })
  return `That’s ${there} ${day} where you are`
}

/** A zone as the setup names it: its place, 'Europe/Lisbon' as Lisbon, 'America/Indiana/Knox' as Knox, Indiana. */
const zonePlace = (tz: string): string => {
  const parts = tz.split('/').map((p) => p.replace(/_/g, ' '))
  return parts.length === 3 ? `${parts[2]}, ${parts[1]}` : (parts[1] ?? parts[0]!)
}

/** Every zone this engine knows, for the picker. */
const allZones = (): string[] => (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []

const routeLink = (id: string | null | undefined): string => (id ? stravaRouteLink(id) : '')

type RaceBits = Pick<CrewRace, 'name' | 'raceOn' | 'kind' | 'bunch' | 'info'> & { startsAt: number | null }

function draftFrom(race: RaceBits | null, units: UnitSystem): Draft {
  const i = race?.info ?? EMPTY_INFO
  return {
    name: race?.name ?? '',
    raceOn: race?.raceOn ?? '',
    start: i.startTime ?? (race?.startsAt ? localTime(race.startsAt) : '07:00'),
    kind: race?.kind ?? 'tri-70.3',
    bunch: race?.bunch ?? false,
    location: i.location ?? '',
    website: i.website ?? '',
    swimVenue: i.swim?.venue ?? '',
    swimDist: fromM(i.swim?.distanceM, units, true),
    wetsuit: i.swim?.wetsuit ?? '',
    bikeTerrain: i.bike?.terrain ?? '',
    bikeDist: fromM(i.bike?.distanceM, units),
    aid: (i.bike?.aidStationsKm ?? []).map((k) => (units === 'imperial' ? Math.round((k / 1.609344) * 10) / 10 : k)).join(', '),
    bikeCutoff: i.bike?.cutoff ?? '',
    bikeStart: fromElevM(i.bike?.startElevM, units),
    bikeFinish: fromElevM(i.bike?.finishElevM, units),
    bikeGain: fromElevM(i.bike?.gainM, units),
    runTerrain: i.run?.terrain ?? '',
    runDist: fromM(i.run?.distanceM, units),
    runCutoff: i.run?.cutoff ?? '',
    runStart: fromElevM(i.run?.startElevM, units),
    runFinish: fromElevM(i.run?.finishElevM, units),
    runGain: fromElevM(i.run?.gainM, units),
    high: fromC(i.weather?.highC, units),
    low: fromC(i.weather?.lowC, units),
    water: fromC(i.weather?.waterC, units),
    wind: i.weather?.wind ?? '',
    notes: i.notes.join('\n'),
    schedule: i.schedule.map((e) => scheduleLine(e, race?.raceOn || null)).join('\n'),
    timeZone: i.timeZone ?? ownZone(),
    strava: { swim: routeLink(i.strava?.swim), bike: routeLink(i.strava?.bike), run: routeLink(i.strava?.run) },
  }
}

/** The race week lines that don't start with a day, so they'd be lost. */
const unreadSchedule = (d: Draft): string[] =>
  d.schedule
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !readScheduleLine(l, d.raceOn || null))

function infoFrom(d: Draft, units: UnitSystem): RaceInfo {
  const t = (s: string) => s.trim().slice(0, 120) || null
  const aid = d.aid
    .split(/[,\s]+/)
    .map(Number)
    .filter((k) => Number.isFinite(k) && k > 0)
    .map((k) => Math.round((units === 'imperial' ? k * 1.609344 : k) * 10) / 10)
  const tri = isTriathlon(d.kind)
  const weather = { highC: toC(d.high, units), lowC: toC(d.low, units), waterC: toC(d.water, units), wind: t(d.wind) }
  return {
    location: t(d.location),
    website: raceWebsite(d.website),
    startTime: /^\d{2}:\d{2}$/.test(d.start) ? d.start : null,
    timeZone: d.timeZone,
    swim: tri ? { distanceM: toM(d.swimDist, units, true), venue: t(d.swimVenue), wetsuit: t(d.wetsuit) } : null,
    bike: {
      distanceM: toM(d.bikeDist, units),
      terrain: t(d.bikeTerrain),
      aidStationsKm: aid,
      cutoff: t(d.bikeCutoff),
      startElevM: toElevM(d.bikeStart, units),
      finishElevM: toElevM(d.bikeFinish, units),
      gainM: toElevM(d.bikeGain, units),
    },
    run: tri
      ? {
          distanceM: toM(d.runDist, units),
          terrain: t(d.runTerrain),
          cutoff: t(d.runCutoff),
          startElevM: toElevM(d.runStart, units),
          finishElevM: toElevM(d.runFinish, units),
          gainM: toElevM(d.runGain, units),
        }
      : null,
    weather: Object.values(weather).some((v) => v !== null) ? weather : null,
    notes: d.notes
      .split('\n')
      .map((n) => n.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 8),
    schedule: d.schedule
      .split('\n')
      .map((l) => readScheduleLine(l, d.raceOn || null))
      .filter((e): e is { on: string; text: string } => e !== null)
      .sort((a, b) => a.on.localeCompare(b.on))
      .slice(0, MAX_SCHEDULE),
    // only a triathlon has a swim and a run
    strava: readStravaRoutes({ swim: tri ? d.strava.swim : null, bike: d.strava.bike, run: tri ? d.strava.run : null }),
  }
}

type Leg = 'swim' | 'bike' | 'run'
const LEG_LABEL: Record<Leg, string> = { swim: 'Swim', bike: 'Bike', run: 'Run' }
interface Picked {
  course: SharedCourse | null
  distanceM?: number
  climbM?: number
}

/** A course file from the race, read here, with the Strava route it was exported from; throws with a reason. */
async function courseFromFile(file: File): Promise<{ course: SharedCourse; distanceM: number; climbM: number; strava: string | null }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const route = routeFromFile(bytes, { fileName: file.name })
  const course = shareCourse(route.name, route.points)
  if (jsonbBytes(course as unknown as Record<string, unknown>) > COURSE_DB_BYTES) throw new Error('That course is too long to share.')
  return { course, distanceM: route.distanceM, climbM: route.elevationGainM, strava: stravaRouteInFile(new TextDecoder().decode(bytes)) }
}

export function RaceSetup({ crewId, race, open, onOpenChange, onSaved }: { crewId: string; race: CrewRace | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const units = useSettings((s) => s.units)
  const [d, setD] = useState<Draft>(() => draftFrom(race, units))
  const [page, setPage] = useState('')
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // each leg's course as picked here (undefined: left as it is, a null course: taken off)
  const [picked, setPicked] = useState<Partial<Record<Leg, Picked>>>({})
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const tri = isTriathlon(d.kind)
  const legs: readonly Leg[] = tri ? ['swim', 'bike', 'run'] : ['bike']
  // once it has started, its day, start, kind and courses stay as they are: bets and results stand on them
  const [opened] = useState(() => Date.now())
  const started = !!race && opened >= race.startsAt
  // the zone picked by hand stays; otherwise the course's first point suggests one
  const [zoneTouched, setZoneTouched] = useState(!!race?.info.timeZone)

  const read = async (text: string) => {
    setReading(true)
    setMsg(null)
    try {
      const r = await readRaceFacts(text)
      const next = draftFrom({ name: d.name || r.name || '', raceOn: d.raceOn || r.raceOn || '', kind: r.kind ?? d.kind, bunch: d.bunch, info: r.info, startsAt: null }, units)
      // the AI never says a time zone: the one chosen here stays
      // the AI never says a time zone, and keeps a website typed here when the page gives none
      // nor the courses' Strava routes, which come with the course files
      setD({ ...next, start: r.info.startTime ?? d.start, timeZone: d.timeZone, website: next.website || d.website, strava: d.strava })
      setMsg('Read. Check the facts below before you save.')
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setReading(false)
    }
  }

  const pickCourse = async (file: File | undefined, which: Leg) => {
    if (!file) return
    setMsg(null)
    try {
      const c = await courseFromFile(file)
      setPicked((p) => ({ ...p, [which]: c }))
      // a file exported from Strava names its route: Strava's card comes with it (a file from elsewhere leaves a link
      // given here as it is)
      const route = c.strava
      if (route) setD((x) => ({ ...x, strava: { ...x.strava, [which]: stravaRouteLink(route) } }))
      const first = coursePoints(c.course)[0]
      if (!zoneTouched && first) set({ timeZone: raceZone(ownZone(), first, d.raceOn || new Date().toISOString().slice(0, 10)) })
    } catch (e) {
      setMsg(errorText(e))
    }
  }

  const save = async () => {
    setMsg(null)
    const info = infoFrom(d, units)
    if (!d.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(d.raceOn)) return setMsg('The race needs a name and a day.')
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    if ((!race || d.raceOn !== race.raceOn) && d.raceOn < yesterday) return setMsg('The race day has to be today or later.')
    if (d.website.trim() && !raceWebsite(d.website)) return setMsg('The race website needs to be an https address, like ironman.com/races/im703-dallas.')
    const badLink = legs.find((l) => d.strava[l].trim() && !stravaRouteId(d.strava[l]))
    if (badLink) return setMsg(`The ${LEG_LABEL[badLink].toLowerCase()} course’s Strava link needs to be a route’s, like strava.com/routes/3381380222793146826.`)
    if (unreadSchedule(d).length) return setMsg(`Start each race week line with its day, like “Thu: Packet pickup, 12 to 6 pm”: ${unreadSchedule(d)[0]}`)
    if (hasBlockedWords(d.name) || infoHasBlockedWords(info)) return setMsg('Community doesn’t allow one of the words in that. Change it and try again.')
    // the start is a wall-clock time where the race is, whatever zone this device is in
    const startsAt = zonedStart(d.raceOn, /^\d{2}:\d{2}$/.test(d.start) ? d.start : '00:00', d.timeZone)
    const patch: CrewRacePatch = started ? { name: d.name.trim(), info } : { name: d.name.trim(), raceOn: d.raceOn, startsAt, kind: d.kind, bunch: !tri && d.bunch, info }
    if (!started) {
      if (picked.swim !== undefined) patch.swimCourse = picked.swim.course
      if (picked.bike !== undefined) patch.bikeCourse = picked.bike.course
      if (picked.run !== undefined) patch.runCourse = picked.run.course
    }
    setBusy(true)
    try {
      await community.setCrewRace(crewId, patch)
      onSaved()
      onOpenChange(false)
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const had = (which: Leg) => (which === 'swim' ? race?.swimCourse : which === 'bike' ? race?.bikeCourse : race?.runCourse) ?? null
  const courseLine = (which: Leg) => {
    const c = picked[which]
    if (c === undefined) return had(which) ? `${had(which)!.name}: set` : 'None yet'
    if (!c.course) return 'Taken off'
    const dist = `${formatLongDistance(c.distanceM ?? 0, units)} ${distanceUnit(units)}`
    return which === 'swim' ? `${c.course.name}: ${swimDistance(c.distanceM ?? 0, units === 'imperial')}` : `${c.course.name}: ${dist}, ${formatElevation(c.climbM ?? 0, units)} up`
  }
  const du = units === 'imperial' ? 'mi' : 'km'
  const tu = tempUnit(units)
  const eu = elevationUnit(units)

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={race ? 'Change the crew’s race' : 'Set the crew’s race'}
      description="Everyone in the crew sees it, and can join it."
      className="max-w-2xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {msg && (
            <span className="mr-auto text-sm text-ink-dim" role="status">
              {msg}
            </span>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()} data-testid="race-save">
            Save the race
          </Button>
        </div>
      }
    >
      <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
        <div className="space-y-2 rounded-2xl border border-line p-3">
          <div className="text-sm font-semibold">Read it from the race’s page</div>
          <p className="text-xs text-ink-dim">Copy the race page (select all, copy) and paste it here, or choose the athlete guide. Your AI pulls out the facts; only the facts are kept.</p>
          <textarea
            value={page}
            onChange={(e) => setPage(e.target.value)}
            rows={3}
            className="w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm"
            placeholder="Paste the race’s page"
            aria-label="The race’s page"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={reading || page.trim().length < 40} onClick={() => void read(page)}>
              <Sparkles className="size-3.5" /> {reading ? 'Reading…' : 'Read it'}
            </Button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-sm hover:bg-panel-2">
              <FileUp className="size-3.5" /> Athlete guide
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void textOfFile(f).then(read, (err: unknown) => setMsg(errorText(err)))
                }}
              />
            </label>
          </div>
        </div>

        {started && <p className="rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-ink-dim">The race has started, so its day, start, kind and courses stay as they are. Its name and facts can still change.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Name">
            <Input value={d.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} data-testid="race-name" />
          </F>
          <F label="Kind of race">
            <Select value={d.kind} disabled={started} onChange={(e) => set({ kind: e.target.value as RaceKind })}>
              {RACE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {RACE_KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </F>
          <F label="Race day">
            <Input type="date" value={d.raceOn} disabled={started} onChange={(e) => set({ raceOn: e.target.value })} data-testid="race-day" />
          </F>
          <F label="Start" hint={`On ${zonePlace(d.timeZone)} time${bookShown() ? '; betting closes then' : ''}`}>
            <Input type="time" value={d.start} disabled={started} onChange={(e) => set({ start: e.target.value })} />
          </F>
          <F label="Time zone" hint={startHere(d) ?? 'Where the race is, and your own zone too'}>
            <Select value={d.timeZone} disabled={started} onChange={(e) => (setZoneTouched(true), set({ timeZone: e.target.value }))} data-testid="race-zone">
              {[...new Set([d.timeZone, ...pickableZones(allZones())])].map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </Select>
          </F>
          <F label="Where">
            <Input value={d.location} onChange={(e) => set({ location: e.target.value })} />
          </F>
          <F label="Race website" hint={d.website.trim() && !raceWebsite(d.website) ? 'An https address, like ironman.com/races/im703-dallas' : 'The poster links to it'}>
            <Input inputMode="url" value={d.website} placeholder="https://" onChange={(e) => set({ website: e.target.value })} data-testid="race-website" />
          </F>
          {!tri && (
            <F label="Ridden in a bunch" hint="Drafting makes everyone faster">
              <Switch checked={d.bunch} disabled={started} onChange={(v) => set({ bunch: v })} />
            </F>
          )}
        </div>

        {tri && (
          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="eyebrow mb-1">Swim</legend>
            <F label="Water">
              <Input value={d.swimVenue} placeholder="Lake" onChange={(e) => set({ swimVenue: e.target.value })} />
            </F>
            <F label={`Distance (${units === 'imperial' ? 'yd' : 'm'})`}>
              <Input inputMode="decimal" value={d.swimDist} onChange={(e) => set({ swimDist: e.target.value })} />
            </F>
            <F label="Wetsuit">
              <Input value={d.wetsuit} onChange={(e) => set({ wetsuit: e.target.value })} />
            </F>
          </fieldset>
        )}

        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="eyebrow mb-1">Bike</legend>
          <F label="Terrain">
            <Input value={d.bikeTerrain} placeholder="Rolling" onChange={(e) => set({ bikeTerrain: e.target.value })} />
          </F>
          <F label={`Distance (${du})`}>
            <Input inputMode="decimal" value={d.bikeDist} onChange={(e) => set({ bikeDist: e.target.value })} />
          </F>
          <F label="Cutoff">
            <Input value={d.bikeCutoff} onChange={(e) => set({ bikeCutoff: e.target.value })} />
          </F>
          <F label={`Aid stations (${du} from the start)`} className="sm:col-span-3">
            <Input value={d.aid} placeholder="25, 50, 75" onChange={(e) => set({ aid: e.target.value })} />
          </F>
          <F label={`Start elevation (${eu})`}>
            <Input inputMode="text" value={d.bikeStart} onChange={(e) => set({ bikeStart: e.target.value })} />
          </F>
          <F label={`Finish elevation (${eu})`}>
            <Input inputMode="text" value={d.bikeFinish} onChange={(e) => set({ bikeFinish: e.target.value })} />
          </F>
          <F label={`Elevation gain (${eu})`}>
            <Input inputMode="decimal" value={d.bikeGain} onChange={(e) => set({ bikeGain: e.target.value })} />
          </F>
        </fieldset>

        {tri && (
          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="eyebrow mb-1">Run</legend>
            <F label="Terrain">
              <Input value={d.runTerrain} placeholder="Rolling" onChange={(e) => set({ runTerrain: e.target.value })} />
            </F>
            <F label={`Distance (${du})`}>
              <Input inputMode="decimal" value={d.runDist} onChange={(e) => set({ runDist: e.target.value })} />
            </F>
            <F label="Cutoff">
              <Input value={d.runCutoff} onChange={(e) => set({ runCutoff: e.target.value })} />
            </F>
            <F label={`Start elevation (${eu})`}>
              <Input inputMode="text" value={d.runStart} onChange={(e) => set({ runStart: e.target.value })} />
            </F>
            <F label={`Finish elevation (${eu})`}>
              <Input inputMode="text" value={d.runFinish} onChange={(e) => set({ runFinish: e.target.value })} />
            </F>
            <F label={`Elevation gain (${eu})`}>
              <Input inputMode="decimal" value={d.runGain} onChange={(e) => set({ runGain: e.target.value })} />
            </F>
          </fieldset>
        )}

        <fieldset className="grid gap-3 sm:grid-cols-4">
          <legend className="eyebrow mb-1">Weather</legend>
          <F label={`High (${tu})`}>
            <Input inputMode="decimal" value={d.high} onChange={(e) => set({ high: e.target.value })} />
          </F>
          <F label={`Low (${tu})`}>
            <Input inputMode="decimal" value={d.low} onChange={(e) => set({ low: e.target.value })} />
          </F>
          {tri && (
            <F label={`Water (${tu})`}>
              <Input inputMode="decimal" value={d.water} onChange={(e) => set({ water: e.target.value })} />
            </F>
          )}
          <F label="Wind">
            <Input value={d.wind} onChange={(e) => set({ wind: e.target.value })} />
          </F>
        </fieldset>

        <F label="Worth knowing" hint="A line each: transitions, special needs bags, the big climbs">
          <textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} className="w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm" />
        </F>

        <F label="Race week" hint="A line each, starting with the day: “Thu: Packet pickup, 12 to 6 pm”, “Race day: Transition opens 5:15 am”">
          <textarea value={d.schedule} onChange={(e) => set({ schedule: e.target.value })} rows={4} className="w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm" data-testid="race-setup-schedule" />
        </F>

        <div className="space-y-2 rounded-2xl border border-line p-3">
          <div className="text-sm font-semibold">Courses</div>
          <p className="text-xs text-ink-dim">
            Use the race’s own course files (GPX or TCX), never a ride of yours: the crew sees the map. On Strava, open the race’s route and choose Export GPX (or the ⋯ menu on an activity of the course), then choose the file here. A swim course
            has no heights; that’s fine. A file exported from a Strava route brings that route’s Strava card with it; for a file from somewhere else, paste the route’s Strava link under it.
          </p>
          {started && <p className="text-xs text-ink-dim">The race has started, so its day, start, kind and courses stay as they are.</p>}
          {legs.map((which) => (
            <div key={which} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-10 font-semibold">{LEG_LABEL[which]}</span>
                <span className="min-w-0 flex-1 truncate text-ink-dim">{courseLine(which)}</span>
                {!started && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 py-1 hover:bg-panel-2">
                  <FileUp className="size-3.5" /> Choose a file
                  <input
                    type="file"
                    accept=".gpx,.tcx"
                    className="sr-only"
                    data-testid={`race-${which}-course`}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      void pickCourse(f, which)
                    }}
                  />
                </label>
                )}
                {!started && (picked[which] === undefined ? had(which) : picked[which]!.course) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPicked((p) => ({ ...p, [which]: { course: null } }))
                      setD((x) => ({ ...x, strava: { ...x.strava, [which]: '' } }))
                    }}
                  >
                    Take off
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2 pl-12">
                <Input
                  inputMode="url"
                  value={d.strava[which]}
                  placeholder="Its Strava route link, for Strava’s card (optional)"
                  aria-label={`The ${LEG_LABEL[which].toLowerCase()} course on Strava`}
                  className="h-8 text-xs"
                  onChange={(e) => setD((x) => ({ ...x, strava: { ...x.strava, [which]: e.target.value } }))}
                  data-testid={`race-${which}-strava`}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  )
}
