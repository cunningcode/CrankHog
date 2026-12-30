// Sculpts a pet away from the page, which can take most of a second on a slow computer: only the shapes go back.
import { MAKERS, type PetId } from './makers'
import { cast, pack } from './mould'

// the hides are painted on canvases too, though nothing here is ever drawn
;(globalThis as { document?: unknown }).document = { createElement: () => new OffscreenCanvas(1, 1) }

const port = globalThis as unknown as {
  onmessage: (e: MessageEvent<{ id: PetId; lite: boolean }>) => void
  postMessage: (m: unknown, move: ArrayBuffer[]) => void
}
port.onmessage = (e) => {
  const { id, lite } = e.data
  const { shapes, moved } = pack(cast(null, lite, MAKERS[id]).mould)
  port.postMessage({ id, lite, shapes }, moved)
}
