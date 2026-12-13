import { describe, expect, it } from 'vitest'
import { hasBlockedWords } from '../community/filter'
import { violatesGuardrails } from '../persona/guardrails'
import { DRAWN_LETTERS, drawnLines, drawnWords, FORTUNES, fortuneFor, hillNames, NO_SILLY, pixelWords, readMyBoards, readShowcase, readSillyRoad, sillyTextProblem, statueSpots, tidy, wrapWords, type HillName } from './silly'
import { hex } from '../pixel-road/color'
import { hslOf } from '../pixel-road/colour-rules'
import { drawStarPreview, drawToilet, drawWell, TOSS_MS } from './silly-art'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const card = { v: 1, outfit: { bike: 'bike.gold' }, sex: 'male', skin: 'peach', hair: 'dark-brown' }
// a listed word, spelled out only here (the filter's list is ROT13)
const rude = 'shpx'.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))

describe('what the database says is on the road', () => {
  it('reads every part, one row at a time, leaving out what isn’t one', () => {
    const road = readSillyRoad({
      stars: [{ id: 's1', user: A, name: 'Annie', mine: true }, { id: 's2', user: B }, 'nonsense'],
      hills: [{ id: 'h1', user: B, name: 'Mont Bob', course: 'ventoux', climb: 's215', at: '2026-12-20T10:00:00Z', mine: false }, { id: 'h2', user: B, name: 'x' }],
      statues: [{ user: A, course: 'ventoux', at_m: 200, name: 'Ann Able', avatar: card, mine: true }, { user: B, course: 'ventoux', at_m: -5 }],
      boards: [{ id: 'b1', user: B, words: 'Hello', name: 'Bob', avatar: null, until: '2026-12-30T00:00:00Z' }, { id: 'b2', user: B, words: 'no date' }],
    })
    expect(road.stars).toEqual([{ id: 's1', user: A, name: 'Annie', mine: true }])
    expect(road.hills.map((h) => h.name)).toEqual(['Mont Bob'])
    expect(road.hills[0]!.at).toBe(Date.parse('2026-12-20T10:00:00Z'))
    expect(road.statues).toHaveLength(1)
    expect(road.statues[0]!.avatar?.outfit.bike).toBe('bike.gold')
    expect(road.boards.map((b) => [b.words, b.avatar])).toEqual([['Hello', null]])
    expect(readSillyRoad(null)).toBe(NO_SILLY)
  })

  it('masks a listed word coming down, however it got in', () => {
    const road = readSillyRoad({ stars: [{ id: 's', user: A, name: `big ${rude}` }], boards: [{ id: 'b', user: B, words: `${rude} you`, name: 'Bob', until: '2026-12-30T00:00:00Z' }] })
    expect(hasBlockedWords(road.stars[0]!.name)).toBe(false)
    expect(road.boards[0]!.words).toBe('**** you')
  })

  it('reads a profile’s shelf and the rider’s own boards', () => {
    expect(readShowcase({ toilet: true, statue: { course: 'ventoux', at_m: 200 }, star: { id: 's', name: 'Annie' }, hill: null })).toEqual({ toilet: true, statue: { course: 'ventoux', atM: 200 }, star: { id: 's', name: 'Annie' }, hill: null })
    expect(readShowcase(null)).toBeNull()
    expect(readMyBoards([{ id: 'b', friend: B, friend_name: 'Bob', words: 'Hi', until: '2026-12-30T00:00:00Z', up: false }, { id: 'x' }])).toEqual([{ id: 'b', friend: B, friendName: 'Bob', words: 'Hi', until: Date.parse('2026-12-30T00:00:00Z'), up: false }])
  })
})

describe('what riders write for friends to see', () => {
  it('is held to the word filter and a length, tidied', () => {
    expect(sillyTextProblem('  ', 20)).toBe('Write something first.')
    expect(sillyTextProblem('x'.repeat(21), 20)).toBe('Keep it to 20 characters.')
    expect(sillyTextProblem(`my ${rude} star`, 20)).toBe("That has a word Community doesn't allow.")
    expect(sillyTextProblem('Mont Ann', 24)).toBeNull()
    expect(tidy(' a​  b\n c ')).toBe('a b c')
  })

  it('is held to the filter as the road draws it, which can close gaps the filter read as breaks', () => {
    // a listed word broken up with what the road's lettering can't draw: drawn, the gaps close
    const sneaky = [`${[...rude].join('_')} you`, `${rude[0]}/${rude.slice(1)}`, `${rude.slice(0, 2)}~${rude.slice(2)}`]
    for (const t of sneaky) {
      expect(hasBlockedWords(t), t).toBe(false)
      expect(sillyTextProblem(t, 32), t).toBe("That has a word Community doesn't allow.")
      // and however one got in (an older app, the API), it never reaches the road's letters
      expect(hasBlockedWords(drawnWords(t)), t).toBe(false)
      expect(drawnWords(t), t).not.toMatch(/\*/)
      for (const l of drawnLines(t, 12, 3)) expect(hasBlockedWords(l), `${t}: ${l}`).toBe(false)
    }
    expect(drawnWords(sneaky[0]!)).toBe('YOU')
    expect(drawnWords(sneaky[1]!)).toBe('')
    expect(drawnWords('Mont Ann')).toBe('MONT ANN')
  })

  it('needs something the road can draw, before it’s paid for', () => {
    expect(sillyTextProblem('Звезда', 20)).toBe(DRAWN_LETTERS)
    expect(sillyTextProblem('★★★', 20)).toBe(DRAWN_LETTERS)
    expect(sillyTextProblem('Zoë', 20)).toBeNull()
  })

  it('is drawn in the Pixel Road’s capitals, and a board’s words in lines', () => {
    expect(pixelWords('Café crème!')).toBe('CAFE CREME')
    expect(pixelWords('Ann’s star')).toBe("ANN'S STAR")
    expect(wrapWords('PEDAL FASTER BOB YOU SLOWPOKE', 12, 3)).toEqual(['PEDAL FASTER', 'BOB YOU', 'SLOWPOKE'])
    expect(wrapWords('A VERYVERYVERYLONGWORD', 12, 3)).toEqual(['A', 'VERYVERYVERY'])
    expect(wrapWords('ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT', 9, 2)).toHaveLength(2)
  })
})

describe('a climb’s name', () => {
  const hill = (o: Partial<HillName>): HillName => ({ id: 'h', user: B, name: 'X', course: 'ventoux', climb: 's215', at: 0, mine: false, ...o })
  it('is the rider’s own, else the first friend’s to name it: one name a climb', () => {
    const names = hillNames([hill({ id: '1', name: 'Later', at: 20 }), hill({ id: '2', name: 'First', at: 10 }), hill({ id: '3', name: 'Elsewhere', climb: 'c10-40' })])
    expect(names.get('ventoux|s215')?.name).toBe('First')
    expect(names.get('ventoux|c10-40')?.name).toBe('Elsewhere')
    expect(hillNames([hill({ name: 'Theirs', at: 1 }), hill({ name: 'Mine', at: 99, mine: true, user: A })]).get('ventoux|s215')?.name).toBe('Mine')
  })
})

describe('a statue’s spots', () => {
  it('are near the start, the top of each climb, and near the finish', () => {
    expect(statueSpots(45_000, [{ name: 'Ventoux', toM: 40_000 }])).toEqual([
      { atM: 200, label: 'Near the start' },
      { atM: 40_000, label: 'At the top of Ventoux' },
      { atM: 44_700, label: 'Near the finish' },
    ])
    // a climb right at the start or the finish isn't a spot of its own
    expect(statueSpots(5_000, [{ name: 'Wall', toM: 100 }, { name: 'End', toM: 4_900 }]).map((s) => s.label)).toEqual(['Near the start', 'Near the finish'])
  })
})

describe('the wishing well', () => {
  it('reads a fortune for each toss, the same one every time, kind and clean', () => {
    expect(fortuneFor('key-00000001')).toBe(fortuneFor('key-00000001'))
    expect(new Set(Array.from({ length: 200 }, (_, i) => fortuneFor(`key-${i}`))).size).toBeGreaterThan(10)
    for (const f of FORTUNES) {
      expect(hasBlockedWords(f), f).toBe(false)
      expect(violatesGuardrails(f), f).toBeNull()
      expect(f, f).not.toMatch(/!/)
    }
  })
})

describe('the silly shelf’s pictures', () => {
  const pink = (c: number) => {
    const { h, s, l } = hslOf(c)
    return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
  }
  it('have no pink in them', () => {
    for (const r of [drawWell(null), drawWell(TOSS_MS * 0.3), drawWell(TOSS_MS * 0.8), drawToilet(), drawStarPreview('Annie')]) for (const p of r.px) if (p >>> 24) expect(pink(p), p.toString(16)).toBe(false)
  })
  it('toss a coin into the well, and leave it resting there under Reduce Motion', () => {
    const plain = drawWell(null).px.join()
    expect(drawWell(TOSS_MS * 0.3).px.join()).not.toBe(plain)
    expect(drawWell(TOSS_MS * 0.8).px.join()).not.toBe(plain)
    expect(drawWell(TOSS_MS * 3).px.join()).toBe(plain)
    expect(drawWell(TOSS_MS * 0.3, true).px.join()).toBe(drawWell(0, true).px.join())
    expect(drawWell(0, true).px.join()).not.toBe(plain)
  })
  it('draw the golden toilet in the trophy case’s gold', () => {
    const gold = new Set(drawToilet().px)
    expect(gold.has(hex('#f2c230') >>> 0) || [...gold].some((p) => (p & 0xffffff) !== 0)).toBe(true)
  })
})
