import { gzipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readGarminCopy } from './garmin-copy'

const copy = (extra: Record<string, unknown> = {}) => ({ v: 1, a: { startedAt: 1_797_058_800_000, sport: 'Run', movingS: 600, garmin: { kcal: 240 } }, zones: null, streams: null, fit: null, hidden: null, ...extra })

describe('a friend’s copy, read', () => {
  it('reads one back', () => {
    expect(readGarminCopy(gzipSync(strToU8(JSON.stringify(copy()))))?.a).toEqual(expect.objectContaining({ sport: 'Run', movingS: 600, garmin: { kcal: 240 } }))
  })

  it('gives up past its size as it unzips, whatever the gzip’s own footer says', () => {
    // a few MB of nothing that zips to a few KB
    const big = gzipSync(strToU8(JSON.stringify(copy({ pad: ' '.repeat(4_000_000) }))))
    expect(big.length).toBeLessThan(50_000)
    expect(readGarminCopy(big, 1_000_000)).toBeNull()
    // the footer made to say it's tiny changes nothing
    const lying = big.slice()
    lying.set([1, 0, 0, 0], lying.length - 4)
    expect(readGarminCopy(lying, 1_000_000)).toBeNull()
    // and under the cap it reads
    expect(readGarminCopy(big, 8_000_000)).not.toBeNull()
  })

  it('anything that isn’t a gzip, or isn’t a copy, is nothing', () => {
    expect(readGarminCopy(strToU8('{"v":1}'))).toBeNull()
    expect(readGarminCopy(gzipSync(strToU8('not json')))).toBeNull()
    expect(readGarminCopy(gzipSync(strToU8(JSON.stringify({ v: 9 }))))).toBeNull()
  })
})
