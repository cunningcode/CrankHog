import { describe, expect, it } from 'vitest'
import { CATALOG, carriesBikeKit, COSTUME_INK, COSTUME_PANTS, DEFAULT_OUTFIT, resolveLook, SHOP_COSTUMES, type Look, type Outfit, type ShopCostume } from '../../wardrobe'
import { hex, mix } from '../color'
import { BRAND } from '../palettes'
import { rasterSprite } from '../sprites'
import { extrasOffsets } from '../sprites-shop'
import { COSTUME_STAND_IN } from '../sprites-wardrobe'
import { COSTUME_PROPS, type PropsAt } from './costume'
import { drawExtras, Pen, previewMoment, wearsExtras, type Moment } from './index'
import { LAYERS } from './pen'

// The Hogbucks shop's costumes on the Pixel Road: the sprite paints the costume,
// and its props are drawn round it with the extras.

const look = (o: Partial<Outfit> = {}): Look => resolveLook({ ...DEFAULT_OUTFIT, ...o }, BRAND.stayer)
const dressed = (c: ShopCostume, o: Partial<Outfit> = {}) => look({ jersey: `jersey.${c}`, ...o })
const SEATED = { standing: false, tilt: 0, bob: 0 }
const AT: PropsAt = { head: [0, 0], body: (p) => p, hip: [0, 0], bike: 'road' }
const riding = (over: Partial<Moment> = {}): Moment => ({ ...previewMoment(5), preview: false, effort: 0.7, speedKmh: 30, overFtp: false, ...over })

const pixels = (pen: Pen): string => LAYERS.map((l) => Array.from(pen.layers[l]).join(',')).join('|')
const drawn = (pen: Pen): number => LAYERS.reduce((n, l) => n + pen.layers[l].reduce((k, p) => k + (p >>> 24 ? 1 : 0), 0), 0)
function props(c: ShopCostume, m: Moment, hat = true): Pen {
  const pen = new Pen()
  pen.reset()
  COSTUME_PROPS[c](pen, m, AT, hat)
  return pen
}
/** Hue, saturation and lightness of a packed pixel's colour. */
function pink(p: number): boolean {
  const [r, g, b] = [p & 255, (p >>> 8) & 255, (p >>> 16) & 255].map((v) => v / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return false
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
}

describe("the shop's costumes on the Pixel Road", () => {
  it('paints every costume over its stand-ins, sleeves too, seated and standing on any slope', () => {
    const stand = [COSTUME_STAND_IN.jersey >>> 0, COSTUME_STAND_IN.shade >>> 0, COSTUME_STAND_IN.sleeve >>> 0, COSTUME_STAND_IN.farSleeve >>> 0]
    for (const c of SHOP_COSTUMES)
      for (const standing of [false, true])
        for (const tilt of [-5, 0, 5])
          for (const frame of [0, 3, 6]) {
            const s = rasterSprite({ kind: 'rider', frame, spoke: 0, tilt, standing, look: dressed(c) })
            expect(s.px.some((p) => stand.includes(p)), `${c} ${standing} ${tilt} ${frame}`).toBe(false)
          }
  })

  it('draws each costume differently, with its props round the sprite', () => {
    const sprites = new Set<string>()
    for (const c of SHOP_COSTUMES) {
      const l = dressed(c)
      expect(wearsExtras(l), c).toBe(true)
      sprites.add(rasterSprite({ kind: 'rider', frame: 5, spoke: 0, tilt: 0, standing: false, look: l }).px.join())
      const pen = new Pen()
      drawExtras(pen, l, SEATED, previewMoment(5))
      expect(drawn(pen), c).toBeGreaterThan(0)
    }
    expect(sprites.size).toBe(SHOP_COSTUMES.length)
  })

  it('has no pink anywhere: the hog costume is brown, as only Sir Loin is pink', () => {
    for (const c of SHOP_COSTUMES) {
      const l = dressed(c)
      for (const standing of [false, true]) for (const p of rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing, look: l }).px) expect(pink(p), c).toBe(false)
      const pen = new Pen()
      pen.inks = new Set()
      for (const m of [previewMoment(3), riding({ overFtp: true, t: 11 }), riding({ moving: false, speedKmh: 0 })]) drawExtras(pen, l, SEATED, m)
      for (const p of pen.inks) expect(pink(p), `${c} #${p.toString(16)}`).toBe(false)
    }
  })

  it('gives way to a hat worn from the hat slot: the costume keeps its body props, loses its headgear', () => {
    const hatted: ShopCostume[] = ['tourist', 'farmer', 'banana', 'dino', 'astro', 'jester', 'hogsuit', 'chef']
    for (const c of hatted) expect(drawn(props(c, previewMoment(5), false)), c).toBeLessThan(drawn(props(c, previewMoment(5), true)))
    for (const c of SHOP_COSTUMES.filter((x) => !hatted.includes(x))) expect(pixels(props(c, previewMoment(5), false)), c).toBe(pixels(props(c, previewMoment(5), true)))
    // through the look: a party hat over the jester takes the jester's cap off
    const pen = new Pen()
    drawExtras(pen, dressed('jester', { hat: 'hat.party' }), SEATED, previewMoment(5))
    const capped = new Pen()
    drawExtras(capped, dressed('jester'), SEATED, previewMoment(5))
    expect(pixels(pen)).not.toBe(pixels(capped))
  })

  it('holds everything still under Reduce Motion', () => {
    for (const c of SHOP_COSTUMES) {
      const a = props(c, riding({ still: true, t: 3, stroke: 1, overFtp: true }))
      const b = props(c, riding({ still: true, t: 40, stroke: 6, overFtp: true }))
      expect(pixels(a), c).toBe(pixels(b))
    }
  })

  it('drips the hot dog’s mustard only over FTP (as the latch says)', () => {
    const under = props('hotdog', riding({ overFtp: false, t: 9 }))
    const over = props('hotdog', riding({ overFtp: true, t: 9 }))
    expect(drawn(over)).toBeGreaterThan(drawn(under))
    // the drops fall: they're somewhere else a moment later
    expect(pixels(props('hotdog', riding({ overFtp: true, t: 12 })))).not.toBe(pixels(over))
  })

  it('bobs the jester’s bells with the pedal stroke', () => {
    expect(pixels(props('jester', riding({ stroke: 0 })))).not.toBe(pixels(props('jester', riding({ stroke: 2 }))))
    // the same stroke, a moment later: the same bells
    expect(pixels(props('jester', riding({ stroke: 2, t: 5 })))).toBe(pixels(props('jester', riding({ stroke: 2, t: 30 }))))
  })

  it('flaps the tie in the wind, and lets it hang when the rider stops', () => {
    const a = props('suit', riding({ t: 4 }))
    expect(pixels(props('suit', riding({ t: 9 })))).not.toBe(pixels(a))
    expect(pixels(props('suit', riding({ moving: false, speedKmh: 0, t: 4 })))).not.toBe(pixels(a))
  })

  it('flaps the dinosaur’s tiny arms', () => {
    expect(pixels(props('dino', riding({ t: 2 })))).not.toBe(pixels(props('dino', riding({ t: 4 }))))
  })
})

describe('the costumes on every bike', () => {
  const bikes = CATALOG.filter((i) => i.slot === 'bike')
  const on = (c: ShopCostume, bike: string) => {
    const l = dressed(c, { bike })
    const sprite = rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look: l })
    const pen = new Pen()
    pen.inks = new Set()
    drawExtras(pen, l, { standing: false, tilt: 0, bob: 0, ...extrasOffsets(l.bike.frame, false, 2) }, previewMoment(5), sprite)
    return { l, sprite, pen }
  }

  it('paints the costume over every stand-in on every bike, the far sleeve too (the unicycle’s arms out)', () => {
    const stand = Object.values(COSTUME_STAND_IN).map((v) => v >>> 0)
    for (const b of bikes)
      for (const c of SHOP_COSTUMES)
        for (const frame of [0, 4]) {
          const s = rasterSprite({ kind: 'rider', frame, spoke: 0, tilt: 0, standing: false, look: dressed(c, { bike: b.id }) })
          expect(s.px.some((p) => stand.includes(p)), `${c} on ${b.id}`).toBe(false)
        }
    // the jester's far sleeve, out for balance on the unicycle, is its own colour in shadow: red behind, gold in front
    const uni = rasterSprite({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look: dressed('jester', { bike: 'bike.unicycle' }) })
    expect(uni.px.includes(mix(hex(COSTUME_INK.jester.red), hex(BRAND.night), 0.32) >>> 0)).toBe(true)
  })

  it('carries the briefcase and the whisk only on a bike built for them, sat on its frame, and nowhere else', () => {
    const kits: Record<'suit' | 'chef', string[]> = { suit: [COSTUME_INK.suit.rack, COSTUME_INK.suit.case], chef: [COSTUME_INK.chef.cage, COSTUME_INK.chef.handle] }
    for (const b of bikes)
      for (const c of ['suit', 'chef'] as const) {
        const { l, sprite, pen } = on(c, b.id)
        const inks = kits[c].map((k) => hex(k) & 0xffffff)
        const shown = inks.some((k) => pen.inks!.has(k))
        expect(shown, `${c} on ${b.id}`).toBe(carriesBikeKit(l.bike.frame))
        if (!shown) continue
        // the rack's strut and the cage touch the bike: a pixel of theirs beside one of the sprite's
        const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < sprite.w && y < sprite.h && (sprite.px[y * sprite.w + x] ?? 0) >>> 24 > 0
        const front = pen.layers.front
        let touches = false
        for (let i = 0; i < front.length && !touches; i++) {
          if (((front[i] ?? 0) & 0xffffff) !== inks[0]) continue
          const x = (i % pen.w) - pen.ox + sprite.ox
          const y = Math.floor(i / pen.w) - pen.oy + sprite.oy
          for (let dy = -1; dy <= 1 && !touches; dy++) for (let dx = -1; dx <= 1 && !touches; dx++) touches = solid(x + dx, y + dy)
        }
        expect(touches, `${c} on ${b.id} sits on the frame`).toBe(true)
      }
  })
})

describe('what the costumes wear on the legs', () => {
  it('dresses the legs a costume covers, whatever pants are chosen, and leaves the hot dog the rider’s own', () => {
    for (const c of SHOP_COSTUMES) {
      const l = dressed(c, { pants: 'pants.plain-olive' })
      const legs = COSTUME_PANTS[c]
      if (legs) expect(l.pants, c).toEqual(legs)
      else expect(l.pants, c).toEqual(look({ pants: 'pants.plain-olive' }).pants)
    }
    expect(dressed('lifeguard').pants.base).toBe(COSTUME_PANTS.lifeguard!.base)
    expect(dressed('tourist').pants.shoes).toBe(COSTUME_PANTS.tourist!.shoes)
  })
})
