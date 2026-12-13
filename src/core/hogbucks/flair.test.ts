import { describe, expect, it } from 'vitest'
import { EMOTES } from '../avatar/animate'
import { EARNED_TITLES, flairSlot, FRAMES, goldNow, NO_FLAIR, readFlair, titleText, TITLES, WAVE_STYLES, wornIn } from './flair'
import { shopItem } from './shop'
import { ARSONIST_TITLE } from './social'

const NOW = Date.UTC(2026, 11, 13)

describe('flair', () => {
  it('sells every title, frame and wave style in the shop, on the profile shelf, kept for good', () => {
    for (const id of [...TITLES.map((t) => t.id), ...Object.keys(FRAMES), ...Object.keys(WAVE_STYLES)]) {
      const i = shopItem(id)
      expect(i, id).toBeDefined()
      expect([i!.shelf, i!.kind], id).toEqual(['profile', 'keep'])
    }
    expect(shopItem('gold-name')).toMatchObject({ kind: 'timed', days: 30 })
    // each title's words are its shop name's
    for (const t of TITLES) expect(shopItem(t.id)!.name).toBe(`Title: ${t.text}`)
  })

  it('waves in emotes the avatar has', () => {
    for (const e of Object.values(WAVE_STYLES)) expect(EMOTES).toContain(e)
  })

  it('reads what the database sends, leaving off anything it doesn’t know, field by field', () => {
    expect(readFlair(null)).toBe(NO_FLAIR)
    expect(readFlair('nope')).toBe(NO_FLAIR)
    expect(readFlair({})).toBe(NO_FLAIR)
    expect(readFlair({ title: 'title-duke', frame: 'frame-fire', wave: 'wave-dab', gold: '2027-01-12T10:00:00Z' })).toEqual({
      title: 'Duke of Zone 2',
      frame: 'fire',
      wave: 'dab',
      goldUntil: Date.UTC(2027, 0, 12, 10),
    })
    expect(readFlair({ title: 'title-newer', frame: 'constructor', wave: '__proto__', gold: 'whenever' })).toBe(NO_FLAIR)
    expect(readFlair({ wave: 'wave-moonwalk' })).toEqual({ ...NO_FLAIR, wave: 'moonwalk' })
  })

  it('shows a gold name only while it runs', () => {
    expect(goldNow({ ...NO_FLAIR, goldUntil: NOW + 1 }, NOW)).toBe(true)
    expect(goldNow({ ...NO_FLAIR, goldUntil: NOW - 1 }, NOW)).toBe(false)
    expect(goldNow(NO_FLAIR, NOW)).toBe(false)
  })

  it('knows which slot an item goes in, and what’s worn there', () => {
    expect(flairSlot('title-sir')).toBe('title')
    expect(flairSlot('frame-wood')).toBe('frame')
    expect(flairSlot('wave-flex')).toBe('wave')
    expect(flairSlot('gold-name')).toBeNull()
    expect(flairSlot('kit-googly')).toBeNull()
    const f = readFlair({ title: 'title-sir', frame: 'frame-wood', wave: 'wave-flex' })
    expect([wornIn(f, 'title'), wornIn(f, 'frame'), wornIn(f, 'wave')]).toEqual(['title-sir', 'frame-wood', 'wave-flex'])
    expect(wornIn(NO_FLAIR, 'title')).toBeNull()
    expect(titleText('title-certified')).toBe('Certified Hog')
    expect(titleText(42)).toBeNull()
  })

  it('wears an earned title like any other: never sold, its words read back, worn in the title slot', () => {
    expect(EARNED_TITLES.map((t) => t.id)).toContain(ARSONIST_TITLE)
    for (const t of EARNED_TITLES) {
      expect(t.id).toMatch(/^title-[a-z]+$/)
      // earned, never in the shop (the database has a price row with no price for each)
      expect(shopItem(t.id), t.id).toBeUndefined()
      expect(flairSlot(t.id)).toBe('title')
      expect(titleText(t.id)).toBe(t.text)
      expect(wornIn(readFlair({ title: t.id }), 'title')).toBe(t.id)
    }
    expect(readFlair({ title: ARSONIST_TITLE }).title).toBe('Arsonist')
    // no earned title shares words with a bought one, or wornIn couldn't tell them apart
    const words = [...TITLES, ...EARNED_TITLES].map((t) => t.text)
    expect(new Set(words).size).toBe(words.length)
  })
})
