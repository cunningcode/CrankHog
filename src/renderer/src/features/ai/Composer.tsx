import { useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { ArrowUp, ImagePlus, Square, X } from 'lucide-react'
import { MAX_IMAGES } from '@core/ai/images'
import { photoUrl, picturesIn } from '../../ai/chat-photos'
import type { ChatPhotoRow } from '../../db/db'
import { Button } from '../../ui/Button'

/** A phone's Enter key makes a new line and its thumb presses Send; a keyboard's Enter sends, with Shift for a new line. */
const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Where the rider writes: it grows with what's in it, to about eight lines, then scrolls. Pictures wait above the words until sent. */
export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onEditLast,
  running,
  placeholder,
  photos,
  onAddPhotos,
  onRemovePhoto,
  ref,
}: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onStop: () => void
  /** ↑ in an empty box: the last message comes back to change. */
  onEditLast?: () => void
  running: boolean
  placeholder: string
  photos: readonly ChatPhotoRow[]
  onAddPhotos: (files: File[]) => void
  onRemovePhoto: (id: string) => void
  ref: RefObject<HTMLTextAreaElement | null>
}) {
  const [thumbs] = useState(touch)
  const file = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, ref])
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
      className="rounded-3xl border border-line-strong bg-panel p-2 shadow-lg transition-colors focus-within:border-accent"
    >
      {photos.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 px-1 pt-1" data-testid="chat-attached">
          {photos.map((p) => (
            <div key={p.id} className="relative">
              <img src={photoUrl(p)} alt="A picture to send" className="size-16 rounded-xl border border-line object-cover" />
              <button type="button" onClick={() => onRemovePhoto(p.id)} aria-label="Remove the picture" className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full border border-line-strong bg-panel text-ink-dim hover:text-ink">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label="Pictures to send"
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])]
            e.target.value = ''
            if (picked.length > 0) onAddPhotos(picked)
          }}
          data-testid="chat-photo-input"
        />
        <Button size="icon" variant="ghost" onClick={() => file.current?.click()} disabled={photos.length >= MAX_IMAGES} aria-label="Add a picture" title={photos.length >= MAX_IMAGES ? `${MAX_IMAGES} pictures at most` : 'Add a screenshot or photo (or paste one)'} className="shrink-0 rounded-full">
          <ImagePlus className="size-5" />
        </Button>
        <textarea
          ref={ref as Ref<HTMLTextAreaElement>}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const pasted = picturesIn(e.clipboardData)
            // words copied from a page can bring a picture of themselves along (Word, Excel): the words are what was meant
            if (pasted.length === 0 || e.clipboardData.getData('text/plain')) return
            e.preventDefault()
            onAddPhotos(pasted)
          }}
          onKeyDown={(e) => {
            // a word still being put together (Japanese, say) takes its own Enter
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && !e.shiftKey && (!thumbs || e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              onSend()
            } else if (e.key === 'Escape' && running) onStop()
            else if (e.key === 'ArrowUp' && value === '' && onEditLast) {
              e.preventDefault()
              onEditLast()
            }
          }}
          placeholder={placeholder}
          aria-label="Message the coach"
          enterKeyHint={thumbs ? 'enter' : 'send'}
          className="no-drag max-h-48 min-w-0 flex-1 resize-none self-center bg-transparent py-1.5 text-base leading-6 text-ink placeholder:text-ink-faint focus:outline-none md:text-sm md:leading-6"
        />
        {running ? (
          <Button size="icon" onClick={onStop} aria-label="Stop" title="Stop (Esc)" className="shrink-0 rounded-full">
            <Square className="size-3.5 fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" variant="primary" disabled={!value.trim() && photos.length === 0} aria-label="Send" title={thumbs ? 'Send' : 'Send (Enter; Shift+Enter for a new line)'} className="shrink-0 rounded-full">
            <ArrowUp className="size-5" />
          </Button>
        )}
      </div>
    </form>
  )
}
