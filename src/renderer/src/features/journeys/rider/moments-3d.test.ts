import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { FLASH_MS, momentMs, PHASES, WARN_MS, type Moment, type MomentKind } from '@core/hogbucks/moments'
import { Moments3D, type MomentsFrame } from './moments-3d'

// A 2D context that takes any drawing (happy-dom has none), for the fog's painted texture.
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const T0 = 1_000_000
const m = (kind: MomentKind, at = T0, more: Partial<Moment> = {}): Moment => ({ id: `${kind}-${at}`, kind, from: 'dana', at, ...more })
const frame = (list: Moment[], now: number, more: Partial<MomentsFrame> = {}): MomentsFrame => ({ list, now, dt: 1 / 30, still: false, speedMps: 8, rider: null, coach: null, ...more })
/** Everything visible under a group, counted. */
const shown = (g: THREE.Object3D): number => {
  let n = 0
  g.traverseVisible((o) => {
    if (o !== g && (o instanceof THREE.Mesh || o instanceof THREE.Points)) n++
  })
  return n
}

describe('the watch moments in 3D', () => {
  it('fishtails the bike only while the peel is under the wheel, and never under Reduce Motion', () => {
    const fx = new Moments3D()
    const peel = m('banana')
    fx.update(frame([peel], T0 + 500))
    expect(fx.fish.yaw).toBe(0)
    // a little into the slip (drop 1 s, roll 0.6 s)
    fx.update(frame([peel], T0 + 1_700))
    expect(Math.abs(fx.fish.yaw)).toBeGreaterThan(0.01)
    fx.update(frame([peel], T0 + 1_700, { still: true }))
    expect(fx.fish.yaw).toBe(0)
    fx.dispose()
  })

  it('drops a peel where the sky aims, just ahead of the front wheel and nearer when slower', () => {
    const fx = new Moments3D()
    fx.update(frame([m('banana')], T0 + 200, { speedMps: 8 }))
    const fast = fx.aheadZ
    fx.update(frame([m('banana')], T0 + 200, { speedMps: 1 }))
    expect(fx.aheadZ).toBeLessThan(fast)
    expect(fx.aheadZ).toBeGreaterThan(0.6)
    fx.dispose()
  })

  it('rolls fog in and out, standing its banks across the road only while it lasts', () => {
    const fx = new Moments3D()
    const eye = new THREE.Vector3(0, 3, -6)
    const fog = m('fog')
    fx.update(frame([fog], T0 + 1_000))
    fx.faceCamera(eye)
    expect(fx.fog).toBeCloseTo(0.5, 1)
    expect(shown(fx.world)).toBeGreaterThan(3)
    fx.update(frame([fog], T0 + 30_000))
    expect(fx.fog).toBe(1)
    // Reduce Motion: in whole at once, no rolling
    fx.update(frame([fog], T0 + 500, { still: true }))
    expect(fx.fog).toBe(1)
    fx.update(frame([], T0 + 61_000))
    fx.faceCamera(eye)
    expect(fx.fog).toBe(0)
    expect(shown(fx.world)).toBe(0)
    fx.dispose()
  })

  it('makes each moment’s props once, and frees them when it’s over', () => {
    const fx = new Moments3D()
    const cow = m('cowbell')
    const disco = m('disco')
    fx.update(frame([cow, disco], T0 + 1_000))
    const during = fx.follow.children.length
    fx.update(frame([cow, disco], T0 + 1_100))
    expect(fx.follow.children.length).toBe(during)
    // the cowbell's 2.2 s are over; the disco plays on
    fx.update(frame([cow, disco], T0 + 3_000))
    expect(fx.follow.children.length).toBeLessThan(during)
    fx.update(frame([], T0 + 70_000))
    expect(shown(fx.follow)).toBe(0)
    fx.dispose()
  })

  it('holds the disco’s spots still and in one colour each under Reduce Motion', () => {
    const fx = new Moments3D()
    const disco = m('disco')
    const spots = () => fx.follow.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).blending === THREE.AdditiveBlending && o.renderOrder === 3 && o.visible)
    fx.update(frame([disco], T0 + 5_000, { still: true }))
    const where = spots().map((s) => s.position.clone())
    const colour = spots().map((s) => (s.material as THREE.MeshBasicMaterial).color.getHex())
    expect(where.length).toBe(14)
    fx.update(frame([disco], T0 + 9_000, { still: true }))
    expect(spots().map((s) => s.position)).toEqual(where)
    expect(spots().map((s) => (s.material as THREE.MeshBasicMaterial).color.getHex())).toEqual(colour)
    fx.dispose()
  })
})

/** Everything visible under the moments' groups, with where it is and how it's turned, for comparing two frames. */
const picture = (fx: Moments3D): string[] => {
  const out: string[] = []
  for (const g of [fx.follow, fx.world])
    g.traverseVisible((o) => {
      if (o === g || !(o instanceof THREE.Mesh || o instanceof THREE.Points)) return
      const p = o.getWorldPosition(new THREE.Vector3())
      const q = o.getWorldQuaternion(new THREE.Quaternion())
      const extra = o instanceof THREE.Points ? Array.from((o.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array).map((x) => x.toFixed(3)).join(',') : ''
      out.push(`${o.type}:${p.toArray().map((x) => x.toFixed(3))}:${q.toArray().map((x) => x.toFixed(3))}:${o.scale.toArray().map((x) => x.toFixed(3))}:${extra}`)
    })
  return out.sort()
}
/** The strike's light. */
const flashLight = (fx: Moments3D): THREE.PointLight => {
  let l: THREE.PointLight | null = null
  fx.follow.traverse((o) => {
    if (o instanceof THREE.PointLight) l = o
  })
  return l!
}
/** The times to look at a moment: a little into each phase, and the middle of it. */
const through = (kind: MomentKind): number[] => {
  const out: number[] = []
  let at = 0
  for (const [, ms] of PHASES[kind]) {
    out.push(at + Math.min(50, ms / 4), at + ms / 2)
    at += ms
  }
  return out
}

const DARES: { kind: MomentKind; more?: Partial<Moment> }[] = [
  { kind: 'bolt' },
  { kind: 'headwind' },
  { kind: 'wall' },
  { kind: 'hitch' },
  { kind: 'mosquito' },
  { kind: 'paparazzi' },
  { kind: 'tailwind' },
  { kind: 'storm', more: { crowd: ['dana', 'theo'] } },
  { kind: 'double' },
  { kind: 'rod' },
  { kind: 'umbrella' },
  { kind: 'pass', more: { dare: 'bolt' } },
  { kind: 'fail', more: { dare: 'bolt' } },
  { kind: 'pass', more: { dare: 'hitch' } },
  { kind: 'fail', more: { dare: 'mosquito' } },
  { kind: 'collector', more: { amount: 50, dare: 'bolt' } },
  { kind: 'flex', more: { from: null } },
  { kind: 'thumbs', more: { from: null } },
]

describe('the dares in 3D', () => {
  for (const { kind, more } of DARES) {
    const label = `${kind}${more?.dare ? ` (${more.dare})` : ''}`
    it(`plays ${label} through its phases, then frees everything`, () => {
      const fx = new Moments3D()
      const mo = m(kind, T0, more)
      for (const e of through(kind)) fx.update(frame([mo], T0 + e, { cadence: 90 }))
      // over: what it threw off (sparks, sweat, dust) lives out its second or two, then nothing's left
      for (let e = 0; e < 2_500; e += 33) fx.update(frame([mo], T0 + momentMs(kind) + 10 + e))
      fx.faceCamera(new THREE.Vector3(0, 3, -6))
      expect(shown(fx.follow) + shown(fx.world)).toBe(0)
      fx.dispose()
      expect(fx.follow.children.length + fx.world.children.length).toBe(0)
    })

    it(`holds ${label} still under Reduce Motion, with no flash`, () => {
      const fx = new Moments3D()
      const mo = m(kind, T0, more)
      for (const [i, [, ms]] of PHASES[kind].entries()) {
        const at = PHASES[kind].slice(0, i).reduce((a, [, x]) => a + x, 0)
        fx.update(frame([mo], T0 + at + ms * 0.3, { still: true }))
        const one = picture(fx)
        fx.update(frame([mo], T0 + at + ms * 0.6, { still: true, speedMps: 8 }))
        expect(picture(fx)).toEqual(one)
        expect(flashLight(fx).intensity).toBe(0)
      }
      fx.dispose()
    })
  }

  it('shows something on the road for each dare that has a look in 3D', () => {
    for (const { kind, more } of DARES) {
      if (kind === 'double' || kind === 'flex' || kind === 'thumbs') continue
      const fx = new Moments3D()
      const mo = m(kind, T0, more)
      const mid = through(kind)
      let seen = 0
      for (const e of mid) {
        fx.update(frame([mo], T0 + e))
        seen = Math.max(seen, shown(fx.follow) + shown(fx.world))
      }
      expect(seen, kind).toBeGreaterThan(0)
      fx.dispose()
    }
  })

  it('flashes once, small and brief, at a bolt’s strike', () => {
    const fx = new Moments3D()
    const bolt = m('bolt')
    fx.update(frame([bolt], T0 + WARN_MS - 100))
    expect(flashLight(fx).intensity).toBe(0)
    fx.update(frame([bolt], T0 + WARN_MS + 10))
    const lit = flashLight(fx)
    expect(lit.intensity).toBeGreaterThan(0)
    expect(lit.distance).toBeGreaterThan(0)
    expect(lit.distance).toBeLessThanOrEqual(6)
    // gone again within the flash, and never back in the strike or the effort
    for (let e = FLASH_MS + 1; e < PHASES.bolt[1]![1] + PHASES.bolt[2]![1]; e += 97) {
      fx.update(frame([bolt], T0 + WARN_MS + e))
      expect(flashLight(fx).intensity).toBe(0)
    }
    fx.dispose()
  })

  it('flashes once at each of the storm’s three strikes, and darkens the road while it rains', () => {
    const fx = new Moments3D()
    const storm = m('storm')
    let flashes = 0
    let was = 0
    for (let e = 0; e < momentMs('storm'); e += 20) {
      fx.update(frame([storm], T0 + e))
      const k = flashLight(fx).intensity
      if (k > 0 && was === 0) flashes++
      was = k
    }
    expect(flashes).toBe(3)
    fx.update(frame([storm], T0 + 30_000))
    expect(fx.dim).toBeGreaterThan(0.9)
    fx.update(frame([], T0 + momentMs('storm') + 10))
    expect(fx.dim).toBe(0)
    fx.dispose()
  })

  it('keeps the collector grey: only Sir Loin is pink', () => {
    const fx = new Moments3D()
    const c = m('collector', T0, { amount: 50 })
    fx.update(frame([c], T0 + 2_000))
    const hsl = { h: 0, s: 0, l: 0 }
    let n = 0
    for (const g of [fx.follow, fx.world])
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return
        for (const mm of Array.isArray(o.material) ? o.material : [o.material]) {
          const col = (mm as THREE.MeshStandardMaterial).color
          if (!col) continue
          n++
          col.getHSL(hsl)
          const pink = hsl.s > 0.25 && hsl.l > 0.45 && (hsl.h > 0.88 || hsl.h < 0.02)
          expect(pink, `#${col.getHexString()}`).toBe(false)
        }
      })
    expect(n).toBeGreaterThan(10)
    fx.dispose()
  })

  it('blows the wind into the rider’s face for a headwind and from behind for a tailwind', () => {
    const streakZ = (fx: Moments3D, list: Moment[], a: number, b: number): number => {
      const pts = () => {
        let best: THREE.Points | null = null
        fx.follow.traverse((o) => {
          if (o instanceof THREE.Points && (o.geometry.getAttribute('position') as THREE.BufferAttribute).count === 200) best = o
        })
        return Array.from(((best as unknown as THREE.Points).geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array)
      }
      fx.update(frame(list, a))
      const z0 = pts().filter((_, i) => i % 3 === 2)
      fx.update(frame(list, b))
      const z1 = pts().filter((_, i) => i % 3 === 2)
      let sum = 0
      for (let i = 0; i < z0.length; i++) if (Math.abs(z1[i]! - z0[i]!) < 5) sum += z1[i]! - z0[i]!
      return sum
    }
    const head = new Moments3D()
    expect(streakZ(head, [m('headwind')], T0 + WARN_MS + 1_000, T0 + WARN_MS + 1_033)).toBeLessThan(0)
    head.dispose()
    const tail = new Moments3D()
    expect(streakZ(tail, [m('tailwind')], T0 + 3_000, T0 + 3_033)).toBeGreaterThan(0)
    tail.dispose()
  })
})

describe('the hype train in 3D', () => {
  /** A stand-in rider: hands, saddle and a root to place things from. */
  const rider = (): MomentsFrame['rider'] => {
    const root = new THREE.Group()
    // the dares' systems read a bone or two each frame: one at head height stands in for them all
    const bone = new THREE.Bone()
    bone.position.set(0, 1.4, 0.2)
    root.add(bone)
    return { root, bone: () => bone, bikeGroup: new THREE.Group(), barPoint: new THREE.Vector3(0, 1, 0.5), saddle: new THREE.Vector3(0, 0.9, -0.1), contacts: [-0.5, 0.5], handWorld: (_s: string, out: THREE.Vector3) => out.set(0.2, 1.1, 0.4), mouthAt: (out: THREE.Vector3) => out.set(0, 1.6, 0.2), wheelCentres: [new THREE.Vector3(0, 0.35, 0.5), new THREE.Vector3(0, 0.35, -0.5)], wheelSizes: [0.35, 0.35] } as unknown as MomentsFrame['rider']
  }
  /** Every colour the train's materials use. */
  const colours = (g: THREE.Object3D): string[] => {
    const out: string[] = []
    g.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (mm?.color) out.push(mm.color.getHexString())
    })
    return out
  }
  /** Sir Loin's pink: a light, saturated rose. */
  const pink = (hex: string): boolean => {
    const c = new THREE.Color(`#${hex}`)
    const hsl = { h: 0, s: 0, l: 0 }
    c.getHSL(hsl)
    const h = hsl.h * 360
    return hsl.s > 0.25 && hsl.l > 0.55 && (h >= 300 || h <= 15)
  }

  it('waits for the sky’s run, pulls up beside the rider for the coins, and is gone when it’s over', () => {
    const fx = new Moments3D()
    const r = rider()
    const hype = m('hype', T0, { amount: 120 })
    // the sky's run: nothing of the 3D train yet
    fx.update(frame([hype], T0 + 1_000, { rider: r }))
    expect(shown(fx.follow)).toBe(0)
    // the coins: the train beside the rider, on their left, never behind them toward the camera
    fx.update(frame([hype], T0 + 2_400 + 700, { rider: r }))
    expect(shown(fx.follow)).toBeGreaterThan(5)
    const train = fx.follow.getObjectByName('hype-train')!
    expect(train.position.x).toBeGreaterThan(0.4)
    expect(train.position.z).toBeGreaterThan(-0.2)
    expect(colours(train).some(pink)).toBe(false)
    fx.update(frame([], T0 + 5_000, { rider: r }))
    expect(shown(fx.follow)).toBe(0)
    fx.dispose()
  })

  it('under Reduce Motion, is parked beside the rider, the same all the way through', () => {
    const fx = new Moments3D()
    const r = rider()
    const hype = m('hype', T0, { amount: 120 })
    fx.update(frame([hype], T0 + 2_400 + 100, { rider: r, still: true }))
    const train = fx.follow.getObjectByName('hype-train')!
    const at = train.position.clone()
    fx.update(frame([hype], T0 + 2_400 + 1_200, { rider: r, still: true }))
    expect(train.position.equals(at)).toBe(true)
    fx.dispose()
  })
})
