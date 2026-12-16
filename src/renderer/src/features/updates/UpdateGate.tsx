import { useState, type ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import type { RequiredUpdate } from '@core/updates/required'
import { downloadUpdate, installUpdate, useRequiredUpdate } from '../../stores/updates'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { formatBytes } from './update-copy'

// What stands in for a new ride or the Community pages while an update waits (src/core/updates/required.ts): the
// version, and the one thing to do about it, download, wait or restart, right there. It holds the way in, never a
// page already open: an update arriving under one (a friend's ride being watched, a post half typed) is a bar over it.

type Gated = 'ride' | 'community'

const TITLE: Record<Gated, string> = {
  ride: 'Update to ride',
  community: 'Update to use Community',
}

/** The step's words and its button (or the download's progress). */
function Step({ update, compact }: { update: RequiredUpdate; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true)
    void fn().finally(() => setBusy(false))
  }
  if (update.step === 'downloading') {
    return (
      <div className={cn('flex items-center gap-3', compact ? 'w-full sm:w-64' : 'w-full max-w-sm')} data-testid="update-gate-progress">
        <div
          className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-panel-3"
          role="progressbar"
          aria-label={`Downloading CrankHog ${update.version}`}
          aria-valuenow={update.percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${update.percent}%` }} />
        </div>
        <span className="font-display text-xs tabular-nums text-ink-dim">
          {update.percent} %{update.bytes !== null && ` of ${formatBytes(update.bytes)}`}
        </span>
      </div>
    )
  }
  if (update.step === 'download') {
    return (
      <Button variant="primary" size={compact ? 'sm' : undefined} disabled={busy} onClick={() => run(downloadUpdate)} data-testid="update-gate-download">
        <Download className="size-3.5" /> Download update
      </Button>
    )
  }
  return (
    <Button variant="primary" size={compact ? 'sm' : undefined} disabled={busy || update.installing} onClick={() => run(installUpdate)} data-testid="update-gate-restart">
      {update.installing ? 'Installing…' : 'Restart to update'}
    </Button>
  )
}

/** What happens next, with the download's size where the updater knows it. */
function nextWords(update: RequiredUpdate): string {
  const size = update.bytes === null ? '' : ` (${formatBytes(update.bytes)})`
  if (update.step === 'download') return `Automatic updates are off, so it hasn’t downloaded yet${size}.`
  if (update.step === 'downloading') return `It’s downloading${size}. Restart when it’s done; it takes a few seconds.`
  if (update.installing) return 'Installing. CrankHog quits and opens again in a moment.'
  return 'It’s downloaded. CrankHog quits, installs it and opens again.'
}

/** The full panel: on the Ride page in the picker's place, and over the Community pages. */
export function UpdateGate({ what, update }: { what: Gated; update: RequiredUpdate }) {
  return (
    <section className="rounded-2xl border border-accent/40 bg-accent/5 p-5" aria-labelledby="update-gate-title" data-testid="update-gate">
      <h2 id="update-gate-title" className="font-display text-xl font-bold">
        {TITLE[what]}
      </h2>
      <p className="mt-1 max-w-prose text-sm text-ink-dim">
        CrankHog {update.version} is out. New rides and Community wait for it, so everyone’s app counts rides, race lines and Hogbucks the same way.
      </p>
      <p className="mt-1 max-w-prose text-sm text-ink-dim" aria-live="polite">
        {nextWords(update)}
      </p>
      <div className="mt-4">
        <Step update={update} />
      </div>
    </section>
  )
}

const BAR_WORDS: Record<Gated, { title: string; text: string }> = {
  ride: { title: 'Update to ride.', text: 'recording waits for it' },
  community: { title: 'Update for Community.', text: 'the next Community page waits for it' },
}

/**
 * A bar with the update: in the free ride's start button's place (the trainer still shows live, but recording waits
 * for it), and over a Community page that was open before the update came.
 */
export function UpdateGateBar({ update, what = 'ride', className }: { update: RequiredUpdate; what?: Gated; className?: string }) {
  const words = BAR_WORDS[what]
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3 md:px-5', className)} data-testid={what === 'ride' ? 'update-gate' : 'update-bar'}>
      <div className="text-sm">
        <span className="font-semibold">{words.title} </span>
        <span className="text-ink-dim">
          CrankHog {update.version} is out, and {words.text}.{update.step === 'downloading' && ' Restart when it’s downloaded.'}
        </span>
      </div>
      <Step update={update} compact />
    </div>
  )
}

/**
 * The page, or the update every Community page waits for. Checks for a new version on the way in when it's due.
 * Holds the way in: a page opened with nothing waiting stays up when an update comes, with the bar over it, until
 * the rider goes to another Community page. Never while a ride records: the update can't install until it ends.
 */
export function CommunityUpdateGate({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const community = path.startsWith('/community')
  const update = useRequiredUpdate({ check: community })
  // the Community page on screen that opened with nothing waiting (its tabs are the same page); another page, or
  // coming back to this one later, is another way in
  const [letIn, setLetIn] = useState<string | null>(null)
  const admitted = community && (update === null || letIn === path) ? path : null
  if (admitted !== letIn) setLetIn(admitted)
  if (!community || !update) return children
  if (letIn === path) {
    return (
      <>
        <div className="mx-auto max-w-6xl px-4 pt-6 md:px-8 md:pt-14">
          <UpdateGateBar update={update} what="community" />
        </div>
        {children}
      </>
    )
  }
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-6 md:px-8 md:pt-14">
      <UpdateGate what="community" update={update} />
    </div>
  )
}
