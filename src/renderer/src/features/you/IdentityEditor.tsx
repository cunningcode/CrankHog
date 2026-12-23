// Your name and photo, changed where they show: on your own profile. The same two as Settings → Athlete & FTP.
import { useRef, useState, type ReactNode } from 'react'
import { DropdownMenu } from 'radix-ui'
import { Camera, ImagePlus, Pencil, Trash2 } from 'lucide-react'
import { WORDS_REFUSED } from '@cloud/community'
import { hasBlockedWords } from '@core/community/filter'
import { saveIdentity } from '../../community/identity'
import { MAX_NAME, photoFromFile, useRider } from '../../db/rider'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'

const item = 'flex cursor-default select-none items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-panel-2 pointer-coarse:py-3'
const face = 'group relative block rounded-full'

/** Your photo (`children`) as a button: it picks a picture, or offers to change or remove the one there. */
export function PhotoEditor({ children }: { children: ReactNode }) {
  const { photo } = useRider()
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const pick = () => file.current?.click()
  const save = async (next: () => Promise<string | null>) => {
    setError(null)
    try {
      await saveIdentity({ photo: await next() })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const badge = (
    <span className="absolute -bottom-0.5 -right-0.5 grid size-7 place-items-center rounded-full border border-line-strong bg-panel text-ink-dim group-hover:text-ink">
      <Camera className="size-3.5" />
    </span>
  )
  return (
    <div className="w-20 shrink-0">
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Photo file"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void save(() => photoFromFile(f))
        }}
        data-testid="profile-photo-input"
      />
      {photo ? (
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger className={face} aria-label="Change your photo" data-testid="profile-photo">
            {children}
            {badge}
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className="z-50 min-w-44 rounded-xl border border-line-strong bg-panel p-1 shadow-xl">
              <DropdownMenu.Item className={item} onSelect={pick}>
                <ImagePlus className="size-4 text-ink-faint" /> Change photo
              </DropdownMenu.Item>
              <DropdownMenu.Item className={item} onSelect={() => void save(() => Promise.resolve(null))} data-testid="profile-photo-remove">
                <Trash2 className="size-4 text-ink-faint" /> Remove photo
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <button type="button" className={face} onClick={pick} aria-label="Add a photo" data-testid="profile-photo">
          {children}
          {badge}
        </button>
      )}
      {error && (
        <p className="mt-2 text-xs text-bad" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** Your name (`children`, as the profile shows it) as the page's heading, edited in place. */
export function NameEditor({ children }: { children: ReactNode }) {
  const { name } = useRider()
  // null while it isn't being edited
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    setDraft(null)
    setError(null)
  }
  const save = async () => {
    const v = (draft ?? '').trim()
    if (hasBlockedWords(v)) return setError(WORDS_REFUSED)
    try {
      if (v !== (name ?? '')) await saveIdentity({ name: v || null })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  if (draft === null)
    return (
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="min-w-0 break-words font-display text-3xl font-bold">{children}</h1>
        <Button size="iconSm" variant="ghost" className="shrink-0 pointer-coarse:size-11" onClick={() => setDraft(name ?? '')} aria-label="Change your name" data-testid="profile-name-edit">
          <Pencil className="size-3.5" />
        </Button>
      </div>
    )
  return (
    <div className="max-w-md">
      <div className="flex flex-wrap gap-2">
        <Input
          value={draft}
          maxLength={MAX_NAME}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
            else if (e.key === 'Escape') close()
          }}
          placeholder="Your name"
          aria-label="Your name"
          autoFocus
          className="min-w-40 flex-1"
          data-testid="profile-name"
        />
        <div className="flex gap-2">
          <Button size="md" variant="primary" onClick={() => void save()}>
            Save
          </Button>
          <Button size="md" variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </div>
      {error && (
        <p className="mt-1 text-xs text-bad" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
