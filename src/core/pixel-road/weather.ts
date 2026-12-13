// Weather on the Pixel Road: spells picked from the ride's seed, run on the
// ride's moving time so a pause keeps its weather. Visual only. Nothing here
// can flash: every intensity changes at most 1/FADE_S per second.
import type { BiomeId, BiomeMix } from './biomes'
import { clamp, hash, lerp, smooth } from './noise'

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'dust'
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'snow', 'dust']

export interface WeatherSpell {
  kind: WeatherKind
  startS: number
  endS: number
}

/** Each 0..1. */
export interface WeatherNow {
  overcast: number
  rain: number
  fog: number
  snow: number
  dust: number
}

export const CLEAR: WeatherNow = { overcast: 0, rain: 0, fog: 0, snow: 0, dust: 0 }
export const FADE_S = 20

const WEIGHTS: readonly (readonly [WeatherKind, number])[] = [
  ['clear', 0.25],
  ['cloudy', 0.2],
  ['rain', 0.2],
  ['fog', 0.12],
  ['snow', 0.12],
  ['dust', 0.11],
]

const EFFECT: Readonly<Record<WeatherKind, Partial<WeatherNow>>> = {
  clear: {},
  cloudy: { overcast: 0.6 },
  rain: { overcast: 0.95, rain: 1 },
  fog: { overcast: 0.45, fog: 1 },
  snow: { overcast: 0.7, snow: 1 },
  dust: { overcast: 0.15, dust: 1 },
}

/** Snow only falls in the mountains and the city, and dust only blows in the canyon. */
export function localKind(kind: WeatherKind, biome: BiomeId): WeatherKind {
  if (kind === 'snow' && biome !== 'mountains' && biome !== 'city') return 'rain'
  if (kind === 'dust' && biome !== 'canyon') return 'clear'
  return kind
}

export function effectOf(kind: WeatherKind, biome: BiomeId): WeatherNow {
  return { ...CLEAR, ...EFFECT[localKind(kind, biome)] }
}

export interface WeatherTimeline {
  /** The spell at a moment of moving time, and the one before it (null for the first). */
  at(movingS: number): { spell: WeatherSpell; prev: WeatherSpell | null }
}

/**
 * The ride's weather from its seed. The first spell is always clear, for two
 * to four minutes; after that spells last three to eight minutes and never
 * repeat back to back.
 */
export function weatherTimeline(seed: number): WeatherTimeline {
  const spells: WeatherSpell[] = []
  const extend = () => {
    const i = spells.length
    const prev = spells[i - 1]
    const startS = prev ? prev.endS : 0
    const lengthS = i === 0 ? 120 + hash(0, seed ^ 0x1f) * 120 : 180 + hash(i, seed ^ 0x2f) * 300
    let kind: WeatherKind = 'clear'
    if (prev) {
      const pool = WEIGHTS.filter(([k]) => k !== prev.kind)
      let r = hash(i, seed ^ 0x3f) * pool.reduce((a, [, w]) => a + w, 0)
      kind = pool[pool.length - 1]![0]
      for (const [k, w] of pool) {
        r -= w
        if (r <= 0) {
          kind = k
          break
        }
      }
    }
    spells.push({ kind, startS, endS: startS + lengthS })
  }
  return {
    at(movingS: number) {
      const t = Math.max(0, movingS)
      if (spells.length === 0) extend()
      while (spells[spells.length - 1]!.endS <= t) extend()
      let i = spells.length - 1
      while (i > 0 && spells[i]!.startS > t) i--
      return { spell: spells[i]!, prev: spells[i - 1] ?? null }
    },
  }
}

/** The weather now, faded in from the spell before, and blended across a change of biome. */
export function weatherNow(tl: WeatherTimeline, movingS: number, mix: BiomeMix): WeatherNow {
  const { spell, prev } = tl.at(movingS)
  const f = prev ? smooth(clamp((movingS - spell.startS) / FADE_S, 0, 1)) : 1
  const forBiome = (b: BiomeId): WeatherNow => {
    const now = effectOf(spell.kind, b)
    if (!prev || f >= 1) return now
    const before = effectOf(prev.kind, b)
    return mixWeather(before, now, f)
  }
  const a = forBiome(mix.a)
  return mix.t > 0 ? mixWeather(a, forBiome(mix.b), mix.t) : a
}

export function mixWeather(a: WeatherNow, b: WeatherNow, t: number): WeatherNow {
  return {
    overcast: lerp(a.overcast, b.overcast, t),
    rain: lerp(a.rain, b.rain, t),
    fog: lerp(a.fog, b.fog, t),
    snow: lerp(a.snow, b.snow, t),
    dust: lerp(a.dust, b.dust, t),
  }
}

/** The kind to name in words: the strongest thing falling or hanging, else cloud or clear. */
export function describeWeather(w: WeatherNow): WeatherKind {
  let best: 'rain' | 'snow' | 'fog' | 'dust' | null = null
  for (const k of ['rain', 'snow', 'fog', 'dust'] as const) if (w[k] > 0.5 && (best === null || w[k] > w[best])) best = k
  if (best) return best
  return w.overcast > 0.4 ? 'cloudy' : 'clear'
}

/** A shop weather pack (Your road): the weather the rider bought, at full strength, in every biome. */
export type PackWeather = 'snow' | 'rain' | 'fog' | 'sandstorm'

const PACK_EFFECT: Readonly<Record<PackWeather, Partial<WeatherNow>>> = {
  snow: EFFECT.snow,
  rain: EFFECT.rain,
  fog: EFFECT.fog,
  sandstorm: { overcast: 0.3, dust: 1 },
}

const PACK_WEATHER: Readonly<Record<PackWeather, Readonly<WeatherNow>>> = {
  snow: { ...CLEAR, ...PACK_EFFECT.snow },
  rain: { ...CLEAR, ...PACK_EFFECT.rain },
  fog: { ...CLEAR, ...PACK_EFFECT.fog },
  sandstorm: { ...CLEAR, ...PACK_EFFECT.sandstorm },
}

/** The pack's weather: one object for each, never changed, as a frame loop asks every frame. */
export function packWeather(kind: PackWeather): Readonly<WeatherNow> {
  return PACK_WEATHER[kind]
}

const step = (a: number, b: number, k: number) => (Math.abs(b - a) <= k ? b : a + Math.sign(b - a) * k)

/**
 * `from` moved toward `to`, each part by at most 1/FADE_S a second, so turning a pack on or off fades rather than
 * jumps; into `out` when given (it may be `from`), so a frame loop needn't make a new one each frame.
 */
export function easeWeather(from: WeatherNow, to: WeatherNow, dtS: number, out: WeatherNow = { ...CLEAR }): WeatherNow {
  const k = Math.max(0, dtS) / FADE_S
  out.overcast = step(from.overcast, to.overcast, k)
  out.rain = step(from.rain, to.rain, k)
  out.fog = step(from.fog, to.fog, k)
  out.snow = step(from.snow, to.snow, k)
  out.dust = step(from.dust, to.dust, k)
  return out
}
