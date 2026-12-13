import { describe, expect, it } from 'vitest'
import { CATALOG, itemById, type JerseyLook } from '@core/wardrobe'
import { hairAt, jerseyPatternAt, KIT_SHADE_GLSL, MALE_LANDMARKS, pantsTrimAt, paintFrame, patternId, referenceHeight, regionOf, toReference, type Landmarks } from './kit-paint'

const jersey = (id: string) => itemById(id)!.look as JerseyLook

describe('regionOf', () => {
  it('keeps today’s regions for bibs', () => {
    expect(regionOf('calf_l', 0.3)).toBe('skin')
    expect(regionOf('calf_l', 0.15)).toBe('socks')
    expect(regionOf('thigh_l', 0.7)).toBe('shorts')
    expect(regionOf('spine_02', 1.2)).toBe('jersey')
    expect(regionOf('foot_l', 0.05)).toBe('shoes')
  })

  it('takes tights and warmers down the calf, and knickers over long socks', () => {
    expect(regionOf('calf_l', 0.3, 'tights')).toBe('shorts')
    expect(regionOf('calf_l', 0.4, 'warmers')).toBe('shorts')
    expect(regionOf('calf_l', 0.3, 'warmers')).toBe('skin')
    expect(regionOf('calf_l', 0.5, 'knickers')).toBe('shorts')
    expect(regionOf('calf_l', 0.3, 'knickers')).toBe('socks')
  })

  it('takes baggies to just below the knee, and jeans to the ankle over a strip of sock', () => {
    expect(regionOf('calf_l', 0.5, 'baggies')).toBe('shorts')
    expect(regionOf('calf_l', 0.3, 'baggies')).toBe('skin')
    expect(regionOf('calf_l', 0.15, 'baggies')).toBe('socks')
    expect(regionOf('calf_l', 0.3, 'jeans')).toBe('shorts')
    expect(regionOf('calf_l', 0.11, 'jeans')).toBe('socks')
  })

  it('paints the pants’ trim on the panel and the rolled cuff only', () => {
    expect(pantsTrimAt({ x: 0.19, y: 0.7 }, 'thigh_l', 'panel')).toBe(true)
    expect(pantsTrimAt({ x: 0.19, y: 0.7 }, 'thigh_l', 'bibs')).toBe(false)
    expect(pantsTrimAt({ x: -0.18, y: 0.68 }, 'thigh_r', 'baggies')).toBe(false)
    expect(pantsTrimAt({ x: 0.1, y: 0.15 }, 'calf_l', 'jeans')).toBe(true)
    expect(pantsTrimAt({ x: 0.1, y: 0.3 }, 'calf_l', 'jeans')).toBe(false)
  })

  it('leaves the legs bare under a tunic', () => {
    expect(regionOf('thigh_l', 0.8, 'greaves')).toBe('shorts')
    expect(regionOf('thigh_l', 0.6, 'greaves')).toBe('skin')
    expect(regionOf('calf_l', 0.3, 'greaves')).toBe('skin')
  })
})

describe('jerseyPatternAt', () => {
  it('is the base everywhere on a plain jersey', () => {
    for (const y of [1.0, 1.2, 1.4]) expect(jerseyPatternAt({ x: 0.05, y, z: 0.1 }, jersey('jersey.plain'))).toBe(0)
  })

  it('alternates hoops a step apart, round the body and down the sleeves', () => {
    const hoops = jersey('jersey.hoops')
    const a = jerseyPatternAt({ x: 0, y: 1.0, z: 0.1 }, hoops)
    expect(jerseyPatternAt({ x: 0, y: 1.07, z: 0.1 }, hoops)).toBe(1 - a)
    expect(jerseyPatternAt({ x: 0, y: 1.14, z: 0.1 }, hoops)).toBe(a)
    expect(jerseyPatternAt({ x: 0.25, y: 1.45, z: 0 }, hoops)).not.toBe(jerseyPatternAt({ x: 0.32, y: 1.45, z: 0 }, hoops))
  })

  it('puts the four track lines in order round the chest', () => {
    const lanes = jersey('jersey.lanes')
    expect([1.37, 1.335, 1.3, 1.265].map((y) => jerseyPatternAt({ x: 0, y, z: 0.1 }, lanes))).toEqual([1, 2, 3, 4])
    expect(jerseyPatternAt({ x: 0, y: 1.1, z: 0.1 }, lanes)).toBe(0)
  })

  it('leaves the arms bare under a breastplate', () => {
    expect(jerseyPatternAt({ x: 0.4, y: 1.45, z: 0 }, jersey('jersey.cuirass'))).toBe(5)
  })
})

describe('the new jerseys', () => {
  it('runs pinstripes up and down: the same down a line, changing across it', () => {
    const s = jersey('jersey.stripes')
    const at = (x: number, y: number) => jerseyPatternAt({ x, y, z: 0.12 }, s)
    // down the middle of the chest is a stripe all the way
    for (const y of [1.05, 1.2, 1.35]) expect(at(0, y)).toBe(1)
    const across = [0, 0.004, 0.008, 0.012, 0.016, 0.02, 0.024].map((x) => at(x, 1.2))
    expect(new Set(across).size).toBe(2)
  })

  it('points the chevron down at the middle of the chest', () => {
    const c = jersey('jersey.chevron')
    expect(jerseyPatternAt({ x: 0, y: 1.2, z: 0.1 }, c)).toBe(1)
    expect(jerseyPatternAt({ x: 0.15, y: 1.2, z: 0.1 }, c)).toBe(0)
    expect(jerseyPatternAt({ x: 0.15, y: 1.34, z: 0.1 }, c)).toBe(1)
    expect(jerseyPatternAt({ x: -0.15, y: 1.34, z: 0.1 }, c)).toBe(1)
  })

  it('splits halves down the middle, the right side in the trim', () => {
    const h = jersey('jersey.halves')
    expect(jerseyPatternAt({ x: 0.1, y: 1.2, z: 0.1 }, h)).toBe(0)
    expect(jerseyPatternAt({ x: -0.1, y: 1.2, z: -0.1 }, h)).toBe(1)
    expect(jerseyPatternAt({ x: -0.4, y: 1.45, z: 0 }, h)).toBe(1)
  })

  it('fades from the base at the waist to the trim at the shoulders', () => {
    const f = jersey('jersey.sunrise')
    const shades = [0.98, 1.1, 1.2, 1.3, 1.45].map((y) => jerseyPatternAt({ x: 0, y, z: 0.1 }, f))
    expect(shades[0]).toBe(0)
    expect(shades[4]).toBe(1)
    for (let i = 1; i < shades.length; i++) expect(shades[i]!).toBeGreaterThan(shades[i - 1]!)
  })

  it('alternates checks up the body and round it', () => {
    const c = jersey('jersey.checker')
    const a = jerseyPatternAt({ x: 0.0, y: 1.1, z: 0.12 }, c)
    expect(jerseyPatternAt({ x: 0.0, y: 1.1 + 0.075, z: 0.12 }, c)).toBe(1 - a)
    expect(jerseyPatternAt({ x: 0.075, y: 1.1, z: 0.12 }, c)).toBe(1 - a)
  })

  it('licks flames up from the hem, hot in the middle, and leaves the chest clear', () => {
    const f = jersey('jersey.flames')
    expect(jerseyPatternAt({ x: 0, y: 0.98, z: 0.12 }, f)).toBe(2)
    expect(jerseyPatternAt({ x: 0, y: 1.45, z: 0.12 }, f)).toBe(0)
    // between tongues the flames are lower than at a tip
    const heights = [0, 0.02, 0.04, 0.06, 0.08, 0.1].map((x) => {
      let y = 0.97
      while (jerseyPatternAt({ x, y, z: 0.12 }, f) !== 0 && y < 1.6) y += 0.005
      return y
    })
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.05)
  })
})

/** The shader's kitShade, run as JavaScript: it's written in a subset that differs from JS only in its types. */
function shaderAsJs(): (p: { x: number; y: number; z: number }, pattern: number) => number {
  const js = KIT_SHADE_GLSL.replace(/\b(?:float|int|bool|vec3)\s+(\w+)\s*\(([^)]*)\)\s*\{/g, (_, name: string, params: string) => {
    const args = params.split(',').map((a) => a.trim().split(/\s+/).pop())
    return `function ${name}(${args.join(', ')}) {`
  }).replace(/\b(?:float|int|bool)\s+(\w+)\s*=/g, 'let $1 =')
  const fract = (n: number) => n - Math.floor(n)
  const helpers = {
    fract,
    floor: Math.floor,
    abs: Math.abs,
    sin: Math.sin,
    cos: Math.cos,
    atan: Math.atan2,
    mod: (a: number, b: number) => a - b * Math.floor(a / b),
    smoothstep: (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
      return t * t * (3 - 2 * t)
    },
    vec3: (x: number, y: number, z: number) => ({ x, y, z }),
    length: (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z),
  }
  return new Function(...Object.keys(helpers), `${js}\nreturn kitShade`)(...Object.values(helpers))
}

describe('the jersey shader', () => {
  it('draws every pattern just as jerseyPatternAt does', () => {
    const shade = shaderAsJs()
    const jerseys = CATALOG.filter((i) => i.slot === 'jersey').map((i) => i.look as JerseyLook)
    const patterns = new Map(jerseys.map((j) => [j.pattern, j]))
    // the kit's patterns, the minutes ladder's five costumes, the shop's eleven and its three riders
    expect(patterns.size).toBe(32)
    // a fixed scatter over the jersey: the torso, and out along both arms
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const [pattern, j] of patterns) {
      for (let n = 0; n < 4000; n++) {
        const arm = n % 3 === 0
        const p = arm ? { x: (rnd() < 0.5 ? -1 : 1) * (0.21 + rnd() * 0.55), y: 1.39 + rnd() * 0.13, z: -0.13 + rnd() * 0.13 } : { x: -0.21 + rnd() * 0.42, y: 0.95 + rnd() * 0.6, z: -0.16 + rnd() * 0.3 }
        const ts = jerseyPatternAt(p, j)
        const gl = shade(p, patternId(pattern))
        // (written so that a shader returning nothing, NaN, fails too)
        if (!(Math.abs(ts - gl) <= 1e-4)) expect({ pattern, p, gl }).toEqual({ pattern, p, gl: ts })
      }
    }
  })
})

describe('the paint frame', () => {
  // the female body's own landmarks (rider-female.glb)
  const FEMALE: Landmarks = { ankle: 0.0707, knee: 0.5347, hip: 0.9441, waist: 1.0546, chest: 1.2906, shoulder: 1.4181, neck: 1.4849, head: 1.5496, top: 1.7666, shoulderX: 0.1516 }

  it('leaves the male body as it is', () => {
    expect(paintFrame(MALE_LANDMARKS)).toBeNull()
    const p = { x: 0.3, y: 1.2, z: 0.1 }
    expect(toReference(p, 'upperarm_l', null)).toBe(p)
  })

  it('maps another body’s landmarks onto the male’s, and between them in step', () => {
    const f = paintFrame(FEMALE)!
    expect(referenceHeight(FEMALE.knee, f)).toBeCloseTo(MALE_LANDMARKS.knee, 6)
    expect(referenceHeight(FEMALE.shoulder, f)).toBeCloseTo(MALE_LANDMARKS.shoulder, 6)
    expect(referenceHeight(FEMALE.top, f)).toBeCloseTo(MALE_LANDMARKS.top, 6)
    const mid = referenceHeight((FEMALE.hip + FEMALE.waist) / 2, f)
    expect(mid).toBeCloseTo((MALE_LANDMARKS.hip + MALE_LANDMARKS.waist) / 2, 6)
    // her socks and his stop at the same place on the leg
    expect(regionOf('calf_l', FEMALE.ankle + 0.1)).toBe(regionOf('calf_l', referenceHeight(FEMALE.ankle + 0.1, f)))
  })

  it('moves her arms out to his shoulders, and leaves her torso as wide as it is', () => {
    const f = paintFrame(FEMALE)!
    expect(toReference({ x: FEMALE.shoulderX, y: FEMALE.shoulder, z: 0 }, 'upperarm_l', f).x).toBeCloseTo(MALE_LANDMARKS.shoulderX, 6)
    expect(toReference({ x: -FEMALE.shoulderX, y: FEMALE.shoulder, z: 0 }, 'upperarm_r', f).x).toBeCloseTo(-MALE_LANDMARKS.shoulderX, 6)
    expect(toReference({ x: 0.12, y: 1.2, z: 0.1 }, 'spine_02', f).x).toBe(0.12)
  })
})

describe('hair', () => {
  const eyes = { x: 0.033, y: 1.699, z: 0.084 }
  it('covers the top and back of the head but not the face', () => {
    expect(hairAt({ x: 0, y: 1.78, z: 0.05 }, eyes, false)).toBe(true)
    expect(hairAt({ x: 0, y: 1.66, z: -0.09 }, eyes, false)).toBe(true)
    expect(hairAt({ x: 0.03, y: 1.7, z: 0.08 }, eyes, false)).toBe(false)
    expect(hairAt({ x: 0, y: 1.62, z: 0.09 }, eyes, false)).toBe(false)
  })

  it('leaves a bald head bare on top, with a fringe round the back and sides', () => {
    const top = { x: 0, y: 1.78, z: 0.05 }
    const back = { x: 0, y: 1.66, z: -0.09 }
    expect(hairAt(top, eyes, false, true)).toBe(false)
    expect(hairAt(back, eyes, false, true)).toBe(true)
    // nothing new on the face
    expect(hairAt({ x: 0.03, y: 1.7, z: 0.08 }, eyes, false, true)).toBe(false)
  })

  it('comes lower at the nape when it’s long', () => {
    const nape = { x: 0, y: eyes.y - 0.075, z: -0.08 }
    expect(hairAt(nape, eyes, false)).toBe(false)
    expect(hairAt(nape, eyes, true)).toBe(true)
  })
})
