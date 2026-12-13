import { describe, expect, it } from 'vitest'
import { BRAND_COLORS } from '@shared/brand'
import { distance, hex } from '../pixel-road/color'
import { hslOf, pinkJersey } from '../pixel-road/colour-rules'
import { readFileSync } from 'node:fs'
import { INKS, OUTLINE, SIR_LOIN, STICKERS, STICKER_ART, STICKER_H, STICKER_PACKS, STICKER_W, isSticker, stickerGrid, stickerLabel, stickerPack } from './stickers'

type Grid = (string | null)[]

const HOG = 'sir-loin'
const HOG_COLORS = new Set<string>(Object.values(SIR_LOIN))
const SHARED = new Set<string>([...Object.values(INKS), OUTLINE])

/** Sir Loin's own pink: a light, fairly saturated rose (the rule medal-art.test.ts and the Pixel Road's palettes pass). */
function hogPink(c: number): boolean {
  const { h, s, l } = hslOf(c)
  return s >= 0.3 && l >= 0.6 && (h >= 325 || h <= 5)
}

/** Everyone's 22 and the Hogbucks shop's packs. */
const ALL = [...STICKERS, ...STICKER_PACKS.flatMap((p) => p.stickers)]
const grids: [string, Grid][] = ALL.map((s) => [s.id, stickerGrid(s.id)!])
const at = (g: Grid, x: number, y: number) => (x < 0 || y < 0 || x >= STICKER_W || y >= STICKER_H ? null : (g[y * STICKER_W + x] ?? null))
const besideBare = (g: Grid, x: number, y: number) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => at(g, a!, b!) === null)

describe('stickers', () => {
  it('has about twenty, each with a short kebab-case id of its own and a drawing of its own', () => {
    expect(STICKERS.length).toBeGreaterThanOrEqual(18)
    expect(STICKERS.length).toBeLessThanOrEqual(30)
    const ids = STICKERS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/)
      expect(id.length, id).toBeLessThanOrEqual(20)
    }
    const all = ALL.map((s) => s.id)
    expect(new Set(all).size).toBe(all.length)
    for (const id of all) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/)
    expect(Object.keys(STICKER_ART).sort()).toEqual([...all].sort())
    const drawings = new Set(Object.values(STICKER_ART).map((rows) => rows.join('\n')))
    expect(drawings.size).toBe(all.length)
  })

  it('knows which pack each of the shop’s stickers comes in, and the database lists the same', () => {
    for (const s of STICKERS) expect(stickerPack(s.id), s.id).toBeNull()
    const migration = readFileSync(new URL('../../../supabase/migrations/20261223060000_hogbucks_shop_coach.sql', import.meta.url), 'utf8')
    const seeded = [...migration.matchAll(/\('([a-z-]+)', '(stickers-\d+)'\)/g)].map((m) => [m[1], m[2]])
    const ours = STICKER_PACKS.flatMap((p) => p.stickers.map((s) => [s.id, p.item]))
    expect(seeded.sort()).toEqual(ours.sort())
    for (const [id, item] of ours) {
      expect(isSticker(id!)).toBe(true)
      expect(stickerPack(id!)).toBe(item)
    }
  })

  it('knows its own ids, and nothing else', () => {
    for (const s of ALL) {
      expect(isSticker(s.id)).toBe(true)
      expect(stickerLabel(s.id)).toBe(s.label)
    }
    for (const id of ['', 'Fire', 'fire ', 'FIRE', 'sir_loin', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'two-wolves', 'pulled-pork']) {
      expect(isSticker(id), id).toBe(false)
      expect(stickerGrid(id), id).toBeNull()
      expect(stickerLabel(id), id).toBeNull()
    }
  })

  it('draws each as 32 rows of 32 known keys, his only on his', () => {
    for (const [id, rows] of Object.entries(STICKER_ART)) {
      expect(rows, id).toHaveLength(STICKER_H)
      for (const row of rows) {
        expect(row, id).toHaveLength(STICKER_W)
        expect(row, id).toMatch(id === HOG ? /^[.oHhTK]+$/ : new RegExp(`^[.o${Object.keys(INKS).join('')}]+$`))
      }
    }
  })

  it('turns every sticker into a 32 × 32 grid of #rrggbb or transparent', () => {
    for (const [id, g] of grids) {
      expect(g, id).toHaveLength(STICKER_W * STICKER_H)
      for (const c of g) if (c !== null) expect(c, id).toMatch(/^#[0-9a-f]{6}$/)
      // the same every time
      expect(stickerGrid(id)).toEqual(g)
    }
  })

  it('fills a fair part of the square in every sticker, clear of its edge', () => {
    for (const [id, g] of grids) {
      const opaque = g.filter((c) => c !== null).length
      expect(opaque, id).toBeGreaterThanOrEqual(200)
      let [x0, y0, x1, y1] = [STICKER_W, STICKER_H, -1, -1]
      for (let y = 0; y < STICKER_H; y++)
        for (let x = 0; x < STICKER_W; x++)
          if (at(g, x, y) !== null) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
      expect(Math.max(x1 - x0, y1 - y0) + 1, `${id} spans the square`).toBeGreaterThanOrEqual(26)
    }
  })

  it('outlines every sticker all the way round, in a dark outline', () => {
    for (const [id, g] of grids) {
      const outline = id === HOG ? SIR_LOIN.night : OUTLINE
      let edge = 0
      for (let y = 0; y < STICKER_H; y++)
        for (let x = 0; x < STICKER_W; x++) {
          const c = at(g, x, y)
          if (c === null || !besideBare(g, x, y)) continue
          expect(c, `${id} at ${x},${y}`).toBe(outline)
          edge++
        }
      expect(edge, id).toBeGreaterThanOrEqual(60)
    }
    for (const c of [OUTLINE, SIR_LOIN.night]) expect(hslOf(hex(c)).l).toBeLessThan(0.2)
  })

  it('keeps the palette out of Sir Loin’s rose and the coach’s magenta', () => {
    expect(hogPink(hex(SIR_LOIN.hog))).toBe(true)
    expect(hogPink(hex(SIR_LOIN.hogShade))).toBe(true)
    for (const [name, c] of [...Object.entries(INKS), ['outline', OUTLINE] as const]) {
      expect(hogPink(hex(c)), name).toBe(false)
      expect(pinkJersey(hex(c)), name).toBe(false)
      expect(distance(hex(c), hex(SIR_LOIN.hog)), name).toBeGreaterThan(48)
      expect(distance(hex(c), hex(SIR_LOIN.hogShade)), name).toBeGreaterThan(48)
      expect(HOG_COLORS.has(c), name).toBe(false)
    }
    // and every sticker but his is drawn from that palette alone
    for (const [id, g] of grids) if (id !== HOG) for (const c of g) if (c !== null) expect(SHARED.has(c), `${id} ${c}`).toBe(true)
  })

  it('dresses Sir Loin in his brand colours, and nobody else', () => {
    expect(SIR_LOIN).toEqual({ hog: BRAND_COLORS.hog, hogShade: BRAND_COLORS.hogShade, tusk: BRAND_COLORS.tusk, night: BRAND_COLORS.night })
    for (const [id, g] of grids) {
      const his = g.filter((c): c is string => c !== null && HOG_COLORS.has(c))
      if (id !== HOG) expect(his, id).toEqual([])
      else {
        expect(his).toHaveLength(g.filter((c) => c !== null).length)
        expect(new Set(his)).toEqual(HOG_COLORS)
      }
    }
  })

  it('keeps his tusks clear of his snout', () => {
    const art = STICKER_ART[HOG]!
    let tusks = 0
    for (let y = 0; y < STICKER_H; y++)
      for (let x = 0; x < STICKER_W; x++) {
        if (art[y]![x] !== 'T') continue
        tusks++
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) expect(art[y + dy]?.[x + dx], `tusk at ${x},${y}`).not.toBe('h')
      }
    expect(tusks).toBeGreaterThanOrEqual(2)
  })

  it('labels them plainly: sentence case, no exclamation marks or emoji, and never him as food', () => {
    const labels = ALL.map((s) => s.label)
    expect(new Set(labels).size).toBe(labels.length)
    const proper = new Set(['Sir', 'Loin', 'IOU'])
    const food = /\b(bacon|ham|hams|pork|porky|sausages?|chops?|roast(ed|ing)?|dinner|crackling|ribs|lard|trotters?)\b/i
    for (const { id, label } of STICKERS) {
      expect(label, id).toBe(label.trim())
      expect(label, id).toMatch(/^[A-Z]/)
      expect(label, id).not.toMatch(/[!?]/)
      expect(label, id).not.toMatch(/\p{Extended_Pictographic}/u)
      for (const word of label.split(/\s+/).slice(1)) if (!proper.has(word)) expect(word, `${id}: ${label}`).toBe(word.toLowerCase())
      expect(label, id).not.toMatch(food)
      expect(id, id).not.toMatch(food)
    }
  })
})
