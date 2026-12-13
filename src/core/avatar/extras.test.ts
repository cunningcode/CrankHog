import { describe, expect, it } from 'vitest'
import { CLAV_HAIR, CLAV_SKIN, DEFAULT_OUTFIT, resolveLook, type Outfit } from '../wardrobe'
import { CLAV_AVATAR, CLAV_PHOTO, PHOTO_GROW } from '../pixel-road/clav-head'
import { hex } from '../pixel-road/color'
import type { Pose } from './animate'
import { drawAvatarScene, drawFigure, drawRidingScene, FIGURE_CX, FIGURE_GROUND, figurePhoto, ridingPhoto, scenePhoto } from './figure'
import { costumeAt } from './extras'

const look = (o: Partial<Outfit> = {}) => resolveLook({ ...DEFAULT_OUTFIT, ...o }, '#1e59cd')
const riding = (o: Partial<Outfit> = {}) => drawRidingScene(look(o), 1200, 0).px.join()

describe("the minutes ladder's extras on the avatar", () => {
  it('rides in the hat, the face and the back pieces, and the bike bits, while out riding', () => {
    const plain = riding()
    for (const o of [{ hat: 'hat.crown' }, { face: 'face.handlebar' }, { back: 'back.sword' }, { bits: 'bits.flag' }]) expect(riding(o), JSON.stringify(o)).not.toBe(plain)
  })

  it('takes the pet along, and leaves trails and auras on the road', () => {
    const plain = riding()
    expect(riding({ pet: 'pet.dragon' })).not.toBe(plain)
    for (const o of [{ trail: 'trail.rainbow' }, { aura: 'aura.ascended' }]) expect(riding(o), JSON.stringify(o)).toBe(plain)
  })

  it('paints only the costumes', () => {
    expect(costumeAt(look().jersey, 0, 35, false)).toBeNull()
    expect(costumeAt(look({ jersey: 'jersey.hoops' }).jersey, 0, 35, false)).toBeNull()
    for (const id of ['jersey.hivis', 'jersey.hawaiian', 'jersey.muscles', 'jersey.tux', 'jersey.knight']) expect(costumeAt(look({ jersey: id }).jersey, 2, 35, true), id).not.toBeNull()
  })
})

const STAND: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'down', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }
const figure = (o: Partial<Outfit> = {}, pose: Partial<Pose> = {}, back = false) => drawFigure(look(o), { ...STAND, ...pose }, FIGURE_GROUND, { back })
/** The pixel head's own colours: its palette but the skin and hair the arms and the back of the head share. */
const HEAD_ONLY = Object.values(CLAV_AVATAR.pal)
  .filter((c) => c !== CLAV_SKIN && c !== CLAV_HAIR)
  .map((c) => hex(c) >>> 0)
const highest = (px: Uint32Array, w: number) => {
  for (let i = 0; i < px.length; i++) if (px[i]! >>> 24) return Math.floor(i / w)
  return Infinity
}

describe("the shop's things on the avatar", () => {
  it('draws each piece of kit and each rider face on and from behind, every one its own', () => {
    const ids: Partial<Outfit>[] = [{}, { back: 'back.hero-cape' }, { hat: 'hat.duck' }, { hat: 'hat.beanie' }, { bits: 'bits.foam-finger' }, { jersey: 'jersey.skeleton' }, { jersey: 'jersey.hog-rider' }, { jersey: 'jersey.clav' }]
    for (const back of [false, true]) {
      const drawn = ids.map((o) => figure(o, {}, back).px.join())
      expect(new Set(drawn).size, `back ${back}`).toBe(ids.length)
    }
  })

  it('holds the foam finger up over the helmet, and waves it with the avatar', () => {
    const plain = figure()
    const foam = figure({ bits: 'bits.foam-finger' })
    expect(highest(foam.px, foam.w)).toBeLessThan(highest(plain.px, plain.w))
    expect(figure({ bits: 'bits.foam-finger' }, { armR: 'wave1' }).px.join()).not.toBe(figure({ bits: 'bits.foam-finger' }, { armR: 'wave2' }).px.join())
  })

  it('shows the secret rider’s photo head, in pixels, with no helmet', () => {
    const a = figure({ jersey: 'jersey.clav', helmet: 'helmet.road-red' })
    expect(a.px.includes(hex('#d7263d') >>> 0)).toBe(false)
    expect(Object.values(CLAV_AVATAR.pal).filter((c) => a.px.includes(hex(c) >>> 0)).length).toBeGreaterThan(6)
  })

  it('says where the photo itself goes over the pixel head: 1.35 times its height, its chin on the neck, centred on it', () => {
    const clav = look({ jersey: 'jersey.clav' })
    const pixel = drawFigure(clav, STAND, FIGURE_GROUND)
    const pal = new Set(HEAD_ONLY)
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1]
    for (let y = 0; y < pixel.h; y++)
      for (let x = 0; x < pixel.w; x++) if (pal.has(pixel.px[y * pixel.w + x]!)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    const p = figurePhoto(clav, STAND, FIGURE_GROUND)!
    expect(y1 - y0 + 1).toBe(CLAV_AVATAR.rows.length)
    expect(p.h).toBeCloseTo((y1 - y0 + 1) * PHOTO_GROW)
    expect(p.w / p.h).toBeCloseTo(CLAV_PHOTO.crop.w / CLAV_PHOTO.crop.h)
    expect(p.y + p.h).toBeCloseTo(y1 + 1, 9)
    expect(p.x + p.w / 2).toBeCloseTo((x0 + x1 + 1) / 2, 9)
    // nobody else, and no coach, has one
    expect(figurePhoto(look(), STAND, FIGURE_GROUND)).toBeNull()
  })

  it('leaves the pixel head off only when the photo goes on, keeping the neck it sits on, and turns it round from behind', () => {
    const clav = look({ jersey: 'jersey.clav' })
    const pal = HEAD_ONLY
    const photo = drawFigure(clav, STAND, FIGURE_GROUND, { photoHead: true })
    expect(pal.filter((c) => photo.px.includes(c)).length).toBe(0)
    // the neck's still there, right under where the chin goes
    const p = figurePhoto(clav, STAND, FIGURE_GROUND)!
    expect(photo.get(Math.round(FIGURE_CX), Math.round(p.y + p.h) + 1) >>> 24).toBeGreaterThan(0)
    // from behind: the back of it, turned round, in the same place and size
    const back = figurePhoto(clav, STAND, FIGURE_GROUND, { back: true })!
    expect(back.back).toBe(true)
    expect(back.h).toBeCloseTo(p.h)
    expect(back.y).toBeCloseTo(p.y)
    expect(drawFigure(clav, STAND, FIGURE_GROUND, { back: true, photoHead: true }).px.join()).not.toBe(drawFigure(clav, STAND, FIGURE_GROUND, { back: true }).px.join())
  })

  it('narrows the photo as the avatar turns, and puts it on the riding sprite where the road draws it', () => {
    const clav = look({ jersey: 'jersey.clav' })
    const face = scenePhoto(clav, { ...STAND, turn: 1 }, { night: 0 })!
    const turning = scenePhoto(clav, { ...STAND, turn: 0.5 }, { night: 0 })!
    expect(turning.w).toBeCloseTo(face.w / 2)
    expect(turning.h).toBeCloseTo(face.h)
    expect(scenePhoto(clav, { ...STAND, turn: -1 }, { night: 0 })!.back).toBe(true)
    expect(scenePhoto(look(), STAND, { night: 0 })).toBeNull()
    // the scene draws the pixel head only without the photo
    const pal = HEAD_ONLY
    expect(pal.filter((c) => drawAvatarScene(clav, STAND, { night: 0, photoHead: true }).px.includes(c)).length).toBe(0)
    const r = ridingPhoto(clav, 1200, true)!
    expect(r.h).toBeGreaterThan(18)
    expect(r.y).toBeGreaterThan(0)
    expect(ridingPhoto(look(), 1200)).toBeNull()
    expect(drawRidingScene(clav, 1200, 0, true).px.join()).not.toBe(drawRidingScene(clav, 1200, 0).px.join())
  })

  it('paints the riders’ bodies as costumes are painted', () => {
    for (const id of ['jersey.skeleton', 'jersey.hog-rider']) expect(costumeAt(look({ jersey: id }).jersey, 2, 35, false), id).not.toBeNull()
  })
})
