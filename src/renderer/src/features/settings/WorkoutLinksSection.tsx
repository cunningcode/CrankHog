import { useEffect, useState } from 'react'
import { Check, Copy, Plus, Trash2 } from 'lucide-react'
import type { WorkoutLink } from '@cloud/workout-links'
import type { WorkoutLinkOp } from '@shared/ipc/contract'
import { useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import { Field, Input, Section } from '../../ui/form'
import { formatDate } from '../../ui/format'

// Settings → Connections → Other workout apps: a link a rider gives another app of theirs, which then sends each
// workout it finishes here with its sets (supabase/functions/workouts, docs/WORKOUTS-API.md).

async function links<T>(op: WorkoutLinkOp): Promise<T> {
  const r = await bridge().invoke('workoutLinks', op)
  if (!r.ok) throw new Error(r.error ?? 'CrankHog’s server didn’t answer.')
  return r.data as T
}

export function WorkoutLinksSection() {
  const cloud = useCloud((s) => s.status)
  const signedIn = cloud.available && cloud.signedIn
  const [list, setList] = useState<WorkoutLink[] | null>(null)
  const [name, setName] = useState('')
  /** The link just made: shown once, since only its hash is kept. */
  const [made, setMade] = useState<{ name: string; link: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!signedIn) return
    let live = true
    links<WorkoutLink[]>({ op: 'list' })
      .then((l) => live && setList(l))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [signedIn])

  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      setList(await links<WorkoutLink[]>({ op: 'list' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const make = () =>
    act(async () => {
      const n = name.trim()
      const { link } = await links<{ link: string }>({ op: 'create', name: n })
      setMade({ name: n, link })
      setCopied(false)
      setName('')
    })
  const copy = () =>
    void navigator.clipboard
      ?.writeText(made!.link)
      .then(() => setCopied(true))
      .catch(() => setError('Couldn’t copy it. Select the link and copy it yourself.'))

  return (
    <Section title="Other workout apps" description="Give another app a link and it can send the workouts you finish there, with their sets, so your calendar and coach have them. It can’t read anything here.">
      {!signedIn ? (
        <p className="py-3 text-sm text-ink-dim">Sign in under Account first: workouts come through your CrankHog account.</p>
      ) : (
        <>
          {list?.map((l) => (
            <Field key={l.id} label={l.name} hint={l.lastUsedAt ? `Last heard from ${formatDate(l.lastUsedAt)}` : `Made ${formatDate(l.createdAt)}, not used yet`}>
              {removing === l.id ? (
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  It can send no more. What it sent stays.
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void act(() => links({ op: 'remove', id: l.id })).then(() => setRemoving(null))} data-testid="workout-link-remove-yes">
                    Remove
                  </Button>
                </span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setRemoving(l.id)} data-testid="workout-link-remove">
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              )}
            </Field>
          ))}
          {made && (
            <div className="my-3 rounded-xl border border-accent/50 bg-panel-2 p-3" data-testid="workout-link-made">
              <p className="text-sm font-medium">Paste this in {made.name}</p>
              <p className="mt-0.5 text-xs text-ink-dim">It’s shown this once. Anyone who has it can add workouts to your CrankHog, so give it to that app only.</p>
              <div className="mt-2 flex gap-2">
                <Input readOnly value={made.link} onFocus={(e) => e.target.select()} aria-label="The link" className="font-mono text-xs" data-testid="workout-link" />
                <Button onClick={copy}>
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          )}
          <Field label="New link" hint="Name the app it’s for.">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (name.trim()) void make()
              }}
            >
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Pushup Pro" aria-label="The app’s name" className="max-w-56" data-testid="workout-link-name" />
              <Button type="submit" disabled={busy || !name.trim()} data-testid="workout-link-make">
                <Plus className="size-4" /> Make a link
              </Button>
            </form>
          </Field>
        </>
      )}
      {error && (
        <p role="alert" className="py-2 text-sm text-bad">
          {error}
        </p>
      )}
    </Section>
  )
}
