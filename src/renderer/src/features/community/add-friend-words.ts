// What adding a friend by email, code or invite link did, in words.
import type { AddFriendResult } from '@core/community/crewmates'

export const ADD_FRIEND_SAID: Record<AddFriendResult, string> = {
  requested: 'Request sent. They’ll see it in their Community Inbox.',
  accepted: 'You’re friends now: they had already asked.',
  pending: 'You’ve already asked them. It’s up to them now.',
  already: 'You’re already friends.',
  self: 'That’s you.',
  not_found: 'No CrankHog rider with that email or code. They need to sign in to the app once first.',
  no_profile: 'Give it a moment: your profile is still on its way up. Try again shortly.',
  blocked: 'You blocked them. Unblock them in Settings → Community first.',
  banned: 'Your Community account was closed for breaking the Community terms.',
}
