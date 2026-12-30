// How houses look where they are: a town in the Alps isn't built like one in Provence or Flanders. The map has each
// building's outline and height but nothing about its walls, so the look goes by where it stands.

export type Region = 'alpine' | 'south' | 'north' | 'plain'

/** From this high up, m, a house in Europe's mountains is built for snow. */
const ALPINE_M = 650

export function regionAt(lon: number, lat: number, ele: number): Region {
  const europe = lon > -11 && lon < 32 && lat > 35 && lat < 62
  if (!europe) return 'plain'
  // the Pyrenees, the Alps and what lies round them; not Spain's or Italy's high plains
  if (ele >= ALPINE_M && lat > 42.3 && lat < 49.5 && lon < 17.5 && (lat > 43.9 || lon < 3.2)) return 'alpine'
  if (lat < 45.2) return 'south'
  if (lat > 49.4) return 'north'
  return 'plain'
}

export interface TownStyle {
  walls: readonly string[]
  roofs: readonly string[]
  /** The stone or render round the foot of the walls. */
  plinths: readonly string[]
  /** A gable's pitch, degrees: the least, and how much more it may be. */
  pitch: readonly [number, number]
  overhangM: number
  /** How many houses have their upper floors in timber, how many a balcony, and how many brown shutters for green. */
  timber: number
  balcony: number
  brown: number
  /** Whether big blocks (up to `wideM` across each wing) have pitched roofs too. */
  blocksPitched: boolean
}

export const STYLES: Record<Region, TownStyle> = {
  alpine: {
    walls: ['#f4f0e6', '#efe6d2', '#f6f3ec', '#ead9b4', '#e9cf9c', '#f1e3c6', '#dcc7a0', '#e4dccb', '#d9b98c', '#f3ead8', '#cfc6b4', '#e6c9a0'],
    roofs: ['#5b4a40', '#6b5648', '#4c4e52', '#595b5e', '#6f5d50', '#7a4a38', '#484440'],
    plinths: ['#8d877c', '#9b9486', '#7d786e', '#a39a88'],
    pitch: [20, 9],
    overhangM: 0.95,
    timber: 0.5,
    balcony: 0.72,
    brown: 0.7,
    blocksPitched: true,
  },
  south: {
    walls: ['#efdcb6', '#e6c593', '#e9d2a8', '#d9a873', '#f2e6cd', '#e2b888', '#d7bd92', '#f0e0c0', '#c99a6b', '#ead7bd'],
    roofs: ['#b8694a', '#a95c40', '#c07a55', '#9c5640', '#b5704f'],
    plinths: ['#b3a58c', '#a79a84', '#c2b498'],
    pitch: [16, 8],
    overhangM: 0.45,
    timber: 0,
    balcony: 0.25,
    brown: 0.35,
    blocksPitched: true,
  },
  north: {
    walls: ['#a65f46', '#94523c', '#b27455', '#8b5a48', '#efe9dc', '#e3dccb', '#d5cbb6', '#c08a66', '#f2eee4', '#7f4f3e'],
    roofs: ['#4b4f55', '#5a5d62', '#8e4a36', '#a4543c', '#54504c'],
    plinths: ['#6f6a64', '#7d776e', '#8a8378'],
    pitch: [36, 12],
    overhangM: 0.3,
    timber: 0,
    balcony: 0.05,
    brown: 0.2,
    blocksPitched: false,
  },
  plain: {
    walls: ['#f1ead9', '#e8dcc0', '#efe3cf', '#d9c7a4', '#f3efe6', '#e6d2b8', '#dcd6cc', '#cdbb98', '#e9d9c9', '#d8cfc2', '#c9a27c', '#b9c0bd'],
    roofs: ['#a4543c', '#8e4a36', '#b0603f', '#4b5058', '#5a5f66', '#6a4d3b'],
    plinths: ['#9a9488', '#8a857b', '#aaa294'],
    pitch: [28, 14],
    overhangM: 0.35,
    timber: 0.1,
    balcony: 0.15,
    brown: 0.35,
    blocksPitched: false,
  },
}
