import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { giveToUser, handOverScript, makeReplaceable, replaceAccess, type HandOver } from './hand-over'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) {
    execFileSync('/bin/chmod', ['-R', 'u+w', dir])
    rmSync(dir, { recursive: true, force: true })
  }
})

/** Applications with CrankHog.app in it, the app read-only to this user as a root-owned one is. */
function applications({ appWritable = false, folderWritable = true } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'hand-over-'))
  made.push(folder)
  const bundle = join(folder, 'CrankHog.app')
  mkdirSync(join(bundle, 'Contents'), { recursive: true })
  if (!appWritable) chmodSync(bundle, 0o555)
  if (!folderWritable) chmodSync(folder, 0o555)
  return { folder, bundle, cache: join(folder, 'cache.ShipIt') }
}

// root can write anywhere, so none of this means anything under it
describe.skipIf(process.getuid?.() === 0)('replaceAccess', () => {
  it('tells the rider’s app from one only the app is in the way of, and from a folder that isn’t theirs', async () => {
    expect(await replaceAccess(applications({ appWritable: true }).bundle)).toBe('mine')
    expect(await replaceAccess(applications().bundle)).toBe('handOver')
    expect(await replaceAccess(applications({ folderWritable: false }).bundle)).toBe('admin')
    expect(await replaceAccess(applications({ appWritable: true, folderWritable: false }).bundle)).toBe('admin')
  })

  it('moves a translocated download into Applications, and updates one kept anywhere writable where it is', async () => {
    const { folder } = applications({ appWritable: true })
    const translocated = join(folder, 'AppTranslocation', 'ABCD-1234', 'd', 'CrankHog.app')
    mkdirSync(translocated, { recursive: true })
    expect(await replaceAccess(translocated, false)).toBe('move')
    // the Desktop, a folder of the rider's: Squirrel swaps it where it is, as up to 2.3.5
    expect(await replaceAccess(applications({ appWritable: true }).bundle, false)).toBe('mine')
    expect(await replaceAccess(applications().bundle, false)).toBe('handOver')
  })
})

describe.skipIf(process.getuid?.() === 0)('makeReplaceable', () => {
  it('asks nothing where the app is already the rider’s to replace', async () => {
    const { bundle, cache } = applications({ appWritable: true })
    const asked: string[][] = []
    expect(await makeReplaceable(bundle, cache, async (paths) => (asked.push(paths), 'done'))).toBe(true)
    expect(asked).toEqual([])
  })

  it('leaves a folder the rider can’t write to either to Squirrel’s own ask', async () => {
    const { bundle, cache } = applications({ folderWritable: false })
    const asked: string[][] = []
    expect(await makeReplaceable(bundle, cache, async (paths) => (asked.push(paths), 'done'))).toBe(true)
    expect(asked).toEqual([])
  })

  it('hands the app and Squirrel’s cache over where only the app is in the way', async () => {
    const { bundle, cache } = applications()
    const asked: string[][] = []
    const handOver = async (paths: string[]): Promise<HandOver> => {
      asked.push(paths)
      chmodSync(bundle, 0o755)
      return 'done'
    }
    expect(await makeReplaceable(bundle, cache, handOver)).toBe(true)
    expect(asked).toEqual([[bundle, cache]])
  })

  it('says no when the rider cancels, or when it didn’t take', async () => {
    const { bundle, cache } = applications()
    expect(await makeReplaceable(bundle, cache, async () => 'cancelled')).toBe(false)
    expect(await makeReplaceable(bundle, cache, async () => 'failed')).toBe(false)
    // macOS said yes but the app is still read-only
    expect(await makeReplaceable(bundle, cache, async () => 'done')).toBe(false)
  })
})

describe.skipIf(process.platform !== 'darwin' || process.getuid?.() === 0)('giveToUser', () => {
  // a name the shell read as words or ran would miss the folder, which would stay read-only
  it('makes every path given writable, however it’s named, and skips one that isn’t there', async () => {
    const { bundle, folder } = applications()
    const odd = join(folder, `it's "odd" $(echo x) ; dir`)
    mkdirSync(odd)
    writeFileSync(join(odd, 'file'), 'x')
    chmodSync(join(odd, 'file'), 0o444)
    chmodSync(odd, 0o555)
    // the same script as the admin one, run as this user (chown to oneself needs no password)
    expect(await giveToUser([bundle, odd, join(folder, 'not there')], { admin: false })).toBe('done')
    expect(statSync(bundle).mode & 0o200).toBe(0o200)
    expect(statSync(odd).mode & 0o200).toBe(0o200)
    expect(statSync(join(odd, 'file')).mode & 0o200).toBe(0o200)
  })

  it('compiles the admin script macOS will run', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'hand-over-scpt-')), 'x.scpt')
    made.push(join(out, '..'))
    expect(() => execFileSync('/usr/bin/osacompile', ['-o', out, '-e', handOverScript(true)])).not.toThrow()
  })
})
