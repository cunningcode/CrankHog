import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { WeightUnit } from '@core/gym/model'
import { routineText, setsToDo } from '@core/gym/session'
import { draftFromText, type SessionDraft } from '@core/multisport/draft'
import { parseSession } from '@core/multisport/parse'
import { hasAi, wordsToRoutine } from './read-words'
import { SayBox } from './SayBox'

/**
 * "Describe a workout" for a gym session: said or typed any way, it opens in
 * the builder to check. With a session open (`current`, its text), a change
 * asked for ("swap squats for leg press") is made to it. Shown only with AI.
 */
export function DescribeRoutine({ unit, current, onDrafted }: { unit: WeightUnit; current: string | null; onDrafted: (d: SessionDraft, model: string | null) => void }) {
  const [on, setOn] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void hasAi().then((v) => live && setOn(v))
    return () => {
      live = false
    }
  }, [])
  if (!on) return null
  const say = async (words: string): Promise<string | null> => {
    setNote(null)
    const now = current ? setsToDo(parseSession('Session.txt', current).sections) : undefined
    const r = await wordsToRoutine(words, unit, now)
    if ('error' in r) return r.error
    const d = draftFromText(routineText({ ...r.value, unit }))
    if ('error' in d) return `The AI’s session can’t be built as it is: ${d.error}`
    setNote(r.unclear)
    onDrafted(d.draft, r.model)
    return null
  }
  return (
    <section className="rounded-2xl border border-line bg-panel p-4" aria-label="Describe a workout" data-testid="gym-describe">
      <div className="flex items-center gap-2 font-display text-base font-semibold">
        <Sparkles className="size-4 text-accent" aria-hidden /> {current ? 'Say what to change, or describe another' : 'Describe a workout'}
      </div>
      <p className="mb-3 mt-0.5 text-xs text-ink-dim">Your AI writes it here for you to check. Nothing is saved until you press Save.</p>
      <SayBox label="Describe the workout you want" placeholder={current ? 'Swap squats for leg press, and add a plank' : 'Push day: bench 4x8 at 155, then dumbbell press and dips as a superset, three rounds'} action="Write it" onSay={say} testid="gym-describe-say" />
      {note && <p className="mt-2 text-xs text-ink-dim">{note}</p>}
    </section>
  )
}
