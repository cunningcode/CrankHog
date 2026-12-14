import { useState, type FormEvent } from 'react'
import { ArrowLeftRight, Download, Plus } from 'lucide-react'
import { MAX_PROFILE_NAME, MAX_PROFILES, profileLabel } from '@core/profiles/registry'
import { PRIVACY_URL, TERMS_URL } from '@core/support/contact'
import { Wordmark } from '../../brand/Wordmark'
import { bridge } from '../../platform/bridge'
import { createProfile, loadProfiles, profilesStore, switchToProfile, useProfiles } from '../../profiles/store'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { ContactEmail } from '../support/ContactEmail'
import { saveBackup } from '../settings/save-backup'
import { TierBadge } from './AccountButton'
import { SignInForm } from './SignInForm'

// The iPhone app's sign-in, in place of the app while the open profile has no
// CrankHog account signed in (hosted-gate.ts decides). It signs up and signs
// in by the emailed code, as Settings → Account does (SignInForm), and switches
// profile or adds one, since each profile signs in on its own. A rider who
// can't get in can write to the developer, and save a backup of what's here.

export function HostedGate() {
  const state = useProfiles((s) => s.state)
  const switching = useProfiles((s) => s.switching)
  const [adding, setAdding] = useState(false)
  const several = (state?.profiles.length ?? 0) > 1
  const open = state?.profiles.find((p) => p.id === state.current)

  return (
    <main className="h-full overflow-y-auto bg-bg px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]" data-testid="hosted-gate">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-5">
        <Wordmark className="h-10 w-auto text-ink" />
        <div className="space-y-2">
          <h1 className="flex flex-wrap items-center gap-2 font-display text-2xl font-bold">
            Sign in to ride <TierBadge tier="hosted" />
          </h1>
          <p className="text-sm text-ink-dim">
            The iPhone app keeps everything in your own CrankHog account: it’s free, and it syncs your rides, workouts, plans and settings with every device you sign in on. A new email address makes a new
            account.
          </p>
          {several && open && <p className="text-sm text-ink-dim">Signing in for {profileLabel(open)}.</p>}
        </div>

        <SignInForm onAddProfile={() => setAdding(true)} />

        {adding && <AddProfile onCancel={() => setAdding(false)} />}

        {several && (
          <Button
            variant="secondary"
            className="self-start"
            disabled={!!switching}
            onClick={() => {
              void loadProfiles()
              profilesStore.setState({ asking: true })
            }}
            data-testid="hosted-gate-switch"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden /> Switch profile
          </Button>
        )}

        <WayOut />

        <div className="flex flex-wrap gap-x-4 border-t border-line pt-4 text-xs">
          <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: PRIVACY_URL })}>
            Privacy
          </button>
          <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: TERMS_URL })}>
            Community terms
          </button>
        </div>
      </div>
    </main>
  )
}

/** Can't sign in: who to write to, and a backup of everything on this profile, as Settings → Data & backup saves one. */
function WayOut() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const backup = async () => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await saveBackup())
    } catch (e) {
      setMsg(`Backup failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2 text-sm text-ink-dim" data-testid="hosted-gate-way-out">
      <p>
        Can’t sign in? Write to <ContactEmail subject="Signing in to CrankHog" />. Everything already on this iPhone stays here, and a backup keeps a copy of it.
      </p>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void backup()} data-testid="hosted-gate-backup">
        <Download className="size-3.5" aria-hidden /> Save a backup
      </Button>
      {msg && <p role="status">{msg}</p>}
    </div>
  )
}

/** Someone else signing in on this profile, which holds another rider's things: a profile of their own, opened at once. */
function AddProfile({ onCancel }: { onCancel: () => void }) {
  const full = useProfiles((s) => (s.state?.profiles.length ?? 0) >= MAX_PROFILES)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const add = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    const made = await createProfile(name)
    // the new profile opens (the app reloads into it), to sign in on its own
    const r = made.ok && made.id ? await switchToProfile(made.id) : made
    setBusy(false)
    if (!r.ok) setProblem(r.problem ?? 'Couldn’t add the profile.')
  }
  if (full) return <p className="text-sm text-ink-dim">This iPhone has as many profiles as it keeps ({MAX_PROFILES}). Switch to one of them instead.</p>
  return (
    <form className="space-y-2 rounded-xl border border-line bg-panel p-4" onSubmit={(e) => void add(e)} data-testid="hosted-gate-add-profile">
      <p className="text-sm">A profile of their own keeps their rides apart from this one’s. It opens once it’s made, ready to sign in.</p>
      <div className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_PROFILE_NAME} placeholder="Their name" aria-label="New profile’s name" className="max-w-xs" disabled={busy} />
        <Button type="submit" size="md" variant="primary" disabled={busy || !name.trim()}>
          <Plus className="size-3.5" aria-hidden /> Add profile
        </Button>
        <Button size="md" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
      {problem && (
        <p className="text-sm text-bad" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}
