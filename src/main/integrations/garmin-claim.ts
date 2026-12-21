// The Mac's end of a Garmin sign-in: Garmin's landing page (crankhog.app/garmin/)
// hands the sign-in's one-time claim to http://127.0.0.1:<port>/garmin/claim,
// and main finishes the sign-in with it under the rider's own session (the
// garmin-oauth function links the account only for the CrankHog account that
// started it). Listening from Start until a claim links or 15 minutes pass: a
// claim that fails (mistyped, run out) leaves it listening for the next, and
// only a request addressed to 127.0.0.1 itself is taken (a page that points a
// name at this computer can't reach it). WHOOP's sign-in works the same way,
// at /whoop/claim (crankhog.app/whoop/).
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { BRAND_COLORS, wordmarkSvg } from '@shared/brand'

const WAIT_MS = 15 * 60_000

const NAME = { garmin: 'Garmin Connect', whoop: 'WHOOP' } as const

export const listenForGarminClaim = (finish: (claim: string) => Promise<string>) => listenForClaim('garmin', finish)

/** Listens for one claim; `finish` links with it and answers with words for the browser tab. Resolves with the port. */
export function listenForClaim(service: keyof typeof NAME, finish: (claim: string) => Promise<string>): Promise<number> {
  return new Promise((resolve, reject) => {
    let done = false
    let busy = false
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const claim = url.searchParams.get('claim') ?? ''
      const host = req.headers.host ?? ''
      if (url.pathname !== `/${service}/claim` || done || busy || !/^127\.0\.0\.1:\d+$/.test(host) || !/^[A-Za-z0-9-]{10,20}$/.test(claim)) {
        res.writeHead(404).end()
        return
      }
      busy = true
      void finish(claim)
        .then(
          (words) => {
            done = true
            return words
          },
          (e: unknown) => (e instanceof Error ? e.message : `${NAME[service]} didn’t connect. Try again from CrankHog.`),
        )
        .then((words) => {
          busy = false
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
          res.end(page(words))
          if (done) server.close()
        })
    })
    const timer = setTimeout(() => server.close(), WAIT_MS)
    server.on('close', () => clearTimeout(timer))
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function page(message: string): string {
  return `<!doctype html><meta charset="utf-8"><title>CrankHog</title><body style="font:16px -apple-system,sans-serif;background:${BRAND_COLORS.night};color:${BRAND_COLORS.chalk};display:grid;place-items:center;align-content:center;gap:20px;height:100vh;margin:0;text-align:center;padding:0 24px">${wordmarkSvg(BRAND_COLORS.chalk, 'style="height:40px;width:auto"')}<p>${escape(message)}</p></body>`
}
