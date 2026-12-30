// What every feathered pet wears.
import { hide } from './surface'

export const feathers = (o: { env?: number; glow?: number; rough?: number; freq?: number } = {}) =>
  hide({
    rough: o.rough ?? 0.62,
    env: o.env ?? 0.25,
    bump: 'barbs',
    freq: (o.freq ?? 70) * 0.7,
    depth: 0.00005,
    var: 0.03,
    two: true,
    rimK: 0.1,
    glow: o.glow ?? 0,
    through: 0.25,
  })
