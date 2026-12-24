// Pictures in the coach chat (core/ai/images.ts): made small on this device, kept here only (the chatPhotos table never
// syncs and is in no backup), and sent with the messages they came with.
import { IMAGE_SIDE, MAX_IMAGE_CHARS, MAX_IMAGES_CHARS, type AiImage } from '@core/ai/images'
import type { AiMessage } from '@core/ai/types'
import { db, type ChatPhotoRow } from '../db/db'
import type { ChatMessage } from './chat-history'

export const photoUrl = (p: Pick<ChatPhotoRow, 'data'>) => `data:image/jpeg;base64,${p.data}`

/** The pictures among what was pasted or dropped. */
export const picturesIn = (d: DataTransfer | null): File[] => [...(d?.files ?? [])].filter((f) => f.type.startsWith('image/'))

/** A picked, pasted or dropped file as a picture for the chat. Drawing it afresh leaves the file's own details (where it was taken) behind. */
export async function chatPhoto(file: Blob): Promise<ChatPhotoRow> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('CrankHog couldn’t read that picture. Try a JPEG or PNG, or a screenshot of it.')
  }
  try {
    // smaller, and softer, until it fits: a screenshot of words nearly always does at the first go
    for (const [side, quality] of [
      [IMAGE_SIDE, 0.85],
      [IMAGE_SIDE, 0.7],
      [1500, 0.7],
      [1100, 0.6],
    ] as const) {
      const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * k))
      canvas.height = Math.max(1, Math.round(bitmap.height * k))
      const ctx = canvas.getContext('2d')
      if (!ctx) break
      // JPEG has no see-through: a transparent PNG goes on white, not black
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/jpeg', quality)
      const data = url.slice(url.indexOf(',') + 1)
      if (url.startsWith('data:image/jpeg;base64,') && data && data.length <= MAX_IMAGE_CHARS) return { id: crypto.randomUUID(), data }
    }
  } finally {
    bitmap.close()
  }
  throw new Error('CrankHog couldn’t make that picture small enough to send. Try cropping it.')
}

/** The pictures of these ids that are on this device, in order. */
export async function photosOf(ids: readonly string[]): Promise<ChatPhotoRow[]> {
  return (await db().chatPhotos.bulkGet([...ids])).filter((p): p is ChatPhotoRow => !!p)
}

/** What stands for pictures that no longer go: left out for room, or sent from another device. */
const goneNote = (n: number) => `[App] ${n === 1 ? 'A picture' : `${n} pictures`} came with this message and can’t be seen any more. Go by what was said about ${n === 1 ? 'it' : 'them'}, or ask for ${n === 1 ? 'it' : 'them'} again.`

/**
 * The messages to send (`forAi(history)`) with their pictures. The newest messages' go first, a message's all together,
 * for as long as there's room; the coach is told of the others.
 */
export async function withPhotos(history: readonly ChatMessage[], sent: readonly AiMessage[]): Promise<AiMessage[]> {
  const out = [...sent]
  let room = MAX_IMAGES_CHARS
  for (let i = history.length - 1; i >= 0; i--) {
    const ids = history[i]!.photos
    if (!ids?.length) continue
    const here = await photosOf(ids)
    const size = here.reduce((n, p) => n + p.data.length, 0)
    const fits = here.length > 0 && size <= room
    // once one is left out so are all before it, so which go changes as rarely as it can (the prompt cache)
    room = fits ? room - size : 0
    const gone = ids.length - (fits ? here.length : 0)
    const m = out[i]!
    out[i] = {
      role: m.role,
      content: gone > 0 ? `${goneNote(gone)}\n\n${m.content}` : m.content,
      ...(fits ? { images: here.map((p): AiImage => ({ type: 'image/jpeg', data: p.data })) } : {}),
    }
  }
  return out
}

/** Forgets every picture the chat no longer has. */
export async function prunePhotos(messages: readonly ChatMessage[]): Promise<void> {
  const kept = messages.flatMap((m) => m.photos ?? [])
  await db().chatPhotos.where('id').noneOf(kept).delete()
}
