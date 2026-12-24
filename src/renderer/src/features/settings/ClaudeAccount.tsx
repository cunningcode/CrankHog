import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Copy } from 'lucide-react'
import type { ClaudeStatus } from '@cloud/claude'
import type { ClaudeOp } from '@shared/ipc/contract'
import { useCloud } from '../../cloud/runtime'
import { hostOf } from '../../mcp/asked'
import { deviceZone } from '../../mcp/zone'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import { Field, Section, Switch } from '../../ui/form'
import { ClaudeChanges } from './ClaudeChanges'

// Settings → Connections → Claude on the web and your phone. The rider adds
// CrankHog's address in Claude once; Claude opens this page in the web app
// (supabase/functions/claude `authorize`), where the rider, signed in, says yes
// or no. From then on every Claude of theirs has it, with no CrankHog open. The
// Mac's add-on for Claude Desktop is its own card (ClaudeSection.tsx).

async function claude<T>(op: ClaudeOp): Promise<T> {
  const r = await bridge().invoke('claude', op)
  if (!r.ok) throw new Error(r.error ?? 'CrankHog’s server didn’t answer.')
  return r.data as T
}

/** A sign-in Claude asked for, kept while the rider signs in to CrankHog first: this tab only. */
const KEPT = 'crankhog.claude.asked'

/** What Claude asked for, from the web app's address (in its fragment, so it went to no server). */
function askedInUrl(): string | null {
  if (typeof window === 'undefined') return null
  const here = /[?&]claude=([A-Za-z0-9_-]{1,4000})(?:&|$)/.exec(window.location.hash)?.[1] ?? null
  try {
    if (here) sessionStorage.setItem(KEPT, here)
    return here ?? sessionStorage.getItem(KEPT)
  } catch {
    return here
  }
}

function forgetAsked(): void {
  try {
    sessionStorage.removeItem(KEPT)
  } catch {
    // private mode: it was never kept
  }
}

const NAME = { claude: 'Claude', 'claude-code': 'Claude Code' } as const
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const words = (e: unknown) => (e instanceof Error && e.message ? e.message : 'CrankHog’s server didn’t answer.')

export function ClaudeAccount() {
  const cloud = useCloud((s) => s.status)
  const signedIn = cloud.available && cloud.signedIn
  const navigate = useNavigate()
  const [status, setStatus] = useState<ClaudeStatus | null>(null)
  const [asked, setAsked] = useState(askedInUrl)
  const [allow, setAllow] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [unready, setUnready] = useState(false)
  const live = useRef(true)

  const refresh = async () => {
    const s = await claude<ClaudeStatus>({ op: 'status' })
    if (live.current) setStatus(s)
  }
  useEffect(() => {
    live.current = true
    // offline, or a server this isn't on yet
    if (signedIn) void refresh().then(() => live.current && setUnready(false), () => live.current && setUnready(true))
    return () => {
      live.current = false
    }
  }, [signedIn])

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await f()
    } catch (e) {
      if (live.current) setMsg(words(e))
    } finally {
      if (live.current) setBusy(false)
    }
  }
  const done = () => {
    forgetAsked()
    setAsked(null)
    void navigate({ to: '/settings', search: { tab: 'connections' }, replace: true })
  }
  const yes = () =>
    act(async () => {
      const { url } = await claude<{ url: string }>({ op: 'approve', asked: asked!, changes: allow, zone: deviceZone() })
      done()
      window.location.assign(url)
    })

  const title = 'Claude on the web and your phone'
  const description = 'Ask Claude about your training, change your calendar and build plans together from claude.ai or the Claude app, with CrankHog closed. It works through your CrankHog account.'

  if (!signedIn) {
    return (
      <Section title={title} description={description}>
        <Field label={asked ? 'Claude is asking to connect' : 'Connect'} hint={cloud.available ? (asked ? 'Sign in here first, then come back to Settings → Connections to say yes.' : 'Claude reads what your account has synced, so it needs one.') : 'This build has no CrankHog account to connect through.'}>
          {cloud.available && (
            <div className="pt-1">
              <Button size="sm" variant={asked ? 'primary' : undefined} onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="claude-sign-in">
                Sign in to CrankHog first
              </Button>
            </div>
          )}
        </Field>
      </Section>
    )
  }

  const host = asked ? hostOf(asked) : null
  const thisComputer = host === 'localhost' || host === '127.0.0.1'
  return (
    <Section title={title} description={description}>
      {asked && (
        <div className="my-2 space-y-3 rounded-xl border border-line bg-panel-2 p-4 text-sm" role="alertdialog" aria-label="Claude is asking to connect" data-testid="claude-asking">
          <p className="font-medium">{thisComputer ? 'Claude Code' : 'Claude'} is asking to connect to your CrankHog.</p>
          <p className="text-ink-dim">
            It will see what your coach sees: your rides and other sports, thresholds, plans and calendar, and your recovery if you let your coach see it. Never your name, nothing from Strava, and nothing from Garmin Connect.
          </p>
          <Switch checked={allow} onChange={setAllow} label={allow ? 'It can make changes too' : 'It can only read'} />
          <p className="text-xs text-ink-faint">
            {host ? `Saying yes takes you back to ${host}.` : 'This request can’t be read.'} {thisComputer ? 'Only say yes if you started this from Claude Code on this computer just now.' : 'Only say yes if you started this from Claude just now.'}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={busy || !host} onClick={() => void yes()} data-testid="claude-allow">
              Connect
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                done()
                setMsg('Not connected. You can close Claude’s sign-in.')
              }}
              data-testid="claude-refuse"
            >
              No
            </Button>
          </div>
        </div>
      )}
      <Field label="Add it in Claude" hint="On claude.ai in a browser, open Customize → Connectors → Add custom connector and paste this address. Claude brings you back here to say yes. After that it’s in the Claude app on your phone too.">
        {!status && unready && <p className="pt-2 text-sm text-ink-dim">CrankHog’s server isn’t answering for this just now. Try again later.</p>}
        {status && (
          <div className="flex items-start gap-2 pt-1">
            <code className="block min-w-0 flex-1 break-all rounded-lg bg-panel-2 px-3 py-2 font-mono text-xs text-ink-dim" data-testid="claude-address">
              {status.address}
            </code>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Copy the address"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(status.address)
                  .then(() => setCopied(true))
                  .catch(() => undefined)
              }
            >
              <Copy className="size-4" /> {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}
      </Field>
      {status && status.links.length > 0 && (
        <>
          <Field label="Connected">
            <ul className="space-y-2 pt-2" data-testid="claude-links">
              {status.links.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 text-good" /> {NAME[l.client]}
                    <span className="text-xs text-ink-faint">{l.usedAt ? `last used ${day(l.usedAt)}` : `since ${day(l.connectedAt)}`}</span>
                  </span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => (await claude({ op: 'unlink', id: l.id }), refresh()))}>
                    Disconnect
                  </Button>
                </li>
              ))}
            </ul>
          </Field>
          <Field label="Claude can make changes" hint="To the calendar, workouts, days off, events, thresholds and plans. Claude asks you before each one, and you can undo any of them below. Off: Claude only reads.">
            <Switch checked={status.changes} disabled={busy} onChange={(v) => void act(async () => (await claude({ op: 'changes', on: v }), refresh()))} label={status.changes ? 'On' : 'Off'} />
          </Field>
        </>
      )}
      {/* on the Mac they're listed on the Claude card above, wherever Claude made them */}
      {__CRANKHOG_WEB__ && <ClaudeChanges />}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status" data-testid="claude-message">
          {msg}
        </div>
      )}
    </Section>
  )
}
