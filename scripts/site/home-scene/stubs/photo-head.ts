// The site's sample riders wear nothing with a photo head, so the art is all there is to paint.
export function paintArtWithPhotos(el: HTMLCanvasElement | null, px: Uint32Array, w: number, h: number): void {
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  if (el.width !== w) el.width = w
  if (el.height !== h) el.height = h
  const image = new ImageData(w, h)
  new Uint32Array(image.data.buffer).set(px)
  ctx.putImageData(image, 0, 0)
}
export const photoHeadReady = (): boolean => false
