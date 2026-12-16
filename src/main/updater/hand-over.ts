import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname } from 'node:path'

const writable = (path: string): Promise<boolean> =>
  access(path, constants.W_OK).then(
    () => true,
    () => false,
  )

/** On a read-only volume: a disk image, or the read-only mount macOS runs a fresh download's translocated copy from. */
const readOnly = (path: string): Promise<boolean> =>
  access(path, constants.W_OK).then(
    () => false,
    (err: unknown) => (err as { code?: string } | null)?.code === 'EROFS',
  )

/**
 * How Squirrel can replace the app as things stand. `mine`: the app and the folder holding it are this user's to
 * write, so it swaps the app as them, and an update downloaded also installs on quit. `handOver`: only the app is in
 * the way (root's, say, after Squirrel's own admin installs, which keep it root's for good; the folder is theirs to
 * write, as Applications is an admin's), so "Restart to update" first makes it theirs (`makeReplaceable`). `admin`: the
 * folder isn't theirs either (a standard account), so Squirrel installs as root after asking for an admin's password.
 *
 * `move`: outside an Applications folder where Squirrel can't swap it at all (a disk image, or macOS's translocated
 * copy of a download opened where it landed), so "Restart to update" moves it into Applications first
 * (`app.moveToApplicationsFolder`) and the copy there installs the update as it opens. Anywhere else outside
 * Applications (the Desktop, a folder of the rider's) it updates where it is, as it did up to 2.3.5.
 *
 * Anything but `mine` keeps the download from Squirrel until "Restart to update" (no install on quit,
 * `UpdateServiceDeps.installOnQuit`): Squirrel decides whether to run as root, and asks, the moment it's handed the
 * update (SQRLUpdater's shipItLauncher), so handing it over at the download would ask out of nowhere, and before the
 * app was made the rider's; and it can't install a moving app at all.
 */
export async function replaceAccess(bundle: string, inApplications = true): Promise<'mine' | 'handOver' | 'admin' | 'move'> {
  if (!inApplications && (bundle.includes('/AppTranslocation/') || (await readOnly(dirname(bundle))))) return 'move'
  const [app, folder] = await Promise.all([writable(bundle), writable(dirname(bundle))])
  return !folder ? 'admin' : app ? 'mine' : 'handOver'
}

/**
 * Lets Squirrel replace the app as this user, just before "Restart to update" hands it the update: where only the app
 * is in the way, macOS asks for the password once and the app, and Squirrel's cache (`cache`), become this user's, so
 * Squirrel installs without asking, now and from then on (up to 2.3.5 such an app updated through Squirrel's admin
 * install every time; 2.3.6 and 2.3.7 didn't update it at all). False when the rider said no or it didn't take.
 */
export async function makeReplaceable(bundle: string, cache: string, handOver: (paths: string[]) => Promise<HandOver> = giveToUser): Promise<boolean> {
  if ((await replaceAccess(bundle)) !== 'handOver') return true
  const outcome = await handOver([bundle, cache])
  if (outcome !== 'done') {
    console.warn(`[update] the app is still not this user's to replace (${outcome})`)
    return false
  }
  return writable(bundle)
}

/** What asking macOS to hand the app over came to. */
export type HandOver = 'done' | 'cancelled' | 'failed'

const PROMPT = 'CrankHog needs your password once to install its update. Updates after this install without asking.'

/**
 * Makes `paths` (and what's in them) this user's and writable by them, as root: macOS shows its own password dialog.
 * Paths that don't exist are skipped. The paths go in as arguments, never as script text. `admin` false runs the same
 * script as this user, for tests.
 */
export function giveToUser(paths: string[], opts: { admin?: boolean } = {}): Promise<HandOver> {
  return new Promise((done) => {
    const [uid, gid] = ids()
    execFile('/usr/bin/osascript', ['-e', handOverScript(opts.admin ?? true), uid, gid, PROMPT, ...paths], { timeout: 10 * 60_000 }, (err, _stdout, stderr) => {
      if (!err) return done('done')
      // -128: the rider pressed Cancel
      if (/-128/.test(String(stderr))) return done('cancelled')
      console.warn('[update] handing the app over failed', String(stderr).trim() || err)
      done('failed')
    })
  })
}

/** This user's uid and gid, as chown and find take them. */
function ids(): [string, string] {
  const uid = process.getuid?.()
  const gid = process.getgid?.()
  if (uid === undefined || gid === undefined) throw new Error('no user id on this platform')
  return [String(uid), String(gid)]
}

/**
 * argv: uid, gid, the prompt, then the paths. Run as root, it hands over only folders and files with one link (a hard
 * link someone made in the rider's cache to a file of root's stays root's), never follows a symbolic link (find's
 * default), stays on the volume, and makes writable only what's the rider's after that.
 */
export function handOverScript(admin: boolean): string {
  return [
    'on run argv',
    '  set u to item 1 of argv',
    '  set g to item 2 of argv',
    '  set cmd to "true"',
    '  repeat with i from 4 to count of argv',
    '    set p to quoted form of (item i of argv)',
    `    set cmd to cmd & " && if [ -e " & p & " ]; then /usr/bin/find " & p & " -xdev ! -user " & u & " '(' -type d -o '(' -type f -links 1 ')' ')' -exec /usr/sbin/chown " & u & ":" & g & " '{}' + && /usr/bin/find " & p & " -xdev -user " & u & " ! -perm -0200 '(' -type d -o -type f ')' -exec /bin/chmod u+w '{}' + ; fi"`,
    '  end repeat',
    admin ? '  do shell script cmd with prompt (item 3 of argv) with administrator privileges' : '  do shell script cmd',
    'end run',
  ].join('\n')
}
