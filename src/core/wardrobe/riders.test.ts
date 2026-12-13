import { describe, expect, it } from 'vitest'
import { itemById, itemsFor } from './catalog'
import { DEFAULT_OUTFIT, resolveLook } from './outfit'
import { BONE, CLAV_SKIN, DEEP, HIDE, riderOf } from './riders'
import { computeUnlocks, wornOutfit, type UnlockInput } from './unlocks'

const input = (over: Partial<UnlockInput> = {}): UnlockInput => ({ rides: [], achievements: new Set(), journeysFinished: 0, secrets: [], ...over })
const look = (jersey: string, more: Record<string, string> = {}) =>
  resolveLook({ ...DEFAULT_OUTFIT, jersey, hat: 'hat.crown', face: 'face.handlebar', eyewear: 'eyewear.classic', pants: 'pants.panel-gold', ...more }, '#1e59cd')

describe("the shop's riders", () => {
  it('are jerseys, each a rider of its own, bought in the shop', () => {
    for (const [id, rider] of [
      ['jersey.skeleton', 'skeleton'],
      ['jersey.hog-rider', 'hog-rider'],
      ['jersey.clav', 'clav'],
    ] as const) {
      const item = itemById(id)!
      expect(item.slot).toBe('jersey')
      expect(item.unlock.kind).toBe('bought')
      expect(riderOf(look(id).jersey)).toBe(rider)
    }
    expect(riderOf(look('jersey.tux').jersey)).toBeNull()
  })

  it('puts the skeleton in its suit down the legs, with bone for skin, and keeps the hat, face and shades on the skull', () => {
    const l = look('jersey.skeleton')
    expect(l.body.skin).toBe(BONE)
    expect(l.pants.pattern).toBe('tights')
    expect([l.hat.kind, l.face.kind, l.eyewear.shape]).toEqual(['crown', 'handlebar', 'wrap'])
  })

  it('makes the hog a brown animal all over, whoever wears it: hide down the legs, a hat on the helmet, nothing on its face', () => {
    const l = look('jersey.hog-rider')
    expect(l.body.skin).toBe(HIDE)
    expect(resolveLook({ ...DEFAULT_OUTFIT, jersey: 'jersey.hog-rider' }, '#1e59cd', { sex: 'female', skin: '#efb98f', hair: '#3b2518' }).body.sex).toBe('male')
    expect(l.pants).toMatchObject({ pattern: 'tights', base: HIDE, socks: HIDE })
    expect([l.hat.kind, l.face.kind, l.eyewear.shape]).toEqual(['crown', 'none', 'none'])
  })

  it('dresses the secret rider in the brainrot kit, with nothing over the photo head', () => {
    const l = look('jersey.clav', { pants: 'pants.jeans' })
    expect(l.jersey).toMatchObject({ base: DEEP.purple, trim: [DEEP.violet] })
    expect(l.pants).toMatchObject({ pattern: 'panel', base: DEEP.purple, trim: DEEP.cyan, socks: DEEP.yellow })
    expect([l.hat.kind, l.face.kind, l.eyewear.shape]).toEqual(['none', 'none', 'none'])
    expect(l.body).toMatchObject({ sex: 'male', skin: CLAV_SKIN })
  })

  it('takes nothing off the outfit: another jersey wears it all again', () => {
    const l = look('jersey.tux')
    expect([l.hat.kind, l.face.kind, l.eyewear.shape, l.pants.pattern]).toEqual(['crown', 'handlebar', 'wrap', 'panel'])
  })
})

describe('the secret rider in the wardrobe', () => {
  const bought = new Set(['jersey.clav'])
  it('opens only when bought and the secret is found too', () => {
    expect(computeUnlocks(input({ bought })).unlocked.has('jersey.clav')).toBe(false)
    expect(computeUnlocks(input({ secrets: ['mog'] })).unlocked.has('jersey.clav')).toBe(false)
    expect(computeUnlocks(input({ bought, secrets: ['mog'] })).unlocked.has('jersey.clav')).toBe(true)
  })

  it('is never worn where the secret is left out (the iPhone): the jersey goes back to the default', () => {
    const unlocked = computeUnlocks(input({ bought, secrets: [] })).unlocked
    expect(wornOutfit({ ...DEFAULT_OUTFIT, jersey: 'jersey.clav' }, unlocked).jersey).toBe(DEFAULT_OUTFIT.jersey)
  })

  it('is the only bought item behind a secret', () => {
    expect(itemsFor('jersey').filter((i) => i.secret).map((i) => i.id)).toEqual(['jersey.clav'])
  })
})
