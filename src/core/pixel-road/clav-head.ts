// The secret rider's head. In 2D it is the approved photo itself (the Clav coach's own cut-out,
// renderer/src/coach/toon/heads/clav-nyfw-2026-head.webp with its jaw shut, -jaw.webp over it; Taryn Segal, Free Art
// License 1.3; see that folder's ATTRIBUTION.md), drawn sharp at the screen's own resolution over the pixel body, never
// pixelated: Ray's pick of December 2026, "a size up", 1.35 times the height of the pixel head it stands in for, its
// chin on the neck and centred on that head's box, its white sticker edge and all. Core says where it goes (`photoOver`,
// the sprite's and the figure's `photo`, the frame's `photos`); the renderer draws it (renderer/src/wardrobe/photo-head.ts).
//
// The pixel heads below are the same photo scaled down to the Pixel Road's size and the avatar's, nothing drawn by
// hand: only the fallback, wherever the photo isn't in yet (a page's first moments, a test with no images); from
// behind, the avatar shows the photo's outline in its hair (`PhotoBox.back`). Made by averaging each pixel's patch of
// the photo (its white edge left out, the darks weighted so the eyes and brows survive), a little more contrast, a
// dozen colours at most, and any colour in the pink band nudged to peach: Sir Loin is the only pink thing on the road
// (the photo itself keeps its own natural skin, as in 3D, untinted). In 3D the photo goes on a plane
// (extras-3d/riders.ts). Never in the iPhone build (catalog.ts, `secret`; the shop's `noPhone`).

/** A box in art px; fractions allowed, as the photo is drawn finer than the art. */
export interface PhotoBox {
  x: number
  y: number
  w: number
  h: number
  /** Seen from behind (the avatar turning round): the back of the head, the photo's outline turned round and all hair. */
  back?: true
}

/**
 * The approved photo: the head and the jaw (shut) on the same 288 px square, the jaw over the head, cut to the photo's
 * own opaque bounds (white edge included; measured from the files' alpha). The renderer crops it the same way.
 */
export const CLAV_PHOTO = { size: 288, crop: { x: 60, y: 6, w: 213, h: 279 } } as const

/** How much taller the photo is drawn than the pixel head it covers (Ray's pick: "the photo, a size up"). */
export const PHOTO_GROW = 1.35

/**
 * Where the face starts under the hair, as a share of the photo's height from its top (the forehead's first row, a
 * little over): what has to stay clear of the banner and the bubble. The hair above may go under them, as a hat's tip
 * does.
 */
export const PHOTO_FACE_TOP = 0.175

/**
 * The photo over a pixel head whose opaque box is `w` by `h` art px at (`x`, `y`): PHOTO_GROW times its height, in the
 * photo's own proportions, its bottom on the box's bottom row (the chin on the neck) and centred across the box.
 */
export function photoOver(x: number, y: number, w: number, h: number): PhotoBox {
  const ph = h * PHOTO_GROW
  const pw = (ph * CLAV_PHOTO.crop.w) / CLAV_PHOTO.crop.h
  return { x: x + w / 2 - pw / 2, y: y + h - ph, w: pw, h: ph }
}

/** The face's top in a photo box, art px (the hair is above it). */
export const photoFaceTop = (b: PhotoBox): number => b.y + b.h * PHOTO_FACE_TOP

export interface PixelHead {
  rows: readonly string[]
  pal: Readonly<Record<string, string>>
  /** The chin's column, where it sits over the neck. */
  chin: number
}

/** On the Pixel Road: 10 by 14, a size up from the rider's own head, as a caricature's is (the photo's fallback). */
export const CLAV_ROAD: PixelHead = {
  rows: [
    '...aaa....',
    '.baaaaaa..',
    '.bccdcbaa.',
    'cceegffca.',
    'bdeghgfeba',
    'bcchhdccba',
    'cccdfcceba',
    'dfeeffggcb',
    'egfddhhgd.',
    'effffhhfd.',
    'efefefgf..',
    '.egghhgf..',
    '.dfhhfe...',
    '..dddd....',
  ],
  pal: { a: '#201a16', b: '#483229', c: '#7c4c3c', d: '#9e604c', e: '#b47c5c', f: '#c48967', g: '#cc9574', h: '#d4a285' },
  chin: 4,
}

/** On the avatar, face on: 22 by 30, where the face and helmet go (the photo's fallback, and the head from behind). */
export const CLAV_AVATAR: PixelHead = {
  rows: [
    '........bbb...........',
    '.......bbaaaabb.......',
    '....baaaaaaaaaaaa.....',
    '..ebaaaaaaaaaaaaa.....',
    '..cbbbbbccccbbbaaaa...',
    '.jbbceeefggggfdcbbaa..',
    'lcbdeggfgiihhhgecbba..',
    'lccefhigiiiiiihgfcaab.',
    'lbdfdighijiiiiihgdbab.',
    '.bdgggijkkjiiiiigdbaab',
    '.adfgijlllkkiihhgecbbb',
    '.acccceklljecccdeecbab',
    '.bdggggjlljhgiigcedbab',
    '.bgdceffikhfdcfhiedbaa',
    'ecfcbgfdiiffcadfjgdbb.',
    '.eghjhdehhhfhihhjgecb.',
    '.gikihdhkhhiikkkjhe.e.',
    '.gjkkiffifikkkllkge...',
    '.giikkhdhchklllkkge...',
    '.fiikkhhkihklllkife...',
    '.fhikihhiiikllkkife...',
    '.ghiiighhhhikkkiifg...',
    '.ghhkffjllffkkikif....',
    '.gghkhfhhhhhklikif....',
    '.gfhkkkkkkkllkiihg....',
    '..fgikkkikllkihhg.....',
    '..gfgikkllkiihhgj.....',
    '...edhjlllkigggj......',
    '....eegiiigffg........',
    '......eddde...........',
  ],
  pal: { a: '#1b1511', b: '#30241e', c: '#5a362b', d: '#814835', e: '#8e5c4d', f: '#a95c48', g: '#ad785a', h: '#c28460', i: '#c78e6d', j: '#c2967c', k: '#d49d7d', l: '#d3a991' },
  chin: 8,
}
