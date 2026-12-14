import { describe, expect, it } from 'vitest'
import { pinkJersey, riderBlue } from '../pixel-road/colour-rules'
import { resolveLook, withPetFed, withPetHat } from '../wardrobe'
import { alpha, hex } from '../pixel-road/color'
import { drawFigureLayers } from '../avatar/figure'
import { BANNER_G, BANNER_H, BANNER_HEAD_TOP, BANNER_W, bannerPhotos, bannerSpots, BEAM_BOX, CLOCK_HALF, CREW_COLOURS, crewColour, CROWN_COLOURS, crownFoot, drawCrewBanner, drawRaceStrip, lineupSpots, LINEUP_FINISH, LINEUP_W, SKYLINE_H, SKYLINE_W, stripLayout, stripSpansFrom } from './scenes'

describe('the line-up', () => {
  it('pins the fastest under the arch and the slowest on the left, and spaces the rest by their times', () => {
    const spots = lineupSpots([9000, 9300, 12_000])
    expect(spots[0]).toBeCloseTo(LINEUP_FINISH / LINEUP_W)
    expect(spots[2]).toBeCloseTo(0.08)
    // 300 s of the 3000 between them is a tenth of the way
    expect(spots[1]).toBeCloseTo(spots[0]! - (spots[0]! - spots[2]!) * 0.1)
    expect(lineupSpots([9000])).toEqual([LINEUP_FINISH / LINEUP_W])
    expect(lineupSpots([])).toEqual([])
  })

  it('spreads a dead heat evenly', () => {
    const spots = lineupSpots([9000, 9000, 9000])
    expect(spots[0]! - spots[1]!).toBeCloseTo(spots[1]! - spots[2]!)
  })
})

describe('the banner', () => {
  it('spreads the crew across it, and leaves the clock’s room free', () => {
    expect(bannerSpots(1)).toEqual([BANNER_W / 2])
    const spots = bannerSpots(5, true)
    expect(spots).toHaveLength(5)
    expect(spots.every((x) => Math.abs(x - BANNER_W / 2) > CLOCK_HALF)).toBe(true)
    expect(bannerSpots(30)).toHaveLength(12)
  })

  it('hangs a pointed-at rider’s name just over their helmet', () => {
    // the rider drawn over the bare stage: the first row down their middle that changed is the helmet's top
    const look = resolveLook({}, '#3d7fc4')
    const bare = drawCrewBanner([], 0)
    const one = drawCrewBanner([look], 0)
    const x = bannerSpots(1)[0]!
    let top = -1
    for (let y = 0; y < BANNER_H && top < 0; y++) for (let dx = -8; dx <= 8; dx++) if (alpha(one.get(x + dx, y)) && one.get(x + dx, y) !== bare.get(x + dx, y) && top < 0) top = y
    expect(top).toBeGreaterThan(0)
    expect(BANNER_HEAD_TOP).toBeLessThanOrEqual(top)
    expect(top - BANNER_HEAD_TOP).toBeLessThanOrEqual(3)
  })

  it('says where a secret rider’s photo head goes, over where they stand, and nobody else’s', () => {
    const plain = resolveLook({}, '#3d7fc4')
    const clav = resolveLook({ jersey: 'jersey.clav' }, '#3d7fc4')
    const spots = bannerSpots(3)
    const photos = bannerPhotos([plain, clav, plain])
    expect(photos).toHaveLength(1)
    const p = photos[0]!
    expect(Math.abs(p.x + p.w / 2 - spots[1]!)).toBeLessThan(6)
    // the chin on the neck, under where a helmet's top goes; the hair may go up over the beam, under the name
    expect(p.y + p.h).toBeGreaterThan(BANNER_HEAD_TOP + 20)
    expect(p.y).toBeGreaterThan(0)
    expect(drawCrewBanner([clav], 0, [], false, true).px.join()).not.toBe(drawCrewBanner([clav], 0).px.join())
    expect(bannerPhotos([plain])).toEqual([])
  })
})

describe('a triathlon’s day along the poster', () => {
  // a 90 km bike with two climbs, ending where it started, and a flat-ish run lower down
  const pt = (distM: number, ele: number) => ({ distM, ele, gradePct: 0, lat: 0, lon: 0 })
  const bike = Array.from({ length: 900 }, (_, i) => pt(i * 100, 165 + 30 * Math.sin((i / 900) * Math.PI * 2) ** 2 + 20 * Math.sin(i / 40)))
  const run = Array.from({ length: 211 }, (_, i) => pt(i * 100, 150 + 2 * Math.sin(i / 10)))
  const spans = stripSpansFrom({ swim: 1900, bike: 90_000, run: 21_100 })

  it('lays the legs out as the bar does, a swim never thinner than a fifth', () => {
    expect(spans.swim[1]).toBeCloseTo(0.2 / 1.2, 2)
    expect(spans.run[0]).toBeCloseTo(1 - 0.2 / 1.2, 2)
  })

  it('runs from the lake to the finish on one line, with no wall between the legs', () => {
    const { t1, t2, ys } = stripLayout(bike, run, spans)
    expect(t1).toBeGreaterThan(SKYLINE_W * 0.1)
    expect(t2).toBeGreaterThan(SKYLINE_W * 0.75)
    for (let x = t1 - 6; x < SKYLINE_W - 1; x++) expect(Math.abs(ys[x + 1]! - ys[x]!)).toBeLessThanOrEqual(3)
  })

  it('draws the lake with its buoys on the left and the finish arch on the right', () => {
    const art = drawRaceStrip(bike, run, spans, 0, [30, 60])
    const { waterY } = stripLayout(bike, run, spans)
    const at = (x: number, y: number) => art.px[y * SKYLINE_W + x]!
    // water under the swim
    expect(at(20, Math.min(SKYLINE_H - 1, waterY + 6))).not.toBe(0)
    // a buoy on it
    expect(at(9, waterY - 2)).not.toBe(0)
    // the finish arch: a whole post and the beam over it, in its own red
    const red = hex('#e0383b') >>> 0
    const post = Array.from({ length: SKYLINE_H }, (_, y) => at(SKYLINE_W - 16, y)).filter((p) => p === red)
    expect(post.length).toBeGreaterThanOrEqual(22)
  })

  it('keeps every arch whole on high ground: a summit finish, a bike that starts at its top', () => {
    const summit = Array.from({ length: 211 }, (_, i) => pt(i * 100, 150 + i * 4))
    const downhill = Array.from({ length: 900 }, (_, i) => pt(i * 100, 900 - i * 0.8))
    const art = drawRaceStrip(downhill, summit, spans, 0)
    const { t1, t2 } = stripLayout(downhill, summit, spans)
    const count = (x: number, color: string) => Array.from({ length: SKYLINE_H }, (_, y) => art.px[y * SKYLINE_W + x]!).filter((p) => p === hex(color) >>> 0).length
    // each arch's left post runs from its beam to the ground: at least the arch's height, beam included
    expect(count(t1 - 6, '#2f6fd6')).toBeGreaterThanOrEqual(22)
    expect(count(t2 - 6, '#2f6fd6')).toBeGreaterThanOrEqual(22)
    expect(count(SKYLINE_W - 16, '#e0383b')).toBeGreaterThanOrEqual(22)
  })
})

describe('the crew’s Hogbucks on the banner', () => {
  const look = resolveLook({}, '#3d7fc4')
  const STILL = { still: true }
  const diff = (a: { px: Uint32Array; w: number }, b: { px: Uint32Array }, box: { x0: number; x1: number; y0: number; y1: number }) => {
    let n = 0
    for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) if (a.px[y * a.w + x] !== b.px[y * a.w + x]) n++
    return n
  }

  it('sits hog of the week’s crown on the winner’s helmet, nobody else’s, clear of their face', () => {
    const spots = bannerSpots(3)
    const plain = drawCrewBanner([look, look, look], 0, [], false, false, STILL)
    const crowned = drawCrewBanner([look, look, look], 0, [], false, false, { ...STILL, crowned: [false, true, false] })
    const head = (x: number) => ({ x0: x - 8, x1: x + 8, y0: 0, y1: BANNER_HEAD_TOP + 1 })
    expect(diff(plain, crowned, head(spots[1]!))).toBeGreaterThan(20)
    expect(diff(plain, crowned, head(spots[0]!))).toBe(0)
    expect(diff(plain, crowned, head(spots[2]!))).toBe(0)
    // nothing changes from the helmet's brim down: the face, the kit, the legs
    expect(diff(plain, crowned, { x0: 0, x1: BANNER_W - 1, y0: BANNER_HEAD_TOP + 3, y1: BANNER_H - 1 })).toBe(0)
    // on the helmet, a pixel into it
    const stand = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'down', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 } as const
    expect(crownFoot(stand)).toBe(BANNER_HEAD_TOP + 1)
  })

  it('hangs the bunting under the beam behind the riders, fluttering slowly, and still under Reduce Motion', () => {
    const plain = drawCrewBanner([look], 0, [], false, false, STILL)
    const strung = drawCrewBanner([look], 0, [], false, false, { ...STILL, upgrades: ['crew-banner'], colour: '#3d9b4f' })
    const under = { x0: 20, x1: BANNER_W - 22, y0: BEAM_BOX.y + BEAM_BOX.h + 2, y1: BEAM_BOX.y + BEAM_BOX.h + 12 }
    expect(diff(plain, strung, under)).toBeGreaterThan(100)
    // never over the beam where the name goes
    expect(diff(plain, strung, { x0: BEAM_BOX.x, x1: BEAM_BOX.x + BEAM_BOX.w - 1, y0: BEAM_BOX.y, y1: BEAM_BOX.y + BEAM_BOX.h - 1 })).toBe(0)
    // behind the riders: the rider's own pixels are the same with it as without
    const x = bannerSpots(1)[0]!
    expect(diff(plain, strung, { x0: x - 6, x1: x + 6, y0: BANNER_HEAD_TOP + 3, y1: BANNER_G })).toBe(0)
    const a = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-banner'], t: 0.0001 })
    const b = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-banner'], t: 1400 })
    expect(diff(a, b, under)).toBeGreaterThan(0)
    const s1 = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-banner'], t: 300, still: true })
    const s2 = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-banner'], t: 1700, still: true })
    expect(diff(s1, s2, under)).toBe(0)
  })

  it('stands the crew’s boar by the left post, clear of the first rider, snorting now and then (never under Reduce Motion)', () => {
    const spots = bannerSpots(12)
    const looks = spots.map(() => look)
    const plain = drawCrewBanner(looks, 0, [], false, false, STILL)
    const boar = drawCrewBanner(looks, 0, [], false, false, { ...STILL, upgrades: ['crew-boar'] })
    expect(diff(plain, boar, { x0: 0, x1: 34, y0: BANNER_G - 24, y1: BANNER_G })).toBeGreaterThan(150)
    // nothing about the riders changes
    expect(diff(plain, boar, { x0: 36, x1: BANNER_W - 1, y0: 0, y1: BANNER_H - 1 })).toBe(0)
    const quiet = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-boar'], t: 3000 })
    const snort = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-boar'], t: 7000 * 4 + 450 })
    expect(diff(quiet, snort, { x0: 30, x1: 40, y0: BANNER_G - 14, y1: BANNER_G - 6 })).toBeGreaterThan(0)
    const still = drawCrewBanner([look], 0, [], false, false, { upgrades: ['crew-boar'], t: 7000 * 4 + 450, still: true })
    expect(diff(quiet, still, { x0: 0, x1: 40, y0: 0, y1: BANNER_H - 1 })).toBe(0)
  })

  it('puts the crew’s sash across everyone’s kit, never their face', () => {
    const x = bannerSpots(1)[0]!
    const plain = drawCrewBanner([look], 0, [], false, false, STILL)
    const sash = drawCrewBanner([look], 0, [], false, false, { ...STILL, upgrades: ['crew-jersey'], colour: '#e8862a' })
    expect(diff(plain, sash, { x0: x - 12, x1: x + 12, y0: BANNER_G - 46, y1: BANNER_G - 26 })).toBeGreaterThan(20)
    expect(diff(plain, sash, { x0: 0, x1: BANNER_W - 1, y0: 0, y1: BANNER_G - 47 })).toBe(0)
    expect([...sash.px].some((c) => c === hex('#e8862a') >>> 0)).toBe(true)
  })

  it('gives every crew a colour from its id, none pink and none the rider’s own blue, and keeps the crown gold', () => {
    expect(crewColour('crew-1')).toBe(crewColour('crew-1'))
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map(crewColour)).size).toBeGreaterThan(2)
    for (const c of [...CREW_COLOURS, ...Object.values(CROWN_COLOURS)]) {
      expect(pinkJersey(hex(c)), c).toBe(false)
      expect(riderBlue(hex(c)), c).toBe(false)
    }
  })
})

describe('the crew-mates’ pets on the banner', () => {
  const plain = resolveLook({}, '#3d7fc4')
  const withPet = (pet: string, fed = 0, hat = fed > 0) => withPetFed(withPetHat(resolveLook({ pet }, '#3d7fc4'), hat ? 'top' : null), fed)
  const changed = (a: { px: Uint32Array }, b: { px: Uint32Array }) => {
    const out: number[] = []
    for (let i = 0; i < a.px.length; i++) if (a.px[i] !== b.px[i]) out.push(i)
    return out
  }

  it('play behind the crew: every pixel of every rider is as it would be with no pets at all', () => {
    const looks = [withPet('pet.dog', 50), withPet('pet.goose', 20), withPet('pet.dragon', 50), withPet('pet.ducks')]
    const spots = bannerSpots(looks.length)
    for (const t of [0, 9_400, 21_000]) {
      const pets = drawCrewBanner(looks, 0, [], false, false, { t })
      const none = drawCrewBanner(looks, 0, [], false, false, { t, pets: false })
      expect(changed(pets, none).length).toBeGreaterThan(0)
      looks.forEach((l, i) => {
        const { body, arms } = drawFigureLayers(l, { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'down', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }, BANNER_G)
        body.paste(arms)
        for (let y = 0; y < BANNER_H; y++)
          for (let x = 0; x < body.w; x++) {
            const X = x + spots[i]! - 80
            if (X < 0 || X >= BANNER_W || !alpha(body.get(x, y))) continue
            expect(pets.get(X, y)).toBe(none.get(X, y))
          }
      })
    }
  }, 30_000)

  it('stay under the beam, a full one’s crown and hat too, as they run and do their tricks', () => {
    // the goose gang's other two are drawn before the lead goose, and the ducks' ducklings after their mother
    for (const [looks, step] of [
      [[withPet('pet.dog', 50), withPet('pet.dragon', 50), withPet('pet.ghost', 50), withPet('pet.goose', 50)], 1_300],
      [[withPet('pet.geese', 50), withPet('pet.ducks', 50), withPet('pet.geese', 25), withPet('pet.elder', 50)], 1_300],
      // the gang just short of full, with no crown or hat over the two behind, a frame every quarter second
      [[withPet('pet.geese', 46, false), withPet('pet.geese', 47, false), withPet('pet.geese', 48, false), withPet('pet.geese', 49, false)], 250],
    ] as const)
      // every lap and stop of a 28 s round, the flyers' slower 36 s one too
      for (let t = 0; t < 36_000; t += step) {
        const pets = drawCrewBanner(looks, 0, [], true, false, { t })
        const none = drawCrewBanner(looks, 0, [], true, false, { t, pets: false })
        for (const i of changed(pets, none)) expect(Math.floor(i / BANNER_W)).toBeGreaterThan(BEAM_BOX.y + BEAM_BOX.h)
      }
  }, 30_000)

  it('hold still under Reduce Motion', () => {
    const looks = [withPet('pet.dog', 10), withPet('pet.drone'), plain]
    const a = drawCrewBanner(looks, 0, [], false, false, { t: 1_000, still: true })
    const b = drawCrewBanner(looks, 0, [], false, false, { t: 17_000, still: true })
    expect(a.px.join()).toBe(b.px.join())
    expect(changed(a, drawCrewBanner(looks, 0, [], false, false, { still: true, pets: false })).length).toBeGreaterThan(0)
  })

  it('leave the banner as it was for a crew with no pets', () => {
    expect(drawCrewBanner([plain, plain], 0, [], false, false, { t: 5_000 }).px.join()).toBe(drawCrewBanner([plain, plain], 0, [], false, false, { t: 5_000, pets: false }).px.join())
  })
})
