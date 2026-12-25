import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Check, SkipForward } from 'lucide-react'
import type { WeightUnit } from '@core/gym/model'
import { addSaid, currentExercise, logOf, routineChanges, type LiveExercise, type LiveSet } from '@core/gym/session'
import { weightUnit } from '@core/units'
import { EFFORT_LABEL, EFFORTS, type Effort } from '@core/sport/load'
import { playBeep } from '../../audio/beeps'
import { finishGym, gymNow, gymSessions, keepGymNow, lastTimes, openGym, saveRoutine, type GymNow } from '../../db/gym-repo'
import { track } from '../../usage/track'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, Input } from '../../ui/form'
import { formatDuration } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { useNow } from '../../ui/useNow'
import { GymEditor } from './GymEditor'
import { wordsToSets } from './read-words'
import { SayBox } from './SayBox'

// A gym session as it's done: the routine's sets to fill in and tick (or an empty page to add to), last time's numbers
// beside each exercise, a rest clock after each set, and a box to say or type what was done. Kept on this device as it
// goes, so a reload or a locked phone loses nothing, and finished as an ordinary activity with its sets beside it.

export function GymPage() {
  const { routine } = useSearch({ from: '/gym' })
  const navigate = useNavigate()
  const [session, setSession] = useState<GymNow | null>(null)
  /** Another session was under way when this one was opened: which to go on with. */
  const [other, setOther] = useState<GymNow | null>(null)
  useEffect(() => {
    let live = true
    const kept = gymNow()
    void (async () => {
      if (kept && routine !== undefined && kept.routineId !== routine) return live && setOther(kept)
      const s = kept ?? (await openGym(routine))
      if (!live) return
      if (!kept) keepGymNow(s)
      setSession(s)
    })()
    return () => {
      live = false
    }
  }, [routine])

  if (other)
    return (
      <div className="mx-auto max-w-2xl px-4 pb-10 md:px-8">
        <PageHeader title="Gym" />
        <section className="rounded-2xl border border-line bg-panel p-5" data-testid="gym-other">
          <h2 className="font-display text-lg font-semibold">{other.name} is still under way</h2>
          <p className="mt-1 text-sm text-ink-dim">Go on with it, or leave it and start the one you just opened. A session you leave isn’t saved.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setSession(other)
                setOther(null)
              }}
              data-testid="gym-go-on"
            >
              Go on with it
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                void openGym(routine).then((s) => {
                  keepGymNow(s)
                  setSession(s)
                  setOther(null)
                })
              }
            >
              Leave it and start this one
            </Button>
          </div>
        </section>
      </div>
    )
  if (!session) return null
  return (
    <Under
      session={session}
      onChange={(s) => {
        keepGymNow(s)
        setSession(s)
      }}
      onGone={() => {
        keepGymNow(null)
        void navigate({ to: '/calendar' })
      }}
    />
  )
}

function Under({ session: s, onChange, onGone }: { session: GymNow; onChange: (s: GymNow) => void; onGone: () => void }) {
  const unit = weightUnit(useSettings((x) => x.weightUnit))
  const volume = useSettings((x) => (x.beeps.enabled ? x.beeps.volume : 0))
  const now = useNow(1000)
  const [rest, setRest] = useState<{ from: number; until: number } | null>(null)
  const startRest = (s: number) => {
    const from = Date.now()
    setRest({ from, until: from + s * 1000 })
  }
  const [finishing, setFinishing] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [heard, setHeard] = useState<string | null>(null)
  const sessions = useLiveQuery(() => gymSessions(), [])
  const last = useMemo(() => lastTimes(sessions ?? [], s.startedAt), [sessions, s.startedAt])
  const put = (exercises: LiveExercise[]) => onChange({ ...s, exercises })
  const done = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0)
  const all = s.exercises.reduce((n, e) => n + e.sets.length, 0)
  const on = currentExercise(s.exercises)

  const beeped = useRef<number | null>(null)
  useEffect(() => {
    if (!rest || now < rest.until || beeped.current === rest.until) return
    beeped.current = rest.until
    if (volume > 0) playBeep('go', volume)
  }, [now, rest, volume])

  const say = async (words: string): Promise<string | null> => {
    const r = await wordsToSets(words, unit, s.exercises)
    if ('error' in r) return r.error
    const next = addSaid(s.exercises, r.said, on)
    put(next)
    const n = r.said.reduce((k, e) => k + e.sets.length, 0)
    setHeard(`${n} set${n === 1 ? '' : 's'} in: ${r.said.map((e) => e.name ?? s.exercises[on!]!.name).join(', ')}.${r.unclear ? ` ${r.unclear}` : ''}`)
    const restS = r.said.at(-1)?.sets.at(-1)?.restS ?? next[currentExercise(next) ?? 0]?.sets.find((x) => x.done)?.restS
    if (restS) startRest(restS)
    return null
  }
  const left = rest ? Math.ceil((rest.until - Math.max(now, rest.from)) / 1000) : 0

  return (
    <div className="mx-auto max-w-2xl px-4 pb-10 md:px-8" data-testid="gym-page">
      <PageHeader
        title={s.name}
        subtitle={`${formatDuration(Math.max(0, Math.round((now - s.startedAt) / 1000)))} · ${all > 0 ? `${done} of ${all} sets` : 'Add an exercise, or say what you did'}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => (done > 0 ? setLeaving(true) : onGone())} data-testid="gym-leave">
              Leave
            </Button>
            <Button variant="primary" onClick={() => setFinishing(true)} disabled={done === 0} data-testid="gym-finish">
              <Check className="size-4" /> Finish
            </Button>
          </>
        }
      />
      <section className="mb-4 rounded-2xl border border-line bg-panel p-3 md:p-4" aria-label="Say what you did">
        <SayBox label="Say what you did" placeholder={on === null ? 'Back squat 3x8 at 185, two left' : `${shortName(s.exercises[on]!.name)}: “8 at 185, two left”`} action="Log" onSay={say} testid="gym-say" />
        {heard && (
          <p role="status" className="mt-2 text-xs text-ink-dim" data-testid="gym-heard">
            {heard} Check it below.
          </p>
        )}
      </section>
      <GymEditor
        exercises={s.exercises}
        onChange={put}
        unit={unit}
        kind={s.kind}
        last={last}
        onTick={(set: LiveSet, e) => {
          setHeard(null)
          // in a superset the rest comes after the round, which is where the steps put it
          const restS = set.restS ?? (e.together === undefined ? 90 : undefined)
          if (restS) startRest(restS)
          else setRest(null)
        }}
      />
      {rest && (
        <div className="sticky bottom-3 z-20 mt-4" data-testid="gym-rest">
          <div className="flex items-center gap-2 rounded-2xl border border-line-strong bg-panel-2 px-4 py-2 shadow-lg">
            <span className="flex-1" role="timer" aria-label="Rest">
              <span className="eyebrow text-ink-faint">{left > 0 ? 'Rest' : 'Go'}</span>
              <span className="block font-display text-2xl font-bold leading-none tabular">{left > 0 ? formatDuration(left) : `+${formatDuration(-left)}`}</span>
            </span>
            <Button size="sm" onClick={() => setRest({ ...rest, until: rest.until - 15_000 })} aria-label="15 seconds less">
              −15
            </Button>
            <Button size="sm" onClick={() => setRest({ ...rest, until: Math.max(rest.until, Date.now()) + 15_000 })} aria-label="15 seconds more">
              +15
            </Button>
            <Button size="iconSm" variant="ghost" onClick={() => setRest(null)} aria-label="Close the rest clock">
              <SkipForward className="size-4" />
            </Button>
          </div>
        </div>
      )}
      {leaving && (
        <Dialog
          open
          onOpenChange={(o) => !o && setLeaving(false)}
          title="Leave without saving?"
          description={`The ${done} set${done === 1 ? '' : 's'} you’ve done will be lost. To save them, finish instead.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setLeaving(false)}>
                Stay
              </Button>
              <Button variant="danger" onClick={onGone} data-testid="gym-leave-yes">
                Leave
              </Button>
            </>
          }
        >
          <p className="text-sm text-ink-dim">Going to another page is fine: the session waits here until you finish or leave it.</p>
        </Dialog>
      )}
      {finishing && <Finish session={s} unit={unit} now={now} onClose={() => setFinishing(false)} onSaved={onGone} />}
    </div>
  )
}

/** An exercise's name in the box's two lines, with room left for the example: a circuit's can be a whole list. */
const shortName = (name: string) => (name.length > 24 ? `${name.slice(0, 22).trimEnd()}…` : name)

type Keep = 'today' | 'routine' | 'new'

function Finish({ session: s, unit, now, onClose, onSaved }: { session: GymNow; unit: WeightUnit; now: number; onClose: () => void; onSaved: () => void }) {
  const [minutes, setMinutes] = useState(() => String(Math.max(1, Math.round((now - s.startedAt) / 60_000))))
  const [effort, setEffort] = useState<Effort>('moderate')
  const [notes, setNotes] = useState('')
  const [name, setName] = useState(s.name)
  const [keep, setKeep] = useState<Keep>('today')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const changes = useMemo(() => (s.routineId ? routineChanges(s.planned, s.exercises, unit) : []), [s, unit])
  const skipped = logOf(s.exercises)?.exercises.reduce((n, e) => n + e.sets.filter((x) => x.skipped).length, 0) ?? 0
  const save = async () => {
    const min = Number(minutes)
    if (!Number.isFinite(min) || min < 1 || min > 24 * 60) return setError('How long was it, in minutes?')
    const title = name.trim() || 'Gym'
    setBusy(true)
    setError(null)
    try {
      // the routine first: if that can't be saved, nothing is, and the session is still here
      let routineId = s.routineId
      if (keep !== 'today') {
        const r = await saveRoutine({ ...(keep === 'routine' ? { id: s.routineId } : {}), name: title, kind: s.kind, exercises: s.exercises, unit })
        if (!r.ok) return setError(r.error)
        routineId = r.workout.id
      }
      await finishGym({ ...s, name: title, ...(routineId ? { routineId } : {}) }, { durationS: Math.round(min * 60), effort, notes })
      track('gym.log')
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Finish"
      description={skipped > 0 ? `${skipped} planned set${skipped === 1 ? '' : 's'} not ticked: they’ll show as skipped.` : 'It goes on your calendar with its sets, and your coach can see it.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back to it
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy} data-testid="gym-save">
            Save
          </Button>
        </>
      }
    >
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Name" data-testid="gym-name" />
      </Field>
      <Field label="How hard" hint="All in all. It sets the load that counts toward your week.">
        <Segmented ariaLabel="How hard" value={effort} onChange={setEffort} options={EFFORTS.map((e) => ({ value: e, label: EFFORT_LABEL[e] }))} className="flex-wrap" />
      </Field>
      <Field label="Minutes">
        <Input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" className="max-w-28 tabular" />
      </Field>
      <Field label="Notes">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="Left knee a bit stiff" aria-label="Notes" />
      </Field>
      {(changes.length > 0 || !s.routineId) && (
        <Field label={s.routineId ? 'You changed the routine' : 'Do it again?'} hint={s.routineId ? 'A set cut short or skipped isn’t counted as a change.' : 'Saved, it’s under Other on the Workouts page, to do again or plan on a day.'}>
          {changes.length > 0 && (
            <ul className="mb-2 list-disc space-y-0.5 pl-4 text-xs text-ink-dim" data-testid="gym-changes">
              {changes.slice(0, 8).map((c) => (
                <li key={c}>{c}</li>
              ))}
              {changes.length > 8 && <li>And {changes.length - 8} more</li>}
            </ul>
          )}
          <Segmented
            ariaLabel="What to do with the changes"
            value={keep}
            onChange={setKeep}
            className="flex-wrap"
            size="sm"
            options={[
              { value: 'today', label: 'Just today' },
              ...(s.routineId ? [{ value: 'routine' as const, label: `Update ${s.name.length > 18 ? 'the routine' : s.name}`, hint: 'And the days it’s planned on, from tomorrow' }] : []),
              { value: 'new', label: s.routineId ? 'Save as a new one' : 'Save it as a routine' },
            ]}
          />
        </Field>
      )}
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </Dialog>
  )
}
