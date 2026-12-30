// Pets, each its own, from the moulds kept here. `preparePet` has one sculpted in the background first, so that putting
// it on never holds up a frame: a friend's pet turning up mid-ride, a crew of twelve with theirs.
import type { Pet } from './pet'
import { MAKERS, type PetId } from './makers'
import { cast, unpack, type Mould, type PackedShape } from './mould'

/** Moulds kept, the one used longest ago going first. */
const KEPT = 16
/** A worker that hasn't answered by now isn't going to: the pet is sculpted here instead. */
const PATIENCE_MS = 20_000
const IDLE_MS = 10_000

const moulds = new Map<string, Mould>()
const keyOf = (id: PetId, lite: boolean): string => (lite ? `${id}/lite` : id)
const keep = (key: string, m: Mould): void => {
  moulds.delete(key)
  moulds.set(key, m)
  for (const old of moulds.keys()) {
    if (moulds.size <= KEPT) break
    moulds.delete(old)
  }
}

export function pourPet(id: PetId, lite: boolean): Pet {
  const key = keyOf(id, lite)
  const { made, mould } = cast(moulds.get(key) ?? null, lite, MAKERS[id])
  keep(key, mould)
  return made
}

let worker: Worker | null = null
let rest: ReturnType<typeof setTimeout> | undefined
const waiting = new Map<string, { promise: Promise<void>; done: () => void }>()

const settle = (key: string): void => {
  waiting.get(key)?.done()
  waiting.delete(key)
  clearTimeout(rest)
  if (!waiting.size) rest = setTimeout(stop, IDLE_MS)
}
function stop(): void {
  worker?.terminate()
  worker = null
  for (const key of [...waiting.keys()]) settle(key)
  clearTimeout(rest)
}
function start(): Worker {
  const w = new Worker(new URL('./sculpt-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<{ id: PetId; lite: boolean; shapes: PackedShape[] }>) => {
    const key = keyOf(e.data.id, e.data.lite)
    keep(key, unpack(e.data.shapes))
    settle(key)
  }
  // no worker (its file gone after an update, say): whoever waits sculpts their own
  w.onerror = (e) => {
    console.warn('[pets] sculpting in the background failed', e.message)
    if (worker === w) stop()
  }
  return w
}

/** Settles once the pet can be put on without a wait. Never fails: at worst it's sculpted as it's put on. */
export function preparePet(id: string, lite: boolean): Promise<void> {
  if (!(id in MAKERS) || typeof Worker === 'undefined') return Promise.resolve()
  const pet = id as PetId
  const key = keyOf(pet, lite)
  if (moulds.has(key)) return Promise.resolve()
  const already = waiting.get(key)
  if (already) return already.promise
  try {
    worker ??= start()
    clearTimeout(rest)
    let done = (): void => undefined
    const promise = new Promise<void>((ok) => (done = ok))
    const late = setTimeout(() => settle(key), PATIENCE_MS)
    waiting.set(key, { promise, done: () => (clearTimeout(late), done()) })
    worker.postMessage({ id: pet, lite })
    return promise
  } catch (e) {
    console.warn('[pets] sculpting in the background is not possible', e)
    stop()
    return Promise.resolve()
  }
}
