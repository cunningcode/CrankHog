import { useEffect, useState, type FormEvent } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { DEFAULT_PROFILE_ID, MAX_PROFILE_NAME, MAX_PROFILES, profileLabel, type DeviceProfile } from '@core/profiles/registry'
import { THIS_DEVICE } from '../../platform/where'
import { createProfile, loadProfiles, removeProfile, renameProfile, switchToProfile, useProfiles } from '../../profiles/store'
import { riderInitials } from '../../db/rider'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Input, Section } from '../../ui/form'
import { cn } from '../../ui/cn'

// Settings → Athlete & FTP → Profiles: everyone who rides on this device with a CrankHog of
// their own. The list itself lives outside every profile (src/core/profiles).

const RESTART = __CRANKHOG_WEB__ ? 'reloads CrankHog' : 'starts CrankHog again'

export function ProfilesSection() {
  const state = useProfiles((s) => s.state)
  const switching = useProfiles((s) => s.switching)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [removing, setRemoving] = useState<DeviceProfile | null>(null)

  useEffect(() => {
    void loadProfiles()
  }, [])

  if (!state) return null
  const full = state.profiles.length >= MAX_PROFILES

  const add = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await createProfile(name)
    setBusy(false)
    if (!r.ok) return setMsg({ text: r.problem ?? 'Couldn’t add the profile.', bad: true })
    setMsg({ text: `Added ${name.trim()}. Switch to it to set it up: its FTP, its coach, and its own CrankHog account if they have one.` })
    setName('')
  }
  const open = async (id: string) => {
    setMsg(null)
    const r = await switchToProfile(id)
    if (!r.ok) setMsg({ text: r.problem ?? 'Couldn’t switch profiles.', bad: true })
  }
  const remove = async (p: DeviceProfile) => {
    setBusy(true)
    const r = await removeProfile(p.id)
    setBusy(false)
    setRemoving(null)
    setMsg(r.ok ? { text: `Removed ${profileLabel(p)}.` } : { text: r.problem ?? 'Couldn’t remove the profile.', bad: true })
  }

  return (
    <Section
      title="Profiles"
      description={`Everyone who rides on ${THIS_DEVICE} can have a profile of their own: their own rides, FTP, calendar, coach, settings, connections and CrankHog account. Switching ${RESTART}.`}
    >
      <ul className="space-y-2 py-3" data-testid="profiles-list">
        {state.profiles.map((p) => (
          <ProfileRow
            key={p.id}
            profile={p}
            open={p.id === state.current}
            busy={busy || !!switching}
            switching={switching === p.id}
            onSwitch={() => void open(p.id)}
            onRemove={() => setRemoving(p)}
            onMessage={setMsg}
          />
        ))}
      </ul>
      <form className="flex flex-wrap items-center gap-2 py-3" onSubmit={(e) => void add(e)}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_PROFILE_NAME}
          placeholder="Their name"
          aria-label="New profile’s name"
          className="w-56"
          disabled={full || busy}
          data-testid="new-profile-name"
        />
        <Button type="submit" size="sm" disabled={full || busy || !name.trim()} data-testid="add-profile">
          <Plus className="size-3.5" /> Add profile
        </Button>
        <p className="w-full text-xs text-ink-faint">
          {full
            ? `That’s the most profiles one device keeps (${MAX_PROFILES}).`
            : `A new profile starts empty, apart from ${THIS_DEVICE}’s trainer and sensors, window and update settings.`}
        </p>
      </form>
      {msg && (
        <p className={cn('py-3 text-sm', msg.bad ? 'text-bad' : 'text-ink-dim')} role={msg.bad ? 'alert' : 'status'}>
          {msg.text}
        </p>
      )}
      <Dialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing ? `Remove ${profileLabel(removing)}?` : 'Remove profile?'}
        description={
          __CRANKHOG_WEB__
            ? 'Its rides, settings and files on this device are deleted, and that can’t be undone. A CrankHog account it signed in to keeps its own copy.'
            : 'Its rides, settings and files go to the Trash, where you can get them back. A CrankHog account it signed in to keeps its own copy.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Keep it
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => removing && void remove(removing)} data-testid="confirm-remove-profile">
              Remove
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </Section>
  )
}

function ProfileRow({
  profile,
  open,
  busy,
  switching,
  onSwitch,
  onRemove,
  onMessage,
}: {
  profile: DeviceProfile
  open: boolean
  busy: boolean
  switching: boolean
  onSwitch: () => void
  onRemove: () => void
  onMessage: (m: { text: string; bad?: boolean } | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(profile.name ?? '')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const r = await renameProfile(profile.id, draft)
    if (!r.ok) return onMessage({ text: r.problem ?? 'Couldn’t rename the profile.', bad: true })
    setEditing(false)
  }
  return (
    <li className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2', open ? 'border-accent/60 bg-accent/10' : 'border-line bg-panel-2')} data-testid={`profile-${profile.id}`}>
      <span data-rot-skip className="grid size-8 shrink-0 place-items-center rounded-full border border-accent bg-panel font-display text-[10px] font-bold text-ink" aria-hidden>
        {riderInitials(profile.name)}
      </span>
      {editing ? (
        <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => void save(e)}>
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_PROFILE_NAME} aria-label="Profile name" className="min-w-0 flex-1" autoFocus />
          <Button type="submit" size="sm" disabled={!draft.trim()}>
            Save
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate font-medium text-ink">{profileLabel(profile)}</span>
          {open ? (
            <span className="eyebrow text-accent">Open now</span>
          ) : (
            <Button size="sm" variant="primary" disabled={busy} onClick={onSwitch} data-testid={`switch-to-${profile.id}`}>
              {switching ? 'Switching…' : 'Switch'}
            </Button>
          )}
          <Button size="sm" variant="ghost" aria-label={`Rename ${profileLabel(profile)}`} title="Rename" onClick={() => (setDraft(profile.name ?? ''), setEditing(true))}>
            <Pencil className="size-3.5" />
          </Button>
          {!open && profile.id !== DEFAULT_PROFILE_ID && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onRemove} data-testid={`remove-${profile.id}`}>
              Remove
            </Button>
          )}
        </>
      )}
    </li>
  )
}
