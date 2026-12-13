// Every colour the Pixel Road draws scenery with, by biome and by role. Day
// palettes are hand-picked; night is worked out from them (everything pulled
// down into moonlit blue) except the things that give off light, and cloud is
// a shift toward grey in three steps, the way 16-bit games swapped palettes.
// These are deliberately full colour: BRAND.md scopes the exception to this view.
import type { BiomeId } from './biomes'
import { hex, mix, pack, red, green, blue, type Pixel } from './color'

export type Role =
  | 'sun' | 'sunRing' | 'cloud' | 'cloudShade'
  | 'far' | 'farHi' | 'farShade' | 'snow' | 'snowShade'
  | 'mid' | 'midHi' | 'midShade' | 'field'
  | 'obj' | 'objHi' | 'objShade' | 'trunk' | 'trunkShade'
  | 'accent' | 'accentShade' | 'accent2' | 'flower1' | 'flower2'
  | 'grass' | 'grassShade' | 'dirt' | 'dirtShade' | 'dirtHi'
  | 'road' | 'roadShade' | 'roadLine' | 'curb'
  | 'water' | 'waterHi' | 'waterShade' | 'rock' | 'rockShade'
  | 'lit' | 'dark' | 'light'

type HexPalette = Record<Role, string> & { sky: readonly [string, string, string, string] }
export type Palette = Record<Role, Pixel> & { sky: readonly [Pixel, Pixel, Pixel, Pixel] }

const GLASS = { lit: '#3a3448', dark: '#2a2a3a', light: '#e04848' }

const DAY: Readonly<Record<BiomeId, HexPalette>> = {
  meadow: {
    sky: ['#3f7fd9', '#5b97e6', '#7fb2f0', '#b4d6f8'], sun: '#fff3b8', sunRing: '#ffe27a', cloud: '#ffffff', cloudShade: '#cfe0f4',
    far: '#7d9fd4', farHi: '#a7c1e8', farShade: '#6888c0', snow: '#f4f8fc', snowShade: '#c9d6ea',
    mid: '#5fa64a', midHi: '#8ccb5a', midShade: '#3f8040', field: '#d7c35a',
    obj: '#3f8f3a', objHi: '#78c24f', objShade: '#2a6430', trunk: '#6e4a2c', trunkShade: '#4e3320',
    accent: '#b5452f', accentShade: '#86311f', accent2: '#f4f0e2', flower1: '#f2d24b', flower2: '#9a7be0',
    grass: '#6cbf4a', grassShade: '#52a03c', dirt: '#8a5a34', dirtShade: '#6a4226', dirtHi: '#a87444',
    road: '#4d5260', roadShade: '#3b3f4b', roadLine: '#efe6c4', curb: '#cfc8ae',
    water: '#3f7fc6', waterHi: '#bfe0ff', waterShade: '#33689f', rock: '#9a9488', rockShade: '#76705f', ...GLASS,
  },
  mountains: {
    sky: ['#2f62b0', '#4a7cc4', '#77a2d8', '#c4d9ee'], sun: '#fffbe6', sunRing: '#eef2e0', cloud: '#ffffff', cloudShade: '#c7d6e8',
    far: '#8193bd', farHi: '#a9b7d6', farShade: '#6a7ca8', snow: '#f4f8fc', snowShade: '#c9d6ea',
    mid: '#2f5a52', midHi: '#43776a', midShade: '#22443f', field: '#3a6a5a',
    obj: '#24553f', objHi: '#3c7a55', objShade: '#173d2e', trunk: '#5a3e2a', trunkShade: '#3f2b1d',
    accent: '#7a4e2e', accentShade: '#57361f', accent2: '#f4f8fc', flower1: '#f4f8fc', flower2: '#e8d36a',
    grass: '#5f8f4a', grassShade: '#4a7540', dirt: '#6e6258', dirtShade: '#544a42', dirtHi: '#8a7e72',
    road: '#4a4e5a', roadShade: '#383b45', roadLine: '#e8ecf0', curb: '#b8bcc4',
    water: '#4f88c0', waterHi: '#cfe6ff', waterShade: '#3c6e9e', rock: '#8d919b', rockShade: '#6a6e78', ...GLASS,
  },
  canyon: {
    sky: ['#e98a4a', '#f2a85c', '#f7c47a', '#fbe0a8'], sun: '#fff6dc', sunRing: '#ffe9b4', cloud: '#fff2dc', cloudShade: '#f3cfa0',
    far: '#d98d63', farHi: '#eaa77c', farShade: '#c27550', snow: '#f4f8fc', snowShade: '#c9d6ea',
    mid: '#b4532f', midHi: '#d4733f', midShade: '#8c3d22', field: '#c46238',
    obj: '#3f8a4a', objHi: '#62ad62', objShade: '#2b6636', trunk: '#8a6a4a', trunkShade: '#6a4e34',
    accent: '#9a6a48', accentShade: '#7a5034', accent2: '#e9d3a8', flower1: '#e85a4a', flower2: '#f2d24b',
    grass: '#e3b46c', grassShade: '#d09a56', dirt: '#c8864c', dirtShade: '#a86a3a', dirtHi: '#dda066',
    road: '#6a5c54', roadShade: '#54483f', roadLine: '#f6e8c8', curb: '#d8c09a',
    water: '#3f7fc6', waterHi: '#bfe0ff', waterShade: '#33689f', rock: '#a8704a', rockShade: '#865636', ...GLASS,
  },
  coast: {
    sky: ['#2e2a6a', '#6a3a86', '#c95a64', '#f0966a'], sun: '#ffd47a', sunRing: '#ffb45a', cloud: '#ffb27a', cloudShade: '#a8507a',
    far: '#5a3c78', farHi: '#7a4f8a', farShade: '#46306a', snow: '#f4f8fc', snowShade: '#c9d6ea',
    mid: '#4a3456', midHi: '#6a4a6c', midShade: '#382844', field: '#4a3456',
    obj: '#3f6a4a', objHi: '#5f8a54', objShade: '#2c4e3a', trunk: '#6a4a3a', trunkShade: '#4a3428',
    accent: '#f2ece0', accentShade: '#c9bfb0', accent2: '#d9483a', flower1: '#f2c46a', flower2: '#e8e0f0',
    grass: '#5a7a48', grassShade: '#46623c', dirt: '#5e4a52', dirtShade: '#46363e', dirtHi: '#76606a',
    road: '#3e3a4a', roadShade: '#2e2b38', roadLine: '#f6d8a8', curb: '#a89090',
    water: '#3a4f8f', waterHi: '#ffd9a0', waterShade: '#2c3c74', rock: '#6a5060', rockShade: '#4e3a48', ...GLASS,
  },
  city: {
    sky: ['#4a86d4', '#6a9fe0', '#93bdee', '#cfe2f6'], sun: '#fff3b8', sunRing: '#ffe27a', cloud: '#ffffff', cloudShade: '#cfe0f4',
    far: '#8fa3c4', farHi: '#aab9d6', farShade: '#7a8db0', snow: '#f4f8fc', snowShade: '#c9d6ea',
    mid: '#b8a890', midHi: '#d4c6ac', midShade: '#8e8474', field: '#b0624e',
    obj: '#3f8a4a', objHi: '#62ad62', objShade: '#2b6636', trunk: '#6a5040', trunkShade: '#4a3a30',
    accent: '#a3a8b6', accentShade: '#7f8494', accent2: '#e6e8ee', flower1: '#ffd47a', flower2: '#ffe9b0',
    grass: '#9aa0ae', grassShade: '#878d9c', dirt: '#a4aab6', dirtShade: '#868c9a', dirtHi: '#bcc1cb',
    road: '#4a4e5a', roadShade: '#383b45', roadLine: '#f0e6c4', curb: '#c4c8d2',
    water: '#3f7fc6', waterHi: '#bfe0ff', waterShade: '#33689f', rock: '#8a8f9c', rockShade: '#6a6f7c',
    lit: '#a9c6ea', dark: '#4a5a78', light: '#e04848',
  },
}

/** The things that give off light keep it at night. */
const GLOWS: Partial<Record<Role, string>> = { lit: '#ffd47a', light: '#e04848', flower2: '#ffe0a0', sun: '#f4f1dc', sunRing: '#c9cfe0' }

const NIGHT: Readonly<Record<BiomeId, Partial<HexPalette>>> = {
  meadow: { sky: ['#0a1030', '#121c44', '#1d2c5c', '#2c3c6c'] },
  mountains: { sky: ['#070d28', '#0f1940', '#1a2a58', '#2a3a68'], snow: '#9aa8c8', snowShade: '#6a789a' },
  canyon: { sky: ['#120e30', '#1e1846', '#2e2658', '#463466'] },
  coast: { sky: ['#0a0f2c', '#141c46', '#22305c', '#33406c'], waterHi: '#dfe6ff' },
  city: {
    sky: ['#141c44', '#22305e', '#3a4a7e', '#6a6a90'], far: '#2a3460', farHi: '#36427a', farShade: '#202a52',
    mid: '#3e4560', midHi: '#565d78', midShade: '#30364e', field: '#5e3e40', accent: '#4c5266', accentShade: '#363b4e', accent2: '#8a8ea0',
    grass: '#4a5064', grassShade: '#3c4256', dirt: '#535a6a', dirtShade: '#3f4554', dirtHi: '#666d7c', road: '#2c2f39', roadShade: '#22242c',
    dark: '#1c2340', water: '#1c2850', waterHi: '#ffd47a', waterShade: '#16203f',
  },
}

function toPixels(p: HexPalette): Palette {
  const out = {} as Record<Role, Pixel>
  for (const [k, v] of Object.entries(p)) if (k !== 'sky') out[k as Role] = hex(v as string)
  return { ...out, sky: [hex(p.sky[0]), hex(p.sky[1]), hex(p.sky[2]), hex(p.sky[3])] }
}

function dim(p: Pixel): Pixel {
  return pack(red(p) * 0.28 + 8, green(p) * 0.34 + 12, blue(p) * 0.55 + 30)
}

function mapPalette(p: Palette, f: (c: Pixel, role: Role | 'sky') => Pixel): Palette {
  const out = {} as Record<Role, Pixel>
  for (const [k, v] of Object.entries(p)) if (k !== 'sky') out[k as Role] = f(v as Pixel, k as Role)
  const s = p.sky
  return { ...out, sky: [f(s[0], 'sky'), f(s[1], 'sky'), f(s[2], 'sky'), f(s[3], 'sky')] }
}

const dayCache = new Map<BiomeId, Palette>()
const nightCache = new Map<BiomeId, Palette>()

export function dayPalette(b: BiomeId): Palette {
  let p = dayCache.get(b)
  if (!p) dayCache.set(b, (p = toPixels(DAY[b])))
  return p
}

export function nightPalette(b: BiomeId): Palette {
  let p = nightCache.get(b)
  if (p) return p
  const day = DAY[b]
  const dimmed = mapPalette(dayPalette(b), (c) => dim(c))
  const over = toPixels({ ...day, ...GLOWS, ...NIGHT[b] } as HexPalette)
  const keys = new Set<string>([...Object.keys(GLOWS), ...Object.keys(NIGHT[b])])
  p = mapPalette(dimmed, (c, role) => (role !== 'sky' && keys.has(role) ? over[role] : c))
  if (NIGHT[b].sky) p = { ...p, sky: over.sky }
  p = { ...p, roadLine: mix(hex(day.roadLine), hex('#3a4060'), 0.45) }
  nightCache.set(b, p)
  return p
}

const GREY_DAY = hex('#6c7482')
const GREY_NIGHT = hex('#1a2036')
const cache = new Map<string, Palette>()

/**
 * The palette for a biome, `night` quarters into the night (0 day .. 4 night,
 * so a sunset fades in steps) and `overcast` thirds under cloud (0..3).
 */
export function paletteFor(b: BiomeId, night: number, overcast: number): Palette {
  const nt = Math.max(0, Math.min(4, Math.round(night)))
  const oc = Math.max(0, Math.min(3, Math.round(overcast)))
  if (nt === 0 && oc === 0) return dayPalette(b)
  const key = `${b}|${nt}|${oc}`
  const p = cache.get(key)
  if (p) return p
  const day = dayPalette(b)
  const night4 = nightPalette(b)
  let base = day
  if (nt > 0) {
    const n = night4 as unknown as Record<string, Pixel>
    base = mapPalette(day, (c, role) => (role === 'sky' ? c : mix(c, n[role]!, nt / 4)))
    base = { ...base, sky: [mix(day.sky[0], night4.sky[0], nt / 4), mix(day.sky[1], night4.sky[1], nt / 4), mix(day.sky[2], night4.sky[2], nt / 4), mix(day.sky[3], night4.sky[3], nt / 4)] }
  }
  if (oc > 0) {
    const grey = mix(GREY_DAY, GREY_NIGHT, nt / 4)
    const a = oc * 0.15
    const skyA = Math.min(0.85, a * 1.9)
    base = mapPalette(base, (c, role) => {
      if (role === 'sky') return mix(c, grey, skyA)
      if (nt >= 2 && role in GLOWS) return c
      return mix(c, grey, a)
    })
  }
  cache.set(key, base)
  return base
}

/** Golden hour (Your road's forever sunset): a low sun, the sky gone amber to gold, everything warmed. */
const GOLDEN_SKY = ['#3d4f94', '#d27a4a', '#f2a24c', '#ffd27e'] as const
const GOLDEN_WARM = hex('#ff9440')
const GOLDEN_OVER: Partial<Record<Role, string>> = { sun: '#fff0b8', sunRing: '#ffb050', lit: '#ffd47a', light: '#e04848' }

/** A biome by golden hour, `overcast` thirds under cloud (0..3), as paletteFor greys it. */
export function goldenPalette(b: BiomeId, overcast: number): Palette {
  const oc = Math.max(0, Math.min(3, Math.round(overcast)))
  const key = `golden|${b}|${oc}`
  const hit = cache.get(key)
  if (hit) return hit
  const warm = (c: Pixel) => {
    const m = mix(c, GOLDEN_WARM, 0.22)
    return pack(red(m) * 0.93, green(m) * 0.9, blue(m) * 0.86)
  }
  let p = mapPalette(dayPalette(b), (c, role) => (role === 'sky' ? c : role in GOLDEN_OVER ? hex(GOLDEN_OVER[role as Role]!) : warm(c)))
  p = { ...p, sky: [hex(GOLDEN_SKY[0]), hex(GOLDEN_SKY[1]), hex(GOLDEN_SKY[2]), hex(GOLDEN_SKY[3])] }
  if (oc > 0) {
    const a = oc * 0.15
    p = mapPalette(p, (c, role) => (role === 'sky' ? mix(c, GREY_DAY, Math.min(0.7, a * 1.6)) : role in GOLDEN_OVER ? c : mix(c, GREY_DAY, a)))
  }
  cache.set(key, p)
  return p
}

/** The moon (Your road's moon surface): grey dust and rock under a black sky, the same everywhere. */
const MOON: HexPalette = {
  sky: ['#030409', '#06070f', '#0a0c18', '#121624'], sun: '#fffef4', sunRing: '#d8dae0', cloud: '#c8cad0', cloudShade: '#9a9ca2',
  far: '#6b6d74', farHi: '#9c9ea6', farShade: '#4b4d55', snow: '#d4d6dc', snowShade: '#a4a6ac',
  mid: '#85878d', midHi: '#b2b4ba', midShade: '#5c5e64', field: '#7a7c82',
  obj: '#8c8e94', objHi: '#bcbec4', objShade: '#5a5c62', trunk: '#6a6c72', trunkShade: '#4a4c52',
  accent: '#d8dade', accentShade: '#9a9ca2', accent2: '#f2f2ee', flower1: '#c8cad0', flower2: '#a8aab0',
  grass: '#7c7e84', grassShade: '#66686e', dirt: '#98999f', dirtShade: '#727379', dirtHi: '#b6b7bc',
  road: '#56585f', roadShade: '#44464c', roadLine: '#c8c8c0', curb: '#a2a4aa',
  water: '#6a6c72', waterHi: '#a2a4aa', waterShade: '#55575c', rock: '#8a8c92', rockShade: '#5e6066',
  lit: '#ffd47a', dark: '#2a2c32', light: '#e04848',
}

let moonCache: Palette | null = null
export function moonPalette(): Palette {
  return (moonCache ??= toPixels(MOON))
}

/** CrankHog's brand colours, as the cast wears them (copied from src/shared/brand.ts; a test keeps them equal). */
export const BRAND = {
  night: '#111d36',
  stayer: '#1e59cd',
  azure: '#77c3ff',
  sprinter: '#e0383b',
  board: '#ebf1f7',
  hog: '#e9a2ab',
  hogShade: '#c8818d',
  tusk: '#f4f1e6',
} as const

export const ROLES = Object.keys(DAY.meadow).filter((k) => k !== 'sky') as Role[]
