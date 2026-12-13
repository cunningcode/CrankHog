import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { ChaseTrack, GAP_START_M, type BoarTag } from '@core/hogbucks/boars'
import { momentMs, phaseAt, PHASES, type Moment, type MomentKind } from '@core/hogbucks/moments'
import { hex } from '@core/pixel-road/color'
import { pinkJersey } from '@core/pixel-road/colour-rules'
import { BoarProps, SHAKE_M } from './boars-3d'
import { Moments3D } from './moments-3d'
import type { MomentsFrame, Road } from './moments-kit'

// A 2D context that takes any drawing (happy-dom has none), for the name tags' painted texture.
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const T0 = 1_000_000
const GARY: BoarTag = { size: 'wild', name: 'Gary' }
const HERD: BoarTag[] = [
  { size: 'wild', name: 'Doug' },
  { size: 'piglet', name: 'Kevin' },
  { size: 'razorback', name: 'Spike' },
  { size: 'hogfather', name: 'Don Snortleone' },
]
/** A track holding the boar this far back the whole time. */
const track = (gapM: number): ChaseTrack => {
  const t = new ChaseTrack(0)
  for (let k = 0; k < 16; k++) t.push(T0 - 10_000 + k * 20_000, gapM)
  return t
}
const m = (kind: MomentKind, more: Partial<Moment> = {}): Moment => ({ id: `${kind}-${T0}`, kind, from: 'dana', at: T0, ...more })
const frame = (list: Moment[], now: number, more: Partial<MomentsFrame> = {}): MomentsFrame => ({ list, now, dt: 1 / 30, still: false, speedMps: 8, rider: null, coach: null, ...more })
const road = (): Road => ({ follow: new THREE.Group(), world: new THREE.Group(), front: () => 0.6 })

const CASES: { label: string; mo: Moment }[] = [
  { label: 'a piglet', mo: m('piglet', { boar: { size: 'piglet', name: 'Kevin' }, track: track(12) }) },
  { label: 'the wild boar', mo: m('wildboar', { boar: GARY, track: track(12) }) },
  { label: 'a razorback', mo: m('razorback', { boar: { size: 'razorback', name: 'Spike' }, track: track(12) }) },
  { label: 'the Hogfather', mo: m('hogfather', { boar: { size: 'hogfather', name: 'Sir Oinksalot' }, track: track(12) }) },
  { label: 'a stampede', mo: m('stampede', { herd: HERD, boar: HERD[0], track: track(12) }) },
  { label: 'a bigger sibling', mo: m('wildboar', { boar: { size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' }, track: track(12) }) },
  { label: 'a nameless boar', mo: m('razorback') },
  { label: 'an escape', mo: m('escaped', { boar: GARY, track: track(10) }) },
  { label: 'a stampede’s escape', mo: m('escaped', { herd: HERD, boar: HERD[0], track: track(10) }) },
  { label: 'a catch', mo: m('caught', { boar: { size: 'hogfather', name: 'Big Daddy Tusk' }, track: track(0) }) },
  { label: 'a bacon decoy', mo: m('decoy', { boar: GARY }) },
]

/** The times to look at a moment: a little into each phase, the middle of it, and near its end. */
const through = (kind: MomentKind): number[] => {
  const out: number[] = []
  let at = 0
  for (const [, ms] of PHASES[kind]) {
    out.push(at + Math.min(50, ms / 4), at + ms / 2, at + ms * 0.95)
    at += ms
  }
  return out
}

/** The boars under the follow group: a root, its tilt, its skeleton. */
const boarsIn = (g: THREE.Object3D): THREE.Object3D[] =>
  g.children.filter((o) => o.visible && o instanceof THREE.Group && o.children[0] instanceof THREE.Group && o.children[0].children[0] instanceof THREE.Group)
/** The box round every visible mesh's points under `o`, in the follow group's frame (the points, so a turned body's box is its own). */
const boxOf = (root: THREE.Object3D, o: THREE.Object3D): THREE.Box3 => {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3()
  const q = new THREE.Vector3()
  o.traverseVisible((x) => {
    if (!(x instanceof THREE.Mesh)) return
    const pos = x.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) box.expandByPoint(q.fromBufferAttribute(pos, i).applyMatrix4(x.matrixWorld))
  })
  return box
}
const tagOf = (g: THREE.Object3D): THREE.Mesh | undefined =>
  g.children.find((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry && (o.material as THREE.MeshBasicMaterial).map !== null)
const shown = (g: THREE.Object3D): number => {
  let n = 0
  g.traverseVisible((o) => {
    if (o !== g && (o instanceof THREE.Mesh || o instanceof THREE.Points)) n++
  })
  return n
}
/** Everything visible, with where it is and how it's turned, for comparing two frames. */
const picture = (r: Road): string[] => {
  const out: string[] = []
  for (const g of [r.follow, r.world]) {
    g.updateMatrixWorld(true)
    g.traverseVisible((o) => {
      if (o === g || !(o instanceof THREE.Mesh || o instanceof THREE.Points)) return
      const e = o.matrixWorld.elements.map((x) => x.toFixed(4)).join(',')
      const extra = o instanceof THREE.Points ? Array.from((o.geometry.getAttribute('pcolor') as THREE.BufferAttribute).array as Float32Array).map((x) => x.toFixed(3)).join(',') : ''
      out.push(`${o.type}:${e}:${extra}`)
    })
  }
  return out.sort()
}
/** Drives one moment's prop to `now`. */
const at = (props: BoarProps, r: Road, mo: Moment, now: number, more: Partial<MomentsFrame> = {}, prop = { p: null as ReturnType<BoarProps['make']> }) => {
  prop.p ??= props.make(mo)
  const ph = phaseAt(mo, now)
  if (ph) prop.p!.update(ph, frame([mo], now, more), mo)
  return prop
}

describe('the boar chases in 3D', () => {
  for (const { label, mo } of CASES) {
    it(`plays ${label} through every beat, then frees everything`, () => {
      for (const still of [false, true]) {
        const r = road()
        const props = new BoarProps(r)
        const prop = { p: props.make(mo) }
        expect(prop.p).not.toBeNull()
        let seen = 0
        // every frame for the moving picture (the footfalls, the burst), the beats' still pictures held
        const step = still ? 250 : 33
        for (let e = 0; e < momentMs(mo.kind); e += step) {
          at(props, r, mo, T0 + e, { still }, prop)
          seen = Math.max(seen, shown(r.follow) + shown(r.world))
        }
        for (const e of through(mo.kind)) at(props, r, mo, T0 + e, { still }, prop)
        expect(seen, label).toBeGreaterThan(3)
        prop.p!.dispose()
        props.dispose()
        expect(r.follow.children.length + r.world.children.length).toBe(0)
      }
    })
  }

  it('runs behind the rider in their lane, nearer at a smaller share of the gap', () => {
    const zAt = (gapM: number): THREE.Box3 => {
      const r = road()
      const props = new BoarProps(r)
      const mo = m('wildboar', { boar: GARY, track: track(gapM) })
      const prop = at(props, r, mo, T0 + 10_000)
      const boars = boarsIn(r.follow)
      expect(boars.length).toBe(1)
      const box = boxOf(r.follow, boars[0]!)
      prop.p!.dispose()
      return box
    }
    const far = zAt(GAP_START_M * 0.8)
    const near = zAt(GAP_START_M * 0.1)
    // behind the back wheel (its back edge is about 0.84 m behind the bike's middle), in the rider's lane: straight
    // behind when far, and off their back right quarter (−x) when close, so the camera behind still sees the rider
    for (const b of [far, near]) expect(b.max.z).toBeLessThan(-0.84)
    expect(Math.abs((far.min.x + far.max.x) / 2)).toBeLessThan(0.15)
    expect((near.min.x + near.max.x) / 2).toBeLessThan(-0.25)
    expect((near.min.x + near.max.x) / 2).toBeGreaterThan(-0.8)
    expect(near.max.z).toBeGreaterThan(far.max.z + 1)
    // the start's gap is still on the road the chase camera sees
    expect(zAt(GAP_START_M).max.z).toBeGreaterThan(-4)
  })

  it('staggers a stampede back and across the lane, and brings a sibling’s smaller boar along behind', () => {
    const r = road()
    const props = new BoarProps(r)
    const p = at(props, r, m('stampede', { herd: HERD, track: track(15) }), T0 + 8_000)
    const boars = boarsIn(r.follow)
    expect(boars.length).toBe(4)
    const z = boars.map((b) => b.position.z)
    for (let i = 1; i < z.length; i++) expect(z[i]!).toBeLessThan(z[i - 1]!)
    expect(new Set(boars.map((b) => b.position.x.toFixed(2))).size).toBeGreaterThan(2)
    // the Hogfather twice the wild boar's size or near it, the piglet well under it
    expect(boars[3]!.scale.x / boars[0]!.scale.x).toBeGreaterThan(1.6)
    expect(boars[1]!.scale.x / boars[0]!.scale.x).toBeLessThan(0.75)
    p.p!.dispose()
    const r2 = road()
    const props2 = new BoarProps(r2)
    const p2 = at(props2, r2, m('wildboar', { boar: { size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' }, track: track(15) }), T0 + 8_000)
    const pair = boarsIn(r2.follow)
    expect(pair.length).toBe(2)
    expect(pair[0]!.scale.x).toBeGreaterThan(pair[1]!.scale.x)
    expect(pair[1]!.position.z).toBeLessThan(pair[0]!.position.z)
    p2.p!.dispose()
  })

  it('stands each boar on the road in every pose, never under it or floating', () => {
    const lowest = (mo: Moment, e: number, still = false): number => {
      const r = road()
      const props = new BoarProps(r)
      const prop = { p: props.make(mo) }
      // a few frames in, so a gallop's going has eased in
      for (let k = 12; k >= 0; k--) at(props, r, mo, T0 + e - k * 33, { still }, prop)
      let min = Infinity
      for (const b of boarsIn(r.follow)) min = Math.min(min, boxOf(r.follow, b).min.y)
      prop.p!.dispose()
      return min
    }
    const rows: [string, number][] = []
    for (const size of ['piglet', 'wild', 'razorback', 'hogfather'] as const) {
      const boar: BoarTag = { size, name: 'Pat' }
      rows.push([`${size} gallop`, lowest(m('wildboar', { boar, track: track(12) }), 10_000)])
      rows.push([`${size} gallop held`, lowest(m('wildboar', { boar, track: track(12) }), 10_000, true)])
      rows.push([`${size} lunge`, lowest(m('wildboar', { boar, track: track(1) }), 10_000)])
      rows.push([`${size} skid`, lowest(m('escaped', { boar, track: track(10) }), 400)])
      rows.push([`${size} sit`, lowest(m('escaped', { boar, track: track(10) }), 1_800)])
      rows.push([`${size} on its back`, lowest(m('escaped', { boar, track: track(10) }), 3_800)])
      rows.push([`${size} on its back held`, lowest(m('escaped', { boar, track: track(10) }), 3_800, true)])
      rows.push([`${size} butt`, lowest(m('caught', { boar, track: track(0) }), 550)])
      rows.push([`${size} trot`, lowest(m('caught', { boar, track: track(0) }), 3_000)])
    }
    for (const [what, y] of rows) {
      expect(y, what).toBeGreaterThan(-0.04)
      expect(y, what).toBeLessThan(0.05)
    }
  })

  it('slides the name tag aside as the boar closes on the back wheel, and hangs it over the boar further back', () => {
    const tagX = (gapM: number): number => {
      const r = road()
      const props = new BoarProps(r)
      const p = at(props, r, m('wildboar', { boar: GARY, track: track(gapM) }), T0 + 10_000)
      const tag = tagOf(r.follow)!
      expect(tag.visible).toBe(true)
      const x = tag.position.x
      p.p!.dispose()
      return x
    }
    expect(Math.abs(tagX(GAP_START_M * 0.9))).toBeLessThan(0.05)
    expect(tagX(GAP_START_M * 0.03)).toBeLessThan(-0.5)
  })

  it('keeps every boar brown, dark brown or grey, and the rasher crisp: only Sir Loin is pink', () => {
    let n = 0
    for (const { mo } of CASES) {
      const r = road()
      const props = new BoarProps(r)
      const prop = { p: props.make(mo) }
      for (const e of through(mo.kind)) {
        at(props, r, mo, T0 + e, {}, prop)
        for (const g of [r.follow, r.world])
          g.traverse((o) => {
            if (!(o instanceof THREE.Mesh)) return
            for (const mm of Array.isArray(o.material) ? o.material : [o.material]) {
              for (const c of [(mm as THREE.MeshStandardMaterial).color, (mm as THREE.MeshStandardMaterial).emissive]) {
                if (!c) continue
                n++
                expect(pinkJersey(hex(`#${c.getHexString()}`)), `#${c.getHexString()}`).toBe(false)
              }
            }
          })
      }
      prop.p!.dispose()
    }
    expect(n).toBeGreaterThan(200)
  })

  it('holds each beat still under Reduce Motion', () => {
    for (const { label, mo } of CASES) {
      const r = road()
      const props = new BoarProps(r)
      const prop = { p: props.make(mo) }
      let begun = 0
      for (const [phase, ms] of PHASES[mo.kind]) {
        // (a chase's warning is two pictures: the hedge with its eyes, then the boar out of it)
        const spans = phase === 'warn' ? [[0.1, 0.6], [0.8, 0.95]] : [[0.3, 0.6]]
        for (const [a, b] of spans) {
          at(props, r, mo, T0 + begun + ms * a!, { still: true }, prop)
          const one = picture(r)
          at(props, r, mo, T0 + begun + ms * b!, { still: true, dt: 0.5, speedMps: 3 }, prop)
          expect(picture(r), `${label} ${phase}`).toEqual(one)
        }
        begun += ms
      }
      prop.p!.dispose()
    }
  })

  it('steps a chasing boar’s place at most once a second under Reduce Motion', () => {
    const t = new ChaseTrack(0)
    for (let k = 0; k < 16; k++) t.push(T0 + 3_000 + k * 1_000, 20 - k)
    const r = road()
    const props = new BoarProps(r)
    const mo = m('wildboar', { boar: GARY, track: t })
    const prop = { p: props.make(mo) }
    const zs: number[] = []
    for (let e = 5_000; e < 9_000; e += 100) {
      at(props, r, mo, T0 + e, { still: true }, prop)
      zs.push(boarsIn(r.follow)[0]!.position.z)
    }
    let changes = 0
    for (let i = 1; i < zs.length; i++) if (zs[i] !== zs[i - 1]) changes++
    expect(changes).toBeGreaterThan(0)
    expect(changes).toBeLessThanOrEqual(4)
    prop.p!.dispose()
  })
})

describe('the Hogfather’s ground shake', () => {
  const scan = (mo: Moment, still: boolean): number[] => {
    const fx = new Moments3D()
    const out: number[] = []
    for (let e = 3_000; e < 9_000; e += 10) {
      fx.update(frame([mo], T0 + e, { still }))
      out.push(fx.shake)
    }
    fx.dispose()
    return out
  }

  it('jolts the ground a little on every other stride, about once a second', () => {
    const s = scan(m('hogfather', { boar: { size: 'hogfather', name: 'Sir Oinksalot' }, track: track(12) }), false)
    expect(Math.max(...s)).toBe(SHAKE_M)
    expect(SHAKE_M).toBeLessThanOrEqual(0.03)
    const starts: number[] = []
    for (let i = 1; i < s.length; i++) if (s[i]! > 0 && s[i - 1] === 0) starts.push(i * 10)
    expect(starts.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(900)
  })

  it('is still under Reduce Motion, and none for any other boar', () => {
    expect(Math.max(...scan(m('hogfather', { boar: { size: 'hogfather', name: 'Sir Oinksalot' }, track: track(12) }), true))).toBe(0)
    for (const kind of ['piglet', 'wildboar', 'razorback', 'stampede'] as const) expect(Math.max(...scan(m(kind, { herd: kind === 'stampede' ? HERD : undefined, track: track(12) }), false)), kind).toBe(0)
  })

  it('plays through Moments3D and leaves nothing behind when it’s over', () => {
    const fx = new Moments3D()
    fx.update(frame([], T0))
    const bare = fx.follow.children.length + fx.world.children.length
    for (const { mo } of CASES) {
      for (const e of through(mo.kind)) fx.update(frame([mo], T0 + e))
      expect(fx.follow.children.length + fx.world.children.length).toBeGreaterThan(bare)
      fx.update(frame([mo], T0 + momentMs(mo.kind) + 10))
      expect(fx.follow.children.length + fx.world.children.length).toBe(bare)
    }
    fx.dispose()
    expect(fx.follow.children.length + fx.world.children.length).toBe(0)
  })
})
