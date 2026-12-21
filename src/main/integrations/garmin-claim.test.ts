import { describe, expect, it } from 'vitest'
import { listenForClaim, listenForGarminClaim } from './garmin-claim'

describe('the Mac’s end of a Garmin sign-in', () => {
  it('finishes with the claim the landing page hands over, once, and says how it went', async () => {
    const got: string[] = []
    const port = await listenForGarminClaim(async (claim) => (got.push(claim), 'Garmin Connect is connected.'))
    const res = await fetch(`http://127.0.0.1:${port}/garmin/claim?claim=ABCDE-FGHJK`)
    expect(await res.text()).toContain('Garmin Connect is connected.')
    expect(got).toEqual(['ABCDE-FGHJK'])
    // done: nothing more is taken (and the listener closes)
    await expect(fetch(`http://127.0.0.1:${port}/garmin/claim?claim=ABCDE-FGHJK`)).rejects.toThrow()
  })

  it('shows what went wrong, escaped, keeps listening after a failed claim, and ignores anything that isn’t a claim', async () => {
    let tries = 0
    const port = await listenForGarminClaim(async () => {
      if (++tries === 1) throw new Error('This Garmin sign-in was started from <another> account.')
      return 'Garmin Connect is connected.'
    })
    expect((await fetch(`http://127.0.0.1:${port}/elsewhere`)).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}/garmin/claim?claim=<script>`)).status).toBe(404)
    const text = await (await fetch(`http://127.0.0.1:${port}/garmin/claim?claim=ABCDEFGHJK`)).text()
    expect(text).toContain('&#60;another&#62;')
    // still there for the next try
    expect(await (await fetch(`http://127.0.0.1:${port}/garmin/claim?claim=ABCDEFGHJK`)).text()).toContain('connected')
  })

  it('takes a claim only addressed to 127.0.0.1 itself', async () => {
    const port = await listenForGarminClaim(async () => 'ok')
    const { request } = await import('node:http')
    const status = await new Promise<number>((resolve) => {
      request({ host: '127.0.0.1', port, path: '/garmin/claim?claim=ABCDEFGHJK', headers: { host: `evil.example:${port}` } }, (r) => resolve(r.statusCode ?? 0)).end()
    })
    expect(status).toBe(404)
  })

  it('takes WHOOP’s at its own path, never Garmin’s', async () => {
    const port = await listenForClaim('whoop', async () => 'WHOOP is connected.')
    expect((await fetch(`http://127.0.0.1:${port}/garmin/claim?claim=ABCDEFGHJK`)).status).toBe(404)
    expect(await (await fetch(`http://127.0.0.1:${port}/whoop/claim?claim=ABCDEFGHJK`)).text()).toContain('WHOOP is connected.')
  })
})
