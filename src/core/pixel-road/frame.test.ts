import { describe, expect, it } from 'vitest'
import { createWorld } from './biomes'
import { alpha, hex } from './color'
import { hasGlyph } from './font'
import { GHOST_ALPHA, renderFrame, type SceneInput } from './frame'
import { ART_H, castBox, castScreenX, GHOST_IN_SHOT_M, intersects, pixelLayout, ROAD_BASE, LANE } from './layout'
import { BRAND } from './palettes'
import { Raster } from './raster'
import { FLAT_ROAD, ROAD_HEIGHT_MAX } from './road'
import { CAST_KINDS, PART, PEDAL_FRAMES, SPOKE_FRAMES, SpriteCache, TILT_MAX, rasterSprite, solveKnee, standingNext, tiltStep, type Sprite } from './sprites'
import { CLEAR } from './weather'
import { DEFAULT_OUTFIT, resolveLook } from '../wardrobe'

const NIGHT = hex(BRAND.night)

function allSprites(): { kind: (typeof CAST_KINDS)[number]; s: Sprite }[] {
  const out: { kind: (typeof CAST_KINDS)[number]; s: Sprite }[] = []
  for (const kind of CAST_KINDS)
    for (let frame = 0; frame < PEDAL_FRAMES; frame++)
      for (let tilt = -TILT_MAX; tilt <= TILT_MAX; tilt++)
        for (const standing of [false, true]) out.push({ kind, s: rasterSprite({ kind, frame, spoke: frame % SPOKE_FRAMES, tilt, standing, jerseyHue: 200 }) })
  return out
}
const SPRITES = allSprites()

describe('the cast', () => {
  it('solves the knee forward with both bones at their length', () => {
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const pedal = [-1 + Math.cos(a) * 4, -6 + Math.sin(a) * 4] as const
      const k = solveKnee([-5, -23], pedal, 10, 10)
      expect(Math.hypot(k[0] + 5, k[1] + 23)).toBeCloseTo(10)
      const reach = Math.hypot(pedal[0] + 5, pedal[1] + 23)
      if (reach < 19.9) expect(Math.hypot(k[0] - pedal[0], k[1] - pedal[1])).toBeCloseTo(10)
      expect(k[0]).toBeGreaterThan(-5)
    }
  })

  it('has eight different pedal frames', () => {
    const frames = new Set(Array.from({ length: PEDAL_FRAMES }, (_, f) => rasterSprite({ kind: 'rider', frame: f, spoke: 0, tilt: 0, standing: false }).px.join()))
    expect(frames.size).toBe(PEDAL_FRAMES)
  })

  it('outlines every body in Night, and leaves no body pixel touching empty space', () => {
    for (const { s } of SPRITES.filter((_, i) => i % 7 === 0)) {
      for (let y = 0; y < s.h; y++)
        for (let x = 0; x < s.w; x++) {
          const i = y * s.w + x
          const part = s.part[i]
          if (part === PART.outline) expect(s.px[i]).toBe(NIGHT >>> 0)
          if (part === PART.body || part === PART.tusk || part === PART.snout) {
            for (const j of [i - 1, i + 1, i - s.w, i + s.w]) expect(alpha(s.px[j] ?? 0)).toBeGreaterThan(0)
          }
        }
    }
  })

  it('keeps Sir Loin’s tusk in clear air, never touching his snout', () => {
    for (const { kind, s } of SPRITES) {
      if (kind !== 'hog') continue
      let tusk = 0
      for (let i = 0; i < s.part.length; i++) {
        if (s.part[i] !== PART.tusk) continue
        tusk++
        for (const j of [i - 1, i + 1, i - s.w, i + s.w]) expect(s.part[j]).not.toBe(PART.snout)
      }
      expect(tusk).toBeGreaterThan(0)
    }
  })

  it('wears the cap with the track stripes', () => {
    const s = rasterSprite({ kind: 'hog', frame: 0, spoke: 0, tilt: 0, standing: false })
    const colours = new Set(s.px)
    for (const c of [BRAND.azure, BRAND.sprinter, BRAND.board, BRAND.hog, BRAND.tusk]) expect(colours.has(hex(c) >>> 0)).toBe(true)
  })

  it('tilts with the road and stands without flickering', () => {
    expect(tiltStep(0)).toBe(0)
    expect(tiltStep(0.2)).toBeLessThan(0)
    expect(Math.abs(tiltStep(5))).toBe(TILT_MAX)
    expect(standingNext(false, 4)).toBe(false)
    expect(standingNext(false, 5)).toBe(true)
    expect(standingNext(true, 4)).toBe(true)
    expect(standingNext(true, 3)).toBe(false)
  })

  it('caches sprites by pose and drops the oldest when full', () => {
    const c = new SpriteCache(4)
    for (let f = 0; f < 6; f++) c.get({ kind: 'rider', frame: f, spoke: 0, tilt: 0, standing: false })
    expect(c.size).toBe(4)
    const a = c.get({ kind: 'rider', frame: 5, spoke: 0, tilt: 0, standing: false })
    expect(c.get({ kind: 'rider', frame: 5, spoke: 0, tilt: 0, standing: false })).toBe(a)
    c.clear()
    expect(c.size).toBe(0)
  })
})

describe('the layout', () => {
  it('scales by exactly a whole number of device pixels, the canvas overhanging the panel by under one art pixel', () => {
    for (const dpr of [1, 1.5, 2, 3]) {
      for (let cssW = 300; cssW <= 1600; cssW++) {
        const l = pixelLayout(cssW, dpr)
        expect(l.artW).toBeGreaterThanOrEqual(288)
        expect(l.artW).toBeLessThanOrEqual(960)
        expect(l.cssH).toBeCloseTo(ART_H * l.cssPerArt)
        expect(l.cssPerArt).toBeGreaterThan(0.8)
        // (a panel so narrow the art can't shrink further stretches instead)
        if (l.artW === 288) continue
        const devicePx = l.cssPerArt * dpr
        expect(Math.abs(devicePx - Math.round(devicePx)), `${cssW} css px at ${dpr}x`).toBeLessThan(1e-9)
        expect(l.canvasCssW).toBeGreaterThanOrEqual(cssW - 1e-9)
        expect(l.canvasCssW - cssW).toBeLessThan(l.cssPerArt)
        expect(l.offsetX).toBeCloseTo((cssW - l.canvasCssW) / 2)
      }
    }
    // a very wide panel takes bigger pixels rather than stretching
    const huge = pixelLayout(4000, 1)
    expect(huge.artW).toBeLessThanOrEqual(960)
    expect(Number.isInteger(huge.cssPerArt)).toBe(true)
  })

  it('never lets a rider touch the metric boxes, at any size, pose, hill or gap', () => {
    // A rider's height on screen doesn't depend on the panel, and the boxes' band doesn't depend on the rider,
    // so the two are worked out separately: the highest any rider's pixels reach, over every sprite, the
    // highest and lowest road and a standing bob, against the deepest the band reaches at any size.
    let highest = Infinity
    for (const { kind, s } of SPRITES)
      for (const roadH of [-ROAD_HEIGHT_MAX, 0, ROAD_HEIGHT_MAX])
        for (const bob of [0, 1]) highest = Math.min(highest, castBox(kind, 100, roadH, s, bob).y)
    let deepest = 0
    for (const dpr of [1, 1.25, 1.5, 2, 2.5, 3])
      for (let cssW = 240; cssW <= 2400; cssW += 4) {
        const l = pixelLayout(cssW, dpr)
        expect(l.hud.y).toBe(0)
        deepest = Math.max(deepest, l.hud.y + l.hud.h)
      }
    expect(highest).toBeGreaterThan(deepest)
    // and the same thing asked directly, for the extremes
    const top = SPRITES.reduce((best, c) => (castBox(c.kind, 0, ROAD_HEIGHT_MAX, c.s, 1).y < castBox(best.kind, 0, ROAD_HEIGHT_MAX, best.s, 1).y ? c : best))
    for (const cssW of [240, 559, 560, 2400]) {
      const l = pixelLayout(cssW, 3)
      expect(intersects({ ...castBox(top.kind, l.riderX, ROAD_HEIGHT_MAX, top.s, 1), x: 0, w: l.artW }, l.hud)).toBe(false)
    }
    // and the lanes put the coach and Sir Loin a little further up the road than you
    expect(LANE.coach).toBeLessThan(LANE.rider)
    expect(ROAD_BASE).toBe(174)
  })

  it('rides a friend’s ghost between the lanes, where you ride when level, off the left of the screen well behind', () => {
    expect(LANE.ghost).toBeGreaterThan(LANE.coach)
    expect(LANE.ghost).toBeLessThan(LANE.rider)
    for (const cssW of [240, 800, 2400]) {
      const l = pixelLayout(cssW, 2)
      expect(castScreenX(l, 'ghost', 0)).toBe(l.riderX)
      expect(castScreenX(l, 'ghost', 30)).toBeGreaterThan(l.riderX)
      expect(castScreenX(l, 'ghost', GHOST_IN_SHOT_M)).toBeLessThan(l.artW)
      expect(castScreenX(l, 'ghost', -GHOST_IN_SHOT_M) + 30).toBeLessThan(0)
    }
  })
})

describe('the raster', () => {
  it('lays a sprite over what’s there at some opacity, in eighths, leaving its clear pixels alone', () => {
    const r = new Raster(2, 1)
    r.fill(hex('#000000'))
    const block = { w: 2, h: 1, px: Uint32Array.from([hex('#ffffff') >>> 0, 0]) }
    r.blendBlit(block, 0, 0, 0.5)
    expect(r.get(0, 0) & 255).toBe(128)
    expect(r.get(1, 0) >>> 0).toBe(hex('#000000') >>> 0)
    r.blendBlit(block, 0, 0, 1)
    expect(r.get(0, 0) >>> 0).toBe(hex('#ffffff') >>> 0)
    // and nothing for nothing
    r.fill(hex('#000000'))
    r.blendBlit(block, 0, 0, 0.02)
    expect(r.get(0, 0) >>> 0).toBe(hex('#000000') >>> 0)
  })
})

describe('a frame', () => {
  const world = createWorld(2026)
  const scene = (over: Partial<SceneInput> = {}): SceneInput => ({
    world,
    artW: 384,
    riderX: 123,
    cameraM: 1999.5,
    animS: 12,
    weather: CLEAR,
    night: 0,
    cast: [
      { kind: 'coach', x: 150, crankRad: 1, wheelM: 2000, standing: false, jerseyHue: 160 },
      { kind: 'rider', x: 123, crankRad: 0.3, wheelM: 2000, standing: false },
    ],
    boards: { unitM: 1000, label: 'km' },
    ...over,
  })
  const draw = (s: SceneInput) => {
    const r = new Raster(s.artW, ART_H)
    renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
    return r
  }

  it('writes every pixel, opaque', () => {
    const r = draw(scene())
    for (const p of r.px) expect(alpha(p)).toBe(255)
  })

  it('draws the same pixels for the same input', () => {
    expect(draw(scene()).px).toEqual(draw(scene()).px)
    expect(draw(scene({ night: 1, weather: { ...CLEAR, overcast: 1, rain: 1 } })).px).toEqual(draw(scene({ night: 1, weather: { ...CLEAR, overcast: 1, rain: 1 } })).px)
  })

  it('puts up a distance board only when asked', () => {
    const board = hex(BRAND.board) >>> 0
    const count = (r: Raster) => r.px.reduce((n, p) => n + (p === board ? 1 : 0), 0)
    expect(count(draw(scene()))).toBeGreaterThan(count(draw(scene({ boards: null }))))
    for (const ch of '0123456789 kmi') expect(hasGlyph(ch)).toBe(true)
  })

  it('draws night darker than day', () => {
    const sum = (r: Raster) => r.px.reduce((n, p) => n + (p & 255) + ((p >>> 8) & 255) + ((p >>> 16) & 255), 0)
    expect(sum(draw(scene({ night: 1 })))).toBeLessThan(sum(draw(scene({ night: 0 }))) * 0.7)
  })

  it('draws a friend’s ghost see-through, with no shadow under it', () => {
    const ghost = { kind: 'ghost' as const, x: 230, crankRad: 0.3, wheelM: 2010, standing: false }
    const without = draw(scene())
    const withGhost = draw(scene({ cast: [scene().cast[0]!, ghost, scene().cast[1]!] }))
    expect(withGhost.px).not.toEqual(without.px)
    // every pixel it changed is a blend of the scene and the ghost: none is a ghost colour laid on solid
    const sprite = rasterSprite({ kind: 'ghost', frame: 0, spoke: 0, tilt: 0, standing: false })
    const solid = new Set(Array.from(sprite.px).filter((p) => p !== 0))
    let changed = 0
    for (let i = 0; i < withGhost.px.length; i++) {
      if (withGhost.px[i] === without.px[i]) continue
      changed++
      expect(solid.has(withGhost.px[i]!)).toBe(false)
    }
    expect(changed).toBeGreaterThan(100)
    expect(GHOST_ALPHA).toBeGreaterThan(0.3)
    expect(GHOST_ALPHA).toBeLessThan(0.8)
  })

  it('says where the secret rider’s photo head goes, keeps it in the rider’s box for clicks, and leaves the pixel head off only when asked', () => {
    const clav = resolveLook({ ...DEFAULT_OUTFIT, jersey: 'jersey.clav' }, BRAND.stayer)
    const cast = (photoHead: boolean): SceneInput['cast'] => [scene().cast[0]!, { ...scene().cast[1]!, look: clav, photoHead }]
    const run = (s: SceneInput) => {
      const r = new Raster(s.artW, ART_H)
      return { r, shown: renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() }) }
    }
    // on a flat road, so the sprite below is the one the frame drew
    const withPhoto = run(scene({ cast: cast(true), road: FLAT_ROAD }))
    const pixel = run(scene({ cast: cast(false), road: FLAT_ROAD }))
    expect(run(scene()).shown.photos).toBeUndefined()
    // where the photo goes doesn't depend on whether the pixel head is drawn under it
    expect(withPhoto.shown.photos).toHaveLength(1)
    expect(pixel.shown.photos).toEqual(withPhoto.shown.photos)
    const p = withPhoto.shown.photos![0]!
    const sprite = rasterSprite({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look: clav })
    expect(p.w).toBeCloseTo(sprite.photo!.w)
    expect(p.x).toBeCloseTo(123 + sprite.photo!.x)
    // the rider's box takes in the whole photo, so a click on the face is never a click on a board behind
    const box = withPhoto.shown.cast[1]!
    expect(box.y).toBeLessThanOrEqual(Math.floor(p.y))
    expect(box.x).toBeLessThanOrEqual(Math.floor(p.x))
    expect(box.x + box.w).toBeGreaterThanOrEqual(Math.ceil(p.x + p.w))
    expect(withPhoto.r.px).not.toEqual(pixel.r.px)
    // a friend's ghost is faceless grey: never a photo
    expect(run(scene({ cast: [{ kind: 'ghost', x: 200, crankRad: 0, wheelM: 2000, standing: false, look: clav, photoHead: true }] })).shown.photos).toBeUndefined()
  })

  it('draws every biome and weather at any width without leaving the frame', () => {
    for (let i = 0; i < 6; i++) {
      const seg = world.segment(i)
      for (const artW of [288, 512, 960])
        for (const weather of [CLEAR, { ...CLEAR, overcast: 1, rain: 1 }, { ...CLEAR, fog: 1 }, { ...CLEAR, snow: 1 }, { ...CLEAR, dust: 1 }]) {
          const r = draw(scene({ artW, riderX: Math.round(artW * 0.32), cameraM: seg.startM + seg.lengthM * 0.45, weather, night: i % 2 }))
          expect(r.px.length).toBe(artW * ART_H)
        }
    }
  })
})
