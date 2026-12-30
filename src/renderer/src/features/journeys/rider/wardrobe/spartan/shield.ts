import * as THREE from 'three'
import { BRONZE, engraving, leather, metal, TRIM } from './materials'
import { Sewing } from './sewing'
import { bump, chance, clamp, vec } from './shape'

// The Spartan's round shield: a deep bronze bowl with a flat rim, dented and chipped, a worn red lambda on its face.
// Its face is along +z, its rim's back at z 0, m.

const { abs, cos, hypot, max, min, sin, PI } = Math

/** Its radius, the bowl's inside the rim, and how deep the bowl is, m (before SIZE). */
const R = 0.36
const BOWL = 0.302
const DEEP = 0.085
/** Jackson's call: a little smaller than it was first drawn, so his shoulders and arms show round it. */
const SIZE = 0.875

const chanceOf = chance(8)
const DENTS = Array.from({ length: 16 }, () => {
  const a = chanceOf() * 7
  const r = Math.sqrt(chanceOf()) * 0.29
  return { x: cos(a) * r, y: sin(a) * r, w: 0.014 + chanceOf() * 0.03, d: 0.003 + chanceOf() * 0.006 }
})
const CHIPS = Array.from({ length: 5 }, () => ({ a: chanceOf() * 2 * PI, w: 0.018 + chanceOf() * 0.03, d: 0.006 + chanceOf() * 0.007 }))

const bowl = (r: number) => (r < BOWL ? DEEP * Math.pow(1 - (r / BOWL) ** 2.6, 0.75) : 0)
function height(r: number, a: number): number {
  const [x, y] = [cos(a) * r, sin(a) * r]
  let h = 0.012 + bowl(r) + 0.007 * bump(r - BOWL - 0.004, 0.0045) + 0.006 * bump(r - R + 0.004, 0.005)
  for (const d of DENTS) h -= d.d * bump(hypot(x - d.x, y - d.y), d.w)
  return h
}

const PX = 512 / R
const etched = () =>
  engraving('shield', (g) => {
    const rnd = chance(5)
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * 2 * PI
      g.lineWidth = 7
      g.beginPath()
      g.arc(512 + cos(a) * 0.331 * PX, 512 + sin(a) * 0.331 * PX, 14, 0, 7)
      g.stroke()
    }
    // sword cuts
    for (let i = 0; i < 26; i++) {
      g.lineWidth = 2 + rnd() * 3
      const [x, y, a] = [200 + rnd() * 620, 200 + rnd() * 620, rnd() * 6]
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + cos(a) * (60 + rnd() * 160), y + sin(a) * (60 + rnd() * 160))
      g.stroke()
    }
  })
const lambda = () =>
  engraving('lambda', (g) => {
    g.beginPath()
    for (const [x, y] of [
      [-0.5, 0.52],
      [-0.1, -0.56],
      [0.1, -0.56],
      [0.5, 0.52],
      [0.27, 0.52],
      [0, -0.22],
      [-0.27, 0.52],
    ] as const)
      g.lineTo(512 + x * 512, 512 + y * 512)
    g.closePath()
    g.fill()
  })

let made: { face: THREE.BufferGeometry; back: THREE.BufferGeometry; trim: THREE.BufferGeometry } | null = null
function shaped() {
  if (made) return made
  const [face, back, trim] = [new Sewing(), new Sewing(), new Sewing()]
  const ROUND = 80
  // rings close together where the rim turns, wide apart over the bowl
  const rings = [0.02, 0.05, 0.08, 0.11, 0.14, 0.17, 0.2, 0.225, 0.25, 0.27, 0.285, 0.296, 0.301, 0.306, 0.311, 0.318, 0.33, 0.345, 0.352, 0.356, R]
  const middle = Array.from({ length: ROUND + 1 }, () => face.corner(vec(0, 0, height(0, 0)), 0, undefined, undefined, [0.5, 0.5]))
  face.weave([
    middle,
    ...rings.map((ring) =>
      Array.from({ length: ROUND + 1 }, (_, i) => {
        const a = (i / ROUND) * 2 * PI
        let edge = R
        for (const c of CHIPS) {
          const off = abs(a - c.a)
          edge -= c.d * max(0, 1 - min(off, 2 * PI - off) / c.w)
        }
        const r = min(ring, edge)
        const h = height(r, a)
        const hollow = (height(max(0, r - 0.007), a) + height(r + 0.007, a)) / 2 - h
        return face.corner(vec(cos(a) * r, sin(a) * r, h), r > R - 0.006 ? -0.6 : clamp(hollow / 0.0022, -1, 1), undefined, undefined, [0.5 + (cos(a) * r) / (2 * R), 0.5 + (sin(a) * r) / (2 * R)])
      }),
    ),
  ])
  back.weave(
    Array.from({ length: 13 }, (_, j) =>
      Array.from({ length: 40 }, (_, i) => {
        const [a, r] = [(i / 40) * 2 * PI, (j / 12) * (R - 0.012)]
        return back.corner(vec(cos(a) * r, sin(a) * r, bowl(r)), 0)
      }),
    ),
    true,
  )
  // a rolled rim, and studs round it
  trim.weave(
    Array.from({ length: 73 }, (_, i) => {
      const a = (i / 72) * 2 * PI
      return Array.from({ length: 6 }, (_, k) => {
        const b = (k / 6) * 2 * PI
        const r = R - 0.003 + 0.0065 * cos(b)
        return trim.corner(vec(cos(a) * r, sin(a) * r, 0.008 + 0.0065 * sin(b)), 0)
      })
    }),
    true,
  )
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 2 * PI
    trim.stud(vec(cos(a) * 0.331, sin(a) * 0.331, 0.013), vec(0, 0, 1), 0.01)
  }
  made = { face: face.done(), back: back.done(), trim: trim.done() }
  return made
}

export function spartanShield(): THREE.Group {
  const { face, back, trim } = shaped()
  const g = new THREE.Group()
  g.add(
    new THREE.Mesh(face, metal({ ...BRONZE, age: 0.8 }, { engrave: etched(), paint: lambda(), paintColour: '#8a1213' })),
    new THREE.Mesh(back, leather('#3a2417')),
    new THREE.Mesh(trim, metal(TRIM)),
  )
  g.scale.setScalar(SIZE)
  return g
}
/** What the cape stays under, in the shield's own frame (before SIZE), m. */
export const SHIELD_REACH = R + 0.02
