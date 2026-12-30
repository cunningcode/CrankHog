// One frame loop for every live figure on the crew page (the banner, the
// line-up, the podiums, the heads), at the Pixel Road's pace rather than the
// screen's, and nothing at all while the window is hidden.
import type { Art } from '@core/avatar/art'
import { dropFrame, nextDecorationFrame } from '../../journeys/next-frame'

/** Pixel art moves at the Pixel Road's pace, not the screen's. */
export const FRAME_MS = 80

type Draw = (now: number) => void
const drawers = new Set<Draw>()
let raf = 0
let last = 0

function loop(t: number) {
  const due = t - last >= FRAME_MS
  if (due) last = t
  raf = nextDecorationFrame(loop, last + FRAME_MS - t)
  if (!due) return
  for (const d of drawers) d(t)
}

/** Calls `draw` each frame until the returned function is called. */
export function onFrame(draw: Draw): () => void {
  drawers.add(draw)
  if (!raf) raf = nextDecorationFrame(loop)
  return () => {
    drawers.delete(draw)
    if (drawers.size === 0 && raf) {
      dropFrame(raf)
      raf = 0
      // a loop started afresh keeps its own time
      last = 0
    }
  }
}

/** A seed from an id, so crew-mates side by side don't blink and fidget in step. */
export function seedOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Paints a piece of pixel art into a canvas of its own size (the page scales it up, pixelated). */
export function paintArt(canvas: HTMLCanvasElement | null, art: Art): void {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  if (canvas.width !== art.w) canvas.width = art.w
  if (canvas.height !== art.h) canvas.height = art.h
  const img = new ImageData(art.w, art.h)
  new Uint32Array(img.data.buffer).set(art.px)
  ctx.putImageData(img, 0, 0)
}
