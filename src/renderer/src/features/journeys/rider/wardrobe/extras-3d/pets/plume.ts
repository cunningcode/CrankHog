// Fire, smoke and embers: soft puffs that stream away and fade.
import * as THREE from 'three'
import { Particles } from '../kit'
import { TAU, lerp, rng, ss, v3, type P3 } from './math'

/** A picture painted in code. */
export function canvas(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paint(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}
let puff: THREE.Texture | null = null
/** One lumpy puff, shared by every pet. */
export function puffTex(): THREE.Texture {
  if (puff) return puff
  puff = canvas(128, 128, (g) => {
    const R = rng(4)
    for (let i = 0; i < 26; i++) {
      const a = R() * TAU,
        d = R() * 26,
        r = 14 + R() * 20,
        x = 64 + Math.cos(a) * d,
        y = 64 + Math.sin(a) * d
      const l = g.createRadialGradient(x, y, 0, x, y, r)
      l.addColorStop(0, 'rgba(255,255,255,0.32)')
      l.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = l
      g.fillRect(0, 0, 128, 128)
    }
  })
  puff.userData.shared = true
  return puff
}

const S = new THREE.Vector3()
/** How big a thing is where it hangs: a particle's size is in metres whatever it hangs from, so it's multiplied by this. */
export function sizeOf(o: THREE.Object3D): number {
  o.updateWorldMatrix(true, false)
  return S.setFromMatrixScale(o.matrixWorld).x
}

/** Fire from white at the mouth to a soft orange where it thins out, in 32 steps. */
const FLAME = Array.from({ length: 32 }, (_, i) => {
  const at: [number, string][] = [
    [0, '#fff6d8'],
    [0.22, '#ffd865'],
    [0.5, '#ffa838'],
    [1, '#f0803a'],
  ]
  const u = i / 31,
    b = Math.max(
      1,
      at.findIndex(([q]) => q >= u),
    )
  const [q0, c0] = at[b - 1]!,
    [q1, c1] = at[b]!
  return `#${new THREE.Color(c0).lerp(new THREE.Color(c1), (u - q0) / (q1 - q0)).getHexString()}`
})

export interface PlumeOptions {
  n: number
  at: P3
  dir: P3
  len: number
  r0: number
  r1: number
  kind: 'fire' | 'smoke'
  rate?: number
}
/** A stream of puffs from `at` along `dir`, in the frame it's hung in. `on` is how strong, 0 to 1. */
export function plume(o: PlumeOptions): { obj: THREE.Points; update: (t: number, on?: number) => void } {
  const p = new Particles(o.n, false, puffTex())
  const d = v3(o.dir).normalize(),
    R = rng(9)
  const jit = Array.from({ length: o.n }, () => [R() - 0.5, R() - 0.5, R() - 0.5, R()] as const)
  p.obj.name = o.kind
  return {
    obj: p.obj,
    update(t, on = 1) {
      p.obj.visible = on > 0
      if (!p.obj.visible) return
      const k = sizeOf(p.obj)
      for (let i = 0; i < o.n; i++) {
        const j = jit[i]!,
          u = (((t * (o.rate ?? 1.4) + i / o.n + j[3] * 0.02) % 1) + 1) % 1
        const s = lerp(o.r0, o.r1, Math.pow(u, 0.7)),
          w = s * 1.1 * u
        const x = o.at[0] + d.x * o.len * u + j[0] * w,
          z = o.at[2] + d.z * o.len * u + j[2] * w
        const y = o.at[1] + d.y * o.len * u + j[1] * w + (o.kind === 'smoke' ? 0.25 : 0.1) * o.len * u * u
        if (o.kind === 'smoke') p.set(i, x, y, z, u < 0.5 ? '#d9dde2' : '#aeb4bb', 0.75 * on * Math.pow(1 - u, 1.2) * ss(0, 0.08, u), s * 2 * k)
        else p.set(i, x, y, z, FLAME[Math.min(31, Math.floor(u * 32))]!, 0.8 * on * Math.pow(1 - u, 1.35), s * 2 * k)
      }
      p.done()
    },
  }
}
