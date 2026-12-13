import { describe, expect, it } from 'vitest'
import { CATALOG, DEFAULT_BODY, DEFAULT_OUTFIT, EXTRA_SLOTS, HAIR_COLOURS, SKIN_TONES, itemsFor, resolveLook, type BodyLook, type Look, type Outfit } from '../wardrobe'
import { blue, green, hex, red, type Pixel } from './color'
import { BRAND } from './palettes'
import { OX, OY, PART } from './sprite-parts'
import { PEDAL_FRAMES, SPOKE_FRAMES, SpriteCache, TILT_DEG, TILT_MAX, rasterSprite, type Sprite } from './sprites'
import { lookKit } from './sprites-wardrobe'

const look = (o: Partial<Outfit> = {}) => resolveLook({ ...DEFAULT_OUTFIT, ...o }, BRAND.stayer)
type Pose = { frame?: number; spoke?: number; tilt?: number; standing?: boolean }
const dressed = (l: Look | undefined, pose: Pose = {}): Sprite =>
  rasterSprite({ kind: 'rider', frame: pose.frame ?? 2, spoke: pose.spoke ?? 0, tilt: pose.tilt ?? 0, standing: pose.standing ?? false, look: l })
const rider = (o?: Partial<Outfit>, pose: Pose = {}): Sprite => dressed(o ? look(o) : undefined, pose)
/** A look on a body other than the default rider's. */
const bodied = (b: Partial<BodyLook>, o: Partial<Outfit> = {}): Look => resolveLook({ ...DEFAULT_OUTFIT, ...o }, BRAND.stayer, { ...DEFAULT_BODY, ...b })
/** The head's pixel in a pose, as sprites.ts places it: the helmet and the eye are drawn round it. */
function headAt(pose: Pose): { X: number; Y: number } {
  const t = ((pose.tilt ?? 0) * TILT_DEG * Math.PI) / 180
  const [x, y] = pose.standing ? [12, -34] : [9, -34]
  return { X: Math.round(OX + x * Math.cos(t) - y * Math.sin(t)), Y: Math.round(OY + x * Math.sin(t) + y * Math.cos(t)) }
}
/** The pixels where two sprites differ, as x, y and both colours. */
function changed(a: Sprite, b: Sprite): { x: number; y: number; was: number; now: number }[] {
  const out: { x: number; y: number; was: number; now: number }[] = []
  for (let i = 0; i < a.px.length; i++) if (a.px[i] !== b.px[i]) out.push({ x: i % a.w, y: Math.floor(i / a.w), was: a.px[i]!, now: b.px[i]! })
  return out
}
const NIGHT = hex(BRAND.night) >>> 0
/** Every pose the road draws: each pedal and spoke frame, every tilt, seated and standing. */
const POSES: Pose[] = []
for (let frame = 0; frame < PEDAL_FRAMES; frame++)
  for (let spoke = 0; spoke < SPOKE_FRAMES; spoke++)
    for (let tilt = -TILT_MAX; tilt <= TILT_MAX; tilt++) for (const standing of [false, true]) POSES.push({ frame, spoke, tilt, standing })
const has = (s: Sprite, c: string): boolean => s.px.includes(hex(c) >>> 0)
const count = (s: Sprite, c: Pixel): number => s.px.reduce((n, p) => n + (p === c >>> 0 ? 1 : 0), 0)

/** FNV-1a over every pose's pixels, parts and box: a change anywhere in the rider's drawing changes it. */
function digest(sprite: (pose: Pose) => Sprite): string {
  let h = 0x811c9dc5
  const take = (n: number) => {
    h = Math.imul(h ^ (n >>> 0), 0x01000193) >>> 0
  }
  for (const pose of POSES) {
    const s = sprite(pose)
    for (const p of s.px) take(p)
    for (const p of s.part) take(p)
    for (const v of [s.box.x0, s.box.y0, s.box.x1, s.box.y1]) take(v)
  }
  return h.toString(16).padStart(8, '0')
}

describe('the rider in a look', () => {
  it('without a look is still the rider the Pixel Road drew before the wardrobe, in every pose', () => {
    // recorded from the rider before the wardrobe (main at 99906d1); the default outfit is checked against this rider below
    expect(digest((pose) => rider(undefined, pose))).toBe('53b30597')
  })

  it('leaves the coach in a hue jersey (the photo coaches) as the Pixel Road drew them before, in every pose', () => {
    // recorded from main at f67a9be, before the coaches drawn as avatars
    expect(digest((pose) => rasterSprite({ kind: 'coach', frame: pose.frame ?? 2, spoke: pose.spoke ?? 0, tilt: pose.tilt ?? 0, standing: pose.standing ?? false, jerseyHue: 40 }))).toBe('2c4af473')
  })

  it('in the default outfit is pixel for pixel the Pixel Road rider, in every pose', () => {
    for (const pose of POSES) {
      const [a, b] = [rider({}, pose), rider(undefined, pose)]
      const at = JSON.stringify(pose)
      expect(a.px.join(), at).toBe(b.px.join())
      expect(a.part.join(), at).toBe(b.part.join())
      expect(a.box, at).toEqual(b.box)
    }
  })

  it("puts a jersey's pattern on the jersey only, never on a frame of the same white", () => {
    // the Track bike is the Track lines and Sash jerseys' white: the same bike in a colour of its own shows where its frame is
    const own = '#010203'
    for (const jersey of ['jersey.lanes', 'jersey.sash']) {
      const white = look({ jersey, bike: 'bike.track' })
      const marked: Look = { ...white, bike: { ...white.bike, colour: own } }
      for (const pose of POSES) {
        const [a, b] = [dressed(white, pose), dressed(marked, pose)]
        for (let i = 0; i < b.px.length; i++) if (b.px[i] === hex(own) >>> 0) expect(a.px[i], `${jersey} ${JSON.stringify(pose)} at ${i}`).toBe(hex(white.bike.colour) >>> 0)
      }
    }
    // every pose twice over: a couple of seconds alone, slow on a busy machine
  }, 15_000)

  it('draws every item differently from the default', () => {
    const plain = rider({}).px.join()
    // the minutes ladder's extras are drawn round the sprite, not in it (extras/)
    const inSprite = CATALOG.filter((i) => !Object.values(DEFAULT_OUTFIT).includes(i.id) && !(EXTRA_SLOTS as readonly string[]).includes(i.slot))
    for (const i of inSprite) expect(rider({ [i.slot]: i.id }).px.join(), i.id).not.toBe(plain)
  })

  it('wears the colours it names', () => {
    expect(has(rider({ jersey: 'jersey.plain-red' }), '#d7263d')).toBe(true)
    expect(has(rider({ pants: 'pants.plain-olive' }), '#5d6232')).toBe(true)
    expect(has(rider({ bike: 'bike.steel' }), '#2a5a8c')).toBe(true)
    expect(has(rider({ helmet: 'helmet.road-black' }), '#1b1d22')).toBe(true)
  })

  it('puts the Roman set on: a bronze helm and plume, a cape, bronze greaves and the chariot', () => {
    const s = rider({ helmet: 'helmet.crested', jersey: 'jersey.cuirass', pants: 'pants.greaves', bike: 'bike.chariot' })
    expect(count(s, hex('#a8212b'))).toBeGreaterThan(30) // the plume, the cape and the tunic
    expect(count(s, hex('#b8862b'))).toBeGreaterThan(30) // the helm, the cuirass, the greaves and the chariot
    // the cape streams out behind: well back past where the plain rider ends
    expect(s.box.x0).toBeLessThan(rider({}).box.x0 - 4)
  })

  it('keeps each look its own in the cache', () => {
    const cache = new SpriteCache()
    const key = { kind: 'rider' as const, frame: 0, spoke: 0, tilt: 0, standing: false }
    const a = cache.get({ ...key, look: look() })
    const b = cache.get({ ...key, look: look({ jersey: 'jersey.hoops' }) })
    expect(a).not.toBe(b)
    expect(cache.get({ ...key, look: look() })).toBe(a)
  })

  it('dresses a drawn coach in their own look, and never Sir Loin or the ghost', () => {
    const key = { frame: 0, spoke: 0, tilt: 0, standing: false }
    const coach = rasterSprite({ kind: 'coach', ...key, jerseyHue: 120 })
    const dressed = rasterSprite({ kind: 'coach', ...key, jerseyHue: 120, look: look({ jersey: 'jersey.hoops' }) })
    expect(dressed.px.join()).not.toBe(coach.px.join())
    // the coach in a look is drawn as the rider in it would be
    expect(dressed.px.join()).toBe(rasterSprite({ kind: 'rider', ...key, look: look({ jersey: 'jersey.hoops' }) }).px.join())
    for (const kind of ['hog', 'ghost'] as const) expect(rasterSprite({ kind, ...key, look: look({ jersey: 'jersey.hoops' }) }).px.join(), kind).toBe(rasterSprite({ kind, ...key }).px.join())
  })

  it('keeps a coach in a look apart from the rider in the cache', () => {
    const cache = new SpriteCache()
    const key = { frame: 0, spoke: 0, tilt: 0, standing: false, look: look() }
    expect(cache.get({ kind: 'coach', ...key })).not.toBe(cache.get({ kind: 'rider', ...key }))
    expect(cache.get({ kind: 'coach', ...key, jerseyHue: 40 })).not.toBe(cache.get({ kind: 'coach', ...key, look: look({ jersey: 'jersey.hoops' }) }))
  })
})

describe('the rider in the newer things to wear', () => {
  it('gives a female rider a short ponytail out the back of the helmet, and nothing else', () => {
    const blonde = '#d8b25a'
    for (const pose of POSES.filter((p) => p.frame === 2)) {
      const at = JSON.stringify(pose)
      const { X, Y } = headAt(pose)
      const diff = changed(rider({}, pose), dressed(bodied({ sex: 'female', hair: blonde }), pose))
      const hair = diff.filter((d) => d.now === hex(blonde) >>> 0)
      expect(hair.length, at).toBeGreaterThanOrEqual(2)
      expect(hair.length, at).toBeLessThanOrEqual(5)
      // behind the head, from under the helmet's back edge
      for (const d of hair) {
        expect(d.x, at).toBeLessThanOrEqual(X - 5)
        expect(d.y, at).toBeGreaterThanOrEqual(Y - 1)
        expect(d.y, at).toBeLessThanOrEqual(Y + 2)
      }
      // the rest is the outline round it
      for (const d of diff) expect([hex(blonde) >>> 0, NIGHT], at).toContain(d.now)
    }
    // and under every helmet some of it shows
    for (const h of itemsFor('helmet')) expect(count(dressed(bodied({ sex: 'female', hair: blonde }, { helmet: h.id })), hex(blonde)), h.id).toBeGreaterThanOrEqual(2)
  })

  it('draws a male rider no hair, whatever its colour', () => {
    for (const { colour } of HAIR_COLOURS) expect(dressed(bodied({ hair: colour })).px.join(), colour).toBe(rider({}).px.join())
  })

  it('changes only the skin with a different skin, everywhere it shows', () => {
    const base = lookKit(look())
    const skin = [base.skin >>> 0, base.skinFar >>> 0]
    for (const tone of SKIN_TONES.filter((t) => t.colour !== DEFAULT_BODY.skin)) {
      const kit = lookKit(bodied({ skin: tone.colour }))
      const swap = new Map([[skin[0], kit.skin >>> 0], [skin[1], kit.skinFar >>> 0]])
      for (const pose of POSES.filter((p) => p.spoke === 0 && (p.frame ?? 0) % 2 === 0 && (p.tilt ?? 0) % 5 === 0)) {
        const [a, b] = [rider({}, pose), dressed(bodied({ skin: tone.colour }), pose)]
        const at = `${tone.id} ${JSON.stringify(pose)}`
        expect(b.px.join(), at).toBe(a.px.map((p) => swap.get(p) ?? p).join())
        expect(b.part.join(), at).toBe(a.part.join())
        expect(count(b, kit.skin), at).toBe(count(a, base.skin))
      }
    }
  })

  it('draws each pair of eyewear at the eye, and nothing anywhere else', () => {
    for (const e of itemsFor('eyewear').filter((i) => i.look.shape !== 'none'))
      for (const pose of POSES.filter((p) => p.frame === 2 && p.spoke === 0)) {
        const at = `${e.id} ${JSON.stringify(pose)}`
        const { X, Y } = headAt(pose)
        const diff = changed(rider({}, pose), rider({ eyewear: e.id }, pose))
        expect(diff.some((d) => d.now === hex(e.look.lens) >>> 0 || d.now === hex(e.look.frame) >>> 0), at).toBe(true)
        // round the eye (X + 1..X + 3, Y): back to the temple, a goggle strap up the helmet, out past the face
        for (const d of diff) {
          expect(d.x - X, at).toBeGreaterThanOrEqual(-4)
          expect(d.x - X, at).toBeLessThanOrEqual(5)
          expect(d.y - Y, at).toBeGreaterThanOrEqual(-2)
          expect(d.y - Y, at).toBeLessThanOrEqual(1)
        }
      }
  })

  it("keeps a track visor's lens over eyewear, and none shows behind the crested helm's face", () => {
    for (const e of itemsFor('eyewear')) {
      expect(rider({ helmet: 'helmet.crested', eyewear: e.id }).px.join(), e.id).toBe(rider({ helmet: 'helmet.crested' }).px.join())
      const visor = rider({ helmet: 'helmet.visor', eyewear: e.id })
      const { X, Y } = headAt({})
      for (let y = Y - 1; y <= Y; y++) for (let x = X + 1; x <= X + 4; x++) expect(visor.px[y * visor.w + x], `${e.id} ${x},${y}`).toBe(hex('#3a8fd6') >>> 0)
    }
  })

  it('puts fatter, knobbly tyres on the mountain bike, still standing on the road', () => {
    const tyre = (s: Sprite) => s.px.reduce((n, p, i) => n + (p === hex('#171b26') >>> 0 && s.part[i] === PART.wheel ? 1 : 0), 0)
    for (let spoke = 0; spoke < SPOKE_FRAMES; spoke++) {
      const [road, gravel, mtb] = ['bike.road', 'bike.gravel', 'bike.mtb'].map((bike) => rider({ bike }, { spoke }))
      expect(tyre(gravel!)).toBeGreaterThan(tyre(road!))
      expect(tyre(mtb!)).toBeGreaterThan(tyre(gravel!) + 20)
      // the knobs are never under the wheel, so it sinks no further into the road than a gravel tyre
      expect(mtb!.box.y1).toBe(gravel!.box.y1)
    }
  })

  it('spins the propeller with the wheels, a different pose each spoke frame, all above the beanie', () => {
    const blade = hex(itemsFor('helmet').find((i) => i.id === 'helmet.propeller')!.look.crest!) >>> 0
    const poses = new Set<string>()
    for (let spoke = 0; spoke < SPOKE_FRAMES; spoke++) {
      const s = rider({ helmet: 'helmet.propeller' }, { spoke })
      const { Y } = headAt({})
      const blades: number[] = []
      s.px.forEach((p, i) => {
        if (p !== blade) return
        blades.push(i)
        expect(Math.floor(i / s.w)).toBeLessThan(Y - 5)
      })
      expect(blades.length).toBeGreaterThan(4)
      poses.add(blades.join())
    }
    expect(poses.size).toBe(SPOKE_FRAMES)
  })

  it('wears nothing pink, on any body: Sir Loin is the only pink thing on the road', () => {
    const pink = (c: number) => {
      const [r, g, b] = [red(c), green(c), blue(c)].map((v) => v / 255) as [number, number, number]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const l = (max + min) / 2
      const d = max - min
      if (d === 0) return false
      const s = d / (1 - Math.abs(2 * l - 1))
      const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
      return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
    }
    const bodies: Partial<BodyLook>[] = [...SKIN_TONES.map((t) => ({ skin: t.colour })), ...HAIR_COLOURS.map((h) => ({ sex: 'female' as const, hair: h.colour }))]
    // the rickshaw carries Sir Loin, in his own colours (his hide and its shade): the only pink in it is his
    const sirLoin = new Set([hex(BRAND.hog) >>> 0, hex(BRAND.hogShade) >>> 0])
    for (const i of CATALOG)
      for (const b of bodies) {
        const s = dressed(bodied(b, { [i.slot]: i.id }))
        for (const c of new Set(s.px)) if (!(i.id === 'bike.rickshaw' && sirLoin.has(c >>> 0))) expect(pink(c), `${i.id} ${JSON.stringify(b)}`).toBe(false)
      }
    expect([...sirLoin].every((c) => dressed(bodied({}, { bike: 'bike.rickshaw' })).px.includes(c))).toBe(true)
    // every look in every pose: slow on a busy machine, more so since the minutes ladder's costumes
  }, 20_000)
})
