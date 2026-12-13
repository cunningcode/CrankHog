// The coach on the Home velodrome's infield: what they say and when
// (`CoachTalk`, which the bubble and the figure both follow), how each kind
// of coach is drawn, and the painting of a moment onto a canvas.
//
// Every coach gets a body. The pixel coaches stand as themselves
// (core/avatar/coaches.ts). Everyone else is a bobblehead on a pixel suit
// (core/avatar/coach-talk.ts): a caricature's photo head, its jaw dropping
// to talk as it does on the ride screen; a custom coach's own photo in a
// disc; or, with no photo, their initials disc.
import type { Art } from '@core/avatar/art'
import {
  BOBBLE_HEAD,
  bobbleFor,
  bobbleLook,
  BobbleSpring,
  CoachClock,
  COACH_SCENE,
  drawBobbleScene,
  drawCoachScene,
  type CoachMoment,
  type Gesture,
} from '@core/avatar/coach-talk'
import { BOBBLE_HAT, bobbleHat, dressBobble, dressCoachAvatar } from '@core/avatar/coach-outfits'
import { COACH_AVATARS, type CoachAvatar } from '@core/avatar/coaches'
import type { Bobble } from '@core/avatar/figure'
import type { CoachOutfit, CoachRide } from '@core/hogbucks/coach-shop'
import type { Look } from '@core/wardrobe'
import { BRAND } from '@core/pixel-road/palettes'
import { avatarColors, monogram } from '../../coach/avatar'
import type { Toon } from '../../coach/toon/heads'

/** A bobblehead's head: a caricature's photo and jaw, a photo in a disc, or initials in a disc. */
export type CoachHeadPic =
  { kind: 'toon'; head: string; jaw: string } | { kind: 'photo'; src: string } | { kind: 'monogram'; text: string; bg: string; fg: string }

/**
 * How a coach is drawn on the infield, with what the rider put them in from the shop (core/hogbucks/coach-shop.ts): a
 * pixel coach in their outfit, or a bobblehead whose suit is the outfit (`look`) with its hat over the photo (`hat`);
 * and the ride they get about on, if any.
 */
export type CoachBody =
  | { kind: 'pixel'; avatar: CoachAvatar; ride: CoachRide | null }
  | { kind: 'bobble'; head: CoachHeadPic; bobble: Bobble; look: Look; hat: Art | null; ride: CoachRide | null }

/** As the round heads pick (coach/heads.tsx CoachHead): a custom coach's photo first, then a caricature, then a pixel coach, then initials. */
export function coachBody(personaId: string, o: { photo?: string | null; toon?: Toon | null; name: string; outfit?: CoachOutfit | null; ride?: CoachRide | null }): CoachBody {
  const outfit = o.outfit ?? null
  const ride = o.ride ?? null
  const suit = { look: dressBobble(BOBBLE_LOOK, outfit), hat: bobbleHat(outfit), ride }
  if (o.photo)
    return {
      kind: 'bobble',
      head: { kind: 'photo', src: o.photo },
      bobble: bobbleFor(),
      ...suit,
    }
  const head = o.toon?.heads[0]
  if (o.toon && head) {
    // a tie as long as the one streaming behind on the bike would trip them up standing
    return {
      kind: 'bobble',
      head: { kind: 'toon', head: head.head, jaw: head.jaw },
      bobble: bobbleFor({
        colour: o.toon.tie.color,
        length: Math.min(1.2, o.toon.tie.length),
      }),
      ...suit,
    }
  }
  const avatar = Object.hasOwn(COACH_AVATARS, personaId) ? COACH_AVATARS[personaId as keyof typeof COACH_AVATARS] : null
  if (avatar) return { kind: 'pixel', avatar: dressCoachAvatar(avatar, outfit), ride }
  const { background, color } = avatarColors(personaId)
  return {
    kind: 'bobble',
    head: {
      kind: 'monogram',
      text: monogram(o.name),
      bg: background,
      fg: color,
    },
    bobble: bobbleFor(),
    ...suit,
  }
}

/** How tall a coach stands over their feet, art px: a bobblehead's head stands taller than a pixel one. */
export const standsPx = (body: CoachBody): number => (body.kind === 'bobble' ? COACH_SCENE.feet + 5 : COACH_SCENE.feet - 3)

/** The canvas's resolution, device px per art px, and the room over the picture for a bobblehead's head. */
export const PAINT_SCALE = 4
export const HEADROOM = 6

/** Where the bubble's tail points and how much of the line it shows. */
export interface TalkFrame {
  /** Characters of the line said so far. */
  shown: number
  /** The coach's feet across the track, as a share of its width from the middle (-0.5 .. 0.5). */
  across: number
}

/**
 * What the coach is saying: the line, the clock that says it, and the frames the figure draws, passed on to the
 * bubble so its words and tail keep up with the mouth and the feet.
 */
export class CoachTalk {
  readonly clock: CoachClock
  text: string | null = null
  private textListeners = new Set<() => void>()
  private frameListeners = new Set<(f: TalkFrame) => void>()

  constructor(seed: number, now: number) {
    this.clock = new CoachClock(seed, now)
  }

  say(text: string | null, now: number, o: { gesture?: Gesture; side?: -1 | 1 } = {}): void {
    this.text = text
    if (text) this.clock.say(text, now, o)
    for (const l of this.textListeners) l()
  }

  subscribeText = (l: () => void): (() => void) => {
    this.textListeners.add(l)
    return () => this.textListeners.delete(l)
  }

  getText = (): string | null => this.text

  onFrame(l: (f: TalkFrame) => void): () => void {
    this.frameListeners.add(l)
    return () => this.frameListeners.delete(l)
  }

  frame(f: TalkFrame): void {
    for (const l of this.frameListeners) l(f)
  }
}

/** The images a bobblehead's head is drawn from, loaded once each. */
const images = new Map<string, HTMLImageElement>()
export function headImage(src: string): HTMLImageElement {
  let img = images.get(src)
  if (!img) {
    img = new Image()
    img.decoding = 'async'
    img.src = src
    images.set(src, img)
  }
  return img
}
const loaded = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0

/** The pictures a body's head is drawn from: a caricature's head and jaw, or a custom coach's photo. */
export function headSources(body: CoachBody): string[] {
  if (body.kind !== 'bobble') return []
  const h = body.head
  return h.kind === 'toon' ? [h.head, h.jaw] : h.kind === 'photo' ? [h.src] : []
}

/**
 * Whether everything the picture needs has loaded (or failed for good, when there's nothing to wait for), so a
 * painting that's meant to last (Reduce Motion) doesn't leave a bobblehead with no head.
 */
export function headReady(body: CoachBody): boolean {
  return headSources(body).every((src) => {
    const img = headImage(src)
    return loaded(img) || (img.complete && img.naturalWidth === 0)
  })
}

const BOBBLE_LOOK = bobbleLook()
/** Where an outfit's hat sits on a bobblehead, as a share of the head up from the chin: a photo's hair, or a disc's top. */
const HAT_ON_TOON = 0.8
const HAT_ON_DISC = 0.78
/** A disc head, as wide as a caricature's face. */
const DISC = 0.86
/** The jaw's drop at its widest, as a share of the head. */
const JAW_DROP = 0.06
const NIGHT = BRAND.night

/** A bobblehead's head, its chin at (0, 0): `jaw` 0 shut .. 1 wide open. */
function drawHead(ctx: CanvasRenderingContext2D, head: CoachHeadPic, size: number, jaw: number, font: string): void {
  if (head.kind === 'toon') {
    const h = headImage(head.head)
    const j = headImage(head.jaw)
    if (loaded(h)) ctx.drawImage(h, -size / 2, -size, size, size)
    if (loaded(j)) ctx.drawImage(j, -size / 2, -size + jaw * size * JAW_DROP, size, size)
    return
  }
  // no jaw to drop: the whole head gives a little with each syllable instead
  const d = size * DISC
  ctx.save()
  ctx.scale(1 - jaw * 0.04, 1 + jaw * 0.07)
  ctx.beginPath()
  ctx.arc(0, -d / 2, d / 2, 0, Math.PI * 2)
  ctx.save()
  ctx.clip()
  if (head.kind === 'photo') {
    const img = headImage(head.src)
    if (loaded(img)) {
      // the middle of the picture, square (custom coach photos are square already)
      const k = Math.min(img.naturalWidth, img.naturalHeight)
      ctx.drawImage(img, (img.naturalWidth - k) / 2, (img.naturalHeight - k) / 2, k, k, -d / 2, -d, d, d)
    }
  } else {
    ctx.fillStyle = head.bg
    ctx.fillRect(-d / 2, -d, d, d)
    ctx.fillStyle = head.fg
    ctx.font = `700 ${Math.round(d * (head.text.length > 2 ? 0.3 : 0.42))}px ${font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(head.text, 0, -d / 2 + d * 0.03)
  }
  ctx.restore()
  ctx.lineWidth = size * 0.045
  ctx.strokeStyle = NIGHT
  ctx.stroke()
  ctx.restore()
}

/** Everything about a moment that changes the pixels: the pose, and the shout lines' flicker. */
function pixelsKey(m: CoachMoment, now: number): string {
  return `${JSON.stringify(m.pose)}|${m.gesture ?? ''}|${m.shouting ? Math.floor(now / 120) % 2 : '-'}`
}

/**
 * Paints one coach onto one canvas, moment after moment. The pixels are drawn again only when the pose changes, into
 * two layers kept between frames (the body, and the arms over a bobblehead's head); a frame that changes nothing
 * paints nothing. A bobblehead's head is smooth, on its spring, between the two.
 */
export class CoachPainter {
  readonly spring = new BobbleSpring()
  private key = ''
  private shown = ''
  private chin = { x: 0, y: 0 }
  private jaw = 0
  private readonly bodyLayer: HTMLCanvasElement
  private readonly armsLayer: HTMLCanvasElement
  private readonly img = new ImageData(COACH_SCENE.w, COACH_SCENE.h)
  /** A bobblehead's hat from an outfit, painted once. */
  private readonly hatLayer: HTMLCanvasElement | null = null

  constructor(
    private readonly body: CoachBody,
    private readonly font: string,
  ) {
    this.bodyLayer = layerCanvas()
    this.armsLayer = layerCanvas()
    if (body.kind === 'bobble' && body.hat) {
      const hat = body.hat
      const c = document.createElement('canvas')
      c.width = hat.w
      c.height = hat.h
      const img = new ImageData(hat.w, hat.h)
      new Uint32Array(img.data.buffer).set(hat.px)
      c.getContext('2d')?.putImageData(img, 0, 0)
      this.hatLayer = c
    }
    // the head starts loading now, ready for the first paint
    for (const src of headSources(body)) headImage(src)
  }

  paint(canvas: HTMLCanvasElement, m: CoachMoment, now: number, still: boolean): void {
    const body = this.body
    const key = pixelsKey(m, now)
    if (key !== this.key) {
      this.key = key
      if (body.kind === 'pixel') {
        this.put(this.bodyLayer, drawCoachScene(body.avatar.look, body.avatar.face, m, now, body.ride))
      } else {
        const scene = drawBobbleScene(body.look, body.bobble, m, now, body.ride)
        this.put(this.bodyLayer, scene.body)
        this.put(this.armsLayer, scene.arms)
        this.chin = scene.chin
        this.jaw = scene.jaw
      }
    }
    const { rot, drop } = body.kind === 'bobble' ? this.spring.at(now, m, still) : { rot: 0, drop: 0 }
    // the head on its spring moves between pixel changes; a still pixel coach needs nothing painted
    const shown = `${key}|${rot.toFixed(1)}|${drop}|${headReady(body)}`
    if (shown === this.shown) return
    this.shown = shown

    const W = COACH_SCENE.w * PAINT_SCALE
    const H = (COACH_SCENE.h + HEADROOM) * PAINT_SCALE
    if (canvas.width !== W) canvas.width = W
    if (canvas.height !== H) canvas.height = H
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, W, H)
    this.lay(ctx, this.bodyLayer)
    if (body.kind !== 'bobble') return
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(this.chin.x * PAINT_SCALE, (this.chin.y + HEADROOM + drop) * PAINT_SCALE)
    ctx.rotate((rot * Math.PI) / 180)
    drawHead(ctx, body.head, BOBBLE_HEAD.size * PAINT_SCALE, this.jaw, this.font)
    // an outfit's hat over the photo (Santa's, the toga's wreath), turning with the head
    if (this.hatLayer) {
      ctx.imageSmoothingEnabled = false
      const top = body.head.kind === 'toon' ? HAT_ON_TOON : HAT_ON_DISC
      ctx.drawImage(this.hatLayer, (-BOBBLE_HAT.w / 2) * PAINT_SCALE, (-BOBBLE_HEAD.size * top - BOBBLE_HAT.h) * PAINT_SCALE, BOBBLE_HAT.w * PAINT_SCALE, BOBBLE_HAT.h * PAINT_SCALE)
    }
    ctx.restore()
    this.lay(ctx, this.armsLayer)
  }

  /** Whether a painting can be left as it is for good: the head's pictures are in. */
  get complete(): boolean {
    return headReady(this.body)
  }

  private put(layer: HTMLCanvasElement, art: Art): void {
    new Uint32Array(this.img.data.buffer).set(art.px)
    layer.getContext('2d')?.putImageData(this.img, 0, 0)
  }

  /** A layer of pixels onto the canvas, crisp, under the headroom. */
  private lay(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement): void {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(layer, 0, HEADROOM * PAINT_SCALE, COACH_SCENE.w * PAINT_SCALE, COACH_SCENE.h * PAINT_SCALE)
  }
}

function layerCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = COACH_SCENE.w
  c.height = COACH_SCENE.h
  return c
}

/** A line that isn't the one just said, if `next` can give one in a few tries. */
export function freshLine(next: () => string | null, last: string | null, tries = 8): string | null {
  let line = next()
  for (let i = 1; i < tries && line !== null && line === last; i++) line = next()
  return line
}
