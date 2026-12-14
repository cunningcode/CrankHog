// What the sign-in (SignInForm.tsx) says when a call throws rather than answers:
// main refuses a request before it's sent (an address like a@b.c, an over-long
// password), or the bridge itself fails.
import { ipcErrorText } from '../../platform/ipc-error'

/** A call that threw, in words: `withPassword` when the password box is open, so a code sign-in never mentions one. */
export function thrownText(e: unknown, withPassword: boolean): string {
  const text = ipcErrorText(e)
  if (/^Invalid request for /.test(text)) return `CrankHog can’t take that ${withPassword ? 'email address or password' : 'email address'}. Check it and try again.`
  return `That didn’t work: ${text}`
}
