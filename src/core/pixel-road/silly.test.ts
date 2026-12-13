import { describe, expect, it } from 'vitest'
import { resolveLook } from '../wardrobe'
import { BOARD_CHANCE, boardCentreM, boardsInView, friendFor, keptOf, LIMELIGHT, type BillboardContext } from './billboards'
import { createWorld } from './biomes'
import { hslOf } from './colour-rules'
import { renderFrame, type SceneInput } from './frame'
import { ART_H } from './layout'
import { hash } from './noise'
import { Raster } from './raster'
import { PX_PER_M } from './road'
import { bronzeFor, bronzeOf, friendBoardPicture, type SceneSilly } from './silly'
import { hogBoardAt } from './smoker'
import { SpriteCache } from './sprites'
import { CLEAR } from './weather'

const seed = 4242
const world = createWorld(seed)
const artW = 320
const riderX = 200
const look = resolveLook({ jersey: 'jersey.hoops', bike: 'bike.gold' }, '#1e59cd')
const friend = resolveLook({ jersey: 'jersey.hivis' }, '#1e59cd')
const scene = (over: Partial<SceneInput> = {}): SceneInput => ({
  world,
  artW,
  riderX,
  cameraM: 900,
  animS: 5,
  weather: CLEAR,
  night: 0,
  cast: [{ kind: 'rider', x: riderX, crankRad: 0.3, wheelM: 900, standing: false }],
  boards: null,
  ...over,
})
const draw = (s: SceneInput) => {
  const r = new Raster(s.artW, ART_H)
  const shown = renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return { r, shown }
}
const silly = (o: Partial<SceneSilly> = {}): SceneSilly => ({ stars: [], statues: [], signs: [], boards: [], ...o })
const pink = (c: number) => {
  const { h, s, l } = hslOf(c)
  return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
}

describe('the silly shelf on the Pixel Road', () => {
  it('draws nothing at all when there’s none', () => {
    const plain = draw(scene()).r.px.join()
    expect(draw(scene({ silly: null })).r.px.join()).toBe(plain)
    expect(draw(scene({ silly: silly() })).r.px.join()).toBe(plain)
  })

  it('puts named stars in the night sky only', () => {
    const stars = silly({ stars: [{ x: 0.3, y: 0.4, name: 'ANNIE' }] })
    expect(draw(scene({ night: 1, silly: stars })).r.px.join()).not.toBe(draw(scene({ night: 1 })).r.px.join())
    expect(draw(scene({ night: 0, silly: stars })).r.px.join()).toBe(draw(scene({ night: 0 })).r.px.join())
  })

  it('stands a statue and a named climb’s sign by the road where they are, behind the riders', () => {
    const at = 900 + 30 / PX_PER_M
    const withThem = draw(scene({ silly: silly({ statues: [{ m: at, look, name: 'ANN' }], signs: [{ m: at - 40 / PX_PER_M, name: 'MONT ANN' }] }) }))
    const plain = draw(scene())
    expect(withThem.r.px.join()).not.toBe(plain.r.px.join())
    // the rider is drawn over it, never under: everything inside the rider's box is the rider's own
    const box = plain.shown.cast[0]!
    const empty = draw(scene({ cast: [] })).r.px
    for (let y = Math.ceil(box.y); y < box.y + box.h; y++)
      for (let x = Math.ceil(box.x); x < box.x + box.w; x++) {
        const p = plain.r.px[y * artW + x]!
        const q = withThem.r.px[y * artW + x]!
        // where the rider's sprite is
        if (p !== empty[y * artW + x]) expect(q, `${x},${y}`).toBe(p)
      }
    // far off the screen, nothing
    expect(draw(scene({ silly: silly({ statues: [{ m: 5000, look, name: 'ANN' }] }) })).r.px.join()).toBe(plain.r.px.join())
  })

  it('casts the statue in bronze, from the rider’s own sprite', () => {
    const sprite = new SpriteCache().get({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look })
    const b = bronzeOf(sprite)
    expect([b.w, b.h, b.ox, b.oy]).toEqual([sprite.w, sprite.h, sprite.ox, sprite.oy])
    // every pixel on the bronze ramp, whatever colour it was
    const ramp = new Set(Array.from({ length: 256 }, (_, v) => bronzeFor((v * 0x10101) | 0xff000000) >>> 0))
    expect(ramp.size).toBe(5)
    let cast = 0
    for (const p of b.px)
      if (p >>> 24) {
        expect(ramp.has(p >>> 0), p.toString(16)).toBe(true)
        expect(pink(p)).toBe(false)
        cast++
      }
    expect(cast).toBeGreaterThan(50)
  })
})

describe('friends’ boards in the tree line', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `board-${i}`)
  const ctx = (friends: readonly string[], keep?: BillboardContext['keep']): BillboardContext => ({ set: 'all', onTheClock: false, friends, ...(keep ? { keep } : {}) })

  it('stand only where a board stands anyway, about every other one, taking turns', () => {
    let theirs = 0
    let stands = 0
    for (let n = 0; n < 400; n++) {
      const f = friendFor(seed % 100000, n, { friends: ids(3) })
      if (hash(n, (seed % 100000) + 501) < BOARD_CHANCE) stands++
      else expect(f).toBeNull()
      if (f !== null) {
        theirs++
        expect(f).toBeGreaterThanOrEqual(0)
        expect(f).toBeLessThan(3)
      }
    }
    expect(theirs / stands).toBeGreaterThan(0.35)
    expect(theirs / stands).toBeLessThan(0.65)
    expect(friendFor(seed, 5, { friends: [] })).toBeNull()
  })

  it('show the friend’s board, which a click never smokes, and keep it while it’s on screen', () => {
    // a stretch with a friend's board, and the camera that centres it
    const s = seed % 100000
    let n = 0
    while (friendFor(s, n, { friends: ids(1) }) === null) n++
    const cameraM = (boardCentreM(s, n) * PX_PER_M * 0.55 - artW / 2) / (PX_PER_M * 0.55) + riderX / PX_PER_M
    const inView = boardsInView(world, artW, riderX, cameraM, 0, ctx(['b1']))
    const b = inView.find((x) => x.n === n)!
    expect(b.friend).toBe(0)
    expect(keptOf(b)).toBe('friend:b1')
    expect(hogBoardAt(inView, b.rect.x + 4, b.rect.y + 4)).toBeNull()
    // a board of the road's own already on screen there stays what it is when friends' boards arrive
    const kept = boardsInView(world, artW, riderX, cameraM, 0, ctx(['b1'], new Map([[n, LIMELIGHT[1]!]]))).find((x) => x.n === n)!
    expect(kept.friend).toBeUndefined()
    expect(kept.id).toBe(LIMELIGHT[1])
    // and a friend's kept stays that friend's, whoever's turn the stretch is when the list is read again mid-ride
    const again = boardsInView(world, artW, riderX, cameraM, 0, ctx(['b0', 'b1', 'b2'], new Map([[n, 'friend:b1']]))).find((x) => x.n === n)!
    expect([again.friend, again.friendId]).toEqual([1, 'b1'])
    // until it comes down: then the road's own board stands there
    const gone = boardsInView(world, artW, riderX, cameraM, 0, ctx(['b0'], new Map([[n, 'friend:b1']]))).find((x) => x.n === n)
    expect(gone?.friend).toBeUndefined()
    // drawn with their rider and words
    const board = silly({ boards: [{ id: 'b1', key: 'b1', look: friend, lines: ['PEDAL FASTER'], name: 'ANN' }] })
    const theirs = draw(scene({ cameraM, billboards: ctx(['b1']), silly: board, cast: [] })).r.px.join()
    expect(theirs).not.toBe(draw(scene({ cameraM, billboards: ctx([]), silly: board, cast: [] })).r.px.join())
  })

  it('draws a friend’s board once and keeps it, with no pink', () => {
    const sprite = new SpriteCache().get({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look: friend })
    const a = friendBoardPicture('k1', sprite, ['HELLO'], 'ANN')
    expect(friendBoardPicture('k1', sprite, ['HELLO'], 'ANN')).toBe(a)
    // no name says who it's from without one
    expect(friendBoardPicture('k2', sprite, ['HELLO'], '').px.join()).not.toBe(a.px.join())
    for (const p of a.px) if (p >>> 24) expect(pink(p), p.toString(16)).toBe(false)
  })
})
