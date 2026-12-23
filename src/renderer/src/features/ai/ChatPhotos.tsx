import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { photosOf, photoUrl } from '../../ai/chat-photos'
import type { ChatPhotoRow } from '../../db/db'
import { Dialog } from '../../ui/Dialog'

/** The pictures in a rider's message; one opens large. Those sent from another device aren't here. */
export function ChatPhotos({ ids }: { ids: readonly string[] }) {
  const [photos, setPhotos] = useState<ChatPhotoRow[] | null>(null)
  const [open, setOpen] = useState<ChatPhotoRow | null>(null)
  const key = ids.join()
  useEffect(() => {
    let live = true
    void photosOf(key.split(',')).then((p) => live && setPhotos(p))
    return () => {
      live = false
    }
  }, [key])
  const missing = photos ? ids.length - photos.length : 0
  return (
    <div className="mb-1 flex flex-wrap justify-end gap-1.5" data-testid="chat-photos">
      {photos?.map((p) => (
        <button key={p.id} type="button" onClick={() => setOpen(p)} aria-label="Open the picture" className="overflow-hidden rounded-2xl border border-line">
          <img src={photoUrl(p)} alt="A picture you sent" className="max-h-56 max-w-full object-contain" />
        </button>
      ))}
      {missing > 0 && (
        <span className="flex items-center gap-1.5 rounded-2xl border border-line px-3 py-2 text-xs text-ink-faint">
          <ImageOff className="size-3.5" /> {missing === 1 ? 'A picture' : `${missing} pictures`} on the device you sent {missing === 1 ? 'it' : 'them'} from
        </span>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="Your picture" className="w-[min(960px,calc(100vw-32px))]">
        {open && <img src={photoUrl(open)} alt="A picture you sent" className="mx-auto max-w-full" />}
      </Dialog>
    </div>
  )
}
