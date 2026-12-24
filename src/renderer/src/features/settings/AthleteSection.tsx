import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { ImagePlus, Trash2 } from 'lucide-react'
import { cssFromTrials, formatPace, parsePaceField, runPaceShown, runPaceStored, swimPaceShown, swimPaceStored } from '@core/sport/session-input'
import { displayWeightKg, formatWeight, storedWeightKg, weightUnit } from '@core/units'
import { currentProfile, deleteFtp, recordFtp, saveMaxHr, updateProfile } from '../../db/athlete-repo'
import { db, type ProfileEntry } from '../../db/db'
import { MAX_NAME, photoFromFile, riderInitials, saveRider, useRider } from '../../db/rider'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { Field, Input, NumberInput, Section } from '../../ui/form'
import { THIS_DEVICE } from '../../platform/where'
import { Segmented } from '../../ui/Segmented'
import { saveStandards, standardsOptions } from '../progression/power-skills-copy'
import { GarminWeightSwitch } from '../garmin/GarminWeightSwitch'
import { GarminHeartRateSwitch } from '../garmin/GarminHeartRateSwitch'
import { HrZonesField } from './HrZonesField'

const SOURCE_LABEL: Record<string, string> = {
  'test-20min': '20-min test',
  'test-ramp': 'Ramp test',
  'test-8min': '8-min test',
  'test-kolie': 'Baseline test',
  manual: 'Manual',
  estimate: 'Estimate',
}

const WEIGHTS = [
  { value: 'kg' as const, label: 'kg' },
  { value: 'lb' as const, label: 'lb' },
]

export function AthleteSection() {
  const history = useLiveQuery(() => db().ftpHistory.orderBy('date').reverse().toArray(), [])
  const profile = useLiveQuery(() => currentProfile(), [])
  const currentFtp = history?.[0]?.ftpW ?? null
  const [ftpDraft, setFtpDraft] = useState<number | null>(null)
  const units = useSettings((s) => s.weightUnit)
  const kg = profile?.weightKg ?? null
  // the piggy bank's "Set yours" lands on max heart rate (?field=maxHr)
  const { field } = useSearch({ from: '/settings' })
  const maxHrBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (field !== 'maxHr') return
    maxHrBox.current?.scrollIntoView?.({ block: 'center' })
    maxHrBox.current?.querySelector('input')?.focus()
  }, [field])
  const weightShown = kg === null ? null : Math.round(displayWeightKg(kg, units) * 10) / 10

  const saveFtp = async () => {
    if (!ftpDraft || ftpDraft < 50 || ftpDraft > 700) return
    await recordFtp({ date: Date.now(), ftpW: Math.round(ftpDraft), source: 'manual', weightKg: profile?.weightKg })
    setFtpDraft(null)
  }

  return (
    <>
      <ProfileSection />
      <Section title="FTP" description="Workouts are written as % of FTP, so this one number scales every target.">
        <Field label="Current FTP" hint="Set it by hand, or let a test set it for you.">
          <div className="flex flex-wrap items-center gap-3">
            <NumberInput value={ftpDraft ?? currentFtp} onChange={setFtpDraft} unit="W" min={50} max={700} data-testid="ftp-input" />
            <Button variant="primary" size="sm" disabled={ftpDraft === null || ftpDraft === currentFtp} onClick={() => void saveFtp()}>
              Save
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link to="/workouts" search={{ filter: 'tests' }}>Take the FTP test →</Link>
            </Button>
          </div>
          {currentFtp && profile?.weightKg && (
            <div className="mt-2 text-xs text-ink-dim">
              {(currentFtp / profile.weightKg).toFixed(2)} W/kg at {formatWeight(profile.weightKg, units)} {weightUnit(units)}
            </div>
          )}
        </Field>
        <Field label="History" hint="Every test and manual change, newest first.">
          {history && history.length > 0 ? (
            <table className="w-full max-w-lg text-sm">
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-line/50 last:border-0">
                    <td className="py-1.5 text-ink-dim">{new Date(h.date).toLocaleDateString()}</td>
                    <td className="tabular py-1.5 font-semibold">{h.ftpW} W</td>
                    <td className="py-1.5 text-ink-dim">{SOURCE_LABEL[h.source] ?? h.source}</td>
                    <td className="py-1.5 text-right">
                      <Button size="iconSm" variant="ghost" aria-label="Delete entry" onClick={() => h.id && void deleteFtp(h.id)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="pt-2 text-sm text-ink-faint">No FTP yet. The default of 200 W is used until you set one.</div>
          )}
        </Field>
      </Section>

      <Section title="Body & heart" description="Used for W/kg, heart-rate zones and the physics that turns watts into virtual speed.">
        <Field label="Weight" hint={kg === null ? 'Not set yet. W/kg and the power skills chart need it; until then rides use 75 kg for virtual speed.' : undefined}>
          <div className="flex flex-wrap items-center gap-3">
            <DraftNumber
              value={weightShown}
              onCommit={(v) => v !== null && void updateProfile({ weightKg: Math.round(storedWeightKg(v, units) * 100) / 100 })}
              unit={weightUnit(units)}
              min={units === 'lb' ? 66 : 30}
              max={units === 'lb' ? 440 : 200}
              step={0.1}
              aria-label="Weight"
            />
            <Segmented ariaLabel="Weight units" value={units} onChange={(v) => void patchSettings({ weightUnit: v })} options={WEIGHTS} />
          </div>
        </Field>
        <GarminWeightSwitch />
        <Field label="Threshold HR (LTHR)" hint="Your average HR over a hard 20-min test × 0.95 is a good estimate. It scores your heart-rate load; your zones go by your max HR.">
          <DraftNumber value={profile?.lthr ?? null} onCommit={(v) => void updateProfile({ lthr: v ?? undefined })} unit="bpm" min={100} max={220} aria-label="Threshold HR" />
        </Field>
        <div ref={maxHrBox} className="scroll-mt-4">
          <Field label="Max HR" hint="Your heart-rate zones are percentages of it. Type one here to use it over your Garmin’s, your WHOOP’s or intervals.icu’s; you can switch back under Heart-rate zones. A max you type is never below the highest your strap has seen on two rides.">
            <DraftNumber value={profile?.maxHr ?? null} onCommit={(v) => void saveMaxHr(v)} unit="bpm" min={120} max={230} aria-label="Max HR" />
          </Field>
        </div>
        <Field label="Resting HR">
          <DraftNumber value={profile?.restHr ?? null} onCommit={(v) => void updateProfile({ restHr: v ?? undefined })} unit="bpm" min={30} max={100} aria-label="Resting HR" />
        </Field>
        <Field label="Birthday" hint="Optional. Without heart-rate numbers, it sets your heart-rate zones from your age (max HR of 220 minus your age). Friends never see it.">
          <input
            type="date"
            value={profile?.birthDate ?? ''}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => {
              const v = e.target.value
              const y = Number(v.slice(0, 4))
              void updateProfile(v && y > 1900 ? { birthDate: v, birthYear: y } : { birthDate: undefined, birthYear: undefined })
            }}
            className="rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-sm"
            aria-label="Birthday"
            data-testid="athlete-birthday"
          />
        </Field>
        <GarminHeartRateSwitch />
        <HrZonesField />
        <Field label="Power standards" hint="Which Allen and Coggan rider standards the power skills chart on the Fitness page ranks you against. Not set uses the men's.">
          <Segmented ariaLabel="Power standards" value={profile?.sex ?? 'unset'} onChange={saveStandards} options={standardsOptions(true)} className="flex-wrap" />
        </Field>
      </Section>

      <RunSwimSection runSPerKm={profile?.runThresholdPaceSPerKm ?? null} swimSPer100m={profile?.swimCssSPer100m ?? null} swimTest={profile?.swimCssTest ?? null} />
    </>
  )
}

/**
 * Threshold paces for run and swim sessions: they turn distance steps into
 * time and score the load on the calendar (docs/WORKOUT-FORMAT.md).
 */
function RunSwimSection({ runSPerKm, swimSPer100m, swimTest }: { runSPerKm: number | null; swimSPer100m: number | null; swimTest: SwimTest | null }) {
  const units = useSettings((s) => s.units)
  return (
    <Section title="Run & swim" description="Used to work out the time and load of planned run and swim sessions on the calendar. Leave them empty and distance-only sessions show their distance, but no time or load.">
      <Field label="Threshold run pace" hint="The pace you could hold for about an hour: a hard 30-minute run's average pace is a good estimate.">
        <PaceInput
          value={runSPerKm !== null ? runPaceShown(runSPerKm, units) : null}
          onCommit={(v) => void updateProfile({ runThresholdPaceSPerKm: v === null ? undefined : runPaceStored(v, units) })}
          unit={units === 'imperial' ? '/mi' : '/km'}
          aria-label="Threshold run pace"
          min={150}
          max={units === 'imperial' ? 1200 : 750}
        />
      </Field>
      <Field label="Swim threshold pace (CSS)" hint="Type it, or your 200 and 400 time trial times and it's worked out for you: (400 time − 200 time) ÷ 2, per 100.">
        <SwimCssInputs swimSPer100m={swimSPer100m} test={swimTest} />
      </Field>
    </Section>
  )
}

type SwimTest = NonNullable<ProfileEntry['swimCssTest']>
/** The CSS box's range, seconds per 100. */
const CSS_MIN_S = 50
const CSS_MAX_S = 300

/**
 * CSS, with a 200 and a 400 time trial beside it: with both times in, CSS is worked out and
 * saved with them. They show again only while they still give the CSS saved, in the units swum.
 */
function SwimCssInputs({ swimSPer100m, test }: { swimSPer100m: number | null; test: SwimTest | null }) {
  const units = useSettings((s) => s.units)
  const unit = units === 'imperial' ? 'yd' : 'm'
  const shownCss = swimSPer100m !== null ? swimPaceShown(swimSPer100m, units) : null
  const fromTest = test && test.unit === unit ? cssFromTrials(test.t200S, test.t400S) : null
  const saved = fromTest !== null && shownCss !== null && Math.abs(fromTest - shownCss) <= 1 ? test : null
  const [d200, setD200] = useState<string | null>(null)
  const [d400, setD400] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // a new save (or the CSS typed by hand, or the units switched) replaces whatever was typed here,
  // reset while rendering rather than by remounting, so the box being typed in keeps its focus
  const savedKey = saved ? `${saved.t200S}/${saved.t400S}/${unit}` : `none/${unit}`
  const [seenKey, setSeenKey] = useState(savedKey)
  if (seenKey !== savedKey) {
    setSeenKey(savedKey)
    setD200(null)
    setD400(null)
    setProblem(null)
  }
  const shown200 = d200 ?? (saved ? formatPace(saved.t200S) : '')
  const shown400 = d400 ?? (saved ? formatPace(saved.t400S) : '')
  const missing = !shown200.trim() !== !shown400.trim() ? (shown200.trim() ? '400' : '200') : null

  const commit = () => {
    if (d200 === null && d400 === null) return
    const a = shown200.trim()
    const b = shown400.trim()
    if (!a && !b) {
      setProblem(null)
      if (test) void updateProfile({ swimCssTest: undefined })
      return
    }
    const t200 = a ? parsePaceField(a) : null
    const t400 = b ? parsePaceField(b) : null
    if ((a && t200 === null) || (b && t400 === null)) {
      setProblem('Write each time as minutes:seconds, like 2:50.')
      return
    }
    setProblem(null)
    if (t200 === null || t400 === null) return // the other time is still to come
    const css = cssFromTrials(t200, t400)
    if (css === null) {
      setProblem('The 400 should take longer than the 200.')
      return
    }
    if (css < CSS_MIN_S || css > CSS_MAX_S) {
      setProblem(`Those give ${formatPace(css)} per 100, which can't be right: check the times.`)
      return
    }
    if (saved && saved.t200S === t200 && saved.t400S === t400) {
      setD200(null)
      setD400(null)
      return
    }
    void updateProfile({ swimCssSPer100m: swimPaceStored(css, units), swimCssTest: { t200S: t200, t400S: t400, unit } })
  }

  const box = (label: '200' | '400', shown: string, set: (v: string) => void) => (
    <label className="block">
      <span className="mb-1 block text-xs text-ink-dim">
        {label} {unit} time
      </span>
      <Input
        value={shown}
        placeholder="m:ss"
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        aria-label={`${label} ${unit} time trial`}
        data-testid={`swim-trial-${label}`}
        className={cn('w-20 font-display tabular', problem && 'border-bad')}
      />
    </label>
  )

  return (
    <div>
      {/* the two times wrap together under CSS where the row is narrow */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div>
          <span className="mb-1 block text-xs text-ink-dim">CSS</span>
          <PaceInput
            value={shownCss}
            // typed by hand, it no longer comes from the time trials
            onCommit={(v) => void updateProfile({ swimCssSPer100m: v === null ? undefined : swimPaceStored(v, units), swimCssTest: undefined })}
            unit={`/100${unit}`}
            aria-label="Swim threshold pace"
            min={CSS_MIN_S}
            max={CSS_MAX_S}
          />
        </div>
        <div className="flex gap-3">
          {box('200', shown200, setD200)}
          {box('400', shown400, setD400)}
        </div>
      </div>
      {problem ? (
        <p className="mt-1 text-xs text-bad">{problem}</p>
      ) : (
        missing && <p className="mt-1 text-xs text-ink-faint">Add your {missing} time and CSS fills in.</p>
      )}
    </div>
  )
}

/** A pace typed as minutes:seconds, saved when it reads right. Empty clears it. */
function PaceInput({ value, onCommit, unit, min, max, ...rest }: { value: number | null; onCommit: (s: number | null) => void; unit: string; min: number; max: number; 'aria-label': string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const shown = draft ?? (value !== null ? formatPace(value) : '')
  const commit = () => {
    if (draft === null) return
    if (!draft.trim()) {
      if (value !== null) onCommit(null)
      setDraft(null)
      setBad(false)
      return
    }
    const s = parsePaceField(draft)
    if (s === null || s < min || s > max) {
      setBad(true)
      return
    }
    if (s !== value) onCommit(s)
    setDraft(null)
    setBad(false)
  }
  return (
    <div>
      <div className="flex items-center gap-2">
        <Input {...rest} value={shown} placeholder="m:ss" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} className={cn('max-w-28 font-display tabular', bad && 'border-bad')} />
        <span className="text-sm text-ink-dim">{unit}</span>
      </div>
      {bad && <p className="mt-1 text-xs text-bad">Write it as minutes:seconds, like 4:15.</p>}
    </div>
  )
}

/** Your name and photo: your head on the home velodrome. Kept on this Mac. */
function ProfileSection() {
  const rider = useRider()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const name = draft ?? rider.name ?? ''
  const commit = () => {
    if (draft !== null) void saveRider({ name: draft })
    setDraft(null)
  }
  const choose = async (f: File | undefined) => {
    setError(null)
    if (!f) return
    try {
      await saveRider({ photo: await photoFromFile(f) })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Section title="You" description={`Optional. Your name and a photo put your own face on your rider lapping the velodrome on Home. They stay on ${THIS_DEVICE}, and in your CrankHog account when you sign in to one. They never go to an AI.`}>
      <Field label="Name">
        <Input
          value={name}
          maxLength={MAX_NAME}
          placeholder="What the app calls you"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          className="max-w-xs"
          data-testid="rider-name"
        />
      </Field>
      <Field label="Photo" hint="Any picture: the middle square is used, shrunk to a small thumbnail.">
        <div className="flex items-center gap-3">
          <div data-rot-skip className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-accent bg-panel-2 font-display font-bold" data-testid="rider-photo">
            {rider.photo ? <img src={rider.photo} alt="Your photo" className="size-full object-cover" /> : riderInitials(rider.name)}
          </div>
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => void choose(e.target.files?.[0]).finally(() => (e.target.value = ''))} data-testid="rider-photo-input" />
          <Button size="sm" onClick={() => file.current?.click()}>
            <ImagePlus className="size-3.5" /> {rider.photo ? 'Change photo' : 'Add a photo'}
          </Button>
          {rider.photo && (
            <Button size="sm" variant="ghost" onClick={() => void saveRider({ photo: null })}>
              Remove
            </Button>
          )}
        </div>
        {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      </Field>
    </Section>
  )
}

/**
 * A number field that saves when you press Enter or leave it, not on every
 * keystroke: a half-typed "1" would otherwise be saved as your threshold HR.
 * Out-of-range values are not saved and the field goes back to the stored one;
 * clearing it clears the value.
 */
function DraftNumber({
  value,
  onCommit,
  min,
  max,
  ...rest
}: { value: number | null; onCommit: (v: number | null) => void; min: number; max: number; unit?: string; step?: number; 'aria-label': string }) {
  const [draft, setDraft] = useState<number | null | undefined>(undefined)
  const commit = () => {
    if (draft === undefined) return
    if (draft === null || (draft >= min && draft <= max)) {
      if (draft !== value) onCommit(draft)
    }
    setDraft(undefined)
  }
  return (
    <NumberInput
      {...rest}
      value={draft === undefined ? value : draft}
      min={min}
      max={max}
      onChange={setDraft}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}
