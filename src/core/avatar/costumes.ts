// The Hogbucks shop's costumes on the avatar, face on (the Pixel Road draws
// them side on, pixel-road/costumes-shop.ts and extras/costume.ts; 3D in the
// kit shader and extras-3d/costumes.ts), from the same colours
// (core/wardrobe/costumes.ts). The jersey's colours go through `costumeTorso`;
// the props are drawn in the figure's own order: behind the body, over the
// torso, the headgear (only with no hat worn from the hat slot), and the fine
// details after the outline. What's on the bike goes on the avatar's bike.
//
// (hx, hy) is the middle of the face (11 across each way, the helmet's top 17
// above); `U(o)` is the row `o` up the body from the feet (shoulders 46, the hem
// 25); x is across from the middle, mirrored when the avatar has turned round.
import { carriesBikeKit, COSTUME_INK, costumeHat, shopCostume, type Look, type ShopCostume } from '../wardrobe'
import { hex, mix, type Pixel } from '../pixel-road/color'
import { mhash } from '../pixel-road/extras/pen'
import { BRAND } from '../pixel-road/palettes'
import type { Pose } from './animate'
import type { Art } from './art'

const P = (c: string): Pixel => hex(c)
const NIGHT = P(BRAND.night)
const shade = (c: string, t = 0.25): Pixel => mix(P(c), NIGHT, t)
const mod = (n: number, m: number): number => ((n % m) + m) % m
type Row = (o: number) => number

/** A shop costume's colour on the avatar's jersey at (x across from the middle, o up from the feet); `arm` for a sleeve, `back` from behind. */
export function costumeTorso(p: ShopCostume, x: number, o: number, arm: boolean, skin: string, back = false): Pixel {
  const X = Math.abs(x)
  switch (p) {
    case 'tourist': {
      const k = COSTUME_INK.tourist
      return P(mod(o, 3) === 0 ? k.stripe : k.shirt)
    }
    case 'farmer': {
      const k = COSTUME_INK.farmer
      const check = P(mod(x + 40, 3) === 0 || mod(o, 3) === 0 ? k.shirtD : k.shirt)
      if (arm) return check
      if (o <= 27) return P(k.denim)
      // the straps crossing at the back
      if (back) return o <= 44 && Math.abs(X - (o - 28) * 0.38) < 1 ? P(k.denim) : check
      // the bib up the front, a strap over each shoulder, brass buttons
      if (X <= 5 && o <= 40) return X === 4 && o === 39 ? P(k.brass) : P(k.denim)
      if (o > 40 && Math.abs(X - 5.5) < 1) return P(k.denim)
      return check
    }
    case 'suit': {
      const k = COSTUME_INK.suit
      if (arm) return P(k.jacket)
      // the jacket's vent up the back
      if (back) return x === 0 && o <= 31 ? P(k.jacketD) : P(k.jacket)
      if (o >= 32 && X <= (o - 32) * 0.45) return P(k.shirt)
      if (o >= 32 && X <= (o - 32) * 0.45 + 1) return P(k.jacketD)
      return x === 0 && (o === 28 || o === 31) ? P(k.jacketD) : P(k.jacket)
    }
    case 'banana': {
      const k = COSTUME_INK.banana
      if (mhash(x + 70, o + 13) < 0.06) return P(k.spot)
      if (!arm && (X === 5 || o <= 25)) return P(k.ridge)
      return P(k.peel)
    }
    case 'hotdog': {
      const k = COSTUME_INK.hotdog
      if (arm) return P(k.bun)
      if (x === -4) return P(k.sausageL)
      return P(k.sausage)
    }
    case 'dino': {
      const k = COSTUME_INK.dino
      if (arm) return P(k.green)
      if (!back && X <= 4 && o <= 42) return mod(o, 3) === 0 ? shade(k.belly, 0.15) : P(k.belly)
      return mhash(x + 9, o + 21) < 0.08 ? P(k.greenD) : P(k.green)
    }
    case 'astro': {
      const k = COSTUME_INK.astro
      if (arm) return o === 38 ? P(k.seam) : P(k.suit)
      if (o === 29 || o === 43) return P(k.seam)
      if (!back && X <= 3 && o >= 33 && o <= 38) return X === 2 && o === 37 ? P(k.light) : P(k.panel)
      return P(k.suit)
    }
    case 'jester': {
      const k = COSTUME_INK.jester
      if (arm) return P(x < 0 ? k.red : k.gold)
      return P(mod(Math.floor((x + o) / 3) + Math.floor((x - o) / 3), 2) === 0 ? k.red : k.gold)
    }
    case 'hogsuit': {
      const k = COSTUME_INK.hogsuit
      if (!arm && !back && X <= 5 && o >= 27 && o <= 42) return P(k.belly)
      return P(k.brown)
    }
    case 'chef': {
      const k = COSTUME_INK.chef
      if (arm) return P(k.white)
      if (o >= 45) return P(k.whiteD)
      if (!back && X === 3 && (o === 31 || o === 35 || o === 39)) return P(k.button)
      return P(k.white)
    }
    case 'lifeguard': {
      const k = COSTUME_INK.lifeguard
      if (arm) return P(skin)
      return o >= 44 ? P(k.red) : P(k.top)
    }
  }
}

/** Whether the costume's headgear covers the helmet (so the helmet's own vents and stripes stay under it). */
export function costumeCoversHelmet(look: Look): boolean {
  const c = shopCostume(look.jersey)
  return c !== null && c !== 'banana' && c !== 'hotdog' && c !== 'suit' && c !== 'lifeguard' && costumeHat(look)
}

/** What goes behind the body, face on (drawn first), or over the back when the avatar has turned round. */
export function drawCostumeBehind(a: Art, look: Look, cx: number, U: Row, back: boolean, pose: Pose): void {
  const c = shopCostume(look.jersey)
  const s = back ? -1 : 1
  switch (c) {
    case 'farmer': {
      // the pitchfork over a shoulder, its tines up beside the head
      const k = COSTUME_INK.farmer
      const B: [number, number] = [cx + s * 11, U(14)]
      const T: [number, number] = [cx - s * 22, U(75)]
      a.line(B[0], B[1], T[0], T[1], P(k.wood), 2)
      const d = [T[0] - B[0], T[1] - B[1]]
      const len = Math.hypot(d[0]!, d[1]!)
      const u = [d[0]! / len, d[1]! / len] as const
      const n = [-u[1], u[0]] as const
      a.line(T[0] - n[0] * 4, T[1] - n[1] * 4, T[0] + n[0] * 4, T[1] + n[1] * 4, P(k.tine), 1)
      for (const o of [-4, 0, 4]) a.line(T[0] + n[0] * o, T[1] + n[1] * o, T[0] + n[0] * o + u[0] * 7, T[1] + n[1] * o + u[1] * 7, P(k.tine), 1)
      if (back) for (const o of [32, 41]) a.line(cx - 9, U(o + 3), cx + 9, U(o - 3), P('#5a3a1e'), 1)
      return
    }
    case 'banana': {
      // the peel round the body, wider than the rider
      const k = COSTUME_INK.banana
      a.ellipse(cx, U(36), 12, 14, P(k.peel))
      a.ellipse(cx, U(36), 12, 14, P(k.ridge), (x) => Math.abs(x - cx) >= 11)
      a.ellipse(cx, U(21), 3, 2, P(k.tip))
      return
    }
    case 'hotdog': {
      // the bun round the back and sides, and the sausage's top over the head
      const k = COSTUME_INK.hotdog
      a.ellipse(cx, U(70), 9, 13, P(k.sausage))
      a.ellipse(cx - 4, U(78), 2, 3, P(k.sausageL))
      a.ellipse(cx, U(35), 15, 21, P(k.bun))
      a.ellipse(cx, U(35), 15, 21, P(k.bunL), (x, y) => x < cx - 11 && y < U(40))
      a.ellipse(cx, U(35), 15, 21, P(k.bunD), (x) => x > cx + 13)
      return
    }
    case 'dino': {
      // the tail out to one side; from behind, spines down the back
      const k = COSTUME_INK.dino
      const sw = pose.swing
      a.poly(
        [
          [cx + s * 4, U(30)],
          [cx + s * 14, U(18)],
          [cx + s * (25 + sw), U(6)],
          [cx + s * 12, U(16)],
          [cx + s * 2, U(23)],
        ],
        P(k.green),
      )
      a.line(cx + s * 6, U(22), cx + s * (22 + sw), U(8), P(k.belly), 1)
      if (back) for (const o of [30, 36, 42]) a.poly([[cx - 2, U(o)], [cx + 2, U(o)], [cx, U(o + 4)]], P(k.greenD))
      return
    }
    case 'astro': {
      // the backpack, its edges out past the shoulders, and the tether trailing from it to the ground
      const k = COSTUME_INK.astro
      a.rect(cx - 12, U(48), 25, 20, P(k.suitD))
      a.rect(cx - 10, U(46), 21, 16, P(k.suit))
      if (back) {
        a.rect(cx - 6, U(42), 13, 2, P(k.seam))
        a.dot(cx + 6, U(36), P(k.light))
      }
      const tx = cx + s * 12
      a.line(tx, U(30), tx + s * 10, U(18), P(k.seam), 1)
      a.line(tx + s * 10, U(18), tx + s * 16, U(4), P(k.seam), 1)
      a.line(tx + s * 16, U(4), tx + s * 24, U(1), P(k.seam), 1)
      return
    }
    case 'hogsuit': {
      // the curly tail at the back of the hips
      const k = COSTUME_INK.hogsuit
      const x = back ? cx : cx + 10
      for (const [dx, dy] of [[0, 0], [1, -1], [2, -1], [3, 0], [3, 1], [2, 2], [1, 1]] as const) a.dot(x + dx, U(25) + dy, P(k.brownD))
      return
    }
    default:
      return
  }
}

/** What goes over the torso and the legs, before the head: worn on the front (or, turned round, on the back). */
export function drawCostumeFront(a: Art, look: Look, cx: number, U: Row, back: boolean, pose: Pose): void {
  const c = shopCostume(look.jersey)
  switch (c) {
    case 'tourist': {
      const k = COSTUME_INK.tourist
      // the bum bag on the belly (its strap round the back), the camera on the chest
      a.rect(cx - 9, U(28), 19, 1, P(k.strap))
      if (back) return
      a.rect(cx - 5, U(29), 11, 4, P(k.bag))
      a.rect(cx - 4, U(28), 9, 1, P(k.bagD))
      a.rect(cx - 3, U(40), 7, 5, P(k.camera))
      a.rect(cx - 3, U(40), 2, 1, P(k.silver))
      return
    }
    case 'hotdog':
      // turned round, the bun's back over the rider's
      if (back) a.ellipse(cx, U(35), 13, 19, P(COSTUME_INK.hotdog.bun))
      return
    case 'farmer':
    case 'astro':
      // turned round, what's on the back goes over it
      if (back) drawCostumeBehind(a, look, cx, U, true, pose)
      return
    case 'dino': {
      if (back) {
        drawCostumeBehind(a, look, cx, U, true, pose)
        return
      }
      // the tiny arms at the chest, flapping
      const k = COSTUME_INK.dino
      const f = pose.breath + (pose.swing > 0 ? 1 : 0)
      for (const s of [-1, 1] as const) {
        a.line(cx + s * 4, U(39), cx + s * 7, U(37 - f), P(k.greenD), 2)
        a.dot(cx + s * 8, U(37 - f), P(k.claw))
      }
      return
    }
    case 'jester': {
      // the collar's points round the neck
      const k = COSTUME_INK.jester
      for (let i = -2; i <= 2; i++) a.poly([[cx + i * 4 - 2, U(46)], [cx + i * 4 + 2, U(46)], [cx + i * 4, U(41)]], P(i % 2 ? k.gold : k.red))
      return
    }
    case 'chef': {
      // the apron, from the waist to the knees
      if (back) return
      const k = COSTUME_INK.chef
      a.rect(cx - 8, U(27), 17, 18, P(k.white))
      a.rect(cx + 8, U(27), 1, 18, P(k.whiteD))
      a.rect(cx - 9, U(27), 19, 1, P(k.whiteD))
      return
    }
    case 'hogsuit':
      if (back) drawCostumeBehind(a, look, cx, U, true, pose)
      return
    default:
      return
  }
}

/** The costume's headgear over the helmet, before the outline: drawn only with no hat worn from the hat slot. */
export function drawCostumeHat(a: Art, look: Look, hx: number, hy: number, back: boolean, pose: Pose): void {
  if (!costumeHat(look)) return
  const c = shopCostume(look.jersey)
  switch (c) {
    case 'tourist': {
      const k = COSTUME_INK.tourist
      a.ellipse(hx, hy - 14, 11, 7, P(k.hat), (_x, y) => y <= hy - 9)
      a.rect(hx - 11, hy - 11, 23, 2, P(k.band))
      a.poly(
        [
          [hx - 12, hy - 9],
          [hx + 12, hy - 9],
          [hx + 16, hy - 5],
          [hx - 16, hy - 5],
        ],
        P(k.hat),
      )
      a.rect(hx - 15, hy - 5, 31, 1, P(k.hatD))
      return
    }
    case 'farmer': {
      const k = COSTUME_INK.farmer
      a.ellipse(hx, hy - 15, 13, 7, P(k.straw), (_x, y) => y <= hy - 10)
      a.rect(hx - 13, hy - 12, 27, 2, P(k.band))
      a.ellipse(hx, hy - 8, 20, 3, P(k.straw))
      a.rect(hx - 19, hy - 7, 39, 1, P(k.strawD))
      a.rect(hx - 13, hy - 6, 27, 2, P(k.strawD))
      return
    }
    case 'banana': {
      // the banana's neck out of the top of the helmet, then its stalk
      const k = COSTUME_INK.banana
      a.line(hx, hy - 16, hx - 1, hy - 23, P(k.peel), 5)
      a.line(hx - 1, hy - 24, hx - 3, hy - 29, P(k.stalk), 3)
      return
    }
    case 'dino': {
      // the head, a hood over the helmet: eyes on top, the upper jaw over the brow
      const k = COSTUME_INK.dino
      // the skull over the helmet, the wide upper jaw over the brow, brow ridges over its eyes
      a.ellipse(hx, hy - 14, 14, 9, P(k.green), (_x, y) => y <= hy - 6)
      a.rect(hx - 13, hy - 8, 27, 4, P(k.green))
      for (const s of [-1, 1] as const) a.poly([[hx + s * 5, hy - 21], [hx + s * 13, hy - 19], [hx + s * 12, hy - 16]], P(k.greenD))
      return
    }
    case 'astro': {
      // the helmet round the head, the face in its window, the gold visor up over it
      const k = COSTUME_INK.astro
      a.ellipse(hx, hy - 3, 16, 16, P(k.suit))
      if (back) return
      a.ellipse(hx, hy, 11, 11, P(look.body.skin))
      a.ellipse(hx, hy - 9, 11, 3, P(k.visor), (_x, y) => y <= hy - 8)
      return
    }
    case 'jester': {
      const k = COSTUME_INK.jester
      const bob = pose.breath
      a.ellipse(hx, hy - 9, 13, 10, P(k.red), (x, y) => y <= hy - 5 && x < hx)
      a.ellipse(hx, hy - 9, 13, 10, P(k.gold), (x, y) => y <= hy - 5 && x >= hx)
      // three floppy points, each with a bell
      a.line(hx - 9, hy - 14, hx - 17, hy - 17, P(k.gold), 4)
      a.line(hx - 17, hy - 17, hx - 21, hy - 10 + bob, P(k.gold), 3)
      a.line(hx + 9, hy - 14, hx + 17, hy - 17, P(k.red), 4)
      a.line(hx + 17, hy - 17, hx + 21, hy - 10 + bob, P(k.red), 3)
      a.line(hx, hy - 17, hx + 1, hy - 27, P(k.red), 4)
      a.line(hx + 1, hy - 27, hx + 6, hy - 30 - bob, P(k.red), 3)
      for (const [x, y] of [[hx - 21, hy - 8 + bob], [hx + 21, hy - 8 + bob], [hx + 8, hy - 30 - bob]] as const) a.ellipse(x, y, 2, 2, P(k.bell))
      return
    }
    case 'hogsuit': {
      const k = COSTUME_INK.hogsuit
      a.ellipse(hx, hy - 9, 13, 10, P(k.brown), (_x, y) => y <= hy - 4)
      // the ears, flopped forward and down as a pig's are
      for (const s of [-1, 1] as const)
        a.poly(
          [
            [hx + s * 5, hy - 18],
            [hx + s * 12, hy - 17],
            [hx + s * 15, hy - 10],
          ],
          P(k.brownD),
        )
      if (!back) a.ellipse(hx, hy - 10, 5, 3, P(k.snout))
      return
    }
    case 'chef': {
      const k = COSTUME_INK.chef
      a.rect(hx - 9, hy - 36, 19, 18, P(k.white))
      a.ellipse(hx, hy - 36, 11, 4, P(k.white))
      a.rect(hx - 11, hy - 19, 23, 4, P(k.white))
      return
    }
    default:
      return
  }
}

/** Fine details inside the outline, after the face: cords, the tie, bells, eyes on a hood, zinc on the nose. */
export function drawCostumeDetails(a: Art, look: Look, cx: number, U: Row, hx: number, hy: number, back: boolean, pose: Pose): void {
  const c = shopCostume(look.jersey)
  const hat = costumeHat(look)
  switch (c) {
    case 'tourist': {
      const k = COSTUME_INK.tourist
      if (!back) {
        for (const s of [-1, 1] as const) a.line(cx + s * 4, U(46), cx + s * 2, U(40), P(k.strap), 1)
        a.ellipse(cx, U(38), 1, 1, P(k.lens))
        a.rect(cx - 3, U(30), 7, 1, P(k.bagD))
      }
      return
    }
    case 'farmer':
      if (hat) for (const [x, y] of [[-6, -17], [-1, -19], [4, -16], [7, -18], [-14, -8], [13, -8]] as const) a.dot(hx + x, hy + y, P(COSTUME_INK.farmer.strawD))
      return
    case 'suit': {
      if (back) return
      // the tie from the knot at the collar, swaying a little
      const k = COSTUME_INK.suit
      const sw = Math.round(pose.swing * 0.5)
      a.rect(cx - 1, U(46), 3, 2, P(k.tie))
      a.line(cx, U(44), cx + sw, U(32), P(k.tie), 3)
      a.dot(cx + sw, U(31), P(k.tie))
      a.dot(cx + sw, U(38), P(k.stripe))
      return
    }
    case 'banana':
      if (hat) a.dot(hx - 4, hy - 30, P(COSTUME_INK.banana.stalkD))
      return
    case 'hotdog': {
      if (back) return
      // the mustard squiggle down the sausage, and a drip
      const k = COSTUME_INK.hotdog
      for (let o = 27; o <= 45; o++) a.dot(cx + [-2, -1, 0, 1, 2, 1, 0, -1][mod(o, 8)]!, U(o), P(k.mustard))
      a.dot(cx - 1, U(25), P(k.mustard))
      a.dot(cx - 1, U(23), P(k.mustardD))
      return
    }
    case 'dino': {
      if (!hat || back) return
      const k = COSTUME_INK.dino
      for (const s of [-1, 1] as const) {
        a.rect(hx + s * 9 - 1, hy - 16, 2, 2, P(k.eye))
        a.dot(hx + s * 9, hy - 15, P(k.pupil))
        a.rect(hx + s * 3 - (s < 0 ? 1 : 0), hy - 11, 2, 1, P(k.greenD))
      }
      // a row of teeth along the jaw, over the rider's brow
      for (let x = -12; x <= 12; x += 3) {
        a.rect(hx + x, hy - 5, 2, 1, P(k.teeth))
        a.dot(hx + x + (x < 0 ? 1 : 0), hy - 4, P(k.teeth))
      }
      return
    }
    case 'astro': {
      if (!hat || back) return
      const k = COSTUME_INK.astro
      a.rect(hx - 8, hy - 10, 3, 1, P(k.visorL))
      a.dot(hx - 9, hy - 5, P('#ffffff'))
      a.dot(hx - 8, hy - 6, P('#ffffff'))
      a.rect(cx - 8, U(47), 17, 1, P(k.seam))
      return
    }
    case 'jester': {
      const k = COSTUME_INK.jester
      if (!back) for (let i = -2; i <= 2; i++) a.dot(cx + i * 4, U(40) + pose.breath, P(k.bell))
      if (hat) for (const [x, y] of [[hx - 21, hy - 7 + pose.breath], [hx + 21, hy - 7 + pose.breath], [hx + 8, hy - 29 - pose.breath]] as const) a.dot(x, y, P(k.bellD))
      return
    }
    case 'hogsuit': {
      if (!hat || back) return
      const k = COSTUME_INK.hogsuit
      a.rect(hx - 2, hy - 11, 1, 2, P(k.nostril))
      a.rect(hx + 2, hy - 11, 1, 2, P(k.nostril))
      a.dot(hx - 6, hy - 15, P(k.nostril))
      a.dot(hx + 6, hy - 15, P(k.nostril))
      return
    }
    case 'chef': {
      const k = COSTUME_INK.chef
      if (hat) for (let x = -6; x <= 6; x += 3) a.rect(hx + x, hy - 33, 1, 13, P(k.whiteD))
      if (hat) a.rect(hx - 11, hy - 16, 23, 1, P(k.whiteD))
      if (!back) for (const s of [-1, 1] as const) a.dot(cx + s * 10, U(27), P(k.whiteD))
      return
    }
    case 'lifeguard': {
      if (back) return
      const k = COSTUME_INK.lifeguard
      for (const s of [-1, 1] as const) a.line(cx + s * 3, U(46), cx, U(37), P(k.cord), 1)
      a.rect(cx - 1, U(36), 3, 2, P(k.whistle))
      a.dot(cx - 1, U(35), P('#5b616b'))
      // zinc on the nose
      a.rect(hx + pose.look - 1, hy + 3 + (pose.lookDown ? 1 : 0), 3, 2, P(k.zinc))
      return
    }
    default:
      return
  }
}

/**
 * What a costume carries on the bike, on the avatar's bike (side on, facing left, `g` the ground): only on one built
 * like the road bike, with a rack's place and a bottle cage (the shop's other bikes are drawn their own way).
 */
export function drawCostumeBike(a: Art, look: Look, cx: number, g: number): void {
  if (!carriesBikeKit(look.bike.frame)) return
  const c = shopCostume(look.jersey)
  const Sx = cx - 18
  if (c === 'suit') {
    // a rack over the back wheel, the briefcase on it
    const k = COSTUME_INK.suit
    a.line(Sx + 1, g - 26, Sx + 17, g - 26, P(k.rack), 1)
    a.line(Sx + 13, g - 26, Sx + 5, g - 12, P(k.rack), 1)
    a.rect(Sx + 3, g - 34, 13, 8, P(k.case))
    a.rect(Sx + 3, g - 27, 13, 1, P(k.caseD))
    a.line(Sx + 7, g - 35, Sx + 11, g - 35, P(k.caseD), 1)
    for (const x of [5, 13]) a.dot(Sx + x, g - 32, P(k.clasp))
  } else if (c === 'chef') {
    // the whisk in the bottle cage on the down tube, its wires up toward the bars
    const k = COSTUME_INK.chef
    a.line(Sx - 11, g - 14, Sx - 17, g - 17, P(k.cage), 1)
    a.line(Sx - 12, g - 16, Sx - 17, g - 18, P(k.handle), 1)
    a.line(Sx - 12, g - 15, Sx - 16, g - 17, P(k.handle), 1)
    for (const [x0, y0, x1, y1] of [[-18, -19, -21, -23], [-21, -23, -20, -27], [-18, -19, -18, -23], [-18, -23, -20, -27], [-18, -19, -20, -27]] as const) a.line(Sx + x0, g + y0, Sx + x1, g + y1, P(k.whisk), 1)
  }
}
