// A Garmin activity's History page (December 2026): everything Garmin sent of it, like a CrankHog ride's page. The
// numbers come off its row; the charts, the route, the laps, the lengths and Garmin's own zones from the two files
// CrankHog's server keeps in the rider's own storage, read when the page opens (plan/garmin-detail.ts). The map is
// the rider's own and follows the Real map rules for their own routes (`realMapAllowed`): the real map only under
// All, an outline drawn here otherwise. Garmin's brand rules: "Garmin [device]" under the title. A friend sees the same
// view of the copy the rider shared (features/community/FriendGarminPage.tsx, core/community/garmin-share.ts): the
// route only ever as an outline drawn on their own device, the time in zones in the rider's zones.
import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import type uPlot from 'uplot'
import { ArrowLeft } from 'lucide-react'
import { HR_ZONE_COUNT, hrZoneOf } from '@core/metrics/hr-zones5'
import { hrZonesSubtitle } from '@core/ride/hr-zones'
import { buildRoute } from '@core/routes/route'
import { sportLabel } from '@core/fit/sport'
import { garminCredit } from '@core/sport/garmin-activity'
import { chartRows, hrHistZones, lapsFromStreams, readHrHist, trackOf, type GarminFitDetail, type GarminStreams } from '@core/sport/garmin-detail'
import { cadenceOf, garminTiles, lapDistance, paceText, runCadenceFactor, strokeWords } from '@core/sport/garmin-view'
import { activityGroup, type SportGroup } from '@core/sport/group'
import { displayElevation, displayTempC, elevationUnit, speedUnit, tempUnit } from '@core/units'
import { axis, line } from '../../charts/style'
import { UPlot } from '../../charts/UPlot'
import { quietly } from '../../app/stale-build'
import { hrZonesNow } from '../../db/athlete-repo'
import { db, type OtherActivity } from '../../db/db'
import { loadGarminDetail, type GarminDetail } from '../../plan/garmin-detail'
import { FuelLogCard } from '../fuel/FuelLogCard'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { FailsQuietly } from '../../ui/FailsQuietly'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { formatDateTime, formatDuration } from '../../ui/format'
import { HR_ZONE_LABELS, hrZoneVar } from '../../ui/zones'
import { RouteOutline } from '../routes/RouteOutline'
import { realMapAllowed } from '../ride/ride-views'

const CourseMap = lazy(() => quietly(() => import('../community/crew/CourseMap')).then((m) => ({ default: m.CourseMap })))

/** The course id a Garmin activity's track is judged by: one of the rider's own routes, which can start at their door. */
const trackCourseId = (activityId: string) => `route:garmin-${activityId}`

const SYNC_KEY = 'garmin-activity'

export function GarminActivityPage() {
  const { activityId } = useParams({ from: '/history/activity/$activityId' })
  // Dexie resolves a missing row as undefined, which useLiveQuery also means "loading": map it to null
  const a = useLiveQuery(() => db().activities.get(activityId).then((x) => x ?? null), [activityId])
  const [detail, setDetail] = useState<GarminDetail | null>(null)
  const filesKey = JSON.stringify(a?.garmin?.files ?? null)
  useEffect(() => {
    if (!a) return
    let live = true
    void loadGarminDetail(a).then((d) => live && setDetail(d))
    return () => {
      live = false
    }
    // the files say when there's something new to read
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.id, filesKey])

  if (a === undefined) return <div className="p-10 text-ink-faint">Loading…</div>
  if (a === null) return <div className="p-10 text-ink-faint">Activity not found.</div>
  return <ActivityView a={a} detail={detail} />
}

/** A friend looking at a rider's shared copy, rather than the rider at their own. */
export interface FriendView {
  /** The rider's name. */
  name: string
  /** Where the rider's five heart-rate zones start, as shared (null without heart rate). */
  zones: number[] | null
  /** Metres of the track the rider left off at each end. */
  hidden: number | null
  /** Back to where the friend came from. */
  back: React.ReactNode
  /** The menu to report or block, by the back button. */
  menu?: React.ReactNode
}

export function ActivityView({ a, detail, friend }: { a: OtherActivity; detail: GarminDetail | null; friend?: FriendView }) {
  const units = useSettings((s) => s.units)
  const speed = useSettings((s) => s.speedUnit)
  const group = activityGroup(a)
  const session = detail?.fit?.sessions[0] ?? null
  const tiles = garminTiles(
    { group, movingS: a.movingS, elapsedS: a.elapsedS ?? null, distanceM: a.distanceM, avgHr: a.avgHr, maxHr: a.maxHr, avgW: a.avgW ?? null, npW: a.npW ?? null, climbM: a.climbM ?? null, trainingEffect: a.trainingEffect ?? (session?.te ? { aerobic: session.te, anaerobic: session.teAn } : null), garminLoad: a.garminLoad ?? session?.garminLoad ?? null, extras: a.garmin ?? {}, session },
    units,
    speed,
  )
  const credit = a.source === 'garmin' ? garminCredit(a.device) : a.device
  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-12" data-testid="garmin-activity">
      <PageHeader
        title={friend ? sportLabel(a.sport, a.subSport) : (a.label ?? a.name)}
        // Garmin's brand rules: its data credited "Garmin [device model]" right under the title
        subtitle={[friend ? friend.name : sportLabel(a.sport, a.subSport), formatDateTime(a.startedAt), credit].filter(Boolean).join(' · ')}
        actions={
          friend ? (
            <div className="flex items-center gap-1">
              {friend.back}
              {friend.menu}
            </div>
          ) : (
            <Button asChild size="sm" variant="ghost">
              <Link to="/calendar">
                <ArrowLeft className="size-3.5" /> Calendar
              </Link>
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6" data-testid="garmin-tiles">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-xl border border-line bg-panel px-4 py-3">
            <div className="text-[11px] text-ink-faint">{label}</div>
            <div className="mt-0.5 font-display text-xl font-semibold">{value}</div>
            {sub && <div className="tabular text-[11px] text-ink-dim">{sub}</div>}
          </div>
        ))}
      </div>
      {!friend && <FuelLogCard session={a} />}
      {!friend && detail === null && a.garmin?.files && <p className="mt-4 text-sm text-ink-faint">Reading the rest from your account…</p>}
      {!friend && detail?.problem && (
        <p className="mt-4 text-sm text-ink-dim" data-testid="garmin-detail-problem">
          {detail.problem === 'offline' ? 'The charts and map come from your account: they’ll show once you’re online.' : 'The charts and map couldn’t be read just now. Try again later.'}
        </p>
      )}
      {!friend && a.source === 'garmin' && !a.garmin?.files && <p className="mt-4 text-sm text-ink-faint">Garmin sent this one without its second-by-second detail, so there are no charts or map. Activities from before CrankHog read them in full have only their summary.</p>}
      {detail?.streams && hasCharts(detail.streams) && <ActivityCharts g={detail.streams} fit={detail.fit} a={a} group={group} />}
      {detail?.streams && <ActivityMap g={detail.streams} a={a} friend={friend} />}
      {friend && !detail?.streams?.lat && friend.hidden !== null && (
        <p className="mt-4 text-sm text-ink-faint" data-testid="garmin-route-hidden">
          {friend.name} hides where they start and finish, and this route is too short to show without them.
        </p>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ActivityLaps a={a} group={group} streams={detail?.streams ?? null} fit={detail?.fit ?? null} />
        <ActivityZones a={a} fit={detail?.fit ?? null} friend={friend} />
      </div>
      {detail?.fit && detail.fit.lengths.length > 0 && <SwimLengths fit={detail.fit} units={units} />}
    </div>
  )
}

/** Whether the samples hold anything to chart (a friend may share the route without the charts). */
const hasCharts = (g: GarminStreams) => !!(g.hr || g.power || g.speed || g.bikeCadence || g.runCadence || g.swimCadence || g.elevation || g.temperature)

/** Stacked charts, one metric each, sharing a crosshair, over the time from the start (gaps where the watch paused). */
function ActivityCharts({ g, fit, a, group }: { g: GarminStreams; fit: GarminFitDetail | null; a: OtherActivity; group: SportGroup }) {
  const units = useSettings((s) => s.units)
  const speed = useSettings((s) => s.speedUnit)
  const k = runCadenceFactor(a.garmin ?? {}, a.movingS, group)
  const rows = useMemo(() => {
    const cadence = group === 'ride' ? g.bikeCadence : group === 'swim' ? g.swimCadence : g.runCadence ? g.runCadence.map((v) => v * k) : g.bikeCadence
    // a run or swim reads its pace, slower down the axis; anything else its speed
    const pace = (v: number) => (v > 0.3 ? (group === 'swim' ? (units === 'imperial' ? 91.44 : 100) / v : (units === 'imperial' ? 1609.344 : 1000) / v) : Number.NaN)
    const speeds = g.speed ? (group === 'run' || group === 'swim' ? g.speed.map(pace) : g.speed.map((v) => (speed === 'mph' || (speed !== 'kmh' && units === 'imperial') ? v * 2.236936 : v * 3.6))) : null
    return chartRows(g.t, {
      hr: g.hr,
      speed: speeds,
      power: g.power,
      cadence,
      elevation: g.elevation ? g.elevation.map((v) => displayElevation(v, units)) : null,
      temperature: g.temperature ? g.temperature.map((v) => displayTempC(v, units)) : null,
    })
  }, [g, group, k, units, speed])
  const dyn = useMemo(() => {
    const d = fit?.dynamics
    if (!d) return null
    return chartRows(
      Array.from(d.t, (t) => t - g.start),
      { gct: d.gct, vo: d.vo ? d.vo.map((v) => v / 10) : null },
    )
  }, [fit, g.start])
  const paceLabel = group === 'swim' ? `min/100 ${units === 'imperial' ? 'yd' : 'm'}` : group === 'run' ? `min/${units === 'imperial' ? 'mi' : 'km'}` : speedUnit(speed)
  const panels = [
    { key: 'hr', label: 'Heart rate', unit: 'bpm', colorVar: '--color-hr', x: rows.x, values: rows.cols.hr },
    { key: 'speed', label: group === 'run' || group === 'swim' ? 'Pace' : 'Speed', unit: paceLabel, colorVar: '--color-speed', x: rows.x, values: rows.cols.speed, pace: group === 'run' || group === 'swim' },
    { key: 'power', label: 'Power', unit: 'W', colorVar: '--color-power', x: rows.x, values: rows.cols.power },
    { key: 'cadence', label: 'Cadence', unit: cadenceOf(a.garmin ?? {}, a.movingS, group)?.unit ?? (group === 'ride' ? 'rpm' : 'spm'), colorVar: '--color-cadence', x: rows.x, values: rows.cols.cadence },
    { key: 'elevation', label: 'Elevation', unit: elevationUnit(units), colorVar: '--color-ink-faint', x: rows.x, values: rows.cols.elevation, wash: true },
    { key: 'temperature', label: 'Temperature', unit: tempUnit(units), colorVar: '--color-wbal', x: rows.x, values: rows.cols.temperature },
    ...(dyn
      ? [
          // the brand's series colours, one metric a chart
          { key: 'gct', label: 'Ground contact', unit: 'ms', colorVar: '--color-cadence', x: dyn.x, values: dyn.cols.gct },
          { key: 'vo', label: 'Vertical oscillation', unit: 'cm', colorVar: '--color-speed', x: dyn.x, values: dyn.cols.vo },
        ]
      : []),
  ].filter((p) => p.values && p.values.some((v) => v !== null))
  const end = g.t[g.length - 1] ?? 0
  if (panels.length === 0) return null
  return (
    <Card className="mt-4">
      <CardHeader title="The activity" subtitle="Point at or tap a moment to read every metric there." />
      <CardBody className="space-y-1" data-testid="garmin-charts">
        {panels.map((p, i) => (
          <div key={p.key}>
            <div className="flex items-center gap-2 pl-12 text-xs text-ink-dim">
              <span className="h-0.5 w-4 rounded" style={{ background: `var(${p.colorVar})` }} />
              {p.label} <span className="text-ink-faint">({p.unit})</span>
            </div>
            <UPlot
              ariaLabel={`${p.label} over the activity`}
              optsKey={`${p.key}-${a.id}-${units}-${speed}`}
              data={[p.x, p.values!] as uPlot.AlignedData}
              height={i === 0 ? 150 : 110}
              options={() => ({
                scales: { x: { time: false, range: [0, end] }, ...(p.pace ? { y: { dir: -1 as const } } : {}) },
                axes: [
                  axis({ show: i === panels.length - 1, values: (_u, vals) => vals.map((v) => formatDuration(v)) }),
                  axis({ size: 48, ...(p.pace ? { values: (_u: uPlot, vals: number[]) => vals.map((v) => paceClock(v)) } : {}) }),
                ],
                series: [{ label: 'Time', value: (_u, v) => (v == null ? '' : formatDuration(v)) }, line(p.label, p.colorVar, { wash: p.wash, ...(p.pace ? { value: (_u: uPlot, v: number | null) => (v == null ? '' : paceClock(v)) } : {}) })],
                legend: { show: true, live: true },
                cursor: { sync: { key: SYNC_KEY }, points: { size: 8 } },
              })}
            />
          </div>
        ))}
      </CardBody>
    </Card>
  )
}

const paceClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/**
 * The route: the real map under the Real map rules for the rider's own routes, an outline drawn here otherwise. A
 * friend's is only ever the outline, so no map service learns where they ride.
 */
function ActivityMap({ g, a, friend }: { g: GarminStreams; a: OtherActivity; friend?: FriendView }) {
  const realMap = useSettings((s) => s.journeys.realMap)
  const [failed, setFailed] = useState(false)
  const route = useMemo(() => {
    const track = trackOf(g)
    if (!track) return null
    let dist = 0
    const points = track.map((p, i) => {
      if (i > 0) dist += haversine(track[i - 1]!, p)
      return { lat: p.lat, lon: p.lon, ele: p.ele, distM: dist, t: p.t * 1000 }
    })
    try {
      return buildRoute(points, { id: trackCourseId(a.garminId ?? a.id), name: a.label ?? a.name, source: 'fit' })
    } catch {
      return null
    }
  }, [g, a.garminId, a.id, a.label, a.name])
  if (!route) return null
  const real = !friend && !failed && realMapAllowed(realMap, route.id)
  const subtitle = friend
    ? `Drawn here, with no map service told where it is.${friend.hidden ? ` ${friend.name} leaves off the first and last ${friend.hidden} m.` : ''}`
    : real
      ? undefined
      : 'Drawn here, with no map service told where it is. Set Settings → Journeys → Real map to For my imported routes too to see it on the map.'
  return (
    <Card className="mt-4">
      <CardHeader title="The route" subtitle={subtitle} />
      <CardBody data-testid="garmin-map">
        {real ? (
          <FailsQuietly onFail={() => setFailed(true)}>
            <Suspense fallback={<div className="h-[340px] rounded-2xl border border-line" />}>
              <CourseMap key={route.id} route={route} onFail={() => setFailed(true)} />
            </Suspense>
          </FailsQuietly>
        ) : (
          <RouteOutline route={route} height={300} title={`${route.name}: the route`} testId="garmin-outline" />
        )}
      </CardBody>
    </Card>
  )
}

function haversine(p: { lat: number; lon: number }, q: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180
  const dLat = r(q.lat - p.lat)
  const dLon = r(q.lon - p.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(p.lat)) * Math.cos(r(q.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Each lap: the FIT file's in full when it's been read, else worked out from the samples. */
function ActivityLaps({ a, group, streams, fit }: { a: OtherActivity; group: SportGroup; streams: GarminStreams | null; fit: GarminFitDetail | null }) {
  const units = useSettings((s) => s.units)
  const speed = useSettings((s) => s.speedUnit)
  const k = runCadenceFactor(a.garmin ?? {}, a.movingS, group)
  const rows = useMemo(() => {
    if (fit && fit.laps.length > 0)
      return fit.laps.map((l) => ({ time: l.timerS ?? l.elapsedS ?? 0, dist: l.distM, spd: l.avgSpd ?? (l.distM && (l.movingS ?? l.timerS) ? l.distM / (l.movingS ?? l.timerS)! : null), hr: l.avgHr, w: l.avgW, cad: l.avgCad === null ? null : group === 'run' ? l.avgCad * 2 : l.avgCad, up: l.upM, kind: l.kind }))
    // never from a route a friend shares without its charts: its points are numbered, not timed
    if (streams && hasCharts(streams)) return lapsFromStreams(streams).map((l) => ({ time: l.movingS ?? l.elapsedS, dist: l.distM, spd: l.avgSpd, hr: l.avgHr, w: l.avgW, cad: l.avgCad === null ? null : l.avgCad * (group === 'run' ? k : 1), up: l.upM, kind: null }))
    return []
  }, [fit, streams, group, k])
  if (rows.length === 0) return null
  const hasW = rows.some((r) => r.w !== null)
  const hasCad = rows.some((r) => r.cad !== null)
  return (
    <Card>
      <CardHeader title="Laps" subtitle={fit && fit.laps.length > 0 ? undefined : 'Worked out from the samples'} />
      <CardBody>
        <table className="w-full text-sm" data-testid="garmin-laps">
          <thead className="text-left eyebrow text-ink-faint">
            <tr>
              <th className="pb-2">#</th>
              <th className="pb-2">Time</th>
              <th className="pb-2 text-right">Distance</th>
              <th className="pb-2 text-right">{group === 'ride' || group === 'other' ? 'Speed' : 'Pace'}</th>
              <th className="pb-2 text-right">HR</th>
              {hasW && <th className="pb-2 text-right">W</th>}
              {hasCad && <th className="pb-2 text-right">Cad</th>}
            </tr>
          </thead>
          <tbody className="tabular">
            {rows.map((r, i) => (
              <tr key={i} className={`border-t border-line/60 ${r.kind === 'rest' ? 'text-ink-faint' : ''}`}>
                <td className="py-1.5">{i + 1}</td>
                <td className="py-1.5">{formatDuration(r.time)}</td>
                <td className="py-1.5 text-right">{lapDistance(r.dist, group, units)}</td>
                <td className="py-1.5 text-right">{paceText(r.spd, group, units, speed)?.replace(/ \/.*$/, '') ?? '—'}</td>
                <td className="py-1.5 text-right">{r.hr ?? '—'}</td>
                {hasW && <td className="py-1.5 text-right">{r.w ?? '—'}</td>}
                {hasCad && <td className="py-1.5 text-right">{r.cad === null ? '—' : Math.round(r.cad)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}

/**
 * Time in heart-rate zones, to the second: the rider's zones now, the app's one model (Garmin's five,
 * core/metrics/hr-zones5.ts, from the best source there is, a max of their own overruling their Garmin's:
 * db/hr-zones.ts), from the seconds at each heart rate; and Garmin's own zones as the watch counted them.
 */
function ActivityZones({ a, fit, friend }: { a: OtherActivity; fit: GarminFitDetail | null; friend?: FriendView }) {
  // the rider's zones now, the app's one model; a bad synced record leaves our count off and Garmin's on, never the page
  const mine = useLiveQuery(() => (friend ? null : hrZonesNow().catch(() => null)), [!!friend])
  // a friend's activity in the rider's own zones, as they shared them, never the viewer's
  const zones = friend ? null : mine
  const hist = readHrHist(a.garmin?.hrHist)
  const garmin = fit?.zones.find((z) => z.hrS && z.hrS.some((x) => x > 0)) ?? null
  const [view, setView] = useState<'ours' | 'garmin'>('ours')
  const bottoms: readonly number[] | null = friend ? friend.zones : (zones?.bottoms ?? null)
  const seconds = hist && bottoms ? hrHistZones(hist, (bpm) => hrZoneOf(bpm, bottoms), HR_ZONE_COUNT) : null
  const ours = seconds && bottoms ? seconds.map((s, i) => ({ label: `Z${i + 1}`, title: HR_ZONE_LABELS[i] ?? `Zone ${i + 1}`, range: bottomsRange(bottoms, i), s })) : null
  const theirs = garmin?.hrS
    ? garmin.hrS
        .map((s, i) => ({ label: i === 0 ? 'Under Z1' : `Z${i}`, title: i === 0 ? 'Under Zone 1' : `Zone ${i}`, range: garminRange(garmin.hrTop, i), s }))
        .filter((r, i) => i > 0 || r.s > 0)
    : null
  // the zones are still being read: wait for them rather than show Garmin's count first
  if (!friend && mine === undefined && hist) return null
  const shown = view === 'garmin' && theirs ? theirs : (ours ?? theirs)
  if (!shown) return null
  const total = shown.reduce((x, r) => x + r.s, 0) || 1
  const which = shown === theirs ? 'garmin' : 'ours'
  return (
    <Card>
      <CardHeader
        title="Time in heart-rate zones"
        subtitle={
          which === 'garmin' || !bottoms
            ? `As ${friend ? 'their' : 'your'} Garmin counted it, in its own zones`
            : friend
              ? `To the second, in ${friend.name}’s heart-rate zones`
              : zones
                ? `To the second · ${hrZonesSubtitle({ kind: 'now', source: zones.source, maxHr: zones.maxHr })}`
                : 'To the second, in your heart-rate zones'
        }
        actions={ours && theirs ? <Segmented ariaLabel="Zones" value={view} onChange={setView} options={[{ value: 'ours', label: friend ? 'Theirs' : 'Yours' }, { value: 'garmin', label: 'Garmin’s' }]} /> : undefined}
      />
      <CardBody className="space-y-2" data-testid="garmin-zones">
        {shown.map((r, i) => (
          <div key={r.label} className="flex items-center gap-3 text-sm">
            <div className="w-32 shrink-0 text-ink-dim" title={r.title}>
              {r.label} <span className="tabular text-[11px] text-ink-faint">{r.range}</span>
            </div>
            <div className="h-3 flex-1 rounded-full bg-panel-3">
              <div className="h-3 rounded-full" style={{ width: `${(r.s / total) * 100}%`, background: hrZoneVar(which === 'garmin' ? Math.max(0, i - (theirs && theirs[0]?.label === 'Under Z1' ? 1 : 0)) : i) }} />
            </div>
            <div className="tabular w-24 text-right">
              {formatDuration(r.s)} <span className="text-ink-faint">{Math.round((r.s / total) * 100)}%</span>
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  )
}

/** A zone's heart rates from where the five start: anything under Zone 2 is Zone 1 (hr-zones5.ts). */
const bottomsRange = (b: readonly number[], i: number) => (i === 0 ? `<${b[1]}` : i === b.length - 1 ? `${b[i]}+` : `${b[i]}–${(b[i + 1] ?? 0) - 1}`)
const garminRange = (tops: number[] | null, i: number) => {
  if (!tops) return ''
  const top = tops[i]
  const below = i > 0 ? tops[i - 1] : null
  if (top === undefined) return below ? `${below + 1}+` : ''
  return below === null || below === undefined ? `≤${top}` : `${below + 1}–${top}`
}

/** A pool swim's lengths: stroke, time, strokes and SWOLF (time plus strokes). */
function SwimLengths({ fit, units }: { fit: GarminFitDetail; units: 'metric' | 'imperial' }) {
  const pool = fit.sessions[0]?.poolM ?? null
  let n = 0
  return (
    <Card className="mt-4">
      <CardHeader title="Lengths" subtitle={pool ? `${units === 'imperial' && Math.abs(pool / 0.9144 - Math.round(pool / 0.9144)) < 0.05 ? `${Math.round(pool / 0.9144)} yd` : `${Math.round(pool)} m`} pool` : undefined} />
      <CardBody>
        <table className="w-full text-sm" data-testid="garmin-lengths">
          <thead className="text-left eyebrow text-ink-faint">
            <tr>
              <th className="pb-2">#</th>
              <th className="pb-2">Stroke</th>
              <th className="pb-2 text-right">Time</th>
              <th className="pb-2 text-right">Strokes</th>
              <th className="pb-2 text-right">SWOLF</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {fit.lengths.map((l, i) => {
              const time = l.timerS ?? l.elapsedS
              if (l.active) n++
              return (
                <tr key={i} className={`border-t border-line/60 ${l.active ? '' : 'text-ink-faint'}`}>
                  <td className="py-1.5">{l.active ? n : ''}</td>
                  <td className="py-1.5">{l.active ? strokeWords(l.stroke) || '—' : 'Rest'}</td>
                  <td className="py-1.5 text-right">{time === null ? '—' : time < 60 ? `${time.toFixed(1)} s` : formatDuration(time)}</td>
                  <td className="py-1.5 text-right">{l.active ? (l.strokes ?? '—') : ''}</td>
                  <td className="py-1.5 text-right">{l.active && time !== null && l.strokes !== null ? Math.round(time + l.strokes) : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}
