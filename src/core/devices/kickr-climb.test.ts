import { expect, it } from 'vitest'
import { isKickrClimb } from './kickr-climb'

it('tells a KICKR CLIMB from the trainers whose names start the same', () => {
  for (const name of ['KICKR CLIMB 1A2B', 'Wahoo KICKR CLIMB', 'kickr climb']) expect(isKickrClimb(name)).toBe(true)
  for (const name of ['KICKR CORE 1A2B', 'KICKR 1A2B', 'KICKR SNAP 1', 'HEADWIND 1', '', undefined]) expect(isKickrClimb(name)).toBe(false)
})
