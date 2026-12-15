// Bluefy: an iPhone and iPad browser that adds Web Bluetooth to WebKit, which
// Safari and every other iOS browser leave out. The web app works in it as it
// does in Chrome; the Devices page sends iPhone riders there.

export const BLUEFY_APP_STORE_URL = 'https://apps.apple.com/app/id1492822055'

/**
 * An iPhone, iPod or iPad, from the user agent. iPadOS asks for desktop sites
 * by default and calls itself a Mac, so a "Macintosh" with a touch screen
 * counts too (no Mac has one).
 */
export function isAppleMobile(userAgent: string, maxTouchPoints = 0): boolean {
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return true
  return /\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1
}
