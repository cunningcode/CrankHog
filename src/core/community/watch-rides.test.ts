import { describe, expect, it } from 'vitest'
import { AvatarClock } from '../avatar/animate'
import { resolveLook } from '../wardrobe'
import { CLOUD_H, CLOUD_W, cloudHead, LOUNGE, watcherCloudScene } from './watch-cloud'
import { BLIMP_NAME_MAX, rideW, RIDE_H, RUMBLE_MS, SKY_RIDE_KINDS, skyName, THRONE_GLINT_S, UFO_LIGHT_S, type RideFrame, type SkyRide } from './watch-rides'

// What a watcher sits in (Hogbucks' Your cloud): each ride round their figure, the cloud's height so it fits the
// sky's band, their face never covered, nothing pink, and nothing that blinks or moves under Reduce Motion.

const look = resolveLook({}, '#2456c9')
const pose = { ...new AvatarClock(1, 0.7).pose(0, true), ...LOUNGE }
const head = cloudHead(look, pose)
const frame = (ride: SkyRide, over: Partial<RideFrame> = {}): RideFrame => ({ ride, t: 1.3, still: false, rumble: null, name: 'DANA', colour: '#2456c9', ...over })
const scene = (ride: SkyRide | null, over: Partial<RideFrame> = {}, bob: 0 | 1 = 0) => watcherCloudScene(look, pose, head, bob, false, ride ? frame(ride, over) : null)
const colours = (px: Uint32Array) => new Set([...px].filter((c) => c >>> 24 > 0).map((c) => c & 0xffffff))

/** Sir Loin's pink, as the wardrobe's extras test reads it: a light, saturated rose. */
const pink = (c: number) => {
  const r = (c & 255) / 255
  const g = ((c >>> 8) & 255) / 255
  const b = ((c >>> 16) & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
  const h = max === min ? 0 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240
  return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
}

describe('the rides a watcher sits in', () => {
  it('are each the cloud’s height, so they fit the sky’s band wherever a cloud does; some wider', () => {
    expect(RIDE_H).toBe(CLOUD_H)
    expect(rideW(null)).toBe(CLOUD_W)
    for (const ride of SKY_RIDE_KINDS) {
      const { art, front } = scene(ride)
      expect([art.w, art.h], ride).toEqual([rideW(ride), CLOUD_H + head.over])
      expect(rideW(ride), ride).toBeGreaterThanOrEqual(CLOUD_W)
      expect(rideW(ride), ride).toBeLessThanOrEqual(CLOUD_W * 1.5)
      expect(front.w, ride).toBe(CLOUD_W)
    }
  })

  it('never cover the watcher’s face: their head shows as it does on a plain cloud', () => {
    const plain = scene(null).art
    // the helmet and the whole face down to the chin, in the middle columns, pixel for pixel (a see-through dome may
    // tint what's round them)
    for (const ride of SKY_RIDE_KINDS) {
      const art = scene(ride).art
      const dx = (art.w >> 1) - (plain.w >> 1)
      for (let y = 0; y < head.over + 22; y++)
        for (let x = (plain.w >> 1) - 9; x < (plain.w >> 1) + 9; x++) {
          const c = plain.px[y * plain.w + x]!
          if (c >>> 24 > 0) expect(art.px[y * art.w + x + dx], `${ride} ${x},${y}`).toBe(c)
        }
    }
  })

  it('hide the figure below the shoulders, so it pops out of the ride', () => {
    for (const ride of SKY_RIDE_KINDS) {
      const { art } = scene(ride)
      const cx = art.w >> 1
      // the middle of the bottom of the figure's box is the ride, never the figure's jersey
      const jersey = look.jersey.base
      const n = parseInt(jersey.slice(1), 16)
      const packed = ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)
      for (let y = head.over + 36; y < art.h; y++) expect((art.px[y * art.w + cx]! & 0xffffff) === packed && ride !== 'blimp', `${ride} row ${y}`).toBe(false)
    }
  })

  it('have nothing pink: Sir Loin is the only pink thing', () => {
    for (const ride of SKY_RIDE_KINDS)
      for (const over of [{}, { rumble: 0.2 }, { t: 7.9 }, { still: true }])
        for (const c of colours(scene(ride, over).art.px)) expect(pink(c), `${ride} #${c.toString(16)}`).toBe(false)
  })

  it('hold still under Reduce Motion: the same picture whatever the clock says', () => {
    for (const ride of SKY_RIDE_KINDS) expect(scene(ride, { still: true, t: 0 }).art.px.join(), ride).toBe(scene(ride, { still: true, t: 9.7 }).art.px.join())
  })

  it('blink no faster than about once a second: the UFO’s bright light moves on every few seconds, the throne glints once in a while', () => {
    // within one of the UFO's steps nothing changes
    expect(scene('ufo', { t: UFO_LIGHT_S * 2 + 0.1 }).art.px.join()).toBe(scene('ufo', { t: UFO_LIGHT_S * 2 + 1.1 }).art.px.join())
    expect(scene('ufo', { t: 0.1 }).art.px.join()).not.toBe(scene('ufo', { t: UFO_LIGHT_S + 0.1 }).art.px.join())
    // the throne's glint shows for half a second in every few
    const plainThrone = scene('throne', { t: THRONE_GLINT_S * 0.5 }).art.px.join()
    expect(scene('throne', { t: THRONE_GLINT_S + 0.2 }).art.px.join()).not.toBe(plainThrone)
    expect(scene('throne', { t: THRONE_GLINT_S + 1.5 }).art.px.join()).toBe(plainThrone)
  })

  it('a storm cloud is grey, and darker with a little shake while it rumbles (no shake under Reduce Motion)', () => {
    const calm = scene('storm').art
    const rumbling = scene('storm', { rumble: 0.1 }).art
    expect(calm.px.join()).not.toBe(scene(null).art.px.join())
    expect(rumbling.px.join()).not.toBe(calm.px.join())
    const late = scene('storm', { rumble: 0.8 }).art
    expect(scene('storm', { rumble: 0.8, still: true }).art.px.join()).toBe(late.px.join())
    expect(RUMBLE_MS).toBeLessThanOrEqual(2_000)
  })

  it('puts the watcher’s name on the blimp’s side, or leaves it blank', () => {
    expect(scene('blimp').art.px.join()).not.toBe(scene('blimp', { name: null }).art.px.join())
  })

  it('lays the ride’s front back over a photo head, the ride’s width', () => {
    const clav = resolveLook({ jersey: 'jersey.clav' }, '#2456c9')
    const h = cloudHead(clav, pose)
    for (const ride of SKY_RIDE_KINDS) {
      const s = watcherCloudScene(clav, pose, h, 0, true, frame(ride))
      if (!s.photo) continue
      expect([s.front.w, s.front.h], ride).toEqual([rideW(ride), s.art.h])
      expect(s.photo.x + s.photo.w, ride).toBeLessThanOrEqual(rideW(ride))
    }
  })
})

describe('the name on a blimp', () => {
  const none = () => false
  it('is the first name in the Pixel Road font’s capitals, accents dropped, short enough to fit', () => {
    expect(skyName('Dana Smith', none)).toBe('DANA')
    expect(skyName('  Zoë  ', none)).toBe('ZOE')
    expect(skyName('Bartholomew', none)).toBe('BARTHOLO')
    expect(skyName('Bartholomew', none)!.length).toBe(BLIMP_NAME_MAX)
    expect(skyName("O'Neil", none)).toBe("O'NEIL")
  })
  it('is left off for no name, one too short or unreadable, and one the word filter refuses', () => {
    expect(skyName(null, none)).toBeNull()
    expect(skyName('J', none)).toBeNull()
    expect(skyName('李雷', none)).toBeNull()
    expect(skyName('Dana', (s) => /dana/i.test(s))).toBeNull()
  })
})
