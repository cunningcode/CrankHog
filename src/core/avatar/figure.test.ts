import { describe, expect, it } from 'vitest'
import { alpha, hex } from '../pixel-road/color'
import { CATALOG, DEFAULT_OUTFIT, EXTRA_SLOTS, resolveBody, resolveLook, type Outfit } from '../wardrobe'
import { AvatarClock, EMOTES, SLOT_FOCUS } from './animate'
import { AVATAR_H, AVATAR_W, bikeBox, drawAvatarScene, drawFigure, drawRidingScene, focusZoom, RIDING_W } from './figure'

const look = (o: Partial<Outfit> = {}, body = {}) => resolveLook({ ...DEFAULT_OUTFIT, ...o }, '#1e59cd', resolveBody(body))
const still = new AvatarClock(1, 0).pose(0, true)
const figure = (l = look(), back = false) => drawFigure(l, still, 113, { back })
const count = (px: Uint32Array, c: string) => px.reduce((n, p) => n + (p === hex(c) >>> 0 ? 1 : 0), 0)

describe('the avatar in pixels', () => {
  it('fills the scene, sky to grass, at its size', () => {
    const art = drawAvatarScene(look(), still, { night: 0 })
    expect([art.w, art.h]).toEqual([AVATAR_W, AVATAR_H])
    expect(art.px.every((p) => alpha(p) === 255)).toBe(true)
  })

  it('draws every item in the catalogue, each differently from the default', () => {
    const plain = figure().px.join()
    const plainBike = drawAvatarScene(look(), still, { night: 0 }).px.join()
    // of the minutes ladder's extras, the avatar wears the hats, faces and backs (the rest are on the road)
    const onRoad: readonly string[] = EXTRA_SLOTS.filter((s) => s !== 'hat' && s !== 'face' && s !== 'back')
    for (const i of CATALOG.filter((x) => !Object.values(DEFAULT_OUTFIT).includes(x.id) && !onRoad.includes(x.slot))) {
      const l = look({ [i.slot]: i.id })
      const drawn = i.slot === 'bike' ? drawAvatarScene(l, still, { night: 0 }).px.join() : figure(l).px.join()
      expect(drawn, i.id).not.toBe(i.slot === 'bike' ? plainBike : plain)
    }
  })

  it('draws the chosen skin and hair, and a ponytail only on a female rider', () => {
    const tan = figure(look({}, { skin: 'tan' }))
    expect(count(tan.px, '#d9a066')).toBeGreaterThan(150)
    expect(count(tan.px, '#efb98f')).toBe(0)
    const male = figure(look({}, { sex: 'male', hair: 'blonde' }))
    const female = figure(look({}, { sex: 'female', hair: 'blonde' }))
    expect(count(female.px, '#d8b25a')).toBeGreaterThan(count(male.px, '#d8b25a') + 30)
  })

  it('keeps a track visor’s lens over shades, and no shades under the helm, as the Pixel Road does', () => {
    const lens = (o: Partial<Outfit>) => count(figure(look(o)).px, '#2a2f3c')
    // the classic shades' dark lens hides under the visor's
    expect(lens({ helmet: 'helmet.visor', eyewear: 'eyewear.classic' })).toBe(lens({ helmet: 'helmet.visor' }))
    expect(figure(look({ helmet: 'helmet.crested', eyewear: 'eyewear.mirror-gold' })).px.join()).toBe(figure(look({ helmet: 'helmet.crested' })).px.join())
  })

  it('shows its back, jersey pockets and no face, when it turns round', () => {
    const front = figure()
    const back = figure(look(), true)
    expect(back.px.join()).not.toBe(front.px.join())
    // the eyes' glints are on the front only
    expect(count(front.px, '#ffffff')).toBeGreaterThan(count(back.px, '#ffffff'))
  })

  it('draws every pose an emote goes through without falling over', () => {
    for (const e of EMOTES) {
      const c = new AvatarClock(4, 0)
      c.play(e, 0)
      for (let t = 0; t < 2600; t += 120) expect(() => drawAvatarScene(look({ eyewear: 'eyewear.goggles' }, { sex: 'female' }), c.pose(t), { night: 1 })).not.toThrow()
    }
  })

  it('rides the Pixel Road’s own rider when out riding, the road rolling by', () => {
    const a = drawRidingScene(look(), 0, 0)
    const b = drawRidingScene(look(), 400, 0)
    expect(a.w).toBe(RIDING_W)
    expect(a.px.join()).not.toBe(b.px.join())
    // the jersey's blue is on the rider
    expect(count(a.px, '#1e59cd')).toBeGreaterThan(5)
  })
})

describe('closing in on the part being changed', () => {
  it('shows the whole picture for the whole fit, and keeps every close-up inside it', () => {
    expect(focusZoom('all')).toEqual({ scale: 1, x: -0, y: -0 })
    for (const f of ['head', 'hat', 'eyes', 'torso', 'back', 'legs', 'bike'] as const) {
      const { scale, x, y } = focusZoom(f)
      expect(scale, f).toBeGreaterThan(1)
      // the zoomed picture still covers the frame: its edges never come inside it
      for (const shift of [x, y]) expect(Math.abs(shift), f).toBeLessThanOrEqual((scale - 1) / 2 + 1e-9)
    }
    // the head is closer than the legs, the shades closer still
    expect(focusZoom('eyes').scale).toBeGreaterThan(focusZoom('head').scale)
    expect(focusZoom('head').scale).toBeGreaterThan(focusZoom('legs').scale)
  })

  it('frames the whole bike drawn, a shop bike as much as the road bike', () => {
    for (const id of ['bike.road', 'bike.penny', 'bike.tandem', 'bike.horse', 'bike.bmx']) {
      const box = bikeBox(look({ bike: id }).bike)!
      expect(box, id).not.toBeNull()
      const { scale, x, y } = focusZoom('bike', box)
      // what the picture shows, as shares of it: the middle moved by the shift, a 1/scale window round it
      const cx = 0.5 - x / scale
      const cy = 0.5 - y / scale
      const half = 0.5 / scale
      expect(box.x0 / AVATAR_W, id).toBeGreaterThanOrEqual(cx - half - 1e-9)
      expect((box.x1 + 1) / AVATAR_W, id).toBeLessThanOrEqual(cx + half + 1e-9)
      expect(box.y0 / AVATAR_H, id).toBeGreaterThanOrEqual(cy - half - 1e-9)
      expect((box.y1 + 1) / AVATAR_H, id).toBeLessThanOrEqual(cy + half + 1e-9)
    }
  })

  it('gives a hat room above the helmet, and turns round for the back', () => {
    expect(SLOT_FOCUS.hat).toBe('hat')
    expect(SLOT_FOCUS.back).toBe('back')
    // the hat's frame reaches higher up the picture than the head's
    const top = (f: 'head' | 'hat') => {
      const z = focusZoom(f)
      return 0.5 - z.y / z.scale - 0.5 / z.scale
    }
    expect(top('hat')).toBeLessThan(top('head'))
  })
})
