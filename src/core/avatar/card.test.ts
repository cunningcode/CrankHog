import { describe, expect, it } from 'vitest'
import { DEFAULT_OUTFIT, resolveLook } from '../wardrobe'
import { avatarCard, cardLook, readAvatar } from './card'

describe('the avatar friends get', () => {
  it('goes up as item and colour ids, and comes back the same', () => {
    const card = avatarCard({ ...DEFAULT_OUTFIT, helmet: 'helmet.propeller', eyewear: 'eyewear.classic' }, { sex: 'female', skin: 'umber', hair: 'auburn' })
    expect(readAvatar(JSON.parse(JSON.stringify(card)))).toEqual(card)
    const look = cardLook(card, '#1e59cd')
    expect(look.helmet.shape).toBe('propeller')
    expect(look.eyewear.shape).toBe('wrap')
    expect(look.body).toEqual({ sex: 'female', skin: '#7d5032', hair: '#8a3b1e' })
  })

  it('wears the default for a newer item it doesn’t know, and drops what isn’t an avatar', () => {
    const card = readAvatar({ v: 1, outfit: { helmet: 'helmet.from-2027', jersey: 42, bike: 'bike.mtb', cape: 'x', hat: 'Not An Id' }, sex: 'robot', skin: 'green', hair: 'auburn' })!
    expect(card).toEqual({ v: 1, outfit: { helmet: 'helmet.from-2027', bike: 'bike.mtb' }, sex: 'male', skin: 'peach', hair: 'auburn' })
    expect(cardLook(card, '#1e59cd').helmet).toEqual(resolveLook({}, '#1e59cd').helmet)
    for (const bad of [null, 'avatar', [1], { v: 0, outfit: {} }, { outfit: {} }]) expect(readAvatar(bad)).toBeNull()
    // a later version's card: what this one knows is read, the rest left
    expect(readAvatar({ v: 2, outfit: { bike: 'bike.mtb' }, sex: 'female', skin: 'tan', hair: 'grey', aura: 'glow' })).toEqual({ v: 1, outfit: { bike: 'bike.mtb' }, sex: 'female', skin: 'tan', hair: 'grey' })
  })

  it('carries how many treats the pet has had, as a count only, and friends draw it that big', () => {
    const worn = { ...DEFAULT_OUTFIT, pet: 'pet.goose' }
    const body = { sex: 'male' as const, skin: 'peach', hair: 'auburn' }
    const card = avatarCard(worn, body, null, null, 32)
    expect(card.petFed).toBe(32)
    expect(readAvatar(JSON.parse(JSON.stringify(card)))).toEqual(card)
    expect(cardLook(card, '#1e59cd').pet.fed).toBe(32)
    // none is left out; nonsense is dropped, and more than full is full
    expect(avatarCard(worn, body)).not.toHaveProperty('petFed')
    expect(readAvatar({ ...avatarCard(worn, body), petFed: 'lots' })).toEqual(avatarCard(worn, body))
    expect(readAvatar({ ...avatarCard(worn, body), petFed: 500 })!.petFed).toBe(50)
    // an older card, from before treats, draws the pet at its starting size
    expect(cardLook(avatarCard(worn, body), '#1e59cd').pet).not.toHaveProperty('fed')
  })

  it("never carries a pet's name: it stays on the rider's own devices, out of reach of reports", () => {
    const worn = { ...DEFAULT_OUTFIT, pet: 'pet.dragon' }
    const body = { sex: 'male' as const, skin: 'peach', hair: 'auburn' }
    expect(JSON.stringify(avatarCard(worn, body))).not.toMatch(/name/i)
    expect(readAvatar({ ...avatarCard(worn, body), petName: 'Smaug' })).toEqual(avatarCard(worn, body))
  })

  it('carries the pet’s hat from the shop as an id, drawn on the pet, and drops one it doesn’t know', () => {
    const worn = { ...DEFAULT_OUTFIT, pet: 'pet.dog' }
    const body = { sex: 'male' as const, skin: 'peach', hair: 'auburn' }
    const card = avatarCard(worn, body, null, 'crown')
    expect(readAvatar(JSON.parse(JSON.stringify(card)))).toEqual(card)
    expect(cardLook(card, '#1e59cd').pet).toEqual({ kind: 'dog', hat: 'crown' })
    expect(avatarCard(worn, body)).not.toHaveProperty('petHat')
    expect(readAvatar({ ...avatarCard(worn, body), petHat: 'sombrero' })).toEqual(avatarCard(worn, body))
    // no pet, no hat
    expect(cardLook(avatarCard(DEFAULT_OUTFIT, body, null, 'crown'), '#1e59cd').pet).toEqual({ kind: 'none' })
  })

  it('draws the default rider for no avatar at all', () => {
    expect(cardLook(null, '#1e59cd')).toEqual(resolveLook({}, '#1e59cd'))
  })

  it('never draws the shop’s secret rider in the iPhone build, as the rider’s own never is there', () => {
    const card = avatarCard({ ...DEFAULT_OUTFIT, jersey: 'jersey.clav', hat: 'hat.duck' }, { sex: 'male', skin: 'peach', hair: 'dark-brown' })
    expect(cardLook(card, '#1e59cd').jersey.pattern).toBe('clav')
    const phone = cardLook(card, '#1e59cd', { phone: true })
    expect(phone.jersey).toEqual(resolveLook(DEFAULT_OUTFIT, '#1e59cd').jersey)
    expect(phone.hat.kind).toBe('duck')
  })
})
