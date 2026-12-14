import { describe, expect, it } from 'vitest'
import { DEFAULT_OUTFIT, resolveLook } from '@core/wardrobe'
import { dressedLook, keepSame, WARDROBE_ACCENT } from './store'

const body = resolveLook(DEFAULT_OUTFIT, WARDROBE_ACCENT).body

describe('dressedLook', () => {
  it('dresses an outfit as the rider is seen: the minutes trained, the pet’s hat and treats, a mustache', () => {
    const outfit = { ...DEFAULT_OUTFIT, pet: 'pet.dog', face: 'face.beard' }
    const look = dressedLook(outfit, body, 90_000, { petHat: 'party', petFed: { dog: 12 }, mustache: true })
    expect(look.pet).toMatchObject({ kind: 'dog', hat: 'party', fed: 12 })
    expect(look.mustache).toBe(true)
    // the beard grows with the minutes, as on the real look (a try-on built without them showed it at its smallest)
    expect(look.face.grow).toBeGreaterThan(0)
    expect(look.face).toEqual(resolveLook(outfit, WARDROBE_ACCENT, body, 90_000).face)
  })

  it('leaves out what isn’t there: no pet, no hat or treats; no mustache unless one’s on', () => {
    const look = dressedLook(DEFAULT_OUTFIT, body, 0, { petHat: 'party', petFed: { dog: 12 }, mustache: false })
    expect(look.pet).toEqual({ kind: 'none' })
    expect(look.mustache).toBeUndefined()
    expect(look).toEqual(resolveLook(DEFAULT_OUTFIT, WARDROBE_ACCENT, body, 0))
  })
})

describe('keepSame', () => {
  it('keeps the object it had while the new one says the same, so nothing reading it draws again', () => {
    const body = { sex: 'female' as const, skin: '#c58c62', hair: '#7a4a21' }
    expect(keepSame(body, { ...body })).toBe(body)
    const dressing = { petHat: null, petFed: { dog: 3 }, mustache: false }
    expect(keepSame(dressing, { petHat: null, petFed: { dog: 3 }, mustache: false })).toBe(dressing)
    expect(keepSame(DEFAULT_OUTFIT, { ...DEFAULT_OUTFIT })).toBe(DEFAULT_OUTFIT)
  })

  it('takes the new one once anything in it changes', () => {
    const body = { sex: 'female' as const, skin: '#c58c62', hair: '#7a4a21' }
    const darker = { ...body, hair: '#2b1a0e' }
    expect(keepSame(body, darker)).toBe(darker)
    const fed = { petHat: null, petFed: { dog: 4 }, mustache: false }
    expect(keepSame({ petHat: null, petFed: { dog: 3 }, mustache: false }, fed)).toBe(fed)
  })
})
