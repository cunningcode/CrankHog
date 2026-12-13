// A coach off the bike, in the avatar's pixels: their hat (or their hair),
// and the face that makes them who they are (core/avatar/coaches.ts), drawn
// on the figure figure.ts has drawn. coachHead goes before the outline (it
// changes the silhouette: hats, ears, spikes, chins); coachDetails after it.
import { hex, mix, type Pixel } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import type { Pose } from './animate'
import type { Art } from './art'
import type { CoachFace } from './coaches'

const NIGHT = hex(BRAND.night)
const WHITE = hex('#ffffff')
const EYE = hex('#1b1d22')
const MOUTH = hex('#7a3b2e')
const shade = (c: Pixel, t = 0.28): Pixel => mix(c, NIGHT, t)
const light = (c: Pixel, t = 0.4): Pixel => mix(c, WHITE, t)

/** Whether the figure draws its own hair round the face for this coach (not for the bald and the hairless). */
export const coachHasHair = (f: CoachFace): boolean => f.hair !== 'bald' && f.hair !== 'none'

/** The hat or the top of the hair, ears, spikes and chins: everything that changes the silhouette. */
export function coachHead(body: Art, f: CoachFace, hx: number, hy: number, rx: number, skin: Pixel, hair: Pixel, back: boolean): void {
  const under = (rim: number) => (_x: number, y: number) => y <= rim
  if (f.chins && !back) body.ellipse(hx, hy + 9, 7, 3, skin)
  if (f.ears === 'trumpet')
    // low enough that the round icon keeps their outline
    for (const s of [-1, 1] as const) {
      body.rect(s < 0 ? hx - rx - 2 : hx + rx, hy - 7, 3, 3, skin)
      body.rect(s < 0 ? hx - rx - 4 : hx + rx + 2, hy - 10, 3, 3, skin)
    }
  // the hair on top, unless a hat sits there
  if (f.hat === 'none' || f.hat === 'sweatband' || f.hat === 'crown' || f.hat === 'laurel') {
    if (f.hair === 'buzz') body.ellipse(hx, hy - 4, rx, 8, hair, under(hy - 8))
    else if (f.hair === 'parting' || f.hair === 'tidy') body.ellipse(hx, hy - 5, rx + 0.5, 8, hair, under(hy - 6))
  }
  if (f.spikes) {
    body.poly(
      [
        [hx - 9, hy - 8],
        [hx - 7, hy - 15],
        [hx - 4, hy - 10],
        [hx - 1, hy - 17],
        [hx + 1, hy - 10],
        [hx + 4, hy - 16],
        [hx + 6, hy - 10],
        [hx + 8, hy - 14],
        [hx + 10, hy - 8],
      ],
      hex(f.spikes),
    )
  }
  const hat = hex(f.hatColour ?? '#5b616b')
  switch (f.hat) {
    case 'campaign':
      // the drill instructor's: a wide flat brim and a crown pinched into four dents
      body.poly(
        [
          [hx - 7, hy - 8],
          [hx - 6, hy - 16],
          [hx - 2, hy - 14],
          [hx, hy - 17],
          [hx + 2, hy - 14],
          [hx + 6, hy - 16],
          [hx + 7, hy - 8],
        ],
        hat,
      )
      body.ellipse(hx, hy - 7, 15, 1.8, hat)
      return
    case 'crown':
      body.poly(
        [
          [hx - 9, hy - 8],
          [hx - 9, hy - 16],
          [hx - 5, hy - 11],
          [hx, hy - 18],
          [hx + 5, hy - 11],
          [hx + 9, hy - 16],
          [hx + 9, hy - 8],
        ],
        hat,
      )
      return
    case 'safari':
      body.ellipse(hx, hy - 11, 8.5, 5.5, hat, under(hy - 7))
      body.ellipse(hx, hy - 7, 14.5, 1.8, hat)
      return
    case 'bucket':
      body.poly(
        [
          [hx - 9, hy - 6],
          [hx - 7, hy - 15],
          [hx + 7, hy - 15],
          [hx + 9, hy - 6],
        ],
        hat,
      )
      // the brim drooping all round
      body.poly(
        [
          [hx - 13, hy - 3],
          [hx - 10, hy - 7],
          [hx + 10, hy - 7],
          [hx + 13, hy - 3],
        ],
        hat,
      )
      return
    case 'sweatband':
      body.rect(hx - rx, hy - 9, rx * 2 + 1, 3, hat)
      return
    case 'santa': {
      // a red cone flopping over to the side, its white fur band and bobble in coachDetails
      const fur = hex(f.hatTrim ?? '#f4f4f0')
      body.poly(
        [
          [hx - 10, hy - 8],
          [hx - 7, hy - 15],
          [hx - 1, hy - 19],
          [hx + 6, hy - 19],
          [hx + 12, hy - 15],
          [hx + 13, hy - 11],
          [hx + 9, hy - 13],
          [hx + 8, hy - 8],
        ],
        hat,
      )
      body.rect(hx - 11, hy - 9, 23, 4, fur)
      body.ellipse(hx + 13, hy - 10, 2.5, 2.5, fur)
      return
    }
    case 'laurel':
      // a wreath of leaves round the brow, over the hair: in coachDetails, after the outline, so the leaves stay crisp
      return
  }
}

/** The toga's laurel wreath: leaves in pairs round the brow, meeting at the front (or the back, from behind). */
function laurel(body: Art, hx: number, hy: number, rx: number, leaf: Pixel, dark: Pixel, back: boolean): void {
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < 5; i++) {
      const x = hx + s * (rx - i * 2)
      const y = hy - 8 - Math.round(i * 0.6) + (back ? 1 : 0)
      body.rect(s < 0 ? x : x - 1, y, 2, 1, leaf)
      body.dot(x, y - 1, i % 2 === 0 ? dark : leaf)
    }
  }
  // the gold tie at the front
  if (!back) body.dot(hx, hy - 11, hex('#d9a82a'))
}

/** The face, and what's worn round it and under the chin: after the outline, so it stays crisp. */
export function coachDetails(body: Art, f: CoachFace, pose: Pose, hx: number, hy: number, rx: number, skin: Pixel, hair: Pixel, neckY: number, back: boolean): void {
  const hat = hex(f.hatColour ?? '#5b616b')
  const trim = f.hatTrim ? hex(f.hatTrim) : shade(hat, 0.35)
  // hats' bands and dents, front or back
  if (f.hat === 'campaign') {
    body.rect(hx - 6, hy - 10, 13, 1, trim)
    body.line(hx, hy - 16, hx, hy - 12, shade(hat, 0.3))
  } else if (f.hat === 'crown') {
    body.rect(hx - 8, hy - 10, 17, 1, shade(hat, 0.3))
    for (const dx of [-5, 0, 5]) body.dot(hx + dx, hy - 9 - (dx === 0 ? 3 : 0), trim)
    body.dot(hx - 6, hy - 13, light(hat))
  } else if (f.hat === 'safari') body.rect(hx - 8, hy - 9, 17, 2, trim)
  else if (f.hat === 'bucket') body.rect(hx - 8, hy - 8, 17, 1, trim)
  else if (f.hat === 'sweatband') body.rect(hx - rx, hy - 8, rx * 2 + 1, 1, trim)
  else if (f.hat === 'santa') body.rect(hx - 10, hy - 6, 21, 1, shade(hex(f.hatTrim ?? '#f4f4f0'), 0.18))
  else if (f.hat === 'laurel') laurel(body, hx, hy, rx, hat, trim, back)
  if (f.hair === 'parting' && f.hat === 'none') body.line(hx - 4, hy - 13, hx - 3, hy - 7, shade(hair, 0.45))
  if (f.hair === 'bald' && f.hat === 'none') body.rect(hx - 5, hy - 8, 2, 1, light(skin, 0.45))
  if (back) return

  const lx = pose.look
  const dy = pose.lookDown ? 1 : 0
  const brow = f.hair === 'bald' || f.hair === 'none' ? shade(skin, 0.45) : hair
  for (const s of [-1, 1] as const) {
    const ex = hx + s * 4 + lx - (s > 0 ? 1 : 0)
    const ey = hy - 1 + dy
    // brows
    switch (f.brows) {
      case 'flat':
        body.rect(ex - (s < 0 ? 1 : 0), ey - 3, 3, 1, brow)
        break
      case 'up':
        body.rect(ex - (s < 0 ? 1 : 0), ey - 5, 3, 1, brow)
        break
      case 'one-up':
        body.rect(ex - (s < 0 ? 1 : 0), s > 0 ? ey - 5 : ey - 3, 3, 1, brow)
        break
      case 'heavy':
        body.rect(ex - (s < 0 ? 2 : 0), ey - 4, 4, 2, brow)
        break
      case 'scowl':
        // down toward the nose: furious
        body.line(ex - (s < 0 ? 1 : -2), ey - 5, ex + (s < 0 ? 2 : -1), ey - 3, brow)
        break
    }
    // eyes, blinking like anyone's
    const shut = pose.eyes === 'closed' && f.eyes !== 'none'
    switch (shut ? 'closed' : f.eyes) {
      case 'open':
        body.rect(ex, ey, 2, 3, EYE)
        body.dot(ex, ey, WHITE)
        break
      case 'closed':
        body.rect(ex - (s < 0 ? 1 : 0), ey + 2, 3, 1, EYE)
        body.dot(ex - (s < 0 ? 1 : 0), ey + 1, EYE)
        body.dot(ex + (s < 0 ? 1 : 2), ey + 1, EYE)
        break
      case 'half':
        body.rect(ex, ey + 1, 2, 2, EYE)
        body.rect(ex - 1, ey, 4, 1, shade(skin, 0.35))
        break
      case 'slit':
        body.rect(ex - (s < 0 ? 1 : 0), ey + 1, 3, 1, EYE)
        break
      case 'mismatched':
        if (s < 0) {
          body.rect(ex - 1, ey - 1, 3, 4, WHITE)
          body.rect(ex, ey, 2, 2, EYE)
        } else body.rect(ex + 1, ey - 1, 1, 2, EYE)
        break
    }
    if (f.specs) {
      const frame = hex(f.specs.frame)
      if (f.specs.shape === 'round') body.ring(ex + 0.5, ey + 1, 2.5, frame)
      else {
        body.rect(ex - 2, ey - 1, 6, 1, frame)
        body.rect(ex - 2, ey + 3, 6, 1, frame)
        body.rect(ex - 2, ey - 1, 1, 5, frame)
        body.rect(ex + 3, ey - 1, 1, 5, frame)
      }
    }
  }
  if (f.specs) body.rect(hx - 1 + lx, hy, 2, 1, hex(f.specs.frame))

  const mx = hx + lx
  const my = hy + 7 + dy
  if (f.mouth !== 'none') body.dot(hx + lx, hy + 4 + dy, shade(skin, 0.25))
  if (f.moustache) body.rect(mx - 3, my - 2, 7, 2, hex(f.moustache))
  // an emote's mouth (a yawn, a shout of joy) wins over their own, but a coach with no mouth never gets one
  const mouth = f.mouth === 'none' ? 'none' : pose.mouth === 'yawn' || pose.mouth === 'open' || pose.mouth === 'shout' ? pose.mouth : f.mouth
  switch (mouth) {
    case 'smile':
      body.dot(mx - 2, my - 1, MOUTH)
      body.dot(mx + 2, my - 1, MOUTH)
      body.rect(mx - 1, my, 3, 1, MOUTH)
      break
    case 'grin':
      body.rect(mx - 2, my - 1, 5, 1, MOUTH)
      body.rect(mx - 1, my, 3, 1, MOUTH)
      body.rect(mx - 1, my - 1, 3, 1, WHITE)
      break
    case 'beam':
      body.rect(mx - 3, my - 1, 7, 2, MOUTH)
      body.rect(mx - 2, my - 1, 5, 1, WHITE)
      body.rect(mx - 1, my + 1, 3, 1, MOUTH)
      break
    case 'bellow':
      body.rect(mx - 2, my - 1, 5, 3, MOUTH)
      body.rect(mx - 1, my, 3, 1, shade(MOUTH, 0.5))
      break
    case 'smirk':
      body.rect(mx - 2, my, 3, 1, MOUTH)
      body.dot(mx + 1, my - 1, MOUTH)
      body.dot(mx + 2, my - 1, MOUTH)
      break
    case 'frown':
      body.rect(mx - 1, my - 1, 3, 1, MOUTH)
      body.dot(mx - 2, my, MOUTH)
      body.dot(mx + 2, my, MOUTH)
      break
    case 'straight':
      body.rect(mx - 2, my, 5, 1, MOUTH)
      break
    case 'scream':
      body.ellipse(mx, my + 1, 2.5, 2.5, MOUTH)
      for (const dx of [-2, 0, 2]) body.dot(mx + dx, my - 1, WHITE)
      break
    case 'snaggle':
      body.rect(mx - 3, my, 7, 1, MOUTH)
      body.dot(mx + 1, my - 1, WHITE)
      break
    case 'yawn':
      body.ellipse(mx, my, 1.4, 2, MOUTH)
      break
    case 'open':
      body.rect(mx - 1, my - 1, 3, 2, MOUTH)
      break
    case 'shout':
      // wide open, teeth showing along the top, the throat dark
      body.rect(mx - 2, my - 1, 5, 4, MOUTH)
      body.rect(mx - 1, my, 3, 2, shade(MOUTH, 0.55))
      body.rect(mx - 1, my - 1, 3, 1, WHITE)
      break
  }
  if (f.chins) body.rect(hx - 4, hy + 10, 9, 1, shade(skin, 0.25))
  if (f.sweat) {
    const drop = hex('#9fd0f0')
    body.rect(hx + 8, hy - 5, 2, 2, drop)
    body.dot(hx + 8, hy - 6, drop)
  }
  if (f.headset) {
    const dark = hex('#1b1d22')
    body.rect(hx - rx - 1, hy - 2, 2, 4, dark)
    body.line(hx - rx, hy + 2, mx - 4, my - 1, dark)
    body.rect(mx - 5, my - 2, 2, 2, dark)
  }
  if (f.neck) {
    const c = hex(f.neck.colour)
    if (f.neck.kind === 'bowtie') {
      body.poly(
        [
          [hx - 4, neckY - 1],
          [hx, neckY + 1],
          [hx - 4, neckY + 3],
        ],
        c,
      )
      body.poly(
        [
          [hx + 4, neckY - 1],
          [hx, neckY + 1],
          [hx + 4, neckY + 3],
        ],
        c,
      )
      body.rect(hx - 1, neckY, 2, 2, shade(c, 0.3))
    } else if (f.neck.kind === 'tie') {
      body.rect(hx - 1, neckY, 3, 2, c)
      body.line(hx, neckY + 2, hx, neckY + 11, c, 2)
      body.dot(hx, neckY + 12, c)
    } else {
      // an open collar: the shirt's points, skin in the V between
      body.poly(
        [
          [hx - 2, neckY],
          [hx + 2, neckY],
          [hx, neckY + 4],
        ],
        skin,
      )
      for (const s of [-1, 1] as const)
        body.poly(
          [
            [hx + s * 2, neckY - 1],
            [hx + s * 5, neckY - 1],
            [hx + s * 3, neckY + 3],
          ],
          c,
        )
    }
  }
}
