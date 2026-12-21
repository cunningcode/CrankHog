import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import type uPlot from 'uplot'
import { ArrowLeft, ExternalLink, FolderOpen, Trash2 } from 'lucide-react'
import { normalizeRide } from '@core/ride/normalize'
import type { HrZones } from '@core/metrics/hr-zones5'
import { hrZonesSubtitle, rideHrZones } from '@core/ride/hr-zones'
import { WPrimeBalance } from '@core/metrics'
import { kcalShown } from '@core/metrics/energy'
import { column, type RideStreams } from '@core/ride/streams'
import type { RideSummary } from '@core/ride/types'
import { axis, line } from '../../charts/style'
import { UPlot } from '../../charts/UPlot'
import { hrZonesNow } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { deleteRide, updateRide } from '../../db/rides-repo'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Dialog } from '../../ui/Dialog'
import { PageHeader } from '../../ui/PageHeader'
import { formatDateTime, formatDuration } from '../../ui/format'
import { displaySpeedKmh, distanceUnit, formatLongDistance, speedUnit } from '@core/units'
import { useSettings } from '../../stores/settings'
import { HR_ZONE_LABELS, POWER_ZONE_LABELS, hrZoneVar, zoneVar } from '../../ui/zones'
import { DebriefCard } from '../ai/DebriefCard'
import { isNative } from '../../platform/native'
import { FIT_STASH_KEEP_MS } from '../../platform/fit-stash'
import { appleMobileBrowser } from '../../platform/web-io'
import { phoneFilesPlace } from '../../platform/web-profiles'
import { RideLevelsCard } from '../progression/RideLevels'
import { RideWorkoutCard } from './RideWorkoutCard'
import { FuelLogCard } from '../fuel/FuelLogCard'
import { StravaSendButton, StravaSendNote } from './StravaSend'
import { useStravaSend } from './use-upload'
import { GARMIN_IMPORT_URL } from '@core/support/garmin-import'

const SYNC_KEY = 'ride-detail'

export function RideDetailPage() {
  const { rideId } = useParams({ from: '/history/$rideId' })
  // opened from a journey's page: back goes to the journey (no browser back button in a Home Screen app)
  const fromJourney = useSearch({ from: '/history/$rideId' }).journey
  // Dexie resolves a missing row as undefined, which useLiveQuery also means "loading": map it to null
  const ride = useLiveQuery(() => db().rides.get(rideId).then((r) => (r ? normalizeRide(r) : null)), [rideId])
  // a ride with no streams comes back null, not undefined, so the zones card knows loading from none
  const streams = useLiveQuery(() => db().rideStreams.get(rideId).then((x) => x ?? null), [rideId])
  // for an older ride with no max heart rate of its own, its time in zones by the rider's zones now
  const zonesNow = useLiveQuery(() => hrZonesNow(), [])
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const strava = useStravaSend(rideId, ride)
  const [openedAt] = useState(() => Date.now())

  if (ride === undefined) return <div className="p-10 text-ink-faint">Loading…</div>
  if (ride === null) return <div className="p-10 text-ink-faint">Ride not found.</div>
  // an iPhone browser keeps no download, only the FIT stash's copy for 30 days: past that there's no file to save or import
  const fitGone = appleMobileBrowser(navigator, isNative()) && openedAt - (ride.endedAt || ride.startedAt) > FIT_STASH_KEEP_MS

  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-12">
      <PageHeader
        title={ride.name}
        subtitle={`${formatDateTime(ride.startedAt)} · ${formatDuration(ride.movingS)} moving${ride.simulated ? ' · simulated' : ''}${ride.recovered ? ' · recovered after a crash' : ''}${ride.imported ? ` · imported${ride.imported.device ? ` from ${ride.imported.device}` : ''}` : ''}`}
        actions={
          <>
            <Button asChild size="sm" variant="ghost">
              {fromJourney ? (
                <Link to="/history/journey/$journeyId" params={{ journeyId: fromJourney }} data-testid="ride-back">
                  <ArrowLeft className="size-3.5" /> Journey
                </Link>
              ) : (
                <Link to="/history" data-testid="ride-back">
                  <ArrowLeft className="size-3.5" /> History
                </Link>
              )}
            </Button>
            {ride.fit?.path && !fitGone && (
              <Button size="sm" onClick={() => void bridge().invoke('files.reveal', { path: ride.fit!.path! })}>
                <FolderOpen className="size-3.5" /> FIT file
              </Button>
            )}
            <StravaSendButton control={strava} />
            {/* Garmin takes no uploads from apps: the rider imports the FIT file on Garmin Connect's page */}
            {ride.fit?.path && !ride.simulated && !ride.imported && !fitGone && (
              <Button size="sm" variant="ghost" onClick={() => void bridge().invoke('files.openUrl', { url: GARMIN_IMPORT_URL })}>
                <ExternalLink className="size-3.5" /> Garmin Connect import
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-3.5" />
            </Button>
          </>
        }
      />
      <StravaSendNote control={strava} />
      {ride.ftpTest && <FtpTestNote t={ride.ftpTest} />}
      <SummaryGrid r={ride} />
      {streams ? <Streams streams={streams} ride={ride} /> : <div className="py-10 text-center text-ink-faint">No stream data for this ride.</div>}
      {/* a workout ride's power and heart rate over the workout's blocks, as the ride screen drew them */}
      {streams && ride.workoutJson && <RideWorkoutCard ride={ride} streams={streams} now={zonesNow ?? null} />}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Laps r={ride} />
        <Zones r={ride} />
        {/* an older ride is counted again from its heart rate: wait for that rather than show its old count first */}
        {(ride.hrZonesFrom || (streams !== undefined && zonesNow !== undefined)) && <HrZonesCard r={ride} hr={streams?.hr} now={zonesNow ?? null} />}
      </div>
      <RideLevelsCard ride={ride} />
      <Notes r={ride} />
      {!ride.simulated && <FuelLogCard session={ride} />}
      <DebriefCard ride={ride} />
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this ride?"
        // the iPhone keeps ride files where About says, in the Files app (web-profiles.ts)
        description={isNative() ? `It will be removed from CrankHog. Its FIT file in ${phoneFilesPlace('Rides')} is kept.` : 'It will be removed from CrankHog. The FIT file in your export folder is kept.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void deleteRide(ride.id).then(() => navigate({ to: '/history' }))
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <div />
      </Dialog>
    </div>
  )
}

export function FtpTestNote({ t }: { t: NonNullable<RideSummary['ftpTest']> }) {
  return (
    <div className="mb-4 rounded-2xl border border-accent/40 bg-accent/5 px-5 py-3 text-sm" data-testid="ride-ftp-test">
      <span className="font-semibold">FTP test: {t.ftpW} W</span>
      <span className="text-ink-dim"> from a {t.basisW} W basis · {t.applied ? 'saved as your FTP' : 'not applied'}</span>
      {!t.valid && t.problems.length > 0 && <div className="mt-1 text-xs text-ink-dim">{t.problems.join(' ')}</div>}
    </div>
  )
}

export function SummaryGrid({ r }: { r: RideSummary }) {
  const units = useSettings((s) => s.units)
  const kcal = kcalShown(r.kj, r.avgPower !== null)
  // label, value, and a small line under the value
  const items: [string, string, string?][] = [
    ['Normalized Power', r.np === null ? '—' : `${r.np} W`],
    ['Average power', r.avgPower === null ? '—' : `${r.avgPower} W`],
    ['Intensity (IF)', r.intensityFactor?.toFixed(2) ?? '—'],
    ['TSS', r.tss === null ? '—' : String(Math.round(r.tss))],
    // the calories with the work they're worked out from, as on the ride screen's card
    ['Calories', kcal === null ? '—' : `${kcal} kcal`, kcal === null ? undefined : `${Math.round(r.kj)} kJ of work`],
    ['W/kg', r.wkg?.toFixed(2) ?? '—'],
    ['Avg / max HR', r.avgHr === null ? '—' : `${r.avgHr} / ${r.maxHr ?? '—'}`],
    ['Cadence', r.avgCadence === null ? '—' : `${r.avgCadence} rpm`],
    ['Variability (VI)', r.vi?.toFixed(2) ?? '—'],
    ['Efficiency (EF)', r.ef?.toFixed(2) ?? '—'],
    ['Decoupling', r.decouplingPct == null ? '—' : `${r.decouplingPct.toFixed(1)} %`],
    ['Distance', `${formatLongDistance(r.distanceM, units, 1)} ${distanceUnit(units)}`],
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6" data-testid="ride-summary">
      {items.map(([label, value, sub]) => (
        <div key={label} className="rounded-xl border border-line bg-panel px-4 py-3">
          <div className="text-[11px] text-ink-faint">{label}</div>
          <div className="mt-0.5 font-display text-xl font-semibold">{value}</div>
          {sub && <div className="tabular text-[11px] text-ink-dim">{sub}</div>}
        </div>
      ))}
    </div>
  )
}

/** Stacked small multiples: one metric per chart, one axis each, shared crosshair. Also shows a friend's ride (community), whose FTP may be hidden. */
export function Streams({ streams, ride }: { streams: RideStreams; ride: RideSummary }) {
  const speed = useSettings((s) => s.speedUnit)
  const x = useMemo(() => Array.from({ length: streams.length }, (_, i) => i), [streams])
  const wbal = useMemo(() => {
    if (!ride.athlete.ftpW) return [] // a friend's ride with FTP hidden: no W′ balance
    const wb = new WPrimeBalance({ cp: ride.athlete.cpW ?? ride.athlete.ftpW, wPrimeJ: ride.athlete.wPrimeJ ?? 20_000 })
    return column(streams, 'power').map((p) => wb.push(p, 1) / 1000)
  }, [streams, ride])
  const panels: { key: string; label: string; unit: string; colorVar: string; values: (number | null)[]; wash?: boolean }[] = [
    { key: 'power', label: 'Power', unit: 'W', colorVar: '--color-power', values: column(streams, 'power') },
    { key: 'cadence', label: 'Cadence', unit: 'rpm', colorVar: '--color-cadence', values: column(streams, 'cadence') },
    { key: 'hr', label: 'Heart rate', unit: 'bpm', colorVar: '--color-hr', values: column(streams, 'hr') },
    { key: 'speed', label: 'Speed', unit: speedUnit(speed), colorVar: '--color-speed', values: column(streams, 'speed').map((v) => (v === null ? null : displaySpeedKmh(v * 3.6, speed))) },
    { key: 'wbal', label: "W′ balance", unit: 'kJ', colorVar: '--color-wbal', values: wbal, wash: true },
  ].filter((p) => p.values.some((v) => v !== null))

  return (
    <Card className="mt-4">
      <CardHeader title="Ride data" subtitle="Hover to read every metric at one moment." />
      <CardBody className="space-y-1">
        {panels.map((p, i) => (
          <div key={p.key}>
            <div className="flex items-center gap-2 pl-12 text-xs text-ink-dim">
              <span className="h-0.5 w-4 rounded" style={{ background: `var(${p.colorVar})` }} />
              {p.label} <span className="text-ink-faint">({p.unit})</span>
            </div>
            <UPlot
              ariaLabel={`${p.label} over the ride`}
              optsKey={`${p.key}-${streams.rideId}`}
              data={[x, p.values] as uPlot.AlignedData}
              height={i === 0 ? 150 : 110}
              options={() => ({
                scales: { x: { time: false } },
                axes: [axis({ show: i === panels.length - 1, values: (_u, vals) => vals.map((v) => formatDuration(v)) }), axis({ size: 48 })],
                series: [{ value: (_u, v) => (v == null ? '' : formatDuration(v)) }, line(p.label, p.colorVar, { wash: p.wash })],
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

export function Laps({ r }: { r: RideSummary }) {
  return (
    <Card>
      <CardHeader title="Laps & intervals" />
      <CardBody>
        <table className="w-full text-sm">
          <thead className="text-left eyebrow text-ink-faint">
            <tr>
              <th className="pb-2">#</th>
              <th className="pb-2">Time</th>
              <th className="pb-2 text-right">Avg W</th>
              <th className="pb-2 text-right">NP</th>
              <th className="pb-2 text-right">Target</th>
              <th className="pb-2 text-right">HR</th>
              <th className="pb-2 text-right">rpm</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {r.laps.map((l) => (
              <tr key={l.index} className="border-t border-line/60">
                <td className="py-1.5">{l.label ?? l.index + 1}</td>
                <td className="py-1.5">{formatDuration(l.durationS)}</td>
                <td className="py-1.5 text-right">{l.avgPower ?? '—'}</td>
                <td className="py-1.5 text-right">{l.np ?? '—'}</td>
                <td className="py-1.5 text-right">{l.targetW ?? '—'}</td>
                <td className="py-1.5 text-right">{l.avgHr ?? '—'}</td>
                <td className="py-1.5 text-right">{l.avgCadence ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}

export function Zones({ r }: { r: RideSummary }) {
  const total = r.powerZonesS.reduce((a, b) => a + b, 0) || 1
  return (
    <Card>
      <CardHeader title="Time in power zones" subtitle={r.athlete.ftpW ? `FTP at the time: ${r.athlete.ftpW} W` : undefined} />
      <CardBody className="space-y-2">
        {r.powerZonesS.map((s, i) => (
          <div key={i} className="flex items-center gap-3 text-sm">
            <div className="w-36 shrink-0 text-ink-dim">{POWER_ZONE_LABELS[i]}</div>
            <div className="h-3 flex-1 rounded-full bg-panel-3">
              <div className="h-3 rounded-full" style={{ width: `${(s / total) * 100}%`, background: zoneVar(i) }} />
            </div>
            <div className="tabular w-24 text-right">
              {formatDuration(s)} <span className="text-ink-faint">{Math.round((s / total) * 100)}%</span>
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  )
}

/**
 * Time in Garmin's five heart-rate zones (core/ride/hr-zones.ts): as the ride counted it, or an older ride counted
 * again from its heart rate (`hr`, one reading a second) by its own max heart rate, else the rider's zones now (`now`;
 * null on a friend's ride). Nothing without heart rate.
 */
export function HrZonesCard({ r, hr, now, friend = false }: { r: Pick<RideSummary, 'hrZonesS' | 'hrZonesFrom' | 'athlete'>; hr: ArrayLike<number | null> | null | undefined; now: HrZones | null; friend?: boolean }) {
  const shown = useMemo(() => rideHrZones(r, hr, now), [r, hr, now])
  if (!shown) return null
  const total = shown.seconds.reduce((a, b) => a + b, 0) || 1
  return (
    <Card data-testid="ride-hr-zones">
      <CardHeader title="Time in heart-rate zones" subtitle={hrZonesSubtitle(shown.from, friend)} />
      <CardBody className="space-y-2">
        {shown.seconds.map((s, i) => (
          <div key={i} className="flex items-center gap-3 text-sm">
            <div className="w-36 shrink-0 text-ink-dim">{HR_ZONE_LABELS[i]}</div>
            <div className="h-3 flex-1 rounded-full bg-panel-3">
              <div className="h-3 rounded-full" style={{ width: `${(s / total) * 100}%`, background: hrZoneVar(i) }} />
            </div>
            <div className="tabular w-24 text-right">
              {formatDuration(s)} <span className="text-ink-faint">{Math.round((s / total) * 100)}%</span>
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  )
}

function Notes({ r }: { r: RideSummary }) {
  const [notes, setNotes] = useState(r.notes ?? '')
  const save = (patch: Parameters<typeof updateRide>[1]) => void updateRide(r.id, patch)
  return (
    <Card className="mt-4">
      <CardHeader title="How did it feel?" subtitle="Your rating feeds workout suggestions and the AI coach." />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-24 text-ink-dim">Effort (RPE)</span>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => save({ rpe: n })}
              className={`tabular size-8 rounded-lg border text-sm ${r.rpe === n ? 'border-accent bg-accent/15 text-ink' : 'border-line bg-panel-2 text-ink-dim hover:border-line-strong'}`}
            >
              {n}
            </button>
          ))}
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => save({ notes })}
          placeholder="Legs, sleep, fueling, excuses…"
          className="h-24 w-full rounded-xl border border-line bg-panel-2 p-3 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
        />
      </CardBody>
    </Card>
  )
}
