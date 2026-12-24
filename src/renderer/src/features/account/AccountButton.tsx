import { useState } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { RefreshCw } from 'lucide-react'
import { formatWeight, weightUnit } from '@core/units'
import { currentProfile } from '../../db/athlete-repo'
import { useFtp } from '../../db/use-athlete'
import { riderInitials, useRider } from '../../db/rider'
import { syncNow, useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { cn } from '../../ui/cn'
import { useTier, type Tier } from './tier'
import { badgeText } from '../../app/nav'
import { useWardrobe } from '../../wardrobe/store'
import { clearPresence } from '../../community/presence'
import { useProfileName, useProfiles } from '../../profiles/store'
import { SwitchProfileButton } from '../profiles/WhoIsRiding'

// Who's riding, at the foot of the sidebar (and in More on a phone): the
// rider's face and name, and which kind of CrankHog they have. Both are free.
// Local keeps everything on this device; Hosted is signed in to a CrankHog
// account and syncs. It opens the account and athlete at a glance.

const TIER_TEXT: Record<Tier, { label: string; title: string }> = {
  local: { label: 'Local', title: 'Local: everything stays on this device' },
  hosted: { label: 'Hosted', title: 'Hosted: synced to your CrankHog account' },
}

export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  // the iPhone app is never Local (it needs an account, hosted-gate.ts): a build without a cloud project shows no tier
  if (tier === 'local' && isNative()) return null
  const t = TIER_TEXT[tier]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase leading-4 tracking-wide',
        tier === 'hosted' ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line-strong bg-panel-2 text-ink-dim',
        className,
      )}
      title={t.title}
      data-testid="tier-badge"
    >
      {t.label}
    </span>
  )
}

function Face({ size }: { size: 'sm' | 'lg' }) {
  const rider = useRider()
  return (
    <span data-rot-skip
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full border-accent bg-panel-2 font-display font-bold text-ink',
        size === 'sm' ? 'size-6 border text-[9px]' : 'size-14 border-2 text-base',
      )}
      aria-hidden
    >
      {rider.photo ? <img src={rider.photo} alt="" className="size-full object-cover" /> : riderInitials(rider.name)}
    </span>
  )
}

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3 py-2">
      <div className="eyebrow">{label}</div>
      <div className="font-display text-xl font-bold tabular-nums">
        {value}
        {unit && <span className="ml-1 text-xs font-semibold text-ink-dim">{unit}</span>}
      </div>
    </div>
  )
}

/** The account and the athlete at a glance, with the way to change either. */
export function AccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const rider = useRider()
  const tier = useTier()
  const status = useCloud((s) => s.status)
  const syncing = useCloud((s) => s.syncing) || status.syncing
  const error = useCloud((s) => s.lastError) ?? status.lastError
  const last = Math.max(useCloud((s) => s.lastSyncAt) ?? 0, status.lastSyncAt ?? 0)
  const ftp = useFtp()
  const profile = useLiveQuery(() => currentProfile(), [])
  const units = useSettings((s) => s.weightUnit)
  const [busy, setBusy] = useState(false)

  const go = (tab: string) => {
    onOpenChange(false)
    void navigate({ to: '/settings', search: { tab } })
  }
  const signOut = async () => {
    setBusy(true)
    try {
      await clearPresence()
      await bridge().invoke('cloud.signOut', {})
    } finally {
      setBusy(false)
    }
  }
  const weight = profile?.weightKg

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Your account">
      <div className="space-y-5" data-testid="account-dialog">
        <div className="flex items-center gap-4">
          <Face size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-display text-2xl font-bold">{rider.name ?? 'You'}</span>
              <TierBadge tier={tier} />
            </div>
            {/* a sign-in kept on an iPhone that can't reach the account just now is Hosted, with no email to show yet */}
            <div className="truncate text-sm text-ink-dim">{tier === 'hosted' ? (status.email ?? 'Waiting to reach your account.') : 'Everything stays on this device.'}</div>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="eyebrow">Athlete</div>
            <Button size="sm" variant="ghost" onClick={() => go('athlete')}>
              Edit
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="FTP" value={ftp.known ? String(Math.round(ftp.ftpW)) : '—'} unit={ftp.known ? 'W' : undefined} />
            <Stat label="Weight" value={weight ? formatWeight(weight, units) : '—'} unit={weight ? weightUnit(units) : undefined} />
            <Stat label="W/kg" value={ftp.known && weight ? (ftp.ftpW / weight).toFixed(2) : '—'} />
          </div>
          {!ftp.known && <p className="mt-2 text-xs text-ink-faint">No FTP yet: set one or take a test in Athlete & FTP.</p>}
        </div>

        {tier === 'hosted' ? (
          <div>
            <div className="eyebrow mb-2">Sync</div>
            <div className="flex flex-wrap items-center gap-3 text-sm text-ink-dim" data-testid="account-sync">
              <span>{syncing ? 'Syncing…' : error ? error : last ? `Up to date, last synced ${when(last)}.` : 'Waiting for the first sync.'}</span>
              <Button size="sm" variant="ghost" disabled={syncing} onClick={() => void syncNow()}>
                <RefreshCw className={syncing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Sync now
              </Button>
            </div>
          </div>
        ) : (
          status.available && (
            <div className="rounded-xl border border-line bg-panel-2 p-4 text-sm">
              <p className="text-ink-dim">
                Go <TierBadge tier="hosted" className="mx-0.5" /> to keep everything in your own CrankHog account and on every device you sign in on. It’s free too, and nothing here changes.
              </p>
              <Button size="sm" variant="primary" className="mt-3" onClick={() => go('account')} data-testid="account-sign-in">
                Sign in or sign up
              </Button>
            </div>
          )
        )}

        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {status.available && (
            <Button size="sm" onClick={() => go('account')}>
              Account settings
            </Button>
          )}
          {tier === 'hosted' && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void signOut()}>
              Sign out
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  )
}

/**
 * The rider and their tier, as a row: the sidebar's foot, or a tile in More. It opens the You page (their profile and
 * the Wardrobe), with a count of wardrobe unlocks they haven't looked at yet.
 */
export function AccountRow({ onClick, className }: { onClick?: () => void; className?: string }) {
  const rider = useRider()
  // a profile whose rider hasn't named themselves yet goes by the profile's name
  const profileName = useProfileName()
  const name = rider.name ?? profileName
  const tier = useTier()
  const fresh = useWardrobe((s) => s.fresh.length)
  const here = useRouterState({ select: (s) => s.location.pathname.startsWith('/you') })
  return (
    <Link
      to="/you"
      onClick={onClick}
      // the page's own background last, so it shows the rider is there whatever the row's resting one
      className={cn('flex min-w-0 items-center gap-2 text-left', className, here && 'bg-panel-3')}
      aria-label={`${name ?? 'You'}: your profile and Locker${fresh > 0 ? `, ${fresh} new` : ''}${tier === 'local' && isNative() ? '' : `, ${TIER_TEXT[tier].label}`}`}
      data-testid="account-button"
    >
      <Face size="sm" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{name ?? 'You'}</span>
      {fresh > 0 ? (
        <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-on-accent" aria-label={`${fresh} new`}>
          {badgeText(fresh)}
        </span>
      ) : (
        <TierBadge tier={tier} />
      )}
    </Link>
  )
}

/** At the foot of the sidebar, under Report a bug and Bike fund. */
export function AccountLink() {
  // with more than one profile on this device, the way to switch sits beside the rider
  const several = useProfiles((s) => (s.state?.profiles.length ?? 0) > 1)
  if (!several) return <AccountRow className="no-drag mx-2 mb-3 rounded-lg border border-line px-3 py-2 hover:bg-panel-2" />
  return (
    <div className="no-drag mx-2 mb-3 flex items-stretch rounded-lg border border-line">
      <AccountRow className="min-w-0 flex-1 rounded-l-lg px-3 py-2 hover:bg-panel-2" />
      <SwitchProfileButton className="w-8 shrink-0 rounded-r-lg border-l border-line" />
    </div>
  )
}
