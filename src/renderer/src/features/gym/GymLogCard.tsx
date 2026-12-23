import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { doneSets, setsText, volumeKg, weightText } from '@core/gym/model'
import { addSaid, currentExercise, logOf, reopen, type LiveExercise } from '@core/gym/session'
import { weightUnit } from '@core/units'
import { countOnce, gymLogOf, gymSessions, lastTimes, saveGymLog, watchTwin } from '../../db/gym-repo'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { GymEditor } from './GymEditor'
import { wordsToSets } from './read-words'
import { SayBox } from './SayBox'

/**
 * A gym session's sets, on its activity. One logged with only its time (typed in, or from a watch, whose sets
 * CrankHog doesn't read) can have them added after.
 */
export function GymLogCard({ activity: a, className = 'mt-4' }: { activity: { id: string; startedAt: number }; className?: string }) {
  const unit = weightUnit(useSettings((s) => s.weightUnit))
  const log = useLiveQuery(() => gymLogOf(a.id), [a.id])
  const sessions = useLiveQuery(() => gymSessions(), [])
  const twin = useLiveQuery(() => watchTwin(a.id), [a.id])
  const [draft, setDraft] = useState<LiveExercise[] | null>(null)
  if (log === undefined) return null
  const volume = log ? volumeKg(log) : null
  const save = async () => {
    const next = logOf(draft!, log?.routine)
    await saveGymLog(a.id, next && log?.app ? { ...next, app: log.app } : next)
    setDraft(null)
  }
  return (
    <Card className={className} data-testid="gym-log">
      <CardHeader
        title="Sets"
        subtitle={log ? [volume !== null ? `${weightText(volume, unit)} lifted in all` : null, log.app ? `From ${log.app}` : null].filter(Boolean).join(' · ') || undefined : 'What you lifted, so your coach can tell a heavy leg day from an easy one.'}
        actions={
          !draft && (
            <Button size="sm" variant={log ? 'ghost' : 'secondary'} onClick={() => setDraft(log ? reopen(log) : [])} data-testid="gym-log-edit">
              {log ? 'Edit' : 'Add sets'}
            </Button>
          )
        }
      />
      <CardBody>
        {twin && !draft && (
          <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ink-dim" data-testid="gym-twin">
            {twin.name}, from your watch, is the same session, so its load counts twice.
            <Button size="sm" onClick={() => void countOnce(a.id)}>
              Count only the watch’s
            </Button>
          </p>
        )}
        {draft ? (
          <div className="space-y-3">
            <SayBox
              label="Say what you did"
              placeholder="Back squat 3x8 at 185. Plank 3x45s"
              action="Add"
              testid="gym-log-say"
              onSay={async (words) => {
                const r = await wordsToSets(words, unit, draft)
                if ('error' in r) return r.error
                setDraft(addSaid(draft, r.said, currentExercise(draft)))
                return null
              }}
            />
            <GymEditor exercises={draft} onChange={setDraft} unit={unit} last={lastTimes(sessions ?? [], a.startedAt)} />
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => void save()} data-testid="gym-log-save">
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          log && (
            <ul className="space-y-1.5 text-sm">
              {log.exercises.map((e, i) => {
                const done = doneSets(e)
                const missed = e.sets.length - done.length
                return (
                  <li key={i}>
                    <span className="font-medium">{e.name}</span> <span className="tabular text-ink-dim">{done.length > 0 ? setsText(done, unit) : 'skipped'}</span>
                    {missed > 0 && done.length > 0 && <span className="text-ink-faint"> · {missed} skipped</span>}
                    {e.note && <span className="block text-xs text-ink-faint">{e.note}</span>}
                  </li>
                )
              })}
            </ul>
          )
        )}
      </CardBody>
    </Card>
  )
}
