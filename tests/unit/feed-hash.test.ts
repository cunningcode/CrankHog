import { describe, expect, it } from 'vitest'
import { withFileHash } from '../../scripts/feed-hash.mjs'

const FEED = `version: 2.14.1
files:
  - url: CrankHog-2.14.1-arm64-mac.zip
    sha512: ZIPHASH==
    size: 200
  - url: CrankHog-2.14.1-arm64.dmg
    sha512: OLDDMG==
    size: 300
path: CrankHog-2.14.1-arm64-mac.zip
sha512: ZIPHASH==
releaseDate: '2026-12-24T17:00:00.000Z'
`

describe('the feed after the DMG is stapled', () => {
  it("changes only the DMG's hash and size", () => {
    const out = withFileHash(FEED, 'CrankHog-2.14.1-arm64.dmg', 'NEWDMG==', 312)
    expect(out).toBe(FEED.replace('OLDDMG==', 'NEWDMG==').replace('size: 300', 'size: 312'))
  })

  it("fixes the top-level hash when the feed's path is that file", () => {
    const out = withFileHash(FEED, 'CrankHog-2.14.1-arm64-mac.zip', 'Z2==', 201)
    expect(out).toContain('path: CrankHog-2.14.1-arm64-mac.zip\nsha512: Z2==\n')
    expect(out).toContain('sha512: OLDDMG==')
  })

  it('stops on a feed without the file', () => {
    expect(() => withFileHash(FEED, 'CrankHog-9.9.9-arm64.dmg', 'X', 1)).toThrow(/no entry/)
  })
})
