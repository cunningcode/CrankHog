import { EARLY_COLOURS } from './colours'
import { COSTUME_INK } from './costumes'
import { ACCENT, type BikeLook, type ExtraSlot, type LookOf, type ShopCostume, type ShopFrame, type Slot } from './look'
import { BELLY, BONE, DEEP, HIDE, HIDE_DARK, SUIT } from './riders'
import type { Unlock } from './unlock'

// Everything there is to wear. Free items first in each slot; the first free
// one is today's look. The Roman set (one piece per helmet, jersey, pants and
// bike) is behind one secret and the brainrot set behind another; both stay
// unlisted until they're found. The
// plainer things come in the first weeks; the loud ones (gold, chrome, flames,
// a propeller) take months of riding or something hard done once.

export interface WardrobeItem<S extends Slot = Slot> {
  /** `<slot>.<name>`; kept forever once shipped, because outfits store it. */
  id: string
  slot: S
  name: string
  look: LookOf<S>
  unlock: Unlock
  /** One of the early plain colours, shown as a swatch rather than a card. */
  swatch?: true
  /** A line about it, for its card (the minutes ladder's items have one). */
  blurb?: string
  /** One step of a line that grows up as the rider trains: the five swords, the egg to the elder dragon. */
  line?: { name: 'Sword' | 'Dragon'; step: number }
  /** It grows with the minutes trained after `from`: one step every `per`, up to `max` (the look's `grow`). */
  grows?: { from: number; per: number; max: number }
  /**
   * Bought, but opens (and is listed) only once this secret is found too: never on the iPhone, where it never is
   * (WardrobeSync), so it's never worn there, nor drawn on a friend's card there (avatar/card.ts).
   */
  secret?: 'mog'
}

type AnyItem = { [S in Slot]: WardrobeItem<S> }[Slot]

const FREE: Unlock = { kind: 'free' }
const SPQR: Unlock = { kind: 'secret', id: 'spqr' }
const MOG: Unlock = { kind: 'secret', id: 'mog' }
/** Operation Hoarfrost ridden to the ridge (core/missions/hoarfrost). */
const HOARFROST: Unlock = { kind: 'mission', id: 'hoarfrost' }
const SNOW = '#eef2f5'
const ICE_GREY = '#8d98a3'
const BRONZE = '#b8862b'
const ROMAN_RED = '#a8212b'
const GOLD = '#d4a72c'
const CHROME = '#c9ccd1'
const achievement = (...ids: string[]): Unlock => ({ kind: 'achievement', ids })

const item = <S extends Slot>(slot: S, name: string, label: string, look: LookOf<S>, unlock: Unlock): WardrobeItem<S> => ({
  id: `${slot}.${name}`,
  slot,
  name: label,
  look,
  unlock,
})

const helmets: WardrobeItem<'helmet'>[] = [
  // the Pixel Road rider's own helmet: white with a côte d'azur stripe
  item('helmet', 'road-white', 'Road, white', { shape: 'road', shell: '#f2f6fb', trim: '#77c3ff' }, FREE),
  item('helmet', 'road-black', 'Road, black', { shape: 'road', shell: '#1b1d22', trim: '#f3f3f0' }, FREE),
  item('helmet', 'aero', 'Aero', { shape: 'aero', shell: '#e8e8e4', trim: '#2456c9' }, { kind: 'hours', hours: 100 }),
  item('helmet', 'leather', 'Leather hairnet', { shape: 'leather', shell: '#6b3f22', trim: '#2a1a10' }, { kind: 'achievement', ids: ['ftp-test'] }),
  item('helmet', 'climber', "Climber's dots", { shape: 'road', shell: '#f5f3ec', trim: '#d7263d', dots: true }, { kind: 'month-goal', goal: 'climb' }),
  item('helmet', 'visor', 'Track visor', { shape: 'visor', shell: '#1b1d22', trim: '#3a8fd6' }, { kind: 'achievement', ids: ['wkg-4'] }),
  item('helmet', 'road-red', 'Road, red', { shape: 'road', shell: '#d7263d', trim: '#f2f2ee' }, { kind: 'rides', count: 5 }),
  item('helmet', 'road-yellow', 'Road, yellow', { shape: 'road', shell: '#f2c230', trim: '#1b1d22' }, { kind: 'hours', hours: 15 }),
  // a cotton cap, the peak flipped up, a red band round it
  item('helmet', 'cap', 'Cotton cap', { shape: 'cap', shell: '#f2f2ee', trim: '#d7263d' }, { kind: 'rides', count: 25 }),
  item('helmet', 'cap-navy', 'Cotton cap, navy', { shape: 'cap', shell: '#1b2a4a', trim: '#f2c230' }, achievement('week-5')),
  item('helmet', 'trail', 'Trail', { shape: 'mtb', shell: '#5d6232', trim: '#ec7a1c' }, { kind: 'distance', km: 1500 }),
  item('helmet', 'propeller', 'Propeller cap', { shape: 'propeller', shell: '#2456c9', trim: '#f2c230', crest: '#d7263d' }, achievement('sprint-1000')),
  item('helmet', 'aero-gold', 'Aero, gold', { shape: 'aero', shell: GOLD, trim: '#1b1d22' }, { kind: 'hours', hours: 250 }),
  item('helmet', 'visor-gold', 'Track visor, gold', { shape: 'visor', shell: '#1b1d22', trim: GOLD }, achievement('wkg-4.5')),
  item('helmet', 'chrome', 'Chrome', { shape: 'road', shell: CHROME, trim: '#3a3d44' }, { kind: 'rides', count: 250 }),
  // a full-face bronze helm with an eye slot and nose guard, and a tall plume front to back
  // Operation Hoarfrost's kit: snow white, ice grey, for the north face
  item('helmet', 'hoarfrost', 'Hoarfrost helmet', { shape: 'mtb', shell: SNOW, trim: ICE_GREY }, HOARFROST),
  item('helmet', 'crested', 'Centurion helm', { shape: 'crested', shell: BRONZE, trim: '#7a5a1e', crest: ROMAN_RED }, SPQR),
]

const jerseys: WardrobeItem<'jersey'>[] = [
  item('jersey', 'plain', 'Plain', { pattern: 'plain', base: ACCENT, trim: [] }, FREE),
  item('jersey', 'band', 'Club band', { pattern: 'band', base: '#f2f2ee', trim: [ACCENT] }, FREE),
  item('jersey', 'hoops', 'Hoops', { pattern: 'hoops', base: '#1b2a4a', trim: ['#f2c230'] }, { kind: 'distance', km: 1000 }),
  item('jersey', 'sash', 'Sash', { pattern: 'sash', base: '#f2f2ee', trim: ['#d7263d'] }, { kind: 'rides', count: 100 }),
  item('jersey', 'dots', 'Polka dot', { pattern: 'dots', base: '#f5f3ec', trim: ['#d7263d'] }, { kind: 'month-goal', goal: 'climb' }),
  // the velodrome's four lines, top to bottom: stayers', sprinters', measurement, côte d'azur
  item('jersey', 'lanes', 'Track lines', { pattern: 'lanes', base: '#f2f2ee', trim: ['#1e59cd', '#e0383b', '#13213c', '#77c3ff'] }, { kind: 'month-goal', goal: 'time' }),
  item('jersey', 'stripes', 'Pinstripes', { pattern: 'stripes', base: '#f2f2ee', trim: ['#1b2a4a'] }, { kind: 'rides', count: 20 }),
  item('jersey', 'chevron', 'Chevron', { pattern: 'chevron', base: '#1b1d22', trim: ['#f2c230'] }, { kind: 'hours', hours: 30 }),
  item('jersey', 'halves', 'Halves', { pattern: 'halves', base: '#d7263d', trim: ['#f2f2ee'] }, { kind: 'distance', km: 750 }),
  item('jersey', 'hoops-green', 'Hoops, green', { pattern: 'hoops', base: '#1d6b3f', trim: ['#f2f2ee'] }, { kind: 'rides', count: 50 }),
  // gold stars on the night sky
  item('jersey', 'starry', 'Starry night', { pattern: 'dots', base: '#13213c', trim: ['#f2c230'] }, achievement('night-owl')),
  item('jersey', 'sunrise', 'Sunrise fade', { pattern: 'fade', base: '#6b3fb3', trim: ['#ec7a1c'] }, achievement('early-bird')),
  item('jersey', 'ocean', 'Ocean fade', { pattern: 'fade', base: '#1b2a4a', trim: ['#4fb3d9'] }, { kind: 'distance', km: 2000 }),
  item('jersey', 'sunset-lines', 'Sunset lines', { pattern: 'lanes', base: '#1b1d22', trim: ['#f2c230', '#ec7a1c', '#d7263d', '#6b3fb3'] }, achievement('tss-100')),
  item('jersey', 'checker', 'Chequered', { pattern: 'checker', base: '#f2f2ee', trim: ['#1b1d22'] }, { kind: 'journeys', count: 5 }),
  item('jersey', 'flames', 'Flames', { pattern: 'flames', base: '#1b1d22', trim: ['#d7263d', '#f2c230'] }, achievement('kj-1000')),
  item('jersey', 'gold', 'Gold', { pattern: 'band', base: GOLD, trim: ['#1b1d22'] }, { kind: 'distance', km: 10_000 }),
  // white with grey blotches, as snow camo
  item('jersey', 'hoarfrost', 'Snow camo', { pattern: 'dots', base: SNOW, trim: [ICE_GREY] }, HOARFROST),
  // trims: the sculpting's shadow, then its shine
  item('jersey', 'cuirass', 'Breastplate and cape', { pattern: 'cuirass', base: BRONZE, trim: ['#7a5a1e', '#e8c374'], cape: ROMAN_RED }, SPQR),
]

const pants: WardrobeItem<'pants'>[] = [
  item('pants', 'bibs-black', 'Bibs, black', { pattern: 'bibs', base: '#17191e', trim: '#17191e', socks: '#f1f1ee' }, FREE),
  item('pants', 'bibs-navy', 'Bibs, navy', { pattern: 'bibs', base: '#2e3a5c', trim: '#2e3a5c', socks: '#f1f1ee' }, FREE),
  item('pants', 'panel', 'Side panel', { pattern: 'panel', base: '#17191e', trim: '#d7263d', socks: '#f1f1ee' }, { kind: 'hours', hours: 50 }),
  item('pants', 'tights', 'Tights', { pattern: 'tights', base: '#17191e', trim: '#3a3d44', socks: '#17191e' }, { kind: 'distance', km: 2500 }),
  item('pants', 'knickers', 'Knickers and argyles', { pattern: 'knickers', base: '#6b4a2e', trim: '#d7263d', socks: '#1f9d55' }, { kind: 'achievement', ids: ['early-bird', 'night-owl'] }),
  item('pants', 'warmers', 'Knee warmers', { pattern: 'warmers', base: '#17191e', trim: '#17191e', socks: '#f1f1ee' }, { kind: 'solo', id: 'streak-7' }),
  item('pants', 'panel-blue', 'Side panel, blue', { pattern: 'panel', base: '#17191e', trim: '#2456c9', socks: '#f1f1ee' }, { kind: 'hours', hours: 25 }),
  item('pants', 'jeans', 'Rolled jeans', { pattern: 'jeans', base: '#2e4a7a', trim: '#9fb4d0', socks: '#d7263d' }, achievement('week-3')),
  item('pants', 'trail', 'Trail shorts', { pattern: 'baggies', base: '#5d6232', trim: '#3a3d44', socks: '#1b1d22' }, { kind: 'distance', km: 1500 }),
  item('pants', 'tweed', 'Tweed knickers', { pattern: 'knickers', base: '#6e6a60', trim: '#d7263d', socks: '#1f9d55' }, { kind: 'distance', km: 3000 }),
  item('pants', 'panel-gold', 'Side panel, gold', { pattern: 'panel', base: '#17191e', trim: GOLD, socks: '#f1f1ee' }, { kind: 'hours', hours: 150 }),
  item('pants', 'tights-navy', 'Tights, navy', { pattern: 'tights', base: '#1b2a4a', trim: '#3a3d44', socks: '#1b2a4a' }, { kind: 'distance', km: 4000 }),
  item('pants', 'hoarfrost', 'Hoarfrost bibs', { pattern: 'bibs', base: SNOW, trim: ICE_GREY, socks: SNOW }, HOARFROST),
  // a red tunic under bronze shin guards, and leather sandal straps
  item('pants', 'greaves', 'Leg armour', { pattern: 'greaves', base: ROMAN_RED, trim: BRONZE, socks: '#6b3f22' }, SPQR),
]

const bikes: WardrobeItem<'bike'>[] = [
  item('bike', 'road', 'Road', { frame: 'road', colour: '#dfe5ee', trim: '#9aa6b8', wheels: 'spoked' }, FREE),
  item('bike', 'steel', 'Steel classic', { frame: 'steel', colour: '#2a5a8c', trim: '#c9ccd1', wheels: 'spoked' }, FREE),
  item('bike', 'aero', 'Aero', { frame: 'aero', colour: '#1b1d22', trim: '#d7263d', wheels: 'deep' }, { kind: 'distance', km: 5000 }),
  item('bike', 'track', 'Track', { frame: 'track', colour: '#f2f2ee', trim: '#1b1d22', wheels: 'deep' }, { kind: 'solo', id: 'journey' }),
  item('bike', 'tt', 'Time trial', { frame: 'tt', colour: '#1b1d22', trim: '#f2c230', wheels: 'disc' }, { kind: 'solo', id: 'workout-2h' }),
  item('bike', 'gravel', 'Gravel', { frame: 'gravel', colour: '#5d6232', trim: '#c9a227', wheels: 'spoked' }, { kind: 'solo', id: 'climb-2000' }),
  item('bike', 'road-red', 'Road, red', { frame: 'road', colour: '#d7263d', trim: '#f2f2ee', wheels: 'spoked' }, { kind: 'rides', count: 15 }),
  item('bike', 'steel-green', 'Steel, racing green', { frame: 'steel', colour: '#1d6b3f', trim: GOLD, wheels: 'spoked' }, { kind: 'hours', hours: 40 }),
  item('bike', 'aero-white', 'Aero, white', { frame: 'aero', colour: '#f2f2ee', trim: '#2456c9', wheels: 'deep' }, achievement('wkg-3.5')),
  item('bike', 'mtb', 'Mountain bike', { frame: 'mtb', colour: '#ec7a1c', trim: '#1b1d22', wheels: 'spoked' }, { kind: 'climb', m: 10_000 }),
  item('bike', 'track-gold', 'Track, gold', { frame: 'track', colour: GOLD, trim: '#1b1d22', wheels: 'deep' }, { kind: 'journeys', count: 10 }),
  item('bike', 'chrome', 'Chrome', { frame: 'road', colour: CHROME, trim: '#1b1d22', wheels: 'deep' }, { kind: 'distance', km: 20_000 }),
  // a mountain bike, all in white: the fatbike off the sled
  item('bike', 'hoarfrost', 'White fatbike', { frame: 'mtb', colour: SNOW, trim: ICE_GREY, wheels: 'spoked' }, HOARFROST),
  item('bike', 'chariot', 'War chariot', { frame: 'chariot', colour: '#3a2414', trim: BRONZE, wheels: 'spoked', spokes: ROMAN_RED }, SPQR),
]

const eyewear: WardrobeItem<'eyewear'>[] = [
  item('eyewear', 'none', 'None', { shape: 'none', frame: '#1b1d22', lens: '#1b1d22' }, FREE),
  item('eyewear', 'classic', 'Classic shades', { shape: 'wrap', frame: '#1b1d22', lens: '#2a2f3c' }, { kind: 'rides', count: 2 }),
  item('eyewear', 'mirror-blue', 'Mirrored, blue', { shape: 'wrap', frame: '#f2f2ee', lens: '#3a8fd6' }, { kind: 'hours', hours: 20 }),
  item('eyewear', 'round', 'Round specs', { shape: 'round', frame: '#6b3f22', lens: '#cfe0ec' }, achievement('workout')),
  item('eyewear', 'goggles', 'Racing goggles', { shape: 'goggles', frame: '#6b3f22', lens: '#7fb3c8' }, { kind: 'hours', hours: 75 }),
  item('eyewear', 'mirror-gold', 'Mirrored, gold', { shape: 'wrap', frame: '#1b1d22', lens: GOLD }, { kind: 'hours', hours: 100 }),
  item('eyewear', 'shield', 'Shield', { shape: 'shield', frame: '#f2f2ee', lens: '#ec7a1c' }, achievement('two-hours')),
]

// ---------- the minutes ladder ----------
// Unlocked by minutes trained, from half an hour to 200,000 minutes, getting
// cooler and sillier the further up it goes (Ray's ladder, December 2026: all
// 68 approved as drawn). Six tiers: Fresh legs (to 1,000), Regular (to 5,500),
// Habit (to 15,000), Obsessed (to 40,000), Unhinged (to 90,000) and Mythic.

const minutes = (min: number): Unlock => ({ kind: 'minutes', min })
/** The egg hatches on the first ride of 90 minutes or more once 30,000 minutes are in. */
export const HATCH = { kind: 'hatch', min: 30_000, rideMin: 90 } as const satisfies Unlock

/** An item on the minutes ladder; extras name their drawing, jerseys their costume pattern. */
function rung<S extends Slot>(slot: S, name: string, label: string, look: LookOf<S>, min: number, blurb: string, more: Pick<WardrobeItem<S>, 'line' | 'grows'> = {}): WardrobeItem<S> {
  return { ...item(slot, name, label, look, minutes(min)), blurb, ...more }
}
const extra = <S extends ExtraSlot>(slot: S, kind: LookOf<S>['kind'], label: string, min: number, blurb: string, more: Pick<WardrobeItem<S>, 'line' | 'grows'> = {}): WardrobeItem<S> =>
  rung(slot, kind, label, { kind } as LookOf<S>, min, blurb, more)
const none = <S extends ExtraSlot>(slot: S, label = 'None'): WardrobeItem<S> => item(slot, 'none', label, { kind: 'none' } as LookOf<S>, FREE)
const sword = (step: number) => ({ line: { name: 'Sword', step } }) as const
const dragon = (step: number) => ({ line: { name: 'Dragon', step } }) as const

const costumes: WardrobeItem<'jersey'>[] = [
  rung('jersey', 'hivis', 'Hi-vis vest', { pattern: 'hivis', base: '#c8f02a', trim: ['#e8ecf0'] }, 600, 'Ten hours in, and safety first. Two silver bands, visible from space.'),
  rung('jersey', 'hawaiian', 'Hawaiian shirt', { pattern: 'hawaiian', base: '#127f86', trim: ['#f2c230', '#f4f4f0', '#e0383b', '#2fa35a'] }, 4500, 'Loud flowers on a teal shirt. Recovery rides only, by law.'),
  rung('jersey', 'muscles', 'Muscle suit', { pattern: 'muscles', base: '#efb98f', trim: ['#d9a07a'] }, 9999, 'Painted-on abs and pecs. Velcro at the back. Fools nobody.'),
  rung('jersey', 'tux', 'Tuxedo', { pattern: 'tux', base: '#15161a', trim: ['#f4f4f0', '#c8102e'] }, 11_000, 'Black jacket, white shirt, bow tie. For racing at weddings.'),
  // a gold chevron on burgundy (never a cross: no flag, no emblem; Ray's call)
  rung('jersey', 'knight', "Knight's surcoat", { pattern: 'surcoat', base: '#7a1f2e', trim: ['#f2c230', '#8d949c', '#b9c0c8'] }, 32_000, 'Burgundy over chainmail, with a gold chevron. Wear it with the sword.'),
]

const hats: WardrobeItem<'hat'>[] = [
  none('hat'),
  extra('hat', 'party', 'Party hat', 120, "Two hours in. Somebody should celebrate, and the coach won't."),
  extra('hat', 'cone', 'Traffic cone', 1000, 'For your first thousand minutes. You are now a road hazard, officially.'),
  extra('hat', 'foil', 'Tin foil hat', 1111, 'They track your power anyway. At least this keeps the watts in.'),
  extra('hat', 'viking', 'Viking horns', 3500, 'Bolted onto the helmet. Raid the café stop.'),
  extra('hat', 'mullet', 'Mullet', 4000, 'Business up front, party out the back of the helmet. Flows in the wind.'),
  extra('hat', 'chef', "Chef's hat", 6000, "You're cooking now. Tall, white and slightly floppy."),
  extra('hat', 'devil', 'Devil horns', 6666, 'Unlocks at exactly 6,666 minutes. Of course it does.'),
  extra('hat', 'top', 'Top hat', 9000, 'Very tall. Costs you aero, earns you respect.'),
  extra('hat', 'unicorn', 'Unicorn horn', 12_345, 'Pearl and gold, out the front of the helmet. Unlocks at 12,345 minutes, obviously.'),
  extra('hat', 'wizard', 'Wizard hat', 22_000, 'Midnight blue with gold stars, the tip flopping back in the wind.'),
  extra('hat', 'crown', 'Crown', 35_000, 'Gold, with three jewels. King of nothing in particular.'),
  extra('hat', 'halo', 'Halo', 65_000, "A gold ring floating over the helmet. You've earned it, whatever the coach says."),
]

const faces: WardrobeItem<'face'>[] = [
  none('face'),
  extra('face', 'handlebar', 'Handlebar moustache', 90, 'The only handlebar upgrade that saves no watts. Curled at both ends.'),
  extra('face', '3d', '3D glasses', 3000, 'Red and blue cardboard specs. The Pixel Road is 2D, so this does nothing at all.'),
  extra('face', 'monocle', 'Monocle', 8000, "A gold monocle on a chain. Pairs with the top hat for a gentleman's tempo."),
  extra('face', 'beard', 'Wizard beard', 21_000, 'Long, white and blowing back over your shoulder. Grows another pixel every 1,000 minutes.', { grows: { from: 21_000, per: 1000, max: 12 } }),
  extra('face', 'lasers', 'Laser eyes', 70_000, 'Two red beams straight down the road. Switch on above threshold.'),
]

const backs: WardrobeItem<'back'>[] = [
  none('back'),
  extra('back', 'baguette', 'Baguette', 300, 'Strapped to your back like a sword. It is not a sword. Yet.'),
  extra('back', 'shell', 'Turtle shell', 1250, 'Slow and steady. Mostly slow.'),
  extra('back', 'sword-wood', 'Wooden sword', 2500, 'The first of five swords. Splintery. You have to start somewhere.', sword(1)),
  extra('back', 'sword', 'The sword', 10_000, 'A real longsword across your back, hilt over the shoulder. 10,000 minutes earns steel.', sword(2)),
  extra('back', 'cape', 'Hero cape', 15_000, 'Streams out behind you. Does nothing for your drag numbers. Looks incredible.'),
  extra('back', 'jetpack', 'Jetpack', 18_000, 'Two tanks and a pair of nozzles. Purely decorative. The flames are real.'),
  extra('back', 'twin', 'Twin swords', 20_000, 'Two blades, crossed in an X. Twice the sword, same FTP.', sword(3)),
  extra('back', 'egg', 'Mysterious egg', 25_000, 'Strapped to your back. It is warm. It wobbles when you do intervals. It cracks a little more every 1,000 minutes.', {
    ...dragon(1),
    grows: { from: 25_000, per: 1000, max: 5 },
  }),
  extra('back', 'greatsword', 'Flaming greatsword', 50_000, 'Bigger, darker, and on fire. Burns brighter the harder you push.', sword(4)),
  extra('back', 'wings', 'Angel wings', 80_000, 'Big feathered wings that beat slowly as you ride. They flap faster on descents.'),
  extra('back', 'legend', 'The legendary blade', 110_000, 'Glowing runes, a winged guard, light pouring off the edge. The last sword. 1,833 hours.', sword(5)),
]

const bits: WardrobeItem<'bits'>[] = [
  none('bits'),
  extra('bits', 'streamers', 'Bar streamers', 60, 'Tassels on the grips, like the bike you had at seven. They flap harder the faster you go.'),
  extra('bits', 'card', 'Card in the spokes', 200, 'A playing card pegged to the seat stay. Brrrrrap, all the way round.'),
  extra('bits', 'flag', 'Safety flag', 420, "The tall orange flag off a kid's bike. Nobody will ever lose you in the bunch."),
  extra('bits', 'balloon', 'Balloon', 750, 'A red balloon tied to the saddle. Bobs on every pedal stroke, never pops.'),
  extra('bits', 'chicken', 'Rubber chicken', 2000, 'Hangs from the saddle by its feet and swings on every stroke. Squeaks on bumps.'),
  extra('bits', 'cat', 'Cat in the basket', 5000, 'A front basket with a cat in it. Unimpressed, ears back on descents.'),
  extra('bits', 'stabilisers', 'Stabilisers', 13_000, 'Training wheels, at 216 hours of training. Earned, not needed.'),
  extra('bits', 'boombox', 'Boombox', 27_000, "On a rear rack, notes trailing behind. Your playlist, made everyone's problem."),
  extra('bits', 'pirate', 'Pirate flag', 38_000, 'Skull and crossed crank arms, on a pole off the saddle. Take no prisoners on the club ride.'),
]

const wheels: WardrobeItem<'wheels'>[] = [
  none('wheels', 'Standard'),
  extra('wheels', 'neon', 'Neon rims', 40_000, 'Both wheels glow cyan and light the road under you. Best at night.'),
  extra('wheels', 'flames', 'Flame wheels', 62_000, "Both tyres on fire, flames licking back off the top. Your tyres are fine. Don't ask."),
  extra('wheels', 'hover', 'Hover conversion', 90_000, 'The wheels become glowing hover rings. Still counts as a bike, somehow.'),
]

const trails: WardrobeItem<'trail'>[] = [
  none('trail'),
  extra('trail', 'dust', 'Dust puffs', 30, 'Little clouds off the back wheel. Proof you went somewhere.'),
  extra('trail', 'bubbles', 'Bubbles', 1500, 'Soap bubbles stream off the back wheel and drift up behind you.'),
  extra('trail', 'rainbow', 'Rainbow', 12_000, 'Six bands streaming off the back wheel, the full width of the road behind you.'),
  extra('trail', 'flames', 'Flame trail', 28_000, 'The road behind you catches fire. Goes out by itself. Probably.'),
  extra('trail', 'lightning', 'Lightning', 55_000, 'Bolts crackle off the back wheel and earth themselves in the road behind.'),
  extra('trail', 'afterimage', 'Afterimages', 75_000, 'Fading copies of you, a bike length apart. You are going so fast you left yourself behind.'),
]

const pets: WardrobeItem<'pet'>[] = [
  none('pet'),
  extra('pet', 'pigeon', 'Pigeon', 500, 'Your first follower. Walks most of the way, flaps when you sprint, judges your form.'),
  extra('pet', 'dog', 'Sausage dog', 2750, 'Tiny legs, absolute blur. Somehow always right behind you, tongue out.'),
  extra('pet', 'crab', 'Crab', 5500, 'Only moves sideways. Keeps up anyway. Nobody knows how.'),
  extra('pet', 'goose', 'The goose', 7500, 'It is not following you. It is chasing you. Honks when you ease off.'),
  extra('pet', 'ducks', 'Duck family', 14_000, 'Mum and a line of ducklings, waddling behind in single file. One duckling per 1,000 minutes after this.', {
    grows: { from: 14_000, per: 1000, max: 4 },
  }),
  extra('pet', 'drone', 'Paparazzi drone', 16_000, 'Hovers behind and films you for content. Flashes when you sprint.'),
  extra('pet', 'ghost', 'Friendly ghost', 23_000, 'Floats along behind you. Brighter at night. Says nothing, which is more than the coach manages.'),
  {
    ...extra('pet', 'hatchling', 'Hatchling', 30_000, 'The egg hatches. A tiny dragon with a bit of shell still on its head, hopping along behind you. You get to name it.', dragon(2)),
    unlock: HATCH,
  },
  extra('pet', 'ufo', 'UFO', 33_333, 'Hovers right over you, beaming you up a little on every climb. The aliens are just here for the watts.'),
  extra('pet', 'drake', 'Drake', 45_000, 'It can fly now, low behind your back wheel. Puffs smoke when you nail an interval.', dragon(3)),
  extra('pet', 'geese', 'Goose gang', 48_000, 'The goose brought friends. Three of them now, in formation, very angry.'),
  extra('pet', 'dragon', 'Dragon', 60_000, 'Full grown, flying above and behind you, wings beating with your cadence. Breathes fire whenever you go over your FTP.', dragon(4)),
  extra('pet', 'elder', 'Elder dragon', 100_000, 'At 100,000 minutes it turns gold and gets huge. The road shakes. Breathes fire on every climb.', dragon(5)),
  extra('pet', 'phoenix', 'Phoenix', 150_000, 'A bird made of fire, trailing flame across the sky. Burns up when the ride ends and is reborn at the next one.'),
]

const auras: WardrobeItem<'aura'>[] = [
  none('aura'),
  extra('aura', 'raincloud', 'Personal rain cloud', 4200, "A small grey cloud that rains on you and only you. For the days it isn't going well."),
  extra('aura', 'gold', 'Golden aura', 125_000, 'You glow. Sparks lift off you as you ride. 2,083 hours on the bike will do that.'),
  extra('aura', 'ascended', 'Ascended', 200_000, 'The very top: a column of light from the sky that follows you down the road. 3,333 hours. Frame it.'),
]

// The Roman set's shield, for the back: secret like the rest of it, and strapped over the breastplate's cape.
const romanExtras: AnyItem[] = [
  { ...item('back', 'shield', 'Round shield', { kind: 'shield' }, SPQR), blurb: 'Bronze, dented, and slung across your back. Come home with it or on it.' },
]

// ---------- the brainrot set ----------
// Behind the second secret: the word typed anywhere turns the whole app into a brainrot one for a while, and whoever
// comes back out finds these waiting (and the coach who comes with them). Kit in the deep-fried colours, and an extra
// for most slots. Kept out of What's new and the README, like the Roman set.

// (DEEP, the deep-fried colours, are riders.ts's: violet where the app's brainrot mode has hot pink)
const rot = <S extends Slot>(slot: S, name: string, label: string, look: LookOf<S>, blurb: string): WardrobeItem<S> => ({ ...item(slot, name, label, look, MOG), blurb })
const rotExtra = <S extends ExtraSlot>(slot: S, kind: LookOf<S>['kind'], label: string, blurb: string): WardrobeItem<S> => rot(slot, kind, label, { kind } as LookOf<S>, blurb)

const brainrot: AnyItem[] = [
  rot('helmet', 'deep-fried', 'Road, deep-fried', { shape: 'road', shell: DEEP.yellow, trim: DEEP.violet }, 'Highlighter yellow with a violet stripe. Visible from Ohio.'),
  rot('jersey', 'deep-fried', 'Deep-fried fade', { pattern: 'fade', base: DEEP.purple, trim: [DEEP.violet] }, 'Deep purple at the waist, electric violet at the shoulders, saturation at 400 %.'),
  rot('pants', 'deep-fried', 'Side panel, deep-fried', { pattern: 'panel', base: DEEP.purple, trim: DEEP.cyan, socks: DEEP.yellow }, 'Cyan panels, highlighter socks. Your legs are content now.'),
  rot('bike', 'deep-fried', 'Aero, deep-fried', { frame: 'aero', colour: DEEP.violet, trim: DEEP.yellow, wheels: 'deep' }, 'Electric violet with yellow decals. Adds no speed. Adds aura.'),
  rotExtra('hat', 'cappuccino', 'Cappuccino cup', 'A cappuccino balanced on your helmet, foam and all. A ballerina left it there.'),
  rotExtra('face', 'tape', 'Mouth tape', 'Mewing for the whole ride. Tongue up, lips taped, breathe through your nose. Clav would.'),
  rotExtra('back', 'bat', 'Tung tung bat', 'A wooden bat strapped across your back. Tung tung tung tung tung tung tung tung tung. Sahur.'),
  rotExtra('bits', 'plate67', 'Number 67', 'A race plate on the bars. Six. Seven. Nobody knows why, and nobody can stop saying it.'),
  rotExtra('trail', 'sixseven', 'Six seven', 'Sixes and sevens tumble off the back wheel. The road behind you has brainrot now.'),
  rotExtra('pet', 'shark', 'Tralalero', 'A blue shark in three trainers, walking behind you. Tralalero tralala.'),
  rotExtra('pet', 'croc', 'Bombardiro', 'A crocodile that is also a bomber, flying top cover. Drops nothing. Allegedly.'),
  rotExtra('aura', 'farming', 'Aura farming', 'Purple light, and +1000 aura every few seconds. Farmed, not earned.'),
]

const swatches = <S extends 'jersey' | 'pants'>(slot: S): WardrobeItem<S>[] =>
  EARLY_COLOURS.map(({ unlock, ...c }) => {
    const { id, name, colour } = c[slot]
    const look = (slot === 'jersey' ? { pattern: 'plain', base: colour, trim: [] } : { pattern: 'bibs', base: colour, trim: colour, socks: '#f1f1ee' }) as LookOf<S>
    return { id, slot, name, look, unlock, swatch: true as const }
  })

// The Hogbucks shop's shelf (core/hogbucks/shop.ts, Ray's picks): bought, never earned, and kept apart from the
// minutes ladder, which is never sold. Each is opened by the shop item that names it (`wardrobe`), at its price.
const bought = (price: number): Unlock => ({ kind: 'bought', price })
const shopExtra = <S extends ExtraSlot>(slot: S, kind: LookOf<S>['kind'], label: string, price: number, blurb: string): WardrobeItem<S> => ({
  ...item(slot, kind, label, { kind } as LookOf<S>, bought(price)),
  blurb,
})

const shopBike = (name: ShopFrame, label: string, look: Omit<BikeLook, 'frame'>, price: number, blurb: string): WardrobeItem<'bike'> => ({
  ...item('bike', name, label, { frame: name, ...look }, bought(price)),
  blurb,
})

/** A shop costume: a jersey that paints itself and brings its props (costumes.ts), its colours named for the 3D kit. */
const shopCostume = (name: ShopCostume, label: string, price: number, base: string, trim: readonly string[], blurb: string): WardrobeItem<'jersey'> => ({
  ...item('jersey', name, label, { pattern: name, base, trim }, bought(price)),
  blurb,
})
const K = COSTUME_INK
const shopRider = (name: string, label: string, look: LookOf<'jersey'>, price: number, blurb: string): WardrobeItem<'jersey'> => ({ ...item('jersey', name, label, look, bought(price)), blurb })

const shop: AnyItem[] = [
  shopExtra('hat', 'googly', 'Googly eyes', 300, 'Stuck on the helmet. They roll around on every bump.'),
  // purple and gold with a bolt on the back, cut in points: never the minutes ladder's red cape
  shopExtra('back', 'hero-cape', 'Superhero cape', 900, 'Purple and gold, a bolt on the back. Billows harder the faster you go.'),
  shopExtra('hat', 'duck', 'Rubber duck', 400, 'Sitting on top of the helmet. Wobbles on every bump.'),
  // a beanie pulled over the helmet, never the minutes ladder's propeller cap (a helmet of its own)
  shopExtra('hat', 'beanie', 'Propeller beanie', 500, 'Big, striped and pulled over the helmet. The propeller spins with your speed.'),
  shopExtra('bits', 'foam-finger', 'Giant foam finger', 600, 'Held up off the bars, and waved at your watchers instead of a hand.'),
  // the bikes (bike-kinds.ts says how each is ridden): black enamel and nickel, a long orange tandem, a teal BMX, a mint
  // cruiser with cream whitewalls, a purple recumbent with its orange flag, a red unicycle, a chrome trolley with a red
  // handle, a slate office chair on a chrome star, a red plastic trike in yellow and blue, a green mower with a yellow
  // seat trim, a bay horse with a black mane on a teal saddle cloth, a yellow hoverboard glowing cyan, a red rocket bike with a white rocket, a
  // white tub on gold claw feet, a green rickshaw under a charcoal hood, gold all over, and a brown war hog in steel
  // with red banners (brown, never pink: only Sir Loin is pink)
  shopBike('penny', 'Penny-farthing', { colour: '#1b1d22', trim: '#c9ccd1', wheels: 'spoked', spokes: '#c9ccd1' }, 6_000, 'A huge front wheel and a tiny back one. You sit up high.'),
  shopBike('tandem', 'Tandem', { colour: '#ec7a1c', trim: '#1b1d22', wheels: 'spoked' }, 9_000, 'An empty back seat. Your pet rides it.'),
  shopBike('bmx', 'BMX', { colour: '#1fa6b8', trim: '#f2c230', wheels: 'spoked', spokes: '#c9ccd1' }, 3_750, 'A tiny bike, knees up. Hops at the top of every climb.'),
  shopBike('cruiser', 'Beach cruiser', { colour: '#8fd3c1', trim: '#f4ead2', wheels: 'spoked' }, 4_500, 'Swept-back bars and a basket carrying your pet or a baguette.'),
  shopBike('recumbent', 'Recumbent', { colour: '#6b3fb3', trim: '#ec7a1c', wheels: 'spoked' }, 5_250, 'Lying back, feet first, a little flag on a pole.'),
  shopBike('unicycle', 'Unicycle', { colour: '#d7263d', trim: '#1b1d22', wheels: 'spoked' }, 7_500, 'No handlebars, so the arms are out for balance.'),
  shopBike('cart', 'Shopping cart', { colour: CHROME, trim: '#d7263d', wheels: 'spoked', spokes: '#1b1d22' }, 4_500, 'Sitting in the trolley, pedalling a bodged crank. One wheel squeaks.'),
  shopBike('chair', 'Office chair', { colour: '#3b4a6b', trim: CHROME, wheels: 'spoked', spokes: '#1b1d22' }, 5_250, 'A rolling desk chair, pushed along in time with your cadence.'),
  shopBike('bigwheel', 'Big Wheel', { colour: '#d7263d', trim: '#f2c230', wheels: 'spoked', spokes: '#2456c9' }, 3_750, 'A plastic trike, knees to chin.'),
  shopBike('mower', 'Ride-on mower', { colour: '#3f8f3a', trim: '#f2c230', wheels: 'spoked', spokes: '#1b1d22' }, 9_000, 'Leaves a freshly cut stripe in the verge.'),
  shopBike('horse', 'Horse', { colour: '#8b5a2b', trim: '#2a1d15', wheels: 'spoked', spokes: '#1f6f8b' }, 12_000, 'The gallop follows your cadence and the mane streams.'),
  shopBike('hover', 'Hoverboard', { colour: '#ffd23f', trim: '#4fe3ff', wheels: 'spoked', spokes: '#2a2f3c' }, 13_500, 'Floats with a faint glow while your legs pump at thin air.'),
  shopBike('rocket', 'Rocket bike', { colour: '#d7263d', trim: '#f4f4f0', wheels: 'deep' }, 24_000, 'The flame grows with your power and smokes over FTP.'),
  shopBike('tub', 'Bathtub on wheels', { colour: '#f4f4f0', trim: '#f2c230', wheels: 'spoked', spokes: CHROME }, 10_500, 'Trails bubbles, with a rubber duck on the rim.'),
  shopBike('rickshaw', 'Rickshaw with Sir Loin', { colour: '#2e8b57', trim: '#2a2f3c', wheels: 'spoked' }, 13_500, 'Sir Loin rides in the back, waving at the crowds.'),
  shopBike('gold', 'Gold-plated bike', { colour: GOLD, trim: '#fff2b0', wheels: 'deep', spokes: GOLD }, 50_000, 'Does nothing. Shines.'),
  shopBike('warhog', 'Ride the Hog', { colour: '#6e4b30', trim: '#a8212b', wheels: 'spoked', spokes: '#9aa3ad' }, 250_000, 'A giant war hog instead of a bike. The top flex.'),
  // the costumes: jerseys that paint themselves and bring their props (costumes.ts), in the same words as the shop
  shopCostume('tourist', 'Tourist', 3_750, K.tourist.shirt, [K.tourist.stripe, K.tourist.hat, K.tourist.bag], 'Bum bag, socks with sandals, a bucket hat and a camera.'),
  shopCostume('farmer', 'Farmer', 3_750, K.farmer.denim, [K.farmer.shirt, K.farmer.straw, K.farmer.wood], 'Dungarees, a straw hat and a pitchfork on the back.'),
  shopCostume('suit', 'Business casual', 3_750, K.suit.jacket, [K.suit.shirt, K.suit.tie, K.suit.case], 'A tie that flaps in the wind and a briefcase on the rack.'),
  shopCostume('banana', 'Banana suit', 2_250, K.banana.peel, [K.banana.ridge, K.banana.tip, K.banana.stalk], 'Full peel, the stalk sticking out of the helmet.'),
  shopCostume('hotdog', 'Hot dog suit', 2_250, K.hotdog.sausage, [K.hotdog.bun, K.hotdog.mustard], 'Bun and mustard. The mustard drips in the red line.'),
  shopCostume('dino', 'Inflatable dinosaur', 4_500, K.dino.green, [K.dino.belly, K.dino.teeth], 'The tiny arms can’t reach the bars, so they flap.'),
  shopCostume('astro', 'Astronaut', 6_000, K.astro.suit, [K.astro.visor, K.astro.panel, K.astro.seam], 'Visor, backpack, a tether trailing behind.'),
  shopCostume('jester', 'Jester', 3_750, K.jester.red, [K.jester.gold, K.jester.green], 'Bells that bob in time with your cadence.'),
  shopCostume('hogsuit', 'Hog costume', 4_500, K.hogsuit.brown, [K.hogsuit.belly, K.hogsuit.snout], 'Dress as a hog. Brown, because only Sir Loin is pink.'),
  shopCostume('chef', 'Chef', 3_000, K.chef.white, [K.chef.button, K.chef.trousers], 'A tall hat, an apron and a whisk in the bottle cage.'),
  shopCostume('lifeguard', 'Lifeguard', 2_700, K.lifeguard.top, [K.lifeguard.red, K.lifeguard.zinc], 'Whistle, red shorts, zinc on the nose.'),
  // the riders (riders.ts): a whole other body each, in the jersey slot
  shopRider('skeleton', 'Skeleton rider', { pattern: 'skeleton', base: SUIT, trim: [BONE] }, 7_500, 'All bones. The jaw rattles on bumps.'),
  shopRider('hog-rider', 'Hog rider', { pattern: 'hog-rider', base: HIDE, trim: [HIDE_DARK, BELLY] }, 12_000, 'You become a hog on a bike. Brown, because only Sir Loin is pink.'),
  // the brainrot set's: only for riders who found it, never on the iPhone (`secret`), in its kit with the approved head
  { ...shopRider('clav', 'Clav', { pattern: 'clav', base: DEEP.purple, trim: [DEEP.violet] }, 6_767, 'The dumbest purchase in the app.'), secret: 'mog' },
]

export const CATALOG: readonly AnyItem[] = [
  ...helmets,
  ...jerseys,
  ...swatches('jersey'),
  ...costumes,
  ...pants,
  ...swatches('pants'),
  ...bikes,
  ...eyewear,
  ...hats,
  ...faces,
  ...backs,
  ...bits,
  ...wheels,
  ...trails,
  ...pets,
  ...auras,
  ...romanExtras, ...brainrot,
  ...shop,
]

export function itemsFor<S extends Slot>(slot: S): WardrobeItem<S>[] {
  return CATALOG.filter((i): i is WardrobeItem<S> & AnyItem => i.slot === slot)
}

export function itemById(id: string): AnyItem | undefined {
  return CATALOG.find((i) => i.id === id)
}
