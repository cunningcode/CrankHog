import * as THREE from 'three'
import { BRONZE, engraving, metal, scroll, TRIM } from './materials'
import { plate, Sewing, sheet } from './sewing'
import { bump, chance, clamp, ease, mix, vec, type Place } from './shape'

// The Spartan's helm: a full-faced bronze one with almond eyes, a nose guard and a gap down to the chin, solid engraved
// bronze behind with ridged bands over the nape, and a tall black crest gone red at the front. Its frame is the head's:
// origin at the head's middle, +z out of the face, m.

const { abs, atan2, cos, hypot, max, min, sin, sqrt, PI } = Math

/** Half the bowl's width and depth, and its height over the head's middle. */
const HALF = { wide: 0.103, deep: 0.122, tall: 0.128 }
/** How far down the sheet it's cut from goes. */
const DOWN = 0.185
/** Laid out flat, a radian round the helm is this far, m: hems and engraving are given in that, so the face is only ever at the front. */
const FLAT = 0.105

/** The helm's own surface: `a` round it from the back, `b` from the crown down, 0 to 1. */
function shell(a: number, b: number): THREE.Vector3 {
  const th = (a - 0.5) * 2 * PI
  const y = b < 0.5 ? HALF.tall * cos(b * PI) : -DOWN * (b - 0.5) * 2
  const down = max(0, -y)
  const f = cos(th)
  const dome = y > 0 ? sqrt(max(0, 1 - (y / HALF.tall) ** 2)) : 1
  const nose = 0.012 * bump(th, 0.16) * ease(0.02, -0.03, y) * (1 - ease(0.07, 0.1, down))
  const cheek = -0.012 * ease(0.05, 0.16, down) * ease(-0.2, 0.7, f)
  // drawn in at the neck, then flared out over it
  const nape = f < 0 ? -f * (-0.03 * bump(down - 0.085, 0.045) + 0.045 * ease(0.1, 0.16, down)) : 0
  const side = 1 - 0.13 * ease(-0.01, 0.15, down) * ease(-0.5, 0.4, f)
  const q = dome * (1 + 0.05 * bump(y - 0.05, 0.05))
  return vec(sin(th) * (HALF.wide * q * side + nape + cheek * 0.6), y, cos(th) * (HALF.deep * q + nape + cheek) + nose)
}

/** How far outside the eye's almond, m (under 0 inside it). */
function eye(p: Place): number {
  const s = abs(p.x)
  const dy = p.y + 0.013 - (s - 0.036) * 0.24
  const along = (s - 0.038) / 0.029
  if (abs(along) >= 1) return hypot((abs(along) - 1) * 0.029, dy)
  const open = sqrt(1 - along * along)
  return dy > 0 ? dy - 0.016 * open : -dy - 0.015 * open
}
/** How far outside the gap from the nose to the chin. */
function gap(p: Place): number {
  const down = -p.y
  const wide = down < 0.018 ? -0.02 : mix(0.017, 0.0135, ease(0.02, 0.075, down)) + 0.016 * ease(0.085, 0.15, down)
  return max(abs(p.x) - wide, 0.018 - down)
}
/** How far inside the nose guard. */
function noseGuard(p: Place): number {
  const down = -p.y
  return min(0.0085 + 0.004 * ease(0.03, 0.06, down) * (1 - ease(0.062, 0.076, down) * 1.6) - abs(p.x), 0.074 - down)
}
/** How far inside all its edges. */
function hem(p: Place): number {
  const s = abs(p.x)
  // pointed cheeks, an arch over the ear and shoulder, and the flare behind
  const foot = s < 0.1 ? 0.168 - 0.5 * max(0, 0.032 - s) - 0.62 * max(0, s - 0.036) + 0.0097 * ease(0.08, 0.1, s) : s < 0.165 ? 0.138 - 0.062 * sin(((s - 0.1) / 0.065) * PI) : 0.138 + 0.02 * ease(0.2, 0.3, s)
  return min((p.y + foot) * 0.8, max(min(eye(p), gap(p)), noseGuard(p)))
}
/** The brow's height, round the helm. */
const brow = (s: number) => 0.036 - 0.1 * s + 0.02 * bump(s, 0.016) - 0.16 * max(0, s - 0.1) + 0.16 * max(0, s - 0.16)

/** What's beaten into it, m out: the raised cap over the brow, rims round the eyes, and behind, a spine and three bands over the nape. */
function relief(p: Place): number {
  const s = abs(p.x)
  const up = p.y - brow(s)
  const down = -p.y
  let h = 0.0075 * ease(-0.002, 0.002, up) * (1 - 0.5 * ease(0, 0.05, up)) + 0.003 * bump(up - 0.004, 0.003)
  if (up < 0) h += 0.0035 * bump(eye(p) - 0.0105, 0.003)
  if (p.y < 0.03) h += 0.004 * bump(s, 0.006) * ease(0, -0.05, p.y)
  const behind = ease(0.165, 0.185, s)
  h += behind * (0.0055 * ease(0.066, 0.068, down) * (1 - (((down - 0.067) / 0.024) % 1)) + 0.003 * bump(down - 0.06, 0.003))
  h += 0.0035 * bump(s - 0.168, 0.003) * ease(0, 0.012, down + 0.03) * ease(0.085, 0.06, down)
  if (up < 0) h += 0.004 * bump(s - 0.33, 0.014) * ease(0.07, 0.05, down)
  return h
}

/** The engraving, laid out as the hems are. */
const SCALE = { x: 1550, y: 2600 }
const art = () =>
  engraving('helm', (g) => {
    const X = (s: number) => 512 + s * SCALE.x
    const Y = (y: number) => 512 - y * SCALE.y
    for (const m of [1, -1]) {
      const right = m > 0
      // the cheeks and between the brows
      scroll(g, X(0.088 * m), Y(-0.062), 62, right ? 2.4 : 0.7, m, 7)
      scroll(g, X(0.062 * m), Y(-0.112), 40, right ? 4 : 5.4, -m, 6)
      scroll(g, X(0.03 * m), Y(0.017), 26, right ? 3.4 : -0.2, m, 5)
      // behind, either side of the spine: a palm leaf, scrolls curling away from it, and dotted bands
      for (let i = -3; i <= 3; i++) {
        g.save()
        g.translate(X(0.245 * m), Y(-0.045))
        g.rotate(i * 0.36)
        g.beginPath()
        g.ellipse(0, -62 + abs(i) * 7, 8, 40 - abs(i) * 5, 0, 0, 7)
        g.fill()
        g.restore()
      }
      scroll(g, X(0.21 * m), Y(-0.036), 34, right ? 0.6 : 2.5, -m, 6)
      scroll(g, X(0.283 * m), Y(-0.036), 34, right ? 2.5 : 0.6, m, 6)
      for (let q = 0.185; q < 0.32; q += 0.0095)
        for (const y of [-0.074, -0.098, -0.122]) {
          g.beginPath()
          g.arc(X(q * m), Y(y), 6, 0, 7)
          g.fill()
        }
    }
    g.lineWidth = 5
    for (const d of [12, 26]) {
      g.beginPath()
      for (let i = -26; i <= 26; i++) g.lineTo(X(i * 0.005), Y(0.028 - abs(i) * 0.0006) - d)
      g.stroke()
    }
  })

// ---------- the crest ----------
/** Where it starts over the brow and ends behind, rad from straight up. */
const CREST = { front: 0.95, back: -1.95 }
/** `out` m off the bowl at `al` round it front to back, `x` to the side. */
function over(al: number, out: number, x = 0): THREE.Vector3 {
  const [s, c] = [sin(al), cos(al)]
  const r = c > 0 ? 1 / hypot(s / (HALF.deep * 1.03), c / (HALF.tall + 0.004)) : HALF.deep / max(0.6, abs(s)) - 0.02 * ease(0, 0.5, -c)
  return vec(x, c * (r + out), s * (r + out))
}
const tall = (t: number) => mix(0.105, 0.135, ease(0, 0.35, t)) * mix(1, 0.72, ease(0.6, 1, t))

/** A rail the hair stands in: a rounded bar along the bowl's middle. */
function rail(sew: Sewing, from: number, to: number, wide: number, a: number, b: number): void {
  const across: [number, number][] = [
    [-wide, from],
    [-wide, to - 0.003],
    [-wide + 0.003, to],
    [wide - 0.003, to],
    [wide, to - 0.003],
    [wide, from],
  ]
  const N = 36
  const rows = Array.from({ length: N + 1 }, (_, i) => across.map(([x, o], k) => sew.corner(over(mix(a, b, i / N), o, x), k === 1 || k === 4 ? -0.6 : k === 0 || k === 5 ? 0.6 : 0)))
  sew.weave(rows)
  for (const end of [rows[0]!, rows[N]!]) {
    sew.quad(end[0]!, end[1]!, end[4]!, end[5]!)
    sew.quad(end[1]!, end[2]!, end[3]!, end[4]!)
  }
}

/** The horsehair: a solid heart, and locks standing off it. */
function hair(): THREE.BufferGeometry {
  const rnd = chance(11)
  const [red, black, bright] = ['#a80d12', '#0b0a0b', '#d42a22'].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color]
  const position: number[] = []
  const normal: number[] = []
  const colour: number[] = []
  const index: number[] = []
  const put = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => {
    position.push(p.x, p.y, p.z)
    normal.push(n.x, n.y, n.z)
    colour.push(c.r, c.g, c.b)
    return position.length / 3 - 1
  }
  const weave = (rows: number[][], round: boolean) => {
    for (let j = 1; j < rows.length; j++) {
      const [a, b] = [rows[j - 1]!, rows[j]!]
      for (let i = 0; i < a.length - (round ? 0 : 1); i++) {
        const k = (i + 1) % a.length
        index.push(a[i]!, b[i]!, a[k]!, a[k]!, b[i]!, b[k]!)
      }
    }
  }
  const N = 70
  weave(
    Array.from({ length: N + 1 }, (_, i) => {
      const t = i / N
      const al = mix(CREST.front - 0.02, CREST.back + 0.02, t)
      const c = (t < 0.24 ? red : black).clone().multiplyScalar(0.7)
      const top = tall(t) * 0.84
      const out = over(al, 1).sub(over(al, 0)).normalize()
      return (
        [
          [-0.011, 0.02],
          [-0.013, top],
          [0.013, top],
          [0.011, 0.02],
        ] as const
      ).map(([x, o]) => put(over(al, o, x).add(vec(0, 0, -0.14 * (o - 0.02))), out.clone().add(vec(x * 60, 0, 0)).normalize(), c))
    }),
    false,
  )
  const LOCKS = 950
  const SEGMENTS = 3
  for (let i = 0; i < LOCKS; i++) {
    const t = rnd()
    const al = mix(CREST.front, CREST.back, t)
    const x = (rnd() * 2 - 1) * 0.0125
    const out = over(al, 1).sub(over(al, 0)).normalize()
    const long = tall(t) * (0.93 + rnd() * 0.12)
    const dir = out.add(vec(x * 11 + (rnd() - 0.5) * 0.1, 0, -0.16 + (rnd() - 0.5) * 0.09)).normalize()
    const droop = vec(0, -0.02 - 0.012 * rnd(), -0.018)
    // red over the brow, and it frays into the black
    const f = t + (rnd() - 0.5) * 0.1
    const shade = 0.75 + rnd() * 0.5
    const from = (f < 0.23 ? red : black).clone().multiplyScalar(shade)
    const to = (f < 0.23 ? bright : f < 0.3 ? red : black).clone().multiplyScalar(shade)
    const side = vec(0, -dir.z, dir.y).cross(dir).normalize()
    const wide = vec().copy(dir).cross(side)
    const root = over(al, 0.024, x)
    weave(
      Array.from({ length: SEGMENTS + 1 }, (_, j) => {
        const u = j / SEGMENTS
        const w = 0.0034 * (1 - u * 0.85)
        const p = root.clone().addScaledVector(dir, long * u).addScaledVector(droop, u * u)
        const c = from.clone().lerp(to, u)
        return [0, 1, 2].map((k) => {
          const n = side.clone().multiplyScalar(cos((k / 3) * 2 * PI)).addScaledVector(wide, sin((k / 3) * 2 * PI))
          return put(p.clone().addScaledVector(n, w), n.clone().addScaledVector(dir, 0.5), c)
        })
      }),
      true,
    )
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
  g.setIndex(index)
  return g
}

interface Made {
  bowl: THREE.BufferGeometry
  trim: THREE.BufferGeometry[]
  crest: THREE.BufferGeometry
}
let made: Made | null = null
/** Shaped once: every Spartan's is the same. */
function shaped(): Made {
  if (made) return made
  const cut = sheet(120, 72, shell, (a, b) => ({ x: (a - 0.5) * 2 * PI * FLAT, y: shell(a, b).y, z: 0 }))
  const bowl = plate(
    cut.body,
    {
      from: 'skin',
      hems: [hem],
      off: (d, p) => 0.002 + relief(p) + 0.0034 * ease(0.0065, 0.0045, d),
      lip: 0.004,
      relief,
      guv: (p) => [0.5 + (p.x * SCALE.x) / 1024, 0.5 + (p.y * SCALE.y) / 1024],
    },
    cut.place,
  )
  const rim = plate(cut.body, { from: 'skin', hems: [hem, (p) => 0.0048 - hem(p)], off: (d, p) => 0.0064 + relief(p) + 0.0012 * ease(0, 0.0018, d), lip: 0.002 }, cut.place)
  const sew = new Sewing()
  rail(sew, -0.006, 0.014, 0.02, CREST.front + 0.05, CREST.back - 0.03)
  rail(sew, 0.01, 0.028, 0.0145, CREST.front, CREST.back)
  // rivets round the cap
  for (let i = 0; i < 22; i++) {
    const th = 0.9 + (i / 21) * (2 * PI - 1.8)
    const y = brow(min(th, 2 * PI - th) * FLAT) + 0.013
    const at = shell((0.5 + th / (2 * PI)) % 1, y > 0 ? Math.acos(clamp(y / HALF.tall)) / PI : 0.5 - y / (2 * DOWN))
    const n = vec(sin(atan2(at.x, at.z)), 0, cos(atan2(at.x, at.z)))
    sew.stud(at.addScaledVector(n, 0.0075), n, 0.0045)
  }
  made = { bowl, trim: [rim, sew.done()], crest: hair() }
  return made
}

export function spartanHelm(): THREE.Group {
  const { bowl, trim, crest } = shaped()
  const g = new THREE.Group()
  g.add(new THREE.Mesh(bowl, metal(BRONZE, { engrave: art() })))
  const bright = metal(TRIM)
  for (const t of trim) g.add(new THREE.Mesh(t, bright))
  g.add(new THREE.Mesh(crest, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })))
  return g
}
