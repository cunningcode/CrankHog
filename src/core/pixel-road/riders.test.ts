import { describe, expect, it } from 'vitest'
import { BONE, DEFAULT_OUTFIT, HIDE, HOOF, resolveLook, SNOUT, SNOUT_DISC, TUSK, type Outfit } from '../wardrobe'
import { CLAV_PHOTO, CLAV_ROAD, PHOTO_GROW, photoOver } from './clav-head'
import { hex } from './color'
import { drawExtras, Pen, previewMoment, wearsExtras, type Moment } from './extras'
import { jawOpen } from './extras/compose'
import { foamWave, HERO_CAPE } from './extras/rider'
import { BRAND } from './palettes'
import { rasterSprite, SpriteCache, type Sprite } from './sprites'
import { COSTUME_STAND_IN } from './sprites-wardrobe'

// The Hogbucks shop's kit and riders on the Pixel Road (core/wardrobe/riders.ts).

const look = (o: Partial<Outfit> = {}) => resolveLook({ ...DEFAULT_OUTFIT, ...o }, BRAND.stayer)
const sprite = (o: Partial<Outfit>, standing = false, tilt = 0): Sprite => rasterSprite({ kind: 'rider', frame: 3, spoke: 0, tilt, standing, look: look(o) })
const has = (s: Sprite, c: string) => s.px.includes(hex(c) >>> 0)
const riding = (over: Partial<Moment> = {}): Moment => ({ ...previewMoment(0), preview: false, moving: true, speedKmh: 30, effort: 0.7, ...over })
const ticks = Array.from({ length: 120 }, (_, t) => t)

describe("the shop's riders on the Pixel Road", () => {
  it('paints the skeleton’s ribcage over its stand-in colours, in every pose, its bones in bone', () => {
    const stand = [COSTUME_STAND_IN.jersey >>> 0, COSTUME_STAND_IN.shade >>> 0]
    for (const standing of [false, true])
      for (const tilt of [-5, 0, 5]) {
        const s = sprite({ jersey: 'jersey.skeleton' }, standing, tilt)
        expect(s.px.some((p) => stand.includes(p)), `${standing} ${tilt}`).toBe(false)
        expect(has(s, BONE)).toBe(true)
      }
  })

  it('makes the hog an animal: hide down to its trotters, a snout jutting out to its brown disc, a tusk, under the helmet', () => {
    const plain = sprite({})
    const hog = sprite({ jersey: 'jersey.hog-rider', pants: 'pants.panel-gold' })
    for (const c of [HIDE, SNOUT, SNOUT_DISC, TUSK, HOOF]) expect(has(hog, c), c).toBe(true)
    // no shorts and no shoes: the rider's own pants and the shoe's navy are gone
    expect(has(hog, '#d4a72c')).toBe(false)
    expect(has(hog, '#1a2034')).toBe(false)
    // the snout juts out well past where a face ends, at the head's height
    const front = (sp: Sprite) => {
      let x1 = -1
      for (let y = sp.oy - 35; y <= sp.oy - 30; y++) for (let x = 0; x < sp.w; x++) if (sp.px[y * sp.w + x]! >>> 24) x1 = Math.max(x1, x)
      return x1
    }
    expect(front(hog)).toBeGreaterThan(front(plain) + 3)
    expect(has(hog, look().helmet.shell)).toBe(true)
  })

  it('puts the secret rider’s photo head on in place of the helmet, a size up from the rider’s own', () => {
    const plain = sprite({})
    const clav = sprite({ jersey: 'jersey.clav', helmet: 'helmet.road-red' })
    expect(has(clav, '#d7263d')).toBe(false)
    expect(Object.values(CLAV_ROAD.pal).filter((c) => has(clav, c)).length).toBeGreaterThan(4)
    expect(clav.box.y0).toBeLessThan(plain.box.y0)
  })

  it('says where the photo itself goes, 1.35 times the pixel head, its chin on the neck, centred on the pixel head', () => {
    const clav = sprite({ jersey: 'jersey.clav' })
    const p = clav.photo!
    // the pixel head's box, from its own colours on the sprite
    const pal = new Set(Object.values(CLAV_ROAD.pal).map((c) => hex(c) >>> 0))
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < clav.h; y++)
      for (let x = 0; x < clav.w; x++)
        if (pal.has(clav.px[y * clav.w + x]!)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    const head = { x: x0 - clav.ox, y: y0 - clav.oy, w: x1 - x0 + 1, h: y1 - y0 + 1 }
    expect(head.w).toBe(CLAV_ROAD.rows[0]!.length)
    expect(head.h).toBe(CLAV_ROAD.rows.length)
    expect(p).toEqual(photoOver(head.x, head.y, head.w, head.h))
    expect(p.h).toBeCloseTo(head.h * PHOTO_GROW)
    expect(p.w / p.h).toBeCloseTo(CLAV_PHOTO.crop.w / CLAV_PHOTO.crop.h)
    expect(p.y + p.h).toBeCloseTo(head.y + head.h, 9)
    expect(p.x + p.w / 2).toBeCloseTo(head.x + head.w / 2, 9)
    // nobody else has one
    for (const o of [{}, { jersey: 'jersey.skeleton' }, { jersey: 'jersey.hog-rider' }]) expect(sprite(o).photo).toBeUndefined()
  })

  it('leaves the pixel head off only when the photo goes on, and keeps the two sprites apart in the cache', () => {
    const l = look({ jersey: 'jersey.clav' })
    const key = { kind: 'rider' as const, frame: 3, spoke: 0, tilt: 0, standing: false, look: l }
    const pixel = rasterSprite(key)
    const photo = rasterSprite({ ...key, photoHead: true })
    const pal = Object.values(CLAV_ROAD.pal)
    expect(pal.filter((c) => has(pixel, c)).length).toBeGreaterThan(4)
    expect(pal.filter((c) => has(photo, c)).length).toBe(0)
    expect(photo.photo).toEqual(pixel.photo)
    // the neck and body are still there, under where the photo goes
    expect(photo.box.y1).toBe(pixel.box.y1)
    const cache = new SpriteCache()
    expect(cache.get(key)).not.toBe(cache.get({ ...key, photoHead: true }))
    // the flag changes nobody else's sprite
    const plain = { ...key, look: look() }
    expect(cache.get(plain)).toBe(cache.get({ ...plain, photoHead: true }))
  })

  it('turns the photo with the office chair’s spin: narrower as it turns, the back of the head past a half turn', () => {
    const l = look({ jersey: 'jersey.clav', bike: 'bike.chair' })
    const at = (phase: number) => rasterSprite({ kind: 'rider', frame: 3, spoke: 0, tilt: 0, standing: false, look: l, phase, photoHead: true }).photo!
    const still = at(0)
    expect(still.back).toBeUndefined()
    // an eighth of a turn, a quarter (edge on, held at a fifth), and past halfway (turned round)
    expect(at(1).w).toBeCloseTo(still.w * Math.cos(Math.PI / 4))
    expect(at(2).w).toBeCloseTo(still.w * 0.2)
    expect(at(2).back).toBeUndefined()
    expect(at(4).back).toBe(true)
    expect(at(4).w).toBeCloseTo(still.w)
    expect(at(4).h).toBeCloseTo(still.h)
  })

  it('rattles the skeleton’s jaw now and then while riding, on a loop off the bike, and never held still', () => {
    expect(wearsExtras(look({ jersey: 'jersey.skeleton' }))).toBe(true)
    const open = (m: (t: number) => Moment) => ticks.filter((t) => jawOpen(m(t))).length
    const ride = open((t) => riding({ t }))
    expect(ride).toBeGreaterThan(0)
    expect(ride).toBeLessThan(ticks.length / 4)
    expect(open((t) => previewMoment(t))).toBeGreaterThan(0)
    expect(open((t) => riding({ t, still: true }))).toBe(0)
    expect(open((t) => riding({ t, moving: false }))).toBe(0)
  })
})

describe("the shop's kit on the Pixel Road", () => {
  it('waves the foam finger now and then while riding, on a loop off the bike, and holds it up still otherwise', () => {
    const waving = (m: (t: number) => Moment) => ticks.filter((t) => foamWave(m(t)) !== 0).length
    const ride = waving((t) => riding({ t }))
    expect(ride).toBeGreaterThan(0)
    expect(ride).toBeLessThan(ticks.length / 3)
    expect(waving((t) => previewMoment(t))).toBeGreaterThan(ride)
    expect(waving((t) => riding({ t, still: true }))).toBe(0)
    // held up all the same: the finger is drawn over the helmet's height
    const pen = new Pen()
    drawExtras(pen, look({ bits: 'bits.foam-finger' }), { standing: false, tilt: 0, bob: 0 }, riding({ t: 30, still: true }))
    expect(pen.drawn.front.y0).toBeLessThan(pen.oy - 44)
  })

  it('streams the hero cape out further and billows it harder the faster the rider goes', () => {
    const reach = (speedKmh: number) => {
      const pen = new Pen()
      drawExtras(pen, look({ back: 'back.hero-cape' }), { standing: false, tilt: 0, bob: 0 }, riding({ t: 7, speedKmh }))
      return pen.drawn.back.x0
    }
    expect(reach(40)).toBeLessThan(reach(5) - 8)
    // purple and gold, never the minutes ladder's red cape
    const pen = new Pen()
    pen.inks = new Set()
    drawExtras(pen, look({ back: 'back.hero-cape' }), { standing: false, tilt: 0, bob: 0 }, previewMoment(5))
    expect(pen.inks.has(hex(HERO_CAPE.cloth) & 0xffffff)).toBe(true)
    expect(pen.inks.has(hex(HERO_CAPE.gold) & 0xffffff)).toBe(true)
  })

  it('spins the beanie’s propeller faster the faster the rider goes, and not at all held still', () => {
    const turns = (m: (t: number) => Moment) => {
      let n = 0
      let last = ''
      for (const t of ticks.slice(0, 60)) {
        const pen = new Pen()
        drawExtras(pen, look({ hat: 'hat.beanie' }), { standing: false, tilt: 0, bob: 0 }, m(t))
        const now = Array.from(pen.layers.front).join()
        if (last && now !== last) n++
        last = now
      }
      return n
    }
    expect(turns((t) => riding({ t, speedKmh: 40 }))).toBeGreaterThan(turns((t) => riding({ t, speedKmh: 8 })))
    expect(turns(() => riding({ t: 0, still: true }))).toBe(0)
  })

  it('rocks the rubber duck on the bumps and leaves it sitting still under Reduce Motion', () => {
    const frames = (m: (t: number) => Moment) =>
      new Set(
        ticks.slice(0, 30).map((t) => {
          const pen = new Pen()
          drawExtras(pen, look({ hat: 'hat.duck' }), { standing: false, tilt: 0, bob: 0 }, m(t))
          return Array.from(pen.layers.front).join()
        }),
      ).size
    expect(frames((t) => riding({ t }))).toBeGreaterThan(1)
    expect(frames(() => riding({ t: 4, still: true }))).toBe(1)
  })
})
