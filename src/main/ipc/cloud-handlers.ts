// Cloud sync over IPC. The page signs in and out through main, and its own
// 'data' records go up and down through here (the contract only lets 'data'
// kinds and non-'files/' blob paths through). Main never hands the page a
// token, a key or a file.
import { toCloudError } from '@cloud/api'
import { runClaudeOp } from '@cloud/claude'
import { runCommunityOp } from '@cloud/community-ops'
import { runGarminOp } from '@cloud/garmin'
import { runWhoopOp } from '@cloud/whoop'
import { runWorkoutLinkOp } from '@cloud/workout-links'
import type { CloudService } from '../cloud/service'
import { listenForClaim, listenForGarminClaim } from '../integrations/garmin-claim'
import { handle } from './register'

async function result<T extends object>(fn: () => Promise<T>): Promise<{ ok: boolean; error?: string; code?: string } & Partial<T>> {
  try {
    return { ok: true, ...(await fn()) }
  } catch (e) {
    const err = toCloudError(e)
    return { ok: false, error: err.message, code: err.kind } as { ok: boolean; error?: string; code?: string } & Partial<T>
  }
}

const isDataKind = (kind: string) => kind === 'settings' || kind === 'device' || kind.startsWith('db:')

export function registerCloudHandlers(cloud: CloudService): void {
  const api = () => {
    if (!cloud.api) throw new Error('This build has no cloud project.')
    return cloud.api
  }

  handle('cloud.status', () => cloud.get())
  handle('cloud.sendCode', ({ email }) => result(async () => (await cloud.sendCode(email), {})))
  handle('cloud.verifyCode', ({ email, code }) => result(async () => (await cloud.verifyCode(email, code), {})))
  handle('cloud.signInWithPassword', ({ email, password }) => result(async () => (await cloud.signInWithPassword(email, password), {})))
  handle('cloud.signOut', () => result(async () => (await cloud.signOut(), {})))
  handle('cloud.deleteMe', () => result(async () => (await cloud.deleteMe(), {})))
  handle('cloud.syncMain', ({ allowDeletes }) => result(async () => (await cloud.syncMain(allowDeletes ?? []), {})))

  handle('cloud.push', ({ records }) => result(async () => ({ revs: [...(await api().push(records))] })))
  handle('cloud.pull', ({ since, limit }) => result(async () => ({ records: await api().pull('data', since, limit) })))
  handle('cloud.fetch', ({ kind, keys }) =>
    result(async () => {
      if (!isDataKind(kind)) throw new Error(`Not a page record: ${kind}`)
      return { records: await api().fetch(kind, keys) }
    }),
  )
  handle('cloud.putBlob', ({ path, bytes }) => result(async () => (await api().putBlob(path, bytes), {})))
  handle('cloud.getBlob', ({ path }) => result(async () => ({ bytes: new Uint8Array(await api().getBlob(path)) })))
  handle('cloud.removeBlobs', ({ paths }) => result(async () => (await api().removeBlobs(paths), {})))
  handle('community', (op) => result(async () => ({ data: await runCommunityOp(api().community, op) })))
  handle('garmin', (op) =>
    result(async () => {
      // the Mac opens Garmin's page in the rider's browser: a loopback takes the sign-in's claim back from the landing
      // page, and main finishes it under this session (the page never sets the port itself)
      if (op.op === 'start') {
        const port = await listenForGarminClaim(async (claim) => {
          const r = await api().garmin.finish(claim)
          return r.switched ? 'Garmin Connect is connected, in place of the Garmin account before. You can close this tab.' : 'Garmin Connect is connected. You can close this tab and go back to CrankHog.'
        })
        return { data: { url: await api().garmin.start(port) } }
      }
      return { data: await runGarminOp(api().garmin, op) }
    }),
  )
  handle('claude', (op) => result(async () => ({ data: await runClaudeOp(api().claude, op) })))
  handle('whoop', (op) =>
    result(async () => {
      // as Garmin's: a loopback takes the claim back from WHOOP's landing page, and main finishes it
      if (op.op === 'start') {
        const port = await listenForClaim('whoop', async (claim) => {
          await api().whoop.finish(claim)
          return 'WHOOP is connected. You can close this tab and go back to CrankHog.'
        })
        return { data: { url: await api().whoop.start(port) } }
      }
      return { data: await runWhoopOp(api().whoop, op) }
    }),
  )
  handle('workoutLinks', (op) => result(async () => ({ data: await runWorkoutLinkOp(api().workoutLinks, op) })))
}
