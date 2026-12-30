// The minutes ladder's extras on the avatar, face on: hats over the helmet, what
// goes on the face, and what's strapped to the back, peeking out behind the
// shoulders (or on the back itself when the avatar turns round). The Pixel
// Road's are side on (pixel-road/extras/); these are the same things from the
// front, in the same colours. Pets, trails, auras and bike bits stay on the
// road for now.
//
// (hx, hy) is the middle of the face (it's 11 across each way, the helmet's top
// 19 above); `U(o)` is the row `o` up the body from the feet (shoulders 46, the
// hem 25).
import { BELLY, BONE, COACH_INK, darken, HIDE, HIDE_DARK, shopCostume, SUIT, type JerseyLook, type Look } from '../wardrobe'
import { hex, type Pixel } from '../pixel-road/color'
import { mhash } from '../pixel-road/extras/pen'
import { SHIELD } from '../pixel-road/extras/rider'
import type { Art } from './art'
import { costumeTorso } from './costumes'

const P = (c: string): Pixel => hex(c)
const C = {
  white: P('#f4f4f0'),
  shade: P('#c9d1dc'),
  ink: P('#1b1d22'),
  gold: P('#f2c230'),
  goldD: P('#b8862b'),
  red: P('#e0383b'),
  redD: P('#a8212b'),
  orange: P('#ff7a1a'),
  steel: P('#d9dde3'),
  steelD: P('#9aa3ad'),
  leather: P('#5a3a1e'),
  wood: P('#b07a45'),
  woodD: P('#7a5230'),
  green: P('#37b858'),
  cyan: P('#5ff2ff'),
  hair: P('#3b2518'),
  yellow: P('#ffe27a'),
}

interface Sword {
  blade: Pixel
  edge?: Pixel
  grip: Pixel
  pommel: Pixel
  guard: Pixel
  /** How much of the blade shows under the far hip, and its width. */
  len: number
  w: number
}
const SWORDS: Record<'sword-wood' | 'sword' | 'greatsword' | 'legend', Sword> = {
  'sword-wood': { blade: C.wood, edge: P('#d9a46a'), grip: P('#e8ecf0'), pommel: C.woodD, guard: C.woodD, len: 4, w: 3 },
  sword: { blade: C.steel, edge: C.white, grip: C.leather, pommel: C.gold, guard: C.goldD, len: 7, w: 3 },
  greatsword: { blade: P('#4a4f5c'), edge: P('#ff8a3a'), grip: C.ink, pommel: C.red, guard: P('#7a1520'), len: 10, w: 4 },
  legend: { blade: P('#e8fbff'), edge: C.cyan, grip: P('#2a2f3c'), pommel: C.cyan, guard: C.gold, len: 11, w: 4 },
}

/**
 * A sword across the back, face on: the hilt over one shoulder (`s` is which, on the screen) and the point out below
 * the other hip; the body hides the rest.
 */
function sword(a: Art, o: Sword, s: 1 | -1, cx: number, U: (o: number) => number, t: number): void {
  const top: [number, number] = [cx + s * 9, U(57)]
  const guard: [number, number] = [cx + s * 6, U(51)]
  const tip: [number, number] = [cx - s * (13 + o.len * 0.3), U(22 - o.len)]
  a.line(guard[0], guard[1], tip[0], tip[1], o.blade, o.w)
  if (o.edge) a.line(guard[0] - s, guard[1] + 2, tip[0] + s, tip[1] - 2, o.edge, 1)
  a.line(top[0], top[1], guard[0], guard[1], o.grip, 2)
  a.rect(top[0] - 1, top[1] - 2, 3, 2, o.pommel)
  a.line(guard[0] - 4, guard[1] - 2, guard[0] + 4, guard[1] + 2, o.guard, 2)
  if (o === SWORDS.greatsword)
    for (let k = 0; k < 6; k++) {
      const x = tip[0] + s * k * 1.2
      const h = 2 + Math.floor(mhash(k, t) * 4)
      a.line(x, tip[1] - 1, x, tip[1] - 1 - h, k % 2 ? C.yellow : C.orange, 1)
    }
  // (the avatar ticks 12.5 times a second: its lights change about once a second, as nothing flashes)
  if (o === SWORDS.legend) for (let k = 0; k < 3; k++) a.dot(tip[0] + s * (k * 3 + 2), tip[1] - k * 3 - 2, (k + Math.floor(t / 13)) % 2 ? C.white : C.cyan)
}

/** What's on the back, behind the body face on (drawn first), or over the back when the avatar has turned round. */
export function drawBackExtra(a: Art, look: Look, cx: number, U: (o: number) => number, back: boolean, t = 0): void {
  const k = look.back.kind
  const s: 1 | -1 = back ? -1 : 1
  switch (k) {
    case 'none':
      return
    case 'sword-wood':
    case 'sword':
    case 'greatsword':
    case 'legend':
      sword(a, SWORDS[k], s, cx, U, t)
      return
    case 'twin':
      sword(a, SWORDS.sword, 1, cx, U, t)
      sword(a, SWORDS.sword, -1, cx, U, t)
      return
    case 'bat':
      // the fat end over one shoulder, tapering to the knob under the other hip
      a.line(cx + s * 11, U(62), cx - s * 3, U(42), C.wood, 5)
      a.line(cx - s * 3, U(42), cx - s * 11, U(25), C.wood, 3)
      a.dot(cx - s * 12, U(24), C.woodD)
      a.line(cx + s * 9, U(60), cx + s * 4, U(52), P('#d9a46a'), 1)
      return
    case 'shield': {
      // round and as wide as the shoulders: its leather inside from the front, its face and the red lambda from behind
      const [y, r] = [U(38), 19]
      a.ellipse(cx, y, r, r, P(SHIELD.bronze))
      a.ellipse(cx, y, r - 2, r - 2, P(SHIELD.dark))
      a.ellipse(cx, y, r - 3, r - 3, P(back ? SHIELD.bronze : SHIELD.inside))
      if (!back) return
      for (const d of [-1, 1]) a.line(cx, y - 10, cx + d * 7, y + 10, P(SHIELD.red), 3)
      a.line(cx - 11, y - 9, cx - 7, y - 13, P(SHIELD.lit), 1)
      return
    }
    case 'baguette':
      a.line(cx + s * 10, U(60), cx - s * 12, U(24), P('#d9a050'), 4)
      for (let i = 0; i < 4; i++) a.rect(cx + s * (8 - i * 5), U(56 - i * 9), 2, 1, P('#f2d29b'))
      return
    case 'shell':
      a.ellipse(cx, U(36), 14, 13, P('#4f7a3a'))
      a.ellipse(cx, U(36), 14, 13, P('#2f4f24'), (x, y) => (x + y) % 5 === 0)
      for (const d of [-1, 1]) a.line(cx + d * 14, U(28), cx + d * 14, U(44), P('#c9b37a'), 1)
      return
    case 'hero-cape': {
      // the shop's superhero cape: purple, cut in three points at the hem, a gold collar standing up behind the neck,
      // and from behind its emblem, a gold diamond with the bolt across it
      const w = Math.round(Math.sin(t * 0.7) * 1.5)
      const cloth = P('#5b2fa8')
      a.poly(
        [
          [cx - 11, U(47)],
          [cx + 11, U(47)],
          [cx + 18 + w, U(2)],
          [cx + 11, U(7)],
          [cx + 6 + w, U(1)],
          [cx, U(6)],
          [cx - 6 + w, U(1)],
          [cx - 11, U(7)],
          [cx - 18 + w, U(2)],
        ],
        back ? cloth : P('#3d1d78'),
      )
      if (back) {
        const y = U(32)
        a.poly(
          [
            [cx, y - 6],
            [cx + 6, y],
            [cx, y + 6],
            [cx - 6, y],
          ],
          C.gold,
        )
        a.line(cx + 2, y - 4, cx - 2, y, P('#c8102e'), 2)
        a.line(cx - 2, y, cx + 2, y, P('#c8102e'), 1)
        a.line(cx + 2, y, cx - 2, y + 4, P('#c8102e'), 2)
      }
      // the collar, either side of the neck
      for (const d of [-1, 1]) a.poly([[cx + d * 5, U(46)], [cx + d * 11, U(46)], [cx + d * 10, U(52)], [cx + d * 6, U(51)]], C.gold)
      return
    }
    case 'cape': {
      const w = Math.sin(t * 0.7) * 1.5
      a.poly(
        [
          [cx - 10, U(46)],
          [cx + 10, U(46)],
          [cx + 15 + w, U(4)],
          [cx + 5, U(6)],
          [cx - 5 + w, U(4)],
          [cx - 15, U(6)],
        ],
        back ? P('#c8102e') : P('#8f0b20'),
      )
      return
    }
    case 'jetpack':
      for (const d of [-1, 1]) {
        a.rect(cx + d * 13 - 3, U(49), 6, 18, P('#c9ccd1'))
        a.rect(cx + d * 13 - 3, U(42), 6, 2, C.red)
        a.rect(cx + d * 13 - 2, U(31), 4, 2, P('#2a2f3c'))
        for (let i = 0; i < 4; i++) a.dot(cx + d * 13 + (mhash(i, t) > 0.5 ? 1 : -1) * (i % 2), U(29 - i), i < 2 ? C.yellow : C.orange)
      }
      return
    case 'egg': {
      const x = cx + s * 11
      const y = U(53)
      a.ellipse(x, y, 5, 7, P('#efe6cf'))
      for (const [dx, dy] of [
        [-2, -3],
        [2, -1],
        [-1, 2],
        [2, 3],
      ] as const)
        a.dot(x + dx, y + dy, P('#5f8f4a'))
      const cracks = 1 + Math.min(4, look.back.grow ?? 0)
      for (let i = 0; i < cracks; i++) a.dot(x - 2 + i, y - 4 + (i % 2) * 2 + i, P('#6b5a3a'))
      return
    }
    case 'wings': {
      const f = Math.sin(t * 0.35) * 3
      for (const d of [-1, 1]) {
        a.poly(
          [
            [cx + d * 6, U(46)],
            [cx + d * 26, U(64 + f)],
            [cx + d * 36, U(58 + f)],
            [cx + d * 32, U(44)],
            [cx + d * 26, U(34)],
            [cx + d * 16, U(30)],
          ],
          C.white,
        )
        for (let i = 1; i < 4; i++) a.line(cx + d * 8, U(44), cx + d * (14 + i * 6), U(36 + i * 7 + f / 2), C.shade, 1)
      }
      return
    }
  }
}

/** A hat over the helmet: its shape, drawn before the head's outline. */
export function drawHatExtra(a: Art, look: Look, hx: number, hy: number, t = 0): void {
  const top = hy - 18
  switch (look.hat.kind) {
    case 'none':
      return
    case 'party':
      for (let y = 0; y < 16; y++) {
        const w = Math.round((16 - y) * 0.42)
        a.rect(hx - w, top - y, w * 2 + 1, 1, Math.floor(y / 3) % 2 ? C.gold : C.red)
      }
      a.ellipse(hx, top - 17, 2, 2, C.white)
      return
    case 'cone':
      for (let y = 0; y < 20; y++) {
        const w = Math.round(2 + (20 - y) * 0.38)
        a.rect(hx - w, top + 1 - y, w * 2 + 1, 1, y === 7 || y === 8 || y === 13 || y === 14 ? C.white : C.orange)
      }
      a.rect(hx - 12, top + 1, 25, 2, P('#c45a10'))
      return
    case 'foil':
      for (let y = 0; y < 14; y++) {
        const w = Math.round((14 - y) * 0.7)
        for (let x = -w; x <= w; x++) a.dot(hx + x, top + 1 - y, mhash(x + 30, y) < 0.33 ? P('#f4f4f0') : mhash(x, y + 9) < 0.5 ? P('#c9ccd1') : P('#8a94a8'))
      }
      return
    case 'viking':
      for (const d of [-1, 1]) {
        a.line(hx + d * 10, hy - 11, hx + d * 16, hy - 15, P('#efe6cf'), 3)
        a.line(hx + d * 16, hy - 15, hx + d * 18, hy - 24, P('#efe6cf'), 2)
        a.dot(hx + d * 18, hy - 25, P('#c9b37a'))
      }
      return
    case 'mullet': {
      // out the back of the helmet, either side of the neck, to the shoulders
      const w = Math.round(Math.sin(t * 0.8))
      for (const d of [-1, 1]) a.poly(
          [
            [hx + d * 9, hy + 2],
            [hx + d * 13, hy + 2],
            [hx + d * (15 + w), hy + 14],
            [hx + d * 10, hy + 12],
          ],
          C.hair,
        )
      return
    }
    case 'chef':
      a.rect(hx - 9, top - 9, 19, 10, C.white)
      a.ellipse(hx, top - 13, 12, 7, C.white)
      a.rect(hx - 9, top - 1, 19, 2, C.shade)
      for (const x of [-5, 0, 5]) a.dot(hx + x, top - 14, C.shade)
      return
    case 'devil':
      for (const d of [-1, 1]) {
        a.poly(
          [
            [hx + d * 5, top + 2],
            [hx + d * 10, top + 2],
            [hx + d * 10, top - 7],
          ],
          P('#d7263d'),
        )
        a.dot(hx + d * 9, top - 3, P('#8f0b20'))
      }
      return
    case 'top':
      a.rect(hx - 14, top, 29, 2, C.ink)
      a.rect(hx - 9, top - 20, 19, 20, C.ink)
      a.rect(hx - 9, top - 4, 19, 3, C.red)
      a.rect(hx - 7, top - 19, 1, 14, P('#3a3d44'))
      return
    case 'unicorn':
      for (let y = 0; y < 16; y++) {
        const w = Math.max(0, Math.round((16 - y) * 0.16))
        a.rect(hx - w, hy - 13 - y, w * 2 + 1, 1, y % 4 === 1 ? C.gold : P('#f4f1e6'))
      }
      return
    case 'wizard': {
      const f = Math.round(Math.sin(t * 0.6))
      a.rect(hx - 16, top, 33, 2, P('#3b2a7a'))
      a.poly(
        [
          [hx - 10, top],
          [hx + 10, top],
          [hx + 4, top - 14],
          [hx - 6 + f, top - 24],
          [hx - 2, top - 12],
        ],
        P('#3b2a7a'),
      )
      a.rect(hx - 10, top - 2, 21, 1, C.gold)
      for (const [x, y] of [
        [-3, -6],
        [3, -9],
        [-1, -14],
      ] as const)
        a.dot(hx + x, top + y, C.gold)
      return
    }
    case 'crown':
      a.rect(hx - 10, top - 3, 21, 4, C.gold)
      for (const x of [-10, -5, 0, 5, 10]) a.poly(
          [
            [hx + x - 2, top - 2],
            [hx + x + 2, top - 2],
            [hx + x, top - 8],
          ],
          C.gold,
        )
      a.rect(hx - 10, top, 21, 1, C.goldD)
      a.dot(hx, top - 2, C.red)
      for (const d of [-1, 1]) a.dot(hx + d * 6, top - 2, P('#2997fe'))
      return
    case 'cappuccino':
      // the saucer on the helmet, the cup widening up to the foam, its handle off to one side
      a.rect(hx - 11, top - 1, 23, 2, P('#e2e4e8'))
      for (let y = 0; y < 6; y++) {
        const w = 6 + Math.round(y * 0.4)
        a.rect(hx - w, top - 2 - y, w * 2 + 1, 1, y === 0 ? C.shade : C.white)
      }
      a.ellipse(hx, top - 8, 8, 1, P('#f3e3c6'))
      for (const d of [-1, 1]) a.dot(hx + d * 8, top - 8, P('#8a5a33'))
      a.ring(hx + 10, top - 4, 2, C.shade)
      return
    case 'halo': {
      const b = Math.round(Math.sin(t * 0.4))
      for (let x = -11; x <= 11; x++) {
        const y = Math.round(Math.sqrt(Math.max(0, 1 - (x * x) / 121)) * 3)
        a.dot(hx + x, top - 8 + b - y, C.yellow)
        a.dot(hx + x, top - 8 + b + y, C.gold)
      }
      return
    }
    case 'duck': {
      // the shop's rubber duck, sitting on the helmet's crown and looking out at you
      const wob = Math.round(Math.sin(t * 0.9))
      a.ellipse(hx, top - 3, 9, 5, DUCK.y)
      a.ellipse(hx, top, 8, 2, DUCK.d)
      for (const d of [-1, 1]) a.ellipse(hx + d * 7, top - 3, 2, 3, DUCK.d)
      a.ellipse(hx + wob, top - 11, 5, 5, DUCK.y)
      a.ellipse(hx + wob, top - 9, 3, 1.5, DUCK.o)
      for (const d of [-1, 1]) a.dot(hx + wob + d * 2, top - 13, C.ink)
      return
    }
    case 'beanie':
      // the shop's propeller beanie: its shape over the helmet here, its stripes after the helmet's details (drawHatOver)
      beanie(a, hx, hy, t, false)
      return
    case 'googly': {
      // the shop's googly eyes, stuck on the helmet's front over the real ones; the pupils wander
      const roll = Math.round(Math.sin(t * 0.9) * 1.4)
      for (const d of [-1, 1]) {
        a.ellipse(hx + d * 6, top + 7, 4, 4, C.ink)
        a.ellipse(hx + d * 6, top + 7, 3, 3, C.white)
        a.ellipse(hx + d * 6 + roll, top + 8, 1, 1, C.ink)
      }
      return
    }
  }
}

/** The rubber duck's yellow, its shade and its beak. */
const DUCK = { y: P('#ffd23f'), d: P('#e0a81e'), o: P('#ec7a1c') }
const BEANIE_STRIPES = ['#e0383b', '#f2c230', '#2456c9', '#37b858'].map(P)

/**
 * The propeller beanie pulled down over the helmet to the brow, in stripes up to a button, a stalk and a propeller as
 * wide as the helmet, turning with `t`. `stripes` paints the stripes over what the helmet's details put on it.
 */
function beanie(a: Art, hx: number, hy: number, t: number, stripes: boolean): void {
  // the band round the brow, then two rows of each colour up to the crown
  const stripe = (y: number) => (y >= hy - 7 ? -1 : Math.floor((hy - 8 - y) / 2) % BEANIE_STRIPES.length)
  a.ellipse(hx, hy - 7, 14, 12.5, P('#1b2a4a'), (_x, y) => y <= hy - 6 && stripe(y) < 0)
  BEANIE_STRIPES.forEach((c, i) => a.ellipse(hx, hy - 7, 14, 12.5, c, (_x, y) => y <= hy - 6 && stripe(y) === i))
  if (stripes) return
  const top = hy - 20
  a.rect(hx - 1, top - 1, 3, 2, P('#f2c230'))
  a.rect(hx, top - 4, 1, 3, P('#2a2f3c'))
  const half = [14, 9, 2, 9][Math.floor(t * 0.3) % 4]!
  a.rect(hx - half, top - 6, half, 2, C.red)
  a.rect(hx + 1, top - 6, half, 2, P('#2456c9'))
  a.rect(hx - 1, top - 6, 3, 2, P('#f2c230'))
}

/** What a hat paints over the helmet's details, inside the outline: the beanie's stripes. */
export function drawHatOver(a: Art, look: Look, hx: number, hy: number, t = 0): void {
  if (look.hat.kind === 'beanie') beanie(a, hx, hy, t, true)
}

/** The foam finger's foam, its shadow side and the "1" printed on it. */
export const FOAM = { foam: P('#ffd23f'), shade: P('#e0a81e'), print: P('#1b2a4a') }

/**
 * The shop's giant foam finger on a hand at (x, y), the finger up (`lean` tips it over, -1 to 1, as the hand waves),
 * the foam sleeve back down the forearm from `el`. Drawn in place of the hand, on the arms' layer.
 */
export function foamFinger(a: Art, el: readonly [number, number], x: number, y: number, lean: number): void {
  a.line(el[0], el[1], x, y, FOAM.foam, 4)
  a.rect(x - 3, y - 3, 7, 7, FOAM.foam)
  a.rect(x + 2, y - 2, 2, 5, FOAM.shade)
  const tip: [number, number] = [x + lean * 5, y - 17]
  a.line(x, y - 3, tip[0], tip[1], FOAM.foam, 3)
  a.rect(x - 3, y + 1, 2, 2, FOAM.shade)
  // a "1" on the mitt
  a.rect(x, y - 2, 1, 4, FOAM.print)
  a.dot(x - 1, y - 1, FOAM.print)
}

/** The beard and the mullet are shapes (outlined with the head); everything else on the face goes on after it. */
export function drawFaceShape(a: Art, look: Look, hx: number, hy: number, t = 0): void {
  if (look.face.kind !== 'beard') return
  const w = Math.round(Math.sin(t * 0.8))
  const L = 20 + (look.face.grow ?? 0)
  a.poly(
    [
      [hx - 9, hy + 4],
      [hx + 9, hy + 4],
      [hx + 6, hy + L * 0.6],
      [hx + w, hy + L],
      [hx - 6, hy + L * 0.6],
    ],
    P('#eef1f5'),
  )
  a.line(hx - 2, hy + 9, hx + w, hy + L - 3, C.shade, 1)
}

/**
 * A friend's prank (core/hogbucks/tray.ts): a big handlebar mustache in black marker pen under the nose, curled up at
 * both ends, over whatever's worn on the face.
 */
export function drawMarkerMustache(a: Art, hx: number, hy: number): void {
  const ink = P('#1b1410')
  a.rect(hx - 5, hy + 4, 11, 2, ink)
  a.rect(hx - 1, hy + 3, 3, 1, ink)
  for (const d of [-1, 1]) {
    a.dot(hx + d * 6, hy + 3, ink)
    a.dot(hx + d * 7, hy + 3, ink)
    a.dot(hx + d * 7, hy + 2, ink)
    a.dot(hx + d * 8, hy + 1, ink)
  }
}

/** What's worn on the face, inside the head's outline: a moustache, specs, a monocle, laser eyes. */
export function drawFaceExtra(a: Art, look: Look, hx: number, hy: number, t = 0): void {
  switch (look.face.kind) {
    case 'handlebar':
      a.rect(hx - 5, hy + 4, 11, 2, C.hair)
      for (const d of [-1, 1]) {
        a.dot(hx + d * 6, hy + 3, C.hair)
        a.dot(hx + d * 7, hy + 2, C.hair)
      }
      return
    case '3d':
      a.rect(hx - 9, hy - 3, 19, 1, C.white)
      for (const d of [-1, 1]) {
        a.rect(hx + d * 4 - (d < 0 ? 2 : 1), hy - 2, 4, 4, C.white)
        a.rect(hx + d * 4 - (d < 0 ? 1 : 0), hy - 1, 2, 2, d < 0 ? C.red : P('#2fc4e8'))
      }
      return
    case 'monocle':
      a.ring(hx + 4, hy, 3, C.gold)
      for (let i = 0; i < 6; i++) a.dot(hx + 7 + (i % 2), hy + 3 + i * 2, C.goldD)
      return
    case 'tape':
      a.rect(hx - 4, hy + 4, 9, 3, P('#eee7d6'))
      a.line(hx - 4, hy + 4, hx + 4, hy + 6, P('#cfc4ab'), 1)
      return
    case 'lasers':
      for (const d of [-1, 1]) {
        a.rect(hx + d * 4 - (d > 0 ? 1 : 0), hy - 1, 2, 3, P('#e8231f'))
        a.dot(hx + d * 4 - (d > 0 ? 1 : 0), hy - 1, Math.floor(t / 13) % 2 === 0 ? P('#fff6e8') : C.red)
      }
      return
    default:
      return
  }
}

/**
 * A costume's colour on the avatar's jersey at (x across from the middle, o up from the feet), or null for another
 * jersey; `back` from behind (a shop costume's front isn't its back).
 */
export function costumeAt(j: JerseyLook, x: number, o: number, arm: boolean, skin = '#efb98f', back = false): Pixel | null {
  const X = Math.abs(x)
  switch (j.pattern) {
    case 'hivis':
      // a vest over the rider's own blue sleeves, two silver bands round it
      if (arm) return P('#1e59cd')
      return (o >= 30 && o <= 31) || (o >= 37 && o <= 38) ? P('#e8ecf0') : P('#c8f02a')
    case 'hawaiian': {
      const h = mhash(x + 50, o + 80)
      if (h < 0.14) return P('#f2c230')
      if (h < 0.24) return P('#f4f4f0')
      if (h < 0.32) return P('#e0383b')
      if (h < 0.42) return P('#2fa35a')
      return P('#127f86')
    }
    case 'muscles': {
      // painted on, in the rider's own skin
      const base = P(skin)
      const line = P(darken(skin, 0.82))
      if (arm) return o % 5 === 0 ? line : base
      if (o === 39 - (X > 4 ? 1 : 0) && X < 8) return line
      if (x === 0 && o >= 28 && o < 39) return line
      if ((o === 31 || o === 34) && X <= 3) return line
      return base
    }
    case 'tux':
      if (arm) return P('#15161a')
      if (o >= 43 && X <= 2) return x === 0 ? C.ink : P('#c8102e')
      if (o >= 27 && X <= (o - 25) * 0.33) return x === 0 && o % 3 === 0 ? C.ink : P('#f4f4f0')
      return P('#15161a')
    case 'skeleton': {
      // the black suit: the breastbone, ribs either side of it, the pelvis's rim; bare bone arms
      if (arm) return P(BONE)
      if (o === 26 && X >= 2 && X <= 7) return P(BONE)
      if (x === 0 && o >= 30 && o <= 44) return P(BONE)
      if (o >= 31 && o <= 43 && X >= 2 && X <= 8 - Math.max(0, 37 - o) * 0.25 && (o - X * 0.3 - 31) % 3 < 1) return P(BONE)
      return P(SUIT)
    }
    case 'hog-rider':
      // the hog's hide, bristly all over, its belly paler (from behind, figure.ts adds the stripe down its back)
      if (!arm && !back && (X / 6.5) ** 2 + ((o - 33) / 7.5) ** 2 < 1) return P(BELLY)
      return mhash(x + 40, o + (arm ? 90 : 0)) < 0.14 ? P(HIDE_DARK) : P(HIDE)
    case 'surcoat':
      if (arm) return (x + o) % 2 ? P('#b9c0c8') : P('#6d747c')
      if (o === 26 || o === 27) return P('#5a3a1e')
      // a gold chevron, point down at the middle (never a cross: Ray's call)
      if (X <= 9 && Math.abs(o - (32 + X * 0.9)) < 1.3) return P('#f2c230')
      return P('#7a1f2e')
    // the Hogbucks shop's coach outfits (core/hogbucks/coach-shop.ts; colours in COACH_INK)
    case 'tracksuit': {
      const k = COACH_INK.tracksuit
      // white stripes down the outside of each sleeve and down each side, a silver zip, ribbed cuffs at the hem and collar
      if (arm) return X >= 11 ? P(k.stripe) : P(k.base)
      if (X === 6 && o >= 27 && o <= 44) return P(k.stripe)
      if (o <= 26 || o >= 45) return P(k.dark)
      if (x === 0 && !back) return P(k.zip)
      return P(k.base)
    }
    case 'toga': {
      const k = COACH_INK.toga
      // over the left shoulder (the left of the screen face on), the right one bare; a purple border along the drape and a
      // gold belt; folds down the cloth
      const left = back ? x > 0 : x < 0
      if (arm) return left ? P(k.cloth) : P(skin)
      const edge = (back ? -x : x) - (9 - (o - 25) * 0.75)
      if (edge > 1.2) return P(skin)
      if (edge > -0.6) return P(k.border)
      if (o === 30 || o === 31) return P(k.belt)
      return (x + 40) % 3 === 0 ? P(k.fold) : P(k.cloth)
    }
    case 'guard': {
      const k = COACH_INK.guard
      // a yellow vest, the neck in deep red, a whistle on a cord down the chest; bare arms
      if (arm) return P(skin)
      if (o >= 44) return P(k.red)
      if (!back && o >= 37 && Math.abs(X - (o - 37) * 0.4) < 0.6) return P(k.red)
      if (!back && (o === 35 || o === 36) && X <= 1) return P(k.whistle)
      return P(k.top)
    }
    case 'santa': {
      const k = COACH_INK.santa
      // white fur at the hem, down the front and round the collar; a black belt and its gold buckle
      if (arm) return P(k.red)
      if (o <= 27 || o >= 45) return P(k.fur)
      if (o === 29 || o === 30) return X <= 1 && !back ? P(k.buckle) : P(k.belt)
      if (X <= 1 && !back) return P(k.fur)
      return P(k.red)
    }
    default: {
      // the Hogbucks shop's (costumes.ts)
      const shop = shopCostume(j)
      return shop ? costumeTorso(shop, x, o, arm, skin, back) : null
    }
  }
}

