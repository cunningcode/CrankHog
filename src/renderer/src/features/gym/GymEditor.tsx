import { useId, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, Replace, X } from 'lucide-react'
import { countText, exerciseName, SET_KIND_LABEL, SET_KINDS, setsText, toKg, weightValue, type GymSet, type SetKind, type WeightUnit } from '@core/gym/model'
import { currentExercise, type LiveExercise, type LiveSet } from '@core/gym/session'
import { exercisesFor, type SessionKind } from '@core/workout/exercises'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { Input } from '../../ui/form'

// The exercises of a gym session, each set a row to fill in and tick: in the session under way (GymPage) and in a log
// opened again (GymLogCard).

export type LastTimes = ReadonlyMap<string, { at: number; sets: GymSet[] }>

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** A number typed at the rider's pace: "82." isn't thrown away half way. Empty is unknown, not zero. */
function NumBox({ value, onValue, label, className, faded }: { value: number | undefined; onValue: (v: number | undefined) => void; label: string; className?: string; faded?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      inputMode="decimal"
      value={text ?? value?.toString() ?? ''}
      onFocus={(e) => {
        setText(value?.toString() ?? '')
        e.target.select()
      }}
      onBlur={() => setText(null)}
      onChange={(e) => {
        setText(e.target.value)
        const v = Number(e.target.value.trim().replace(',', '.'))
        if (e.target.value.trim() === '') onValue(undefined)
        else if (Number.isFinite(v) && v >= 0) onValue(v)
      }}
      aria-label={label}
      className={cn('px-1 text-center text-base tabular md:text-sm', faded && 'text-ink-dim', className)}
    />
  )
}

type Count = 'reps' | 'durationS' | 'distanceM'
const countOf = (s: GymSet): Count => (s.reps !== undefined ? 'reps' : s.durationS !== undefined ? 'durationS' : s.distanceM !== undefined ? 'distanceM' : s.target?.durationS !== undefined ? 'durationS' : s.target?.distanceM !== undefined ? 'distanceM' : 'reps')
const COUNT_LABEL: Record<Count, string> = { reps: 'Reps', durationS: 'Seconds', distanceM: 'Metres' }

/** A new set like the one before it, still to do. */
const another = (e: LiveExercise): LiveSet => {
  const last = e.sets.at(-1)
  return { ...(last ? { ...(last.reps !== undefined ? { reps: last.reps } : {}), ...(last.durationS !== undefined ? { durationS: last.durationS } : {}), ...(last.distanceM !== undefined ? { distanceM: last.distanceM } : {}), ...(last.weightKg !== undefined ? { weightKg: last.weightKg } : {}), ...(last.restS ? { restS: last.restS } : {}) } : { reps: 10, restS: 90 }), done: false }
}

export function GymEditor({ exercises, onChange, unit, kind = 'strength', last, onTick }: { exercises: LiveExercise[]; onChange: (e: LiveExercise[]) => void; unit: WeightUnit; kind?: SessionKind; last?: LastTimes; onTick?: (set: LiveSet, exercise: LiveExercise) => void }) {
  const listId = useId()
  const on = currentExercise(exercises)
  const [adding, setAdding] = useState('')
  const put = (i: number, e: LiveExercise | null) => onChange(exercises.flatMap((x, k) => (k === i ? (e ? [e] : []) : [x])))
  /** An exercise as it was last done, or three sets to start from. */
  const fresh = (words: string): LiveExercise => {
    const name = exerciseName(words)
    const before = last?.get(name.toLowerCase())?.sets.filter((s) => s.kind !== 'warmup')
    return { name, sets: before && before.length > 0 ? before.map(({ left: _l, target: _t, kind: k, ...s }) => ({ ...s, ...(k ? { kind: k } : {}), done: false })) : [1, 2, 3].map(() => ({ reps: 10, restS: 90, done: false })) }
  }
  const add = () => {
    if (!adding.trim()) return
    onChange([...exercises, fresh(adding)])
    setAdding('')
  }
  const move = (i: number, by: number) => {
    const next = [...exercises]
    const [e] = next.splice(i, 1)
    next.splice(i + by, 0, e!)
    onChange(next)
  }
  return (
    <div className="space-y-3">
      <datalist id={listId}>
        {exercisesFor(kind).map((e) => (
          <option key={e.label} value={e.label} />
        ))}
      </datalist>
      {exercises.map((e, i) => (
        <ExerciseCard
          key={`${i}:${e.name}`}
          exercise={e}
          unit={unit}
          listId={listId}
          current={i === on}
          turns={e.together === undefined ? '' : exercises.filter((x) => x !== e && x.together === e.together).map((x) => x.name).join(' and ')}
          last={last?.get(e.name.toLowerCase())}
          first={i === 0}
          end={i === exercises.length - 1}
          onChange={(x) => put(i, x)}
          onRemove={() => put(i, null)}
          onMove={(by) => move(i, by)}
          onSwap={(words) => {
            const s = fresh(words)
            // the sets done stay with what they were; the ones to do go to the new exercise, at its own weight
            const done = e.sets.filter((x) => x.done)
            const weightKg = last?.get(s.name.toLowerCase())?.sets.at(-1)?.weightKg
            const rest = e.sets.filter((x) => !x.done).map(({ weightKg: _w, target: _t, ...x }): LiveSet => ({ ...x, ...(weightKg !== undefined ? { weightKg } : {}) }))
            const swapped: LiveExercise = { name: s.name, sets: rest.length > 0 ? rest : s.sets, ...(e.together !== undefined ? { together: e.together } : {}) }
            onChange(exercises.flatMap((x, k) => (k !== i ? [x] : done.length > 0 ? [{ ...e, sets: done }, swapped] : [swapped])))
          }}
          onTick={onTick}
        />
      ))}
      <form
        className="flex gap-2"
        onSubmit={(ev) => {
          ev.preventDefault()
          add()
        }}
      >
        <Input value={adding} onChange={(ev) => setAdding(ev.target.value)} list={listId} placeholder="Add an exercise" aria-label="Add an exercise" className="text-base md:text-sm" data-testid="gym-add-name" />
        <Button type="submit" disabled={!adding.trim()} data-testid="gym-add">
          <Plus className="size-4" /> Add
        </Button>
      </form>
    </div>
  )
}

function ExerciseCard({ exercise: e, unit, listId, current, turns, last, first, end, onChange, onRemove, onMove, onSwap, onTick }: { exercise: LiveExercise; unit: WeightUnit; listId: string; current: boolean; turns: string; last?: { at: number; sets: GymSet[] }; first: boolean; end: boolean; onChange: (e: LiveExercise) => void; onRemove: () => void; onMove: (by: number) => void; onSwap: (words: string) => void; onTick?: (set: LiveSet, exercise: LiveExercise) => void }) {
  const [swapping, setSwapping] = useState<string | null>(null)
  const count = e.sets[0] ? countOf(e.sets[0]) : 'reps'
  const setAt = (i: number, patch: Partial<LiveSet>) => {
    const sets = e.sets.map((s, k) => {
      if (k === i) return { ...s, ...patch }
      // a new weight or count goes to the sets after it that still had the old one
      if (k < i || s.done || !('weightKg' in patch || count in patch)) return s
      const was = e.sets[i]!
      return { ...s, ...('weightKg' in patch && s.weightKg === was.weightKg ? { weightKg: patch.weightKg } : {}) }
    })
    onChange({ ...e, sets })
  }
  const swap = () => {
    if (swapping?.trim() && exerciseName(swapping) !== e.name) onSwap(swapping)
    setSwapping(null)
  }
  return (
    <section className={cn('rounded-2xl border bg-panel p-3 md:p-4', current ? 'border-accent/60' : 'border-line')} aria-label={e.name} data-testid="gym-exercise">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          {swapping === null ? (
            <h2 className="font-display text-base font-semibold leading-snug">{e.name}</h2>
          ) : (
            <form
              onSubmit={(ev) => {
                ev.preventDefault()
                swap()
              }}
            >
              <Input autoFocus value={swapping} onChange={(ev) => setSwapping(ev.target.value)} onBlur={swap} list={listId} placeholder={`In place of ${e.name}`} aria-label={`In place of ${e.name}`} className="h-9 text-base md:text-sm" data-testid="gym-swap-name" />
            </form>
          )}
          <p className="mt-0.5 text-xs text-ink-faint">
            {turns && <span className="block text-ink-dim">In turn with {turns}</span>}
            {last ? `Last time (${DAY.format(last.at)}): ${setsText(last.sets, unit)}` : 'First time logged here'}
            {e.note && <span className="block text-ink-dim">{e.note}</span>}
          </p>
        </div>
        <Button size="iconSm" variant="ghost" onClick={() => setSwapping('')} aria-label={`Swap ${e.name}`} title="Swap for another exercise" data-testid="gym-swap">
          <Replace className="size-3.5" />
        </Button>
        <Button size="iconSm" variant="ghost" disabled={first} onClick={() => onMove(-1)} aria-label={`Move ${e.name} up`} className="max-sm:hidden">
          <ArrowUp className="size-3.5" />
        </Button>
        <Button size="iconSm" variant="ghost" disabled={end} onClick={() => onMove(1)} aria-label={`Move ${e.name} down`}>
          <ArrowDown className="size-3.5" />
        </Button>
        <Button size="iconSm" variant="ghost" onClick={onRemove} aria-label={`Remove ${e.name}`}>
          <X className="size-3.5" />
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_2.75rem_1.5rem] items-center gap-x-1.5 gap-y-1.5">
        <span className="eyebrow text-center text-ink-faint">Set</span>
        <span className="eyebrow text-center text-ink-faint">{COUNT_LABEL[count]}</span>
        <span className="eyebrow text-center text-ink-faint">{unit}</span>
        <span className="eyebrow text-center text-ink-faint" title="Reps in reserve: how many more you had in you">
          Left
        </span>
        <span />
        <span />
        {e.sets.map((s, i) => {
          const c = countOf(s)
          const nth = `${e.name} set ${i + 1}`
          return (
            <div key={i} className="contents" data-testid="gym-set">
              <select value={s.kind ?? ''} onChange={(ev) => setAt(i, { kind: (ev.target.value || undefined) as SetKind | undefined })} aria-label={`${nth} kind`} title="Warm-up, max or drop set" className="no-drag h-10 w-full appearance-none rounded-lg bg-transparent text-center text-xs text-ink-dim focus:outline-accent">
                <option value="">{i + 1}</option>
                {SET_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {SET_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              <NumBox value={s[c]} onValue={(v) => setAt(i, { [c]: v === undefined ? undefined : Math.round(v) })} label={`${nth} ${COUNT_LABEL[c].toLowerCase()}`} faded={!s.done} />
              <NumBox value={s.weightKg === undefined ? undefined : weightValue(s.weightKg, unit)} onValue={(v) => setAt(i, { weightKg: v ? toKg(v, unit) : undefined })} label={`${nth} weight in ${unit}`} faded={!s.done} />
              <select value={s.left?.toString() ?? ''} onChange={(ev) => setAt(i, { left: ev.target.value === '' ? undefined : Number(ev.target.value) })} aria-label={`${nth} reps left`} className="no-drag h-10 w-full rounded-lg border border-line bg-panel-2 text-center text-sm text-ink-dim focus:border-accent focus:outline-none">
                <option value="">–</option>
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n === 5 ? '5+' : n}
                  </option>
                ))}
              </select>
              <Button
                size="icon"
                variant={s.done ? 'primary' : 'secondary'}
                // a set with nothing in it isn't one that was done
                disabled={!s.done && s[c] === undefined}
                aria-pressed={s.done}
                aria-label={s.done ? `${nth} done: ${countText(s)}` : `Mark ${nth} done`}
                onClick={() => {
                  setAt(i, { done: !s.done })
                  if (!s.done) onTick?.({ ...s, done: true }, e)
                }}
                className="justify-self-center"
                data-testid="gym-tick"
              >
                <Check className="size-4" />
              </Button>
              <button type="button" onClick={() => onChange({ ...e, sets: e.sets.filter((_, k) => k !== i) })} aria-label={`Remove ${nth}`} className="no-drag flex h-10 items-center justify-center rounded text-ink-faint hover:text-bad">
                <X className="size-3.5" />
              </button>
            </div>
          )
        })}
      </div>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => onChange({ ...e, sets: [...e.sets, another(e)] })} data-testid="gym-add-set">
        <Plus className="size-3.5" /> Add set
      </Button>
    </section>
  )
}
