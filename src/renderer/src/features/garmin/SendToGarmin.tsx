import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Info, Loader2, Send } from 'lucide-react'
import { db } from '../../db/db'
import { bridge } from '../../platform/bridge'
import { garminTakesWorkouts } from '../../plan/garmin-push'
import { libraryChangedSince, LIBRARY_SENT_PREFIX, sendLibraryToGarmin, type LibrarySent, type LibraryWorkoutRef } from '../../plan/garmin-library'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'

// Send to Garmin for a workout in the library: a card in the builder, a button beside Send to Zwift in the Workouts
// page's dialog (`inline`, Ray, December 2026), a row in the sessions panel. Shown only
// while the rider's Garmin Connect is connected and lets CrankHog send workouts. It goes into the rider's Garmin
// Connect workouts, with no day (plan/garmin-library.ts); the card says when it's there and when it has changed since,
// and Garmin's notice and privacy link sit under the button (Garmin's agreement §4.5: say where it goes, link Garmin's
// privacy policy, send only when asked).

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/** Whether Garmin Connect takes workouts from this rider now: null while asking. */
function useGarminTakesWorkouts(): boolean | null {
  const [takes, setTakes] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void garminTakesWorkouts().then((ok) => live && setTakes(ok))
    return () => {
      live = false
    }
  }, [])
  return takes
}

export interface SendToGarminProps {
  /** The saved workout; null when it hasn't been saved yet (a new one in the builder). */
  target: LibraryWorkoutRef | null
  /** Changes whenever the saved workout does, so "changed since you sent it" is worked out again. */
  revision?: unknown
  /** The builder has changes that aren't saved: sending saves them first. */
  dirty?: boolean
  /** Sending saves first though nothing was edited (the builder writes the stored file its own way). */
  mustSave?: boolean
  /** Saves what the builder has open, and says what was saved (null: it couldn't be). */
  saveFirst?: () => Promise<LibraryWorkoutRef | null>
  /** Why it can't go yet (problems in the builder). */
  blocked?: string
  /** A bike workout: its power goes in watts from this FTP. */
  ftpW?: number
  /**
   * `card`: the builder's side column. `row`: under a dialog's buttons. `inline`: a quiet button among others in a
   * wrapping flex row, its status and Garmin's notice on a line of their own under them (`basis-full`); the notice is
   * open until the workout has been sent once, then folds behind an i beside the button.
   */
  layout?: 'card' | 'row' | 'inline'
  /** It can be deleted here (not a built-in workout), which takes Garmin's copy too. */
  deletable?: boolean
}

export function SendToGarmin({ target, revision, dirty = false, mustSave = false, saveFirst, blocked, ftpW, layout = 'card', deletable = true }: SendToGarminProps) {
  const takes = useGarminTakesWorkouts()
  const sent = useLiveQuery(async () => (target ? (((await db().kv.get(`${LIBRARY_SENT_PREFIX}${target.id}`))?.value as LibrarySent | undefined) ?? null) : null), [target?.id])
  // whether what's saved would go differently from what was sent, and for which workout and send that was worked out
  const [check, setCheck] = useState<{ for: string; changed: boolean } | null>(null)
  const checkKey = target && sent ? `${target.id}|${sent.hash}` : null
  const changed = !!checkKey && check?.for === checkKey && check.changed
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSent, setJustSent] = useState(false)
  // the inline layout's notice folds behind an i by the button (Ray, December 2026), but stays open until this workout
  // has gone to Garmin once, so nobody sends without seeing it (agreement §4.5); null: the rider hasn't touched the i
  const [noticeOpen, setNoticeOpen] = useState<boolean | null>(null)
  const showNotice = noticeOpen ?? sent === null

  useEffect(() => {
    let live = true
    // nothing sent: nothing to be out of date (`stale` needs `sent`)
    if (!target || !sent) return
    const key = `${target.id}|${sent.hash}`
    void libraryChangedSince(target, sent)
      .then((c) => live && setCheck({ for: key, changed: c }))
      .catch(() => live && setCheck({ for: key, changed: false }))
    return () => {
      live = false
    }
    // `revision` is what changes when the saved workout does
  }, [target, sent, revision, ftpW])

  if (!takes) return null

  const send = async () => {
    setBusy(true)
    setError(null)
    setJustSent(false)
    try {
      const ref = dirty || mustSave || !target ? await saveFirst?.() : target
      if (!ref) return
      await sendLibraryToGarmin(ref)
      setJustSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // sending saves first: say so (an old session gains its kind line, which can send its planned copies again)
  const saving = dirty || mustSave || !target
  const label = sent ? (saving ? 'Save and send again' : 'Send to Garmin again') : saving ? 'Save and send to Garmin' : 'Send to Garmin'
  // an edit since the send (saved or not) wins over "Sent", which only says what just happened
  const stale = !!sent && (changed || dirty)
  const status = error ? (
    <p className="text-xs text-bad" data-testid="garmin-send-error">
      {error}
    </p>
  ) : stale ? (
    <p className="text-xs text-warn" data-testid="garmin-send-stale">
      {dirty ? 'You’ve changed it since you sent it' : ftpW !== undefined ? 'It, or your FTP, has changed since you sent it' : 'It’s changed since you sent it'} on {DAY.format(sent!.at)}. Send it again to replace Garmin’s copy.
    </p>
  ) : justSent ? (
    <p className="text-xs text-good" data-testid="garmin-send-done">
      Sent. It’s in your Garmin Connect workouts: send it to your watch or bike computer, or put it on a day, there.
    </p>
  ) : sent ? (
    <p className="text-xs text-ink-dim" data-testid="garmin-send-there">
      In your Garmin Connect workouts since {DAY.format(sent.at)}.
    </p>
  ) : null
  const notice = (
    <p className="text-[11px] text-ink-faint">
      Puts it in your Garmin Connect workouts, where you can send it to your watch or bike computer, or put it on a day{ftpW !== undefined ? `, with the power in watts from your FTP now (${ftpW} W)` : ''}. Its name, steps and notes go to Garmin, where{' '}
      <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: 'https://www.garmin.com/privacy/connect' })}>
        Garmin’s privacy policy
      </button>{' '}
      applies. Don’t send it if something, such as a law or an employer’s rules, stops you putting data in Garmin Connect.{sent && deletable ? ' Deleting it here takes it out of Garmin Connect too.' : ''}
    </p>
  )
  if (layout === 'inline') {
    return (
      <>
        <span className="inline-flex items-center">
          <Button size="sm" variant="ghost" disabled={busy || !!blocked} onClick={() => void send()} title={blocked} data-testid="garmin-send">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} {label}
          </Button>
          <Button
            size="iconSm"
            variant="ghost"
            aria-label="What Send to Garmin does"
            title="What goes to Garmin, and Garmin's privacy policy"
            aria-expanded={showNotice}
            onClick={() => setNoticeOpen(!showNotice)}
            data-testid="garmin-send-info"
          >
            <Info className="size-4" />
          </Button>
        </span>
        {(status || showNotice) && (
          <div className="order-last basis-full space-y-1 pl-3 pt-1" data-testid="garmin-send-row">
            {status}
            {showNotice && notice}
          </div>
        )}
      </>
    )
  }
  const button = (
    <Button className={cn(layout === 'card' && 'w-full')} disabled={busy || !!blocked} onClick={() => void send()} title={blocked} data-testid="garmin-send">
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} {label}
    </Button>
  )

  if (layout === 'row') {
    return (
      <div className="space-y-1.5" data-testid="garmin-send-row">
        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow text-ink-faint">Garmin Connect</span>
          {button}
        </div>
        {status}
        {notice}
      </div>
    )
  }
  return (
    <section className="space-y-2.5 rounded-2xl border border-line bg-panel p-4" aria-label="Garmin Connect" data-testid="garmin-send-card">
      <div className="font-display text-sm font-semibold">Garmin Connect</div>
      {button}
      {status}
      {notice}
    </section>
  )
}
