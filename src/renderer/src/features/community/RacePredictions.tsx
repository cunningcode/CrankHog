// Race predictions, in Settings → Community: the rider's crew races with what
// the model predicts for them now, and everything the prediction rides on,
// each CrankHog's own until the rider sets theirs (core/crew-race/inputs.ts):
// the FTP, the effort for each kind of race, weight, bike, drag, tyres,
// whether the coach's take moves the line, and the past races that set the
// effort. A change puts the lines up again at once. Only the line is shared.
import { useEffect, useRef, useState } from 'react'
import { ChartSpline, ChevronDown, SlidersHorizontal } from 'lucide-react'
import { Tabs } from 'radix-ui'
import type { CrewRace, RaceEntry } from '@cloud/crew-race'
import { formatSplit } from '@core/crew-race/book'
import { effortPct } from '@core/crew-race/calibrate'
import { HARDNESS, INPUT_LIMITS, NO_INPUTS, type Hardness, type PredictionInputs } from '@core/crew-race/inputs'
import { ridesFtp } from '@core/crew-race/rides'
import { RACE_KIND_LABEL, type RaceKind } from '@core/crew-race/types'
import { displayWeightKg, distanceUnit, formatElevation, formatLongDistance, storedWeightKg, weightUnit, type UnitSystem } from '@core/units'
import { community } from '../../community/client'
import { bookShown, myOutdoorRides, myPrediction, myTuning, publishCrewRaces, type MyPrediction, type OutdoorRide } from '../../community/crew-race'
import { refreshCommunity, useCommunity } from '../../community/runtime'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Input, Section, Select, Switch } from '../../ui/form'
import { Segmented } from '../../ui/Segmented'
import { useNow } from '../../ui/useNow'
import { PastRaces } from './crew/PastRaces'
import { AdvancedPace } from './RacePace'
import { ESTIMATE_WORDS, PACING_OPTIONS } from './pacing'

const DAY = 86_400_000

interface MyRace {
  race: CrewRace
  entry: RaceEntry
}

/**
 * The crew races this rider is in that haven't started, read once a visit and again after their lines go up; null
 * until it's known (Community read once since launch, then each race).
 */
function useMyRaces(): [MyRace[] | null, () => void] {
  const loaded = useCommunity((s) => s.loaded)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const crewIds = useCommunity((s) =>
    s.crews
      .filter((c) => c.myStatus === 'member')
      .map((c) => c.id)
      .join(','),
  )
  const [races, setRaces] = useState<MyRace[] | null>(null)
  const [round, setRound] = useState(0)
  // Settings opened before the first sync since launch: read who this rider is and their crews now
  useEffect(() => {
    if (!loaded) void refreshCommunity()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!me || !crewIds) return
    let live = true
    void (async () => {
      const out: MyRace[] = []
      for (const id of crewIds.split(',')) {
        try {
          const race = await community.crewRace(id)
          if (!race || Date.now() >= race.startsAt) continue
          const entry = (await community.raceEntries(race.id)).find((e) => e.userId === me)
          if (entry) out.push({ race, entry })
        } catch {
          // a crew whose race doesn't answer is left out this time
        }
      }
      if (live) setRaces(out.sort((a, b) => a.race.startsAt - b.race.startsAt))
    })()
    return () => {
      live = false
    }
  }, [me, crewIds, round])
  // not in a crew: no race to read
  return [!loaded ? null : !me || !crewIds ? [] : races, () => setRound((r) => r + 1)]
}

/** The rider's own numbers as they are now, whole, for a patch (a patch replaces community.prediction whole). */
const current = (): PredictionInputs => ({ ...NO_INPUTS, ...settingsStore.getState().community.prediction })

const setOwn = (patch: Partial<PredictionInputs>) => patchSettings({ community: { prediction: { ...current(), ...patch } } })

/**
 * One number of the rider's own: CrankHog's beside it until they set theirs, in the units they use; empty puts
 * CrankHog's back.
 */
function OwnNumber({
  label,
  unit,
  auto,
  autoWords,
  own,
  shown,
  stored,
  limits,
  digits,
  hint,
  onSet,
  testId,
}: {
  label: string
  unit: string
  /** CrankHog's value, stored units. */
  auto: number
  autoWords: string
  own: number | null
  /** Stored to shown units, and back. */
  shown: (v: number) => number
  stored: (v: number) => number
  limits: readonly [number, number]
  digits: number
  hint?: string
  onSet: (v: number | null) => Promise<unknown>
  testId: string
}) {
  const fmt = (v: number) => String(Math.round(shown(v) * 10 ** digits) / 10 ** digits)
  const [draft, setDraft] = useState(own === null ? '' : fmt(own))
  const [msg, setMsg] = useState<string | null>(null)
  // a change from elsewhere (another device, Use CrankHog's) shows here
  const [was, setWas] = useState(own)
  if (was !== own) {
    setWas(own)
    setDraft(own === null ? '' : fmt(own))
  }
  const commit = () => {
    const t = draft.trim()
    if (t === '') {
      setMsg(null)
      if (own !== null) void onSet(null)
      return
    }
    const v = stored(Number(t))
    if (!Number.isFinite(v) || v < limits[0] || v > limits[1]) {
      setMsg(`Between ${fmt(limits[0])} and ${fmt(limits[1])} ${unit}.`)
      return
    }
    setMsg(null)
    if (own === null || Math.abs(v - own) > 1e-9) void onSet(v)
  }
  return (
    // on a phone the box goes under the words; wider, beside them
    <li className="grid grid-cols-1 gap-x-3 gap-y-1 border-t border-line py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={testId}>
      <div className="min-w-0">
        <div className="font-semibold">{label}</div>
        <div className="text-xs text-ink-dim">
          {own === null ? 'CrankHog’s: ' : 'Yours. CrankHog’s: '}
          {autoWords}
        </div>
        {hint && <div className="text-xs text-ink-faint">{hint}</div>}
        {msg && <div className="text-xs text-bad">{msg}</div>}
      </div>
      <div className="flex items-center gap-2">
        <Input
          className="w-24 text-right tabular-nums"
          inputMode="decimal"
          value={draft}
          placeholder={fmt(auto)}
          aria-label={`${label}, ${unit}`}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, '').slice(0, 8))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
          }}
        />
        <span className="w-8 text-ink-dim">{unit}</span>
        {own !== null && (
          <Button variant="ghost" size="sm" onClick={() => void onSet(null)}>
            Use CrankHog’s
          </Button>
        )}
      </div>
    </li>
  )
}

/** What CrankHog's FTP for racing is, in words. */
function ftpWords(p: MyPrediction): string {
  const { setW, estimatedW, estimatedFrom, autoW } = p.ftp
  if (estimatedW !== null && estimatedFrom && Math.round(autoW) !== Math.round(setW))
    return `${Math.round(autoW)} W, halfway between your FTP (${Math.round(setW)} W) and the ${estimatedW} W ${ESTIMATE_WORDS[estimatedFrom]}.`
  return `${Math.round(setW)} W, your FTP in CrankHog.`
}

const HARDNESS_LABEL: Record<Hardness, string> = { easy: 'Easy', steady: 'Steady', hard: 'Hard', 'all-out': 'All out' }

const clock = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** One outdoor ride: its power, how hard it was, whether it counts, and the FTP it shows. */
function RideRow({ ride, units }: { ride: OutdoorRide; units: UnitSystem }) {
  const say = (patch: { hardness?: Hardness | null; off?: boolean }) => {
    const rides = { ...current().rides }
    const was = rides[ride.id] ?? {}
    const next = { ...was, ...(patch.hardness !== undefined ? { hardness: patch.hardness ?? undefined } : {}), ...(patch.off !== undefined ? { off: patch.off || undefined } : {}) }
    if (!next.hardness && !next.off) delete rides[ride.id]
    else rides[ride.id] = { ...(next.hardness ? { hardness: next.hardness } : {}), ...(next.off ? { off: true } : {}) }
    return setOwn({ rides })
  }
  return (
    <li className="grid grid-cols-1 gap-x-3 gap-y-1 border-t border-line py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="outdoor-ride">
      <div className="min-w-0">
        <div className="truncate font-semibold">{ride.name}</div>
        <div className="text-xs text-ink-dim">
          {day(ride.startedAt)} · {formatLongDistance(ride.distanceM, units)} {distanceUnit(units)}, {formatElevation(ride.climbM, units)} up · {clock(ride.movingS)}
          {ride.powerW !== null && (ride.measured ? ` · ${ride.powerW} W` : ` · about ${ride.powerW} W, from its speed`)}
          {ride.avgHr ? ` · ${ride.avgHr} bpm` : ''}
        </div>
        {ride.ftpW !== null && <div className="text-xs text-ink-faint">Shows an FTP of about {Math.round(ride.ftpW)} W</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="h-9 w-32"
          value={ride.hardness ?? ''}
          aria-label={`How hard ${ride.name} was`}
          onChange={(e) => void say({ hardness: (e.target.value || null) as Hardness | null })}
        >
          <option value="">How hard?</option>
          {HARDNESS.map((h) => (
            <option key={h} value={h}>
              {HARDNESS_LABEL[h]}
              {ride.fromHr && ride.hardness === h ? ' (heart rate)' : ''}
            </option>
          ))}
        </Select>
        <Switch checked={ride.counts} onChange={(on) => void say({ off: !on })} label="Counts" />
      </div>
    </li>
  )
}

/** The rider's outdoor rides of the last 90 days: each one's say on the FTP the line is ridden from. */
function OutdoorRides({ setW }: { setW: number }) {
  const units = useSettings((s) => s.units)
  const key = useSettings((s) => JSON.stringify([s.community.prediction, s.trainer.bikeKg, s.trainer.cda]))
  const [rides, setRides] = useState<OutdoorRide[] | null>(null)
  useEffect(() => {
    let live = true
    const now = Date.now()
    void myOutdoorRides(now - 90 * DAY, now).then(
      (r) => live && setRides(r),
      () => live && setRides([]),
    )
    return () => {
      live = false
    }
  }, [key])
  if (!rides) return null
  const says = ridesFtp(rides.flatMap((r) => (r.ftpW !== null ? [r.ftpW] : [])))
  const counted = rides.filter((r) => r.ftpW !== null).length
  const summary =
    rides.length === 0
      ? 'No outdoor rides from intervals.icu in the last 90 days.'
      : says === null
        ? 'Say how hard a ride was and it counts toward the FTP your line is ridden from. An easy one says too little to count.'
        : `${counted === 1 ? '1 ride says' : `${counted} rides say`} your FTP is about ${Math.round(says)} W${says < 0.85 * setW ? `: under 85 % of your ${Math.round(setW)} W, so not enough to weigh against it yet` : ''}.`
  return (
    <div className="space-y-2" data-testid="outdoor-rides">
      <div className="eyebrow">Your outdoor rides</div>
      <p className="text-ink-dim">{summary}</p>
      {rides.length > 0 && (
        <ul>
          {rides.map((r) => (
            <RideRow key={r.id} ride={r} units={units} />
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-faint">
        Rides synced from intervals.icu, never a race’s bike. Each one’s power comes from its power meter, or is worked out from its speed, climbing and your weight and bike, and how hard it was makes it a share of the most you could hold for that long: that’s the FTP it shows. With a threshold heart rate in Settings → Athlete &amp; FTP, heart rate says how hard a ride was until you do. Turn off a ride that doesn’t show what you can do: sat in a group’s wheels, a tailwind, lots of stops. The middle FTP of the rides that count is weighed against yours as your best efforts are.
      </p>
    </div>
  )
}

const pct1 = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)} %`
const watts = (x: number) => `${Math.round(x)} W`

/** One step of the working: what it is, the equation, the equation with the rider's numbers in it, and any words on it. */
function Step({ n, title, lines, note }: { n: number; title: string; lines: (string | null)[]; note?: string }) {
  return (
    <li className="border-t border-line py-2">
      <div className="text-sm font-semibold">
        {n}. {title}
      </div>
      {lines
        .filter((l): l is string => l !== null)
        .map((l, i) => (
          <div key={i} className={i === 0 ? 'font-mono text-xs text-ink' : 'font-mono text-xs text-ink-dim'}>
            {l}
          </div>
        ))}
      {note && <div className="mt-0.5 text-xs text-ink-faint">{note}</div>}
    </li>
  )
}

/** The rider's weights in the working: their own unit, and in kilograms for the equation when that isn't it. */
function useMass(rider: MyPrediction['rider']): { words: string; kg: number } {
  const wu = useSettings((s) => s.weightUnit)
  const unit = weightUnit(wu)
  const kg = rider.weightKg + rider.bikeKg
  // each part rounded once, and the total from the rounded parts, so the sum shown adds up
  const tenth = (v: number) => Math.round(displayWeightKg(v, wu) * 10)
  const [w, b] = [tenth(rider.weightKg), tenth(rider.bikeKg)]
  const sum = `${(w / 10).toFixed(1)} + ${(b / 10).toFixed(1)} ${unit} = ${((w + b) / 10).toFixed(1)} ${unit}`
  return { words: unit === 'kg' ? sum : `${sum} = ${kg.toFixed(1)} kg`, kg }
}

/** The coach's take on the line, when it moves it: as a percentage, and the line it gives. */
function lineTake(p: MyPrediction, entry: RaceEntry, coachMoves: boolean): { take: number; line: number } | null {
  const take = entry.card?.coach && coachMoves ? entry.card.coach.shiftPct : null
  return take === null ? null : { take, line: Math.round(p.prediction.seconds * (1 + take / 100)) }
}

/** How one race's line is worked out by the model: each step's equation with this rider's numbers in it. */
function ModelWorking({ p, race, entry }: { p: MyPrediction; race: CrewRace; entry: RaceEntry }) {
  const { math, ftp, rider } = p
  const own = useSettings((s) => s.community.prediction)
  const mass = useMass(rider)
  const e = math.effort
  const share = p.prediction.avgPowerW / ftp.usedW
  const ftpLines =
    ftp.usedW !== ftp.autoW
      ? ['FTP = the one you set', `FTP = ${watts(ftp.usedW)}`]
      : ftp.estimatedW !== null && Math.round(ftp.autoW) !== Math.round(ftp.setW)
        ? ['FTP = (your FTP + what your power shows) ÷ 2, when they’re more than 5 % apart', `FTP = (${watts(ftp.setW)} + ${watts(ftp.estimatedW)}) ÷ 2 = ${watts(ftp.usedW)}`]
        : ['FTP = your FTP in CrankHog', `FTP = ${watts(ftp.usedW)}`]
  const t = math.hours * (1 + math.after)
  const usualLines = ['usual = k × D(hours × (1 + after))', `usual = ${math.k} × D(${math.hours.toFixed(2)} × ${(1 + math.after).toFixed(1)}) = ${math.k} × ${t.toFixed(2)}^−${t <= 1 ? '0.07' : '0.15'} = ${pct1(math.usual)}`]
  const usualNote = `D(t) = t^−0.07 up to an hour, t^−0.15 after: the share of FTP you can hold for t hours. ${RACE_KIND_LABEL[race.kind]}: after ${math.after} (${math.after > 0 ? 'the run still to come' : 'nothing after the bike'}), k ${math.k}.`
  const effortLines =
    'share' in e
      ? ['effort = the one you set', `effort = ${pct1(e.share)}`]
      : 'races' in e
        ? [
            'effort = (Σ wᵢ × effortᵢ + 0.25 × usual) ÷ (Σ wᵢ + 0.25)',
            `effort = (${e.weight.toFixed(2)} × ${pct1(e.races)} + ${math.prior} × ${pct1(math.usual)}) ÷ ${(e.weight + math.prior).toFixed(2)} = ${pct1(share)}`,
            'effortᵢ = the power race i took ÷ your FTP then; wᵢ = ½ ^ (days since ÷ 365)',
          ]
        : ['effort = usual × what your other races say', `effort = ${pct1(math.usual)} × ${e.factor.toFixed(3)} = ${pct1(share)}`]
  const push = own.pacing === 'even' ? 'the same power everywhere' : own.pacing === 'climbs' ? '1 + 0.05 × grade up the climbs (at most +35 %)' : '1 + 0.03 × grade up the climbs (at most +20 %)'
  const coach = lineTake(p, entry, own.coachMoves)
  // on race pace, the model's working stands in only while no past race's ride has been read
  const instead = p.pace.chosen && !p.pace.result ? 'Your line is the model’s until a past race’s ride is read for your race pace.' : null
  return (
    <ol className="mt-2 rounded-xl bg-panel-2 px-3 py-1" data-testid="race-working">
      <li className="py-2" data-testid="race-equation">
        <div className="text-sm font-semibold">The whole equation</div>
        {instead && <div className="mb-1 text-xs text-ink-dim">{instead}</div>}
        <div className="font-mono text-xs text-ink">{coach ? 'line = (1 + take) × 1.015 × Σᵢ (100 m ÷ vᵢ)' : 'split = 1.015 × Σᵢ (100 m ÷ vᵢ)'}</div>
        <div className="font-mono text-xs text-ink">where, on each 100 m piece i of the course, vᵢ solves</div>
        <div className="font-mono text-xs text-ink">η × FTP × effort × pacingᵢ = (m × g × (sin θᵢ + Crr × cos θᵢ) + ½ × ρ × CdA × (1 − draft) × vᵢ²) × vᵢ</div>
        <div className="font-mono text-xs text-ink">effort = k × D(hours × (1 + after)), moved by your own races</div>
        <div className="mt-1 font-mono text-xs text-ink-dim">
          {coach ? `${formatSplit(coach.line, true)} = ${(1 + coach.take / 100).toFixed(2)} × 1.015 × Σᵢ (100 m ÷ vᵢ)` : `${formatSplit(p.prediction.seconds, true)} = 1.015 × Σᵢ (100 m ÷ vᵢ)`}
        </div>
        <div className="font-mono text-xs text-ink-dim">
          {`${math.eta} × ${watts(ftp.usedW)} × ${pct1(share)} × pacingᵢ = (${mass.kg.toFixed(1)} kg × 9.81 × (sin θᵢ + ${rider.crr} × cos θᵢ) + ½ × ${math.rho.toFixed(3)} × ${rider.cda.toFixed(3)} × ${(1 - math.draft).toFixed(2)} × vᵢ²) × vᵢ`}
        </div>
        <div className="mt-1 text-xs text-ink-faint">Step by step:</div>
      </li>
      <Step n={1} title="FTP for racing" lines={ftpLines} />
      <Step n={2} title="The usual effort for a race this long" lines={usualLines} note={usualNote} />
      <Step n={3} title="Your effort, a share of FTP" lines={effortLines} />
      <Step n={4} title="Average power" lines={['P = FTP × effort', `P = ${watts(ftp.usedW)} × ${pct1(share)} = ${watts(p.prediction.avgPowerW)}`]} />
      <Step
        n={5}
        title="Speed on each 100 m of the course"
        lines={[
          'η × P × pacing = (m × g × (sin θ + Crr × cos θ) + ½ × ρ × CdA × (1 − draft) × v²) × v',
          `η ${math.eta}, m = ${mass.words}, g 9.81, Crr ${rider.crr}, ρ ${math.rho.toFixed(3)} kg/m³, CdA ${rider.cda.toFixed(3)} m², draft ${math.draft}${math.noDraft ? ' (no drafting in a triathlon)' : ''}, θ the grade`,
          `pacing = ${push}, easing down the descents${own.pacing === 'even' ? ' (none: even)' : ''}`,
        ]}
      />
      <Step n={6} title="Your split" lines={[`split = Σ (100 m ÷ v) × ${1 + math.overhead} for turnarounds and aid stations`, `split = ${formatSplit(p.prediction.seconds, true)}`]} />
      {coach && <Step n={7} title="Your line, with your coach’s take" lines={['line = split × (1 + take)', `line = ${formatSplit(p.prediction.seconds, true)} × ${(1 + coach.take / 100).toFixed(2)} = ${formatSplit(coach.line, true)}`]} />}
      <li className="border-t border-line py-2 text-xs text-ink-faint">
        {race.name}: the model rides the course in 100 m pieces, the power and the split worked out round until they agree.
      </li>
    </ol>
  )
}

/** How one race's line is worked out at the rider's own past race pace by grade (core/crew-race/pace.ts). */
function PaceWorking({ p, race, entry }: { p: MyPrediction; race: CrewRace; entry: RaceEntry }) {
  const own = useSettings((s) => s.community.prediction)
  const r = p.pace.result!
  const names = r.from.map((id) => p.tuning.races.find((x) => x.id === id)?.name ?? 'a past race')
  const coach = lineTake(p, entry, own.coachMoves)
  const faster = own.pacePct
  const scaled = Math.abs(r.scale - 1) >= 0.005
  const steps: { title: string; lines: string[]; note?: string }[] = [
    {
      title: 'Your race pace by grade',
      lines: ['pace(g) = Σ time ÷ Σ distance, over every moving second near grade g'],
      note: `From ${names.join(', ')}${r.picked ? ', the race you picked' : names.length > 1 ? ', each counting half as much a year on' : ''}. Grades measured over 150 m, every second within about 0.6 % of g counting, the nearest most; stops left out here and put back at the end.`,
    },
    {
      title: 'Grades you haven’t raced',
      lines: [`raced = ${Math.round(r.coverage * 100)} % of this course`],
      note: 'The rest (hatched on the chart) carries on from the power you held at the edge of what you rode, by the road’s physics, never faster down a descent than you’ve gone downhill.',
    },
  ]
  if (scaled)
    steps.push({
      title: 'The power you’d hold here',
      lines: ['scale = the power the model gives you here ÷ the power those races took', `scale = ${watts(r.targetW)} ÷ ${watts(r.sourceW)} = ${r.scale.toFixed(3)}`],
      note: 'Each grade’s speed moves by what that change of power does there on the road.',
    })
  if (faster !== 0)
    steps.push({
      title: faster > 0 ? 'Faster, as you set' : 'Slower, as you set',
      lines: ['v = v at your race pace × (1 + yours)', `yours = ${faster > 0 ? '+' : ''}${faster} %`],
    })
  steps.push(
    { title: 'Your moving time', lines: ['moving = Σᵢ 100 m × pace(gradeᵢ)', `moving = ${formatSplit(r.movingS, true)}`] },
    {
      title: 'Your stops',
      lines: ['stops = your races’ split ÷ the time they were moving − 1', `stops = ${pct1(r.stops)}`],
      note: 'Aid stations, special needs, a flat: what your races stopped for. Turnarounds are in your race pace already.',
    },
    { title: 'Your split', lines: ['split = moving × (1 + stops)', `split = ${formatSplit(r.movingS, true)} × ${(1 + r.stops).toFixed(3)} = ${formatSplit(r.seconds, true)}`] },
  )
  if (!r.trusted) {
    const faster5 = r.seconds < r.usedS
    steps.push({
      title: 'Held near the model’s split',
      lines: [`split ${faster5 ? '≥ 0.8' : '≤ 1.25'} × the model’s split`, `split = ${faster5 ? '0.8' : '1.25'} × ${formatSplit(p.pace.modelSeconds, true)} = ${formatSplit(r.usedS, true)}`],
      note: 'Further off than a fifth faster or a quarter slower, a ride may have been misread: read it again, or pick one race under Your race pace.',
    })
  }
  if (coach) steps.push({ title: 'Your line, with your coach’s take', lines: ['line = split × (1 + take)', `line = ${formatSplit(p.prediction.seconds, true)} × ${(1 + coach.take / 100).toFixed(2)} = ${formatSplit(coach.line, true)}`] })
  return (
    <ol className="mt-2 rounded-xl bg-panel-2 px-3 py-1" data-testid="race-working">
      <li className="py-2" data-testid="race-equation">
        <div className="text-sm font-semibold">The whole equation</div>
        <div className="font-mono text-xs text-ink">{coach ? 'line = (1 + take) × (1 + stops) × Σᵢ 100 m × pace(gradeᵢ)' : 'split = (1 + stops) × Σᵢ 100 m × pace(gradeᵢ)'}</div>
        <div className="text-xs text-ink-dim">
          where pace(g) is your own past race pace on grade g{scaled ? ', moved to the power you’d hold here' : ''}
          {faster !== 0 ? `, ${Math.abs(faster)} % ${faster > 0 ? 'faster' : 'slower'}` : ''}
          {r.trusted ? '' : ', held within a fifth faster or a quarter slower than the model’s split'}
        </div>
        <div className="mt-1 font-mono text-xs text-ink-dim">
          {coach ? `${formatSplit(coach.line, true)} = ${(1 + coach.take / 100).toFixed(2)} × ` : `${formatSplit(p.prediction.seconds, true)} = `}
          {r.trusted ? `${(1 + r.stops).toFixed(3)} × Σᵢ 100 m × pace(gradeᵢ)` : `${formatSplit(r.usedS, true)}, held from ${formatSplit(r.seconds, true)}`}
        </div>
        <div className="mt-1 text-xs text-ink-faint">Step by step:</div>
      </li>
      {steps.map((st, i) => (
        <Step key={st.title} n={i + 1} title={st.title} lines={st.lines} note={st.note} />
      ))}
      <li className="border-t border-line py-2 text-xs text-ink-faint">
        {race.name}: ridden 100 m at a time at your pace for each piece’s grade. The model’s own split, {formatSplit(p.pace.modelSeconds, true)}, is in Advanced; your line keeps within a fifth faster and a quarter slower than that.
      </li>
    </ol>
  )
}

/** How one race's line is worked out: at the rider's race pace when the line is ridden at it, else by the model. */
function Working(props: { p: MyPrediction; race: CrewRace; entry: RaceEntry }) {
  return props.p.pace.chosen && props.p.pace.result ? <PaceWorking {...props} /> : <ModelWorking {...props} />
}

/** Everything the prediction rides on, from the first race's prediction (`first`, on `firstName`), and one effort per kind of race. */
function Numbers({ first, firstName, byKind }: { first: MyPrediction; firstName: string; byKind: ReadonlyMap<RaceKind, MyPrediction> }) {
  const own = useSettings((s) => s.community.prediction)
  const wu = useSettings((s) => s.weightUnit)
  const same = (v: number) => v
  const kg = weightUnit(wu)
  const r = first.rider
  // drafting only matters for a race that isn't a triathlon
  const drafty = [...byKind.values()].find((p) => !p.math.noDraft) ?? null
  const canDraft = drafty !== null
  const draftAuto = drafty?.math.autoDraft ?? 0
  return (
    <div className="mt-3 space-y-4">
      <ul>
        <OwnNumber
          testId="own-ftp"
          label="FTP for racing"
          unit="W"
          auto={first.ftp.autoW}
          autoWords={ftpWords(first)}
          own={own.ftpW}
          shown={same}
          stored={same}
          limits={INPUT_LIMITS.ftpW}
          digits={0}
          hint="For your coming races. Your past races keep the FTP you had on the day, and FTP can’t be tuned against them: they show the watts you rode, and FTP only turns those into a share."
          onSet={(v) => setOwn({ ftpW: v === null ? null : Math.round(v) })}
        />
        {[...byKind].map(([kind, p]) => {
          const auto = p.effort.from === 'own' ? p.effort.usual * p.tuning.factor : p.effort.modelShare
          const why =
            p.effort.races > 0
              ? `what your ${p.effort.races === 1 ? 'race' : `${p.effort.races} races`} of this kind ${p.effort.races === 1 ? 'shows' : 'show'}`
              : p.tuning.count > 0
                ? 'the usual for a race this long, moved by your races of other kinds'
                : 'what riders in crews usually hold for a race this long'
          return (
            <OwnNumber
              key={kind}
              testId={`own-effort-${kind}`}
              label={`Race-day effort, ${RACE_KIND_LABEL[kind]}`}
              unit="%"
              auto={auto * 100}
              autoWords={`${effortPct(auto)} of FTP, ${why}.`}
              own={own.effortPct[kind] ?? null}
              shown={same}
              stored={same}
              limits={INPUT_LIMITS.effortPct}
              digits={0}
              hint={kind === 'tri-70.3' || kind === 'tri-full' ? 'The share of FTP you average on the bike, leaving legs for the run.' : 'The share of FTP you average over the whole race.'}
              onSet={(v) => {
                const effort = { ...current().effortPct }
                if (v === null) delete effort[kind]
                else effort[kind] = Math.round(v)
                return setOwn({ effortPct: effort })
              }}
            />
          )
        })}
        <OwnNumber
          testId="own-weight"
          label="Weight on race day"
          unit={kg}
          auto={r.autoWeightKg}
          autoWords={`${Math.round(displayWeightKg(r.autoWeightKg, wu) * 10) / 10} ${kg}, from your profile.`}
          own={own.weightKg}
          shown={(v) => displayWeightKg(v, wu)}
          stored={(v) => storedWeightKg(v, wu)}
          limits={INPUT_LIMITS.weightKg}
          digits={1}
          hint="For your coming races. Your past races keep your weight then."
          onSet={(v) => setOwn({ weightKg: v })}
        />
        <OwnNumber
          testId="own-bike"
          label="Bike and kit"
          unit={kg}
          auto={r.autoBikeKg}
          autoWords={`${Math.round(displayWeightKg(r.autoBikeKg, wu) * 10) / 10} ${kg}, from Settings → Virtual speed.`}
          own={own.bikeKg}
          shown={(v) => displayWeightKg(v, wu)}
          stored={(v) => storedWeightKg(v, wu)}
          limits={INPUT_LIMITS.bikeKg}
          digits={1}
          onSet={(v) => setOwn({ bikeKg: v })}
        />
        <OwnNumber
          testId="own-cda"
          label="Drag area (CdA) on race day"
          unit="m²"
          auto={r.autoCda}
          autoWords={`${r.autoCda.toFixed(3)} m², from Settings → Virtual speed${r.autoCda < settingsStore.getState().trainer.cda ? ', on aero bars' : ''}.`}
          own={own.cda}
          shown={same}
          stored={same}
          limits={INPUT_LIMITS.cda}
          digits={3}
          hint="About 0.35 on the hoods, 0.30 on clip-on aero bars, 0.25 on a tri bike."
          onSet={(v) => setOwn({ cda: v })}
        />
        <OwnNumber
          testId="own-crr"
          label="Rolling resistance (Crr)"
          unit=""
          auto={r.autoCrr}
          autoWords={`${r.autoCrr}, race roads.`}
          own={own.crr}
          shown={same}
          stored={same}
          limits={INPUT_LIMITS.crr}
          digits={4}
          hint="About 0.003 on fast race tyres and smooth roads, 0.0045 on everyday ones, 0.006 on rough chip seal."
          onSet={(v) => setOwn({ crr: v })}
        />
        {canDraft && (
          <OwnNumber
            testId="own-draft"
            label="Drafting"
            unit="%"
            auto={draftAuto * 100}
            autoWords={draftAuto > 0 ? `${Math.round(draftAuto * 100)} % of the air’s drag saved: your crew set the race as ridden in a bunch.` : '0 %: off, riding on your own.'}
            own={own.draftPct}
            shown={same}
            stored={same}
            limits={INPUT_LIMITS.draftPct}
            digits={0}
            hint="How much of the air’s drag sitting in a group saves you: about 30 % in a bunch, 40 % deep in a big one. Never in a triathlon."
            onSet={(v) => setOwn({ draftPct: v === null ? null : Math.round(v) })}
          />
        )}
        <li className="border-t border-line py-2" data-testid="own-pacing">
          <div className="font-semibold">Pacing</div>
          <div className="text-xs text-ink-dim">How your power is spread over the course. Pushing the climbs is a little faster on a hilly course and costs more on the climbs.</div>
          <Segmented className="mt-2 flex-wrap" ariaLabel="Pacing" value={own.pacing} onChange={(v) => void setOwn({ pacing: v })} options={PACING_OPTIONS} />
        </li>
        <li className="border-t border-line py-2" data-testid="own-coach">
          <Switch checked={own.coachMoves} onChange={(on) => void setOwn({ coachMoves: on })} label="Your coach’s take moves your line" />
          <div className="mt-1 text-xs text-ink-dim">Each week your coach can move it up to 5 % either way. Their note shows either way.</div>
        </li>
      </ul>
      <PastRaces tuning={first.tuning} share={first.effort.modelShare} usual={first.effort.usual} own={first.effort.from === 'own'} raceName={firstName} />
      <OutdoorRides setW={first.ftp.setW} />
    </div>
  )
}

/** Why a race has no prediction: no bike course yet, no FTP and weight in CrankHog, or it couldn't be worked out. */
type Missing = 'course' | 'rider' | 'error'

const MISSING_WORDS: Record<Missing, string> = {
  course: 'Your prediction comes once the crew adds the bike course.',
  rider: 'Your prediction needs your FTP and weight: add them in Settings → Athlete & FTP.',
  error: 'Your prediction couldn’t be worked out just now. It’s tried again in a few minutes.',
}

/** Each race's prediction, or why it has none; the past races' tuning worked out once for them all. */
async function predictAll(races: readonly MyRace[]): Promise<(MyPrediction | Missing)[]> {
  const now = Date.now()
  const tuning = await myTuning(now).catch(() => undefined)
  return Promise.all(
    races.map(async (r): Promise<MyPrediction | Missing> => {
      if (!r.race.bikeCourse) return 'course'
      try {
        return (await myPrediction(r.race, now, tuning)) ?? 'rider'
      } catch {
        return 'error'
      }
    }),
  )
}

const isPrediction = (p: MyPrediction | Missing | undefined): p is MyPrediction => typeof p === 'object'

/**
 * Race predictions, in Settings → Community: the rider's crew races that haven't started, each with its prediction
 * now, and what goes into it. With none, a line saying they come here.
 */
export function RacePredictions({ startOpen = false }: { startOpen?: boolean }) {
  const [races, reload] = useMyRaces()
  // the numbers, past races and rides stay folded away until asked for (or opened from a pacing plan's link)
  const [open, setOpen] = useState(startOpen)
  const [preds, setPreds] = useState<(MyPrediction | Missing)[] | null>(null)
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set())
  // the open panel's two tabs, and a count that goes up when a past race's ride is read (worked out again)
  const [tab, setTab] = useState<'pace' | 'advanced'>('pace')
  const [readRound, setReadRound] = useState(0)
  const toggleWorking = (id: string) =>
    setWorking((w) => {
      const next = new Set(w)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const crewIds = useCommunity((s) =>
    s.crews
      .filter((c) => c.myStatus === 'member')
      .map((c) => c.id)
      .join(','),
  )
  // worked out again when anything it rides on changes, and every few minutes for a new FTP or weight
  const rides = useSettings((s) => JSON.stringify([s.community.prediction, s.community.pastRaces, s.community.pastRacesOff, s.trainer.bikeKg, s.trainer.cda]))
  const tick = useNow(5 * 60_000)
  const box = useRef<HTMLDivElement>(null)
  // opened from a pacing plan's link: brought into view once there's something to show
  const shown = !!races && races.length > 0
  useEffect(() => {
    if (startOpen && shown) box.current?.scrollIntoView({ block: 'start' })
  }, [startOpen, shown])
  useEffect(() => {
    if (!races || races.length === 0) return
    let live = true
    void predictAll(races).then((p) => {
      if (live) setPreds(p)
    })
    return () => {
      live = false
    }
  }, [races, rides, tick, readRound])
  // a change of the rider's own puts their lines up again, once they've stopped typing
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!me) return
    const t = setTimeout(() => void publishCrewRaces(me, crewIds ? crewIds.split(',') : []).then(reload, () => undefined), 1500)
    return () => clearTimeout(t)
  }, [rides]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!races || races.length === 0) {
    return (
      <Section title="Race predictions" description="Your prediction for each crew race you’re in, and what goes into it.">
        <div className="py-3 text-sm text-ink-dim" data-testid="race-predictions-none">
          {races ? 'Join a race on your crew’s page and your prediction for it shows here until the start, with how it’s worked out. You can change what goes into it.' : 'Loading…'}
        </div>
      </Section>
    )
  }
  const toggle = () => setOpen(!open)
  const firstP = preds?.find(isPrediction) ?? null
  const byKind = new Map<RaceKind, MyPrediction>()
  races.forEach((r, i) => {
    const p = preds?.[i]
    if (isPrediction(p) && !byKind.has(r.race.kind)) byKind.set(r.race.kind, p)
  })
  return (
    // opened from a pacing plan's link, the page scrolls here, its title clear of the top
    <div ref={box} className="scroll-mt-4" data-testid="race-predictions">
      <Section
        title="Race predictions"
        description={`${bookShown() ? 'Your crews bet on these lines.' : 'Your crews see these lines.'} Adjust what goes into yours below; the crew never sees the numbers.`}
      >
        {/* one child, so the section's row dividers leave the list's own lines alone */}
        <div>
          <ul>
            {races.map((r, i) => {
              const got = preds?.[i]
              const p = isPrediction(got) ? got : null
              const line = r.entry.card?.line?.centerS ?? null
              const showing = working.has(r.race.id)
              return (
                <li key={r.race.id} className="border-t border-line py-3 text-sm first:border-t-0" data-testid="race-prediction">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{r.race.name}</div>
                      <div className="text-xs text-ink-dim">
                        {RACE_KIND_LABEL[r.race.kind]}
                        {p ? ` · ${p.prediction.avgPowerW} W, ${effortPct(p.effort.share)} of FTP` : ''}
                      </div>
                      {got !== undefined && !p && (
                        <div className="text-xs text-ink-dim" data-testid="prediction-missing">
                          {MISSING_WORDS[got as Missing]}
                        </div>
                      )}
                      {p && (
                        <button type="button" className="no-drag text-xs text-accent hover:underline" aria-expanded={showing} onClick={() => toggleWorking(r.race.id)}>
                          {showing ? 'Hide the working' : 'How it’s worked out'}
                        </button>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="font-display text-lg tabular-nums">{p ? formatSplit(p.prediction.seconds, true) : '–'}</div>
                      {line !== null && <div className="text-xs text-ink-dim">Your line {formatSplit(line, true)}</div>}
                    </div>
                  </div>
                  {p && showing && <Working p={p} race={r.race} entry={r.entry} />}
                </li>
              )
            })}
          </ul>
          {firstP && (
            // what goes into the lines, folded away under them: its own place, apart from the predictions
            <button
              type="button"
              className="no-drag mt-1 flex w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-left text-sm hover:bg-panel-2"
              onClick={toggle}
              aria-expanded={open}
              data-testid="adjust-predictions"
            >
              <span>
                <span className="font-semibold">Adjust your predictions</span>
                <span className="block text-xs text-ink-dim">Your race pace, and in Advanced the model’s numbers, your past races and rides</span>
              </span>
              <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
          {open && firstP && (
            <div className="mt-2 rounded-xl border border-line bg-panel-2/40 p-3 sm:p-4">
              <Tabs.Root value={tab} onValueChange={(v) => setTab(v as 'pace' | 'advanced')}>
                <Tabs.List aria-label="Adjust your predictions" className="-mx-1 flex gap-1 border-b border-line">
                  {(
                    [
                      ['pace', 'Your race pace', ChartSpline],
                      ['advanced', 'Advanced', SlidersHorizontal],
                    ] as const
                  ).map(([value, label, Icon]) => (
                    <Tabs.Trigger
                      key={value}
                      value={value}
                      className="no-drag -mb-px flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm text-ink-dim hover:text-ink focus-visible:outline-2 focus-visible:outline-accent data-[state=active]:border-accent data-[state=active]:font-semibold data-[state=active]:text-ink"
                    >
                      <Icon className="size-4" aria-hidden />
                      {label}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>
                {/* both kept while the other's up, so a race picked or a number half typed is still there on coming back */}
                <Tabs.Content value="pace" forceMount className="focus:outline-none data-[state=inactive]:hidden">
                  <AdvancedPace
                    races={races.flatMap((r, i) => {
                      const p = preds?.[i]
                      return isPrediction(p) ? [{ id: r.race.id, name: r.race.name, p }] : []
                    })}
                    onRead={() => {
                      setReadRound((n) => n + 1)
                      // a line ridden at past race pace moves with the rides it reads
                      if (me && settingsStore.getState().community.prediction.basis === 'pace') void publishCrewRaces(me, crewIds ? crewIds.split(',') : []).then(reload, () => undefined)
                    }}
                  />
                </Tabs.Content>
                <Tabs.Content value="advanced" forceMount className="focus:outline-none data-[state=inactive]:hidden">
                  <Numbers first={firstP} firstName={races[preds?.findIndex(isPrediction) ?? 0]?.race.name ?? ''} byKind={byKind} />
                </Tabs.Content>
              </Tabs.Root>
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}
