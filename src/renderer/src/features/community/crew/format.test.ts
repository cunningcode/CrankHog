import { describe, expect, it, vi } from 'vitest'
import type { CrewPost } from '@cloud/crew-race'

// The coach's line on the smack board when a rider bribed them (the Hogbucks shop's, core/hogbucks/coach-shop.ts):
// named from this build's own catalogue, "Their coach" for one it doesn't offer, a custom coach or a secret one.
let native = false
vi.mock('../../../platform/native', () => ({ isNative: () => native }))
const { postLine } = await import('./format')

const post = (data: Record<string, unknown>, author = 'ray'): CrewPost => ({
  id: 'p1',
  author,
  name: 'Ray',
  photo: null,
  kind: 'bribe',
  body: null,
  sticker: null,
  picture: null,
  mentions: [],
  data,
  reactions: [],
  at: 0,
})
const name = (id: string) => id

describe('the bribe on the smack board', () => {
  it('says it in the coach’s voice, naming who paid and what was skipped', () => {
    expect(postLine(post({ what: 'intervals', coach: 'drill-sergeant', day: '2026-12-13' }), 'jax', name)).toBe('Drill Sergeant: “Ray paid me to skip intervals.”')
    expect(postLine(post({ what: 'long-ride', coach: 'drill-sergeant' }), 'ray', name)).toBe('Drill Sergeant: “You paid me to skip the long ride.”')
  })

  it('says "Their coach" for a coach this build doesn’t name, and nothing for a line out of shape', () => {
    expect(postLine(post({ what: 'run', coach: 'custom-1234' }), 'jax', name)).toBe('Their coach: “Ray paid me to skip the run.”')
    expect(postLine(post({ what: 'run' }), 'jax', name)).toBe('Their coach: “Ray paid me to skip the run.”')
    expect(postLine(post({ what: 'a nap', coach: 'drill-sergeant' }), 'jax', name)).toBeNull()
    native = true
    expect(postLine(post({ what: 'swim', coach: 'trump' }), 'jax', name)).toBe('Their coach: “Ray paid me to skip the swim.”')
    native = false
  })
})
