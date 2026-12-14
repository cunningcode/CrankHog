// The watch tray's buttons, in the Pixel Road's own pixels (core/pixel-road/
// props.ts): each gift and prank shows the thing that lands on the rider's
// road, so the button and the moment look alike. Pure; the page blows them up
// to whole pixels. Nothing pink: Sir Loin is the only pink thing.
import { ART, C } from '../pixel-road/extras/shared'
import { bake, BISCUIT, BOTTLE, COIN, COWBELL_TURNS, discoBall, HEART, PEEL_FLAT, type Block } from '../pixel-road/props'
import type { TrayId } from './tray'

const CONFETTI = bake(['y..b.', '..g..', 'o...y', '.b.o.', 'g..y.'], { y: '#f2c230', b: '#77c3ff', g: '#5fd17a', o: '#ff9a3a' }, false)
const FOG = bake(['..gggg..', '.gwwwwg.', 'gwwwwwwg', '........', '.gggggg.', 'gwwwwwwg'], { g: '#aeb7c4', w: '#dfe4ea' })
const SWAP = bake(['...a....', '..aa....', '.aaaaaa.', '..aa....', '...a....', '....b...', '....bb..', '.bbbbbb.', '....bb..', '....b...'], { a: '#3a8fd6', b: '#ff9a3a' })
const MUSTACHE = bake(['k........k', 'kk......kk', '.kkkkkkkk.', '..kk..kk..'], { k: '#1b1410' }, false)
const CHICKEN = bake(ART.chicken, { o: C.orange, y: '#f5d33a', r: C.red })

/** Each tray item's picture. */
export const TRAY_ICONS: Readonly<Record<TrayId, Block>> = {
  'gift-bottle': BOTTLE,
  'gift-tip': COIN[0]!,
  'gift-compliment': HEART,
  'prank-cowbell': COWBELL_TURNS[0]!,
  'prank-confetti': CONFETTI,
  'prank-banana': PEEL_FLAT,
  'prank-chicken': CHICKEN,
  'prank-fog': FOG,
  'prank-disco': discoBall(4, 0, true),
  'prank-swap': SWAP,
  'prank-mustache': MUSTACHE,
}

/** A treat for their pet's button (tray.ts TOSS_ITEM): the biscuit that's lobbed. */
export const TOSS_ICON: Block = BISCUIT
