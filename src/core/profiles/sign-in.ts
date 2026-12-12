// Signing in as someone else on a profile that holds another rider's data.
// Cloud sync puts everything on the device into the account that signs in
// (Ray's design: all data goes in), which assumed one rider per device. On
// 2026-12-12 a friend signed in on a crew-mate's Mac and got the crew-mate's
// name, FTP, weight and ride copied into their new account, and posted to
// their feed. So a profile that has synced with one account asks before
// another account signs in there, and points at a profile of their own.

/** A different account from the one this profile last synced with (case doesn't count in an email). */
export function isOtherAccount(last: string | null, email: string): boolean {
  if (!last) return false
  return last.trim().toLowerCase() !== email.trim().toLowerCase()
}

/** "jack@example.com" → "j•••@example.com": enough for the owner to know it, not enough to read it off a screen. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return '•••'
  return `${[...email.slice(0, at)][0]}•••${email.slice(at)}`
}
