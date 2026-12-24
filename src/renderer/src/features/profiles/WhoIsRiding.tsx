import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeftRight } from 'lucide-react'
import { profileLabel } from '@core/profiles/registry'
import { riderInitials, useRider } from '../../db/rider'
import { THIS_DEVICE } from '../../platform/where'
import { loadProfiles, profilesStore, renameProfile, startProfiles, switchToProfile, useProfiles } from '../../profiles/store'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { cn } from '../../ui/cn'

// "Who's riding?": at launch on a device with more than one profile, and from
// the switch button beside the rider's name at the foot of the sidebar. The
// profile already open is a choice like any other; closing it keeps that one.

/** `manage`: offer Manage profiles (Settings); not while the iPhone's sign-in stands in place of the app, where Settings can't open. */
export function WhoIsRiding({ manage = true }: { manage?: boolean } = {}) {
  const navigate = useNavigate()
  const state = useProfiles((s) => s.state)
  const asking = useProfiles((s) => s.asking)
  const switching = useProfiles((s) => s.switching)
  const rider = useRider()
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    void startProfiles()
  }, [])

  // the first profile takes its rider's name once they have one, so the list says who it is
  const current = state?.profiles.find((p) => p.id === state.current)
  const unnamed = current && current.name === null ? current.id : null
  useEffect(() => {
    if (unnamed && rider.name) void renameProfile(unnamed, rider.name)
  }, [unnamed, rider.name])

  if (!state || !asking) return null

  const choose = async (id: string) => {
    setProblem(null)
    const r = await switchToProfile(id)
    if (!r.ok) setProblem(r.problem ?? 'Couldn’t switch profiles.')
  }
  const openSettings = () => {
    profilesStore.setState({ asking: false })
    void navigate({ to: '/settings', search: { tab: 'profiles' } })
  }
  const going = switching ? state.profiles.find((p) => p.id === switching) : null

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // closing it keeps the profile that's open
        if (!open && !switching) void choose(state.current)
      }}
      title="Who’s riding?"
      description={`Each profile on ${THIS_DEVICE} keeps its own rides, settings and account.`}
      footer={
        manage ? (
          <Button variant="ghost" onClick={openSettings} disabled={!!switching}>
            Manage profiles
          </Button>
        ) : undefined
      }
    >
      <div className="grid gap-2" data-testid="who-is-riding">
        {state.profiles.map((p) => {
          const open = p.id === state.current
          const label = profileLabel(p)
          return (
            <button
              key={p.id}
              type="button"
              disabled={!!switching}
              onClick={() => void choose(p.id)}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60',
                open ? 'border-accent/60 bg-accent/10' : 'border-line bg-panel-2 hover:border-line-strong hover:bg-panel-3',
              )}
              data-testid={`profile-choice-${p.id}`}
            >
              <span data-rot-skip className="grid size-9 shrink-0 place-items-center rounded-full border border-accent bg-panel font-display text-xs font-bold text-ink" aria-hidden>
                {riderInitials(p.name)}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{label}</span>
              {open && <span className="eyebrow text-accent">Open now</span>}
            </button>
          )
        })}
        {going && <p className="text-sm text-ink-dim">Opening {profileLabel(going)}…</p>}
        {problem && (
          <p className="text-sm text-bad" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** Beside the rider's name at the foot of the sidebar, when there's more than one profile. */
export function SwitchProfileButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={cn('grid place-items-center text-ink-dim transition-colors hover:bg-panel-2 hover:text-ink', className)}
      title="Switch profile"
      aria-label="Switch profile"
      onClick={() => {
        void loadProfiles()
        profilesStore.setState({ asking: true })
      }}
      data-testid="switch-profile"
    >
      <ArrowLeftRight className="size-3.5" aria-hidden />
    </button>
  )
}
