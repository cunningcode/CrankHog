// A ride moment as an image: the window is captured as it looks right now,
// then the parts of the ride screen marked data-snap (the Pixel Road with the
// coach's bubble, the map or 3D view, the big tiles, the chart) are cut out and
// stacked under a title, leaving out banners and the small tiles. Where the coach
// says a line in the banner (a caricature coach with their talking head, or any
// coach on the map, in 3D, or with no room for the bubble), that line's moment
// takes the banner too (data-snap-toon). Sections go in the order they're
// seen, top to bottom. Controls inside a section (data-snap-hide) are trimmed
// off when they sit along its bottom edge, or painted over with the panel
// colour; controls with other things beside them (data-snap-hide="cover") are
// always painted over, in the colour just beside them, so a card that isn't
// solid panel (the full window's glass cockpit) shows no patch. Needs the Mac
// app's window capture; the web build gets null. While the full-window view is
// up, only its own marked sections count (snapSelector). The rider's road packs
// (the Hogbucks shop's Your road, and the friends' names on its fans' signs) are
// for their own screen only: the Pixel Road holds still while the window is
// taken, and the picture gets the same frame with no packs painted back over it
// wherever the packs changed it and the road shows (scrubRoad). The map and 3D
// can't be drawn again without them, so while they show anything of the kind
// they mark themselves private and are left out (privateRects).
import { scrubMask } from '@core/pixel-road/scrub'
import { pulledPorkOnPage } from '../brand/hog/pulled-pork-on-page'
import { holdRoadForMoment, roadCanvases, type RoadMomentFrames } from '../features/pixel-road/moment-frames'
import { bridge } from '../platform/bridge'

const PAD = 24
const GAP = 12
const HEAD = 64
const FOOT = 34

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

/** Controls this close to a section's bottom edge are cut off rather than painted over. */
const TRIM_WITHIN = 24

/** The bottom strip of a card (padding, border, corners) redrawn under a trimmed section. */
const EDGE = 16

export interface Section {
  rect: DOMRect
  /** Height kept after trimming controls off the bottom (the full height when nothing is trimmed). */
  height: number
  /** Controls to paint over, relative to the section's top-left; `beside` in the colour next to them, else the panel's. */
  cover: { x: number; y: number; w: number; h: number; beside: boolean }[]
  /** Controls cut off with the bottom, relative to the section's top-left. */
  cut: { x: number; y: number; w: number; h: number }[]
}

/**
 * Marked sections that are fully on screen, in the order they're seen, top to bottom: in the full window a caricature
 * coach's banner is over the picture, though it comes after it in the page.
 */
export function visibleSections(selector: string): Section[] {
  const hidden = privateRects()
  return [...document.querySelectorAll<HTMLElement>(selector)]
    .map((el) => {
      const rect = el.getBoundingClientRect()
      let height = rect.height
      const cover: Section['cover'] = []
      const cut: Section['cut'] = []
      for (const c of el.querySelectorAll<HTMLElement>('[data-snap-hide]')) {
        const r = c.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) continue
        const beside = c.dataset.snapHide === 'cover'
        const box = { x: r.left - rect.left, y: r.top - rect.top, w: r.width, h: r.height }
        if (!beside && rect.bottom - r.bottom <= TRIM_WITHIN) {
          height = Math.min(height, r.top - rect.top)
          cut.push(box)
        } else cover.push({ ...box, beside })
      }
      return { rect, height, cover, cut }
    })
    .filter(({ rect: r }) => r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth)
    .filter(({ rect: r }) => !hidden.some((p) => overlaps(p, r)))
    .filter((s, i, all) => !all.some((o, j) => j !== i && contains(o.rect, s.rect) && (!contains(s.rect, o.rect) || j < i)))
    .sort((a, b) => a.rect.top - b.rect.top)
}

/**
 * What can't go in a moment, where it's on screen: the map and 3D mark themselves (data-snap-private, TileMap) while
 * they show the rider's road packs, the shop's statues and signs, friends riding alongside, or the real map of a route
 * of the rider's own. A section over any of it is left out.
 */
const privateRects = (): DOMRect[] =>
  // in the full window, only its own: the ride screen's views under it aren't in the picture
  [...(document.querySelector('[data-testid="ride-expanded"]') ?? document).querySelectorAll<HTMLElement>('[data-snap-private]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)

const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** `outer` holds `inner` whole: a banner over the full window's map is already in its picture. */
const contains = (outer: DOMRect, inner: DOMRect) => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom

/**
 * The sections a moment is made of: the full-window view's own while it's up, never the ride screen's under it, which
 * a picture of the window would show the full window over.
 */
export function snapSelector(toonBanner = false): string {
  const within = document.querySelector('[data-testid="ride-expanded"]') ? '[data-testid="ride-expanded"] ' : ''
  return (toonBanner ? ['[data-snap]', '[data-snap-toon]'] : ['[data-snap]']).map((k) => within + k).join(', ')
}

/**
 * What to paint over in a section's picture, relative to its top-left, after its bottom strip is drawn: on a section
 * kept whole, that strip is its own bottom, controls and all, so covers go down into it; on one trimmed, the strip is
 * the card's edge put back under the cut, so covers stop at the cut, and what of the cut-off controls that edge
 * carries is painted out too, in the colour beside it.
 */
export function paintOver({ rect, height, cover, cut }: Section): Section['cover'] {
  const trimmed = height < rect.height
  const room = trimmed ? height : rect.height
  const covers = cover.filter((c) => c.y < room).map((c) => ({ ...c, h: Math.min(c.h, room - c.y) }))
  if (!trimmed) return covers
  // the strip is the section's last EDGE px, drawn from the cut down
  const from = rect.height - EDGE
  const inStrip = cut
    .filter((c) => c.y + c.h > from)
    .map((c) => {
      const top = Math.max(c.y, from)
      return { x: c.x, y: height + top - from, w: c.w, h: c.y + c.h - top, beside: true }
    })
  return [...covers, ...inStrip]
}

/** The colour of the picture just left of a point, canvas px: the card's own, behind a control painted over. */
function besideColour(ctx: CanvasRenderingContext2D, x: number, y: number): string {
  const [r, g, b] = ctx.getImageData(Math.max(0, Math.round(x) - 3), Math.round(y), 1, 1).data
  return `rgb(${r ?? 0} ${g ?? 0} ${b ?? 0})`
}

/**
 * The longest a window capture may take. macOS can leave one unanswered (a window behind another app's, or one that
 * stopped painting), and a moment still waiting on it would hold every later moment of the ride back.
 */
export const CAPTURE_TIMEOUT_MS = 5_000

const NO_SHOT = { image: null, width: 0, height: 0 } as const

/** The window as it looks now, or no picture when the capture doesn't come back in time. */
export function capture(timeoutMs = CAPTURE_TIMEOUT_MS): Promise<{ image: Uint8Array | null; width: number; height: number }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<typeof NO_SHOT>((resolve) => (timer = setTimeout(() => resolve(NO_SHOT), timeoutMs)))
  return Promise.race([bridge().invoke('ride.capture', {}), late]).finally(() => clearTimeout(timer))
}

/** Whether a computed colour shows at all (not transparent). */
const shows = (colour: string) => colour !== '' && colour !== 'transparent' && !/rgba?\([^)]*,\s*0\s*\)$/.test(colour) && !/\/\s*0\s*\)$/.test(colour)

/**
 * Where something is drawn over the road's canvas, CSS px: every element in `root` that paints (a background, a
 * border, a shadow, words of its own, a picture) and isn't the canvas or round it. Transparent wrappers laid over the
 * whole picture don't count, so the road between the boxes still does.
 */
export function overlayRects(root: Element, canvas: HTMLCanvasElement): DOMRect[] {
  const c = canvas.getBoundingClientRect()
  const out: DOMRect[] = []
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>('*')) {
    if (el === canvas || el.contains(canvas)) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0 || r.right <= c.left || r.left >= c.right || r.bottom <= c.top || r.top >= c.bottom) continue
    const st = getComputedStyle(el)
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue
    const words = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '')
    const picture = /^(img|svg|canvas|video|picture)$/i.test(el.tagName)
    const border = parseFloat(st.borderTopWidth || '0') + parseFloat(st.borderLeftWidth || '0') > 0 && shows(st.borderTopColor)
    const shadow = st.boxShadow !== '' && st.boxShadow !== 'none'
    if (words || picture || border || shadow || shows(st.backgroundColor) || (st.backgroundImage !== '' && st.backgroundImage !== 'none')) out.push(r)
  }
  return out
}

/**
 * Paints the Pixel Road with no packs over a section of the moment's picture (drawn at `ox`, `oy`, canvas px, from a
 * section `r` of the window, `keep` CSS px of it kept, `s` canvas px a CSS px), wherever the packs changed the road
 * and the picture shows the road itself (scrubMask), so no pack, and no friend's name, is in it.
 */
export function scrubRoad(ctx: CanvasRenderingContext2D, road: RoadMomentFrames, r: DOMRect, keep: number, ox: number, oy: number, s: number): void {
  const c = road.el.getBoundingClientRect()
  if (c.width === 0 || c.right <= r.left || c.left >= r.right || c.bottom <= r.top || c.top >= r.top + keep) return
  // what's drawn over the road (its boxes, the bubble, the full window's controls) is left as it is, whatever colour
  const over = overlayRects(document.querySelector('[data-testid="ride-expanded"]') ?? road.el.closest('[data-snap]') ?? document.body, road.el)
  const k = c.width / road.w
  const aw = Math.max(1, Math.round(r.width * s))
  const ah = Math.max(1, Math.round(keep * s))
  const area = ctx.getImageData(ox, oy, aw, ah).data
  const mask = scrubMask(road.shown, road.plain, (i) => {
    const px = c.left + ((i % road.w) + 0.5) * k
    const py = c.top + (Math.floor(i / road.w) + 0.5) * k
    const x = px - r.left
    const y = py - r.top
    if (x < 0 || y < 0 || x >= r.width || y >= keep) return null
    for (const o of over) if (px >= o.left && px < o.right && py >= o.top && py < o.bottom) return null
    const j = (Math.floor(y * s) * aw + Math.floor(x * s)) * 4
    return (255 << 24) | ((area[j + 2] ?? 0) << 16) | ((area[j + 1] ?? 0) << 8) | (area[j] ?? 0)
  })
  const art = new ImageData(road.w, road.h)
  const px = new Uint32Array(art.data.buffer)
  for (let i = 0; i < mask.length; i++) if (mask[i]) px[i] = road.plain[i]!
  const off = document.createElement('canvas')
  off.width = road.w
  off.height = road.h
  off.getContext('2d')?.putImageData(art, 0, 0)
  ctx.save()
  ctx.beginPath()
  ctx.rect(ox, oy, aw, ah)
  ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(off, ox + (c.left - r.left) * s, oy + (c.top - r.top) * s, road.w * k * s, road.h * k * s)
  ctx.restore()
}

/** The moment's picture; `toonBanner` takes the banner saying the coach's line with the rest. */
export async function composeMoment(title: string, caption: string, o: { toonBanner?: boolean } = {}): Promise<Uint8Array | null> {
  if (document.hidden) return null
  const selector = snapSelector(o.toonBanner)
  const rects = visibleSections(selector)
  if (rects.length === 0) return null
  if (pulledPorkOnPage()) return null
  // the road holds still for the capture, and hands over its frame with and without the packs
  const roads = roadCanvases()
    .map((c) => holdRoadForMoment(c))
    .filter((r): r is RoadMomentFrames => r !== null)
  let shot: Awaited<ReturnType<typeof capture>>
  try {
    shot = await capture()
  } finally {
    for (const r of roads) r.release()
  }
  // and if it came up while the window was being taken, the picture is of it
  if (!shot.image || shot.width === 0 || pulledPorkOnPage()) return null
  // the page may have scrolled while the capture was taken: measure again, and give up if it moved
  const now = visibleSections(selector)
  if (now.length !== rects.length || now.some((n, i) => Math.abs(n.rect.top - rects[i]!.rect.top) > 2)) return null

  const bmp = await createImageBitmap(new Blob([shot.image.slice()], { type: 'image/jpeg' }))
  const s = shot.width / window.innerWidth
  const w = Math.max(...rects.map((r) => r.rect.width))
  const h = HEAD + rects.reduce((a, r) => a + (r.height < r.rect.height ? r.height + EDGE : r.rect.height), 0) + GAP * (rects.length - 1) + FOOT
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((w + PAD * 2) * s)
  canvas.height = Math.round((h + PAD * 2) * s)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = cssVar('--color-bg', '#111d36')
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const display = cssVar('--font-display', 'system-ui')
  const sans = getComputedStyle(document.body).fontFamily || 'system-ui'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = cssVar('--color-ink', '#eff4fa')
  ctx.font = `700 ${26 * s}px ${display}`
  ctx.fillText(title, PAD * s, (PAD + 28) * s, w * s)
  ctx.fillStyle = cssVar('--color-ink-dim', '#bdccde')
  ctx.font = `500 ${15 * s}px ${sans}`
  ctx.fillText(caption, PAD * s, (PAD + 52) * s, w * s)

  const panel = cssVar('--color-panel', '#182740')
  let y = PAD + HEAD
  for (const section of rects) {
    const { rect: r, height } = section
    const keep = height < r.height ? height : r.height - EDGE
    ctx.drawImage(bmp, r.left * s, r.top * s, r.width * s, keep * s, PAD * s, y * s, r.width * s, keep * s)
    // the card's own bottom padding, border and rounded corners close it, trimmed or not
    ctx.drawImage(bmp, r.left * s, (r.bottom - EDGE) * s, r.width * s, EDGE * s, PAD * s, (y + keep) * s, r.width * s, EDGE * s)
    for (const road of roads) scrubRoad(ctx, road, r, keep, PAD * s, y * s, s)
    for (const c of paintOver(section)) {
      ctx.fillStyle = c.beside ? besideColour(ctx, (PAD + c.x) * s, (y + c.y + c.h / 2) * s) : panel
      ctx.fillRect((PAD + c.x) * s, (y + c.y) * s, c.w * s, c.h * s)
    }
    y += keep + EDGE + GAP
  }
  bmp.close()

  ctx.fillStyle = cssVar('--color-ink-faint', '#9aadc4')
  ctx.font = `600 ${13 * s}px ${display}`
  ctx.textAlign = 'right'
  ctx.fillText('Ridden on CrankHog · the trainer app with no subscription', (PAD + w) * s, (y - GAP + FOOT - 8) * s)

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}
