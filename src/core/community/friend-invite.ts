// A rider's invite link: the web app's own page with their friend code in it (/community/add/<code>), so it opens on
// anything with a browser and needs nothing of the site. Someone new makes an account there and adds the rider who sent
// it (features/community/AddFriendPage.tsx). In the Mac and iPhone apps the link, or the whole message, can be pasted
// where a friend code goes.
import { formatFriendCode } from './boards'

const INVITE_PAGE = 'https://raytfitzgerald.github.io/CrankHog/#/community/add/'
const CODE = /^[A-Z0-9]{8}$/

/** A friend code as the database keeps it, from one typed with or without its dash, or null. */
export function friendCode(text: string): string | null {
  const code = text.replace(/[\s\-–—]/g, '').toUpperCase()
  return CODE.test(code) ? code : null
}

export const inviteLink = (code: string): string => `${INVITE_PAGE}${formatFriendCode(code)}`

/** What goes with the link in a message. */
export const inviteText = (name: string): string => `${name && name !== 'Rider' ? `${name} invited you` : 'You’re invited'} to train on CrankHog. It’s free. Open this to add ${name && name !== 'Rider' ? name : 'me'} as a friend:`

/** Who to add, from what was typed or pasted: the code in an invite link (ours only), else the words as they are (an email or a code). */
export function whoToAdd(text: string): string {
  const linked = /\braytfitzgerald\.github\.io\/CrankHog\/?#\/community\/add\/([A-Za-z0-9-]+)/i.exec(text)?.[1]
  return (linked && friendCode(linked)) || text.trim()
}
