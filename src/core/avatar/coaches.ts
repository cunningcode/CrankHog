import { NO_EXTRAS, type BikeLook, type BodyLook, type EyewearLook, type HelmetLook, type JerseyLook, type Look, type PantsLook } from '../wardrobe'

// The coaches drawn as characters (not the real people and animals, who keep
// their photo caricatures), as avatars: on the bike, a look like any rider's
// (their own kit, colours and body, a helmet on), so they ride beside you on
// the Pixel Road and in 3D in the avatar's style; off it, in their icon and
// standing, their own hat and the face that makes them who they are.
//
// Their colours are their own and keep the rule for whoever rides beside you
// (pixel-road/colour-rules.ts): never the rider's Stayer Blue (the coach never
// looks like you), and nothing pink or red that leans pink (that's Sir Loin's).

export type CoachHat =
  | 'none'
  | 'campaign'
  | 'crown'
  | 'sweatband'
  | 'safari'
  | 'bucket'
  // what the Hogbucks shop's coach outfits bring (coach-outfits.ts): Santa's hat, the toga's laurel wreath
  | 'santa'
  | 'laurel'

/** What makes a coach's face theirs, drawn off the bike (core/avatar/figure.ts). */
export interface CoachFace {
  hat: CoachHat
  /** The hat's colour, and a band or stripe round it. */
  hatColour?: string
  hatTrim?: string
  /** Bare-headed (no hat), how the hair sits. */
  hair: 'buzz' | 'parting' | 'tidy' | 'bald' | 'none'
  brows: 'flat' | 'up' | 'one-up' | 'heavy' | 'scowl' | 'none'
  eyes: 'open' | 'closed' | 'half' | 'slit' | 'mismatched' | 'none'
  mouth: 'smile' | 'grin' | 'beam' | 'bellow' | 'smirk' | 'frown' | 'straight' | 'scream' | 'snaggle' | 'none'
  specs?: { shape: 'round' | 'square'; frame: string }
  moustache?: string
  neck?: { kind: 'bowtie' | 'tie' | 'collar'; colour: string }
  headset?: boolean
  sweat?: boolean
  ears?: 'trumpet'
  spikes?: string
  chins?: boolean
  /** A wider build. */
  wide?: boolean
}

export interface CoachAvatar {
  look: Look
  face: CoachFace
}

const helmet = (shell: string, trim: string, shape: HelmetLook['shape'] = 'road'): HelmetLook => ({ shape, shell, trim })
const jersey = (pattern: JerseyLook['pattern'], base: string, trim: string[] = [], cape?: string): JerseyLook => ({ pattern, base, trim, ...(cape ? { cape } : {}) })
const pants = (pattern: PantsLook['pattern'], base: string, trim = base, socks = '#f1f1ee'): PantsLook => ({ pattern, base, trim, socks })
const bike = (frame: BikeLook['frame'], colour: string, trim: string, wheels: BikeLook['wheels'] = 'spoked'): BikeLook => ({ frame, colour, trim, wheels })
const body = (sex: BodyLook['sex'], skin: string, hair: string): BodyLook => ({ sex, skin, hair })
const NO_SHADES: EyewearLook = { shape: 'none', frame: '#1b1d22', lens: '#1b1d22' }
const shades = (frame: string, lens = '#cfe0ec'): EyewearLook => ({ shape: 'round', frame, lens })

export const COACH_AVATARS = {
  'drill-sergeant': {
    look: { helmet: helmet('#4b5320', '#c2b280'), jersey: jersey('band', '#4b5320', ['#c2b280']), pants: pants('bibs', '#2f3320'), bike: bike('steel', '#3b3f2a', '#c2b280'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#d9a066', '#1d1a18') },
    face: { hat: 'campaign', hatColour: '#a58a4f', hatTrim: '#5c4a26', hair: 'buzz', brows: 'scowl', eyes: 'open', mouth: 'bellow' },
  },
  'roast-comic': {
    look: { helmet: helmet('#1b1d22', '#f2c230'), jersey: jersey('band', '#1b1d22', ['#f2c230']), pants: pants('bibs', '#17191e'), bike: bike('road', '#1b1d22', '#f2c230'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#f1c6a6', '#3b2518') },
    face: { hat: 'none', hair: 'tidy', brows: 'one-up', eyes: 'open', mouth: 'smirk', neck: { kind: 'bowtie', colour: '#d7263d' } },
  },
  'disappointed-dad': {
    look: { helmet: helmet('#5b616b', '#f2f2ee'), jersey: jersey('plain', '#a59a7a'), pants: pants('baggies', '#5d6232', '#3a3d44', '#f1f1ee'), bike: bike('road', '#5b616b', '#c9ccd1'), eyewear: shades('#3a3d44'), ...NO_EXTRAS, body: body('male', '#efb98f', '#a7a29a') },
    face: { hat: 'none', hair: 'bald', brows: 'heavy', eyes: 'open', mouth: 'frown', specs: { shape: 'round', frame: '#3a3d44' }, moustache: '#8a857c' },
  },
  'the-overlord': {
    look: { helmet: helmet('#1b1d22', '#d4a72c', 'aero'), jersey: jersey('sash', '#3a1f5c', ['#d4a72c'], '#6b3fb3'), pants: pants('bibs', '#1b1d22'), bike: bike('aero', '#1b1d22', '#d4a72c', 'deep'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#c08a5a', '#1d1a18') },
    face: { hat: 'crown', hatColour: '#d4a72c', hatTrim: '#a8212b', hair: 'tidy', brows: 'flat', eyes: 'slit', mouth: 'grin' },
  },
  'hype-coach': {
    look: { helmet: helmet('#f2c230', '#ec7a1c'), jersey: jersey('chevron', '#ec7a1c', ['#f2c230']), pants: pants('bibs', '#17191e'), bike: bike('aero', '#ec7a1c', '#1b1d22', 'deep'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#a8754f', '#1d1a18') },
    face: { hat: 'sweatband', hatColour: '#f2f2ee', hatTrim: '#d7263d', hair: 'buzz', brows: 'up', eyes: 'open', mouth: 'beam' },
  },
  'data-nerd': {
    look: { helmet: helmet('#f2f2ee', '#1f9d55', 'aero'), jersey: jersey('checker', '#f2f2ee', ['#1f9d55']), pants: pants('tights', '#1b1d22', '#3a3d44', '#1b1d22'), bike: bike('tt', '#1b1d22', '#1f9d55', 'disc'), eyewear: shades('#1b1d22'), ...NO_EXTRAS, body: body('male', '#f1c6a6', '#8a3b1e') },
    face: { hat: 'none', hair: 'parting', brows: 'flat', eyes: 'open', mouth: 'smile', specs: { shape: 'square', frame: '#1b1d22' } },
  },
  zen: {
    look: { helmet: helmet('#f2f2ee', '#1f9d55'), jersey: jersey('fade', '#1d6b3f', ['#9fd8b8']), pants: pants('bibs', '#1d6b3f'), bike: bike('steel', '#f2f2ee', '#1f9d55'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('female', '#c08a5a', '#3b2518') },
    face: { hat: 'none', hair: 'tidy', brows: 'flat', eyes: 'closed', mouth: 'smile' },
  },
  professional: {
    look: { helmet: helmet('#2e3238', '#f2f2ee'), jersey: jersey('band', '#2e3238', ['#f2f2ee']), pants: pants('bibs', '#2e3238'), bike: bike('road', '#1b1d22', '#c9ccd1'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('female', '#7d5032', '#1d1a18') },
    face: { hat: 'none', hair: 'tidy', brows: 'flat', eyes: 'open', mouth: 'straight' },
  },
  'fat-guy': {
    look: { helmet: helmet('#e2611f', '#f2f2ee'), jersey: jersey('plain', '#e2611f'), pants: pants('bibs', '#17191e'), bike: bike('road', '#5b616b', '#c9ccd1'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#efb98f', '#6b4226') },
    face: { hat: 'none', hair: 'tidy', brows: 'flat', eyes: 'open', mouth: 'grin', chins: true, sweat: true, wide: true },
  },
  shrek: {
    look: { helmet: helmet('#6b4a2e', '#c9a227'), jersey: jersey('halves', '#ebe7df', ['#6b4a2e']), pants: pants('bibs', '#6b4a2e'), bike: bike('gravel', '#5d6232', '#c9a227'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#8db43e', '#5d7a2a') },
    face: { hat: 'none', hair: 'none', brows: 'heavy', eyes: 'open', mouth: 'snaggle', ears: 'trumpet', wide: true },
  },
  'slender-man': {
    look: { helmet: helmet('#1b1d22', '#3a3d44'), jersey: jersey('plain', '#1b1d22'), pants: pants('tights', '#1b1d22', '#1b1d22', '#1b1d22'), bike: bike('road', '#1b1d22', '#3a3d44'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#ece9e4', '#ece9e4') },
    face: { hat: 'none', hair: 'none', brows: 'none', eyes: 'none', mouth: 'none', neck: { kind: 'tie', colour: '#a8212b' } },
  },
  'the-thing': {
    look: { helmet: helmet('#3a3d44', '#9fd8b8'), jersey: jersey('plain', '#3a1f5c'), pants: pants('bibs', '#17191e'), bike: bike('mtb', '#3a3d44', '#9fd8b8'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#7f6bb3', '#3a1f5c') },
    face: { hat: 'none', hair: 'none', brows: 'none', eyes: 'mismatched', mouth: 'scream', spikes: '#3a1f5c' },
  },
  'linkedin-guy': {
    look: { helmet: helmet('#f2f2ee', '#454a52'), jersey: jersey('plain', '#454a52'), pants: pants('bibs', '#2e3238'), bike: bike('road', '#f2f2ee', '#454a52'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#f1c6a6', '#6b4226') },
    face: { hat: 'none', hair: 'parting', brows: 'flat', eyes: 'open', mouth: 'grin', neck: { kind: 'collar', colour: '#f2f2ee' } },
  },
  'infomercial-host': {
    look: { helmet: helmet('#ec7a1c', '#f2c230'), jersey: jersey('hoops', '#ec7a1c', ['#f2c230']), pants: pants('bibs', '#17191e'), bike: bike('road', '#f2c230', '#ec7a1c'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#d9a066', '#3b2518') },
    face: { hat: 'none', hair: 'tidy', brows: 'up', eyes: 'open', mouth: 'beam', headset: true },
  },
  'nature-narrator': {
    look: { helmet: helmet('#c2b280', '#5d6232'), jersey: jersey('plain', '#c2b280'), pants: pants('baggies', '#8a7a4f', '#5d6232', '#6b4a2e'), bike: bike('steel', '#5d6232', '#c2b280'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('male', '#f1c6a6', '#ebe7df') },
    face: { hat: 'safari', hatColour: '#c2b280', hatTrim: '#6b4a2e', hair: 'tidy', brows: 'flat', eyes: 'half', mouth: 'smile' },
  },
  'gen-z-intern': {
    look: { helmet: helmet('#1b1d22', '#9fd8b8'), jersey: jersey('fade', '#6b3fb3', ['#4fb3d9']), pants: pants('jeans', '#2b2d33', '#6b6f78', '#f2f2ee'), bike: bike('track', '#f2f2ee', '#1b1d22', 'deep'), eyewear: NO_SHADES, ...NO_EXTRAS, body: body('female', '#5a3520', '#1d1a18') },
    face: { hat: 'bucket', hatColour: '#f2c230', hatTrim: '#1b1d22', hair: 'tidy', brows: 'flat', eyes: 'half', mouth: 'straight' },
  },
} as const satisfies Record<string, CoachAvatar>

export type CoachAvatarId = keyof typeof COACH_AVATARS

/** A coach drawn as an avatar, or null for one with a photo caricature, a custom coach or none. */
export function coachAvatar(personaId: string | null | undefined): CoachAvatar | null {
  // own keys only: a friend's coach id comes from their profile, and 'constructor' isn't a coach
  return personaId && Object.hasOwn(COACH_AVATARS, personaId) ? (COACH_AVATARS[personaId as CoachAvatarId] as CoachAvatar) : null
}
