import { describe, expect, it } from 'vitest'
import { CATALOG, PET_HATS, PET_KINDS, resolveLook, withPetFed, withPetHat, type Look, type PetHatKind, type PetKind } from '../../wardrobe'
import { AvatarClock } from '../../avatar/animate'
import { AVATAR_H, AVATAR_W, drawAvatarScene, drawRidingScene } from '../../avatar/figure'
import { petLayers } from '../../avatar/pets'
import { hex } from '../color'
import { hslOf } from '../colour-rules'
import { drawExtras } from './compose'
import { Pen } from './pen'
import { avatarTrick, PET_ACT_S, PET_HAT_ART, TOSS, tossFed, tossSwell, TOSS_SWELL, trickFor, trickScale, TRICKS, type PetAct, type PetActKind } from './pet-acts'
import { previewMoment, type Moment } from './shared'

const PETS = CATALOG.filter((i) => i.slot === 'pet' && i.id !== 'pet.none').map((i) => i.id.replace('pet.', '') as PetKind)
const look = (pet: PetKind, hat?: PetHatKind): Look => withPetHat(resolveLook({ pet: `pet.${pet}` }, '#1e59cd'), hat ?? null)
const pose = new AvatarClock(7, 0).pose(1000, true)
const ride = (o: Partial<Moment> = {}): Moment => ({ ...previewMoment(4), preview: false, moving: true, effort: 0.8, speedKmh: 30, ...o })
/** Every colour the road's pen holds after drawing `l`. */
function roadInks(l: Look, m: Moment): Set<number> {
  const pen = new Pen()
  pen.inks = new Set()
  drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, m)
  return pen.inks
}
const layersOf = (pen: Pen) => [pen.layers.pet, pen.layers.petfx, pen.layers.back, pen.layers.front, pen.layers.backfx, pen.layers.fx].map((l) => l.join()).join('|')
const hatInks = (hat: PetHatKind) => Object.values(PET_HAT_ART[hat].pal).map((c) => hex(c) & 0xffffff)

describe('pet hats', () => {
  it('sit on every pet on the road, and beside the avatar, riding now and on a podium', () => {
    for (const pet of PETS)
      for (const hat of PET_HATS.map((h) => h.id)) {
        const road = (l: Look) => {
          const pen = new Pen()
          drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, ride())
          return layersOf(pen)
        }
        expect(road(look(pet, hat)), `${pet} ${hat} on the road`).not.toBe(road(look(pet)))
        // with the hat's own colours
        const inks = roadInks(look(pet, hat), ride())
        for (const c of hatInks(hat)) expect(inks.has(c), `${pet} ${hat} ${c.toString(16)}`).toBe(true)
        for (const place of ['avatar', 'riding', 'podium'] as const) {
          const a = petLayers(look(pet).pet, place, 5, 144, 120)!
          const before = layersOf(a.pen)
          const b = petLayers(look(pet, hat).pet, place, 5, 144, 120)!
          expect(layersOf(b.pen), `${pet} ${hat} ${place}`).not.toBe(before)
        }
      }
  })

  it('changes nothing for a pet without one', () => {
    for (const pet of PETS) {
      const a = petLayers(look(pet).pet, 'avatar', 5, 120, 120)!
      const one = layersOf(a.pen)
      const b = petLayers(look(pet).pet, 'avatar', 5, 120, 120, null, false)!
      expect(layersOf(b.pen), pet).toBe(one)
    }
  })

  it('are never pink (only Sir Loin is), nor anything a trick or a treat draws', () => {
    // the extras' own test of pink (extras.test.ts)
    const pink = (c: number) => {
      const { h, s, l } = hslOf(c)
      return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
    }
    for (const h of Object.values(PET_HAT_ART)) for (const c of Object.values(h.pal)) expect(pink(hex(c)), c).toBe(false)
    for (const pet of PETS)
      for (const kind of ['flip', 'fetch', 'howl', 'treat'] as const)
        for (const s of [0.4, 1, 2, 3]) for (const c of roadInks(look(pet, 'party'), ride({ petAct: { kind, s } }))) expect(pink(c), `${pet} ${kind} ${c.toString(16)}`).toBe(false)
  })

  it('come off with the pet', () => {
    const l = look('dog', 'crown')
    expect(l.pet.hat).toBe('crown')
    expect(withPetHat(l, null).pet.hat).toBeUndefined()
    expect(withPetHat(resolveLook({}, '#1e59cd'), 'crown').pet).toEqual({ kind: 'none' })
    // the same look when nothing changes, so nothing downstream redraws
    expect(withPetHat(l, 'crown')).toBe(l)
  })
})

describe('tricks and treats', () => {
  it('take turns after each finished interval: a backflip, fetch, a victory howl', () => {
    expect([0, 1, 2, 3, 4].map(trickFor)).toEqual(['flip', 'fetch', 'howl', 'flip', 'fetch'])
    expect(TRICKS).toEqual(['flip', 'fetch', 'howl'])
  })

  it('play on the road and end: the pet is back as it was after each one', () => {
    for (const pet of PETS) {
      const still = roadInks(look(pet), ride())
      for (const kind of ['flip', 'fetch', 'howl', 'treat', 'toss'] as const) {
        const pen = new Pen()
        const at = (s: number | null) => {
          drawExtras(pen, look(pet), { standing: false, tilt: 0, bob: 0 }, ride({ petAct: s === null ? null : { kind, s } }))
          return layersOf(pen)
        }
        const plain = at(null)
        // something shows partway through (a flip, a stick, a word, a biscuit)
        const mid = [0.4, 0.8, 1.2, 2.5].map((s) => at(s))
        expect(mid.some((m) => m !== plain), `${pet} ${kind}`).toBe(true)
        // and the pen is left as it found it for the next thing drawn
        expect(at(null), `${pet} ${kind} after`).toBe(plain)
      }
      expect(roadInks(look(pet), ride()), pet).toEqual(still)
    }
  })

  it('turn a pixel pet upside down at the top of a flip', () => {
    const pen = new Pen()
    drawExtras(pen, look('dog', 'crown'), { standing: false, tilt: 0, bob: 0 }, ride({ petAct: { kind: 'flip', s: PET_ACT_S.flip / 2 } }))
    const front = pen.layers.front
    // the dog's tail colour rows: the body is now above its legs' usual place, so the lowest dog pixel is the hat's
    let lowest = -1
    let lowestInk = 0
    for (let y = pen.h - 1; y >= 0 && lowest < 0; y--)
      for (let x = 0; x < pen.ox; x++) {
        const v = front[y * pen.w + x]!
        if (v >>> 24 === 255 && (v & 0xffffff) !== (hex('#111d36') & 0xffffff)) {
          lowest = y
          lowestInk = v & 0xffffff
          break
        }
      }
    // the crown hangs under its head
    expect(hatInks('crown')).toContain(lowestInk)
  })

  it('hold still under Reduce Motion: a howl leaves its word, a treat its biscuit, a flip and a fetch nothing', () => {
    const at = (act: PetAct | null) => {
      const pen = new Pen()
      drawExtras(pen, look('goose'), { standing: false, tilt: 0, bob: 0 }, ride({ still: true, moving: false, petAct: act }))
      return layersOf(pen)
    }
    const plain = at(null)
    expect(at({ kind: 'flip', s: 0.8 })).toBe(plain)
    expect(at({ kind: 'fetch', s: 1.2 })).toBe(plain)
    expect(at({ kind: 'howl', s: 0.1 })).not.toBe(plain)
    expect(at({ kind: 'treat', s: 0.1 })).not.toBe(plain)
  })

  it('show off on a loop beside the avatar, one every 12 s', () => {
    const playing = Array.from({ length: 360 }, (_, i) => avatarTrick(i * 100))
    expect(playing.filter(Boolean).length).toBeGreaterThan(0)
    expect(playing.filter((a) => a === null).length).toBeGreaterThan(200)
    expect(new Set(playing.filter(Boolean).map((a) => a!.kind))).toEqual(new Set(['flip', 'fetch', 'howl']))
    // a treat plays in every picture of the avatar
    const plain = drawAvatarScene(look('dog'), pose, { night: 0, t: 5 }).px.join()
    expect(drawAvatarScene(look('dog'), pose, { night: 0, t: 5, petAct: { kind: 'treat', s: 1.5 } }).px.join()).not.toBe(plain)
    expect(drawRidingScene(look('dog'), 500, 0, false, { kind: 'howl', s: 1 }).px.join()).not.toBe(drawRidingScene(look('dog'), 500, 0).px.join())
  })
})

describe('a treat tossed by a friend watching', () => {
  /** How wide and how high what the pen holds reaches, and its top, pen px over the road (the pet goes behind the rider once grown). */
  function reach(l: Look, s: number, still = false): { w: number; top: number } {
    const pen = new Pen()
    drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, ride({ petAct: { kind: 'toss', s }, ...(still ? { still: true, moving: false } : {}) }))
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    for (const b of [pen.drawn.pet, pen.drawn.back, pen.drawn.front])
      if (b.x1 >= b.x0) {
        x0 = Math.min(x0, b.x0)
        x1 = Math.max(x1, b.x1)
        y0 = Math.min(y0, b.y0)
      }
    return { w: x1 - x0, top: y0 - pen.oy }
  }

  it('swells well past its size and goes straight back down at the burp, a treat bigger after', () => {
    expect(tossSwell(0.5)).toBe(1)
    expect(tossSwell((TOSS.swell + TOSS.burp) / 2 + 0.6)).toBeGreaterThan(1 + TOSS_SWELL * 0.6)
    expect(tossSwell(TOSS.settle + 0.01)).toBe(1)
    expect(tossFed(33, TOSS.burp - 0.01)).toBe(32)
    expect(tossFed(33, TOSS.burp)).toBe(33)
    const goose = withPetFed(look('goose'), 10)
    const before = reach(goose, 0.3).w
    const swollen = reach(goose, TOSS.burp - 0.1).w
    const after = reach(goose, PET_ACT_S.toss - 0.05).w
    expect(swollen).toBeGreaterThan(before * 1.4)
    expect(after).toBeGreaterThanOrEqual(before)
    expect(after).toBeLessThan(swollen)
  })

  it('leaps up for the biscuit, and never swells past the road’s sky, flyers and walkers alike', () => {
    expect(reach(look('dog'), TOSS.catch).top).toBeLessThan(reach(look('dog'), 0.1).top - 10)
    for (const pet of ['dragon', 'elder', 'goose', 'ghost'] as const)
      for (const s of [TOSS.catch, TOSS.burp - 0.1, TOSS.burp + 0.1]) expect(reach(withPetFed(look(pet), 49), s).top, `${pet} ${s}`).toBeGreaterThanOrEqual(-101)
  })

  it('holds a still picture under Reduce Motion: the biscuit and the burp, no swell', () => {
    const goose = withPetFed(look('goose'), 10)
    const plain = reach(goose, 0, true)
    expect(reach(goose, TOSS.burp - 0.1, true)).toEqual(reach(goose, 0.2, true))
    expect(reach(goose, TOSS.burp - 0.1, true).w).toBeLessThan(reach(goose, TOSS.burp - 0.1).w)
    const pen = (s: number | null) => {
      const p = new Pen()
      drawExtras(p, goose, { standing: false, tilt: 0, bob: 0 }, ride({ still: true, moving: false, petAct: s === null ? null : { kind: 'toss', s } }))
      return layersOf(p)
    }
    expect(pen(1)).not.toBe(pen(null))
    expect(plain.w).toBeGreaterThan(0)
  })
})

describe('tricks on a grown pet', () => {
  it('reach further gently as it grows: a full pet’s about twice a new one’s, never four times', () => {
    expect(trickScale(1)).toBe(1)
    expect(trickScale(4)).toBeCloseTo(2.05)
  })

  it('keep a full pet, its hat and crown under the avatar’s sky at every point of every trick and treat, every pet', () => {
    const top = (layer: Uint32Array, w: number): number => {
      for (let i = 0; i < layer.length; i++) if (layer[i]! >>> 24 === 255) return Math.floor(i / w)
      return Infinity
    }
    for (const pet of PET_KINDS)
      for (const hat of [undefined, 'top'] as const) {
        const full = withPetFed(look(pet, hat), 50)
        for (const kind of ['flip', 'fetch', 'howl', 'treat', 'toss'] as PetActKind[])
          for (let s = 0; s < PET_ACT_S[kind]; s += 0.1) {
            // (at a tick with no HONK: core/avatar/pets.ts puts that word up itself)
            const l = petLayers(full.pet, 'avatar', 10, AVATAR_W, AVATAR_H, { kind, s })!
            const y = Math.min(top(l.pen.layers.pet, l.pen.w), top(l.pen.layers.back, l.pen.w), top(l.pen.layers.front, l.pen.w))
            expect(y, `${pet} ${hat ?? 'no hat'} ${kind} ${s.toFixed(1)}`).toBeGreaterThanOrEqual(13)
          }
      }
  })
})
