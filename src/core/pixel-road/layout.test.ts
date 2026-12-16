import { describe, expect, it } from 'vitest'
import { COACH_AVATARS } from '../avatar/coaches'
import { canStand, EXTRA_SLOTS, resolveLook } from '../wardrobe'
import { itemsFor } from '../wardrobe/catalog'
import { SLOTS, type Look } from '../wardrobe/look'
import { ART_H, ART_W_MAX, ART_W_MIN, BUBBLE_GIVE, BUBBLE_TIP, CAST_REACH, castTopCss, HIGHEST_CONTACT, LANE, pixelFillLayout, pixelLayout, sameLayout, SKY_CROP_MAX, type PixelLayout } from './layout'
import { HOP_PX } from './extras'
import { CAST_KINDS, PEDAL_FRAMES, rasterSprite, TILT_MAX, type CastKind } from './sprites'
import { photoFaceTop } from './clav-head'

// The full-window Pixel Road: the art filling a window at a whole number of device pixels per art pixel; and where the
// coach's bubble points.

const DPRS = [1, 1.25, 1.5, 2, 2.5, 3]

/** Every box from a small window to a big screen, upright to four times as wide as it is tall. */
function* boxes(): Generator<{ w: number; h: number; dpr: number }> {
  for (const dpr of DPRS)
    for (let w = 320; w <= 3440; w += 37)
      for (let h = 240; h <= 1600; h += 23) if (w <= h * 4) yield { w, h, dpr }
}

/** Device pixels per art pixel. */
const scale = (l: PixelLayout, dpr: number) => l.cssPerArt * dpr

describe('the Pixel Road filling a window', () => {
  it('scales by exactly a whole number of device pixels, never much under one CSS pixel', () => {
    for (const { w, h, dpr } of boxes()) {
      const l = pixelFillLayout(w, h, dpr)
      expect(l.artW).toBeGreaterThanOrEqual(ART_W_MIN)
      expect(l.artW).toBeLessThanOrEqual(ART_W_MAX)
      expect(l.cssH).toBeCloseTo(ART_H * l.cssPerArt)
      expect(l.cssPerArt).toBeGreaterThan(0.8)
      // (a window so narrow the art can't shrink further stretches instead, as the ride screen's panel does)
      if (l.artW === ART_W_MIN) continue
      const k = scale(l, dpr)
      expect(Math.abs(k - Math.round(k)), `${w}×${h} at ${dpr}x`).toBeLessThan(1e-9)
    }
  })

  it('is as wide as the window, overhanging it by under one art pixel, centred', () => {
    for (const { w, h, dpr } of boxes()) {
      const l = pixelFillLayout(w, h, dpr)
      if (l.artW === ART_W_MIN) continue
      expect(l.canvasCssW).toBeGreaterThanOrEqual(w - 1e-9)
      expect(l.canvasCssW - w).toBeLessThan(l.cssPerArt)
      expect(l.offsetX).toBeCloseTo((w - l.canvasCssW) / 2)
    }
  })

  it('stands on the window’s bottom edge, so the road and the riders are never cut off: only the top of the sky goes over', () => {
    for (const { w, h, dpr } of boxes()) {
      const l = pixelFillLayout(w, h, dpr)
      expect(l.offsetY + l.cssH).toBeCloseTo(h)
      const lost = Math.max(0, -l.offsetY) / l.cssPerArt
      // no more than the top of the sky, unless a size smaller would be too small or wider than the widest art
      const k = Math.round(scale(l, dpr))
      const smaller = k - 1 >= Math.ceil(dpr * 0.95) && Math.ceil((dpr * w) / (k - 1)) <= ART_W_MAX
      if (smaller) expect(lost, `${w}×${h} at ${dpr}x`).toBeLessThanOrEqual(SKY_CROP_MAX + 1e-9)
      // and whatever the window, the riders, up to a head's height above the highest the road goes, are all on screen
      expect(lost, `${w}×${h} at ${dpr}x`).toBeLessThan(HIGHEST_CONTACT - 48)
    }
  })

  it('fills the window, leaving room above only when filling it would lose more of the sky, or the window is too narrow', () => {
    for (const { w, h, dpr } of boxes()) {
      const l = pixelFillLayout(w, h, dpr)
      if (l.offsetY <= 1e-9) continue
      // a size bigger: more than the top of the sky over the top, wider than the widest art, or too narrow for the narrowest
      const k = Math.round(scale(l, dpr)) + 1
      const tooMuchSky = (k * ART_H - dpr * h) / k > SKY_CROP_MAX
      const tooWide = Math.ceil((dpr * w) / k) > ART_W_MAX
      const tooNarrow = Math.ceil((dpr * w) / k) < ART_W_MIN
      expect(tooMuchSky || tooWide || tooNarrow, `${w}×${h} at ${dpr}x`).toBe(true)
    }
  })

  it('fills a Retina window the size of a laptop’s with big pixels, the riders nowhere near the edge', () => {
    // a 14-inch MacBook Pro's window, less the cockpit's bar
    const l = pixelFillLayout(1512, 740, 2)
    expect(scale(l, 2)).toBe(7)
    expect(l.offsetY).toBeLessThanOrEqual(0)
    expect(l.artW).toBe(Math.ceil((1512 * 2) / 7))
    expect(l.riderX).toBeGreaterThan(96)
  })

  it('fits a phone held upright across its width, with sky above', () => {
    const l = pixelFillLayout(390, 500, 3)
    expect(l.canvasCssW).toBeGreaterThanOrEqual(390 - 1e-9)
    expect(l.canvasCssW - 390).toBeLessThan(l.cssPerArt)
    expect(l.offsetY).toBeGreaterThan(0)
    expect(Number.isInteger(scale(l, 3))).toBe(true)
  })

  it('has no metric boxes of its own: the full window brings its numbers, and keeps the bubble under its controls', () => {
    for (const { w, h, dpr } of [
      { w: 1512, h: 760, dpr: 2 },
      { w: 1280, h: 620, dpr: 1 },
      { w: 390, h: 500, dpr: 3 },
    ]) {
      const l = pixelFillLayout(w, h, dpr)
      expect(l.hud).toEqual({ x: 0, y: 0, w: l.artW, h: 0 })
    }
  })

  it('leaves the ride screen’s panel as it was: the art at its top', () => {
    for (const dpr of DPRS) for (let w = 240; w <= 2400; w += 13) expect(pixelLayout(w, dpr).offsetY).toBe(0)
  })

  it('takes a resize that changes nothing as the same layout, and one that moves anything as new', () => {
    expect(sameLayout(pixelFillLayout(1200, 700, 2), pixelFillLayout(1200, 700, 2))).toBe(true)
    expect(sameLayout(pixelFillLayout(1200, 700, 2), pixelFillLayout(1200, 640, 2))).toBe(false)
    expect(sameLayout(pixelFillLayout(1200, 700, 2), pixelFillLayout(1200, 700, 3))).toBe(false)
    expect(sameLayout(pixelLayout(900, 2), pixelLayout(900, 2))).toBe(true)
    expect(sameLayout(pixelLayout(900, 2), pixelLayout(900, 1))).toBe(false)
  })

  it('stretches only a window narrower than the narrowest art at one CSS pixel, as the ride screen’s panel does', () => {
    const l = pixelFillLayout(200, 400, 1)
    expect(l.artW).toBe(ART_W_MIN)
    expect(l.cssPerArt).toBeCloseTo(200 / ART_W_MIN)
    expect(l.canvasCssW).toBeCloseTo(200)
    expect(l.offsetY + l.cssH).toBeCloseTo(400)
  })
})

describe('the coach’s speech bubble and the riders’ reach', () => {
  /** The highest a kind's pixels go over the far lane's wheels, art px, over every look, tilt and stance, with a standing bob. */
  function tallest(kind: CastKind, looks: (Look | undefined)[]): number {
    let top = 0
    for (const look of looks)
      for (let tilt = -TILT_MAX; tilt <= TILT_MAX; tilt++)
        for (const standing of [false, true])
          for (const frame of [0, PEDAL_FRAMES / 2]) {
            const box = rasterSprite({ kind, frame, spoke: 0, tilt, standing, jerseyHue: 120, look }).box
            top = Math.max(top, -box.y0 + (standing ? 1 : 0) - (LANE[kind] - LANE.coach))
          }
    return top
  }

  it('points into the sky over every coach’s head, with room to come down BUBBLE_GIVE and leave the coach whole', () => {
    const coach = tallest('coach', [undefined, ...Object.values(COACH_AVATARS).map((c) => c.look)])
    expect(coach).toBeGreaterThan(30)
    expect(BUBBLE_TIP - BUBBLE_GIVE).toBeGreaterThan(coach)
  })

  it('puts the top of every rider, friend, Sir Loin and a ghost under castTopCss, on the highest road, in any window', () => {
    // every item the rider can wear, one at a time (but the minutes ladder's extras, which go round the sprite: a hat's
    // tip or a dragon in the sky can go under the banner)
    const inSprite = SLOTS.filter((s) => !(EXTRA_SLOTS as readonly string[]).includes(s))
    const wardrobe = [undefined, ...inSprite.flatMap((slot) => itemsFor(slot).map((item) => resolveLook({ [slot]: item.id }, '#77c3ff')))]
    const reach = Math.max(...CAST_KINDS.map((kind) => tallest(kind, kind === 'rider' || kind === 'friend' ? wardrobe : [undefined])))
    expect(reach).toBe(CAST_REACH)
    // in pixels on the screen: a phone held sideways, and a laptop's window
    const phone = pixelFillLayout(844, 186, 3)
    expect(castTopCss(phone)).toBe(phone.offsetY + HIGHEST_CONTACT + LANE.coach - CAST_REACH)
    expect(castTopCss(pixelFillLayout(1100, 484, 2))).toBeCloseTo(-56 + 113 * 2.5)
    // every look in every pose: slow on a busy machine, more so since the minutes ladder's costumes
  }, 20_000)

  it('keeps the tallest helmets on every bike under CAST_REACH, as the road draws it: standing only where the bike lets you, the BMX at the top of its hop', () => {
    // a bike and a helmet together: the penny-farthing seats the rider high, and the crested helm's plume is the tallest
    // thing on a head (the slot-at-a-time case above never puts the two together). A helmet sits on the head the same on
    // every bike, so the few that reach highest on the road bike are the ones that could reach too high on any; and a
    // tilted sprite's top is highest level or at the tilt's ends, so those are the tilts tried
    // (one helmet of each shape: colours don't change how tall it is)
    const shapes = new Map<string, { id: string; top: number }>()
    for (const h of itemsFor('helmet')) {
      const look = resolveLook({ helmet: h.id }, '#77c3ff')
      if (!shapes.has(look.helmet.shape)) shapes.set(look.helmet.shape, { id: h.id, top: -rasterSprite({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look }).box.y0 })
    }
    const tallest = [...shapes.values()].sort((a, b) => b.top - a.top).slice(0, 3)
    expect(tallest.map((h) => h.id)).toContain('helmet.crested')
    let top = 0
    let worst = ''
    for (const bike of itemsFor('bike'))
      for (const helmet of tallest) {
        const look = resolveLook({ bike: bike.id, helmet: helmet.id }, '#77c3ff')
        const frame = look.bike.frame
        for (const tilt of [-TILT_MAX, 0, TILT_MAX])
          for (const standing of canStand(frame) ? [false, true] : [false])
            for (const pedal of [0, PEDAL_FRAMES / 2]) {
              const box = rasterSprite({ kind: 'rider', frame: pedal, spoke: 0, tilt, standing, look }).box
              // frame.ts lifts a standing rider a pixel on the down stroke, the BMX by its hop, the hoverboard by its bob
              const lift = (standing ? 1 : 0) + (frame === 'bmx' ? HOP_PX : frame === 'hover' ? 1 : 0)
              const reach = -box.y0 + lift - (LANE.rider - LANE.coach)
              if (reach > top) [top, worst] = [reach, `${bike.id} ${helmet.id} tilt ${tilt}${standing ? ' standing' : ''}`]
            }
      }
    expect(top, worst).toBeLessThanOrEqual(CAST_REACH)
  }, 30_000)

  it('keeps the secret rider’s photo face under CAST_REACH on every bike, every tilt, standing and at the top of the BMX’s hop; the hair may go 3 px past, as a hat’s tip does', () => {
    // the photo is drawn 1.35 times the pixel head's height (clav-head.ts), so it stands taller than anything in a
    // sprite: its face (from the forehead down) must stay under the banner and the bubble like every rider; the hair
    // over it is an extra, like a hat's tip, and may go under them
    let face = 0
    let hair = 0
    let worst = ''
    for (const bike of itemsFor('bike')) {
      const look = resolveLook({ jersey: 'jersey.clav', bike: bike.id }, '#77c3ff')
      const frame = look.bike.frame
      for (let tilt = -TILT_MAX; tilt <= TILT_MAX; tilt++)
        for (const standing of canStand(frame) ? [false, true] : [false])
          for (const pedal of [0, PEDAL_FRAMES / 2]) {
            const p = rasterSprite({ kind: 'rider', frame: pedal, spoke: 0, tilt, standing, look, photoHead: true }).photo!
            // as the helmets' test: a standing rider's pixel, the BMX's hop, the hoverboard's bob
            const lift = (standing ? 1 : 0) + (frame === 'bmx' ? HOP_PX : frame === 'hover' ? 1 : 0)
            // art px over the far lane's wheels, counting the whole pixel row the top lands in
            const over = (y: number) => -Math.floor(y) + lift - (LANE.rider - LANE.coach)
            if (over(photoFaceTop(p)) > face) [face, worst] = [over(photoFaceTop(p)), `${bike.id} tilt ${tilt}${standing ? ' standing' : ''}`]
            hair = Math.max(hair, over(p.y))
          }
    }
    expect(face, worst).toBeLessThanOrEqual(CAST_REACH)
    expect(hair).toBeGreaterThan(CAST_REACH)
    expect(hair).toBeLessThanOrEqual(CAST_REACH + 3)
    // and the whole photo, hair and all, stays well under the ride screen's metric boxes, on the highest road, at any size
    let deepest = 0
    for (const dpr of DPRS) for (let cssW = 240; cssW <= 2400; cssW += 8) deepest = Math.max(deepest, pixelLayout(cssW, dpr).hud.h)
    expect(HIGHEST_CONTACT + LANE.coach - hair).toBeGreaterThan(deepest)
  }, 30_000)
})
